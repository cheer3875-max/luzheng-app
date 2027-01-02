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
  const shift = { ...scope, date, shiftKey: "night", shiftId: "test-shift", shiftLocked: true, crewName: "测试班组",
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
  let dutyPhoneMode = false;
  app.getData = () => state;
  app.commitData = () => canSave;
  app.getVehicles = () => [{ name: "[存在问题] 测试执勤A4495", status: "存在问题" }, { name: "测试执勤B5988" }, { name: "测试车A" }];
  app.renderCurrentTab = () => {};
  app.Utils.copyText = async text => { copied = text; return true; };
  app.UI.showToast = text => { notice = text; };
  app.Utils.getDirectionMapping = () => ({ ascLabel: "东行方向", descLabel: "西行方向" });
  app.ProjectConfig = {
    getScopeFilter: () => activeScope,
    matchesScope: (item, filter) => ["orgId", "projectId", "squadId"].every(k => !item[k] || filter[k] === item[k]),
    getActiveProjectContext: () => ({ activeSquad: { defaultLaneCount: activeScope === scope ? 3 : 4 } })
  };
  app.Storage.loadSquadSettings = () => ({ dutyPhoneMode, squadName: "测试区域", holidayMode: { enabled: true, endDate: "2099-12-31" } });
  app.Modules.contacts.saveTeamGroups([
    { squad: "测试区域", name: "测试班组", members: ["队员甲", "班组成员丙"] },
    { squad: "测试区域", name: "其他班组", members: ["他班成员"] },
    { squad: "异构区域", name: "测试班组", members: ["他队成员"] }
  ]);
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
  for (const raw of ["10:14机动班驾驶测试车A驾驶测试车A出发。", "机动班驾驶测试车A从示例驻地站出发。"]) {
    same(mobile.parseMobileSquadText(raw, { ...context, vehicles: ["[存在问题] 测试车A"] }).patrolVehicle,
      "测试车A", "重复驾驶句仅提取一辆执勤车");
  }
  same(vehicles.normalizeVehiclePlate("【维修中】 测试车A驾驶测试车A"), "测试车A", "历史脏值归一");
  same(vehicles.findManagedVehicleByName("测试执勤A4495").name, "[存在问题] 测试执勤A4495", "识别选项的车况前缀");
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

  function findButton(container, label) {
    return [...container.querySelectorAll("button")].find(item => item.textContent === label);
  }
  function latestModal() { return [...document.querySelectorAll(".modal-panel")].at(-1); }
  function setField(input, value) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const beforeLibrary = writes;
  db.openManagerModal();
  let library = latestModal();
  findButton(library, "机动班模板与人员").click();
  const fields = [...library.querySelectorAll("textarea")];
  same(fields.slice(0, 3).map(input => input.parentElement.firstElementChild.textContent),
    ["日常机动描述模板", "节假日保畅描述模板", "机动班常用人员"], "自定义库统一入口");
  findButton(library, "恢复日常机动描述模板默认值").click();
  same(fields[0].value, config.dailyTemplate, "恢复模板的编辑值");
  same(writes, beforeLibrary, "管理弹窗打开、切类和恢复预览零写盘");
  fields[0].value = "自定义日常 " + config.dailyTemplate;
  fields[1].value = "自定义保畅 " + config.holidayTemplate;
  fields[2].value = "队员甲\n队员乙\n队员甲";
  const stationTemplate = fields.find(input => input.parentElement.firstElementChild.textContent === "驻点报备发群模板");
  check(stationTemplate, "自定义库开放驻点报备模板");
  stationTemplate.value = "临时编辑";
  findButton(library, "恢复驻点报备发群模板默认值").click();
  same(stationTemplate.value, "{squadName}{members}在{destination}驻点，车辆：{patrolVehicle}，电话：{phone}。", "报备恢复指定默认模板");
  stationTemplate.value = "值守提示 " + stationTemplate.value;
  findButton(library, "保存机动班配置").click();
  same(db.exportPayload().mobileSquadConfig[storeKey].stationReportTemplate, stationTemplate.value, "报备模板进入作用域配置与同步载荷");
  same(db.getMobileSquadConfig().members, ["队员甲", "队员乙"], "配置去重并落盘");
  same(db.exportPayload().mobileSquadConfig[storeKey].dailyTemplate, fields[0].value, "日常模板参与云端增量");
  check(db.getMobileSquadConfig().holidayTemplate.startsWith("自定义保畅"), "保畅模板写入");
  library.querySelector('[aria-label="关闭弹窗"]').click();

  const samplePhone = "000-0000-0000";
  state.contacts = [{ ...scope, name: "队员甲", phone: samplePhone }];
  app.Storage.saveVehicles([
    { ...scope, name: "[存在问题] 测试执勤A4495" }, { ...scope, name: "[维修中] 测试执勤B5988" },
    { ...scope, name: "测试库车辆" }, { ...scope, squadId: "其他范围", name: "他队车辆" }
  ]);
  localStorage.setItem("dutyStatus", "idle");
  const screen = document.createElement("main");
  document.body.appendChild(screen);
  const redraw = () => { screen.replaceChildren(); shifts.render(screen); };
  app.renderCurrentTab = redraw;
  const beforeIdle = writes;
  const patrolDraft = JSON.stringify(app.Storage.loadShiftDraft());
  redraw();
  const entry = findButton(screen, "进入机动班模式");
  check(entry && entry.previousElementSibling.textContent === "开始接班" &&
    entry.nextElementSibling.classList.contains("duty-idle-links"), "个人入口位于待接班主按钮和辅助链接之间");
  same(writes, beforeIdle, "个人待接班渲染零写盘");
  entry.click();
  const generator = screen.querySelector('[aria-label="机动班工作视图"]');
  check(generator && !latestModal() && !screen.querySelector(".shift-dual-tabs"), "独立视图无需进入巡查流程");
  check(shifts.getFabConfig().hidden, "独立视图隐藏巡查快捷入口");
  same([localStorage.getItem("dutyStatus"), JSON.stringify(app.Storage.loadShiftDraft())], ["idle", patrolDraft], "进入后未改变巡查状态和草稿");
  same(writes, beforeIdle, "打开机动班零写盘");
  check(findButton(generator, "节假日保畅").getAttribute("aria-pressed") === "true", "默认联动节假日模式");
  findButton(generator, "日常机动").click();
  check(findButton(generator, "日常机动").getAttribute("aria-pressed") === "true", "独立顶栏支持切换模式");
  const field = label => generator.querySelector('[aria-label="' + label + '"]');
  const departure = field("① 出发与驻点报备");
  const handling = field("② 事故与处置描述");
  const returning = field("③ 归队里程与汇报");
  check(handling.tagName === "DETAILS" && !handling.open, "空草稿的事故卡默认折叠");
  window.dispatchEvent(new Event("pagehide"));
  const beforeToggle = writes;
  handling.querySelector("summary").click();
  check(handling.open, "可展开事故卡");
  handling.querySelector("summary").click();
  await new Promise(resolve => setTimeout(resolve, 830));
  same(writes, beforeToggle, "外层展开收起零写盘");
  check(departure.nextElementSibling === handling && handling.nextElementSibling === returning,
    "工作台按出发、处置、归队排序");
  check(departure.contains(field("开始公里数（km）")) && !departure.contains(field("归队公里数（km）")) &&
    returning.contains(field("归队公里数（km）")) && returning.contains(field("巡查里程（km）")), "两端公里数各在对应阶段");

  const names = field("出勤人员");
  const personnel = [...names.closest(".form-group").querySelectorAll("button")].map(node => node.textContent);
  same(personnel, ["队员甲", "班组成员丙", "他班成员", "队员乙"], "依次合并本班、同中队其他班组与自定义库");
  names.focus();
  setField(names, "队员甲 临时甲，临时乙,队员甲");
  same(names.value, "队员甲 临时甲，临时乙,队员甲", "输入焦点保留原文本");
  same(field("出动人次").value, "3", "按有效姓名自动去重联动人次");
  names.blur();
  same(names.value, "队员甲、临时甲、临时乙", "失焦以顿号规范分隔");
  findButton(generator, "班组成员丙").click();
  same(names.value, "队员甲、临时甲、临时乙、班组成员丙", "手输后点选自动加顿号");
  names.focus();
  setField(names, names.value + "临时丙");
  names.blur();
  same(names.value, "队员甲、临时甲、临时乙、班组成员丙、临时丙", "点选后直接追加手输自动补顿号");
  same(field("出动人次").value, "5", "点选与手输合并后联动人次");
  setField(field("出动人次"), "7");
  findButton(generator, "队员乙").click();
  same(field("出动人次").value, "7", "人工调整人次后保留");
  findButton(generator, "队员乙").click();

  const vehicle = field("执勤车辆");
  same([...vehicle.closest(".form-group").querySelectorAll("button")].map(node => node.textContent),
    ["测试执勤A4495", "测试执勤B5988", "测试库车辆"], "免开班读取本队完整车辆库并去除车况前缀");
  findButton(generator, "测试执勤A4495").click();
  same(vehicle.value, "测试执勤A4495", "故障标记车辆可回填纯净车牌");
  findButton(generator, "回填 队员甲 的号码").click();
  same(field("联系电话").value, samplePhone, "点选首位联系人的本机号码");

  const station = field("驻点 / 巡查路段");
  same(station.tagName, "INPUT", "驻点使用自由文本");
  same(field("出发站").value, "示例驻地站", "出发站读取配置");
  const stationCopy = findButton(generator, "一键复制驻点报备（发群）");
  stationCopy.click();
  await Promise.resolve();
  check(copied.includes("测试区域队员甲") && !copied.includes("在驻点") &&
    departure.textContent.includes("待补：驻点"), "缺驻点仍可复制并提示");
  const prefixes = field("驻点方向与桩号快捷前缀");
  findButton(prefixes, "西行方向").click();
  findButton(prefixes, "K").click();
  same(station.value, "西行方向K", "方向和桩号胶囊可顺序组合");
  setField(station, "广西方向K2665+200");
  const stationExpected = "值守提示 测试区域" + names.value + "在广西方向K2665+200驻点，车辆：测试执勤A4495，电话：" + samplePhone + "。";
  same(field("驻点报备预览").textContent, stationExpected, "报备按当前模板即时预览");
  stationCopy.click();
  await Promise.resolve();
  same(copied, stationExpected, "一键复制完整驻点报备");

  setField(field("开始公里数（km）"), "10000");
  setField(field("归队公里数（km）"), "10042");
  same(field("巡查里程（km）").value, "42", "整数码表自动计算巡查里程");
  const manual = "手工处置备注，按实际情况补录。";
  setField(field("事故与处置描述"), manual);
  findButton(generator, "节假日保畅").click();
  same(field("事故与处置描述").value, manual, "切换模板不覆盖人工描述");
  findButton(generator, "日常机动").click();
  const copyReturn = findButton(generator, "复制归队汇报（发巡查班/值班机）");
  check(copyReturn && !findButton(generator, "复制发巡查班") && !findButton(generator, "复制发值班机（附码表）"),
    "归队只保留单一复制按钮");
  const attach = [...returning.querySelectorAll("label")].find(label => label.textContent === "附带归队码表供值班机入账").querySelector("input");
  check(attach.checked && !attach.closest("label").hidden, "有效归队码表默认勾选");
  attach.click();
  copyReturn.click();
  await Promise.resolve();
  check(copied.startsWith("自定义日常") && copied.includes("巡查里程42公里") && copied.includes(manual) &&
    !copied.includes("码表"), "取消附带生成同模板纯净汇报");
  attach.click();
  copyReturn.click();
  await Promise.resolve();
  check(copied.endsWith("【值班机同步｜车牌：测试执勤A4495｜结束码表：10042】"), "勾选后复制含独立尾注");
  const received = mobile.parseMobileSquadText(copied, context);
  same([received.patrolVehicle, received.patrolKm, received.endOdometer, received.destination],
    ["测试执勤A4495", "42", "10042", "广西方向K2665+200"], "值班机解析完整还原车牌、桩号、里程和码表");
  check(received.text.includes(manual), "值班机解析保留人工处置原文");
  check(!mobile.buildMobileSquadText({ mode: "daily", incidentCount: 0 }, config, false).includes("出发，巡查。"),
    "空驻点省略整段词组");
  const inner = [...generator.querySelectorAll("summary")].find(node => node.textContent === "补充事故或处置快报");
  handling.open = true;
  inner.parentElement.open = true;
  await new Promise(resolve => setTimeout(resolve, 20));
  const quickNote = inner.parentElement.querySelector('[aria-label="快发正文"]');
  check(quickNote, "独立视图复用结构化快报编辑器");
  const laneGroup = label => [...inner.parentElement.querySelectorAll(".form-group")]
    .find(group => group.firstElementChild.textContent === label);
  const lane = (label, title) => findButton(laneGroup(title), label);
  const active = button => button.classList.contains("active") && button.getAttribute("aria-pressed") === "true";
  check(active(lane("3车道", "车道数")) && active(lane("占道管控", "管控模式")), "初始选中两个控制组");
  lane("4车道", "车道数").click();
  check(active(lane("4车道", "车道数")) && lane("第四车道", "封闭 / 占用车道"), "切换四车道实时更新");
  lane("3车道", "车道数").click();
  check(!lane("第四车道", "封闭 / 占用车道"), "三车道隐藏第四项");
  lane("已解封恢复", "管控模式").click();
  check(active(lane("已解封恢复", "管控模式")) && !laneGroup("可通行车道"), "已解封选中并隐藏可通行组");
  lane("占道管控", "管控模式").click();
  const order = ["应急车道", "第三车道", "第二车道", "第一车道"];
  check(db.saveDutyQuickSetting("lanes", order, scope), "保存非默认车道库");
  const namesOf = label => [...laneGroup(label).querySelectorAll(".qr-lane-choice")].map(node => node.textContent);
  same(namesOf("车道 / 位置"), ["公路左侧", "公路右侧", ...order], "位置在前，打开中的基础车道即时换序");
  same(namesOf("封闭 / 占用车道"), [...order, "主线全封闭"], "封闭组保持顺序并在末尾补全封闭");
  same(namesOf("可通行车道"), order, "可通行组保持顺序");
  lane("第一车道", "封闭 / 占用车道").click();
  lane("第二车道", "封闭 / 占用车道").click();
  lane("应急车道", "可通行车道").click();
  check(active(lane("第一车道", "封闭 / 占用车道")) && lane("第一车道", "可通行车道").disabled &&
    active(lane("应急车道", "可通行车道")), "选中态、ARIA 与冲突禁用同步");
  check(quickNote.value.includes("封闭第二车道、第一车道，应急车道、第三车道可通行"), "正文按库序输出");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const selected = getComputedStyle(lane("第一车道", "封闭 / 占用车道"));
    same([selected.backgroundColor, selected.color], ["rgb(29, 78, 216)", "rgb(255, 255, 255)"], theme + "选中高亮");
    check(Number(getComputedStyle(lane("第一车道", "可通行车道")).opacity) < 0.6, theme + "冲突半透明");
  }
  setField(quickNote, "10时10分到达东行方向K123+045，发现测试社会A小型轿车发生交通事故。");
  findButton(generator, "加入本条事故或处置").click();
  check(field("机动班预览").textContent.includes("处理交通事故1宗"), "通过子模块加入事故并更新宗数");
  inner.parentElement.open = true;
  await new Promise(resolve => setTimeout(resolve, 20));
  setField(quickNote, "未完成的人工快报草稿");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    check(innerWidth === 390 && innerHeight === 844 && generator.scrollWidth <= generator.clientWidth,
      theme + " 独立工作视图不横溢");
  }
  window.dispatchEvent(new Event("pagehide"));
  const resumable = app.Storage.loadMobileWorkspaceDraft(scope);
  check(resumable && resumable.description === manual && resumable.incidentDraft.form.text === quickNote.value,
    "切到微信前刷盘，包括未添加的快报");
  const issueCount = state.issues.length;
  findButton(generator, "保存本机记录").click();
  same(app.Storage.loadMobileWorkspaceRecords(scope)[0].report.patrolKm, "42", "保存个人记录使用独立台账");
  same([state.issues.length, JSON.stringify(app.Storage.loadShiftDraft()), localStorage.getItem("dutyStatus")],
    [issueCount, patrolDraft, "idle"], "个人保存不写事件、巡查草稿或接班状态");
  findButton(generator, "返回待接班").click();
  const beforeResume = writes;
  findButton(screen, "进入机动班模式").click();
  const resumed = screen.querySelector('[aria-label="机动班工作视图"]');
  await new Promise(resolve => setTimeout(resolve, 20));
  same(resumed.querySelector('[aria-label="巡查里程（km）"]').value, "42", "重入恢复里程");
  same(resumed.querySelector('[aria-label="联系电话"]').value, samplePhone, "重入恢复联系电话");
  same(resumed.querySelector('[aria-label="快发正文"]').value, "未完成的人工快报草稿", "重入恢复未完成快报正文");
  const resumedHandling = resumed.querySelector(".ms-incidents");
  check(resumedHandling.open && resumedHandling.querySelector("summary").textContent.includes("已记 1 宗"), "恢复事故草稿展开并显示状态");
  same(writes, beforeResume, "读取和恢复草稿零写盘");
  setField(resumed.querySelector('[aria-label="归队公里数（km）"]'), "");
  setField(resumed.querySelector('[aria-label="巡查里程（km）"]'), "45");
  check([...resumed.querySelectorAll("label")].find(label => label.textContent === "附带归队码表供值班机入账").hidden, "空归队码表隐藏附带开关");
  findButton(resumed, "复制归队汇报（发巡查班/值班机）").click();
  await Promise.resolve();
  check(copied.includes("巡查里程45公里") && !copied.includes("值班机同步"), "手填里程不会倒推附加码表");
  findButton(resumed, "清空重置").click();
  same(app.Storage.loadMobileWorkspaceDraft(scope), null, "清空重置只清未完成草稿");
  check(!resumedHandling.open, "清空重置恢复折叠");
  same(app.Storage.loadMobileWorkspaceRecords(scope).length, 1, "清空保留已保存本机记录");
  same(resumed.querySelector('[aria-label="联系电话"]').value, samplePhone, "新草稿仍记忆上次填写的号码");
  same(app.Storage.loadMobileWorkspacePhone(scope), samplePhone, "偏好独立于已清空的工作台草稿");
  findButton(resumed, "返回待接班").click();

  dutyPhoneMode = true;
  const beforeDutyIdle = writes;
  redraw();
  check(!findButton(screen, "进入机动班模式"), "值班手机隐藏待接班个人入口");
  same(writes, beforeDutyIdle, "值班手机待接班零写盘");
  localStorage.setItem("dutyStatus", "setup");
  for (const duty of [false, true]) {
    dutyPhoneMode = duty;
    const beforeSetup = writes;
    redraw();
    check(!screen.querySelector('[aria-label="机动班模式"]') && !findButton(screen, "打开机动班填报") &&
      !findButton(screen, "进入机动班模式"), "巡查准备页只保留巡查准备项");
    same(writes, beforeSetup, "巡查准备页零写盘");
  }
  screen.remove();
  app.renderCurrentTab = () => {};
  localStorage.setItem("dutyStatus", "active");

  const beforeModal = writes;
  shifts.openAddMobileEntryModal();
  same(writes, beforeModal, "打开录入和已有记录预览零写盘");
  const panel = document.querySelector(".modal-panel");
  const button = label => [...panel.querySelectorAll("button")].find(item => item.textContent === label);
  same(panel.querySelector('[aria-label="机动班填报类型"]').textContent, "节假日保畅", "值班手机自动读取节假日模式");
  check(!button("日常机动") && !button("节假日保畅"), "弹窗移除重复模式入口");
  const followup = [...panel.querySelectorAll("label")].find(item => item.textContent === "同步事件跟踪与本班日报时效").querySelector("input");
  check(!followup.checked, "事件跟踪默认关闭");
  const description = panel.querySelector('[aria-label="机动班描述"]');
  description.value = full;
  description.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 220));
  same(writes, beforeModal, "粘贴防抖解析与预览零写盘");
  button("按当前模板规范化重排").click();
  check(description.value.startsWith("自定义保畅") && description.value.includes("处理交通事故2宗") && !description.value.includes("结束码表"), "按已保存节假日模板规范化回填");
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
  state.issues = [];
  button("立即同步本机").click();
  check(notice.includes("已同步"), "点击立即同步提交表单");
  same([state.issues.length, shifts.getDailyReportDraft().mobileTrips], [0, 2], "默认更新原机动登记和里程，不建事件");
  followup.click();
  button("立即同步本机").click();
  same([state.issues.length, shifts.getDailyReportDraft().mobileTrips], [2, 2], "主动勾选后才建事件且不重复计里程");
  panel.querySelector('[aria-label="关闭弹窗"]').click();

  const persisted = app.Storage.loadShiftDraft();
  const mobileEntry = persisted.vehicles.find(item => item.mobileReport && item.name === "测试执勤A4495");
  mobileEntry.name = "测试执勤A4495驾驶测试执勤A4495";
  app.Storage.saveShiftDraft(persisted);
  shifts.invalidateDraftCache();
  const mileagePage = document.createElement("main");
  const beforeMileage = writes;
  shifts.render(mileagePage);
  const expand = [...mileagePage.querySelectorAll(".card")].find(card => card.querySelector(".km-title-wrap"));
  const expandMileage = expand && findButton(expand, "展开");
  if (expandMileage) {
    expandMileage.click();
    mileagePage.replaceChildren();
    shifts.render(mileagePage);
  }
  const select = mileagePage.querySelector('[aria-label="机动班车辆 #1"]');
  check(select, "当班里程卡含第一辆机动班车辆");
  same([select.value, select.selectedOptions[0].textContent], ["测试执勤A4495", "[存在问题] 测试执勤A4495"], "纯净车牌选中带故障状态的车辆项");
  check(![...select.options].some(opt => opt.textContent.includes("未在当前列表")), "不产生伪历史选项");
  same(app.Storage.loadShiftDraft().vehicles.find(item => item.id === mobileEntry.id).name, mobileEntry.name, "旧值在展示层修复");
  same(writes, beforeMileage, "历史车辆渲染零写盘");
}

async function main() {
  const scripts = ["js/utils.js", "js/storage.js", "js/ui.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
    "js/modules/shift-vehicles.js", "js/modules/shift-crew.js", "js/modules/shift-stats.js", "js/modules/holiday-daily-report.js",
    "js/modules/quick-report.js", "js/modules/mobile-squad.js", "js/modules/contacts.js"];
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
  console.log("PASS: 三段式机动班、车辆与人员、驻点报备、归队复制与码表回填、独立草稿、双主题及零写盘");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
