const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function boot() {
  const disk = new Map();
  let modal;
  function node(tag) {
    return {
      tag, value: "", children: [], style: {}, events: {}, classList: { toggle() {} },
      appendChild(child) { this.children.push(child); },
      addEventListener(type, callback) { this.events[type] = callback; }
    };
  }
  const context = {
    document: { createElement: node },
    localStorage: {
      getItem: key => disk.get(key) ?? null,
      setItem: (key, value) => disk.set(key, value)
    }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ["js/utils.js", "js/storage.js", "js/modules/shift-vehicles.js",
    "js/modules/shift-stats.js", "js/modules/holiday-daily-report.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  }
  const app = context.LuzhengApp;
  app.UI = {
    createFormGroup(label, child) { return Object.assign(node("group"), { label, children: [child] }); },
    openModal(config) { modal = config; return () => {}; },
    showToast() {}
  };
  app.getVehicles = () => [];
  app.getData = () => ({});
  app.renderCurrentTab = () => {};
  const stats = app.Modules["shift-stats"];
  const vehicles = app.Modules["shift-vehicles"];
  const report = app.HolidayDailyReport;
  const date = "2027-01-01";
  app.Storage.saveShiftDraft({
    shiftLocked: true, date, shiftKey: "night", shiftId: "night-current",
    patrolHeadcount: 3, hasJointPolice: true, vehicles: [vehicles.createVehicleEntry("", "patrol")]
  });
  function find(root, predicate) {
    if (predicate(root)) return root;
    for (const child of root.children) {
      const match = find(child, predicate);
      if (match) return match;
    }
  }
  function submitMobile(paste, km) {
    stats.openAddMobileEntryModal();
    if (paste) {
      const input = find(modal.bodyEl, el => el.tag === "textarea");
      input.value = paste;
      input.events.input();
    } else {
      find(modal.bodyEl, el => el.textContent === "直接输入车辆公里数").events.click();
      find(modal.bodyEl, el => el.label === "行驶公里数（km）").children[0].value = km;
    }
    find(modal.footerEl, el => el.textContent === "确认添加机动班").events.click();
  }
  return { app, stats, vehicles, report, date, submitMobile };
}

if (require.main === module) {
  const { stats, vehicles, report, date, submitMobile } = boot();
  submitMobile("01:00 机动班1人带交警巡查52公里");
  submitMobile("02:00 机动班1人带交警巡查52公里");
  stats.invalidateDraftCache();
  const draft = stats.getDailyReportDraft();
  const mobile = draft.vehicles.filter(v => v.teamType === "mobile");
  assert.equal(mobile.length, 2);
  assert.ok(mobile.every(v => !v.name && v.directKm === "52" && v.jointPolice && v.id));
  assert.equal(new Set(mobile.map(v => v.id)).size, 2);
  assert.equal(draft.hasJointPolice, true);
  assert.equal(draft.patrolHeadcount, 3);
  const active = report.aggregateDailyReport({ date, activeDraft: draft });
  assert.equal(active.values.patrolMileage, 104);
  assert.equal(active.values.jointPolicePatrolCount, 3);
  const mixed = { ...draft, mobileVehicles: [mobile[0], { ...mobile[1], id: "independent" }] };
  assert.equal(vehicles.calculateMileageSummary(mixed).mobileTotal, 156);
  assert.equal(report.computeShiftJointPoliceCounts(mixed).total, 4);
  assert.match(stats.buildHandoverReport(draft), /路警联合巡查：3 次/);
  submitMobile(null, "1.5");
  assert.equal(report.aggregateDailyReport({ date, activeDraft: stats.getDailyReportDraft() }).values.patrolMileage, 106);
  console.log("PASS: two pasted mobile trips, unique IDs, reload, joint patrol and manual mileage");
}

module.exports = { boot };
