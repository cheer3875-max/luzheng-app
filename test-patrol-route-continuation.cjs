const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const continueText = "继续巡查下一站（允许重复过站）";

const exitText = "直接归队 / 结束本趟（跳过未遍历）";

function createFixture(lastName = "黄田站", visits = null, setup = false, preparedEntries = null, model = null) {
  const storage = new Map();
  const scheduled = [];
  const toasts = [];
  let writes = 0;
  let modal;
  let focused;
  let now = Date.parse("2026-12-31T20:30:00+08:00");
  class FixtureDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  function element(tag) {
    return {
      tag, children: [], className: "", value: "", style: { setProperty() {} }, attrs: {}, events: {}, dataset: {},
      get classList() {
        const node = this;
        return {
          contains(key) { return node.className.split(" ").includes(key); },
          add(key) { if (!this.contains(key)) node.className += " " + key; },
          remove(key) { node.className = node.className.split(" ").filter(item => item !== key).join(" "); },
          toggle(key, force = !this.contains(key)) { if (force) this.add(key); else this.remove(key); }
        };
      },
      get options() { return this.children; },
      append(...nodes) { nodes.forEach(node => this.appendChild(node)); },
      replaceChildren(...nodes) { this.textContent = ""; this.append(...nodes); },
      appendChild(child) { child.parentNode = this; this.children.push(child); },
      insertBefore(child, reference) {
        if (!reference) { this.appendChild(child); return; }
        child.parentNode = this;
        this.children.splice(this.children.indexOf(reference), 0, child);
      },
      setAttribute(key, value) { this.attrs[key] = value; },
      focus() { focused = this; },
      addEventListener(key, callback) { this.events[key] = callback; },
      set textContent(value) { this.text = String(value); this.children = []; },
      get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(""); },
      get firstChild() { return this.children[0]; },
      get isConnected() { return this === body || Boolean(this.parentNode && this.parentNode.isConnected); },
      querySelector(selector) { return find(this, node => selector.startsWith(".") && node.classList.contains(selector.slice(1))); },
      querySelectorAll() { return []; }
    };
  }
  const body = element("body");
  const directionPill = element("span");
  directionPill.textContent = "往广州 ↑";
  const document = {
    body, createElement: element, createComment: () => element("#comment"),
    createTextNode(value) { const node = element("#text"); node.textContent = value; return node; },
    createDocumentFragment: () => element("#fragment"),
    querySelector: selector => selector === ".shift-locked-main .shift-dir-pill"
      ? (setup ? find(body, node => node.classList.contains("shift-dir-pill")) : directionPill)
      : null,
    getElementById: () => null, addEventListener() {}
  };
  const context = {
    document, console, requestAnimationFrame: callback => scheduled.push(callback),
    Date: FixtureDate, setTimeout(callback, delay) {
      if (delay === 260) scheduled.push(callback);
      else return setTimeout(callback, delay);
    }, clearTimeout,
    localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { writes++; storage.set(key, value); },
      removeItem(key) { writes++; storage.delete(key); }
    }
  };
  context.window = context;
  vm.createContext(context);
  const files = ["js/utils.js", "js/ui.js", "js/storage.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
    "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js", "js/config/project-config.js"];
  if (setup) files.push("js/modules/shift-vehicles.js", "js/modules/shift-stats.js");
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context, { filename: file });
  }
  const app = context.LuzhengApp;
  const ui = app.PatrolRouteUI;
  if (model) {
    const project = app.ProjectConfig;
    const { getActiveProjectContext, getScopeFilter } = project;
    project.getActiveProjectContext = (_, squadId) => getActiveProjectContext(model.config, squadId);
    project.getScopeFilter = () => getScopeFilter(model.config);
  }
  app.getData = () => ({ issues: [], constructionSites: [] });
  app.Utils.copyText = async () => true;
  app.UI.showToast = text => toasts.push(text);
  app.UI.openModal = options => {
    modal = options;
    if (modal.bodyEl) body.appendChild(modal.bodyEl);
    return () => { modal = null; };
  };
  if (setup) {
    const stats = app.Modules["shift-stats"];
    const planner = app.Modules["patrol-route-planner"];
    app.Modules["patrol-checks"] = { getActiveRouteSummary: planner.getActiveRouteSummary, renderShiftRoutePlanner() {} };
    app.getVehicles = () => [{ name: "测试车辆" }];
    Object.assign(stats.getDailyReportDraft(), {
      shiftId: "setup-shift", crewName: "测试班组", shiftKey: "middle",
      vehicles: [{ name: "测试车辆", startKm: "5900" }]
    });
    storage.set("dutyStatus", "setup");
    const host = element("div");
    body.appendChild(host);
    function render() { host.replaceChildren(); stats.render(host); }
    app.renderCurrentTab = render;
    render();
    return {
      app, ui, host, render, toasts, writes: () => writes,
      button: text => find(modal?.bodyEl || host, node => node.tag === "button" && node.textContent === text),
      modal: () => modal,
      dismissModal() { modal = null; },
      advanceMinutes(minutes) { now += minutes * 60000; },
      find,
      flush() { while (scheduled.length) scheduled.shift()(); },
      pill: () => document.querySelector(".shift-locked-main .shift-dir-pill")
    };
  }
  const shift = { shiftId: "shift-evening", shiftDate: "2026-12-31", shiftType: "middle" };
  app.Modules["shift-stats"] = { getActivePatrolShiftContext: () => shift };
  const template = model ? model.template : ui.buildExampleTemplate("gz_first");
  app.CustomDB.savePatrolRouteTemplate(template);
  const previousRun = ui.createRunFromTemplate(template, shift);
  previousRun.id = "first-trip";
  previousRun.status = "finished";
  previousRun.startedAt = "2026-12-31T16:00:00+08:00";
  const run = ui.createRunFromTemplate(template, shift);
  run.id = "second-trip";
  run.startedAt = "2026-12-31T18:00:00+08:00";
  const last = run.entries.find(entry => entry.name === lastName);
  const checked = model ? [] : visits ? visits.map(([name, direction, didUturn]) => {
    const station = run.entries.find(entry => entry.name === name);
    assert.ok(station, "模板缺少 " + name);
    return { ...station, direction, didUturn: Boolean(didUturn), actionMode: didUturn ? "uturn" : station.actionMode };
  }) : run.entries.filter(entry => entry.entryType !== "base" &&
    entry.name !== "龙甫服务区北区" && entry.name !== lastName).concat({ ...last, direction: "广州方向" });
  run.entries = checked.map((entry, index) => ({
    ...entry, arrivedAt: "2026-12-31T19:" + String(index).padStart(2, "0") + ":00+08:00"
  }));
  if (preparedEntries) run.entries = preparedEntries;
  if (model) {
    run.entries = ui.createRunFromTemplate(template, shift).entries;
    run.mileageStart = "1000";
  }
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
  function button(text) { return find(modal?.footerEl || modal?.bodyEl || host, element => element.tag === "button" && element.textContent === text); }
  function current() { return app.CustomDB.getPatrolRouteRuns().find(item => item.id === run.id); }
  function pending() { return Array.from(current().entries).filter(entry => !entry.skipped && !entry.arrivedAt); }
  function flush() { while (scheduled.length) scheduled.shift()(); }
  ui.renderInlineTimeline(host, shift);
  assert.equal(ui.getShiftTripStatusSummary(shift).tripNo, 2);
  flush();
  assert.equal(writes, 0, "首次渲染和延迟填充均不得写盘");
  return {
    app, ui, host, button, current, pending, directionPill, flush, toasts, find,
    modal: () => modal, writes: () => writes, focused: () => focused,
    advanceMinutes(minutes) { now += minutes * 60000; },
    render() { host.replaceChildren(); ui.renderInlineTimeline(host, shift); }
  };
}

