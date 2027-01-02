const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createFixture(lastName = "黄田站", visits = null, setup = false, preparedEntries = null) {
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
      setItem(key, value) { writes++; storage.set(key) || storage.set(key, value); },
      removeItem(key) { writes++; storage.delete(key); }
    }
  };
  context.localStorage.setItem = function (key, value) { writes++; storage.set(key, value); };
  context.window = context;
  vm.createContext(context);
  const files = [
    "js/utils.js", "js/ui.js", "js/storage.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
    "js/modules/patrol-route-planner.js", "js/patrol-engine.js", "js/modules/patrol-route-ui.js", "js/config/project-config.js"
  ];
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
  const checked = visits ? visits.map(([name, direction, didUturn]) => {
    const station = run.entries.find(entry => entry.name === name);
    assert.ok(station, "模板缺少 " + name);
    return { ...station, direction, didUturn: Boolean(didUturn), actionMode: didUturn ? "uturn" : station.actionMode };
  }) : run.entries.filter(entry => entry.entryType !== "base" &&
    entry.name !== "龙甫服务区北区" && entry.name !== lastName).concat({ ...last, direction: "广州方向" });
  run.entries = checked.map((entry, index) => ({
    ...entry, arrivedAt: "2026-12-31T19:" + String(index).padStart(2, "0") + ":00+08:00"
  }));
  if (preparedEntries) run.entries = preparedEntries;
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

// 1. 单待办站跳过：首次跳过进入 resume_skip（显示「续巡补查」），二次手动跳过（confirmSkip: true）清空待办
const lastOnly = createSkipFixture(1);
assert.match(lastOnly.host.textContent, /待办 1 站/);
lastOnly.button("跳过").events.click();
assert.equal(lastOnly.current().entries.find(entry => entry.entryId === "skip-1")?.skipped, true);
assert.equal(lastOnly.pending().length, 1, "首次跳过不豁免，进入续巡补查队列");
assert.equal(lastOnly.ui.deriveRunPatrolEngineState(lastOnly.current()).state.nextStop.mode, "resume_skip");
assert.equal(lastOnly.pending()[0].recheckBadge, "续巡补查");
assert.match(lastOnly.host.textContent, /站点B.*续巡补查/);
assert.equal(lastOnly.writes(), 1);

// 二次跳过（confirmSkip: true）后待办真正清空
lastOnly.button("跳过").events.click();
assert.equal(lastOnly.pending().length, 0);
assert.match(lastOnly.host.textContent, /待办 0 站/);
assert.match(lastOnly.toasts.at(-1), /当前方向待办已清空/);
assert.match(lastOnly.focused().textContent, /当前方向待办已清空/);
assert.equal(lastOnly.writes(), 2);
assert.equal(lastOnly.ui.repairActiveRunOnLoad(), false);
lastOnly.render();
lastOnly.flush();
lastOnly.ui.openPatrolRouteModal();
assert.match(lastOnly.modal().bodyEl.textContent, /当前方向待办已清空/);
assert.equal(lastOnly.writes(), 2, "归零态重绘和打开完整视图均不得写盘");
const skippedDot = lastOnly.find(lastOnly.modal().bodyEl, node =>
  node.classList.contains("is-skipped") && node.attrs["aria-label"]?.includes("站点B"));
assert.ok(skippedDot);
skippedDot.events.click();
lastOnly.flush();
lastOnly.button("恢复").events.click();
assert.equal(lastOnly.pending()[0].entryId, "skip-1");
assert.match(lastOnly.modal().bodyEl.textContent, /待办 1 站/);

// 2. 中间站跳过：跳过站点B 后推进到站点C（mode: 'normal'，严禁拼接「续巡补查」）；常规清空后再切回站点B（'resume_skip'）
const middle = createSkipFixture(2);
const oldSkip = middle.button("跳过");
oldSkip.events.click();
assert.equal(middle.current().entries[1].skipped, true);
assert.deepEqual(Array.from(middle.current().entries[1].linkedConstructionIds), ["construction-a"]);
assert.equal(middle.pending()[0].name, "站点C");
assert.equal(middle.ui.deriveRunPatrolEngineState(middle.current()).state.nextStop.mode, "normal");
assert.equal(middle.pending()[0].recheckBadge, "");
assert.doesNotMatch(middle.host.textContent, /续巡补查/, "常规推进站严禁拼接续巡补查");
assert.match(middle.focused().textContent, /站点C/);
assert.match(middle.toasts.at(-1), /已跳过.*站点B/);
oldSkip.events.click();
assert.match(middle.toasts.at(-1), /已跳过|已变化/);
assert.equal(middle.writes(), 1);

