(function (root, create) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = create;
  else (root.LuzhengApp = root.LuzhengApp || {}).DocxPhotoInjector = create(root.PizZip);
})(typeof window === "object" ? window : globalThis, function (PizZip) {
  "use strict";
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
  const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
  const MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
  const DOC = "word/document.xml";
  const DOC_RELS = "word/_rels/document.xml.rels";
  const SLOTS = [1, 2, 3, 4, 5, 6];

  function decodeEntity(token) {
    const named = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
    if (token.startsWith("&#")) {
      const hex = token[2] === "x";
      const value = Number.parseInt(token.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
      if (value > 0 && value <= 0x10ffff) return String.fromCodePoint(value);
    }
    return named[token] || token;
  }

  // 仅记录节点及原文偏移，避免重新序列化母版而改动表格样式。
  function indexXml(xml) {
    const roots = [], nodes = [], stack = [];
    const tags = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(?:"[^"]*"|'[^']*'|[^"'<>])*>/g;
    let last = 0;
    for (const token of xml.matchAll(tags)) {
      if (xml.slice(last, token.index).includes("<")) throw new Error("母版 XML 标签不完整");
      last = token.index + token[0].length;
      const raw = token[0];
      if (/^<(?:!--|\?|\!\[CDATA\[)/.test(raw)) continue;
      const tag = raw.match(/^<(\/?)([A-Za-z_][\w.:-]*)/);
      if (!tag) throw new Error("母版包含不支持的 XML 声明");
      if (tag[1]) {
        const node = stack.pop();
        if (!node || node.name !== tag[2]) throw new Error("母版 XML 标签未配对");
        node.close = token.index;
        node.end = last;
      } else {
        const parent = stack[stack.length - 1] || null;
        const ns = Object.create(parent ? parent.ns : null);
        const at = Object.create(null);
        for (const item of raw.slice(tag[0].length).matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          const value = (item[2] ?? item[3]).replace(/&(?:#x[\da-f]+|#\d+|\w+);/gi, decodeEntity);
          at[item[1]] = value;
          if (item[1] === "xmlns") ns[""] = value;
          else if (item[1].startsWith("xmlns:")) ns[item[1].slice(6)] = value;
        }
        const parts = tag[2].split(":");
        const node = {
          name: tag[2], local: parts[parts.length - 1], uri: ns[parts.length > 1 ? parts[0] : ""],
          start: token.index, open: last, close: last, end: last, at, ns, parent, children: []
        };
        (parent ? parent.children : roots).push(node);
        nodes.push(node);
        if (!/\/>$/.test(raw)) stack.push(node);
      }
    }
    if (stack.length || roots.length !== 1 || xml.slice(last).trim()) throw new Error("母版 XML 结构不完整");
    return { root: roots[0], nodes };
  }

  const is = (node, uri, local) => node && node.uri === uri && node.local === local;
  function ancestor(node, uri, local) {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (is(parent, uri, local)) return parent;
    }
    return null;
  }

  function readPart(zip, name) {
    const file = zip.file(name);
    if (!file || file.dir) throw new Error("母版缺少 " + name);
    if (file._data && file._data.uncompressedSize > 8 * 1024 * 1024) throw new Error("母版 XML 超出大小限制");
    return file.asText();
  }

  function openTemplate(bytes) {
    let zip;
    try {
      zip = new PizZip(bytes);
    } catch (_) {
      throw new Error("文件不是有效的 .docx，请在 Word / WPS 中另存为标准 .docx");
    }
    const contentTypes = readPart(zip, "[Content_Types].xml");
    const types = indexXml(contentTypes);
    if (!is(types.root, TYPES, "Types") || !types.root.children.some(node =>
      is(node, TYPES, "Override") && node.at.PartName === "/" + DOC && node.at.ContentType === MAIN)) {
      throw new Error("请在 Word / WPS 中另存为标准 .docx 母版");
    }
    const rootLinks = indexXml(readPart(zip, "_rels/.rels"));
    if (!is(rootLinks.root, REL, "Relationships") || !rootLinks.root.children.some(node =>
      is(node, REL, "Relationship") && node.at.Type === R + "/officeDocument" &&
      (node.at.Target === DOC || node.at.Target === "/" + DOC) && node.at.TargetMode !== "External")) {
      throw new Error("母版缺少有效的 Word 主文档关系");
    }
    const xml = readPart(zip, DOC);
    const parsed = indexXml(xml);
    if (!is(parsed.root, W, "document") || !parsed.root.children.some(node => is(node, W, "body"))) {
      throw new Error("母版不是可识别的标准 Word 文档");
    }
    const relXml = zip.file(DOC_RELS) ? readPart(zip, DOC_RELS) : '<Relationships xmlns="' + REL + '"/>';
    const rels = indexXml(relXml);
    if (!is(rels.root, REL, "Relationships")) throw new Error("母版文档关系不完整");
    return { zip, xml, parsed, contentTypes, types, relXml, rels };
  }

  function findAnchors(xml, nodes) {
    const paragraphs = new Map(), textAnchors = [], imageAnchors = [];
    for (const node of nodes) {
      if (node.uri === W && ["t", "tab", "br", "cr", "drawing", "pict", "instrText"].includes(node.local)) {
        const p = ancestor(node, W, "p");
        if (!p || ancestor(node, W, "drawing") || !ancestor(node, W, "body")) continue;
        if (!paragraphs.has(p)) paragraphs.set(p, []);
        paragraphs.get(p).push(node);
      }
      const match = is(node, WP, "docPr") && /^photo_([1-6])$/.exec(node.at.descr || "");
      const drawing = match && ancestor(node, W, "drawing");
      if (drawing && ancestor(drawing, W, "body")) {
        imageAnchors.push({ slot: Number(match[1]), container: drawing, drawing });
      }
    }
    for (const [p, parts] of paragraphs) {
      let joined = "";
      const offsets = [];
      for (const node of parts) {
        if (node.local !== "t" || !is(node.parent, W, "r")) {
          joined += "\n";
          offsets.push(null);
          continue;
        }
        const raw = xml.slice(node.open, node.close);
        if (raw.includes("<")) continue;
        for (const token of raw.matchAll(/&(?:#x[\da-f]+|#\d+|\w+);|[\s\S]/gi)) {
          const decoded = decodeEntity(token[0]);
          joined += decoded;
          for (let i = 0; i < decoded.length; i++) offsets.push({
            start: node.open + token.index, end: node.open + token.index + token[0].length, node
          });
        }
      }
      for (const match of joined.matchAll(/\{photo_([1-6])\}/g)) {
        const ranges = [];
        const positions = offsets.slice(match.index, match.index + match[0].length);
        for (const pos of positions) {
          const range = ranges[ranges.length - 1];
          if (range && range.node === pos.node) range.end = pos.end;
          else ranges.push(Object.assign({}, pos));
        }
        textAnchors.push({ slot: Number(match[1]), container: p, ranges });
      }
    }
    // 文本优先。同一槽既有文本又有占位图时，清理兼容占位图。
    const textSlots = new Set(textAnchors.map(item => item.slot));
    return textAnchors.concat(imageAnchors.map(item => Object.assign(item, { shadowed: textSlots.has(item.slot) })));
  }

  function describeAnchors(anchors) {
    const real = anchors.filter(anchor => !anchor.shadowed);
    const present = SLOTS.filter(slot => real.some(anchor => anchor.slot === slot));
    const duplicates = present.filter(slot => real.filter(anchor => anchor.slot === slot).length > 1);
    return { present, missing: SLOTS.filter(slot => !present.includes(slot)), duplicates };
  }

  function inspectTemplate(bytes) {
    const doc = openTemplate(bytes);
    return describeAnchors(findAnchors(doc.xml, doc.parsed.nodes));
  }

  // 7.5 × 5.2 cm 安全框，窄列按 twip 转 EMU 后留白。
  function fitImage(width, height, cellWidthTwips) {
    if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error("照片尺寸无效");
    const cell = Number(cellWidthTwips) * 635;
    const limit = cell > 0 ? Math.min(2700000, cell - Math.min(144000, cell / 10)) : 2700000;
    const scale = Math.min(limit / width, 1872000 / height);
    return { cx: Math.max(1, Math.floor(width * scale)), cy: Math.max(1, Math.floor(height * scale)) };
  }

  function cellWidth(container) {
    const cell = ancestor(container, W, "tc");
    const props = cell && cell.children.find(node => is(node, W, "tcPr"));
    const width = props && props.children.find(node => is(node, W, "tcW"));
    if (!width) return 0;
    const attr = name => Object.keys(width.at).find(key => {
      const pair = key.split(":");
      return pair[1] === name && width.ns[pair[0]] === W;
    });
    return width.at[attr("type")] === "dxa" ? Number(width.at[attr("w")]) : 0;
  }

  function drawing(id, rid, slot, size) {
    const extent = 'cx="' + size.cx + '" cy="' + size.cy + '"';
    return '<w:drawing xmlns:w="' + W + '"><wp:inline xmlns:wp="' + WP + '" distT="0" distB="0" distL="0" distR="0">' +
      '<wp:extent ' + extent + '/><wp:docPr id="' + id + '" name="Photo ' + slot + '"/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="' + A + '" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic xmlns:a="' + A + '"><a:graphicData uri="' + PIC + '"><pic:pic xmlns:pic="' + PIC + '">' +
      '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="Photo ' + slot + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip xmlns:r="' + R + '" r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' + extent + '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  }

  function appendXml(xml, root, extra) {
    if (!extra) return xml;
    if (xml.slice(root.end - 2, root.end) === "/>") {
      return xml.slice(0, root.end - 2) + ">" + extra + "</" + root.name + ">" + xml.slice(root.end);
    }
    return xml.slice(0, root.close) + extra + xml.slice(root.close);
  }

  function maxId(nodes, pattern, attr) {
    return nodes.reduce((max, node) => {
      const hit = pattern.exec(node.at[attr] || "");
      return hit ? Math.max(max, Number(hit[1])) : max;
    }, 0);
  }

  function injectPhotos(bytes, photos) {
    const doc = openTemplate(bytes);
    const anchors = findAnchors(doc.xml, doc.parsed.nodes);
    const result = describeAnchors(anchors);
    if (!result.present.length || result.duplicates.length) throw new Error("母版没有可用的唯一照片锚点");
    if (!Array.isArray(photos) || photos.length > 6) throw new Error("最多可插入六张照片");
    if (result.missing.some(slot => photos[slot - 1])) throw new Error("母版缺少所选照片对应的锚点");
    const relationNodes = doc.rels.root.children.filter(node => is(node, REL, "Relationship"));
    let rid = maxId(relationNodes, /^rId(\d+)$/, "Id");
    let drawingId = maxId(doc.parsed.nodes.filter(node => is(node, WP, "docPr")), /^(\d+)$/, "id");
    if (![rid, drawingId].every(value => value < 4294967289)) throw new Error("母版标识超出范围");
    const jpeg = doc.types.root.children.find(node => is(node, TYPES, "Default") && /^jpg$/i.test(node.at.Extension));
    const suffix = jpeg && jpeg.at.ContentType !== "image/jpeg" ? "jpeg" : "jpg";
    const edits = [], relationships = [];
    for (const anchor of anchors.slice().sort((a, b) => a.slot - b.slot)) {
      const photo = !anchor.shadowed && photos[anchor.slot - 1];
      let image = "";
      if (photo) {
        const bytes = photo.bytes;
        if (!bytes || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw new Error("照片必须为 JPEG");
        let name = "slot_" + anchor.slot + "." + suffix;
        for (let index = 2; doc.zip.file("word/media/" + name); index++) name = "slot_" + anchor.slot + "_" + index + "." + suffix;
        doc.zip.file("word/media/" + name, bytes);
        const relId = "rId" + ++rid;
        relationships.push('<Relationship xmlns="' + REL + '" Id="' + relId + '" Type="' + R + '/image" Target="media/' + name + '"/>');
        image = drawing(++drawingId, relId, anchor.slot, fitImage(photo.width, photo.height, cellWidth(anchor.container)));
      }
      if (anchor.drawing) edits.push({ start: anchor.drawing.start, end: anchor.drawing.end, text: image });
      else anchor.ranges.forEach((range, index) => edits.push({
        start: range.start, end: range.end,
        text: index === 0 && image ? "</" + range.node.name + ">" + image +
          doc.xml.slice(range.node.start, range.node.open) : ""
      }));
    }
    let xml = doc.xml;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      xml = xml.slice(0, edit.start) + edit.text + xml.slice(edit.end);
    }
    doc.zip.file(DOC, xml);
    if (relationships.length) {
      doc.zip.file(DOC_RELS, appendXml(doc.relXml, doc.rels.root, relationships.join("")));
      const exists = doc.types.root.children.find(node =>
        is(node, TYPES, "Default") && String(node.at.Extension).toLowerCase() === suffix);
      if (exists && exists.at.ContentType !== "image/jpeg") throw new Error("母版的 JPEG 内容类型冲突");
      if (!exists) doc.zip.file("[Content_Types].xml", appendXml(doc.contentTypes, doc.types.root,
        '<Default xmlns="' + TYPES + '" Extension="' + suffix + '" ContentType="image/jpeg"/>'));
    }
    return doc.zip.generate({ type: "uint8array", compression: "DEFLATE" });
  }

  return { fitImage, inspectTemplate, injectPhotos };
});