function createSkipFixture(pendingCount) {
  const names = ["站点A", "站点B", "站点C", "站点D"].slice(0, pendingCount + 1);
  return createFixture(undefined, null, false, names.map((name, index) => ({
    entryId: "skip-" + index,
    name, direction: "方向A", entryType: "toll_gate", actionMode: "pass",
    linkedConstructionIds: index === 1 ? ["construction-a"] : [],
    arrivedAt: index === 0 ? "2026-12-31T19:00:00+08:00" : ""
  })));
}

const lastOnly = createSkipFixture(1);
assert.match(lastOnly.host.textContent, /待办 1 站/);
lastOnly.button("跳过").events.click();
assert.equal(lastOnly.current().entries.find(entry => entry.entryId === "skip-1")?.skipped, true);
assert.equal(lastOnly.pending().length, 0);
assert.match(lastOnly.host.textContent, /待办 0 站/);
assert.match(lastOnly.toasts.at(-1), /已跳过.*当前方向待办已清空/);
assert.match(lastOnly.focused().textContent, /当前方向待办已清空/);
assert.equal(lastOnly.writes(), 1);
assert.equal(lastOnly.ui.repairActiveRunOnLoad(), false);
lastOnly.render();
lastOnly.flush();
lastOnly.ui.openPatrolRouteModal();
assert.match(lastOnly.modal().bodyEl.textContent, /当前方向待办已清空/);
assert.equal(lastOnly.writes(), 1, "归零态重绘和打开完整视图均不得写盘");
assert.equal(lastOnly.pending().length, 0);
const skippedDot = lastOnly.find(lastOnly.modal().bodyEl, node =>
  node.classList.contains("is-skipped") && node.attrs["aria-label"]?.includes("站点B"));
assert.ok(skippedDot);
skippedDot.events.click();
lastOnly.flush();
lastOnly.button("恢复").events.click();
assert.equal(lastOnly.pending()[0].entryId, "skip-1");
assert.match(lastOnly.modal().bodyEl.textContent, /待办 1 站/);

