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
  click(service.name);
  field("默认描述").value = "前往停车区检查";
  field("服务区默认时长（分钟）").value = "20";
  field("拒超默认时长（分钟）").value = "8";
  const toggle = field("收费站功能");
  toggle.value = "on";
  toggle.dispatchEvent(new Event("change"));
  click("上移");
  click("保存站点");
  const saved = db.getPatrolStationParams(service.id);
  check(saved.defaultDesc === "前往停车区检查" && saved.serviceAreaDurationMin === 20 &&
    saved.overloadDurationMin === 8 && saved.tollActions.enabled && saved.tollActions.order[0] === "refuse_overload", "站点表单和动作排序保存");
  click("恢复默认");
  check(!db.getPatrolStationParams(service.id).defaultDesc, "恢复默认");

  click("站点间专项工作");
  click("新增专项");
  field("起始站点").value = initial[0].id;
  field("结束站点").value = initial[1].id;
  field("专项名称").value = "重点复查";
  field("默认说明").value = "记录检查结果";
  click("保存专项");
  const [task] = db.getSegmentTasks();
  check(task.title === "重点复查" && task.defaultDesc === "记录检查结果" && task.bidirectional, "新增专项");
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

require("./test-vms-export.cjs").runBrowserTest({
  scriptPaths: ["js/utils.js", "js/ui.js", "js/config/project-config.js", "js/data/custom-db.js", "js/modules/patrol-route-ui.js"],
  body: '<div id="modal-root"></div>',
  test: testLibraryModal
}).then(() => console.log("PASS: 站点专项库弹窗、动作排序、专项增改启停及删除"))
  .catch(error => { console.error(error); process.exitCode = 1; });
