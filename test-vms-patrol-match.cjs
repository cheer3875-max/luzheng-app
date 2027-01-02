const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { runBrowserTest } = require("./test-vms-export.cjs");

async function tests() {
  function check(value, message) { if (!value) throw new Error(message); }
  function same(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected), message + " " + JSON.stringify(actual));
  }
  function button(root, text) {
    const node = Array.from(root.querySelectorAll("button")).find(item => item.textContent === text);
    check(node, "找不到操作 " + text);
    return node;
  }
  const app = window.LuzhengApp;
  const projectApi = app.ProjectConfig;
  const projectA = {
    orgId: "org-a", projectId: "project-a",
    squads: [{ squadId: "squad-a", squadName: "示例中队 A", segments: [] }],
    shiftSchedule: [{ id: "morning", label: "班次 A" }, { id: "middle", label: "班次 B" }, { id: "night", label: "班次 C" }],
    stakeFormat: { ascendingDir: { code: "up", label: "方向A" }, descendingDir: { code: "down", label: "方向B" } }
  };
  const projectB = {
    orgId: "org-b", projectId: "project-b",
    squads: [{ squadId: "squad-b", squadName: "示例中队 B", segments: [], featureFlags: { hasServiceArea: false } }],
    shiftSchedule: [{ id: "morning", label: "班次 D" }, { id: "night", label: "班次 E" }],
    stakeFormat: { ascendingDir: { code: "up", label: "方向C" }, descendingDir: { code: "down", label: "方向D" } }
  };
  let activeProject = projectA;
  app.ProjectConfig = {
    ...projectApi,
    getScopeFilter: () => projectApi.getScopeFilter(activeProject, activeProject.squads[0].squadId),
    getActiveProjectContext: () => projectApi.getActiveProjectContext(activeProject, activeProject.squads[0].squadId)
  };
  const db = app.CustomDB;
  const ui = app.PatrolRouteUI;
  const vms = app.Modules["vms-inspection"];
  app.getData = () => ({ issues: [], constructionSites: [] });
  let copiedText = "";
  app.Utils.copyText = async text => { copiedText = text; return true; };
  app.UI.showToast = () => {};
  const date = "2027-01-04";
  const model = {
    reminderEnabled: true, weekdays: [1], shifts: ["morning"], boards: [
      { id: "a", name: "情报板A", direction: "方向A", stakeM: 101000, enabled: true, order: 0 },
      { id: "b", name: "情报板B", direction: "方向B", stakeM: 101500, enabled: true, order: 1 },
      { id: "t", name: "情报板C", stationName: "站点C", direction: "双向", enabled: true, order: 2 }
    ]
  };
  check(vms.isPatrolReminderActive(model, date, "morning", false), "周一早班自动提醒");
  check(!vms.isPatrolReminderActive(model, date, "middle", false) && !vms.isPatrolReminderActive(model, date, "night", false), "中夜班不自动提醒");
  check(!vms.isPatrolReminderActive(model, "2027-01-05", "morning", false), "非巡查日不自动提醒");
  check(vms.isPatrolReminderActive(model, "2027-01-05", "night", true), "手动开启可跨日期和班次");
  check(vms.isPatrolReminderActive({ ...model, shifts: [] }, date, "night", false), "空班次兼容全班");
  check(vms.isPatrolReminderActive({ ...model, shifts: ["middle"] }, date, "afternoon", false), "兼容中班别名");
  check(!db.getVmsConfig().reminderEnabled && !db.getVmsConfig().boards.length, "新中队等待配置");
  localStorage.setItem(db.STORAGE_KEY, JSON.stringify({ vmsConfig: { '["","",""]': { weekdays: [1] } } }));
  const originalSet = Storage.prototype.setItem;
  let writes = 0;
  Storage.prototype.setItem = function (...args) { writes++; return originalSet.apply(this, args); };
  check(db.getVmsConfig().reminderEnabled && !db.getVmsConfig().shifts.length, "旧库缺班次字段兼容全班");
  activeProject = projectB;
  check(!db.getVmsConfig().reminderEnabled, "旧配置只归首次读取的活动作用域");
  activeProject = projectA;
  same(writes, 0, "旧配置兼容读取零写盘");

  const fields = { mode: "stake", direction: "方向B", stake: "100.45" };
  check(db.buildVmsBoardFields(fields).name === "方向B K100+450", "自动名称");
  check(db.buildVmsBoardFields({ ...fields, customLabel: "占位龙门架" }).name === "方向B K100+450 占位龙门架", "带补充名称");
  check(db.buildVmsBoardFields({ ...fields, stake: "100450" }) === null && db.parseVmsStake("100450") === null, "拒绝歧义纯数字");
  const gate = db.buildVmsBoardFields({ mode: "station", stationName: "占位站", stationSuffix: "收费站入口", stake: "100+450" });
  same([gate.name, gate.stakeM, gate.stake, gate.direction], ["占位收费站入口", null, "", "双向"], "站名去重并清除桩号");
  check(db.setVmsPhrases(["  示例标语 ", "", "示例标语", " 示例提醒"]), "保存标语");
  same(db.getVmsConfig().phrases, ["示例标语", "示例提醒"], "标语去重和去空行");

  const segment = { dateKey: date, shiftKey: "morning", prevStakeM: 101000, nextStakeM: 102000,
    nextStation: " 站点C ", direction: "up" };
  same(vms.matchPatrolBoards(model, segment).map(x => x.id), ["a", "t"], "递增闭区间和站名绑定");
  same(vms.matchPatrolBoards(model, { ...segment, prevStakeM: 102000, nextStakeM: 101000, direction: "方向B" },
    { items: { a: { content: "占位登记" } } }).map(x => x.id), ["b", "t"], "掉头后按递减区间切换方向");
  same(vms.matchPatrolBoards(model, { ...segment, prevStakeM: null, nextStakeM: null }).map(x => x.id), ["t"], "首站没桩号可按站名匹配");
  same(vms.matchPatrolBoards(model, { ...segment, nextStation: "占位下一站" }, { items: { a: { content: "占位登记" } } }), [], "已经登记或错过的站点不推送");

  const today = ui.formatIsoWithOffset(Date.now()).slice(0, 10);
  const weekday = new Date(today + "T00:00:00Z").getUTCDay();
  const shift = { shiftId: "scope-test", shiftDate: today, shiftType: "morning" };
  const stats = app.Modules["shift-stats"];
  const draft = stats.getDailyReportDraft();
  Object.assign(draft, { date: today, shiftKey: "morning", shiftId: shift.shiftId, crewName: "班组A", shiftLocked: true });
  const shiftHost = document.getElementById("shift-fixture");
  function renderShift() { shiftHost.replaceChildren(); stats.render(shiftHost); }
  const weekdayLabel = app.Utils.getWeekdayInfo(today).label.replace("星期", "周");
  const capsule = () => shiftHost.querySelector(".vms-shift-capsule");
  const notice = () => shiftHost.querySelector(".vms-shift-notice");
  const template = {
    id: "fixture-vms-route", squadId: "squad-a", name: "占位路线",
    nodes: [
      { nodeId: "a", name: "站点A" + "A".repeat(80), nodeType: "toll_gate", stake: "K100", stakeM: 100000, outDirection: "方向A" },
      { nodeId: "skip", name: "站点跳过", nodeType: "toll_gate", stake: "K101", stakeM: 101000, outDirection: "方向A" },
      { nodeId: "b", name: "站点C", nodeType: "toll_gate", stake: "K102", stakeM: 102000, outDirection: "方向A" },
      { nodeId: "c", name: "站点D", nodeType: "toll_gate", stake: "K104", stakeM: 104000, outDirection: "方向A" }
    ]
  };
  check(db.savePatrolRouteTemplate(template), "保存占位路线配置");
  const run = ui.createRunFromTemplate(template, shift);
  run.entries[0].arrivedAt = ui.formatIsoWithOffset(Date.now() - 30 * 60000);
  run.entries[1].skipped = true;
  run.waivedSkipKeys = ["|站点跳过|"];
  check(db.savePatrolRouteRun(run), "开始占位路线");
  check(db.saveVmsConfig({ ...model, weekdays: [weekday] }) && stats.loadDutyStatus(draft) === "active", "配置 A 进入当班");
  const host = document.getElementById("route-fixture");
  writes = 0;
  renderShift();
  ui.renderInlineTimeline(host, shift);
  check(capsule()?.textContent === weekdayLabel + " · 情报板 0/3" && notice(), "班次状态栏显示待办胶囊和非阻断提醒");
  check(capsule().closest(".shift-locked-merged-bar"), "胶囊位于班次状态栏");
  check(!host.querySelector(".vms-progress") && !host.querySelector(".pr-acc-topbar"), "巡查区移除独占行");
  button(notice(), "去打卡").click();
  check(document.querySelector(".vms-drawer"), "去打卡直达登记和导出面板");
  document.querySelector(".modal-close-btn").click();
  renderShift();
  check(capsule() && !notice(), "同班重绘不会重复提醒");
  same(writes, 0, "班次判定、页面渲染、打开和关闭登记面板零写盘");

  const more = button(host, "更多 ▾");
  const summary = more.parentElement;
  check(summary.matches(".patrol-dot-summary-row") && summary.firstElementChild.textContent.includes("最近：") &&
    summary.closest(".patrol-dot-chain"), "更多位于长文本摘要卡片头右侧");
  for (const [theme, zoom] of [["light", "1"], ["dark", "1.35"]]) {
    document.documentElement.dataset.theme = theme;
    host.style.zoom = zoom;
    more.scrollIntoView({ block: "start" });
    const anchor = more.getBoundingClientRect();
    check(summary.scrollWidth <= summary.clientWidth + 1 && anchor.left >= summary.firstElementChild.getBoundingClientRect().right &&
      anchor.top < host.querySelector(".patrol-dot-track").getBoundingClientRect().top, "窄屏缩放时摘要换行且不挡站点");
    more.click();
    const menu = document.querySelector(".pr-more-panel.is-portal");
    check(menu?.parentElement === document.body && getComputedStyle(menu).position === "fixed", "菜单挂载至顶层固定定位 " + theme);
    const rect = menu.getBoundingClientRect();
    check(Math.abs(rect.right - anchor.right) <= 1 && Math.abs(rect.top - anchor.bottom - 4) <= 1 &&
      rect.right <= innerWidth - 8 && rect.left >= 8, "菜单对齐按钮且留出视口边距");
    check(menu.contains(document.elementFromPoint(rect.left + 10, rect.top + 10)), "菜单覆盖在下方巡查内容上层");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check(!menu.isConnected && document.activeElement === more, "Escape 收起并还原按钮焦点");
  }
  host.style.zoom = "";
  const mainCard = host.querySelector(".pr-acc-expanded");
  const mainTime = mainCard.querySelector("input");
  const inline = mainCard.querySelector(".vms-inline");
  check(inline && !inline.hidden, "当前路线展开卡出现顺路登记");
  inline.querySelector("details").open = true;
  check(inline.querySelector(".vms-point-count").textContent === "1/2", "本段顶部显示两个点位的序号");
  button(inline, "下一处").click();
  check(inline.querySelector(".vms-point-count").textContent === "2/2" && inline.querySelector("summary").textContent.includes("情报板C"), "上一处下一处按本段切换");
  button(inline, "上一处").click();
  check(!inline.querySelector(".vms-shortcuts").open && getComputedStyle(inline.querySelector(".vms-phrase-grid")).display === "grid", "快捷词默认折叠且展开使用网格");
  const beforeInlineSave = writes;
  inline.querySelector("textarea").value = "占位内容";
  button(inline, "保存登记").click();
  check(mainTime.isConnected && host.querySelector(".pr-acc-expanded").querySelector("input") === mainTime, "保存仅更新 VMS，不替换主线输入框");
  check(inline.querySelector("summary").textContent.includes("情报板C"), "保存后自动切到同段剩余点位");
  check(capsule().textContent.endsWith("情报板 1/3"), "顺路保存即时刷新班次胶囊");
  same(writes - beforeInlineSave, 1, "本段仍有待录，第一处只保存 VMS");
  check(inline.querySelector(".vms-point-count").textContent === "2/2" &&
    !ui.getActiveRun().entries.find(e => e.name === "站点C").arrivedAt, "连续登记自动切换且不提前打卡站点");
  check(!db.getVmsDay(today).items.t, "站点未填保留待补录");
  capsule().click();
  let drawer = document.querySelector(".vms-drawer");
  check(drawer && button(drawer, "情报板C · 未登记"), "抽屉列出漏填站点");
  const badge = capsule();
  const panel = drawer.closest(".modal-panel");
  check(window.innerWidth === 390 && window.innerHeight === 844, "按 390×844 视口测试");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    check(panel.scrollWidth <= panel.clientWidth + 1 && drawer.scrollWidth <= drawer.clientWidth + 1 &&
      badge.getBoundingClientRect().right <= window.innerWidth, "移动抽屉与工具条无横向溢出 " + theme);
  }
  check(drawer.querySelector(".vms-point-count").textContent === "2/2" &&
    drawer.querySelector(".vms-drawer-editor strong").textContent === "情报板C", "抽屉优先打开本段剩余点位");
  drawer.querySelector("textarea").value = "占位补录";
  button(drawer, "保存登记").click();
  check(db.getVmsDay(today).items.t.content === "占位补录" && capsule().textContent.endsWith("情报板 2/3"), "补录同步顶部");
  await new Promise(resolve => setTimeout(resolve, 350));
  const advancedRun = ui.getActiveRun();
  check(!drawer.isConnected && advancedRun.entries.find(entry => entry.name === "站点C").arrivedAt &&
    advancedRun.entries.find(entry => !entry.skipped && !entry.arrivedAt)?.name === "站点D" &&
    host.querySelector(".pr-acc-expanded .pr-inline-title").textContent.includes("站点D"), "本段清零后经既有门禁确认并打开下一站");
  check(advancedRun.entries.find(entry => entry.name === "站点跳过").skipped &&
    advancedRun.waivedSkipKeys.includes("|站点跳过|") && !db.getVmsDay(today).items.b, "跳过和豁免保留，反向点位仍待登记");
  const settledWrites = writes;
  await new Promise(resolve => setTimeout(resolve, 850));
  same(writes, settledWrites, "自动推进稳定后无残留写盘");
  capsule().click();
  drawer = document.querySelector(".vms-drawer");
  check(document.querySelector(".vms-export-actions").querySelectorAll("button").length === 3, "抽屉三联操作");
  document.querySelector(".vms-drawer-footer input").value = "占位表尾记录员";
  button(document.querySelector(".vms-drawer-footer"), "复制文本汇总").click();
  await Promise.resolve();
  check(db.getVmsDay(today).docRecorder === "占位表尾记录员" && copiedText.includes("占位表尾记录员"), "确认表尾记录人并复制汇总");
  drawer.querySelector(".vms-reminder input").click();
  check(db.getVmsDay(today).manualReminder, "抽屉手动提醒开关落盘");
  button(drawer, "情报板B · 未登记").click();
  drawer.querySelector("textarea").value = "占位补录二";
  button(drawer, "保存登记").click();
  check(capsule().classList.contains("is-complete") && capsule().textContent.endsWith("情报板 3/3 ✓"), "全部登记后胶囊完成态");
  const savedB = button(drawer, "情报板B · 已登记").parentElement;
  button(savedB, "撤销").click();
  const confirm = Array.from(document.querySelectorAll(".modal-panel")).at(-1);
  button(confirm, "确认").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  check(!db.getVmsDay(today).items.b && capsule().textContent.endsWith("情报板 2/3"), "撤销恢复待补录进度");
  drawer.closest(".modal-panel").querySelector(".modal-close-btn").click();
  check(db.saveVmsBoard({ id: "guard-point", name: "情报板时序", stationName: "站点D", direction: "方向A" }), "配置时序门禁点位");
  const guardRun = ui.getActiveRun();
  const guardEntry = guardRun.entries.find(entry => entry.name === "站点D");
  check(guardEntry, "时序验证使用已持久化的下一站");
  guardEntry.times = { t1: ui.formatIsoWithOffset(Date.now() - 60 * 60000) };
  guardEntry.lockedTimeSlots = { t1: true };
  check(db.savePatrolRouteRun(guardRun), "装载倒置的巡查时间");
  host.replaceChildren();
  ui.renderInlineTimeline(host, shift);
  const guarded = host.querySelector(".vms-inline");
  guarded.querySelector("textarea").value = "通过情报板登记触发时序检查";
  button(guarded, "保存登记").click();
  const timeDialog = document.querySelector(".modal-panel");
  check(timeDialog?.textContent.includes("行程时序提醒"), "清零后沿用既有时序确认");
  button(timeDialog, "取消").click();
  await Promise.resolve();
  check(db.getVmsDay(today).items["guard-point"] && !ui.getActiveRun().entries.find(entry => entry.name === "站点D").arrivedAt,
    "取消门禁后已保存的情报板登记保留，站点未打卡");
  check(db.deleteVmsBoard("guard-point"), "清理时序门禁夹具");
  const restoredRun = ui.getActiveRun();
  const restoredEntry = restoredRun.entries.find(entry => entry.name === "站点D");
  restoredEntry.times = { t1: ui.formatIsoWithOffset(Date.now() + 10 * 60000) };
  restoredEntry.lockedTimeSlots = { t1: true };
  check(db.savePatrolRouteRun(restoredRun), "恢复正常的巡查时间");
  host.replaceChildren();
  ui.renderInlineTimeline(host, shift);
  const beforeConfirm = ui.getActiveRun().entries.filter(entry => entry.arrivedAt).length;
  button(host, "确认到达并复制").click();
  await new Promise(resolve => setTimeout(resolve, 350));
  check(ui.getActiveRun().entries.filter(entry => entry.arrivedAt).length === beforeConfirm + 1, "漏填不阻塞主线确认");
  draft.shiftKey = "middle";
  writes = 0;
  renderShift();
  host.replaceChildren();
  ui.renderInlineTimeline(host, { ...shift, shiftType: "middle" });
  check(!capsule() && !notice() && !host.querySelector(".vms-progress"), "非命中班次没有胶囊、弹提醒或常驻行");
  const backup = button(host, "更多 ▾");
  backup.scrollIntoView({ block: "start" });
  backup.click();
  button(document.querySelector(".pr-more-panel.is-portal"), "情报板打卡").click();
  check(document.querySelector(".vms-drawer .vms-progress").textContent.includes("0/3"), "备用入口读取另一班次自己的进度");
  document.querySelector(".modal-close-btn").click();
  same(writes, 0, "非命中班次渲染和备用入口打开零写盘");
  check(db.saveVmsItem(today, "a", { shiftKey: "middle", reportTime: "17:15", content: "另一班次登记" }), "同点位可独立跨班登记");
  check(db.getVmsDay(today, "morning").items.a.content === "占位内容" &&
    db.getVmsDay(today, "middle").items.a.content === "另一班次登记", "班次登记互不覆盖");
  check(db.saveVmsConfig({ shifts: ["middle"] }), "切换提醒规则");
  check(notice() && capsule().textContent.endsWith("情报板 1/3"), "另一班次独立提示");
  writes = 0;
  button(notice(), "稍后处理").click();
  renderShift();
  check(!notice() && capsule(), "稍后处理关闭提醒，保留胶囊");
  same(writes, 0, "稍后处理和同班重绘零写盘");

  activeProject = projectB;
  check(db.saveVmsConfig({ reminderEnabled: true, weekdays: [weekday], shifts: ["night"], boards: [] }), "配置 B 保存两班制规则");
  draft.shiftKey = "night";
  writes = 0;
  renderShift();
  host.replaceChildren();
  ui.renderInlineTimeline(host, { shiftId: "fixture-b", shiftType: "night", shiftDate: today });
  check(!capsule() && !notice() && !Object.keys(db.getVmsDay(today).items).length, "命中 B 班次但零点位，无提醒且不串数据");
  const moreB = button(host, "更多 ▾");
  moreB.scrollIntoView({ block: "start" });
  moreB.click();
  const emptyMenu = document.querySelector(".pr-more-panel.is-portal");
  check(emptyMenu && !emptyMenu.textContent.includes("情报板打卡"), "零点位中队不展示备用入口");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  same(writes, 0, "配置 B 渲染零写盘");
  app.Modules["squad-settings"].openSquadSettingsModal();
  const settingsB = document.querySelector(".vms-settings");
  check(settingsB.textContent.includes("班次 E") && !settingsB.textContent.includes("班次 B"), "设置按项目班制提供选项");
  document.querySelector(".modal-close-btn").click();
  activeProject = projectA;
  same(db.getVmsConfig().boards.map(board => board.name), ["情报板A", "情报板B", "情报板C"], "切回 A 保留点位和排序");

  check(db.saveTollGateRule({ name: "占位甲站" }), "配置占位收费站");
  app.Modules["squad-settings"].openSquadSettingsModal();
  const settings = document.querySelector(".vms-settings");
  check(settings && settings.textContent.includes("提醒班次"), "实际设置页显示巡查班次");
  settings.open = true;
  button(settings, "添加点位").click();
  const stake = Array.from(settings.querySelectorAll("input")).find(field => field.placeholder.includes("K100"));
  stake.value = "100450";
  stake.dispatchEvent(new InputEvent("input", { bubbles: true }));
  check(stake.getAttribute("aria-invalid") === "true" && settings.textContent.includes("桩号格式无效"), "设置页即时显示桩号红字错误");
  const boardCount = db.getVmsConfig().boards.length;
  button(settings, "保存点位").click();
  check(db.getVmsConfig().boards.length === boardCount, "无效桩号拦截保存");
  button(settings, "收费站 / 站点").click();
  check(stake.closest("[hidden]"), "站点模式隐藏桩号");
  const station = Array.from(settings.querySelectorAll("select")).find(field =>
    Array.from(field.options).some(option => option.value === "占位甲站"));
  station.value = "占位甲站";
  station.dispatchEvent(new Event("change"));
  button(settings, "收费站入口").click();
  check(settings.textContent.includes("表内位置：占位甲收费站入口"), "站点后缀实时预览");
  button(settings, "保存点位").click();
  const saved = db.getVmsConfig().boards.find(board => board.name === "占位甲收费站入口");
  check(saved && saved.stakeM === null && saved.direction === "双向", "实际站点配置落盘");
  const rowFor = name => Array.from(settings.querySelectorAll(".card")).find(row => row.firstElementChild?.textContent.includes(name));
  button(rowFor(saved.name), "上移").click();
  button(rowFor(saved.name), "编辑").click();
  const changedName = "情报板临时点位";
  settings.querySelector("input[placeholder=\"可微调表内显示名称\"]").value = changedName;
  button(settings, "保存点位").click();
  const reordered = db.getVmsConfig().boards.sort((a, b) => a.order - b.order);
  check(reordered[2].name === changedName && reordered[2].id === saved.id, "编辑保留点位 ID，排序持久化");
  button(rowFor(changedName), "删除").click();
  button(Array.from(document.querySelectorAll(".modal-panel")).at(-1), "确认").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  check(!db.getVmsConfig().boards.some(board => board.id === saved.id), "确认删除后持久化");
  const reminderCheckbox = Array.from(settings.querySelectorAll("label")).find(label => label.textContent === "启用按班次提醒").querySelector("input");
  reminderCheckbox.click();
  button(settings, "保存提醒、编号与标语").click();
  check(!db.getVmsConfig().reminderEnabled && db.getVmsConfig().shifts[0] === "middle", "关闭自动提醒后保留原规则");
  const data = JSON.parse(localStorage.getItem(db.STORAGE_KEY));
  check(data.vmsConfig[db.getVmsScopeKey()].boards.length === 3 && !data.vmsConfig[db.getVmsScopeKey()].reminderEnabled, "核对实际落盘");

  Storage.prototype.setItem = function () { throw new DOMException("占位存储受限", "SecurityError"); };
  check(db.saveVmsConfig({ formCode: "MEMORY-001" }) && db.getVmsConfig().formCode === "MEMORY-001", "无痕受限时仅在会话内保留显式配置");
  check(JSON.parse(localStorage.getItem(db.STORAGE_KEY)).vmsConfig[db.getVmsScopeKey()].formCode !== "MEMORY-001", "内存降级未写入磁盘");
  Storage.prototype.setItem = originalSet;
}

