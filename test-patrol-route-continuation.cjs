const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const continueText = "继续巡查下一站（允许重复过站）";

function createFixture(lastName = "黄田站") {
  const storage = new Map();
  const scheduled = [];
  const toasts = [];
  let writes = 0;
  function element(tag) {
    return {
      tag, children: [], style: {}, attrs: {}, events: {},
      classList: { toggle() {}, add() {}, remove() {} },
      appendChild(child) { child.parentNode = this; this.children.push(child); },
      insertBefore(child, reference) {
        if (!reference) { this.appendChild(child); return; }
        child.parentNode = this;
        this.children.splice(this.children.indexOf(reference), 0, child);
      },
      setAttribute(key, value) { this.attrs[key] = value; },
      addEventListener(key, callback) { this.events[key] = callback; },
      set textContent(value) { this.text = String(value); this.children = []; },
      get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(""); },
      get firstChild() { return this.children[0]; },
      get isConnected() { return this === body || Boolean(this.parentNode && this.parentNode.isConnected); },
      querySelectorAll() { return []; }
    };
  }
  const body = element("body");
  const document = {
    body, createElement: element, createComment: () => element("#comment"),
    querySelector: () => null, getElementById: () => null
  };
  const context = {
    document, console, requestAnimationFrame: callback => scheduled.push(callback),
    setTimeout, clearTimeout,
    localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { writes++; storage.set(key, value); }
    }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ["js/utils.js", "js/storage.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
    "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js", "js/config/project-config.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  }
  const app = context.LuzhengApp;
  const ui = app.PatrolRouteUI;
  app.getData = () => ({ issues: [], constructionSites: [] });
  app.UI = {
    createBadge(text) { const badge = element("span"); badge.textContent = text; return badge; },
    showToast(text) { toasts.push(text); }
  };
  const shift = { shiftId: "shift-evening", shiftDate: "2026-12-31", shiftType: "middle" };
  app.Modules["shift-stats"] = { getActivePatrolShiftContext: () => shift };
  const template = ui.buildExampleTemplate("gz_first");
  app.CustomDB.savePatrolRouteTemplate(template);
  const previousRun = ui.createRunFromTemplate(template, shift);
  previousRun.id = "first-trip";
  previousRun.status = "finished";
  previousRun.startedAt = "2026-12-31T16:00:00+08:00";
  const run = ui.createRunFromTemplate(template, shift);
  run.id = "second-trip";
  run.startedAt = "2026-12-31T18:00:00+08:00";
  const last = run.entries.find(entry => entry.name === lastName);
  run.entries = run.entries.filter(entry => entry.entryType !== "base" &&
    entry.name !== "龙甫服务区北区" && entry.name !== lastName).concat(last)
    .map((entry, index) => ({
      ...entry, arrivedAt: "2026-12-31T19:" + String(index).padStart(2, "0") + ":00+08:00"
    }));
  run.entries.at(-1).direction = "广州方向";
  const store = JSON.parse(storage.get(app.CustomDB.STORAGE_KEY));
  store.patrolRouteRuns = [run, previousRun];
  storage.set(app.CustomDB.STORAGE_KEY, JSON.stringify(store));
  writes = 0;
  const host = element("div");
  body.appendChild(host);
  function find(root, predicate) {
    if (predicate(root)) return root;
    for (const child of root.children) {
      const found = find(child, predicate);
      if (found) return found;
    }
  }
  function button(text) { return find(host, element => element.tag === "button" && element.textContent === text); }
  function current() { return app.CustomDB.getPatrolRouteRuns().find(item => item.id === run.id); }
  ui.renderInlineTimeline(host, shift);
  assert.equal(ui.getShiftTripStatusSummary(shift).tripNo, 2);
  while (scheduled.length) scheduled.shift()();
  assert.equal(writes, 0, "首次渲染和延迟填充均不得写盘");
  return { app, ui, host, button, current, toasts, writes: () => writes };
}

const screenshot = createFixture();
assert.match(screenshot.host.textContent, /尚有 1 站未遍历（龙甫服务区北区）/);
assert.doesNotMatch(screenshot.host.textContent, /北区北区/);
assert.match(screenshot.button(continueText).className, /pr-continue-action/);
assert.match(screenshot.button("+ 临时下收费站").className, /pr-continue-action/);
screenshot.button(continueText).events.click();
const next = screenshot.current().entries.at(-1);
assert.equal(next.name, "四会西站");
assert.equal(next.recheckBadge, "重复过站");
assert.equal(next.arrivedAt, "");
assert.ok(screenshot.button("确认到达并复制"));
assert.equal(screenshot.writes(), 1);
assert.equal(screenshot.ui.repairActiveRunOnLoad(), false, "加载校正保留已明确选择的复查站");
assert.equal(screenshot.writes(), 1);

const end = createFixture("云东海站");
end.button(continueText).events.click();
const entriesAfterTurn = end.current().entries;
assert.equal(entriesAfterTurn.at(-2).direction, "广州方向", "保留上一笔历史方向");
assert.equal(entriesAfterTurn.at(-1).name, "龙甫服务区北区");
assert.equal(entriesAfterTurn.at(-1).entryType, "service_area");
assert.equal(entriesAfterTurn.at(-1).direction, "广西方向");
assert.equal(entriesAfterTurn.at(-1).recheckBadge, "折返补查");
assert.ok(end.button("确认到达并复制"));
assert.equal(end.writes(), 1);

const failure = createFixture();
failure.app.CustomDB.savePatrolRouteRun = () => null;
failure.button(continueText).events.click();
assert.equal(failure.current().entries.some(entry => !entry.skipped && !entry.arrivedAt), false);
assert.ok(failure.button("+ 临时下收费站"));
assert.match(failure.toasts.at(-1), /未能保存/);

const unconfigured = createFixture();
const readRuns = unconfigured.app.CustomDB.getPatrolRouteRuns;
unconfigured.app.CustomDB.getPatrolRouteRuns = () => readRuns().map(run => {
  if (run.status === "active") run.entries.at(-1).name = "缺少路线配置的站点";
  return run;
});
unconfigured.button(continueText).events.click();
assert.equal(unconfigured.writes(), 0);
assert.match(unconfigured.toasts.at(-1), /手动选站/);
assert.ok(unconfigured.button("+ 临时下收费站"));

const planner = end.app.Modules["patrol-route-planner"];
const east = { code: "east", label: "临江方向", aliases: ["往临江"], step: 1 };
const west = { code: "west", label: "山口方向", step: -1 };
const edge = { name: "虚构东端枢纽", nodeType: "toll_gate", stakeM: 83000, defaultUturn: true };
const target = { name: "虚构西向站", nodeType: "toll_gate", stakeM: 75000 };
const synthetic = planner.selectPatrolContinuation({ name: edge.name, direction: "往临江" }, [edge, target], {
  directions: [east, west], resolveStake: node => node?.stakeM, isRequired: node => node === target
});
assert.equal(synthetic.node, target);
assert.equal(synthetic.direction, "山口方向");
assert.equal(synthetic.turnedBack, true);
console.log("PASS: second-trip reproduction, persisted revisit, endpoint reversal, original name, zero-write render, failed save and alternate route configuration");
