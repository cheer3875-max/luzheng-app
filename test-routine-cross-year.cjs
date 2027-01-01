const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const repoRoot = __dirname;
let writeCount = 0;
const store = {};
const localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v) { writeCount += 1; store[k] = String(v); },
  removeItem(k) { delete store[k]; }
};

const sandbox = {
  window: { localStorage, LuzhengApp: {}, addEventListener() {} },
  localStorage,
  document: { addEventListener() {} },
  console, Date, Math, JSON, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  setTimeout, clearTimeout
};
sandbox.global = sandbox.window;
vm.createContext(sandbox);

["js/utils.js", "js/storage.js", "js/modules/routine.js"].forEach((rel) => {
  vm.runInContext(fs.readFileSync(path.join(repoRoot, rel), "utf8"), sandbox, { filename: rel });
});

const routine = sandbox.window.LuzhengApp.Modules.routine;
assert.ok(routine && typeof routine.parseMilestoneText === "function", "parseMilestoneText exported");
assert.ok(typeof routine.evaluateRadarItem === "function", "evaluateRadarItem exported");

function dayDiffLocal(ymdStr, refDate) {
  const [y, m, d] = ymdStr.split("-").map(Number);
  const a = new Date(y, m - 1, d);
  const b = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

// 1. 跨年末：2026-12-28 看「甲班组 · 元旦12月27日前/春运1月18日前」 -> 元旦超期1天，春运剩21天
const dec28 = new Date(2026, 11, 28, 9, 0, 0);
const msDec28 = routine.parseMilestoneText("甲班组 · 元旦12月27日前/春运1月18日前", dec28);
assert.strictEqual(msDec28.length, 2);
assert.strictEqual(msDec28[0].dueDate, "2026-12-27");
assert.strictEqual(dayDiffLocal(msDec28[0].dueDate, dec28), -1, "元旦12-27 should be overdue 1 day on 2026-12-28");
assert.strictEqual(msDec28[1].dueDate, "2027-01-18");
assert.strictEqual(dayDiffLocal(msDec28[1].dueDate, dec28), 21, "春运01-18 should be 21 days left on 2026-12-28");
console.log("1. CROSS-YEAR END (2026-12-28 -> 2027-01-18 = 21d) PASSED");

// 2. 同年初：2027-01-01 看「乙班组 · 元旦12月27日前/春运1月18日前」 -> 元旦超期5天，春运剩17天（修复 382 天 Bug）
const jan01 = new Date(2027, 0, 1, 9, 44, 0);
const msJan01 = routine.parseMilestoneText("乙班组 · 元旦12月27日前/春运1月18日前", jan01);
assert.strictEqual(msJan01.length, 2);
assert.strictEqual(msJan01[0].dueDate, "2026-12-27");
assert.strictEqual(dayDiffLocal(msJan01[0].dueDate, jan01), -5, "元旦12-27 should be overdue 5 days on 2027-01-01");
assert.strictEqual(msJan01[1].dueDate, "2027-01-18", "Must be 2027-01-18, NOT 2028-01-18");
assert.strictEqual(dayDiffLocal(msJan01[1].dueDate, jan01), 17, "春运01-18 should be 17 days left on 2027-01-01");
console.log("2. SAME-YEAR START (2027-01-01 -> 2027-01-18 = 17d, no 382d bug) PASSED");

// 3. 单节点跨年：春运1月15日前
const msSingleDec = routine.parseMilestoneText("丙班组 · 春运1月15日前", dec28);
assert.strictEqual(msSingleDec[0].dueDate, "2027-01-15");
assert.strictEqual(dayDiffLocal(msSingleDec[0].dueDate, dec28), 18);
const msSingleJan = routine.parseMilestoneText("丙班组 · 春运1月15日前", jan01);
assert.strictEqual(msSingleJan[0].dueDate, "2027-01-15");
assert.strictEqual(dayDiffLocal(msSingleJan[0].dueDate, jan01), 14);
console.log("3. SINGLE MILESTONE CROSS-YEAR PASSED");

// 4. evaluateRadarItem 纯只读零写盘
writeCount = 0;
const ev = routine.evaluateRadarItem(
  { id: "t_demo", title: "元旦/春运联动单位检查：示例单位", note: "乙班组 · 元旦12月27日前/春运1月18日前", cycle: "special", completed: false },
  jan01
);
assert.strictEqual(ev.status, "overdue");
assert.strictEqual(ev.milestones[1].dueDate, "2027-01-18");
assert.strictEqual(writeCount, 0, "evaluateRadarItem must NOT write to storage");
console.log("4. PURE READ-ONLY EVALUATION PASSED");

// 5. 390×844 深/浅色双主题真实浏览器检查（无横向溢出、无空按钮、无 382 天错算、无重复红标）
const { runBrowserTest } = require("./test-vms-export.cjs");
const browserScripts = [
  "js/utils.js", "js/storage.js", "js/fileStore.js", "js/ui.js",
  "js/data/custom-db.js", "js/modules/vms-inspection.js",
  "js/modules/study.js", "js/modules/routine.js"
];

runBrowserTest({
  scriptPaths: browserScripts,
  assets: browserScripts.concat(["css/styles.css"]),
  viewport: { width: 390, height: 844 },
  extraHead: '<meta name="viewport" content="width=390,initial-scale=1"><link rel="stylesheet" href="/css/styles.css">',
  body: '<main id="app-main"></main><div id="modal-root" class="modal-root"></div>',
  test: async function () {
    const App = window.LuzhengApp;
    const d = App.Storage.loadData();
    d.routine.items = [
      { id: "r1", title: "元旦/春运联动单位检查：示例单位", note: "乙班组 · 元旦12月27日前/春运1月18日前", cycle: "special", completed: false }
    ];
    App.getData = () => d;
    App.commitData = () => {};
    App.renderCurrentTab = () => {};
    const host = document.getElementById("app-main");
    for (const theme of ["light", "dark"]) {
      document.documentElement.dataset.theme = theme;
      host.innerHTML = "";
      App.Modules.study.render(host);
      const emptyStudy = [...host.querySelectorAll("button")].filter(b => getComputedStyle(b).display !== "none" && !b.textContent.trim());
      if (emptyStudy.length) throw new Error("study empty btn " + theme);
      if (document.documentElement.scrollWidth > 391) throw new Error("study overflow " + theme + " " + document.documentElement.scrollWidth);
      host.innerHTML = "";
      App.Modules.routine.render(host);
      const emptyRoutine = [...host.querySelectorAll("button")].filter(b => getComputedStyle(b).display !== "none" && !b.textContent.trim());
      if (emptyRoutine.length) throw new Error("routine empty btn " + theme);
      if (document.documentElement.scrollWidth > 391) throw new Error("routine overflow " + theme + " " + document.documentElement.scrollWidth);
      if (host.textContent.includes("剩382天")) throw new Error("still 382d " + theme);
      if (host.textContent.includes("已超期 5 天")) throw new Error("duplicate overdue badge " + theme);
    }
  }
}).then(() => {
  console.log("5. HEADLESS 390x844 LIGHT & DARK THEME CHECK PASSED (ZERO OVERFLOW, ZERO EMPTY BTNS, NO DUP BADGE)");
  console.log("=== ALL ROUTINE CROSS-YEAR & 390x844 UI TESTS PASSED 100% ===");
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