const scriptPaths = [
  "js/utils.js", "js/storage.js", "js/ui.js", "js/config/project-config.js", "js/data/custom-db.js", "js/modules/numeric-inputs.js",
  "js/modules/patrol-route-planner.js", "js/patrol-engine.js", "js/modules/patrol-route-ui.js", "js/modules/vms-inspection.js", "js/modules/squad-settings.js",
  "js/modules/shift-vehicles.js", "js/modules/shift-stats.js"
];
const changed = ["js/data/custom-db.js", "js/modules/squad-settings.js", "js/ui.js", "js/modules/patrol-route-ui.js", "js/modules/vms-inspection.js", "css/styles.css", "sw.js"];
for (const name of changed) assert.ok(!fs.readFileSync(path.join(__dirname, name), "utf8").includes("(" + "?<!"), name);

runBrowserTest({
  scriptPaths, assets: scriptPaths.concat("css/styles.css"), test: tests,
  viewport: { width: 390, height: 844 },
  extraHead: '<link rel="stylesheet" href="/css/styles.css">',
  body: '<div id="shift-fixture"></div><main id="route-fixture"></main><div id="modal-root" class="modal-root"></div>'
}).then(() => console.log("PASS: 双项目配置、跨班隔离、情报板切换与连录、时序和跳过门禁、零残留写盘、390×844 双主题及缩放"))
  .catch(error => { console.error(error); process.exitCode = 1; });
