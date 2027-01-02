const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sources = [
  "js/utils.js", "js/ui.js", "js/storage.js", "js/config/project-config.js",
  "js/data/custom-db.js", "js/modules/numeric-inputs.js",
  "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js"
];
const date = "2026-12-31";
const start = date + "T23:45:00+08:00";
const nextDate = "2027-01-01";
const shift = { shiftId: "shift-a", shiftDate: date, shiftType: "night" };
const otherProject = {
  orgId: "org-b", projectId: "project-b", projectName: "示例项目B",
  squads: [{ squadId: "squad-b", squadName: "示例班组B", segments: [{ startM: 8000, endM: 16000 }] }],
  directionLabels: { up: "东向", down: "西向" },
  shifts: [{ key: "day" }, { key: "night" }]
};

function createFixture(project, stationType = "service_area", mode = "pass", legacyEntry = {}) {
  const storage = new Map();
  const frames = [];
  const timers = new Map();
  const mutations = [];
  let writes = 0;
  let timerId = 0;
  let modal;
  class FixtureDate extends Date {
    constructor(...args) { super(...(args.length ? args : [FixtureDate.now()])); }
    static now() { return Date.parse(start); }
  }
  function find(root, predicate) {
    if (predicate(root)) return root;
    for (const child of root.children) {
      const result = find(child, predicate);
      if (result) return result;
    }
  }
  function element(tag) {
    return {
      tag, children: [], attrs: {}, events: {}, className: "", dataset: {}, hidden: false, value: "",
      style: { setProperty() {} },
      get classList() {
        return {
          contains: key => this.className.split(" ").includes(key),
          toggle: (key, force) => {
            const classes = new Set(this.className.split(" "));
            if (force ?? !classes.has(key)) classes.add(key);
            else classes.delete(key);
            this.className = Array.from(classes).join(" ");
          },
          add: key => this.classList.toggle(key, true),
          remove: key => this.classList.toggle(key, false)
        };
      },
      get isConnected() {
        return this === body || Boolean(this.parentNode?.isConnected && this.parentNode.children.includes(this));
      },
      set textContent(value) { this.text = String(value); this.children = []; },
      get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(""); },
      get firstChild() { return this.children[0]; },
      appendChild(node) { this.children.push(node); node.parentNode = this; return node; },
      append(...nodes) { nodes.forEach(node => this.appendChild(node)); },
      insertBefore(node, reference) {
        if (!reference) return this.appendChild(node);
        this.children.splice(this.children.indexOf(reference), 0, node);
        node.parentNode = this;
        return node;
      },
      setAttribute(key, value) { this.attrs[key] = String(value); },
      addEventListener(key, callback) { (this.events[key] ||= []).push(callback); },
      dispatch(key, event = {}) { this.events[key]?.forEach(handler => handler(event)); },
      querySelector(selector) { return find(this, node => selector.startsWith(".") && node.classList.contains(selector.slice(1))); },
      querySelectorAll() { return []; }
    };
  }
  const body = element("body");
  const doc = {
    ...element("#document"), body, activeElement: null, visibilityState: "visible",
    getElementById: () => null, querySelector: () => null, createElement: element,
    createComment: () => element("#comment"), createDocumentFragment: () => element("#fragment"),
    createTextNode(value) { const node = element("#text"); node.textContent = value; return node; }
  };
  const context = {
    document: doc, console, Date: FixtureDate, requestAnimationFrame: fn => frames.push(fn),
    setTimeout(fn, delay) { timers.set(++timerId, { fn, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem(key, value) { writes++; storage.set(key, value); },
      removeItem: key => storage.delete(key)
    }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of sources) vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  const app = context.LuzhengApp;
  const db = app.CustomDB;
  const config = app.ProjectConfig;
  if (project) {
    const activeContext = config.getActiveProjectContext;
    const scopeFilter = config.getScopeFilter;
    config.getActiveProjectContext = () => activeContext(project);
    config.getScopeFilter = () => scopeFilter(project);
  }
  const scope = config.getScopeFilter();
  app.getData = () => ({ issues: [], constructionSites: [] });
  app.Sync = { notifyLocalMutation: key => mutations.push(key) };
  app.Utils.copyText = async () => true;
  app.UI.openModal = options => { modal = options; return () => { modal = null; }; };
  app.Modules["shift-stats"] = { getActivePatrolShiftContext: () => shift };
  const name = stationType === "service_area" ? "服务区A" : (mode === "uturn" ? "掉头位A" : "收费站A");
  const template = {
    id: "route-a", name: "巡查路线A", ...scope,
    nodes: [{ nodeId: "node-a", nodeType: stationType, name, defaultAction: mode, outDirection: "up" }]
  };
  const run = app.PatrolRouteUI.createRunFromTemplate(template, shift);
  Object.assign(run.entries[0], legacyEntry);
  const station = { id: "station-a", name, nodeType: stationType, ...scope, hasOuterPlaza: true, allowUturn: true };
  storage.set(db.STORAGE_KEY, JSON.stringify({ patrolRouteTemplates: [template], patrolRouteRuns: [run], tollGateRules: [station] }));
  const host = body.appendChild(element("div"));
  function flush() { while (frames.length) frames.shift()(); }
  function render() {
    host.textContent = "";
    app.PatrolRouteUI.renderInlineTimeline(host, shift);
    flush();
  }
  render();
  assert.equal(writes, 0, "读取与渲染旧记录不得写盘");
  const select = label => find(host, node => node.attrs["aria-label"] === label);
  const button = label => find(host, node => node.tag === "button" && node.textContent === label);
  function type(input, value, commit = true) {
    doc.activeElement = input;
    input.dispatch("focus");
    input.value = value;
    input.dispatch("input");
    if (commit) {
      doc.activeElement = null;
      input.dispatch("focusout");
    }
  }
  return {
    db, name, scope, doc, host, render, flush, select, button, type, mutations,
    writes: () => writes, current: () => db.getPatrolRouteRuns()[0].entries[0],
    preview: () => host.querySelector(".pr-note-preview-text")?.textContent,
    modal: () => modal, find, pendingDelays: () => Array.from(timers.values(), timer => timer.delay)
  };
}

for (const project of [undefined, otherProject]) {
  const fixture = createFixture(project);
  const { db, name, scope, select, button, type } = fixture;
  const duration = select("检查时长（分钟）");
  const startField = select("开始");
  const endField = select("检查结束");
  assert.equal(duration.value, "30");
  assert.equal(startField.value, "23:45");
  assert.equal(endField.value, "00:15");
  assert.equal(fixture.current().serviceAreaDurationMinutes, undefined);
  assert.equal(fixture.current().leftAt, "");

  button("15m").dispatch("click");
  assert.equal(fixture.current().leftAt, nextDate + "T00:00:00+08:00");
  assert.equal(fixture.current().serviceAreaDurationMinutes, 15);
  assert.equal(button("15m").attrs["aria-pressed"], "true");
  assert.match(fixture.preview(), /00时00分/);

  const beforeTyping = fixture.writes();
  type(duration, "47", false);
  assert.equal(endField.value, "00:32", "有效输入立即更新结束时间预览");
  assert.equal(fixture.writes(), beforeTyping, "输入过程中静默延迟写盘");
  assert.ok(fixture.pendingDelays().includes(800));
  fixture.doc.visibilityState = "hidden";
  fixture.doc.dispatch("visibilitychange");
  fixture.doc.activeElement = null;
  duration.dispatch("focusout");
  assert.equal(fixture.writes(), beforeTyping + 1);
  assert.equal(fixture.current().leftAt, nextDate + "T00:32:00+08:00");

  for (const invalid of ["", "0", "-5", "241", "1.5", "2e1", "abc"]) {
    const before = fixture.writes();
    type(duration, invalid);
    assert.equal(duration.attrs["aria-invalid"], "true");
    assert.equal(fixture.writes(), before);
    assert.equal(endField.value, "00:32");
    assert.equal(fixture.current().serviceAreaDurationMinutes, 47);
  }

  button("30m").dispatch("click");
  assert.equal(fixture.current().leftAt, nextDate + "T00:15:00+08:00");
  type(startField, "2347");
  button("+5m").dispatch("click");
  assert.equal(fixture.current().leftAt, nextDate + "T00:22:00+08:00");
  type(endField, "0040");
  assert.equal(fixture.current().lockedTimeSlots.t2, true);
  type(startField, "2358");
  button("+5m").dispatch("click");
  assert.equal(fixture.current().times.t1, nextDate + "T00:03:00+08:00");
  assert.equal(fixture.current().leftAt, nextDate + "T00:40:00+08:00");
  button("此刻").dispatch("click");
  assert.equal(fixture.current().leftAt, nextDate + "T00:40:00+08:00");
  button("45m").dispatch("click");
  assert.equal(fixture.current().lockedTimeSlots.t2, undefined);
  assert.equal(fixture.current().leftAt, nextDate + "T00:30:00+08:00");
  assert.match(fixture.preview(), /00时30分/);

  const beforeDefault = fixture.mutations.length;
  button("设为默认").dispatch("click");
  assert.equal(db.getStationRule(name, "service_area", scope).defaultCheckDurationMinutes, 45);
  assert.equal(fixture.mutations.length, beforeDefault + 1);
  assert.equal(fixture.mutations.at(-1), "custom-db");
  assert.equal(db.getStationRule(name, "service_area", { ...scope, squadId: "squad-other" }).defaultCheckDurationMinutes, undefined);
  assert.equal(db.getStationRule(name, "service_area", { ...scope, projectId: "project-other" }).defaultCheckDurationMinutes, undefined);
  assert.equal(db.saveServiceAreaDefaultDuration(name, 241, scope), null);
  for (const [minutes, expected] of [["1", "23:46"], ["240", "03:45"]]) {
    type(duration, minutes);
    assert.equal(endField.value, expected);
    assert.equal(fixture.current().serviceAreaDurationMinutes, Number(minutes));
  }

  const run = db.getPatrolRouteRuns()[0];
  Object.assign(run.entries[0], { serviceAreaDurationMinutes: undefined, times: {}, lockedTimeSlots: {}, leftAt: "", pinnedArrivedHHMM: "" });
  assert.ok(db.savePatrolRouteRun(run));
  const beforeRender = fixture.writes();
  fixture.render();
  assert.equal(select("检查时长（分钟）").value, "45");
  assert.equal(select("检查结束").value, "00:30");
  assert.equal(fixture.writes(), beforeRender);
}

const legacyPending = createFixture(otherProject, "service_area", "pass", {
  times: { t1: date + "T10:20:00+08:00", t2: date + "T10:30:00+08:00" },
  lockedTimeSlots: { t1: true }
});
assert.equal(legacyPending.select("开始").value, "10:20");
assert.equal(legacyPending.select("检查结束").value, "10:50");
assert.equal(legacyPending.writes(), 0);

const legacy = createFixture(otherProject, "service_area", "pass", { arrivedAt: start, leftAt: nextDate + "T00:05:00+08:00" });
legacy.host.querySelector(".patrol-dot-btn").dispatch("click");
legacy.flush();
legacy.button("修改").dispatch("click");
legacy.flush();
assert.equal(legacy.select("检查结束").value, "00:05", "渲染时保留旧记录已保存的结束时间");
assert.equal(legacy.select("检查时长（分钟）").value, "30");
assert.equal(legacy.writes(), 0);

const settings = createFixture(otherProject);
settings.db.openManagerModal({ initialGroup: "patrol" });
const settingsBody = settings.modal().bodyEl;
const settingsField = settings.find(settingsBody, node => node.attrs["aria-label"] === "默认检查时长（分钟）");
const settingsSave = settings.find(settingsBody, node => node.tag === "button" && node.textContent === "保存默认时长");
assert.equal(Number(settingsField.value), 30);
assert.equal(settings.writes(), 0, "配置弹窗打开时不得写盘");
settingsField.value = "1.5";
settingsSave.dispatch("click");
assert.equal(settings.writes(), 0);
settingsField.value = "60";
settingsSave.dispatch("click");
assert.equal(settings.db.getStationRule(settings.name, "service_area").defaultCheckDurationMinutes, 60);
assert.equal(settings.mutations.at(-1), "custom-db");
settings.render();
assert.equal(settings.select("检查结束").value, "00:45");

for (const [stationType, mode, endLabel, expectedEnd, subLabel] of [
  ["toll_gate", "refuse_overload", "拒超结束", "23:55"],
  ["toll_gate", "plaza_and_refuse", "拒超结束", "00:00", "外广场结束"],
  ["toll_gate", "uturn", undefined, undefined],
  ["base", "pass", undefined, undefined]
]) {
  const fixture = createFixture(undefined, stationType, mode);
  assert.equal(fixture.select("检查时长（分钟）"), undefined);
  assert.equal(fixture.button("设为默认"), undefined);
  assert.equal(fixture.select("到达").value, "23:45");
  if (endLabel) assert.equal(fixture.select(endLabel).value, expectedEnd);
  else assert.equal(fixture.host.querySelector(".pr-slot-grid").children.length, 1);
  if (subLabel) assert.equal(fixture.select(subLabel).value, "23:50");
  assert.equal(fixture.writes(), 0);
}

for (const file of [...sources, "css/styles.css"]) {
  const source = fs.readFileSync(path.join(__dirname, file), "utf8");
  for (const suffix of ["?<=", "?<!"]) assert.equal(source.includes("(" + suffix), false, file);
}
console.log("PASS: 服务区双项目默认时长、跨午夜、快捷档位、输入校验、时间锁、同步持久化与渲染零写盘");
console.log("PASS: 收费站、多时间槽、掉头位及中心站行为保持原有");
