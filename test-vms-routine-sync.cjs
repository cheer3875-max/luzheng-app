const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { runBrowserTest } = require("./test-vms-export.cjs");

async function browserTests() {
  function check(value, message) { if (!value) throw new Error(message); }
  function button(root, label) {
    const result = [...root.querySelectorAll("button")].find(node => node.textContent === label);
    check(result, "缺少按钮 " + label);
    return result;
  }
  const app = window.LuzhengApp;
  const db = app.CustomDB;
  const routine = app.Modules.routine;
  const vms = app.Modules["vms-inspection"];
  app.UI.showToast = () => {};
  const date = routine.getVmsToday();
  const host = document.querySelector("main");
  let data = app.Storage.loadData();
  app.getData = () => data;
  app.renderCurrentTab = () => {
    host.replaceChildren();
    routine.render(host);
  };
  let failSave = false;
  let fullRenders = 0;
  app.commitData = options => {
    if (failSave || !app.Storage.saveData(data)) return false;
    if (!options || !options.skipRender) { fullRenders++; app.renderCurrentTab(); }
    return true;
  };
  const base = { order: 1, cycle: "daily", completed: false };
  data.routine.items = [
    { ...base, id: "example-tag", title: "占位语义登记", taskTag: "vms_check" },
    { ...base, order: 2, id: "example-legacy", title: "占位可变情报板登记" },
    { ...base, order: 3, id: "example-other", title: "占位情报板周边", taskTag: "other" },
    { ...base, order: 4, id: "example-scope", title: "占位异组情报板", squadId: "unrelated" }
  ];
  const task = id => data.routine.items.find(item => item.id === id);
  const card = title => [...host.querySelectorAll(".routine-check-card")].find(item => item.querySelector(".routine-title").textContent === title);
  check(routine.isVmsRoutineTask(task("example-tag")) && routine.isVmsRoutineTask(task("example-legacy")) &&
    !routine.isVmsRoutineTask(task("example-other")), "显式标签和旧标题兼容");
  const boards = ["point-alpha", "point-beta"].map((id, order) => ({
    id, name: "占位板 " + (order + 1), enabled: true, order, direction: "双向", stake: "K100+500"
  }));
  check(db.saveVmsConfig({ boards }), "写入点位配置");
  const save = (id, shiftKey, content = "占位标语") => db.saveVmsItem(date, id, { shiftKey, content, reportTime: "09:05" });
  const tagId = "example-tag", legacyId = "example-legacy";
  check(save("point-alpha", "morning"), "早班录入");
  check(!task(tagId).completed && !task(legacyId).completed, "未齐不勾选");
  check(save("point-beta", "middle", ""), "允许旧数据空内容");
  check(!task(tagId).completed, "空内容不算完成");
  check(save("point-beta", "middle"), "中班补齐");
  check(task(tagId).completed && task(legacyId).completed && task(tagId).vmsCompletion.source === "auto", "跨班全部完成自动勾选");
  check(!task("example-other").completed && !task("example-scope").completed, "显式其他类型和异组不联动");
  check(fullRenders === 0, "自动联动不重绘巡查或固定工作主区");
  data = app.Storage.loadData();
  check(task(tagId).taskTag === "vms_check" && task(tagId).vmsCompletion.source === "auto", "重载保留标签和自动来源");
  const completedSnapshot = structuredClone(data);
  check(db.revokeVmsItem(date, "point-beta"), "撤销登记");
  check(!task(tagId).completed && !task(legacyId).completed, "自动勾选回退");
  const merged = app.Storage.mergeBackupPayload({ data: data }, { data: completedSnapshot });
  const mergedTag = merged.data.routine.items.find(item => item.id === tagId);
  check(!mergedTag.completed, "同步旧包不会恢复比其更新的自动勾选");

  app.renderCurrentTab();
  [...host.querySelectorAll("button")].find(node => /^(?:日常参考|参考)$/.test(node.textContent.trim())).click();
  const dbBefore = localStorage.getItem(db.STORAGE_KEY);
  card("占位语义登记").click();
  check(task(tagId).completed && task(tagId).vmsCompletion.source === "manual", "手动勾选有独立来源");
  check(localStorage.getItem(db.STORAGE_KEY) === dbBefore, "手动勾选保持台账原始字节");
  check(card("占位语义登记").textContent.includes("情报板 1/2 · 已手动完结"), "卡片显示真实进度及手动标识");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const current = card("占位语义登记");
    const actions = current.querySelector(".vms-routine-actions");
    check(window.innerWidth === 390 && window.innerHeight === 844 && actions.scrollWidth <= actions.clientWidth + 1 &&
      current.getBoundingClientRect().right <= 390, "390×844 两主题卡片无横向溢出 " + theme);
  }

  const buttonOpen = button(card("占位语义登记"), "总览 / 补录");
  buttonOpen.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
  buttonOpen.click();
  const drawer = document.querySelector(".vms-drawer");
  check(drawer.textContent.includes("已手动完结") && drawer.textContent.includes("未登记"), "总览保留手动完结及未录点位");
  check(task(tagId).completed, "操作按钮及其键盘事件不触发勾选");
  drawer.closest(".modal-panel").querySelector(".modal-close-btn").click();
  let copied = "";
  app.Utils.copyText = async (text) => { copied = text; return true; };
  button(card("占位语义登记"), "复制文本").click();
  await Promise.resolve();
  check(copied.includes("占位标语") && copied.includes("未登记"), "固定工作卡片直接复制");
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false });
  let downloaded;
  HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
  const exportButton = button(card("占位语义登记"), "导出 .docx");
  exportButton.click();
  for (let i = 0; i < 60 && exportButton.disabled; i++) await new Promise(resolve => setTimeout(resolve, 30));
  check(downloaded && downloaded.endsWith("（GH-JK-3-001）.docx") && task(tagId).completed, "卡片直接导出下载且不误勾选");
  card("占位语义登记").click();
  check(!task(tagId).completed && localStorage.getItem(db.STORAGE_KEY) === dbBefore, "手动取消也保持台账原始字节");

  card("占位语义登记").click();
  check(save("point-beta", "middle"), "补齐第二次");
  check(db.revokeVmsItem(date, "point-beta"), "再撤销第二次");
  check(task(tagId).completed && task(tagId).vmsCompletion.source === "manual" &&
    !task(legacyId).completed, "撤销只回退自动勾选，保护手动完结");
  failSave = true;
  check(save("point-beta", "night"), "主库写入失败时保留已保存的台账");
  check(!task(legacyId).completed && db.getVmsDay(date).items["point-beta"].content === "占位标语", "联动失败回滚固定工作内存");
  failSave = false;
  let writes = 0;
  const originalSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (...args) { writes++; return originalSet.apply(this, args); };
  app.renderCurrentTab();
  routine.getRadarAlertSummary();
  vms.getVmsProgress(db.getVmsConfig(), db.getVmsDay(date));
  check(writes === 0 && !task(legacyId).completed, "渲染齐全的台账不会自动补写固定工作");
  Storage.prototype.setItem = originalSet;
}

