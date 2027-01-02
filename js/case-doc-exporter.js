/**
 * 路产赔（补）偿 7 份文书离线导出引擎 (js/case-doc-exporter.js)
 * - 纯 PizZip .xlsx 填充（标准 XML 转义，静态目录表原样保留）
 * - .docx 照片表复用 PizZip + Docxtemplater + js/docx-photo-injector.js
 * - 整包打包为单个 .zip（Node 返回 Buffer，浏览器支持 Blob 下载）
 * 工程红线：零正则后行断言、零硬编码真实人名/站名/案号。
 */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.LuzhengApp = root.LuzhengApp || {};
    root.LuzhengApp.CaseDocExporter = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CASE_PHOTO_SIZE = { cx: 3420000, cy: 5259600 }; // 宽 9.50 cm × 高 14.61 cm (OOXML EMU)

  var TEMPLATE_FILES = [
    { name: "副卷卷内目录.xlsx", kind: "xlsx", isStatic: true },
    { name: "正卷卷内目录.xlsx", kind: "xlsx", isStatic: true },
    { name: "文书勘验笔录.xlsx", kind: "xlsx", isStatic: false },
    { name: "文书询问笔录.xlsx", kind: "xlsx", isStatic: false },
    { name: "结案报告.xlsx", kind: "xlsx", isStatic: false },
    { name: "调查报告.xlsx", kind: "xlsx", isStatic: false },
    { name: "现场照片张贴表模板.docx", kind: "docx", isStatic: false }
  ];

  /**
   * 标准 XML 文本转义（& -> &amp;、< -> &lt;、> -> &gt;）。
   */
  function escapeXml(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /**
   * 纯 PizZip 填充 .xlsx 模板中的 xl/sharedStrings.xml 与 xl/worksheets/sheet*.xml。
   */
  function fillXlsxTemplate(templateBytes, placeholders, PizZipCtor) {
    var PizZip = PizZipCtor || (typeof window !== "undefined" && window.PizZip) || null;
    if (!PizZip) throw new Error("缺少 PizZip 依赖");
    var data = placeholders || {};
    var zip = new PizZip(templateBytes);

    var targets = [];
    if (zip.file("xl/sharedStrings.xml")) targets.push("xl/sharedStrings.xml");
    Object.keys(zip.files).forEach(function (name) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
        targets.push(name);
      }
    });

    targets.forEach(function (entryName) {
      var file = zip.file(entryName);
      if (!file) return;
      var xml = file.asText();
      var replaced = xml.replace(/\{([A-Za-z0-9_]+)\}/g, function (match, key) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          return escapeXml(data[key]);
        }
        return match;
      });
      if (replaced !== xml) {
        zip.file(entryName, replaced);
      }
    });

    return zip.generate({ type: "uint8array", compression: "DEFLATE" });
  }

  /**
   * 填充 现场照片张贴表模板.docx 的 5 个文本标签与 4 个图片标签。
   * 兼容模板中的 {&photo01~04} / {&amp;photo01~04} / {%photo01~04}，
   * 归一化为 {photo_1~4} 后复用 js/docx-photo-injector.js 注入 JPEG 图片。
   */
  function fillDocxPhotoTemplate(templateBytes, placeholders, photos, deps) {
    var opts = deps || {};
    var PizZip = opts.PizZip || (typeof window !== "undefined" && window.PizZip) || null;
    var Docxtemplater =
      opts.Docxtemplater ||
      (typeof window !== "undefined" && (window.Docxtemplater || window.docxtemplater)) ||
      null;
    var photoInjector =
      opts.DocxPhotoInjector ||
      (typeof window !== "undefined" && window.LuzhengApp && window.LuzhengApp.DocxPhotoInjector) ||
      null;

    if (!PizZip) throw new Error("缺少 PizZip 依赖");
    var data = placeholders || {};
    var zip = new PizZip(templateBytes);
    var docFile = zip.file("word/document.xml");
    if (!docFile) throw new Error("母版缺少 word/document.xml");

    var rawXml = docFile.asText();
    // 1. 将 {&amp;photo01} / {&photo01} / {%photo01} 归一化为 {photo_1} 供 DocxPhotoInjector 识别
    var normXml = rawXml.replace(/\{(?:&amp;|&|%)photo0?([1-6])\}/g, function (_, slot) {
      return "{photo_" + slot + "}";
    });
    zip.file("word/document.xml", normXml);

    var preparedBytes;
    if (Docxtemplater) {
      // 保留 {photo_N} 锚点不被 Docxtemplater 误删
      var docData = Object.assign({}, data);
      for (var s = 1; s <= 6; s += 1) {
        docData["photo_" + s] = "{photo_" + s + "}";
      }
      var doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });
      doc.render(docData);
      preparedBytes = doc.getZip().generate({ type: "uint8array", compression: "DEFLATE" });
    } else {
      var replacedXml = normXml.replace(/\{([A-Za-z0-9_]+)\}/g, function (match, key) {
        if (/^photo_[1-6]$/.test(key)) return match;
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          return escapeXml(data[key]);
        }
        return match;
      });
      zip.file("word/document.xml", replacedXml);
      preparedBytes = zip.generate({ type: "uint8array", compression: "DEFLATE" });
    }

    var photoList = Array.isArray(photos) ? photos.slice(0, 6) : [];
    var hasPhotoBytes = photoList.some(function (p) { return p && p.bytes; });
    if (hasPhotoBytes && photoInjector && typeof photoInjector.injectPhotos === "function") {
      return photoInjector.injectPhotos(preparedBytes, photoList, { photoSize: CASE_PHOTO_SIZE });
    }
    return preparedBytes;
  }

  /**
   * 整包生成 7 份路产赔（补）偿文书并打包为单个 .zip。
   * @param {object} options
   * @param {object} options.placeholders - buildCaseDocData() 返回的占位符字典
   * @param {Object<string, Uint8Array|Buffer>} options.templates - 文件名 -> 原始字节映射
   * @param {Array<{bytes: Uint8Array|Buffer}>} [options.photos] - 现场照片 JPEG 数组（最多 4~6 张）
   * @param {string} [options.zipFileName] - 导出 zip 文件名
   * @param {object} [options.deps] - 可选依赖注入（PizZip / Docxtemplater / DocxPhotoInjector）
   * @returns {{ fileName: string, files: Array<{name: string, bytes: Uint8Array}>, buffer?: Buffer, blob?: Blob }}
   */
  function exportCaseDocBundle(options) {
    var o = options || {};
    var deps = o.deps || {};
    var PizZip = deps.PizZip || (typeof window !== "undefined" && window.PizZip) || null;
    if (!PizZip) throw new Error("缺少 PizZip 依赖");

    var templates = o.templates || {};
    var placeholders = o.placeholders || {};
    var photos = Array.isArray(o.photos) ? o.photos : [];
    var bundleZip = new PizZip();
    var outFiles = [];

    TEMPLATE_FILES.forEach(function (tplMeta) {
      var raw = templates[tplMeta.name];
      if (!raw) {
        throw new Error("缺少模板文件字节: " + tplMeta.name);
      }
      var outBytes;
      if (tplMeta.isStatic) {
        outBytes = new Uint8Array(raw);
      } else if (tplMeta.kind === "xlsx") {
        outBytes = fillXlsxTemplate(raw, placeholders, PizZip);
      } else {
        outBytes = fillDocxPhotoTemplate(raw, placeholders, photos, deps);
      }
      bundleZip.file(tplMeta.name, outBytes);
      outFiles.push({ name: tplMeta.name, bytes: outBytes });
    });

    var caseTag = [placeholders.caseYear || "", placeholders.caseSeq || ""].filter(Boolean).join("-");
    var fileName = o.zipFileName || ("路产赔补偿文书" + (caseTag ? "_" + caseTag : "") + ".zip");
    var isNode = typeof Buffer !== "undefined" && typeof process !== "undefined" && process.versions && process.versions.node;

    if (isNode) {
      var nodeBuf = bundleZip.generate({ type: "nodebuffer", compression: "DEFLATE" });
      return { fileName: fileName, files: outFiles, buffer: nodeBuf };
    }

    var blob = bundleZip.generate({ type: "blob", compression: "DEFLATE" });
    return { fileName: fileName, files: outFiles, blob: blob };
  }

  /**
   * 浏览器端触发 .zip 下载。
   */
  function downloadZipBlob(blob, fileName) {
    if (typeof document === "undefined" || !blob) return false;
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fileName || "路产赔补偿文书.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    return true;
  }

  return {
    CASE_PHOTO_SIZE: CASE_PHOTO_SIZE,
    TEMPLATE_FILES: TEMPLATE_FILES,
    escapeXml: escapeXml,
    fillXlsxTemplate: fillXlsxTemplate,
    fillDocxPhotoTemplate: fillDocxPhotoTemplate,
    exportCaseDocBundle: exportCaseDocBundle,
    downloadZipBlob: downloadZipBlob
  };
});