const middle = createSkipFixture(2);
const oldSkip = middle.button("跳过");
oldSkip.events.click();
assert.equal(middle.current().entries[1].skipped, true);
assert.deepEqual(Array.from(middle.current().entries[1].linkedConstructionIds), ["construction-a"]);
assert.equal(middle.pending()[0].name, "站点C");
assert.match(middle.focused().textContent, /站点C/);
assert.match(middle.toasts.at(-1), /已跳过.*站点B/);
oldSkip.events.click();
assert.match(middle.toasts.at(-1), /已跳过|已变化/);
assert.equal(middle.writes(), 1);
middle.button("跳过").events.click();
assert.equal(middle.current().entries[2].skipped, true, "连续点击不同站点不受全局节流影响");
assert.equal(middle.pending().length, 0);
assert.equal(middle.writes(), 2);
middle.button("+ 临时下收费站").events.click();
const insertModal = middle.modal();
const insertedName = middle.find(insertModal.bodyEl, node => node.tag === "input" && node.placeholder?.startsWith("名称"));
insertedName.value = "站点D";
insertModal.footerEl.events.click();
assert.equal(middle.pending()[0].name, "站点D");
assert.equal(middle.current().entries.at(-1).name, "站点D");
assert.equal(middle.writes(), 3);

const skipFailure = createSkipFixture(1);
const saveSkip = skipFailure.app.CustomDB.savePatrolRouteRun;
skipFailure.app.CustomDB.savePatrolRouteRun = () => null;
skipFailure.button("跳过").events.click();
assert.match(skipFailure.toasts.at(-1), /跳过未能保存/);
assert.equal(skipFailure.pending().length, 1);
assert.equal(skipFailure.writes(), 0);
skipFailure.app.CustomDB.savePatrolRouteRun = saveSkip;
skipFailure.button("跳过").events.click();
assert.equal(skipFailure.pending().length, 0, "保存失败后可重试");

const readOnlyOpen = createSkipFixture(0);
const loadBeforeOpen = readOnlyOpen.app.CustomDB.getPatrolRouteRuns;
readOnlyOpen.app.CustomDB.getPatrolRouteRuns = () => loadBeforeOpen().map(run => {
  if (run.status === "active") run.entries.push({ ...run.entries[0], entryId: "duplicate-open", arrivedAt: "" });
  return run;
});
assert.equal(readOnlyOpen.ui.repairPatrolRunEntries(readOnlyOpen.current()), true, "夹具可触发旧的加载校正");
readOnlyOpen.ui.openPatrolRouteModal();
readOnlyOpen.flush();
assert.equal(readOnlyOpen.writes(), 0, "即使旧路线符合校正条件，打开完整视图也不写盘");

for (const customDirections of [null, {
  ascendingDir: { code: "east", label: "方向A" },
  descendingDir: { code: "west", label: "方向B" }
}]) {
  const fixture = createSkipFixture(2);
  const config = fixture.app.ProjectConfig;
  if (customDirections) {
    const activeContext = config.getActiveProjectContext();
    config.getActiveProjectContext = () => ({ ...activeContext, config: { ...activeContext.config, stakeFormat: customDirections } });
  }
  const directions = customDirections || config.DEFAULT_PROJECT_CONFIG.stakeFormat;
  const run = fixture.current();
  run.entries.forEach(entry => { entry.direction = directions.ascendingDir.label; });
  run.entries[2].direction = directions.descendingDir.label;
  run.entries[2].didUturn = true;
  assert.ok(fixture.app.CustomDB.savePatrolRouteRun(run));
  fixture.render();
  fixture.button("跳过").events.click();
  const stored = fixture.current().entries;
  assert.equal(stored[1].skipped, true, "去程保留跳过记录");
  assert.equal(fixture.pending()[0].name, "站点C", "焦点顺延到掉头站");
  assert.equal(stored[3].direction, directions.descendingDir.label);
  assert.equal(stored[3].recheckBadge, "补查");
  assert.match(fixture.toasts.at(-1), /已安排掉头后补查/);
  const legDot = fixture.find(fixture.host, node =>
    node.classList.contains("is-skipped") && node.attrs["aria-label"]?.includes("站点B"));
  legDot.events.click();
  fixture.flush();
  fixture.button("恢复").events.click();
  assert.deepEqual(fixture.pending().map(entry => entry.name), ["站点B", "站点C"]);
}

console.log("PASS: 普通中间站与末站跳过、连续点击、零写盘重开、插入与恢复、掉头补查及保存失败重试");