// 跳过站点C -> 常规站清空，切回 skippedList 队首站点B（mode: 'resume_skip'）
middle.button("跳过").events.click();
assert.equal(middle.pending()[0].name, "站点B");
assert.equal(middle.ui.deriveRunPatrolEngineState(middle.current()).state.nextStop.mode, "resume_skip");
assert.equal(middle.pending()[0].recheckBadge, "续巡补查");
assert.match(middle.host.textContent, /站点B.*续巡补查/);
// 连续二次跳过站点B、站点C 后清空，随后测试「+ 临时下收费站」
middle.button("跳过").events.click();
assert.equal(middle.pending()[0].name, "站点C");
assert.equal(middle.ui.deriveRunPatrolEngineState(middle.current()).state.nextStop.mode, "resume_skip");
assert.equal(middle.pending()[0].recheckBadge, "续巡补查");
middle.button("跳过").events.click();
assert.equal(middle.pending().length, 0);
middle.button("+ 临时下收费站").events.click();
const insertModal = middle.modal();
const insertedName = middle.find(insertModal.bodyEl, node => node.tag === "input" && node.placeholder?.startsWith("名称"));
insertedName.value = "站点D";
insertModal.footerEl.events.click();
assert.equal(middle.pending()[0].name, "站点D");
assert.equal(middle.current().entries.at(-1).name, "站点D");

// 3. 保存失败回滚与重试 + 纯打开弹窗零写盘
const skipFailure = createSkipFixture(1);
const saveSkip = skipFailure.app.CustomDB.savePatrolRouteRun;
skipFailure.app.CustomDB.savePatrolRouteRun = () => null;
skipFailure.button("跳过").events.click();
assert.match(skipFailure.toasts.at(-1), /跳过未能保存/);
assert.equal(skipFailure.current().entries.find(e => e.entryId === "skip-1")?.skipped, false);
assert.equal(skipFailure.writes(), 0);
skipFailure.app.CustomDB.savePatrolRouteRun = saveSkip;
skipFailure.button("跳过").events.click();
assert.equal(skipFailure.current().entries.find(e => e.entryId === "skip-1")?.skipped, true, "保存失败后可重试");

const readOnlyOpen = createSkipFixture(0);
const loadBeforeOpen = readOnlyOpen.app.CustomDB.getPatrolRouteRuns;
readOnlyOpen.app.CustomDB.getPatrolRouteRuns = () => loadBeforeOpen().map(run => {
  if (run.status === "active") run.entries.push({ ...run.entries[0], entryId: "duplicate-open", arrivedAt: "" });
  return run;
});
assert.equal(readOnlyOpen.ui.repairPatrolRunEntries(readOnlyOpen.current()), true, "夹具可触发重复待办去重");
readOnlyOpen.ui.openPatrolRouteModal();
readOnlyOpen.flush();
assert.equal(readOnlyOpen.writes(), 0, "打开完整视图零写盘");

