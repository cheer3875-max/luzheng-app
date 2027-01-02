const assert = require("node:assert/strict");
const fs = require("node:fs");
const { runBrowserTest } = require("./test-vms-export.cjs");

async function verifyModal() {
  const app = window.LuzhengApp;
  const modal = app.Modules["quick-report"];
  const patrol = app.PatrolRouteUI;
  delete app.PatrolRouteUI;
  const state = { issues: [] };
  let copied;
  let commits = 0;
  let canSave = true;
  let squad = "模拟区域";
  let laneCount = 4;
  let direction = ["东行方向", "西行方向"];
  app.getData = () => state;
  app.commitData = () => { commits++; return canSave; };
  app.Utils.copyText = async text => { copied = text; return true; };
  app.Utils.getDirectionMapping = () => ({ ascLabel: direction[0], descLabel: direction[1] });
  app.Storage.loadSquadSettings = () => ({
    squadName: squad, defaultLaneCount: laneCount,
    rescueVehiclesBySquad: { [squad]: { plates: ["测试车A", "测试车B", "测试车C", "测试车D", "测试车E", "测试车F"] } }
  });
  app.ProjectConfig = {
    getScopeFilter: () => ({ orgId: "test-org", projectId: "test-road", squadId: squad }),
    matchesScope: (record, scope) => !record.squadId || record.squadId === scope.squadId
  };
  app.Modules["shift-stats"] = {
    getCurrentShiftContext: () => ({ date: "2027-01-01", shiftKey: "night", crewName: "测试班组" })
  };

  const historyKey = "luzheng_monitor_send_history_v1";
  localStorage.setItem(historyKey, JSON.stringify([{ sendType: "accidentInit", text: "旧版测试正文" }]));
  localStorage.setItem("luzheng_monitor_templates_v1", JSON.stringify({
    accidentInit: [{ id: "legacy_fixture", name: "旧版测试模板", content: "{方向}记录" }]
  }));
  let writes = 0;
  const set = Storage.prototype.setItem;
  const remove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (...args) { writes++; return set.apply(this, args); };
  Storage.prototype.removeItem = function (...args) { writes++; return remove.apply(this, args); };

  function check(value, message) { if (!value) throw new Error(message); }
  function equal(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected), message + "，实际 " + JSON.stringify(actual));
  }
  function root() { return document.querySelector(".modal-panel"); }
  function button(name, container = root()) {
    const match = Array.from(container.querySelectorAll("button")).find(node => node.textContent === name);
    check(match, "缺少按钮 " + name);
    return match;
  }
  function group(name) {
    const match = Array.from(root().querySelectorAll(".form-group")).find(node => node.querySelector(":scope > .form-label-row > .form-label")?.textContent === name);
    check(match, "缺少表单组 " + name);
    return match;
  }
  function field(label) { return root().querySelector('[aria-label="' + label + '"]'); }
  function contrast(foreground, background) {
    function luminance(color) {
      return color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
        .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    }
    const a = luminance(foreground);
    const b = luminance(background);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }
  function checkContrast(node, pseudo) {
    const style = getComputedStyle(node);
    const color = pseudo ? getComputedStyle(node, pseudo).color : style.color;
    check(contrast(color, style.backgroundColor) >= 4.5,
      "文本达到 AA 对比度：" + (node.getAttribute("aria-label") || node.textContent) + " " + color + " / " + style.backgroundColor);
  }
  function setField(label, value) {
    const input = field(label);
    check(input, "缺少字段 " + label);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input;
  }
  function draftKey() { return Object.keys(localStorage).find(key => key.startsWith("luzheng_monitor_unsent_v1:")); }
  function open() {
    const start = writes;
    modal.openQuickReportModal();
    check(root(), "打开监控群快发弹窗");
    equal(writes, start, "打开和恢复均零写盘");
  }
  function layout() {
    for (const theme of ["light", "dark"]) {
      document.documentElement.dataset.theme = theme;
      const content = root().querySelector(".modal-body");
      const chipRow = button("测试车A").parentElement;
      check(innerWidth === 390 && innerHeight === 844, "390×844 视口");
      check(content.scrollWidth <= content.clientWidth, theme + "弹窗无横向溢出");
      check(getComputedStyle(chipRow).flexWrap === "wrap", "车辆胶囊允许换行");
      check(button("测试车F").getBoundingClientRect().right <= chipRow.getBoundingClientRect().right + 1, "最右车辆胶囊完整");
      const positionInput = field("自定义位置").getBoundingClientRect();
      const savePosition = button("存为常用").getBoundingClientRect();
      check(positionInput.top === savePosition.top && savePosition.height >= 44 &&
        savePosition.right <= content.getBoundingClientRect().right, "自定义位置同行无溢出");
      checkContrast(field("自定义位置"));
      checkContrast(field("自定义位置"), "::placeholder");
      checkContrast(button("存为常用"));
    }
  }

  open();
  check(button("4车道").getAttribute("aria-pressed") === "true", "项目配置默认四车道");
  const positionGroup = () => group("车道 / 位置");
  const positionLabels = () => [...positionGroup().querySelectorAll(".qr-lane-choice")].map(node => node.textContent);
  equal(positionLabels().slice(0, 3), ["公路左侧", "公路右侧", "第一车道"], "默认位置先于车道");
  const beforePosition = writes;
  button("公路左侧", positionGroup()).click();
  check(field("快发正文").value.includes("公路左侧处"), "单选左侧参与正文");
  button("公路右侧", positionGroup()).click();
  check(!field("快发正文").value.includes("公路左侧") && field("快发正文").value.includes("公路右侧处"), "左右侧互斥");
  button("第一车道", positionGroup()).click();
  setField("自定义位置", " 路肩边坡 ");
  check(field("快发正文").value.includes("公路右侧、路肩边坡、第一车道处"), "位置、临时词和车道依序拼接");
  setField("自定义位置", " 公路右侧、 ");
  check(field("快发正文").value.includes("公路右侧、第一车道处"), "重复词和尾部分隔符去除");
  await new Promise(resolve => setTimeout(resolve, 850));
  equal(writes, beforePosition, "勾选及输入零写盘");
  const positionMutations = [];
  app.Sync = { notifyLocalMutation: key => positionMutations.push(key) };
  setField("自定义位置", " 路肩边坡 ");
  button("存为常用").click();
  equal(positionMutations, ["custom-db"], "显式存词通知同步");
  check(field("自定义位置").value === "" && button("路肩边坡", positionGroup()).getAttribute("aria-pressed") === "true", "存词后清空输入并选中");
  const afterAdd = writes;
  setField("自定义位置", "路肩边坡");
  button("存为常用").click();
  equal(writes, afterAdd, "重复存词零写盘");
  button("关闭").click();
  open();
  equal(positionLabels().slice(0, 4), ["公路左侧", "公路右侧", "路肩边坡", "第一车道"], "重开后恢复位置库顺序");
  button("事故").click();
  equal([...group("伤亡与路产情况").querySelectorAll("button")].map(node => node.textContent),
    ["无人员伤亡，无路产损坏", "无人员伤亡，有路产损坏", "有人员受伤，已通知120"], "伤亡和路产选项互斥且无重复");
  button("无人员伤亡，有路产损坏").click();
  const closed = group("封闭 / 占用车道");
  button("第一车道", closed).click();
  button("第二车道", group("封闭 / 占用车道")).click();
  const ta = field("快发正文");
  check(ta.value.includes("封闭第一车道、第二车道，第三车道、第四车道可通行"), "四车道派生可通行选项");
  button("3车道").click();
  check(ta.value.includes("封闭第一车道、第二车道，第三车道可通行"), "三车道派生可通行选项");
  button("应急车道", group("可通行车道")).click();
  check(ta.value.includes("第三车道、应急车道可通行"), "允许手动增加应急车道");
  button("主线全封闭").click();
  check(ta.value.includes("主线临时全封闭，交通中断"), "全封闭生成交通中断");
  button("主线全封闭").click();

  button("测试车A").click();
  button("测试车B").click();
  check(button("测试车A").getAttribute("aria-pressed") === "true" &&
    button("测试车B").getAttribute("aria-pressed") === "true", "两车同时选中");
  check(ta.value.includes("粤运拯救（测试车A、测试车B）"), "正文使用顿号连接");
  button("测试车A").click();
  check(!ta.value.includes("测试车A"), "再次点击取消车辆");
  setField("联动车牌", "测试车B 测试车A、测试车B,测试车C，测试车C");
  check(ta.value.includes("粤运拯救（测试车B、测试车A、测试车C）"), "分隔符及车辆去重");
  layout();
  button("120").click();
  const police = setField("高速交警到场", "10:09");
  setField("120到场", "1012");
  setField("120离开（选填）", "10:20");
  const ambulance = field("120到场").closest(".qr-monitor-unit");
  button("+ 追加", ambulance).click();
  check(ta.value.includes("10时12分120已到场。") && ta.value.includes("10时20分120已离开现场。"), "单位双时效追加");
  button("伤者已送医").click();
  check(/\d{2}时\d{2}分伤者已送医。/.test(ta.value), "处置节点追加当前时间");

  setField("快发正文", "人工编辑测试正文");
  ta.focus();
  button("已解封恢复").click();
  check(document.activeElement === ta && field("快发正文") === ta && ta.value === "人工编辑测试正文", "切换封控不重绘、不覆写焦点正文");
  check(/^\d{2}:\d{2}$/.test(field("恢复通行").value), "解封预填恢复时间");
  setField("恢复通行", "10:25");
  button("占道管控").click();
  button("已解封恢复").click();
  equal(field("恢复通行").value, "10:25", "解封保留手填恢复时间");
  check(field("高速交警到场") === police, "重用单位时效输入节点");
  button("追加变动到末尾").click();
  const manual = ta.value;
  check(manual.startsWith("人工编辑测试正文") && manual.includes("现场恢复正常通行"), "只追加变化");
  ta.blur();
  button("按上方重新生成").click();
  check(!ta.value.includes("人工编辑测试正文"), "显式覆盖正文");
  button("撤销").click();
  equal(ta.value, manual, "单步撤销恢复原文");
  setField("接报", "10:05");
  setField("到场", "10:10");
  setField("撤离完毕", "10:30");
  button("占道管控").click();
  const key = draftKey();
  check(key, "已暂存交互产生的未发草稿");
  button("关闭").click();
  open();
  equal(field("快发正文").value, manual, "重开恢复人工编辑正文");
  equal(field("120离开（选填）").value, "10:20", "重开恢复单位时效");
  canSave = false;
  button("复制并记入本班").click();
  check(state.issues.length === 0 && root() && localStorage.getItem(key), "保存失败保留草稿并撤回内存增量");
  canSave = true;
  button("复制并记入本班").click();
  await Promise.resolve();
  check(!root() && !localStorage.getItem(key), "保存成功销毁草稿");
  equal(commits, 2, "业务提交仅经按钮触发");
  equal(copied, manual, "复制手工正文");
  const issue = state.issues[0];
  equal(issue.laneControl.closedLanes, [1, 2], "事件持久化封闭车道");
  equal(issue.unitTimelines.find(unit => unit.unit === "粤运拯救").plates, ["测试车B", "测试车A", "测试车C"], "事件持久化联动车辆");
  equal([issue.reportedAt, issue.arrivedAt, issue.reopenedAt, issue.departedAt].map(time => time.slice(11, 16)),
    ["10:05", "10:10", "10:25", "10:30"], "事件持久化四节点");
  const history = JSON.parse(localStorage.getItem(historyKey));
  equal(history[0].reportTiming.departedAt, "10:30", "历史持久化 HH:mm 时效");

  open();
  root().querySelector("details").open = true;
  button("重发复制").click();
  equal(field("快发正文").value, manual, "重发恢复全文");
  equal(field("120到场").value, "10:12", "重发恢复单位时效");
  check(button("测试车A").getAttribute("aria-pressed") === "true", "重发恢复车辆选择");
  button("一键转终报").click();
  check(button("已解封恢复").getAttribute("aria-pressed") === "true", "转终报切换至解封态");
  check(field("快发正文").value.includes("解封第一车道、第二车道"), "转终报带入原封闭车道");
  check(/^\d{2}:\d{2}$/.test(field("恢复通行").value), "转终报预填当前恢复时间");
  button("复制并记入本班").click();
  await Promise.resolve();
  equal(state.issues.length, 1, "终报续写同一事件");
  equal(state.issues[0].status, "已闭环", "解封终报更新事件状态");

  squad = "异构区域";
  laneCount = undefined;
  direction = ["北行方向", "南行方向"];
  open();
  check(button("3车道").getAttribute("aria-pressed") === "true", "无配置默认三车道");
  button("重发复制").click();
  equal(field("快发正文").value, "旧版测试正文", "旧记录仅恢复正文，隔离其他区域的历史");
  button("清空重置").click();
  check(!draftKey() && field("快发正文").value.includes("北行方向"), "重置删除草稿并回到当前项目模板");
  button("关闭").click();
  open();
  check(!field("快发正文").value.includes("旧版测试正文"), "重开不会恢复已清空草稿");
  const scope = app.ProjectConfig.getScopeFilter();
  check(app.CustomDB.saveDutyQuickSetting("lanes", [
    "应急车道", "第一车道", { label: "第二车道", enabled: false }, { label: "主线全封闭", enabled: false }
  ], scope), "保存启停混合车道");
  const options = () => [...group("封闭 / 占用车道").querySelectorAll(".qr-lane-choice")].map(node => node.textContent);
  equal(options(), ["应急车道", "第一车道"], "禁用项不显示或补回");
  button("管理车道词库").click();
  const manager = [...document.querySelectorAll(".modal-panel")].pop();
  button("↑", manager.querySelectorAll(".duty-lane-editor-row")[1]).click();
  button("保存词库", manager).click();
  equal(options(), ["第一车道", "应急车道"], "管理面板保存排序后刷新已打开的快发弹窗");
  check(app.CustomDB.saveDutyQuickSetting("lanes", [{ label: "第二车道", enabled: false }], scope), "保存全停用车道库");
  check(options().includes("第三车道"), "全停用回退默认");
  button("关闭").click();
  open();
  equal(positionLabels().slice(0, 3), ["公路左侧", "公路右侧", "第一车道"], "旧车道词库在读取时补齐左右侧");

  const range = "K100+500 至 K100+000";
  const picked = patrol.validateStakeAgainstLeg(range, "up", null).suggestedDirection;
  check(picked, "占位桩号区间触发方向核对");
  const draftInput = setField("自定义位置", "待补录位置");
  const baseText = field("快发正文").value;
  function top() { return [...document.querySelectorAll(".modal-panel")].pop(); }
  for (const choice of ["keep", "switch", "cancel", "escape"]) {
    let currentDirection = "方向A";
    let submitCount = 0;
    const before = writes;
    const result = patrol.confirmStakeLegGuard(range, "up", null, next => { currentDirection = next; })
      .then(value => { if (value !== "cancel") submitCount++; return value; });
    const reminder = top();
    equal(reminder.querySelector(".modal-title").textContent, "桩号与方向核对", "提示标题");
    reminder.parentElement.click();
    check(top() === reminder, "遮罩不可关闭");
    for (const theme of ["light", "dark"]) {
      document.documentElement.dataset.theme = theme;
      const left = button("仍按原方向", reminder).getBoundingClientRect();
      const right = button("改用" + picked, reminder).getBoundingClientRect();
      check(left.top === right.top && Math.abs(left.width - right.width) < 1 &&
        left.height >= 44 && right.right <= innerWidth, "核对按钮单行等宽且至少 44px");
      checkContrast(button("仍按原方向", reminder));
      checkContrast(button("改用" + picked, reminder));
    }
    if (choice === "keep") button("仍按原方向", reminder).click();
    if (choice === "switch") button("改用" + picked, reminder).click();
    if (choice === "cancel") reminder.querySelector(".modal-close-btn").click();
    if (choice === "escape") document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    equal(await result, choice === "escape" ? "cancel" : choice, "返回明确处理结果");
    equal(currentDirection, choice === "switch" ? picked : "方向A", "只有主动切换才更新方向");
    equal(submitCount, choice === "keep" || choice === "switch" ? 1 : 0, "仅允许放行选项继续提交");
    equal(writes, before, "弹出和关闭核对提示零写盘");
    equal(draftInput.value, "待补录位置", "原表单输入保留");
    equal(field("快发正文").value, baseText, "原正文保留");
  }
  button("关闭").click();

  squad = "位置兼容测试";
  const legacyScope = app.ProjectConfig.getScopeFilter();
  const raw = JSON.parse(localStorage.getItem(app.CustomDB.STORAGE_KEY));
  raw.dutyQuickSettings.push({ ...legacyScope, kind: "positions", value: ["边坡A"], updatedAt: Date.now() });
  localStorage.setItem(app.CustomDB.STORAGE_KEY, JSON.stringify(raw));
  open();
  equal(positionLabels().slice(0, 4), ["边坡A", "公路左侧", "公路右侧", "第一车道"], "旧位置库保序补齐左右侧");
  button("管理位置词库").click();
  const locationManager = top();
  const locationRows = () => locationManager.querySelectorAll(".duty-lane-editor-row");
  const renamed = locationRows()[0].querySelector("input");
  renamed.value = "路肩A";
  renamed.dispatchEvent(new Event("input", { bubbles: true }));
  button("删除", locationRows()[1]).click();
  button("↑", locationRows()[1]).click();
  button("添加位置", locationManager).click();
  const added = locationRows()[2].querySelector("input");
  added.value = "边坡B";
  added.dispatchEvent(new Event("input", { bubbles: true }));
  button("保存词库", locationManager).click();
  equal(positionLabels().slice(0, 4), ["公路右侧", "路肩A", "边坡B", "第一车道"], "新增、编辑、删除和排序即时更新");
  button("关闭").click();
  open();
  equal(positionLabels().slice(0, 4), ["公路右侧", "路肩A", "边坡B", "第一车道"], "显式删除的默认词重开后不恢复");
  button("关闭").click();

  direction = ["方向A", picked];
  app.PatrolRouteUI = {
    confirmStakeLegGuard: (_stake, _direction, _context, apply) => patrol.confirmStakeLegGuard(range, "up", null, apply)
  };
  for (const choice of ["cancel", "keep", "switch"]) {
    open();
    setField("自定义位置", "待补录位置");
    const before = commits;
    const beforeReminder = writes;
    button("复制并记入本班").click();
    check(top() !== root(), "真实快报提交进入二次提醒");
    if (choice === "cancel") {
      top().querySelector(".modal-close-btn").click();
      await Promise.resolve();
      await Promise.resolve();
      equal(commits, before, "关闭提醒不提交快报");
      equal(writes, beforeReminder, "真实提交入口取消不写盘");
      equal(field("自定义位置").value, "待补录位置", "取消保留自定义位置");
      button("关闭").click();
    } else {
      button(choice === "keep" ? "仍按原方向" : "改用" + picked, top()).click();
      for (let tick = 0; tick < 8; tick++) await Promise.resolve();
      equal(commits, before + 1, "真实快报入口完成提交");
      check(!root(), "提交成功后关闭");
      const entry = JSON.parse(localStorage.getItem(historyKey))[0];
      equal(entry.direction, choice === "keep" ? "方向A" : picked, "真实提交仅在选择切换时调整方向");
      equal(entry.position, "待补录位置", "快报提交保存自定义位置");
    }
  }
  squad = "报修测试区域";
  open();
  const details = root().querySelector(".qr-monitor-repair-options");
  const reportedAt = field("接报");
  const lanePanel = root().querySelector("[data-monitor-lanes]");
  const snippetLabels = () => [...group("常用处置节点").querySelectorAll("button")].map(node => node.textContent);
  const otherSnippets = ["车辆已拖离现场", "伤者已送医", "现场清理完毕", "移交交警跟进", "后方缓行约_公里"];
  check(details.hidden && !details.contains(lanePanel) && !details.contains(reportedAt), "清障仍直接显示车道与时效");
  equal(snippetLabels(), otherSnippets, "清障沿用原处置节点");
  for (const [name, expected] of [["管理位置词库", "车道 / 位置"], ["管理车道词库", "封闭车道 / 可通行车道"]]) {
    equal(button(name).parentElement.querySelector(".form-label").textContent, expected, "词库按钮位于对应标题行");
  }
  button("报修").click();
  check(!details.hidden && !details.open && details.contains(lanePanel) && details.contains(reportedAt), "报修默认折叠原有车道与时效控件");
  equal(snippetLabels(), ["已做好安全警示", "已通知养护跟进", "暂不影响正常通行", "已拍照登记"], "报修仅显示专属处置节点");
  const preview = field("快发正文");
  equal(getComputedStyle(preview).minHeight, "116px", "正文预览最小高度");
  for (const name of ["编织网受损", "护栏受损", "路面坑槽", "标志牌受损"]) {
    button(name).click();
    equal(group("名称 / 物品").querySelector("input").value, name, "病害胶囊回填名称");
    check(preview.value.includes("发现" + name + "，"), "病害直接刷新正文并避免重复受损后缀");
  }
  const qty = setField("自填数量", "12");
  check(qty.type === "text" && qty.inputMode === "numeric", "自填数量使用数字键盘");
  const summary = details.querySelector("summary");
  summary.click();
  check(details.open, "摘要可以展开");
  button("第一车道", group("封闭 / 占用车道")).click();
  setField("接报", "08:00");
  button("已拍照登记").click();
  check(preview.value.includes("已拍照登记。"), "处置节点追加到正文");
  summary.click();
  check(!details.open, "摘要可以收起");
  button("关闭").click();
  open();
  const restoredDetails = root().querySelector(".qr-monitor-repair-options");
  check(!restoredDetails.hidden && !restoredDetails.open, "恢复报修草稿时默认折叠");
  equal(field("接报").value, "08:00", "折叠时效保留于草稿");
  equal(field("自填数量").value, "12", "恢复草稿同时还原自填数量控件");
  equal(field("到场").value, "", "未填写时效字段保持空值");
  check(field("快发正文").value.includes("已拍照登记。"), "恢复报修处置正文");
  check(button("第一车道", group("封闭 / 占用车道")).getAttribute("aria-pressed") === "true", "折叠车道保留于草稿");
  button("事故").click();
  check(restoredDetails.hidden && !restoredDetails.contains(field("接报")), "切换事故后时效立即展开");
  equal(snippetLabels(), otherSnippets, "事故沿用原处置节点");
  button("报修").click();
  check(!restoredDetails.hidden && !restoredDetails.open, "返回报修时重新折叠");
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    const content = root().querySelector(".modal-body");
    check(content.scrollWidth <= content.clientWidth, theme + "报修弹窗无横向溢出");
  }
  button("关闭").click();
}

async function main() {
  const scripts = ["js/utils.js", "js/storage.js", "js/ui.js", "js/data/custom-db.js",
    "js/modules/numeric-inputs.js", "js/modules/patrol-route-ui.js", "js/modules/quick-report.js"];
  for (const file of ["js/modules/quick-report.js", "js/modules/patrol-route-ui.js", "js/modules/issues.js", "js/data/custom-db.js", "css/styles.css", "sw.js", __filename]) {
    const source = fs.readFileSync(file, "utf8");
    assert.ok(!source.includes("(?<" + "!") && !source.includes("(?<" + "="), file + " 含后行断言");
  }
  await runBrowserTest({
    scriptPaths: scripts, assets: scripts.concat("css/tokens.css", "css/styles.css"), test: verifyModal,
    viewport: { width: 390, height: 844 }, extraHead: '<link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/styles.css">',
    body: '<div id="modal-root"></div>'
  });
  console.log("PASS: 监控群快发报修、位置词库、零写盘、方向核对三态、多车与封控、草稿及 390×844 双主题");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
