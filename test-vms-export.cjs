const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const scripts = [
  "js/utils.js", "js/storage.js", "js/data/custom-db.js", "js/fileStore.js",
  "lib/pizzip.min.js", "lib/docxtemplater.min.js", "js/modules/vms-inspection.js"
];
const templatePath = "assets/templates/vms-template.docx";

async function browserTests(templatePath) {
  function check(value, description) {
    if (!value) throw new Error(description);
  }
  const app = window.LuzhengApp;
  const db = app.CustomDB;
  const vms = app.Modules["vms-inspection"];
  const bytes = await (await fetch("/" + templatePath)).arrayBuffer();
  const source = new PizZip(bytes);
  const properties = source.file("docProps/core.xml").asText();
  check(!/ghgs-sihuixi|<cp:lastModifiedBy>|<dc:creator>/.test(properties), "隐私元数据已清理");
  check(vms.validateTemplate(bytes), "内置模板校验");
  const badTemplate = new PizZip(bytes);
  badTemplate.file("word/document.xml", badTemplate.file("word/document.xml").asText().replace("{remark}", "{unknown}"));
  let rejected;
  try { vms.validateTemplate(badTemplate.generate({ type: "uint8array" })); } catch (_) { rejected = true; }
  check(rejected, "拒绝缺少字段的模板");

  const date = "2027-01-04";
  check(!db.getVmsConfig().reminderEnabled && !db.getVmsConfig().weekdays.length, "新库等待中队配置提醒");
  check(db.saveVmsConfig({ formCode: "TEST-001" }), "保存配置");
  check(db.saveVmsPhrase("占位新增标语") && db.saveVmsPhrase("占位修改标语", "占位新增标语") &&
    db.deleteVmsPhrase("占位修改标语"), "标语增改删");
  for (const [id, name, order, enabled] of [
    ["b", "占位点位 B", 20, true], ["hidden", "占位停用点", 5, false], ["a", "占位点位 A", 10, true]
  ]) check(db.saveVmsBoard({ id, name, order, enabled, direction: "双向", stake: "K100+050" }), "写入点位");
  check(db.getVmsConfig().boards[0].stakeM === 100050, "解析桩号为米");
  check(db.saveVmsDay(date, { docRecorder: "占位记录员" }), "保存记录人");
  const full = { reportTime: "09:05", content: "占位标语", reporter: "占位上报员", recorder: "占位记录员", remark: "占位备注", shiftKey: "morning" };
  check(db.saveVmsItem(date, "a", full) && db.saveVmsItem(date, "b", full), "全量登记");
  check(db.getVmsDay(date).lastPeopleByShift.morning.reporter === "占位上报员", "同班填写人员记忆");
  const part = Object.assign({}, full, { remark: "" });

  function inspect(output, partial) {
    check(output[0] === 0x50 && output[1] === 0x4b, "PK 文件头");
    const xml = new PizZip(output).file("word/document.xml").asText();
    const document = new DOMParser().parseFromString(xml, "application/xml");
    const rows = [...document.getElementsByTagNameNS("*", "tr")].slice(1);
    check(rows.length === 2, "两条启用点位各一行");
    check(rows[0].textContent.includes("占位点位 A") && rows[1].textContent.includes("占位点位 B"), "点位排序");
    check(document.documentElement.textContent.includes("2027 年 1 月 4 日"), "日期格式");
    check(rows[0].textContent.includes("09 时 05 分"), "时间格式");
    check(!/[{}]|undefined/.test(xml), "无残留标签或 undefined");
    check(document.documentElement.textContent.includes("TEST-001"), "套用表单编号");
    if (partial) {
      const cells = [...rows[1].getElementsByTagNameNS("*", "tc")];
      check(cells.slice(1).every(cell => !cell.textContent.trim()), "未登记点位保留空单元格");
      check(!rows[0].textContent.includes("占位备注"), "空备注");
    } else {
      check(rows.every(row => row.textContent.includes("占位备注")), "已填备注完整");
    }
  }

  const built = await vms.prepareDocx(date);
  check(built.fileName === "2027.1.4本中队可变情报板路面巡查登记表（TEST-001）.docx", "导出文件名");
  inspect(built.bytes, false);
  const snapshot = db.exportPayload();
  check(db.revokeVmsItem(date, "b") && db.saveVmsItem(date, "a", part), "撤销一项，清空另一项备注");
  db.mergePayload(snapshot, "merge");
  check(!db.getVmsDay(date).items.b, "旧云副本不能复活撤销记录");
  inspect((await vms.prepareDocx(date)).bytes, true);
  const originalSet = Storage.prototype.setItem;
  let writes = 0;
  Storage.prototype.setItem = function (...args) { writes++; return originalSet.apply(this, args); };
  const text = vms.buildVmsTextSummary(date);
  check(text.includes("09 时 05 分") && /占位点位 B[^\n]*未登记/.test(text), "纯文本内容");
  check(text.indexOf("占位点位 A") < text.indexOf("占位点位 B"), "文本点位排序");
  const originalScope = app.ProjectConfig;
  app.ProjectConfig = { getScopeFilter: () => ({ orgId: "mock", projectId: "other", squadId: "mock" }) };
  check(!db.getVmsConfig().boards.length && !Object.keys(db.getVmsDay(date).items).length, "异构项目数据隔离");
  app.ProjectConfig = originalScope;
  check(writes === 0, "读取和文本构建零写盘");
  Storage.prototype.setItem = originalSet;

  const upload = new File([bytes], "占位模板.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  await vms.saveTemplate(upload);
  const savedTemplate = await app.FileStore.getFileRecord("tpl_vms_custom_docx");
  check(savedTemplate.name === upload.name && savedTemplate.blob.size === upload.size, "真实 IndexedDB 写入");
  const originalFetch = window.fetch;
  window.fetch = () => Promise.reject(new Error("自定义模板不应请求内置文件"));
  const custom = await vms.prepareDocx(date);
  check(custom.bytes[0] === 0x50, "自定义模板离线优先");
  window.fetch = originalFetch;
  await vms.restoreBuiltinTemplate();
  check(!(await vms.getCustomTemplateRecord()), "恢复默认模板");

  let shared;
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(navigator, "share", { configurable: true, value: payload => { shared = payload; return Promise.resolve(); } });
  check(await vms.deliverDocx(built) === "shared" && shared.files[0].name === built.fileName, "文件分享");
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false });
  let downloaded;
  HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
  check(await vms.deliverDocx(built) === "downloaded" && downloaded === built.fileName, "链接下载降级");
}

