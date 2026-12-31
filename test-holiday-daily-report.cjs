const assert = require("node:assert/strict");
const { boot } = require("./test-holiday-mode-joint.cjs");

const { stats, vehicles, report, date, submitMobile } = boot();
submitMobile("机动班1人带交警巡查52公里");
const draft = stats.getDailyReportDraft();
draft.vehicles[0].startKm = "100";
draft.vehicles[0].endKm = "112.4";
const runs = Array.from({ length: 5 }, (_, i) => ({
  id: "trip-" + i, shiftId: draft.shiftId, shiftType: "night", shiftDate: date,
  startedAt: date + "T0" + i + ":00:00+08:00",
  entries: [{ arrivedAt: date + "T0" + i + ":05:00+08:00" }]
}));
const options = { date, activeDraft: draft, patrolRuns: runs.concat(
  { ...runs[0], id: "wrong-shift", shiftId: "different" },
  { ...runs[1], id: "deleted", deleted: true },
  { ...runs[2], id: "unstarted", entries: [] },
  { ...runs[3], id: "late", startedAt: date + "T22:31:00+08:00" },
  runs[4]
) };
const active = report.aggregateDailyReport(options);
assert.equal(active.values.patrolCount, 6);
assert.equal(active.values.headcount, 16);
assert.equal(active.values.patrolMileage, 64);
assert.equal(active.shifts[0].mainTrips + active.shifts[0].mobileTrips, active.values.patrolCount);
assert.match(active.metrics.find(metric => metric.key === "headcount").breakdown, /5趟×3人\+机动1趟\/1人次/);
const archived = { ...draft, id: "archived", vehicles: vehicles.normalizeVehicles(draft), totalDistance: 0 };
const history = report.aggregateDailyReport({ ...options, activeDraft: null, shiftHistory: [archived] });
for (const key of ["patrolCount", "headcount", "patrolMileage", "jointPolicePatrolCount"]) {
  assert.equal(history.values[key], active.values[key]);
}
const mobileOnly = { ...draft, hasJointPolice: false, vehicles: draft.vehicles.slice(1), totalDistance: 0 };
const only = report.aggregateDailyReport({ date, activeDraft: mobileOnly });
assert.equal(only.values.patrolCount, 1);
assert.equal(only.values.headcount, 1);
console.log("PASS: shared trip counts, active and archived mileage, cutoff and legacy scope");
