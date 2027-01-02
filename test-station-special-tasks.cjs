const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const storage = new Map();
const context = vm.createContext({
  console,
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  }
});
context.window = context;
for (const file of ["js/utils.js", "js/config/project-config.js", "js/data/custom-db.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}

const { CustomDB: db, ProjectConfig: projects } = context.LuzhengApp;
const g55 = projects.getScopeFilter();
const otherConfig = {
  orgId: "other-org", projectId: "other-project", featureFlags: { hasServiceArea: false },
  shiftSchedule: [{ id: "day" }, { id: "night" }],
  stakeFormat: { ascendingDir: { code: "e", label: "东向" }, descendingDir: { code: "w", label: "西向" } },
  squads: [{ squadId: "other-squad", segments: [{ lineCode: "T10", startM: 1000, endM: 6000 }] }]
};
const other = projects.getScopeFilter(otherConfig);
const legacy = {
  patrolRouteRuns: [{ id: "old-run", ...g55, entries: [{ nodeId: "a", lockedTimeSlots: { t2: true } }] }],
  tollGateRules: [{ id: "old-station", name: "示例收费站", actions: ["uturn", "pass"], ...g55 }]
};
storage.set(db.STORAGE_KEY, JSON.stringify(legacy));
const plain = value => JSON.parse(JSON.stringify(value));
assert.deepEqual(plain(db.getSegmentTasks()), []);
assert.deepEqual(plain(db.getPatrolStationParams("a").tollActions), { enabled: null, order: null });
assert.deepEqual(plain(db.getStationActionIds(db.getStationRule("示例收费站"))), ["uturn", "pass"]);
assert.equal(db.getPatrolRouteRuns()[0].entries[0].lockedTimeSlots.t2, true);

const fields = { defaultDesc: "描述", serviceAreaDurationMin: "20", overloadDurationMin: "5",
  tollActions: { enabled: true, order: ["uturn", "bogus", "refuse_overload", "uturn"] } };
assert.ok(db.savePatrolStationParams("a", fields, g55));
assert.ok(db.savePatrolStationParams("a", { overloadDurationMin: 8 }, other));
assert.deepEqual(plain(db.getPatrolStationParams("a", g55).tollActions), { enabled: true, order: ["uturn", "refuse_overload"] });
assert.equal(db.getPatrolStationParams("a", g55).serviceAreaDurationMin, 20);
assert.equal(db.getPatrolStationParams("a", other).overloadDurationMin, 8);
assert.equal(db.getPatrolStationParams("a", other).serviceAreaDurationMin, null);
assert.equal(db.saveSegmentTask({ fromStationId: "a", toStationId: "a", title: "无效" }), null);
assert.ok(db.saveSegmentTask({ id: "task", fromStationId: "a", toStationId: "b", title: "检查伸缩缝" }, g55));
assert.ok(db.saveSegmentTask({ id: "task", fromStationId: "b", toStationId: "c", title: "其他项目", bidirectional: false }, other));
assert.equal(db.getSegmentTasks(g55)[0].bidirectional, true);
assert.equal(db.getSegmentTasks(g55)[0].enabled, true);
assert.equal(db.getSegmentTasks(other)[0].bidirectional, false);

const backup = db.exportPayload();
assert.equal(backup.segmentTasks.length, 2);
assert.ok(db.deleteSegmentTask("task", g55));
assert.ok(db.resetPatrolStationParams("a", g55));
db.mergePayload(backup, "merge");
assert.equal(db.getSegmentTasks(g55).length, 0);
assert.equal(db.getPatrolStationParams("a", g55).defaultDesc, "");
assert.equal(db.getSegmentTasks(other)[0].title, "其他项目");
db.mergePayload(legacy, "overwrite");
assert.equal(db.getPatrolStationParams("a", other).overloadDurationMin, 8);
assert.equal(db.getSegmentTasks(other).length, 1);
db.mergePayload(backup, "overwrite");
assert.equal(db.getSegmentTasks(g55)[0].title, "检查伸缩缝");
assert.equal(db.getPatrolStationParams("a", g55).defaultDesc, "描述");

const saved = db.savePatrolRouteRun({
  ...legacy.patrolRouteRuns[0], updatedAt: 10,
  segmentTaskProgress: [{ ...backup.segmentTasks[0], completed: true, note: "已查", updatedAt: 8, arrivalEntryId: "entry-b" }]
});
assert.equal(saved.segmentTaskProgress[0].arrivalEntryId, "entry-b");
db.mergePayload({ patrolRouteRuns: [{ ...legacy.patrolRouteRuns[0], updatedAt: 20 }] }, "merge");
const afterOldClient = db.getPatrolRouteRuns()[0];
assert.equal(afterOldClient.updatedAt, 20);
assert.equal(afterOldClient.segmentTaskProgress[0].completed, true);
db.mergePayload({ patrolRouteRuns: [{ ...legacy.patrolRouteRuns[0], updatedAt: 19,
  segmentTaskProgress: [{ ...saved.segmentTaskProgress[0], completed: false, note: "复查", updatedAt: 9 }] }] }, "merge");
assert.equal(db.getPatrolRouteRuns()[0].segmentTaskProgress[0].completed, false);
assert.equal(db.getPatrolRouteRuns()[0].segmentTaskProgress[0].note, "复查");
console.log("PASS: 巡查站点默认值、专项备份和墓碑、旧趟次读写、异构项目隔离");

async function testLibraryModal() {
  const { CustomDB: db, PatrolRouteUI: route, ProjectConfig: projects } = window.LuzhengApp;
  function check(value, message) { if (!value) throw new Error(message); }
  function click(label, root = document) {
    const button = Array.from(root.querySelectorAll("button")).find(element => element.textContent === label && !element.disabled);
    check(button && !button.disabled, "找不到可操作按钮 " + label);
    button.click();
  }
  function field(label) {
    const node = Array.from(document.querySelectorAll("label")).find(element => element.firstChild?.textContent === label);
    check(node, "找不到字段 " + label);
    return node.querySelector("input, select, textarea");
  }
  const initial = route.getPatrolStations();
  const service = initial.find(station => station.nodeType === "service_area");
  check(service && initial.some(station => station.nodeType === "toll_gate"), "二广默认路线站点");
  check(new Set(initial.map(station => station.name)).size === initial.length, "正反向模板去重");
  db.openPatrolStationLibrary();
  field("服务区默认时长（分钟）").value = "20";
  field("收费站默认时长（分钟）").value = "8";
  click("保存默认时长");
  check(db.getPatrolDurationDefaults().serviceAreaDurationMin === 20 &&
    db.exportPayload().patrolDurationDefaults[0].overloadDurationMin === 8, "统一默认时长保存与备份");
  click(service.name);
  field("默认描述").value = "前往停车区检查";
  const toggle = field("收费站功能");
  toggle.value = "on";
  toggle.dispatchEvent(new Event("change"));
  click("上移");
  click("保存站点");
  const saved = db.getPatrolStationParams(service.id);
  check(saved.defaultDesc === "前往停车区检查" && saved.serviceAreaDurationMin === null &&
    saved.overloadDurationMin === null && saved.tollActions.enabled && saved.tollActions.order[0] === "refuse_overload", "站点表单和动作排序保存");
  click("恢复默认");
  check(!db.getPatrolStationParams(service.id).defaultDesc, "恢复默认");

  click("站点间专项工作");
  click("新增专项");
  field("专项名称").value = "重点复查";
  field("默认说明").value = "记录检查结果";
  const twoWay = [...document.querySelectorAll("label")].find(label => label.textContent.includes("双向生效"));
  check(!twoWay.querySelector("input").checked, "新专项默认单向");
  const direction = field("行驶方向");
  const stake = field("桩号");
  stake.value = "2679000";
  stake.dispatchEvent(new Event("input"));
  check(stake.value === "K2679+000", "纯数字实时补齐桩号前缀和加号");
  const hint = document.querySelector(".pr-segment-interval-hint");
  check(hint.textContent.includes("龙甫服务区南区 → 大旺站"), "广州方向自动归属对应相邻站");
  check(field("起始站点").closest("[hidden]"), "自动定位时隐藏手动站点选择");
  direction.selectedIndex = 1;
  direction.dispatchEvent(new Event("change"));
  check(hint.textContent.includes("大旺站 → 龙甫服务区北区"), "广西方向选择相反站序及对应幅服务区");
  stake.value = "K9999+999";
  stake.dispatchEvent(new Event("input"));
  check(!field("起始站点").closest("[hidden]"), "超界时展开手动选择");
  stake.value = "K2679+000";
  stake.dispatchEvent(new Event("input"));
  const timeRange = [...document.querySelectorAll("label")].find(label => label.textContent.includes("记录到达与结束时间"));
  timeRange.querySelector("input").click();
  field("默认时长（分钟）").value = "12";
  click("保存专项");
  const [task] = db.getSegmentTasks();
  check(task.title === "重点复查" && task.defaultDesc === "记录检查结果" && !task.bidirectional &&
    task.direction === direction.value && task.fromStationId === initial.find(station => station.name === "大旺站").id &&
    task.toStationId === initial.find(station => station.name === "龙甫服务区北区").id &&
    task.stake === "K2679+000" && task.enableTimeRange && task.defaultDurationMin === 12, "自动归属与时间设置落盘");
  click("停用");
  check(!db.getSegmentTasks()[0].enabled, "停用专项");
  click("编辑");
  field("专项名称").value = "复查护栏";
  click("保存专项");
  click("启用");
  check(db.getSegmentTasks()[0].enabled && db.getSegmentTasks()[0].title === "复查护栏", "编辑及启用专项");
  click("删除");
  click("确认");
  await new Promise(resolve => setTimeout(resolve, 0));
  check(db.getSegmentTasks().length === 0, "删除专项");
  click("×");

  const getActive = projects.getActiveProjectContext;
  const getScope = projects.getScopeFilter;
  const other = {
    orgId: "o", projectId: "p", featureFlags: { hasServiceArea: false },
    squads: [{ squadId: "s", stations: [
      { id: "one", name: "北连接口", lineCode: "L1", defaultDesc: "检查北口" },
      { id: "two", name: "北连接口", lineCode: "L2" },
      { id: "sa", name: "仅测试服务区", nodeType: "service_area" }
    ] }]
  };
  projects.getActiveProjectContext = () => getActive(other);
  projects.getScopeFilter = () => getScope(other);
  const next = route.getPatrolStations();
  check(next.length === 2 && next.every(station => station.name === "北连接口"), "异构配置中同名异线站点隔离");
  check(route.getPatrolStationSettings(next[0]).defaultDesc === "检查北口", "配置站点的描述默认值");
  check(!db.getSegmentTasks().length, "专项按当前中队加载");
}


function testTraversal() {
  const { matchSegmentTasks, locateSegmentByStake } = require("./js/patrol-engine.js");
  const stations = [{ id: "a", stakeM: 1000, lineCode: "T1" }, { id: "b", stakeM: 3000, lineCode: "T1" }];
  assert.equal(locateSegmentByStake(stations, 1700, -1).from.id, "b");
  assert.equal(locateSegmentByStake(stations, 5010, 1), null);
  assert.equal(locateSegmentByStake(stations.concat({ id: "c", stakeM: null, lineCode: "T1" }), 1700, 1), null);
  assert.equal(locateSegmentByStake(stations.concat(stations.map(row => ({ ...row, lineCode: "T2" }))), 1700, 1), null);
  const corridors = [
    { line: "G55", dirs: { asc: "广州方向", desc: "广西方向" }, names: ["黄田站", "四会西站", "龙甫服务区南区", "大旺站"],
      orders: [2659073, 2671133, 2677794, 2693786] },
    { line: "X21", dirs: { asc: "东向", desc: "西向" }, names: ["西坪路口", "石桥站", "东坪站", "观景口"],
      orders: [1000, 2000, 3000, 4000] }
  ];
  for (const { line, dirs, names, orders } of corridors) {
    const config = {
      directions: dirs,
      nodes: names.map((name, index) => ({
        id: "n" + index, stationId: "s" + index, name, order: orders[index], lineId: line,
        directions: line === "G55" && index === 2 ? [dirs.asc] : undefined
      }))
    };
    const task = (id, from, to, bidirectional) => ({ id, fromStationId: "s" + from, toStationId: "s" + to, bidirectional });
    const event = (type, index, dir, entryId) => ({ type, nodeId: "n" + index, dir, entryId });
    const tasks = [task("both", 0, 1, true), task("last", 1, 3, false), task("reverse", 3, 1, false),
      task("non-adjacent", 0, 3, false), { ...task("off", 0, 3), enabled: false }];
    const depart = event("depart", 0, dirs.asc, "depart");
    const skip = event("skip", 1, dirs.asc, "skip");
    const reach = event("checkin", 3, dirs.asc, "reach");
    const back = event("checkin", 1, dirs.desc, "back");
    assert.deepEqual(matchSegmentTasks(config, [depart, skip], tasks), []);
    const matches = matchSegmentTasks(config, [depart, skip, reach,
      { type: "uturn", nodeId: "n3", toDir: dirs.desc }, back, event("checkin", 0, dirs.desc, "base")], tasks);
    assert.deepEqual(matches.map(hit => [hit.id, hit.arrivalEntryId]), [
      ["both", "reach"], ["last", "reach"], ["non-adjacent", "reach"], ["reverse", "back"]
    ]);
    assert.equal(matches.at(-1).fromName, names[3]);
    assert.deepEqual(matchSegmentTasks(config, [depart, skip,
      { type: "uturn", anchorOrder: (orders[0] + orders[1]) / 2, lineId: line, toDir: dirs.desc, entryId: "turn" },
      event("checkin", 0, dirs.desc, "base")], tasks), []);
    assert.deepEqual(matchSegmentTasks(config, [depart, event("checkin", 1, dirs.asc, "middle"), reach],
      [task("extended", 0, 3, false)]).map(hit => hit.id), ["extended"]);
    assert.deepEqual(matchSegmentTasks(config, [event("depart", 3, dirs.desc), event("checkin", 0, dirs.desc, "return")],
      [task("outbound-only", 0, 3, false)]), []);
    const otherLine = { id: "branch", stationId: "branch-station", lineId: "branch-line", name: "支线检查口", order: 500 };
    const multiLine = { ...config, nodes: config.nodes.concat(otherLine) };
    const across = { id: "across", fromStationId: "s0", toStationId: "branch-station", bidirectional: false };
    assert.deepEqual(matchSegmentTasks(multiLine, [depart, reach, { type: "checkin", nodeId: "branch", entryId: "branch-entry" }],
      [across]).map(hit => hit.arrivalEntryId), ["branch-entry"]);
    const oneWay = { ...task("directed", 0, 3, false), direction: dirs.asc };
    const bidirectional = { ...oneWay, id: "directed-both", bidirectional: true };
    assert.deepEqual(matchSegmentTasks(config, [depart, reach], [oneWay]).map(hit => hit.id), ["directed"]);
    assert.deepEqual(matchSegmentTasks(config, [depart, { ...reach, dir: dirs.desc }], [oneWay]), []);
    assert.deepEqual(matchSegmentTasks(config, [event("depart", 3, dirs.desc), event("checkin", 0, dirs.desc, "return")],
      [oneWay, bidirectional]).map(hit => hit.id), ["directed-both"]);
    if (line === "G55") {
      assert.deepEqual(matchSegmentTasks(config, [event("depart", 3, dirs.desc), event("checkin", 0, dirs.desc, "return")],
        [task("same-side-only", 2, 0, true)]), []);
    }
  }
}
testTraversal();
console.log("PASS: 二广及异构线路的跳站、长区间、临时掉头、定向匹配与趟内去重");

async function testPatrolLinkage() {
  const app = window.LuzhengApp;
  const { CustomDB: db, PatrolRouteUI: route, ProjectConfig: projects } = app;
  function check(value, message) { if (!value) throw new Error(message); }
  function same(actual, expected, message) { check(actual === expected, message + "（" + actual + " / " + expected + "）"); }
  const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
  const host = document.querySelector("#test-route");
  const modal = document.querySelector("#modal-root");
  function click(text, root = host) {
    const matches = Array.from(root.querySelectorAll("button")).filter(el => el.textContent === text && !el.disabled);
    check(matches.length, "找不到按钮 " + text + " ：" + (root.textContent || document.body.textContent).slice(-800));
    matches.at(-1).click();
  }
  const field = name => host.querySelector('input[aria-label="' + name + '"]');
  const current = () => db.getPatrolRouteRuns().find(run => run.id === "trip-a");
  const iso = minutes => route.formatIsoWithOffset(Date.now() + minutes * 60000);
  const shift = { shiftId: "shift-a", shiftDate: iso(0).slice(0, 10), shiftType: "morning" };
  const config = {
    orgId: "org-m", projectId: "project-m", featureFlags: { hasServiceArea: true },
    stakeFormat: { ascendingDir: { code: "up", label: "东向" }, descendingDir: { code: "down", label: "西向" } },
    shiftSchedule: [{ id: "morning" }, { id: "night" }],
    squads: [{ squadId: "sq-m", defaultCheckDurationMinutes: 25, defaultOverloadDurationMin: 8,
      segments: [{ lineCode: "Q21", startM: 500, endM: 3500 }] }]
  };
  const originalContext = projects.getActiveProjectContext;
  const originalScope = projects.getScopeFilter;
  projects.getActiveProjectContext = () => originalContext(config);
  projects.getScopeFilter = () => originalScope(config);
  const scope = projects.getScopeFilter();
  const data = { issues: [], constructionSites: [], shiftHistory: [] };
  const copies = [];
  app.getData = () => data;
  app.Utils.copyText = async text => { copies.push(text); return true; };
  app.commitData = () => true;
  app.renderCurrentTab = () => {};
  const shiftModule = app.Modules["shift-stats"];
  const names = ["巡查驻地", "甲收费站", "乙收费站", "服务区西侧", "巡查驻地"];
  const kinds = ["base", "toll_gate", "toll_gate", "service_area", "base"];
  const modes = ["depart", "pass", "refuse_overload", "service_area", "return_standby"];
  const template = { id: "trip-template", name: "东向巡查", ...scope,
    nodes: names.map((name, i) => ({ nodeId: "node-" + i, stationId: ["base", "a", "b", "c", "base"][i],
      name, nodeType: kinds[i], outDirection: "up", stakeM: i === 4 ? 500 : 500 + i * 600,
      defaultAction: modes[i], lineCode: "Q21" })) };
  check(db.savePatrolRouteTemplate(template), "保存路线模板");
  const trip = route.createRunFromTemplate(template, shift);
  Object.assign(trip, { id: "trip-a", startedAt: iso(-80) });
  Object.assign(trip.entries[0], { arrivedAt: iso(-80), times: { t1: iso(-80) } });
  Object.assign(trip.entries[1], { arrivedAt: iso(-70), times: { t1: iso(-70) } });
  Object.assign(trip.entries[2], { times: { t1: iso(-52), t2: iso(-37) }, lockedTimeSlots: { t1: true, t2: true } });
  Object.assign(trip.entries[3], { times: { t1: iso(-32) }, lockedTimeSlots: { t1: true } });
  check(db.savePatrolRouteRun(trip), "保存巡查趟次");
  check(db.savePatrolStationParams("b", {
    defaultDesc: "{{t1}}到达{{nodeName}}，{{t2}}完成拒超核查。", overloadDurationMin: 6,
    tollActions: { enabled: true, order: ["refuse_overload", "pass"] }
  }), "保存收费站配置");
  check(db.savePatrolStationParams("c", { defaultDesc: "核查停车区，{{t2}}完成。", serviceAreaDurationMin: 20 }),
    "保存服务区配置");
  function addTask(id, from, to, title, bidirectional = true) {
    check(db.saveSegmentTask({ id, fromStationId: from, toStationId: to, title, defaultDesc: "核实现场", bidirectional }), "新增专项 " + title);
  }
  check(db.saveSegmentTask({ id: "ab", fromStationId: "a", toStationId: "b", title: "边坡检查",
    defaultDesc: "核实现场", stake: "K1+700", enableTimeRange: true, defaultDurationMin: 10 }), "新增带时间专项");
  addTask("bc", "b", "c", "桥梁检查", false);
  same(route.resolveActionTemplate(trip.entries[2], null, current()).timeSlots[1].offsetFromPrev, 6, "未配置统一时长时回退站点旧值");
  check(db.savePatrolDurationDefaults({ overloadDurationMin: 9, serviceAreaDurationMin: 21 }), "配置中队统一时长");
  function render() {
    host.textContent = "";
    route.renderInlineTimeline(host, shift);
  }
  render();
  let b = current().entries.find(entry => entry.stationId === "b");
  const range = route.resolveActionTemplate(b, null, current());
  same(range.timeSlots[1].offsetFromPrev, 9, "拒超时长优先读取统一配置");
  const locked = route.applySlotTimeWithCascade(b, range, "t1", iso(-50), true);
  same(locked.times.t2, b.times.t2, "调整到达时间不覆盖锁定拒超槽");
  same(route.applySlotTimeWithCascade(b, range, "t1", iso(-49), false).times.t1, b.times.t1, "自动推算不覆盖手动到达时间");
  same(field("拒超结束").value, b.times.t2.slice(11, 16), "卡片保留拒超锁");
  const options = Array.from(host.querySelectorAll(".pr-acc-expanded .chip-scroll-x .chip-btn")).map(node => node.textContent);
  same(options.join(","), "入口拒超,直行", "收费站动作及顺序");
  check(host.querySelector(".pr-segment-task-pill")?.textContent === "边坡检查 · K1+700", "到站前显示站间胶囊");
  check(!host.querySelector(".pr-segment-task-warning"), "尚未到站时没有途中提醒");
  click("确认到达并复制");
  await pause(380);
  b = current().entries.find(entry => entry.stationId === "b");
  check(b.note.includes("完成拒超核查") && b.leftAt === b.times.t2 && b.lockedTimeSlots.t2, "打卡采用站点描述并保留手动拒超结束时间");
  const progress = () => current().segmentTaskProgress;
  same(progress().find(task => task.id === "ab").arrivalEntryId, b.entryId, "到站落盘专项");
  click("上一段尚有 1 项专项工作未完成");
  const inputTime = (label, value) => {
    const input = modal.querySelector('input[aria-label="' + label + '"]');
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input"));
    input.blur();
  };
  inputTime("到达时间", "2355");
  same(progress().find(task => task.id === "ab").times.t2.slice(11, 16), "00:05", "专项跨日自动推算");
  inputTime("结束时间", "0015");
  inputTime("到达时间", "2357");
  same(progress().find(task => task.id === "ab").times.t2.slice(11, 16), "00:15", "专项结束时间锁定");
  const note = modal.querySelector("textarea");
  note.dispatchEvent(new CompositionEvent("compositionstart"));
  note.value = "已检查排水沟";
  note.dispatchEvent(new Event("input"));
  check(!progress().find(task => task.id === "ab").note, "中文输入组合态不写盘");
  note.dispatchEvent(new CompositionEvent("compositionend"));
  note.dispatchEvent(new Event("focusout"));
  same(progress().find(task => task.id === "ab").note, "已检查排水沟", "备注失焦静默落盘");
  click("返回", modal);
  host.querySelector('button[aria-label="标记已完成：边坡检查"]').click();
  check(!host.querySelector(".pr-segment-task-warning"), "一键完成后清除途中提醒");
  check(host.querySelector(".pr-segment-task-pill").textContent.includes("✓"), "已完成状态可见");

  const exportText = route.exportPatrolRunText(current());
  check(exportText.includes("K1+700") && exportText.includes("核实现场") && exportText.includes("23时57分") &&
    exportText.includes("00时15分"), "巡查记录包含专项桩号、说明和时间");
  const c = current().entries.find(entry => entry.stationId === "c");
  same(field("检查结束").value, iso(-11).slice(11, 16), "服务区按统一默认时长预填");
  const service = route.resolveActionTemplate(c, null, current());
  const end = route.applySlotTimeWithCascade(c, service, "t2", iso(-7), true);
  const shifted = route.applySlotTimeWithCascade(end, service, "t1", iso(-30), true);
  same(shifted.times.t2, end.times.t2, "调整开始时间不覆盖锁定服务区结束槽");
  click("确认到达并复制");
  await pause(380);
  check(current().entries.find(entry => entry.stationId === "c").note.includes("核查停车区"), "服务区打卡采用站点描述");
  same(host.querySelector(".pr-segment-task-warning")?.textContent, "上一段尚有 1 项专项工作未完成", "到达第二目标站提示");
  click("更多 ▾");
  click("结束本趟", document);
  check(modal.textContent.includes("桥梁检查") && !modal.textContent.includes("边坡检查"), "结束本趟只列未完成项");
  click("去补勾", modal);
  same(current().status, "active", "去补勾时保留当前趟次");
  click("返回", modal);

  const report = route.confirmShiftSegmentTasks(shift);
  check(report && modal.textContent.includes("桥梁检查"), "交班报告前列出未完成项");
  click("去补勾", modal);
  same(await report, false, "交班补勾时中止报告流程");
  check(!modal.querySelector('input[aria-label="到达时间"]'), "旧专项保持轻量模式");
  click("录入时间", modal);
  check(modal.querySelector('input[aria-label="结束时间"]'), "可主动展开时间槽");
  click("标记已完成", modal);
  click("返回", modal);
  same(route.confirmShiftSegmentTasks(shift), null, "全部完成后交班无需确认");

  addTask("cb", "c", "base", "归队段核查", false);
  render();
  click("确认归队并复制");
  check(modal.textContent.includes("归队段核查") && !modal.textContent.includes("边坡检查"), "归队列出最终经过区间，无重复完成项");
  click("确认忽略并继续", modal);
  await pause(380);
  same(current().status, "finished", "确认忽略后完成归队");
  check(progress().some(task => task.id === "cb" && !task.completed && task.arrivalEntryId), "归队保存未完成项和到达锚点");

  const archiveHost = document.createElement("div");
  document.body.appendChild(archiveHost);
  app.Storage.saveShiftDraft({
    shiftId: shift.shiftId, date: shift.shiftDate, shiftKey: shift.shiftType, shiftLocked: true,
    crewName: "测试班组", acceptedAt: iso(-90),
    vehicles: [{ name: "测试巡查车", teamType: "patrol", startKm: "1000", endKm: "1160" }]
  });
  shiftModule.invalidateDraftCache();
  shiftModule.saveDutyStatus("active");
  shiftModule.render(archiveHost);
  click("归档本班并复制交班报告", archiveHost);
  await pause(0);
  check(modal.textContent.includes("归队段核查") && data.shiftHistory.length === 0, "归档按钮在写入班次台账前提醒");
  click("确认忽略并继续", modal);
  await pause(0);
  same(data.shiftHistory.length, 1, "继续后生成班次归档");
  check(copies.at(-1).includes("早班数据：") && copies.at(-1).includes("公里数160"), "继续后复制交班报告");
}

require("./test-vms-export.cjs").runBrowserTest({
  scriptPaths: ["js/utils.js", "js/ui.js", "js/config/project-config.js", "js/data/custom-db.js", "js/patrol-engine.js",
    "js/modules/road-features.js", "js/modules/numeric-inputs.js", "js/modules/patrol-route-ui.js"],
  body: '<div id="modal-root"></div>',
  test: testLibraryModal
}).then(() => {
  console.log("PASS: 站点专项库弹窗、动作排序、专项增改启停及删除");
  return require("./test-vms-export.cjs").runBrowserTest({
    scriptPaths: ["js/utils.js", "js/ui.js", "js/storage.js", "js/config/project-config.js", "js/data/custom-db.js",
      "js/modules/numeric-inputs.js", "js/patrol-engine.js", "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js",
      "js/modules/shift-vehicles.js", "js/modules/shift-stats.js"],
    body: '<div id="test-route"></div><div id="modal-root"></div>',
    test: testPatrolLinkage
  });
}).then(() => console.log("PASS: 打卡摘要、锁定时长、途中补勾、归队与交班专项提醒"))
  .catch(error => { console.error(error); process.exitCode = 1; });
