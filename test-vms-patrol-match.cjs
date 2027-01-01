const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { runBrowserTest } = require("./test-vms-export.cjs");

async function tests() {
  function check(value, message) { if (!value) throw new Error(message); }
  function same(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected), message + " " + JSON.stringify(actual));
  }
  function button(root, text) {
    const node = Array.from(root.querySelectorAll("button")).find(item => item.textContent === text);
    check(node, "找不到操作 " + text);
    return node;
  }
  const app = window.LuzhengApp;
  const db = app.CustomDB;
  const ui = app.PatrolRouteUI;
  const vms = app.Modules["vms-inspection"];
  app.getData = () => ({ issues: [], constructionSites: [] });
  let copiedText = "";
  app.Utils.copyText = async text => { copiedText = text; return true; };
  app.UI.showToast = () => {};
  const date = "2027-01-04";
  const model = {
    weekdays: [1], shifts: ["morning"], boards: [
      { id: "a", name: "示例点位 A", direction: "广州方向", stakeM: 101000, enabled: true, order: 0 },
      { id: "b", name: "示例点位 B", direction: "广西方向", stakeM: 101500, enabled: true, order: 1 },
      { id: "t", name: "示例站点", stationName: "占位收费站", direction: "双向", enabled: true, order: 2 }
    ]
  };
  check(vms.isPatrolReminderActive(model, date, "morning", false), "周一早班自动提醒");
  check(!vms.isPatrolReminderActive(model, date, "middle", false) && !vms.isPatrolReminderActive(model, date, "night", false), "中夜班不自动提醒");
  check(!vms.isPatrolReminderActive(model, "2027-01-05", "morning", false), "非巡查日不自动提醒");
  check(vms.isPatrolReminderActive(model, "2027-01-05", "night", true), "手动开启可跨日期和班次");
  check(vms.isPatrolReminderActive({ ...model, shifts: [] }, date, "night", false), "空班次兼容全班");
  check(vms.isPatrolReminderActive({ ...model, shifts: ["middle"] }, date, "afternoon", false), "兼容中班别名");
  same(db.getVmsConfig().shifts, ["morning"], "新库默认早班");
  localStorage.setItem(db.STORAGE_KEY, JSON.stringify({ vmsConfig: { '["","",""]': { weekdays: [1] } } }));
  same(db.getVmsConfig().shifts, [], "旧库缺班次字段兼容全班");

  const fields = { mode: "stake", direction: "广西方向", stake: "2666.45" };
  check(db.buildVmsBoardFields(fields).name === "广西方向 K2666+450", "自动名称");
  check(db.buildVmsBoardFields({ ...fields, customLabel: "占位龙门架" }).name === "广西方向 K2666+450 占位龙门架", "带补充名称");
  check(db.buildVmsBoardFields({ ...fields, stake: "266645" }) === null && db.parseVmsStake("266645") === null, "拒绝歧义纯数字");
  const gate = db.buildVmsBoardFields({ mode: "station", stationName: "占位站", stationSuffix: "收费站入口", stake: "2666+450" });
  same([gate.name, gate.stakeM, gate.stake, gate.direction], ["占位收费站入口", null, "", "双向"], "站名去重并清除桩号");
  check(db.setVmsPhrases(["  示例标语 ", "", "示例标语", " 示例提醒"]), "保存标语");
  same(db.getVmsConfig().phrases, ["示例标语", "示例提醒"], "标语去重和去空行");

  const segment = { dateKey: date, shiftKey: "morning", prevStakeM: 101000, nextStakeM: 102000,
    nextStation: " 占位站 ", direction: "广州方向" };
  same(vms.matchPatrolBoards(model, segment).map(x => x.id), ["a", "t"], "递增闭区间和站名绑定");
  same(vms.matchPatrolBoards(model, { ...segment, prevStakeM: 102000, nextStakeM: 101000, direction: "广西方向" },
    { items: { a: { content: "占位登记" } } }).map(x => x.id), ["b", "t"], "掉头后按递减区间切换方向");
  same(vms.matchPatrolBoards(model, { ...segment, prevStakeM: null, nextStakeM: null }).map(x => x.id), ["t"], "首站没桩号可按站名匹配");
  same(vms.matchPatrolBoards(model, { ...segment, nextStation: "占位下一站" }, { items: { a: { content: "占位登记" } } }), [], "已经登记或错过的站点不推送");

  const today = ui.formatIsoWithOffset(Date.now()).slice(0, 10);
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const shift = { shiftId: "scope-test", shiftDate: today, shiftType: "morning" };
  app.Modules["shift-stats"] = { getActivePatrolShiftContext: () => shift, getActiveDraft: () => ({ crewName: "占位班组" }) };
  const template = {
    id: "fixture-vms-route", squadId: "squad_3", name: "占位路线",
    nodes: [
      { nodeId: "a", name: "占位起点站", nodeType: "toll_gate", stake: "K100", stakeM: 100000, outDirection: "up" },
      { nodeId: "b", name: "占位站", nodeType: "toll_gate", stake: "K102", stakeM: 102000, outDirection: "up" },
      { nodeId: "c", name: "占位下一站", nodeType: "toll_gate", stake: "K104", stakeM: 104000, outDirection: "up" }
    ]
  };
  check(db.savePatrolRouteTemplate(template), "保存占位路线配置");
  const run = ui.createRunFromTemplate(template, shift);
  run.entries[0].arrivedAt = ui.formatIsoWithOffset(Date.now() - 30 * 60000);
  check(db.savePatrolRouteRun(run), "开始占位路线");
  check(db.saveVmsConfig({ weekdays: [weekday], shifts: ["morning"], boards: model.boards }), "应用集成夹具");
  const host = document.getElementById("route-fixture");
  let writes = 0;
  const originalSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (...args) { writes++; return originalSet.apply(this, args); };
  ui.renderInlineTimeline(host, shift);
  same(writes, 0, "纯渲染零写盘");
  const mainCard = host.querySelector(".pr-acc-expanded");
  const mainTime = mainCard.querySelector("input");
  const inline = mainCard.querySelector(".vms-inline");
  check(inline && !inline.hidden, "当前路线展开卡出现顺路登记");
  inline.querySelector("details").open = true;
  inline.querySelector("textarea").value = "占位内容";
  button(inline, "保存登记").click();
  check(mainTime.isConnected && host.querySelector(".pr-acc-expanded").querySelector("input") === mainTime, "保存仅更新 VMS，不替换主线输入框");
  check(inline.querySelector("summary").textContent.includes("示例站点"), "保存后自动切到同段剩余点位");
  check(button(host, "情报板 1/3"), "顶部进度即时更新");
  button(mainCard, "跳过").click();
  check(ui.getActiveRun().entries.find(e => e.name === "占位站").skipped, "未填写时可直接跳过主线节点");
  check(!db.getVmsDay(today).items.t, "站点未填保留待补录");
  button(host, "情报板 1/3").click();
  const drawer = document.querySelector(".vms-drawer");
  check(drawer && button(drawer, "示例站点 · 未登记"), "抽屉列出漏填站点");
  const badge = host.querySelector(".vms-progress");
  const panel = drawer.closest(".modal-panel");
  check(window.innerWidth === 390 && window.innerHeight === 844, "按 390×844 视口测试");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    check(panel.scrollWidth <= panel.clientWidth + 1 && drawer.scrollWidth <= drawer.clientWidth + 1 &&
      badge.getBoundingClientRect().right <= window.innerWidth, "移动抽屉与工具条无横向溢出 " + theme);
  }
  button(drawer, "示例站点 · 未登记").click();
  drawer.querySelector("textarea").value = "占位补录";
  button(drawer, "保存登记").click();
  check(db.getVmsDay(today).items.t.content === "占位补录" && button(host, "情报板 2/3"), "补录同步顶部");
  check(document.querySelector(".vms-export-actions").querySelectorAll("button").length === 3, "抽屉三联操作");
  document.querySelector(".vms-drawer-footer input").value = "占位表尾记录员";
  button(document.querySelector(".vms-drawer-footer"), "复制文本汇总").click();
  await Promise.resolve();
  check(db.getVmsDay(today).docRecorder === "占位表尾记录员" && copiedText.includes("占位表尾记录员"), "确认表尾记录人并复制汇总");
  drawer.querySelector(".vms-reminder input").click();
  check(db.getVmsDay(today).manualReminder, "抽屉手动提醒开关落盘");
  button(drawer, "示例点位 B · 未登记").click();
  drawer.querySelector("textarea").value = "占位补录二";
  button(drawer, "保存登记").click();
  check(button(host, "情报板 3/3").classList.contains("is-complete"), "全部登记后顶部完成态");
  const savedB = button(drawer, "示例点位 B · 已登记").parentElement;
  button(savedB, "撤销").click();
  const confirm = Array.from(document.querySelectorAll(".modal-panel")).at(-1);
  button(confirm, "确认").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  check(!db.getVmsDay(today).items.b && button(host, "情报板 2/3"), "撤销恢复待补录进度");
  drawer.closest(".modal-panel").querySelector(".modal-close-btn").click();
  const beforeConfirm = ui.getActiveRun().entries.filter(entry => entry.arrivedAt).length;
  button(host, "确认到达并复制").click();
  await new Promise(resolve => setTimeout(resolve, 350));
  check(ui.getActiveRun().entries.filter(entry => entry.arrivedAt).length === beforeConfirm + 1, "漏填不阻塞主线确认");
  Storage.prototype.setItem = originalSet;

  check(db.saveTollGateRule({ name: "占位甲站" }), "配置占位收费站");
  app.Modules["squad-settings"].openSquadSettingsModal();
  const settings = document.querySelector(".vms-settings");
  check(settings && settings.textContent.includes("巡查班次"), "实际设置页显示巡查班次");
  settings.open = true;
  button(settings, "添加点位").click();
  const stake = Array.from(settings.querySelectorAll("input")).find(field => field.placeholder.includes("K2666"));
  stake.value = "266645";
  stake.dispatchEvent(new InputEvent("input", { bubbles: true }));
  check(stake.getAttribute("aria-invalid") === "true" && settings.textContent.includes("桩号格式无效"), "设置页即时显示桩号红字错误");
  const boardCount = db.getVmsConfig().boards.length;
  button(settings, "保存点位").click();
  check(db.getVmsConfig().boards.length === boardCount, "无效桩号拦截保存");
  button(settings, "收费站 / 站点").click();
  check(stake.closest("[hidden]"), "站点模式隐藏桩号");
  const station = Array.from(settings.querySelectorAll("select")).find(field =>
    Array.from(field.options).some(option => option.value === "占位甲站"));
  station.value = "占位甲站";
  station.dispatchEvent(new Event("change"));
  button(settings, "收费站入口").click();
  check(settings.textContent.includes("表内位置：占位甲收费站入口"), "站点后缀实时预览");
  button(settings, "保存点位").click();
  const saved = db.getVmsConfig().boards.find(board => board.name === "占位甲收费站入口");
  check(saved && saved.stakeM === null && saved.direction === "双向", "实际站点配置落盘");
}

const scriptPaths = [
  "js/utils.js", "js/storage.js", "js/ui.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
  "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js", "js/modules/vms-inspection.js", "js/modules/squad-settings.js"
];
const changed = ["js/data/custom-db.js", "js/modules/squad-settings.js", "js/ui.js", "js/modules/patrol-route-ui.js", "js/modules/vms-inspection.js", "css/styles.css", "sw.js"];
for (const name of changed) assert.ok(!fs.readFileSync(path.join(__dirname, name), "utf8").includes("(" + "?<!"), name);

runBrowserTest({
  scriptPaths, assets: scriptPaths.concat("css/styles.css"), test: tests,
  viewport: { width: 390, height: 844 },
  extraHead: '<link rel="stylesheet" href="/css/styles.css">',
  body: '<main id="route-fixture"></main><div id="modal-root"></div>'
}).then(() => console.log("PASS: 双模式、巡查日/班次、双向匹配、主线跳过与确认、局部更新、抽屉补录及深浅色 390px"))
  .catch(error => { console.error(error); process.exitCode = 1; });