async function testOfflineAssets() {
  const origin = "https://fixture.invalid/";
  const expected = ["lib/pizzip.min.js", "lib/docxtemplater.min.js", "js/modules/vms-inspection.js", "assets/templates/vms-template.docx"];
  const handlers = {}, entries = new Map();
  const cache = {
    match: req => entries.get(key(req))?.clone(),
    put: (req, res) => { entries.set(key(req), res.clone()); },
    keys: () => [...entries.keys()]
  };
  function key(req) { return new URL(typeof req === "string" ? req : req.url, origin).href; }
  const suffixType = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".png": "image/png", ".svg": "image/svg", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  let offline = false;
  let networks = 0;
  let activated = false;
  const self = {
    location: new URL(origin), registration: { scope: origin },
    addEventListener: (event, callback) => { handlers[event] = callback; },
    skipWaiting: async () => { activated = true; }
  };
  const fetch = async function (request) {
    networks++;
    if (offline) throw new Error("测试断网");
    const uri = decodeURIComponent(new URL(request.url).pathname.slice(1)) || "index.html";
    const doc = fs.readFileSync(path.join(__dirname, uri));
    return new Response(doc, { headers: { "Content-Type": suffixType[path.extname(uri)] || "application/octet-stream" } });
  };
  const worker = fs.readFileSync(path.join(__dirname, "sw.js"), "utf8");
  vm.runInNewContext(worker, {
    self, URL, Request, Response, fetch, AbortController, setTimeout, clearTimeout,
    caches: { has: async () => false, open: async () => cache, delete: async () => false }
  });
  let pending;
  handlers.install({ waitUntil: operation => { pending = operation; } });
  await pending;
  assert.ok(activated);
  offline = true;
  const before = networks;
  for (const url of ["", "index.html", ...expected]) {
    const address = new URL(url, origin);
    assert.ok(entries.has(address.href), "预缓存缺少 " + url);
    handlers.fetch({ request: new Request(address), respondWith: response => { pending = response; } });
    assert.ok((await pending).ok, "断网读取失败 " + url);
  }
  assert.equal(networks, before, "断网入口及 VMS 资源均命中缓存");
  const changelog = fs.readFileSync(path.join(__dirname, "js/data/changelog.js"), "utf8");
  const version = changelog.match(/APP_VERSION = "(v\d+\.\d+\.\d+)"/);
  assert.ok(version, "缺少应用版本");
  assert.ok(worker.includes('CACHE_NAME = "luzheng-workbench-cache-' + version[1] + '"'), "缓存与应用版本不一致");
}

async function main() {
  const changed = ["js/app.js", "js/storage.js", "js/data/changelog.js", "js/data/custom-db.js", "js/modules/routine.js",
    "js/modules/vms-inspection.js", "css/styles.css", "sw.js", "test-vms-patrol-match.cjs"];
  for (const name of changed) assert.ok(!fs.readFileSync(path.join(__dirname, name), "utf8").includes("(" + "?<!"), name);
  await testOfflineAssets();
  const scriptPaths = ["js/utils.js", "js/ui.js", "js/storage.js", "js/data/custom-db.js", "js/fileStore.js",
    "lib/pizzip.min.js", "lib/docxtemplater.min.js", "js/modules/numeric-inputs.js", "js/modules/routine.js", "js/modules/vms-inspection.js"];
  await runBrowserTest({ scriptPaths, assets: scriptPaths.concat("css/styles.css", "assets/templates/vms-template.docx"), test: browserTests,
    viewport: { width: 390, height: 844 }, extraHead: '<link rel="stylesheet" href="/css/styles.css">',
    body: '<main></main><div id="modal-root"></div>' });
  console.log("PASS: 跨班勾核、撤销、人工保护、双主题与零写盘；Service Worker 断网命中入口和 VMS 资源");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