const screenshot = createFixture();
assert.match(screenshot.host.textContent, /尚有 1 站未遍历（龙甫服务区北区）/);
assert.doesNotMatch(screenshot.host.textContent, /北区北区/);
assert.match(screenshot.button(continueText).className, /pr-continue-action/);
assert.match(screenshot.button("+ 临时下收费站").className, /pr-continue-action/);
screenshot.button(continueText).events.click();
const next = screenshot.pending()[0];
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
assert.equal(entriesAfterTurn.find(entry => entry.name === "云东海站").direction, "广州方向", "保留上一笔历史方向");
assert.equal(end.pending()[0].name, "唐家站");
assert.equal(end.pending()[0].direction, "广西方向");
assert.equal(end.pending()[0].recheckBadge, "折返补查");
assert.equal(end.pending().at(-1).name, "龙甫服务区北区");
assert.equal(end.pending().at(-1).entryType, "service_area");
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
  if (run.status === "active") {
    const station = run.entries.at(-1);
    station.name = "缺少路线配置的站点";
    delete station.stake;
    delete station.stakeM;
  }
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
const syntheticMiddle = { name: "虚构中段收费站", nodeType: "toll_gate", stakeM: 80000 };
const syntheticQueue = planner.planPatrolContinuation({ name: edge.name, direction: "往临江" }, [edge, target, syntheticMiddle], {
  directions: [east, west], resolveStake: node => node?.stakeM, isRequired: node => node === target
});
assert.deepEqual(Array.from(syntheticQueue.queue, step => [step.node.name, step.direction]), [
  ["虚构中段收费站", "山口方向"], ["虚构西向站", "山口方向"]
]);
const midTripTurns = [
  ["四会中心站", "广西方向"],
  ["龙甫服务区北区", "广西方向"],
  ["四会西站", "广州方向", true],
  ["龙甫服务区南区", "广州方向"],
  ["黄田站", "广州方向", true],
  ["大旺站", "广州方向"],
  ["唐家站", "广西方向", true]
];

const repeated = createFixture("唐家站", midTripTurns);
assert.match(repeated.host.textContent, /尚有 1 站未遍历（云东海）/);
assert.equal(repeated.directionPill.textContent, "往广西 ↓");
assert.equal(repeated.app.Modules["patrol-route-planner"].getActiveRouteSummary({ metadataOnly: true }).name, "广西方向");
repeated.button(continueText).events.click();
assert.deepEqual(repeated.pending().map(entry => entry.name), ["大旺站", "龙甫服务区北区", "四会西站", "黄田站"]);
assert.match(repeated.host.textContent, /未遍历「云东海站」在往广州方向，可在本站选「掉头」折返/);
repeated.button("跳过").events.click();
assert.equal(repeated.pending()[0].name, "龙甫服务区北区");
assert.equal(repeated.current().entries.at(-4).skipped, true);
repeated.button("跳过").events.click();
repeated.button("跳过").events.click();
repeated.button("跳过").events.click();
assert.equal(repeated.pending().length, 0);
assert.equal(repeated.ui.repairActiveRunOnLoad(), false, "加载校正不得重新生成刚跳过的队尾");
repeated.button(continueText).events.click();
assert.notEqual(repeated.pending()[0].name, "黄田站");
assert.equal(repeated.pending()[0].recheckBadge, "折返补查");
repeated.flush();
assert.equal(repeated.writes(), 6);

const straight = createFixture("唐家站", midTripTurns);
straight.button(continueText).events.click();
const originalTail = straight.pending().slice(1).map(entry => entry.entryId);
straight.button("确认到达并复制").events.click();
straight.flush();
assert.deepEqual(straight.pending().map(entry => entry.entryId), originalTail, "打卡后保留原续巡队列");

const turned = createFixture("唐家站", midTripTurns);
turned.button(continueText).events.click();
turned.button("掉头").events.click();
assert.deepEqual(turned.pending().map(entry => entry.name), ["大旺站", "唐家站", "云东海站"]);
assert.equal(turned.pending()[0].direction, "广州方向");
assert.equal(turned.directionPill.textContent, "往广州 ↑");
turned.button("确认到达并复制").events.click();
turned.flush();
assert.deepEqual(turned.pending().map(entry => entry.name), ["唐家站", "云东海站"]);

for (const finishNow of [false, true]) {
  const exit = createFixture("唐家站", midTripTurns);
  assert.match(exit.button(exitText).className, /pr-continue-action pr-continue-exit/);
  exit.button(exitText).events.click();
  assert.match(exit.modal().bodyEl.textContent, /尚有 1 站未遍历：云东海/);
  assert.equal(exit.writes(), 0, "打开确认弹窗不得写盘");
  exit.button(finishNow ? "立即结束本趟巡查" : "生成归队待办卡").events.click();
  assert.equal(exit.modal(), null);
  assert.equal(exit.writes(), 1);
  if (finishNow) {
    assert.equal(exit.current().status, "finished");
    assert.ok(exit.current().finishedAt);
  } else {
    assert.equal(exit.current().status, "active");
    assert.equal(exit.pending()[0].name, "四会中心站");
    assert.equal(exit.pending()[0].actionMode, "return_standby");
    assert.equal(exit.pending()[0].recheckBadge, "提前归队");
    assert.equal(exit.ui.repairActiveRunOnLoad(), false);
    exit.button("确认归队并复制").events.click();
    exit.flush();
    assert.equal(exit.current().status, "finished");
  }
}
const failedExit = createFixture("唐家站", midTripTurns);
failedExit.button(exitText).events.click();
failedExit.app.CustomDB.savePatrolRouteRun = () => null;
failedExit.button("立即结束本趟巡查").events.click();
assert.ok(failedExit.modal(), "保存失败时保留确认面板");
assert.equal(failedExit.current().status, "active");
assert.match(failedExit.toasts.at(-1), /未能保存/);
assert.equal(failedExit.writes(), 0);

