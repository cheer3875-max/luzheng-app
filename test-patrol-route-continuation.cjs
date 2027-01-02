const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const continueText = "继续巡查下一站（允许重复过站）";
const remainingText = "衔接剩余未遍历路段";

const exitText = "直接归队 / 结束本趟（跳过未遍历）";

function createFixture(lastName = "黄田站", visits = null, setup = false, preparedEntries = null, traversal = null) {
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
  if (traversal) {
    const config = app.ProjectConfig;
    const context = config.getActiveProjectContext();
    config.getActiveProjectContext = () => ({
      ...context,
      config: { ...context.config, stakeFormat: traversal.directions }
    });
  }
  const baseTemplate = ui.buildExampleTemplate("gz_first");
  const template = traversal ? { squadId: baseTemplate.squadId, ...traversal.template } : (preparedEntries ? {
    ...baseTemplate, id: "prepared-route", name: "虚构路线",
    nodes: preparedEntries.map(entry => ({ ...entry, nodeType: entry.entryType }))
  } : baseTemplate);
  app.CustomDB.savePatrolRouteTemplate(template);
  const previousRun = ui.createRunFromTemplate(template, shift);
  previousRun.id = "first-trip";
  previousRun.status = "finished";
  previousRun.startedAt = "2026-12-31T16:00:00+08:00";
  const run = ui.createRunFromTemplate(template, shift);
  run.id = "second-trip";
  run.startedAt = "2026-12-31T18:00:00+08:00";
  const last = run.entries.find(entry => entry.name === lastName);
  const checked = preparedEntries ? [] : visits ? visits.map(([name, direction, didUturn]) => {
    const station = run.entries.find(entry => entry.name === name);
    assert.ok(station, "模板缺少 " + name);
    return { ...station, direction, didUturn: Boolean(didUturn), actionMode: didUturn ? "uturn" : station.actionMode };
  }) : run.entries.filter(entry => entry.entryType !== "base" &&
    entry.name !== "龙甫服务区北区" && entry.name !== lastName).concat({ ...last, direction: "广州方向" });
  run.entries = checked.map((entry, index) => ({
    ...entry, arrivedAt: "2026-12-31T19:" + String(index).padStart(2, "0") + ":00+08:00"
  }));
  if (preparedEntries) {
    run.entries = preparedEntries;
    run.requiredStopKeys = ui.buildRequiredStopKeys(traversal?.template.nodes || preparedEntries);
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

for (const model of [
  { labels: ["方向A", "方向B"], stakes: [101, 103, 107, 109, 105], service: true },
  { labels: ["方向C", "方向D"], stakes: [45, 43, 40, 36, 42], service: false }
]) {
  const directions = {
    ascendingDir: { code: "forward", label: model.labels[0] },
    descendingDir: { code: "backward", label: model.labels[1] }
  };
  const nodes = model.stakes.map((stake, index) => ({
    nodeId: "topology-" + index, name: "站点" + (index + 1),
    nodeType: model.service && index === 4 ? "service_area" : "toll_gate",
    outDirection: index >= 3 ? "backward" : "forward",
    defaultUturn: index === 3, stake: "K" + stake + "+000"
  }));
  const template = { id: "virtual-route", name: "虚构路线", nodes };
  const entries = nodes.map((node, index) => ({
    ...node, entryType: node.nodeType, entryId: node.nodeId,
    direction: model.labels[index >= 3 ? 1 : 0],
    didUturn: node.defaultUturn, actionMode: node.defaultUturn ? "uturn" : "pass",
    arrivedAt: index === 0 ? "2026-12-31T19:00:00+08:00" : ""
  }));
  const route = createFixture(undefined, null, false, entries.slice(0, 2), { template, directions });
  assert.equal(route.writes(), 0);
  for (let index = 1; index <= 3; index++) {
    assert.equal(route.pending()[0].name, nodes[index].name);
    const before = route.writes();
    route.render();
    route.flush();
    assert.equal(route.writes(), before);
    assert.equal(route.button(continueText), undefined);
    route.button("跳过").events.click();
    assert.equal(route.writes(), before + 1);
    assert.equal(route.current().entries.find(entry => entry.name === nodes[index].name).skipped, true);
    if (index < 3) {
      assert.equal(route.pending()[0].name, nodes[index + 1].name);
      assert.match(route.host.textContent, /待办 1 站/);
      assert.doesNotMatch(route.toasts.at(-1), /待办已清空/);
      assert.doesNotMatch(route.host.textContent, /本方向已至端点/);
    }
  }
  assert.equal(route.pending().length, 0);
  assert.match(route.host.textContent, /本方向已至端点，尚有 4 站未遍历/);
  assert.equal(route.button(continueText), undefined);
  assert.ok(route.button("+ 临时下收费站"));
  assert.ok(route.button(exitText));
  route.ui.openPatrolRouteModal();
  route.flush();
  assert.equal(route.writes(), 3);
  route.button(remainingText).events.click();
  assert.equal(route.pending()[0].name, nodes[4].name);
  assert.equal(route.pending()[0].direction, model.labels[1]);
  assert.equal(route.pending()[0].recheckBadge, "折返补查");
  assert.equal(route.writes(), 4);

  const queued = createFixture(undefined, null, false, [entries[0], entries[1], entries[4], entries[2]], { template, directions });
  queued.button("跳过").events.click();
  assert.deepEqual(queued.pending().map(entry => entry.name), [nodes[2].name, nodes[4].name]);
  assert.equal(queued.pending()[0].entryId, entries[2].entryId, "复用已在队列里的同向站");
  assert.equal(queued.writes(), 1);

  const checked = entries.map(entry => ({ ...entry, arrivedAt: "2026-12-31T19:00:00+08:00" }));
  const complete = createFixture(undefined, null, false, checked, { template, directions });
  assert.match(complete.host.textContent, /本趟路线已遍历完整/);
  assert.ok(complete.button(continueText));
  assert.equal(complete.button(remainingText), undefined);
  assert.equal(complete.writes(), 0);
  complete.button(continueText).events.click();
  assert.ok(complete.pending()[0]);
  assert.equal(complete.button(continueText), undefined);
  assert.equal(complete.writes(), 1);
}

const screenshot = createFixture();
assert.match(screenshot.host.textContent, /尚有 1 站未遍历（龙甫服务区北区）/);
assert.doesNotMatch(screenshot.host.textContent, /北区北区/);
assert.equal(screenshot.button(continueText), undefined);
assert.match(screenshot.button(remainingText).className, /pr-continue-action/);
assert.match(screenshot.button("+ 临时下收费站").className, /pr-continue-action/);
screenshot.button(remainingText).events.click();
const next = screenshot.pending()[0];
assert.equal(next.entryType, "service_area");
assert.equal(next.recheckBadge, "折返补查");
assert.equal(next.arrivedAt, "");
assert.ok(screenshot.button("确认到达并复制"));
assert.equal(screenshot.writes(), 1);
assert.equal(screenshot.ui.repairActiveRunOnLoad(), false, "加载校正保留已明确选择的复查站");
assert.equal(screenshot.writes(), 1);

const end = createFixture("云东海站");
end.button(remainingText).events.click();
const entriesAfterTurn = end.current().entries;
assert.equal(entriesAfterTurn.find(entry => entry.name === "云东海站").direction, "广州方向", "保留上一笔历史方向");
assert.equal(end.pending()[0].direction, "广西方向");
assert.equal(end.pending()[0].recheckBadge, "折返补查");
assert.equal(end.pending().at(-1).name, "龙甫服务区北区");
assert.equal(end.pending().at(-1).entryType, "service_area");
assert.ok(end.button("确认到达并复制"));
assert.equal(end.writes(), 1);

const failure = createFixture();
failure.app.CustomDB.savePatrolRouteRun = () => null;
failure.button(remainingText).events.click();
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
unconfigured.button(remainingText).events.click();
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
assert.equal(repeated.button(continueText), undefined);
repeated.button(remainingText).events.click();
assert.equal(repeated.pending().length, 1);
assert.equal(repeated.pending()[0].recheckBadge, "折返补查");
repeated.button("跳过").events.click();
assert.equal(repeated.pending().length, 0);
assert.equal(repeated.ui.repairActiveRunOnLoad(), false, "加载校正不得重新生成刚跳过的队尾");
assert.equal(repeated.button(continueText), undefined);
repeated.flush();
assert.equal(repeated.writes(), 2);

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