// 4. 中心站归队兜底（return_base 动态读取配置站名）与现场交接结束本趟（handover_end）
{
  const customBaseFixture = createFixture(undefined, null, true);
  customBaseFixture.button("开始巡查").events.click();
  const dbRef = customBaseFixture.app.CustomDB;
  const active = customBaseFixture.ui.getActiveRun();
  const customTpl = {
    id: "tpl-custom-squad",
    squadId: active.squadId,
    name: "虚构支队巡查模板",
    nodes: [
      { nodeId: "cb_0", name: "虚构驻地中心站", nodeType: "base", outDirection: "up", defaultAction: "depart" },
      { nodeId: "cb_1", name: "虚构甲站", nodeType: "toll_gate", outDirection: "up", stake: "K10+000", stakeM: 10000, defaultAction: "pass" },
      { nodeId: "cb_2", name: "虚构乙站", nodeType: "toll_gate", outDirection: "down", stake: "K20+000", stakeM: 20000, defaultUturn: true, defaultAction: "uturn" },
      { nodeId: "cb_3", name: "虚构驻地中心站", nodeType: "base", outDirection: "down", defaultAction: "return_standby", noteTemplate: "{{t1}}返回{{nodeName}}待命。" }
    ]
  };
  assert.ok(dbRef.savePatrolRouteTemplate(customTpl));
  const customRun = customBaseFixture.ui.createRunFromTemplate(customTpl, active);
  customRun.id = active.id;
  assert.ok(dbRef.savePatrolRouteRun(customRun));
  customBaseFixture.render();
  const writesBefore = customBaseFixture.writes();
  customBaseFixture.render();
  customBaseFixture.flush();
  assert.equal(customBaseFixture.writes(), writesBefore, "自定义驻地渲染零写盘");

  // 中心站出发 -> 跳过虚构甲站 -> 打卡虚构乙站（常规站清空） -> 切回虚构甲站（续巡补查） -> 补查打卡 -> 输出虚构驻地中心站（return_base）
  customBaseFixture.button("确认到达并复制").events.click();
  customBaseFixture.flush();
  customBaseFixture.advanceMinutes(10);
  assert.match(customBaseFixture.host.textContent, /虚构甲站/);
  assert.doesNotMatch(customBaseFixture.host.textContent, /续巡补查/);

  customBaseFixture.button("跳过").events.click();
  assert.match(customBaseFixture.host.textContent, /虚构乙站/);
  assert.doesNotMatch(customBaseFixture.host.textContent, /续巡补查/, "跳过甲站后乙站保持 normal");

  customBaseFixture.button("确认到达并复制").events.click();
  customBaseFixture.flush();
  customBaseFixture.advanceMinutes(10);
  assert.match(customBaseFixture.host.textContent, /虚构甲站.*续巡补查/, "常规站清空后进入 resume_skip");

  customBaseFixture.button("确认到达并复制").events.click();
  customBaseFixture.flush();
  customBaseFixture.advanceMinutes(10);
  assert.match(customBaseFixture.host.textContent, /虚构驻地中心站/, "动态读取配置中心站名渲染归队兜底卡");
  assert.ok(customBaseFixture.button("确认归队并复制"));

  customBaseFixture.button("确认归队并复制").events.click();
  customBaseFixture.flush();
  const endedCustomRun = customBaseFixture.app.CustomDB.getPatrolRouteRuns().find(r => r.id === active.id);
  assert.equal(endedCustomRun.status, "finished", "归队后本趟进入已结束态");
  assert.equal(customBaseFixture.ui.deriveRunPatrolEngineState(endedCustomRun).state.isEnded, true);
  assert.match(customBaseFixture.host.textContent, /本趟巡查已结束/);
}

// 4B. 现场交接结束本趟（handover_end）直接闭环
{
  const handoverFix = createFixture(undefined, null, true);
  handoverFix.button("开始巡查").events.click();
  handoverFix.button("确认到达并复制").events.click();
  handoverFix.flush();
  const actRun = handoverFix.ui.getActiveRun();
  assert.ok(handoverFix.ui.handoverEndPatrolRun(actRun, null, () => handoverFix.render()));
  const engAfter = handoverFix.ui.deriveRunPatrolEngineState(
    handoverFix.app.CustomDB.getPatrolRouteRuns().find(r => r.id === actRun.id)
  );
  assert.equal(engAfter.state.isEnded, true);
  assert.equal(engAfter.state.nextStop, null);
  assert.match(handoverFix.host.textContent, /本趟巡查已结束/);
}

console.log("PASS: 跳过不豁免与续巡补查、二次跳过、动态中心站归队兜底、现场交接结束、插入与恢复及保存失败重试");

// 5. 多中队路线规划器纯函数测试保留
const plannerRef = lastOnly.app.Modules["patrol-route-planner"];
const east = { code: "east", label: "临江方向", aliases: ["往临江"], step: 1 };
const west = { code: "west", label: "山口方向", step: -1 };
const edge = { name: "虚构东端枢纽", nodeType: "toll_gate", stakeM: 83000, defaultUturn: true };
const target = { name: "虚构西向站", nodeType: "toll_gate", stakeM: 75000 };
const synthetic = plannerRef.selectPatrolContinuation({ name: edge.name, direction: "往临江" }, [edge, target], {
  directions: [east, west], resolveStake: node => node?.stakeM, isRequired: node => node === target
});
assert.equal(synthetic.node, target);
assert.equal(synthetic.direction, "山口方向");
assert.equal(synthetic.turnedBack, true);