const setup = createFixture(undefined, null, true);
assert.equal(setup.app.Modules["patrol-route-planner"].loadPresetRoutes().length, 0);
assert.equal(setup.button("往广州 ↑").attrs["aria-pressed"], "true");
const setupWrites = setup.writes();
setup.button("往广西 ↓").events.click();
assert.equal(setup.button("往广西 ↓").attrs["aria-pressed"], "true");
assert.equal(setup.writes(), setupWrites, "选择方向时仅更新表单");
setup.button("开始巡查").events.click();
const startedRun = setup.ui.getActiveRun();
const directionClick = { stopPropagation() {} };
function assertDeparture(label, firstStop) {
  assert.equal(setup.pill().textContent, "往" + label + (label === "广州" ? " ↑" : " ↓"));
  const run = setup.ui.getActiveRun();
  assert.equal(run.id, startedRun.id);
  assert.equal(run.entries[0].direction, label + "方向");
  assert.equal(run.entries[1].name, firstStop);
  assert.match(setup.host.textContent, new RegExp("从四会中心站出发往" + label + "方向开始巡查"));
}
assertDeparture("广西", "龙甫服务区北区");
const beforeRender = setup.writes();
setup.render();
assert.equal(setup.writes(), beforeRender, "纯渲染零写盘");
setup.pill().events.click(directionClick);
assertDeparture("广州", "大旺站");
setup.pill().events.click(directionClick);
assertDeparture("广西", "龙甫服务区北区");
assert.equal(setup.app.CustomDB.getPatrolRouteRuns().length, 1, "切换仍为第 1 趟");

const checkedRun = setup.ui.getActiveRun();
checkedRun.entries[0].arrivedAt = checkedRun.startedAt;
assert.ok(setup.app.CustomDB.savePatrolRouteRun(checkedRun));
setup.render();
const checkedBefore = JSON.stringify(setup.ui.getActiveRun());
const checkedWrites = setup.writes();
setup.pill().events.click(directionClick);
assert.equal(JSON.stringify(setup.ui.getActiveRun()), checkedBefore);
assert.equal(setup.writes(), checkedWrites);
assert.match(setup.toasts.at(-1), /本趟已开始巡查.*掉头/);
console.log("PASS: 接班无预设仍可选择、广西开巡、零打卡双向切换、已打卡提示、渲染零写盘");

function startPatrol(directionText) {
  const fixture = createFixture(undefined, null, true);
  fixture.button(directionText).events.click();
  fixture.button("开始巡查").events.click();
  fixture.button("确认到达并复制").events.click();
  fixture.flush();
  fixture.advanceMinutes(20);
  return fixture;
}
function pendingList(fixture) {
  return Array.from(fixture.ui.getActiveRun().entries).filter(entry => !entry.skipped && !entry.arrivedAt);
}
function pendingNames(fixture) {
  return pendingList(fixture).map(entry => entry.name);
}
const cross = startPatrol("往广州 ↑");
const db = cross.app.CustomDB;
assert.equal(db.parseUturnStakeM("K2690+500"), 2690500);
assert.equal(db.parseUturnStakeM("k2690+50"), 2690050);
assert.equal(db.parseUturnStakeM("K2690"), 2690000);
assert.equal(db.parseUturnStakeM("2690.5"), 2690500);
assert.equal(db.parseUturnStakeM("K2690+1500"), null);
assert.ok(db.saveTollGateRule({ name: "测试跨线收费站", crossHighwayUturn: true, anchorStake: "K2694+000" }));
db.openManagerModal({ initialGroup: "patrol" });
const ruleLabel = cross.find(cross.modal().bodyEl, node => node.tag === "strong" && node.textContent === "测试跨线收费站（跨高速）");
const ruleRow = ruleLabel.parentNode;
const defaultStake = cross.find(ruleRow, node => node.tag === "input" && node.placeholder.includes("2690.5"));
assert.equal(defaultStake.value, "K2694+000", "兼容旧字段名");
defaultStake.value = "K2695";
cross.find(ruleRow, node => node.tag === "button" && node.textContent === "保存桩号").events.click();
assert.equal(db.getStationRule("测试跨线收费站").uturnStake, "K2695+000");
cross.dismissModal();
cross.button("插入").events.click();
const crossModal = cross.modal();
const crossChip = cross.find(crossModal.bodyEl, node => node.tag === "button" && node.textContent === "测试跨线收费站跨高速");
assert.ok(crossChip);
crossChip.events.click();
const nodeName = cross.find(crossModal.bodyEl, node => node.tag === "input" && node.placeholder.startsWith("名称（"));
assert.equal(nodeName.value, "测试跨线收费站");
const anchor = cross.find(crossModal.bodyEl, node => node.tag === "input" && node.placeholder.includes("2690.5"));
assert.equal(anchor.value, "K2695+000");
assert.match(cross.button("掉头").className, /is-active/);
anchor.value = "2690.5";
crossModal.footerEl.events.click();
assert.equal(pendingList(cross)[0].uturnStake, "K2690+500", "桩号经保存和加载仍可读取");
assert.equal(cross.pill().textContent, "往广州 ↑", "仅插入待办时保持驶入方向");
cross.button("确认到达并复制").events.click();
cross.flush();
assert.deepEqual(pendingNames(cross), ["龙甫服务区北区", "四会西站", "黄田站"]);
assert.equal(cross.pill().textContent, "往广西 ↓");
const afterCrossCheckin = cross.writes();
cross.render();
cross.flush();
assert.equal(cross.writes(), afterCrossCheckin, "带锚点的路线纯渲染零写盘");

