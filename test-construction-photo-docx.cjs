const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { runBrowserTest } = require("./test-vms-export.cjs");

const context = { window: {}, Uint8Array, ArrayBuffer };
vm.runInNewContext(fs.readFileSync("lib/pizzip.min.js", "utf8"), context);
const PizZip = context.window.PizZip;
const engine = require("./js/docx-photo-injector.js")(PizZip);
vm.runInNewContext(fs.readFileSync("js/modules/construction-photo-docx.js", "utf8"), context);
const panel = context.window.LuzhengApp.Modules["construction-photo-docx"];
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";
const DOC = "word/document.xml";
const DOC_RELS = "word/_rels/document.xml.rels";

function template(imageMode = false) {
  const zip = new PizZip();
  zip.file("[Content_Types].xml", '<Types xmlns="' + TYPES + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>');
  zip.file("_rels/.rels", '<Relationships xmlns="' + REL + '"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file(DOC_RELS, '<Relationships xmlns="' + REL + '"><Relationship Id="rId19" Type="' + R + '/header" Target="header1.xml"/>' +
    '<Relationship Id="rId18" Type="' + R + '/image" Target="media/fixture.png"/></Relationships>');
  zip.file("word/header1.xml", '<w:hdr xmlns:w="' + W + '"><w:p><w:r><w:t>固定页眉</w:t></w:r></w:p></w:hdr>');
  zip.file("word/media/fixture.png", Uint8Array.from(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=", "base64")));
  const oldDrawing = (id, descr) => '<w:drawing><wp:inline><wp:extent cx="360000" cy="360000"/><wp:docPr id="' + id +
    '" name="占位图 ' + id + '"' + (descr ? ' descr="' + descr + '"' : "") + '/>' +
    '<a:graphic xmlns:a="' + A + '"><a:graphicData uri="' + PIC + '"><pic:pic xmlns:pic="' + PIC + '">' +
    '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="fixture.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId18"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="360000" cy="360000"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  const legacy = oldDrawing(70, "");
  const slots = Array.from({ length: 6 }, (_, index) => {
    const i = index + 1;
    if (imageMode) return '<w:r>' + oldDrawing(i, "photo_" + i) + '</w:r>';
    if (i === 1) return '<w:r><w:t xml:space="preserve">固定字 {</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>photo_1</w:t></w:r><w:r><w:t xml:space="preserve">} 尾字</w:t></w:r>';
    return '<w:r><w:t>{photo_' + i + '}</w:t></w:r>';
  });
  const rows = [0, 2, 4].map(i => '<w:tr>' + [i, i + 1].map(index =>
    '<w:tc><w:tcPr><w:tcW w:w="' + (index === 0 ? 3000 : 5000) + '" w:type="dxa"/></w:tcPr><w:p>' +
    slots[index] + '</w:p></w:tc>').join("") + '</w:tr>').join("");
  zip.file(DOC, '<w:document xmlns:w="' + W + '" xmlns:wp="' + WP + '" xmlns:r="' + R + '"><w:body>' +
    '<w:p><w:r><w:t>签字：</w:t>' + legacy + '</w:r></w:p>' +
    '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr>' +
    '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="5000"/></w:tblGrid>' + rows + '</w:tbl>' +
    '<w:p><w:r><w:t>日期：</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId19"/>' +
    '<w:pgMar w:top="1440"/></w:sectPr></w:body></w:document>');
  return zip;
}

function bytes(zip) {
  return zip.generate({ type: "uint8array" });
}

async function engineTests() {
  const source = template();
  const originalXml = source.file(DOC).asText();
  const sourceBytes = bytes(source);
  const present = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(engine.inspectTemplate(sourceBytes), { present, missing: [], duplicates: [] });
  assert.throws(() => engine.inspectTemplate(Uint8Array.of(208, 207, 17, 224)), /另存为标准/);
  const resolvers = [];
  const complete = [];
  const files = present.map(index => ({
    bytes: Uint8Array.of(255, 216, 255, index, 255, 217),
    width: [1280, 1600, 900, undefined, 0, -1][index - 1],
    height: [960, 900, 1200, undefined, 100, 100][index - 1]
  }));
  const pending = panel.compressInOrder(files, file => new Promise(resolve => resolvers.push(() => {
    complete.push(file.bytes[3]);
    resolve(file);
  })));
  resolvers.reverse().forEach(resolve => resolve());
  const photos = await pending;
  assert.deepEqual(complete, [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(Array.from(panel.fillEmptySlots([photos[0], null, photos[2], null], photos.slice(3, 5))), [photos[0], photos[3], photos[2], photos[4]]);
  const output = engine.injectPhotos(sourceBytes, photos);
  assert.deepEqual(Array.from(output.slice(0, 2)), [80, 75]);
  const exported = new PizZip(output);
  const xml = exported.file(DOC).asText();
  const rels = exported.file(DOC_RELS).asText();
  const embeddings = [...xml.matchAll(/r:embed="(rId\d+)"/g)].map(match => match[1]).filter(id => id !== "rId18");
  assert.deepEqual(embeddings, ["rId20", "rId21", "rId22", "rId23", "rId24", "rId25"]);
  for (const [index, id] of embeddings.entries()) {
    const file = "slot_" + (index + 1) + ".jpg";
    assert.ok(rels.includes('Id="' + id + '" Type="' + R + '/image" Target="media/' + file + '"'));
    assert.deepEqual(Array.from(exported.file("word/media/" + file).asUint8Array()), Array.from(files[index].bytes));
  }
  assert.match(exported.file("[Content_Types].xml").asText(), /Extension="jpg" ContentType="image\/jpeg"/);
  const drawingIds = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map(match => Number(match[1]));
  assert.deepEqual(drawingIds, [70, 71, 72, 73, 74, 75, 76]);
  assert.equal([...rels.matchAll(/\bId="/g)].length, new Set([...rels.matchAll(/\bId="([^"]+)"/g)].map(match => match[1])).size);
  assert.equal(exported.file("word/header1.xml").asText(), source.file("word/header1.xml").asText());
  assert.equal(exported.file("_rels/.rels").asText(), source.file("_rels/.rels").asText());
  const restored = xml.replace(/<\/w:t><w:drawing xmlns:w="[^"]+">[\s\S]*?<\/w:drawing><w:t[^>]*>/g, "");
  assert.equal(restored, originalXml.replace("固定字 {", "固定字 ").replace(">photo_1<", "><").replace("} 尾字", " 尾字").replace(/\{photo_[2-6]\}/g, ""));
  const expectedSizes = [1684800, 1263600, 2995200, 1684800, 1684800, 1684800]
    .map(height => [2246400, height]);
  const sizes = pattern => [...xml.matchAll(pattern)].slice(1).map(match => match.slice(1).map(Number));
  assert.deepEqual(sizes(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g), expectedSizes);
  assert.deepEqual(sizes(/<a:ext cx="(\d+)" cy="(\d+)"\/>/g), expectedSizes);
  assert.equal([...xml.matchAll(/<a:picLocks noChangeAspect="1"\/>/g)].length, 6);

  for (const fixture of [template(), template(true)]) {
    const input = bytes(fixture);
    assert.deepEqual(engine.inspectTemplate(input), { present, missing: [], duplicates: [] });
    const four = new PizZip(engine.injectPhotos(input, photos.slice(0, 4)));
    assert.doesNotMatch(four.file(DOC).asText(), /photo_[1-6]/);
    assert.equal([...four.file(DOC).asText().matchAll(/r:embed=/g)].length, 5);
    assert.equal(four.file("word/media/slot_5.jpg"), null);
    assert.equal(four.file("word/media/slot_6.jpg"), null);
  }
  source.remove(DOC_RELS);
  const xmlNoRelations = originalXml.replace('<w:headerReference w:type="default" r:id="rId19"/>', "")
    .replace(/<w:drawing>[\s\S]*?<\/w:drawing>/, "");
  source.file(DOC, xmlNoRelations);
  const noRelations = new PizZip(engine.injectPhotos(bytes(source), [photos[0]]));
  assert.match(noRelations.file(DOC_RELS).asText(), /Id="rId1"/);
  assert.equal(noRelations.file(DOC_RELS).asText().endsWith("</Relationships>"), true);
  const missing = template();
  missing.file(DOC, originalXml.replace("{photo_6}", ""));
  assert.deepEqual(engine.inspectTemplate(bytes(missing)).missing, [6]);
  assert.throws(() => engine.injectPhotos(bytes(missing), photos), /缺少/);
  console.log("PASS: 拆分锚点、占位图、六图异步顺序、空格、等比、关系／MIME／ID、原文和版式保持");
}

async function browserTests(encoded) {
  const app = window.LuzhengApp;
  const api = app.Modules["construction-photo-docx"];
  let databaseWrites = 0, localWrites = 0;
  const tx = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (names, mode, options) {
    if (mode === "readwrite") databaseWrites++;
    return tx.call(this, names, mode, options);
  };
  Storage.prototype.setItem = Storage.prototype.removeItem = function () { localWrites++; throw new Error("施工照片不能写入 Web Storage"); };
  const fetchResult = window.fetch.bind(window);
  window.fetch = function (resource, options) {
    if (resource === "/result") return fetchResult(resource, options);
    throw new Error("施工照片功能不能请求网络");
  };
  function check(value, message) {
    if (!value) throw new Error(message);
  }
  async function until(test, message) {
    for (let i = 0; i < 60; i++) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(message + "。当前提示：" + document.querySelector(".cpd [role=status]")?.textContent);
  }
  const ui = () => document.querySelector(".cpd");
  const buttons = (text, root = ui()) => [...root.querySelectorAll("button")].find(button => button.textContent === text);
  const close = () => [...document.querySelectorAll(".modal-close-btn")].at(-1).click();
  function choose(input, files) {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
  }
  app.ProjectConfig = { getScopeFilter: () => ({ orgId: "测试甲", projectId: "示例项目甲", squadId: "示例队甲" }) };
  api.openModal();
  await until(() => !buttons("导入 / 替换 .docx 母版").disabled, "打开母版面板");
  check(databaseWrites === 0 && localWrites === 0, "初次打开零写盘");
  check(!(await indexedDB.databases()).some(db => db.name === "luzheng-construction-photo-docx"), "只读探测没有创建数据库");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const body = document.querySelector(".modal-body");
    check(innerWidth === 390 && body.scrollWidth <= body.clientWidth, theme + "窄屏无横向溢出");
  }
  const buffer = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const tpl = new File([buffer], "测试日养.docx");
  choose(ui().querySelector('input[accept^=".docx"]'), [tpl]);
  await until(() => ui().textContent.includes("已导入 测试日养.docx"), "导入后的模板状态");
  buttons("专项检查表").click();
  check(ui().textContent.includes("未导入母版") && ui().textContent.includes("图6"), "两类母版独立");
  buttons("日养检查表").click();
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  const image = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  const photoPicker = ui().querySelector('input[accept="image/*"]');
  const cards = () => ui().querySelectorAll(".cpd-slot");
  buttons("选照片", cards()[0]).click();
  choose(photoPicker, [new File([image], "先选.png", { lastModified: 9000 })]);
  await until(() => cards()[0].querySelector("img") && !buttons("批量补空位").disabled, "直选照片");
  buttons("批量补空位").click();
  choose(photoPicker, [new File([image], "后选.png", { lastModified: 1000 })]);
  await until(() => cards()[1].querySelector("img") && !buttons("互换模式").disabled, "批量补空位");
  cards()[0].querySelector(".cpd-thumb").click();
  check(!!document.querySelector(".modal-panel.is-fullscreen .cpd-preview img"), "全屏缩略图预览");
  close();
  buttons("互换模式").click();
  buttons("选择互换", cards()[0]).click();
  buttons("选择互换", cards()[2]).click();
  await until(() => cards()[2].querySelector("img") && !cards()[0].querySelector("img"), "互换写盘");
  close();
  const before = databaseWrites;
  api.openModal();
  await until(() => cards()[2].querySelector("img") && !buttons("导出 / 分享 .docx").disabled, "关闭再打开恢复模板和草稿");
  check(databaseWrites === before && localWrites === 0, "恢复母版与草稿零写盘");
  const slots = await app.FileStore.getConstructionPhotoRecord(JSON.stringify(["测试甲", "示例项目甲", "示例队甲", "daily", "draft"]));
  check(slots.slots[1].blob.type === "image/jpeg" && slots.slots[2].width === 1280 && slots.slots[2].height === 720, "真实 Canvas JPEG 压缩");
  let downloaded;
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false });
  HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
  buttons("导出 / 分享 .docx").click();
  await until(() => downloaded, "无网下载");
  check(/^日养施工检查表_\d{8}_\d{4}\.docx$/.test(downloaded), "导出文件名");
  let shared;
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(navigator, "share", { configurable: true, value: payload => { shared = payload; return Promise.resolve(); } });
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: true } });
  await until(() => !buttons("导出 / 分享 .docx").disabled, "文档已生成");
  buttons("导出 / 分享 .docx").click();
  await until(() => shared, "系统分享");
  check(shared.files[0].name === downloaded, "系统分享相同文件");
  const output = new PizZip(await shared.files[0].arrayBuffer());
  const xml = new DOMParser().parseFromString(output.file("word/document.xml").asText(), "application/xml");
  check(!xml.querySelector("parsererror"), "插图后的 Word XML 可解析");
  check(databaseWrites === before, "导出零写盘");
  check((await indexedDB.databases()).map(db => db.name).join() === "luzheng-construction-photo-docx", "模板和照片只进独立文件库");
  close();
  app.ProjectConfig = { getScopeFilter: () => ({ orgId: "测试乙", projectId: "示例异构项目", squadId: "示例队乙" }) };
  api.openModal();
  await until(() => !buttons("导入 / 替换 .docx 母版").disabled, "读取异构中队");
  check(ui().textContent.includes("未导入母版") && !ui().querySelector(".cpd-slot img"), "异构作用域隔离");
  check(databaseWrites === before && localWrites === 0, "只读换队零写盘");
}

async function main() {
  await engineTests();
  const files = ["js/ui.js", "js/fileStore.js", "lib/pizzip.min.js", "js/docx-photo-injector.js", "js/modules/vms-inspection.js", "js/modules/construction-photo-docx.js"];
  const sw = fs.readFileSync("sw.js", "utf8");
  assert.ok([...files, "css/styles.css"].every(asset => sw.includes('"./' + asset + '"')), "离线资源齐备");
  await runBrowserTest({
    scriptPaths: files, assets: [...files, "css/styles.css"], test: browserTests,
    argument: Buffer.from(bytes(template())).toString("base64"), viewport: { width: 390, height: 844 },
    extraHead: '<link rel="stylesheet" href="/css/styles.css">', body: '<div id="modal-root"></div>'
  });
  console.log("PASS: 双主题 390px、打开零写盘、上传与无网下载、Canvas、互换与草稿恢复、作用域隔离");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