// 6. 多次掉头后在内存零写盘投影归队兜底卡 & 同步顶部方向胶囊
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
assert.equal(repeated.directionPill.textContent, "往广西 ↓");
assert.equal(repeated.writes(), 0, "多次掉头后投影归队兜底卡纯渲染零写盘");
assert.ok(repeated.button("确认归队并复制"), "连续掉头清空当前方向常规站后自动输出归队兜底卡");
repeated.button("确认归队并复制").events.click();
repeated.flush();
assert.equal(repeated.current().status, "finished");

// 7. 接班无预设选择、广西开巡、零打卡双向切换、已打卡提示、渲染零写盘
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

// 8. 跨高速互通转线掉头（hub_transfer）与服务区掉头顺延（单下一站引擎推进）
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
assert.equal(pendingNames(cross)[0], "龙甫服务区北区");
assert.doesNotMatch(cross.host.textContent, /续巡补查/);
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
assert.equal(pendingNames(service)[0], "大旺站");
assert.doesNotMatch(service.host.textContent, /续巡补查/);
assert.equal(service.pill().textContent, "往广州 ↑");
for (const file of ["js/patrol-engine.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js", "js/modules/patrol-route-planner.js", "js/modules/patrol-route-ui.js"]) {
  assert.equal(fs.readFileSync(path.join(__dirname, file), "utf8").includes("(" + "?<!"), false, file);
}
console.log("PASS: 跨高速站与服务区快捷回填、桩号持久化、引擎单站推进、配置隔离、无负向后行断言");

// 9. 递增与递减自定义桩号模板：跨线互通掉头排除上游站B，顺延站C -> 站D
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
  fixture.advanceMinutes(10);
  assert.equal(pendingNames(fixture)[0], "站C", model.suffix + "路线必须排除车尾的站B，直接推进到站C");
  assert.doesNotMatch(fixture.host.textContent, /续巡补查/);
  assert.equal(fixture.ui.getActiveRun().entries.find(e => e.name === crossName).uturnStake, "K103+500");
  assert.match(fixture.host.textContent, /最近：.*占位跨线互通.*已识别主线桩号：K103\+500/);
  const beforeRender = fixture.writes();
  fixture.render();
  fixture.flush();
  assert.equal(fixture.writes(), beforeRender, model.suffix + "路线纯渲染零写盘");

  fixture.button("确认到达并复制").events.click();
  fixture.flush();
  assert.equal(pendingNames(fixture)[0], "站D", model.suffix + "路线打卡站C后顺延站D");
}
assert.equal(fs.readFileSync(path.join(__dirname, "css/styles.css"), "utf8").includes("(" + "?<!"), false);
console.log("PASS: 递增与递减模板均排除上游站B、规则桩号与手改桩号全链透传、异常格式阻止保存、已识别桩号回显、零写盘渲染");