const service = startPatrol("往广西 ↓");
assert.equal(pendingNames(service)[0], "龙甫服务区北区");
const serviceDB = service.app.CustomDB;
const serviceRule = serviceDB.getStationRule("龙甫服务区北区", "service_area");
assert.equal(serviceRule.allowUturn, true);
assert.equal(serviceDB.getStationRule("龙甫服务区北区", "service_area", { squadId: "squad_2" }).allowUturn, false);
assert.ok(serviceDB.saveTollGateRule({ ...serviceRule, allowUturn: false }));
service.render();
assert.equal(service.button("掉头"), undefined);
assert.ok(serviceDB.saveTollGateRule({ ...serviceRule, allowUturn: true }));
service.render();
assert.ok(service.button("掉头"));
service.button("插入").events.click();
const serviceModal = service.modal();
const serviceChip = service.find(serviceModal.bodyEl, node => node.tag === "button" && node.textContent === "龙甫服务区北区服务区");
assert.ok(serviceChip);
serviceChip.events.click();
assert.match(service.button("掉头").className, /is-active/);
service.dismissModal();
service.button("掉头").events.click();
assert.equal(service.pill().textContent, "往广西 ↓", "待办选择尚未确认");
service.button("确认到达并复制").events.click();
service.flush();
assert.deepEqual(pendingNames(service), ["大旺站", "唐家站", "云东海站"]);
assert.equal(service.pill().textContent, "往广州 ↑");
for (const file of ["js/data/custom-db.js", "js/modules/numeric-inputs.js", "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js"]) {
  assert.equal(fs.readFileSync(path.join(__dirname, file), "utf8").includes("(" + "?<!"), false, file);
}
console.log("PASS: 跨高速站与服务区快捷回填、桩号持久化、反向多站队列、配置隔离、无负向后行断言");

for (const model of [
  { stakes: ["K105", "K104", "103.0", "K102"], suffix: "递减", preset: 103500, manual: null },
  { stakes: ["K102", "K103", "104.0", "K105"], suffix: "递增", preset: 104500, manual: "103.5" }
]) {
  const fixture = createFixture(undefined, null, true);
  fixture.button("开始巡查").events.click();
  const config = fixture.app.CustomDB;
  const original = fixture.ui.getActiveRun();
  const names = ["站A", "站B", "站C", "站D"];
  const template = {
    id: "test-stakes-" + model.suffix,
    name: "占位主线路线",
    squadId: original.squadId,
    nodes: names.map((name, i) => ({
      name, nodeType: "toll_gate", defaultAction: "pass", outDirection: "down", stake: model.stakes[i]
    }))
  };
  assert.ok(config.savePatrolRouteTemplate(template));
  const prepared = fixture.ui.createRunFromTemplate(template, original);
  prepared.id = original.id;
  prepared.entries[0].arrivedAt = original.startedAt;
  prepared.entries[0].direction = prepared.entries[1].direction = "广州方向";
  assert.ok(config.savePatrolRouteRun(prepared));
  fixture.advanceMinutes(20);
  fixture.render();

  const crossName = "占位跨线互通";
  assert.ok(config.saveTollGateRule({ name: crossName, crossHighwayUturn: true, uturnStake: "", anchorStakeM: model.preset }));
  fixture.button("插入").events.click();
  const modal = fixture.modal();
  fixture.find(modal.bodyEl, node => node.tag === "button" && node.textContent === crossName + "跨高速").events.click();
  const input = fixture.find(modal.bodyEl, node => node.tag === "input" && node.placeholder.includes("2690.5"));
  assert.equal(config.parsePatrolStakeM(input.value), model.preset);
  if (model.manual) {
    input.value = "不能识别的桩号";
    input.events.input({});
    assert.equal(input.attrs["aria-invalid"], "true");
    assert.match(modal.bodyEl.textContent, /主线桩号格式无效/);
    const beforeInvalid = fixture.writes();
    modal.footerEl.events.click();
    assert.equal(fixture.writes(), beforeInvalid);
    assert.equal(fixture.modal(), modal);
    input.value = model.manual;
    input.events.input({});
  }
  assert.equal(input.attrs["aria-invalid"], "false");
  assert.match(modal.bodyEl.textContent, /已识别主线桩号：K103\+500/);
  modal.footerEl.events.click();
  const storedTurn = pendingList(fixture)[0];
  assert.equal(storedTurn.name, crossName);
  assert.equal(storedTurn.uturnStake, "K103+500");
  assert.equal(config.parsePatrolStakeM(storedTurn.uturnStake), 103500);
  assert.match(fixture.host.textContent, /已识别主线桩号：K103\+500/);

  fixture.button("确认到达并复制").events.click();
  fixture.flush();
  assert.deepEqual(pendingNames(fixture), ["站C", "站D"], model.suffix + "路线必须排除车尾的站B");
  const remaining = fixture.ui.evaluateReturnToBaseGate(fixture.ui.getActiveRun(), fixture.ui.buildRequiredStopKeys(template.nodes), {});
  assert.ok(remaining.pendingStopKeys.some(key => key.includes("站B")));
  assert.equal(fixture.ui.getActiveRun().entries.find(e => e.name === crossName).uturnStake, "K103+500");
  assert.match(fixture.host.textContent, /最近：.*占位跨线互通.*已识别主线桩号：K103\+500/);
  const beforeRender = fixture.writes();
  fixture.render();
  fixture.flush();
  assert.equal(fixture.writes(), beforeRender, model.suffix + "路线纯渲染零写盘");
}
assert.equal(fs.readFileSync(path.join(__dirname, "css/styles.css"), "utf8").includes("(" + "?<!"), false);
console.log("PASS: 递增与递减模板均排除上游站B、规则桩号与手改桩号全链透传、异常格式阻止保存、已识别桩号回显、零写盘渲染");

