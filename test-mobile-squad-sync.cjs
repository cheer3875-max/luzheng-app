const assert = require("node:assert/strict");
const fs = require("node:fs");
const { runBrowserTest } = require("./test-vms-export.cjs");

async function tests() {
  const app = window.LuzhengApp;
  const mobile = app.Modules["mobile-squad"];
  const shifts = app.Modules["shift-stats"];
  const vehicles = app.Modules["shift-vehicles"];
  const db = app.CustomDB;
  const scope = { orgId: "测试组织", projectId: "测试线路", squadId: "测试区域" };
  let activeScope = scope;
  const date = "2027-01-01";
  const shift = { ...scope, date, shiftKey: "night", shiftId: "test-shift", shiftLocked: true,
    acceptedAt: "2027-01-01T08:00:00+08:00", vehicles: [vehicles.createVehicleEntry("", "patrol")], dailySummary: {} };
  const state = { issues: [], shiftHistory: [{
    ...scope, id: "history", date: "2026-12-31", vehicles: [
      { id: "old-display", teamType: "patrol", name: "测试执勤A4495", endKm: "123450" },
      { id: "other-display", teamType: "patrol", name: "测试执勤B5988", endKm: "220000" }
    ]
  }] };
  let copied = "";
  let notice = "";
  let canSave = true;
  app.getData = () => state;
  app.commitData = () => canSave;
  app.getVehicles = () => [{ name: "测试执勤A4495" }, { name: "测试执勤B5988" }];
  app.renderCurrentTab = () => {};
  app.Utils.copyText = async text => { copied = text; return true; };
  app.UI.showToast = text => { notice = text; };
  app.Utils.getDirectionMapping = () => ({ ascLabel: "东行方向", descLabel: "西行方向" });
  app.ProjectConfig = {
    getScopeFilter: () => activeScope,
    matchesScope: (item, filter) => ["orgId", "projectId", "squadId"].every(k => !item[k] || filter[k] === item[k]),
    getActiveProjectContext: () => ({ activeSquad: { defaultLaneCount: activeScope === scope ? 3 : 4 } })
  };
  app.Storage.loadSquadSettings = () => ({ holidayMode: { enabled: true, endDate: date } });
  app.Storage.saveShiftDraft(shift);
  app.Storage.loadData();
  const defaultTemplates = db.getDefaultMobileTemplates();
  const config = { ...defaultTemplates, origin: "示例驻地站", members: ["队员甲", "队员乙"],
    vehicles: ["测试执勤A4495", "测试执勤B5988"], destinations: ["示例驻点"] };

  function check(value, message) { if (!value) throw new Error(message); }
  function same(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected), message + "，实际 " + JSON.stringify(actual));
  }
  check(db.saveMobileSquadConfig(config), "保存中队配置");
  const outbound = db.exportPayload();
  const storeKey = JSON.stringify(Object.values(scope));
  check(outbound.mobileSquadConfig[storeKey].origin === config.origin, "配置进入云同步载荷");
  activeScope = { ...scope, squadId: "异构区域" };
  same(db.getMobileSquadConfig().origin, "", "中队配置隔离");
  const incomingKey = JSON.stringify(Object.values(activeScope));
  db.mergePayload({ mobileSquadConfig: { [incomingKey]: { origin: "另一示例驻地", updatedAt: Date.now() + 100 } } }, "merge");
  same(db.getMobileSquadConfig().origin, "另一示例驻地", "配置增量合并按作用域保存");
  activeScope = scope;
  same(db.getMobileSquadConfig().origin, config.origin, "增量合并保留原中队配置");

  let writes = 0;
  const originalSet = Storage.prototype.setItem;
  const originalRemove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (...args) { writes++; return originalSet.apply(this, args); };
  Storage.prototype.removeItem = function (...args) { writes++; return originalRemove.apply(this, args); };

  const context = { scope, mode: "holiday", origin: config.origin, directions: ["东行方向", "西行方向"],
    vehicles: config.vehicles, laneCount: 3, readLegacy: shifts.parseMobileTeamReport };
  const full = [
    "10时05分接电。10时09分机动班组队员甲、队员乙驾驶测试执勤A4495从示例驻地站出发，前往示例驻点驻点保畅。",
    "11时00分归队，处理交通事故2宗，巡查里程45公里。",
    "1、10时10分接报，10时14分到达东行方向K123+045，发现测试社会A小型轿车发生交通事故，无人员伤亡，有路产损坏，封1、2道。",
    "10时16分粤运拯救（测试救援A、测试救援B、测试救援A）到场。",
    "10时18分交警到场。10:19 120已到场。10:22 120送医。10时25分车辆已拖离现场。10时26分主线解封，现场恢复正常通行。10时28分我方撤离完毕。",
    "2、10时35分接报，10时40分到达西行方向K124+050，发现测试社会B货车发生事故，无人员伤亡，无路产损坏。",
    "【值班机同步｜车牌：测试执勤A4495｜结束码表：123495】"
  ].join("\n");
  const model = mobile.parseMobileSquadText(full, context);
  same([model.mode, model.callTime, model.departTime, model.returnTime, model.patrolVehicle, model.origin, model.destination, model.patrolKm, model.incidentCount, model.endOdometer],
    ["holiday", "10:05", "10:09", "11:00", "测试执勤A4495", "示例驻地站", "示例驻点", "45", 2, "123495"], "外层字段");
  same(model.members, ["队员甲", "队员乙"], "出勤人员");
  const first = model.incidents[0];
  same([first.direction, first.stake, first.stakeM, first.plate, first.vehicleType, first.casualties, first.damage],
    ["东行方向", "K123+045", 123045, "测试社会A", "小型轿车", "无人员伤亡", "有路产损坏"], "事故定位及社会车辆");
  same(first.unitTimelines.find(row => row.unit === "粤运拯救").plates, ["测试救援A", "测试救援B"], "救援车辆分流并去重");
  same(first.unitTimelines.find(row => row.unit === "120"), { unit: "120", plates: [], arrivedAt: "10:19", departedAt: "10:22" }, "120 双时效");
  same(first.reportTiming, { reportedAt: "10:10", arrivedAt: "10:14", reopenedAt: "10:26", departedAt: "10:28" }, "我方四项时效");
  same([first.laneControl.mode, first.laneControl.closedLanes, first.laneControl.passableLanes],
    ["reopened", [1, 2], [3]], "原管控与解封信息");
  const casual = [
    "10.09机动班组队员甲驾驶4495出发。",
    "10点14分到达东行方向K123+045，发现测试社会A小型轿车发生交通事故，封1、2道。"
  ].join("\n");
  const basic = mobile.parseMobileSquadText(casual, context);
  same([basic.departTime, basic.origin, basic.patrolVehicle, basic.incidentCount, basic.incidents[0].laneControl.passableLanes],
    ["10:09", "示例驻地站", "测试执勤A4495", 1, [3]], "口语、尾号与缺项补齐");
  const hetero = mobile.parseMobileSquadText(casual, { ...context, laneCount: 4 });
  same(hetero.incidents[0].laneControl.passableLanes, [3, 4], "异构四车道路段");
  const plain = mobile.buildMobileSquadText(basic, config, false);
  check(plain.includes("10时09分") && plain.includes("第三车道可通行") && plain.includes("处理交通事故1宗"), "规范重排");
  check(!mobile.buildMobileSquadText(model, config, false).includes("码表"), "规范文本不带码表");
  same(mobile.buildMobileSquadText({ ...model, mode: "daily" }, { dailyTemplate: "{patrolKm} {endOdometer}" }, false), "45",
    "自定义模板无法把结束码表占位符混入群文本");
  for (const tail of ["结束码表 123495", "最后公里数：123495公里", "码表 123450→123495"]) {
    same(mobile.parseMobileSquadText("机动班巡查45公里。\n" + tail, context).endOdometer, "123495", "识别显式码表 " + tail);
  }
  check(mobile.buildMobileSquadText(model, config, true).endsWith("【值班机同步｜车牌：测试执勤A4495｜结束码表：123495】"), "值班机独立尾注");
  same(mobile.buildMobileSquadText({ ...model, mode: "daily" }, { dailyTemplate: "{origin}/{patrolKm}/{incidentCount}" }, false),
    "示例驻地站/45/2", "日常自定义模板");
  same(mobile.parseMobileSquadText("整理办公用品并填写交接台账。", context), null, "普通文本不识别");
  const alone = mobile.parseMobileSquadText(full.split("\n").slice(2, -1).join("\n"), context);
  same([alone.incidentCount, alone.patrolVehicle], [2, ""], "纯快报不会把社会和救援车辆当巡查车");
  same(writes, 0, "解析与模板渲染零写盘");

  const opts = { sessionId: "session-one", events: true, odometer: true };
  const synced = mobile.syncEntry(shift, model, context, opts);
  check(synced.entryId, synced.error || "成功同步");
  same(vehicles.findLastEndKmForVehicle("测试执勤A4495"), "123495", "现有码表读取入口命中显式结束表");
  same(vehicles.findLastEndKmForVehicle("测试执勤B5988"), "220000", "其他车辆不受影响");
  same([shift.vehicles.length, vehicles.calculateMileageSummary(shift).mobileTotal, state.issues.length], [2, 45, 2], "一次增量");
  same(state.issues.find(item => item.stake === first.stake).reopenedAt, "2027-01-01T10:26:00+08:00", "日报时效进入事件");
  const firstWrites = writes;
  const repeated = mobile.syncEntry(shift, model, context, opts);
  same(repeated.entryId, synced.entryId, "相同出勤确定性复用");
  same(writes, firstWrites, "无变更重复同步零写盘");
  const changed = mobile.parseMobileSquadText(full.replace("45公里", "50公里").replace("10时28分我方撤离完毕", "10时30分我方撤离完毕"), context);
  check(mobile.syncEntry(shift, changed, context, opts).entryId === synced.entryId, "修改原记录后继续同步");
  same([shift.vehicles.length, shift.mobileTrips, vehicles.calculateMileageSummary(shift).mobileTotal, state.issues.length], [2, 1, 50, 2], "就地更新里程与事件");
  same(shift.vehicles[1].mobileReport.appliedPatrolKm, 50, "已应用里程");
  same(shift.vehicles[1].mobileReport.prevOdometer, 123450, "原始码表随明细保留");
  const noMeter = mobile.parseMobileSquadText("12:00机动班组队员甲驾驶测试执勤B5988从示例驻地站出发。13:00归队，巡查里程45公里。", context);
  check(mobile.syncEntry(shift, noMeter, context, opts).entryId, "无结束码表仍可记里程");
  same([vehicles.calculateMileageSummary(shift).mobileTotal, vehicles.findLastEndKmForVehicle("测试执勤B5988")],
    [95, "220000"], "无显式码表不按里程推算");
  const invalid = { ...noMeter, departTime: "13:00", endOdometer: "999999" };
  check(mobile.syncEntry(shift, invalid, context, opts).error.includes("码表异常"), "异常码表拦截");
  same(vehicles.findLastEndKmForVehicle("测试执勤B5988"), "220000", "异常码表未覆盖");
  const oldDisk = JSON.stringify(app.Storage.loadShiftDraft());
  canSave = false;
  check(mobile.syncEntry(shift, { ...changed, patrolKm: "60", incidents: changed.incidents.map(item => ({ ...item, text: item.text + "更新" })) }, context, opts).error.includes("事件同步失败"),
    "模拟主库保存失败");
  same(JSON.stringify(app.Storage.loadShiftDraft()), oldDisk, "失败还原草稿");
  canSave = true;
  shifts.invalidateDraftCache();
  const reloaded = shifts.getDailyReportDraft();
  same(reloaded.vehicles[1].mobileReport.sourceKey, shift.vehicles[1].mobileReport.sourceKey, "归一化保留结构化和稳定来源");
  same(app.HolidayDailyReport.aggregateDailyReport({ date, activeDraft: reloaded, issues: state.issues }).values.patrolMileage, 95, "日报读取现有里程链路");

  const beforeModal = writes;
  shifts.openAddMobileEntryModal();
  same(writes, beforeModal, "打开录入和已有记录预览零写盘");
  const panel = document.querySelector(".modal-panel");
  const button = label => [...panel.querySelectorAll("button")].find(item => item.textContent === label);
  check(button("节假日保畅").getAttribute("aria-pressed") === "true", "打开时联动节假日模式");
  button("日常机动").click();
  check(button("日常机动").getAttribute("aria-pressed") === "true", "模式手动切换");
  const description = panel.querySelector('[aria-label="机动班描述"]');
  description.value = full;
  description.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 220));
  same(writes, beforeModal, "粘贴防抖解析与预览零写盘");
  button("按当前模板规范化重排").click();
  check(description.value.includes("处理交通事故2宗") && !description.value.includes("结束码表"), "规范化回填");
  button("撤销重排").click();
  same(description.value, full, "一键撤销回填");
  button("仅发值班机（附码表）").click();
  await Promise.resolve();
  check(copied.includes("结束码表：123495"), "值班机渠道复制码表");
  button("复制规范文本").click();
  await Promise.resolve();
  check(!copied.includes("码表"), "群文案复制无尾注");
  [...panel.querySelectorAll("details")].forEach(node => { node.open = true; });
  await new Promise(resolve => setTimeout(resolve, 30));
  check(button("加入本条事故快报"), "能挂载复用的结构化事故快报编辑器");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const body = panel.querySelector(".modal-body");
    check(innerWidth === 390 && innerHeight === 844 && body.scrollWidth <= body.clientWidth, theme + " 390×844 不横溢");
  }
  same(writes, beforeModal, "模式、复制、展开和规范回填均零写盘");
  button("立即同步本机").click();
  check(notice.includes("已同步"), "点击立即同步提交表单");
  same([state.issues.length, shifts.getDailyReportDraft().mobileTrips], [2, 2], "表单同步同一出勤与事故零重复");
}

