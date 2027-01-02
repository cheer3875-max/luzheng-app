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
  const expectedSizes = Array.from({ length: 6 }, () => [3024000, 2268000]);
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
  console.log("PASS: 拆分锚点、占位图、六图异步顺序、空格、固定尺寸、关系／MIME／ID、原文和版式保持");
}

async function browserTests({ encoded, encodedChecks }) {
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
  close();
  const checks = app.Modules["patrol-checks"];
  const route = app.PatrolRouteUI;
  const date = app.Utils.formatDateOnly(new Date());
  const scope = app.ProjectConfig.getScopeFilter();
  const shift = { shiftId: "fixture-shift", shiftDate: date, shiftType: "morning" };
  let duty = shift;
  app.Modules["shift-stats"] = {
    getCurrentShiftContext: () => ({ date, shiftKey: "morning" }),
    getActivePatrolShiftContext: () => duty
  };
  app.ProjectConfig.matchesScope = (item, current) =>
    Object.keys(current).every(key => !item[key] || current[key] === item[key]);
  const site = { ...scope, id: "fixture-work", entryStatus: "已进场", status: "在施", title: "示例施工作业",
    safetyOfficer: "联系人甲", ownerPhone: "000 0000-0000", lanes: "第一车道、第三车道、应急车道" };
  const overdue = { ...scope, id: "fixture-overdue", entryStatus: "未进场", status: "待查", date: "2001-01-01" };
  const data = { constructionSites: [site, overdue], constructionActionLogs: [] };
  const makeRun = (id, context, status = "active") => ({
    ...scope, ...context, id, status, templateName: "示例路线", headerRouteLines: [], entries: [],
    startedAt: date + "T08:00:00+08:00", updatedAt: Date.now(), collapsedConstructionIds: []
  });
  let runs = [makeRun("fixture-trip", shift)];
  let writes = 0, routeWrites = 0;
  app.getData = () => data;
  app.commitData = () => { writes++; return true; };
  app.Storage = { saveData: () => localStorage.setItem("fixture-render", "unexpected") };
  app.CustomDB = {
    getPatrolRouteRuns: () => structuredClone(runs),
    getPatrolRouteTemplates: () => [],
    getVmsConfig: () => ({ boards: [] }),
    savePatrolRouteRun: run => {
      routeWrites++;
      runs = [...runs.filter(item => item.id !== run.id), structuredClone(run)];
      return run;
    }
  };
  app.UI.showToast = () => {};

  const management = document.body.appendChild(document.createElement("div"));
  const patrol = document.body.appendChild(document.createElement("div"));
  function renderManagement() {
    management.replaceChildren();
    checks.render(management, { hideServiceArea: true, onRerender: renderManagement });
  }
  renderManagement();
  route.renderInlineTimeline(patrol, shift);
  await until(() => patrol.querySelector(".pr-site-card-v2 .construction-actions"), "巡查页批次渲染共享操作栏");
  const managementCard = () => management.querySelector(".pc-site-card");
  const patrolCard = () => patrol.querySelector(".pr-site-card-v2");
  const toolbarLabels = card => [...card.querySelector(".construction-actions").children].map(el => el.textContent);
  for (const getCard of [managementCard, patrolCard]) {
    const card = getCard();
    check(toolbarLabels(card).join("|") === "检查|整改|导表|发群|更多 ▾" && !/正常已查|问题整改/.test(toolbarLabels(card).join("|")), "两页五颗胶囊与顺序");
    check(!/0000|①超|①超 2 3/.test(card.textContent) && card.textContent.includes("联系人甲"), "两页联系人脱敏且移除迷你车道");
    const dial = card.querySelector(".construction-phone");
    check(dial.getAttribute("href") === "tel:00000000000" && dial.getAttribute("aria-label") === "拨打联系人电话", "拨号号码清洗和无障碍标签");
    check(dial.offsetWidth >= 44 && dial.offsetHeight >= 44, "拨号热区至少 44×44");
    check([...card.querySelectorAll(".construction-lane-danger")].map(el => el.textContent).join(",") === "第一车道,第三车道,应急车道", "语义车道与高风险颜色");
    buttons("导表", card).click();
    await until(() => ui() && !buttons("导入 / 替换 .docx 母版").disabled, "两页直接打开六图导表");
    check(ui().querySelectorAll(".cpd-slot").length === 6, "导表提供六图位置");
    close();
  }

  const menu = () => document.querySelector(".construction-more-menu");
  const more = card => buttons("更多 ▾", card);
  more(managementCard()).click();
  check(menu()?.parentNode === document.body && !/插入巡查/.test(menu().textContent), "管理菜单挂到顶层且移除手动插入");
  document.body.click();
  check(!menu(), "外部点击关闭菜单");
  more(patrolCard()).click();
  check(menu()?.parentNode === document.body && !/插入巡查/.test(menu().textContent), "巡查菜单挂到顶层且移除手动插入");
  window.dispatchEvent(new Event("resize"));
  check(!menu(), "调整窗口关闭菜单");
  more(patrolCard()).click();
  document.dispatchEvent(new Event("scroll"));
  check(!menu(), "滚动关闭菜单");

  const fixtureClip = document.createElement("div");
  fixtureClip.style.cssText = "position:fixed;bottom:8px;right:16px;height:38px;overflow:hidden;z-index:1";
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:fixed;bottom:52px;right:0;height:260px;width:220px;z-index:9";
  const fixtureToolbar = document.createElement("div");
  checks.appendConstructionActionButtons(fixtureToolbar, site);
  fixtureClip.appendChild(fixtureToolbar);
  const modalBody = document.createElement("div");
  modalBody.append(fixtureClip, overlay);
  const closeFixture = app.UI.openModal({ title: "浮层测试", bodyEl: modalBody });
  more(fixtureToolbar).click();
  const popup = menu().getBoundingClientRect();
  const trigger = more(fixtureToolbar).getBoundingClientRect();
  check(popup.bottom <= trigger.top && popup.top >= 0 && popup.right <= innerWidth, "390×844 底部向上翻转且没有越界");
  check(menu().contains(document.elementFromPoint(popup.left + 12, popup.top + 12)), "菜单越过裁剪容器与遮挡层可点击");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check(!menu() && fixtureClip.isConnected && document.activeElement === more(fixtureToolbar), "Escape 仅收起菜单并归还焦点");
  more(fixtureToolbar).click();
  closeFixture();
  await until(() => !menu(), "关闭所属弹窗自动清理浮层");

  const luminance = color => color.match(/\d+/g).slice(0, 3).map(value => {
    const srgb = Number(value) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    for (const card of [managementCard(), patrolCard()]) {
      const bar = card.querySelector(".construction-actions");
      check(bar.scrollWidth <= bar.clientWidth && bar.lastElementChild.offsetTop === bar.firstElementChild.offsetTop, theme + "五颗胶囊单行无溢出");
      for (const el of card.querySelectorAll(".construction-action, .construction-lane-pill")) {
        const style = getComputedStyle(el);
        const levels = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
        check((levels[0] + 0.05) / (levels[1] + 0.05) >= 4.5, theme + "胶囊达到 AA");
      }
    }
  }
  check(!writes && !routeWrites && databaseWrites === before && localWrites === 0 && !site.lastCheckedAt, "两页渲染、浮层和导表零写盘");

  function submitCheck(card, text = "检查") {
    buttons(text, card).click();
    const dialog = document.querySelector(".modal-panel");
    check(!ui() && dialog.querySelector(".modal-title").textContent === "施工检查", "检查打开独立确认弹窗");
    check(dialog.scrollWidth <= dialog.clientWidth, "检查弹窗在 390px 无横向溢出");
    dialog.querySelector('input[inputmode="numeric"]').value = "905";
    buttons("确认检查", dialog).click();
  }
  submitCheck(managementCard());
  const record = runs[0].entries[0];
  check(writes === 1 && routeWrites === 1 && site.lastCheckResult === "正常"
    && buttons("已查 ✓", managementCard()), "施工管理页确认保存并自动插入");
  check(record?.linkedConstructionIds[0] === site.id && record.entryType === "construction_check"
    && record.arrivedAt.endsWith("09:05:00+08:00") && record.leftAt.endsWith("09:20:00+08:00")
    && record.note.includes("许可证件真实有效"), "巡查记录沿用模板、检查时间及关联 ID");
  runs = [...runs.map(run => ({ ...run, status: "finished" })), makeRun("fixture-second-trip", shift)];
  submitCheck(patrolCard());
  check(writes === 2 && routeWrites === 1 && runs.flatMap(run => run.entries).length === 1, "同一班次跨页、跨趟复查不新增");
  duty = { ...shift, shiftId: "fixture-next-shift", shiftType: "late" };
  runs.push(makeRun("fixture-next-trip", duty));
  submitCheck(managementCard(), "已查 ✓");
  check(routeWrites === 2 && runs.find(run => run.shiftId === duty.shiftId).entries.length === 1, "新班次可正常插入");
  const other = { ...site, id: "fixture-other-scope", projectId: "示例异构项目乙" };
  check(route.recordConstructionCheckForDuty(other, { startAt: record.arrivedAt, endAt: record.leftAt }) === null
    && routeWrites === 2, "跨项目施工不写入本班巡查");
  duty = { ...shift, shiftId: "fixture-shift-without-trip" };
  submitCheck(managementCard(), "已查 ✓");
  const standalone = runs.find(run => run.shiftId === duty.shiftId);
  check(routeWrites === 3 && standalone?.entries.length === 1 && standalone.status === "finished",
    "执勤班次尚无路线时保留检查记录，不创建进行中的路线");

  const legacyLanes = document.createElement("div");
  checks.appendConstructionLanePills(legacyLanes, { lanes: "①超 2 3" });
  check([...legacyLanes.children].map(el => el.textContent).join(",") === "第一车道,第二车道,第三车道", "旧版车道缩写只显示语义胶囊");

  duty = null;
  submitCheck(managementCard(), "已查 ✓");
  check(writes === 5 && routeWrites === 3 && databaseWrites === before && localWrites === 0, "非执勤只保存检查状态");

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const futureDate = app.Utils.formatDateOnly(tomorrow);
  const fixtureSite = (title, fields) => ({ ...scope, id: title, title, ...fields });
  const toEnter = fixtureSite("示例未来报备", { status: "在施", entryStatus: "已进场", date: futureDate });
  const toArchive = fixtureSite("示例待进场", {
    status: "未进场", entryStatus: "未进场", lastCheckResult: "正常", lastCheckShiftDate: date,
    lastCheckShiftKey: "morning", lastCheckedAt: date + "T09:05:00+08:00", countedShiftTokens: [date + "_morning"],
    rectifyLogs: [{ problem: "示例整改" }], rectifyPdfs: [{ id: "fixture-pdf", fileName: "示例附件.pdf" }]
  });
  const rectify = fixtureSite("示例待整改", { status: "待整改" });
  const setup = fixtureSite("示例布设", { status: "布设中" });
  const exiting = fixtureSite("示例撤场中", { status: "撤场中" });
  const withdrawn = fixtureSite("示例已撤场", { status: "已撤场" });
  const neverEntered = fixtureSite("示例历史不进场", { status: "已结束", exitStatus: "未进场（已归档）", updatedAt: Date.now() });
  const foreign = { ...toArchive, id: "fixture-foreign", title: "示例其他项目", projectId: "示例其他项目" };
  data.constructionSites.push(toEnter, toArchive, rectify, setup, exiting, withdrawn, neverEntered, foreign);
  data.constructionActionLogs.push({ siteId: toArchive.id, shiftId: date + "_morning", isCounted: true });
  app.ConstructionStatRules = {
    getActiveRule: () => null,
    readConstructionWorkType: () => "unclassified",
    getActionFeedbackText: () => "",
    evaluateConstructionCount: () => ({ count: 0, countedIds: [] })
  };

  const tabs = () => [...management.querySelectorAll(".pc-status-switch button")];
  const summaryText = () => management.querySelector(".pc-summary-main span").textContent;
  const cardFor = (container, title) => [...container.querySelectorAll(".pc-site-card, .pr-site-card-v2")]
    .find(card => card.querySelector("h3, .pr-leg-cons-title")?.textContent === title);
  const managementFor = site => cardFor(management, site.title);
  const checkSummary = (checked, noEntry) => check(summaryText() === `施工汇总 · 已查 ${checked} / 未进场 ${noEntry}`, "顶部汇总口径");
  const tabLabels = () => tabs().map(button => button.textContent).join("|");
  const checkPendingCard = card => {
    check(card && [...card.querySelectorAll("button")].map(button => button.textContent).join("|") === "已进场|不进场", "待进场卡片只渲染两个操作按钮");
    check(!/本班已查|已计入统计|最近检查/.test(card.textContent), "待进场卡片隐藏检查状态");
  };
  renderManagement();
  check(tabLabels() === "待查 (6)|已撤场 (3)", "仅两个分栏且状态归属完整");
  check([site, toEnter, toArchive, rectify, setup, exiting].every(managementFor) && !managementFor(foreign), "待查包含在施与计划并按项目隔离");
  checkSummary(1, 1);
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const [first, second] = tabs().map(button => button.getBoundingClientRect());
    check(first.top === second.top && Math.abs(first.width - second.width) < 1 && second.right <= innerWidth, theme + "双栏单行等宽无溢出");
    tabs()[1].click();
    check(managementFor(withdrawn).querySelector(".pc-site-head > .pc-cap-pill").textContent === "已撤场" &&
      managementFor(neverEntered).querySelector(".pc-site-head > .pc-cap-pill").textContent === "未进场", "归档分栏显示独立状态徽章");
    check(!managementFor(rectify) && !managementFor(toEnter), "归档分栏排除未归档记录");
    tabs()[0].click();
    checkPendingCard(managementFor(toEnter));
    checkPendingCard(managementFor(toArchive));
  }

  runs = [makeRun("fixture-pending-trip", shift)];
  route.renderInlineTimeline(patrol, shift);
  const patrolFor = site => cardFor(patrol, site.title);
  await until(() => patrolFor(toEnter) && patrolFor(toArchive), "巡查页渲染未来与待进场施工");
  checkPendingCard(patrolFor(toEnter));
  checkPendingCard(patrolFor(toArchive));
  check(!patrolFor(neverEntered) && !patrolFor(foreign) && !patrolFor(withdrawn), "巡查待办排除归档及其他项目");
  check(writes === 5 && routeWrites === 3 && localWrites === 0, "渲染与来回切换分栏零写盘");

  buttons("已进场", managementFor(toEnter)).click();
  check(toEnter.status === "在施" && toEnter.entryStatus === "已进场" && tabLabels() === "待查 (6)|已撤场 (3)", "未来报备确认进场后留在待查");
  check(toolbarLabels(managementFor(toEnter)).join("|") === "检查|整改|导表|发群|更多 ▾", "确认进场立即解锁完整操作栏");
  checkSummary(1, 1);

  buttons("不进场", patrolFor(toArchive)).click();
  buttons("确认归档", document.querySelector(".modal-panel")).click();
  await until(() => !patrolFor(toArchive), "不进场后立即移出巡查待办");
  renderManagement();
  check(toArchive.entryStatus === "不进场" && toArchive.status === "已结束" && !managementFor(toArchive), "不进场移出待查");
  check(tabLabels() === "待查 (5)|已撤场 (4)", "不进场同步更新双栏计数");
  checkSummary(1, 2);
  tabs()[1].click();
  const archivedCard = managementFor(toArchive);
  check(archivedCard.querySelector(".pc-site-head > .pc-cap-pill").textContent === "未进场" &&
    buttons("删除", archivedCard), "未进场归档保留基本信息与删除操作");
  buttons("恢复待进场", archivedCard).click();
  check(!managementFor(toArchive), "误操作恢复后移出归档分栏");
  checkSummary(1, 1);
  tabs()[0].click();
  checkPendingCard(managementFor(toArchive));
  check(writes === 8 && routeWrites === 3 && databaseWrites === before && localWrites === 0, "仅显式进场、归档和恢复保存数据");

  const checksSource = new TextDecoder().decode(Uint8Array.from(atob(encodedChecks), char => char.charCodeAt(0)));
  for (const oldSelection of ["planned", "rectify"]) {
    const source = checksSource.replace('let siteFilter = "active"', `let siteFilter = "${oldSelection}"`);
    check(source !== checksSource, "历史分栏夹具已注入");
    window.eval(source);
    const legacyView = document.createElement("div");
    app.Modules["patrol-checks"].render(legacyView, { hideServiceArea: true });
    check(legacyView.querySelector('.pc-status-switch [aria-pressed="true"]')?.textContent === "待查 (6)", "历史分栏在内存中回退到待查");
  }
  app.Modules["patrol-checks"] = checks;
  check(writes === 8 && routeWrites === 3 && localWrites === 0, "历史分栏回退零写盘");
}

async function main() {
  await engineTests();
  const files = ["js/utils.js", "js/ui.js", "js/modules/construction-risk-engine.js", "js/modules/numeric-inputs.js", "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js", "js/modules/patrol-construction-summary.js", "js/modules/patrol-checks.js", "js/fileStore.js", "lib/pizzip.min.js", "js/docx-photo-injector.js", "js/modules/vms-inspection.js", "js/modules/construction-photo-docx.js"];
  const sw = fs.readFileSync("sw.js", "utf8");
  assert.ok([...files, "css/styles.css"].every(asset => sw.includes('"./' + asset + '"')), "离线资源齐备");
  await runBrowserTest({
    scriptPaths: files, assets: [...files, "css/styles.css"], test: browserTests,
    argument: {
      encoded: Buffer.from(bytes(template())).toString("base64"),
      encodedChecks: fs.readFileSync("js/modules/patrol-checks.js").toString("base64")
    },
    viewport: { width: 390, height: 844 },
    extraHead: '<link rel="stylesheet" href="/css/styles.css">', body: '<div id="modal-root"></div>'
  });
  console.log("PASS: 双主题 390px、双栏与历史回退、双页待进场操作、进场和归档恢复、施工汇总、零写盘、导表与浮层、巡查记录去重");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