console.log("PASS: 双项目规划、第 2 趟方向徽章、多站续巡、打卡保留队列、跳过队尾、掉头重排、提前归队与结束、纯渲染零写盘");

function makeTopologyModel(suffix, segments, nodes, labels, hasServiceArea) {
  const squadId = "fixture-squad-" + suffix;
  const names = { start: "虚构集结点", skip: "虚构枢纽站", near: "虚构前序站", shared: "虚构枢纽站", turn: "虚构端点站", service: "虚构服务区" };
  const [out, back] = labels;
  const template = {
    id: "fixture-route-" + suffix,
    squadId,
    name: "虚构巡查路线" + suffix,
    nodes: nodes.map(([id, line, stakeM]) => ({
      nodeId: id, name: names[id], lineCode: segments[line].lineCode, stakeM,
      stopKey: segments[line].lineCode + "|" + names[id] + "|",
      nodeType: id === "service" ? "service_area" : (id === "start" && hasServiceArea ? "base" : "toll_gate"),
      outDirection: id === "service" || id === "turn" ? "return-" + suffix : "out-" + suffix,
      allowUturn: id === "turn",
      defaultUturn: id === "turn",
      defaultAction: id === "turn" ? "uturn" : (id === "service" ? "service_area" : (id === "start" && hasServiceArea ? "depart" : "pass"))
    }))
  };
  const turn = template.nodes.find(node => node.nodeId === "turn");
  return {
    template, labels, hasServiceArea,
    config: {
      orgId: "fixture-org", projectId: "fixture-project-" + suffix,
      featureFlags: { hasServiceArea },
      stakeFormat: {
        ascendingDir: { code: "out-" + suffix, label: out },
        descendingDir: { code: "return-" + suffix, label: back }
      },
      squads: [{
        squadId, segments,
        turnaroundEndpoints: [{ stopKey: turn.stopKey, name: turn.name, stakeM: turn.stakeM, turnToDirCode: turn.outDirection }]
      }]
    }
  };
}