for (const custom of [false, true]) {
  const fixture = createFixture();
  const { app, ui } = fixture;
  const prior = fixture.current();
  const direction = custom ? ["内环方向", "外环方向"] : ["广州方向", "广西方向"];
  const south = custom ? "虚构服务区南侧" : "龙甫服务区南区";
  if (custom) {
    const context = app.ProjectConfig.getActiveProjectContext();
    app.ProjectConfig.getActiveProjectContext = () => ({ ...context, config: { ...context.config, stakeFormat: {
      ascendingDir: { code: "in", label: direction[0] }, descendingDir: { code: "out", label: direction[1] }
    } } });
  }
  const [asc, desc] = direction;
  const baseStake = custom ? 100000 : 2677794;
  const template = { id: "resume-fixture", squadId: prior.squadId, name: "补查测试路线", nodes: [
    { nodeId: "start", name: "站点驻地", nodeType: "base", stakeM: baseStake, outDirection: asc },
    { nodeId: "south", name: south, nodeType: "service_area", stakeM: baseStake, outDirection: asc },
    { nodeId: "opposite-side", name: "服务区另一侧", nodeType: "service_area", stakeM: baseStake, outDirection: desc },
    { nodeId: "boundary", name: "站点A", nodeType: "toll_gate", stakeM: baseStake + 1000, outDirection: desc, defaultUturn: true },
    { nodeId: "far", name: "站点B", nodeType: "toll_gate", stakeM: baseStake + 2000, outDirection: asc }
  ] };
  assert.ok(app.CustomDB.savePatrolRouteTemplate(template));
  const run = ui.createRunFromTemplate(template, prior);
  run.id = prior.id;
  const [base, service, , boundary, far] = run.entries;
  base.arrivedAt = "2026-12-31T19:00:00+08:00";
  run.entries = [base];
  assert.equal(ui.deriveRunPatrolEngineState(run).state.nextStop.name, south, "裁剪队列后仍从模板恢复南区");
  service.arrivedAt = "2026-12-31T19:10:00+08:00";
  boundary.skipped = true;
  boundary.didUturn = false;
  boundary.direction = asc;
  boundary.actionMode = "pass";
  far.arrivedAt = "2026-12-31T19:25:00+08:00";
  far.direction = desc;
  far.didUturn = true;
  far.actionMode = "uturn";
  run.entries.push(service, boundary, far);
  const resume = ui.syncNextPendingEntryFromEngine(run).state.nextStop;
  assert.equal(resume.mode, "resume_skip");
  assert.equal(resume.name, boundary.name);
  const pending = run.entries.at(-1);
  assert.equal(pending.actionMode, "uturn");
  assert.equal(pending.direction, asc);
  assert.ok(app.CustomDB.savePatrolRouteRun(run));
  const writes = fixture.writes();
  fixture.render();
  fixture.flush();
  ui.openPatrolRouteModal();
  fixture.flush();
  assert.equal(fixture.writes(), writes, "重绘和打开路线视图均零写盘");
  pending.arrivedAt = "2026-12-31T19:40:00+08:00";
  const returned = ui.syncNextPendingEntryFromEngine(run);
  assert.equal(returned.logs.at(-1).toDir, asc);
  assert.equal(returned.state.nextStop.mode, "return_base");
  assert.equal(run.entries.at(-1).direction, asc);
}
console.log("PASS: 双场景南区保留、顺路补查掉头、归队方向和渲染零写盘");

for (const [kind, side] of [["gz_first", "南区"], ["gx_first", "北区"]]) {
  const fixture = createFixture();
  const template = fixture.ui.buildExampleTemplate(kind);
  const prior = fixture.current();
  assert.ok(fixture.app.CustomDB.savePatrolRouteTemplate(template));
  const run = fixture.ui.createRunFromTemplate(template, prior);
  run.id = prior.id;
  const base = run.entries[0];
  assert.equal(base.stakeM, undefined, "内置中心站缺少桩号");
  base.arrivedAt = "2026-12-31T19:00:00+08:00";
  run.entries = [base];
  assert.ok(fixture.app.CustomDB.savePatrolRouteRun(run));
  const { routeConfig, state } = fixture.ui.deriveRunPatrolEngineState(fixture.current());
  assert.equal(routeConfig.nodes.find(node => node.type === "base").order, 2677794);
  assert.equal(state.nextStop.name, "龙甫服务区" + side);
  const before = fixture.writes();
  fixture.render();
  fixture.flush();
  assert.match(fixture.find(fixture.host, el => el.classList.contains("pr-inline-title")).textContent, new RegExp("龙甫服务区" + side));
  fixture.ui.openPatrolRouteModal();
  fixture.flush();
  assert.equal(fixture.writes(), before, "同桩号待办只在内存投影");
}

{
  const fixture = createFixture();
  const prior = fixture.current();
  const template = { id: "no-service-anchor", squadId: prior.squadId, name: "虚构无服务区路线", nodes: [
    { nodeId: "base", nodeType: "base", name: "驻地A", outDirection: "up" },
    { nodeId: "gate", nodeType: "toll_gate", name: "站点A", stakeM: 100000, outDirection: "up" }
  ] };
  const run = fixture.ui.createRunFromTemplate(template, prior);
  run.entries[0].arrivedAt = "2026-12-31T19:00:00+08:00";
  const before = fixture.writes();
  const { routeConfig, state } = fixture.ui.deriveRunPatrolEngineState(run, [template]);
  assert.equal(routeConfig.nodes.find(node => node.type === "base").order, 99999.5);
  assert.equal(state.nextStop.name, "站点A");
  assert.equal(fixture.writes(), before);
}
console.log("PASS: 内置双向同桩号服务区、异构路线兜底及渲染零写盘");