async function main() {
  const scripts = ["js/utils.js", "js/storage.js", "js/ui.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
    "js/modules/shift-vehicles.js", "js/modules/shift-stats.js", "js/modules/holiday-daily-report.js",
    "js/modules/quick-report.js", "js/modules/mobile-squad.js"];
  const changed = scripts.filter(file => /custom-db|shift-(?:stats|vehicles)|quick-report|mobile-squad/.test(file))
    .concat("js/modules/squad-settings.js", "js/data/changelog.js", "sw.js", __filename);
  for (const file of changed) {
    const content = fs.readFileSync(file, "utf8");
    assert.ok(!content.includes("(?<" + "!") && !content.includes("(?<" + "="), file + " 含后行断言");
  }
  assert.ok(fs.readFileSync("sw.js", "utf8").includes('"./js/modules/mobile-squad.js"'));
  await runBrowserTest({ scriptPaths: scripts, assets: scripts.concat("css/styles.css"), test: tests,
    viewport: { width: 390, height: 844 }, extraHead: '<link rel="stylesheet" href="/css/styles.css">',
    body: '<div id="modal-root"></div>' });
  console.log("PASS: 双模式与复制隔离、三类车牌、多事故时效、码表校验与幂等、失败还原、纯读零写盘与双主题");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