for (const model of [
  makeTopologyModel("A", [
    { lineCode: "A1", startM: 100000, endM: 160000 },
    { lineCode: "A2", startM: 100000, endM: 160000 }
  ], [["start", 0, 112000], ["turn", 1, 155000], ["shared", 1, 125000], ["near", 0, 150000],
    ["service", 0, 140000], ["skip", 0, 125000]], ["方向A", "方向B"], true),
  makeTopologyModel("B", [
    { lineCode: "B1", startM: 216000, endM: 200000 }
  ], [["start", 0, 215000], ["turn", 0, 201000], ["near", 0, 207000], ["skip", 0, 211000]],
  ["方向C", "方向D"], false)
]) {
  const fixture = createFixture(undefined, null, false, null, model);
  const [out, back] = model.labels;
  const keys = fixture.ui.buildRequiredStopKeys(model.template.nodes, model.config);
  const skipKey = model.template.nodes.find(node => node.nodeId === "skip").stopKey;
  const next = () => fixture.pending()[0];
  const gate = () => fixture.ui.evaluateReturnToBaseGate(fixture.current(), keys, {});
  const checkIn = (id, direction) => {
    const entry = next();
    assert.equal(entry.nodeId, id);
    assert.equal(entry.direction, direction);
    fixture.advanceMinutes(45);
    fixture.render();
    fixture.button("确认到达并复制").events.click();
    fixture.flush();
    const saved = fixture.current().entries.find(item => item.entryId === entry.entryId);
    assert.equal(saved.direction, direction);
    assert.ok(saved.arrivedAt);
    return saved;
  };

  checkIn("start", out);
  assert.equal(next().nodeId, "skip", "从当前坐标出发，先到最近站");
  const firstSkip = next().entryId;
  fixture.button("跳过").events.click();
  assert.deepEqual(Array.from(gate().skippedStopKeys), [skipKey]);
  assert.equal(gate().returnUnlocked, false);
  checkIn("near", out);
  if (model.hasServiceArea) {
    assert.equal(next().nodeId, "shared", "跨路段之后才经过相同桩号的另一站");
    checkIn("shared", out);
    assert.deepEqual(Array.from(gate().skippedStopKeys), [skipKey], "同名、同桩号的另一线路站点独立计数");
  }

  assert.equal(next().nodeId, "turn");
  fixture.button("直行").events.click();
  assert.equal(fixture.directionPill.textContent, out + " ↑");
  fixture.button("掉头").events.click();
  assert.equal(fixture.directionPill.textContent, back + " ↓");
  assert.equal(next().direction, back);
  const returnLeg = model.hasServiceArea ? ["shared", "near", "service"] : ["near"];
  assert.deepEqual(fixture.pending().slice(1).map(entry => [entry.nodeId, entry.direction]),
    returnLeg.concat("skip").map(id => [id, back]));
  const turn = checkIn("turn", back);
  const readRuns = fixture.app.CustomDB.getPatrolRouteRuns;
  const beforeOldRoute = fixture.writes();
  fixture.app.CustomDB.getPatrolRouteRuns = () => readRuns().map(run => {
    if (run.status === "active") run.entries.find(entry => !entry.arrivedAt && !entry.skipped).direction = out;
    return run;
  });
  fixture.render();
  fixture.flush();
  const oldRouteCard = fixture.find(fixture.host, el => el.classList.contains("pr-inline-title"));
  assert.ok(oldRouteCard.textContent.includes(back), "存量冲突方向应在内存中校正");
  assert.equal(fixture.writes(), beforeOldRoute);
  fixture.app.CustomDB.getPatrolRouteRuns = readRuns;
  fixture.render();
  returnLeg.forEach(id => checkIn(id, back));
  assert.equal(next().nodeId, "skip");
  assert.equal(next().direction, back);
  assert.notEqual(next().entryId, firstSkip);
  const secondSkip = next().entryId;
  fixture.button("跳过").events.click();
  assert.equal(gate().returnUnlocked, true);
  assert.equal(gate().pendingStopKeys.length + gate().skippedStopKeys.length, 0);
  assert.deepEqual(Array.from(gate().twiceSkippedStopKeys), [skipKey]);
  assert.equal(next().actionMode, "return_standby");
  assert.equal(next().direction, back);
  assert.match(fixture.toasts.at(-1), /本趟二次跳过已豁免/);
  assert.doesNotMatch(fixture.host.textContent, /跳过未查|当前方向待办已清空/);
  assert.ok(fixture.button("确认归队并复制"));

  const beforeOpen = fixture.writes();
  fixture.render();
  fixture.flush();
  fixture.ui.openPatrolRouteModal();
  fixture.flush();
  const modal = fixture.modal().bodyEl;
  const dots = fixture.find(modal, el => el.classList.contains("patrol-dot-track"));
  const dotIds = dots.children.filter(el => el.classList.contains("patrol-dot-btn")).map(el => el.attrs["data-entry-id"]);
  assert.deepEqual(dotIds, Array.from(fixture.current().entries, entry => entry.entryId));
  for (const id of [firstSkip, turn.entryId, secondSkip]) {
    const dot = fixture.find(modal, el => el.classList.contains("patrol-dot-btn") && el.attrs["data-entry-id"] === id);
    const isTurn = id === turn.entryId;
    assert.equal(dot.classList.contains("is-uturn"), isTurn);
    assert.equal(dot.classList.contains("is-skipped"), !isTurn);
    dot.events.click();
    fixture.flush();
    const detail = fixture.find(modal, el => el.classList.contains("patrol-dot-detail"));
    assert.equal(detail.attrs["data-entry-id"], id);
    assert.ok(detail.textContent.includes(id === firstSkip ? out : back));
    if (isTurn) assert.ok(detail.textContent.includes(dot.attrs["aria-label"].match(/^（[0-9]+）/)[0]));
  }
  assert.equal(fixture.writes(), beforeOpen, "重绘、打开完整时间轴与展开历史节点全程零写盘");
  fixture.app.CustomDB.getPatrolRouteRuns = () => readRuns().map(run => {
    if (run.status === "active") run.entries = run.entries.filter(entry => entry.actionMode !== "return_standby");
    return run;
  });
  fixture.render();
  fixture.flush();
  assert.ok(fixture.button("确认归队并复制"), "存量已遍历趟次应补齐归队卡");
  assert.equal(fixture.writes(), beforeOpen, "存量归队卡只在内存补齐");
  fixture.app.CustomDB.getPatrolRouteRuns = readRuns;
  fixture.advanceMinutes(90);
  fixture.render();
  fixture.button("确认归队并复制").events.click();
  fixture.flush();
  assert.equal(fixture.current().status, "finished");
  assert.equal(fixture.current().mileageStart, "1000");
  assert.equal(fixture.current().entries.at(-1).actionMode, "return_standby");
}

console.log("PASS: 两套虚构拓扑顺序、掉头方向、跳过豁免、归队打卡、历史节点逐笔对齐与零写盘");