async function runBrowserTest({ scriptPaths, assets = scriptPaths, test, argument, viewport, extraHead = "", body = "" }) {
  const browser = [
    process.env.VMS_TEST_BROWSER,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium", "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].find(file => file && fs.existsSync(file));
  assert.ok(browser, "需要 Chromium 浏览器，亦可通过 VMS_TEST_BROWSER 指定可执行文件");
  const html = extraHead + body + scriptPaths.map(script => '<script src="/' + script + '"></script>').join("") +
    "<script>(" + test.toString() + ")(" + JSON.stringify(argument) +
    ").then(() => fetch('/result',{method:'POST',body:'PASS'}), error => fetch('/result',{method:'POST',body:error.stack||String(error)}));</script>";

  let complete;
  const result = new Promise(resolve => { complete = resolve; });
  const server = http.createServer((request, response) => {
    if (request.url === "/result" && request.method === "POST") {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", chunk => { body += chunk; });
      request.on("end", () => { response.end("OK"); complete(body); });
      return;
    }
    if (request.url === "/" || request.url === "/fixture") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      const page = viewport && request.url === "/" ?
        '<iframe title="移动端测试" src="/fixture" width="' + viewport.width + '" height="' + viewport.height + '" style="border:0"></iframe>' : html;
      response.end("<!doctype html><meta charset=utf-8>" + page);
      return;
    }
    const asset = assets.find(file => "/" + file === request.url);
    if (!asset) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", asset.endsWith(".js") ? "text/javascript; charset=utf-8" :
      (asset.endsWith(".css") ? "text/css; charset=utf-8" : "application/octet-stream"));
    fs.createReadStream(path.join(__dirname, asset)).pipe(response);
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "vms-export-test-"));
  const processArgs = ["--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--user-data-dir=" + profile, "http://127.0.0.1:" + server.address().port + "/"];
  const child = spawn(browser, processArgs, { stdio: "ignore", windowsHide: true });
  child.on("error", error => complete(String(error)));
  child.on("exit", code => complete("浏览器提前退出：" + code));
  const timeout = setTimeout(() => complete("浏览器测试超时"), 25000);
  try {
    assert.equal(await result, "PASS");
  } finally {
    clearTimeout(timeout);
    server.close();
    if (child.exitCode === null && child.pid) {
      const exited = new Promise(resolve => child.once("close", resolve));
      child.kill();
      await exited;
    }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch (_) {}
  }
}

async function main() {
  const assets = [...scripts, templatePath];
  const sw = fs.readFileSync(path.join(__dirname, "sw.js"), "utf8");
  for (const asset of assets.filter(asset => /lib\/|vms-inspection|template\.docx/.test(asset))) {
    assert.ok(sw.includes('"./' + asset + '"'), "预缓存缺少 " + asset);
  }
  await runBrowserTest({ scriptPaths: scripts, assets, test: browserTests, argument: templatePath });
  console.log("PASS: 真实 DOCX 双样本、占位符与元数据、IndexedDB 优先、分享/下载、合并撤销与只读零写盘");
}

module.exports = { runBrowserTest };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
