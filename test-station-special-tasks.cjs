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
