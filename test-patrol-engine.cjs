/**
 * 巡查路线核心状态推导引擎（js/patrol-engine.js）定向单元测试。
 * 使用 2 套全虚构异构中队配置（Alpha 居中驻地含支线枢纽 + Beta 端点驻地纯主线），零真实地名/人名/中队名。
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const enginePath = path.join(__dirname, "js", "patrol-engine.js");
const { derivePatrolState } = require(enginePath);

// ==================== 虚构中队配置 1：居中中心站 + 同址双侧服务区 + 枢纽互通支线 ====================
const SQUAD_ALPHA_CONFIG = {
  squadId: "mock_squad_alpha",
  baseNodeId: "alpha_base",
  directions: { asc: "往东", desc: "往西" },
  lineDirections: {
    main: { asc: "往东", desc: "往西" },
    branch_south: { asc: "往南", desc: "往北" }
  },
  nodes: [
    { id: "st_w2", name: "西界站", type: "toll_gate", lineId: "main", order: 0, stake: "K10+000", isBoundary: true },
    { id: "st_w1", name: "西林站", type: "toll_gate", lineId: "main", order: 100, stake: "K20+000" },
    { id: "alpha_base", name: "甲中心站", type: "base", lineId: "main", order: 200, stake: "K30+000" },
    { id: "sa_east", name: "甲服务区南侧", type: "service_area", lineId: "main", order: 200, stake: "K30+000", directions: ["往东"] },
    { id: "sa_west", name: "甲服务区北侧", type: "service_area", lineId: "main", order: 200, stake: "K30+000", directions: ["往西"] },
    { id: "st_a", name: "站点A", type: "toll_gate", lineId: "main", order: 300, stake: "K40+000" },
    { id: "st_b", name: "站点B", type: "toll_gate", lineId: "main", order: 400, stake: "K50+000" },
    {
      id: "hub_ab",
      name: "甲乙枢纽互通",
      type: "hub",
      lineId: "main",
      order: 450,
      stake: "K55+000",
      transfer: { toLineId: "branch_south", toDir: "往南" }
    },
    { id: "st_c", name: "站点C", type: "toll_gate", lineId: "main", order: 500, stake: "K60+000", isBoundary: true },
    // 支线走廊节点
    { id: "br_1", name: "支线一號站", type: "toll_gate", lineId: "branch_south", order: 10, stake: "S1+000" },
    { id: "br_2", name: "支线二號站", type: "toll_gate", lineId: "branch_south", order: 20, stake: "S8+000", isBoundary: true }
  ]
};

// ==================== 虚构中队配置 2：端点中心站 + 无服务区 + 上/下行纯线性拓扑 ====================
const SQUAD_BETA_CONFIG = {
  squadId: "mock_squad_beta",
  baseNodeId: "beta_base",
  directions: ["上行", "下行"],
  nodes: [
    { id: "beta_base", name: "乙驻地站", type: "base", order: 0, stake: "K100+000" },
    { id: "beta_a", name: "节点A", type: "toll_gate", order: 10, stake: "K112+000" },
    { id: "beta_b", name: "节点B", type: "toll_gate", order: 20, stake: "K126+000" },
    { id: "beta_c", name: "节点C", type: "toll_gate", order: 30, stake: "K140+000", isBoundary: true }
  ]
};

function runTests() {
  // 0. 工程红线静态检查：纯函数无 DOM / 无存储 / 无后行断言
  const src = fs.readFileSync(enginePath, "utf8");
  assert.ok(src.indexOf("(?<!") === -1 && src.indexOf("(?<=") === -1, "禁止使用正则后行断言");
  assert.ok(!/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\./.test(src), "纯引擎禁止依赖 DOM 或本地存储");

  // ① 跳过 A 后推进到 B、C（mode 均为 'normal'） -> 常规站清空后切回 A（'resume_skip'） -> 补查 A 后输出 baseNodeId（'return_base'）
  {
    const logs = [{ type: "depart", nodeId: "beta_base", dir: "上行", timestamp: "08:00" }];
    let st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.currentDir, "上行");
    assert.strictEqual(st.isEnded, false);
    assert.strictEqual(st.canReturnBase, false, "刚从中心站出发尚未行动时不应提前视为待归队");
    assert.deepStrictEqual(
      { nodeId: st.nextStop.nodeId, mode: st.nextStop.mode },
      { nodeId: "beta_a", mode: "normal" }
    );

    // 跳过 A -> 立即推进到 B（mode 必须为 'normal'，严禁误标 'resume_skip'）
    logs.push({ type: "skip", nodeId: "beta_a", timestamp: "08:12" });
    st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.nextStop.nodeId, "beta_b");
    assert.strictEqual(st.nextStop.mode, "normal");
    assert.strictEqual(st.nodeStates.beta_b.mode, "normal");
    assert.strictEqual(st.nodeStates.beta_c.mode, "normal");
    assert.strictEqual(st.skippedList.length, 1);
    assert.strictEqual(st.skippedList[0].nodeId, "beta_a");

    // 打卡 B -> 推进到 C（mode 仍为 'normal'）
    logs.push({ type: "checkin", nodeId: "beta_b", timestamp: "08:25" });
    st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.nextStop.nodeId, "beta_c");
    assert.strictEqual(st.nextStop.mode, "normal");
    assert.strictEqual(st.nodeStates.beta_c.mode, "normal");

    // 打卡 C -> 常规站全部清空，优先切回 skippedList 中的 A（mode: 'resume_skip'）
    logs.push({ type: "checkin", nodeId: "beta_c", timestamp: "08:40" });
    st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.nextStop.nodeId, "beta_a");
    assert.strictEqual(st.nextStop.mode, "resume_skip");
    assert.strictEqual(st.nodeStates.beta_a.mode, "resume_skip");
    assert.strictEqual(st.isEnded, false);

    // 测试分支 1a：在 resume_skip 阶段用户手动二次跳过 A，也应顺利放行到归队兜底站
    const manualSkipBranch = logs.concat([{ type: "skip", nodeId: "beta_a", timestamp: "08:50" }]);
    const stManualSkip = derivePatrolState(SQUAD_BETA_CONFIG, manualSkipBranch);
    assert.strictEqual(stManualSkip.skippedList.length, 0);
    assert.strictEqual(stManualSkip.nextStop.nodeId, "beta_base");
    assert.strictEqual(stManualSkip.nextStop.mode, "return_base");

    // 测试分支 1b：正常补查打卡 A -> 待补查清空，输出 baseNodeId（mode: 'return_base'）
    logs.push({ type: "checkin", nodeId: "beta_a", timestamp: "08:55" });
    st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.skippedList.length, 0);
    assert.strictEqual(st.nodeStates.beta_a.status, "checked");
    assert.strictEqual(st.nextStop.nodeId, "beta_base");
    assert.strictEqual(st.nextStop.mode, "return_base");
    assert.strictEqual(st.canReturnBase, true);
    assert.strictEqual(st.isEnded, false);

    // 最终执行 return_base 闭环
    logs.push({ type: "return_base", nodeId: "beta_base", timestamp: "09:10" });
    st = derivePatrolState(SQUAD_BETA_CONFIG, logs);
    assert.strictEqual(st.isEnded, true);
    assert.strictEqual(st.nextStop, null);
    assert.strictEqual(st.canReturnBase, false);
    assert.strictEqual(st.nodeStates.beta_base.status, "returned");
  }

  // ② 跳过 A -> 打卡 B -> 枢纽互通转线掉头（hub_transfer），断言绝不回显 A/B（覆盖跨支线转线与同线枢纽换向两种场景）
  {
    // 场景 2A：主线跳过 A、打卡 B 后，经甲乙枢纽互通转入支线（hub_transfer -> branch_south）
    const logsCrossLine = [
      { type: "depart", nodeId: "alpha_base", dir: "往东", timestamp: "09:00" },
      { type: "checkin", nodeId: "sa_east", timestamp: "09:15" },
      { type: "skip", nodeId: "st_a", timestamp: "09:25" },
      { type: "checkin", nodeId: "st_b", timestamp: "09:38" },
      { type: "uturn", uturnType: "hub_transfer", nodeId: "hub_ab", timestamp: "09:44" }
    ];
    const stCross = derivePatrolState(SQUAD_ALPHA_CONFIG, logsCrossLine);
    assert.strictEqual(stCross.currentDir, "往南");
    assert.notStrictEqual(stCross.nextStop.nodeId, "st_a", "枢纽转线后不得回显刚跳过的 A");
    assert.notStrictEqual(stCross.nextStop.nodeId, "st_b", "枢纽转线后不得回显刚查过的 B");
    assert.strictEqual(stCross.nextStop.nodeId, "br_1");
    assert.strictEqual(stCross.nextStop.mode, "normal");

    // 场景 2B：同主线经枢纽互通折返往西（hub_transfer -> 往西），跳过已查 B，顺路补查 A，再前往北侧服务区
    const logsSameCorridor = [
      { type: "depart", nodeId: "alpha_base", dir: "往东", timestamp: "10:00" },
      { type: "checkin", nodeId: "sa_east", timestamp: "10:15" },
      { type: "skip", nodeId: "st_a", timestamp: "10:25" },
      { type: "checkin", nodeId: "st_b", timestamp: "10:35" },
      { type: "uturn", uturnType: "hub_transfer", nodeId: "hub_ab", toLineId: "main", toDir: "往西", timestamp: "10:40" }
    ];
    const stSame = derivePatrolState(SQUAD_ALPHA_CONFIG, logsSameCorridor);
    assert.strictEqual(stSame.currentDir, "往西");
    assert.strictEqual(stSame.nextStop.nodeId, "st_a", "同线掉头后顺路补查 A");
    assert.notStrictEqual(stSame.nextStop.nodeId, "st_b", "同线枢纽掉头返程不得回显已打卡站 B");
    assert.strictEqual(stSame.nextStop.mode, "resume_skip");
    const afterResume = derivePatrolState(SQUAD_ALPHA_CONFIG, logsSameCorridor.concat({ type: "checkin", nodeId: "st_a", dir: "往西" }));
    assert.strictEqual(afterResume.nextStop.nodeId, "sa_west");
  }

  // ③ 出发后连续掉头 2 次返程（居中中心站全线巡查），断言 baseNodeId 的 depart 不等于已归队，末尾稳定输出 return_base
  {
    const logs = [
      { type: "depart", nodeId: "alpha_base", dir: "往东", timestamp: "14:00" },
      { type: "checkin", nodeId: "sa_east", timestamp: "14:20" },
      { type: "checkin", nodeId: "st_a", timestamp: "14:35" },
      { type: "checkin", nodeId: "st_b", timestamp: "14:48" },
      { type: "checkin", nodeId: "hub_ab", timestamp: "14:54" },
      { type: "checkin", nodeId: "st_c", timestamp: "15:02" },
      // 第 1 次掉头：东端折返往西
      { type: "uturn", uturnType: "normal", nodeId: "st_c", toDir: "往西", timestamp: "15:03" }
    ];

    let st = derivePatrolState(SQUAD_ALPHA_CONFIG, logs);
    assert.strictEqual(st.currentDir, "往西");
    assert.strictEqual(st.nodeStates.alpha_base.status, "departed", "depart 仅代表出发，不等于已归队");
    // 往西途中经过已查过的 st_b / st_a 均不重复出现，直接定位往西专属服务区 sa_west
    assert.strictEqual(st.nextStop.nodeId, "sa_west");
    assert.strictEqual(st.nextStop.mode, "normal");

    logs.push(
      { type: "checkin", nodeId: "sa_west", timestamp: "15:30" },
      { type: "checkin", nodeId: "st_w1", timestamp: "15:45" },
      { type: "checkin", nodeId: "st_w2", timestamp: "16:00" },
      // 第 2 次掉头：西端折返往东回中心站
      { type: "uturn", uturnType: "normal", nodeId: "st_w2", timestamp: "16:01" }
    );

    st = derivePatrolState(SQUAD_ALPHA_CONFIG, logs);
    assert.strictEqual(st.currentDir, "往东");
    assert.strictEqual(st.isEnded, false);
    assert.strictEqual(st.canReturnBase, true);
    assert.ok(st.nextStop, "未执行 return_base 前必须输出归队兜底卡");
    assert.strictEqual(st.nextStop.nodeId, "alpha_base");
    assert.strictEqual(st.nextStop.mode, "return_base");
  }

  // ④ 非中心站（事故现场）出发续巡，以及中途触发 handover_end 直接闭环
  {
    // 4A：以锚点站点（st_a 附近事故现场）接班往东出发，直接顺延后续站点 st_b（不卡在中心站或前序站）
    const logsSceneAnchor = [
      { type: "depart", anchorNodeId: "st_a", dir: "往东", timestamp: "16:10" }
    ];
    let st = derivePatrolState(SQUAD_ALPHA_CONFIG, logsSceneAnchor);
    assert.strictEqual(st.currentDir, "往东");
    assert.strictEqual(st.nodeStates.alpha_base.status, "pending");
    assert.strictEqual(st.canReturnBase, true, "非中心站现场出发后允许随时返程归队");
    assert.strictEqual(st.nextStop.nodeId, "st_b");
    assert.strictEqual(st.nextStop.mode, "normal");

    // 4B：以精确桩号序位（order: 350，位于 st_a=300 与 st_b=400 之间）现场出发，并在中途触发 handover_end 直接闭环
    const logsSceneOrder = [
      { type: "depart", lineId: "main", order: 350, dir: "往东", timestamp: "23:30" },
      { type: "skip", nodeId: "st_b", timestamp: "23:42" }
    ];
    st = derivePatrolState(SQUAD_ALPHA_CONFIG, logsSceneOrder);
    assert.strictEqual(st.nextStop.nodeId, "hub_ab");
    assert.strictEqual(st.skippedList.length, 1);

    // 即使仍有常规站与待补查站未完，触发 handover_end 后现场直接闭环结束本趟
    logsSceneOrder.push({ type: "handover_end", timestamp: "23:58" });
    st = derivePatrolState(SQUAD_ALPHA_CONFIG, logsSceneOrder);
    assert.strictEqual(st.isEnded, true);
    assert.strictEqual(st.nextStop, null);
    assert.strictEqual(st.canReturnBase, false);
  }

  console.log("PASS test-patrol-engine.cjs: 全部 4 大核心场景与工程红线断言通过");
}

runTests();

for (const [asc, desc, south] of [
  ["广州方向", "广西方向", "龙甫服务区南区"], ["内环方向", "外环方向", "虚构服务区南侧"]
]) {
  const cfg = { baseNodeId: "base", directions: { asc, desc }, nodes: [
    { id: "base", type: "base", order: 0 },
    { id: "south", name: south, type: "service_area", order: 0, directions: [asc] },
    { id: "other-side", type: "service_area", order: 0, directions: [desc] },
    { id: "boundary", type: "toll_gate", order: 10, isBoundary: true },
    { id: "far", type: "toll_gate", order: 20 }
  ] };
  const logs = [{ type: "depart", nodeId: "base", dir: asc }];
  const derive = () => derivePatrolState(cfg, logs);
  assert.strictEqual(derive().nextStop.name, south);
  logs.push({ type: "checkin", nodeId: "south" }, { type: "skip", nodeId: "boundary" },
    { type: "checkin", nodeId: "far" }, { type: "uturn", nodeId: "far", toDir: desc });
  assert.strictEqual(derive().nextStop.nodeId, "boundary");
  assert.strictEqual(derive().nextStop.mode, "resume_skip");
  const skippedAgain = derivePatrolState(cfg, logs.concat({ type: "skip", nodeId: "boundary" }));
  assert.strictEqual(skippedAgain.nextStop.nodeId, "other-side");
  logs.push({ type: "checkin", nodeId: "boundary", dir: desc }, { type: "uturn", nodeId: "boundary", toDir: asc });
  assert.strictEqual(derive().nextStop.mode, "return_base");
  assert.strictEqual(derive().nextStop.dir, asc);
}
console.log("PASS: 二广与虚构路线的服务区方向、返程补查、掉头归队");
