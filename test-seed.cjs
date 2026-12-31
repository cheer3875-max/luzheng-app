/**
 * 本地测试数据生成与验证脚本（独立运行，不混入 index.html / sw.js 预缓存清单）
 * 用法：
 *   node test-seed.cjs               -> 隔离上下文自检（排序、E3 精确 1403.085、一键清理零残留）
 *   node test-seed.cjs --print-inject -> 打印浏览器控制台一键注入命令
 *   node test-seed.cjs --print-clean  -> 打印浏览器控制台一键清理命令
 */
"use strict";

const assert = require("assert");
const PREFIX = "test_seed_20261230_";
const NOW = Date.parse("2026-12-30T18:35:00+08:00");

// 6 条施工（严格使用 js/storage.js normalizeConstructionSites 真实字段；绝不含已移除的日常/专项分类字段）
const TEST_CONSTRUCTIONS = [
  {
    id: PREFIX + "c1",
    stake: "K2680+100-K2681+600",
    direction: "广州方向",
    title: "[测试] 护栏修复与反光膜更换",
    schedule: "2026-12-30 08:00-18:00",
    contractor: "测试养护甲 / 安全员甲 13800000001",
    lanes: "超车道（第一车道）",
    entryStatus: "已进场",
    exitStatus: "未撤场",
    stage: "在施",
    status: "在施",
    rectifyLogs: [],
    createdAt: NOW,
    updatedAt: NOW
  },
  {
    id: PREFIX + "c2",
    stake: "K2688+200-K2689+500",
    direction: "广州方向",
    title: "[测试] 桥面伸缩缝养护",
    schedule: "2026-12-30 08:00-18:00",
    contractor: "测试养护甲 / 安全员乙 13800000002",
    lanes: "紧急停车带",
    entryStatus: "已进场",
    exitStatus: "未撤场",
    stage: "布设中",
    status: "在施",
    rectifyLogs: [],
    createdAt: NOW + 1000,
    updatedAt: NOW + 1000
  },
  {
    id: PREFIX + "c3",
    stake: "K2669+400-K2671+200",
    direction: "广州方向",
    title: "[测试] 边坡排水沟清淤",
    schedule: "2026-12-30 08:00-18:00",
    contractor: "测试工程乙 / 安全员丙 13800000003",
    lanes: "紧急停车带（安全锥间距不足待整改）",
    entryStatus: "已进场",
    exitStatus: "未撤场",
    stage: "检查",
    status: "待整改",
    rectifyLogs: [
      { id: PREFIX + "c3_r1", time: "2026-12-30 10:20", problem: "[测试] 安全锥间距不足", action: "已通知整改", resolved: false, resolvedAt: "", imageIds: [] }
    ],
    createdAt: NOW + 2000,
    updatedAt: NOW + 2000
  },
  {
    id: PREFIX + "c4",
    stake: "K2683+800-K2682+100",
    direction: "广西方向",
    title: "[测试] 路面灌缝作业",
    schedule: "2026-12-30 08:00-18:00",
    contractor: "测试养护甲 / 安全员丁 13800000004",
    lanes: "慢车道（第三车道）",
    entryStatus: "已进场",
    exitStatus: "正在撤场",
    stage: "撤场中",
    status: "在施",
    rectifyLogs: [],
    createdAt: NOW + 3000,
    updatedAt: NOW + 3000
  },
  {
    id: PREFIX + "c5",
    stake: "K2663+500-K2661+800",
    direction: "广西方向",
    title: "[测试] 标志牌加固施工",
    schedule: "2026-12-30 08:00-18:00",
    contractor: "测试交安丙 / 安全员戊 13800000005",
    lanes: "紧急停车带",
    entryStatus: "已进场",
    exitStatus: "未撤场",
    stage: "在施",
    status: "在施",
    rectifyLogs: [],
    createdAt: NOW + 4000,
    updatedAt: NOW + 4000
  },
  {
    id: PREFIX + "c6",
    stake: "K2660+200-K2655+500",
    direction: "广西方向",
    title: "[测试] 跨界标线施划",
    schedule: "2026-12-30 07:00-17:00",
    contractor: "测试交安丙 / 安全员己 13800000006",
    lanes: "紧急停车带",
    entryStatus: "已进场",
    exitStatus: "已撤场",
    stage: "已撤场",
    status: "已结束",
    rectifyLogs: [],
    createdAt: NOW + 5000,
    updatedAt: NOW + 5000
  }
];

// 6 条事件（严格使用 js/storage.js normalizeIssues 真实字段，时间均带 +08:00 偏移）
const TEST_ISSUES = [
  {
    id: PREFIX + "e1",
    stake: "K2662+000",
    stakeM: 2662000,
    direction: "广西方向",
    eventTypes: ["清障/障碍物"],
    description: "[测试] 行车道掉落木方1处，已清理",
    status: "已闭环",
    source: "监控转办",
    foundAt: "2026-12-30T07:49:00+08:00",
    arrivedAt: "2026-12-30T08:11:00+08:00",
    closedAt: "2026-12-30T08:11:00+08:00",
    createdAt: Date.parse("2026-12-30T07:49:00+08:00"),
    updatedAt: Date.parse("2026-12-30T08:11:00+08:00")
  },
  {
    id: PREFIX + "e2",
    stake: "K2685+400",
    stakeM: 2685400,
    direction: "广州方向",
    eventTypes: ["故障车"],
    description: "[测试] 粤H·T0001 小型客车爆胎待拖",
    status: "待处理",
    source: "现场巡查",
    foundAt: "2026-12-30T14:20:00+08:00",
    createdAt: Date.parse("2026-12-30T14:20:00+08:00"),
    updatedAt: Date.parse("2026-12-30T14:20:00+08:00")
  },
  {
    id: PREFIX + "e3",
    stake: "K2679+200",
    stakeM: 2679200,
    direction: "广州方向",
    eventTypes: ["交通事故"],
    description: "[测试] 粤H·T0002 追尾涉路产，案号 [2026]-3-TEST01",
    status: "跟进中",
    source: "监控转办",
    foundAt: "2026-12-30T15:05:00+08:00",
    arrivedAt: "2026-12-30T15:18:00+08:00",
    finishedAt: "2026-12-30T16:02:00+08:00",
    compensationItems: [
      { name: "沥青路面修复", length: "3.5", width: "1.25", unit: "㎡", price: "120", spec: "长3.5米×宽1.25米", subtotal: "525" },
      { name: "混凝土防撞墙", length: "1.25", width: "0.45", height: "0.85", unit: "m³", price: "1000", spec: "长1.25米×宽0.45米×高0.85米", subtotal: "478.125" },
      { name: "隔离栅修复", length: "3.333", height: "1.2", unit: "㎡", price: "100", spec: "长3.333米×高1.2米", subtotal: "399.96" }
    ],
    compensationTotal: "1403.085",
    createdAt: Date.parse("2026-12-30T15:05:00+08:00"),
    updatedAt: Date.parse("2026-12-30T16:02:00+08:00")
  },
  {
    id: PREFIX + "e4",
    stake: "K2671+500",
    stakeM: 2671500,
    direction: "广西方向",
    eventTypes: ["行人/抛洒物"],
    description: "[测试] 超车道散落纸箱碎片清理中",
    status: "跟进中",
    source: "现场巡查",
    foundAt: "2026-12-30T17:10:00+08:00",
    createdAt: Date.parse("2026-12-30T17:10:00+08:00"),
    updatedAt: Date.parse("2026-12-30T17:10:00+08:00")
  },
  {
    id: PREFIX + "e5",
    stake: "K2666+300",
    stakeM: 2666300,
    direction: "广西方向",
    eventTypes: ["路面障碍物"],
    description: "[测试] 应急车道废旧轮胎1处（跨零点）",
    status: "已闭环",
    source: "监控转办",
    foundAt: "2026-12-30T23:45:00+08:00",
    closedAt: "2026-12-31T00:25:00+08:00",
    createdAt: Date.parse("2026-12-30T23:45:00+08:00"),
    updatedAt: Date.parse("2026-12-31T00:25:00+08:00")
  },
  {
    id: PREFIX + "e6",
    stake: "K2694+600",
    stakeM: 2694600,
    direction: "广州方向",
    eventTypes: ["设施损坏"],
    description: "[测试] 单面波形钢板（长4米）3片、立柱3根、防阻块6个",
    status: "待处理",
    source: "现场巡查",
    foundAt: "2026-12-30T18:35:00+08:00",
    createdAt: Date.parse("2026-12-30T18:35:00+08:00"),
    updatedAt: Date.parse("2026-12-30T18:35:00+08:00")
  }
];

function exactMulStr(a, b) {
  const s1 = String(a), s2 = String(b);
  const d1 = (s1.split(".")[1] || "").length;
  const d2 = (s2.split(".")[1] || "").length;
  const n = BigInt(s1.replace(".", "")) * BigInt(s2.replace(".", ""));
  const scale = 10n ** BigInt(d1 + d2);
  const whole = n / scale;
  const frac = (n % scale).toString().padStart(d1 + d2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function exactAddStr(list) {
  const maxD = Math.max(0, ...list.map((x) => (String(x).split(".")[1] || "").length));
  const scale = 10n ** BigInt(maxD);
  let sum = 0n;
  for (const x of list) {
    const [w, f = ""] = String(x).split(".");
    sum += BigInt(w + f.padEnd(maxD, "0"));
  }
  const whole = sum / scale;
  const frac = (sum % scale).toString().padStart(maxD, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function parseFirstStakeM(str) {
  const m = String(str || "").match(/K(\d{3,4})\+(\d{1,3})/i);
  return m ? Number(m[1]) * 1000 + Number(m[2]) : null;
}

if (process.argv.includes("--print-inject")) {
  console.log(`(() => {
  const k = "luzheng_workbench_data_v1";
  const d = JSON.parse(localStorage.getItem(k) || "{}");
  const P = "${PREFIX}";
  d.constructionSites = [...${JSON.stringify(TEST_CONSTRUCTIONS)}, ...(d.constructionSites || []).filter(x => !String(x?.id || "").startsWith(P))];
  d.issues = [...${JSON.stringify(TEST_ISSUES)}, ...(d.issues || []).filter(x => !String(x?.id || "").startsWith(P))];
  localStorage.setItem(k, JSON.stringify(d));
  location.reload();
})();`);
  process.exit(0);
}

if (process.argv.includes("--print-clean")) {
  console.log(`(() => {
  const k = "luzheng_workbench_data_v1";
  const d = JSON.parse(localStorage.getItem(k) || "{}");
  const P = "${PREFIX}";
  d.constructionSites = (d.constructionSites || []).filter(x => !String(x?.id || "").startsWith(P));
  d.issues = (d.issues || []).filter(x => !String(x?.id || "").startsWith(P));
  localStorage.setItem(k, JSON.stringify(d));
  location.reload();
})();`);
  process.exit(0);
}

// 隔离上下文自检
const db = { constructionSites: [...TEST_CONSTRUCTIONS], issues: [...TEST_ISSUES] };

// 1. 无日常/专项字段
for (const c of db.constructionSites) {
  assert.strictEqual(Object.prototype.hasOwnProperty.call(c, "workCategory"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(c, "category"), false);
  assert.ok(c.id.startsWith(PREFIX));
  assert.ok(c.title.startsWith("[测试]"));
}

// 2. 方向排序：往广州升序 C3->C1->C2，往广西降序 C4->C5->C6
const gzSorted = db.constructionSites.filter((c) => c.direction === "广州方向").sort((a, b) => parseFirstStakeM(a.stake) - parseFirstStakeM(b.stake));
const gxSorted = db.constructionSites.filter((c) => c.direction === "广西方向").sort((a, b) => parseFirstStakeM(b.stake) - parseFirstStakeM(a.stake));
assert.deepStrictEqual(gzSorted.map((c) => c.id), [PREFIX + "c3", PREFIX + "c1", PREFIX + "c2"]);
assert.deepStrictEqual(gxSorted.map((c) => c.id), [PREFIX + "c4", PREFIX + "c5", PREFIX + "c6"]);

// 3. E3 精确十进制合计（不进位、标准 ×）
const s1 = exactMulStr(exactMulStr("3.5", "1.25"), "120");
const s2 = exactMulStr(exactMulStr(exactMulStr("1.25", "0.45"), "0.85"), "1000");
const s3 = exactMulStr(exactMulStr("3.333", "1.2"), "100");
assert.strictEqual(s1, "525");
assert.strictEqual(s2, "478.125");
assert.strictEqual(s3, "399.96");
assert.strictEqual(exactAddStr([s1, s2, s3]), "1403.085");

// 4. 一键清理零残留
db.constructionSites = db.constructionSites.filter((x) => !x.id.startsWith(PREFIX));
db.issues = db.issues.filter((x) => !x.id.startsWith(PREFIX));
assert.strictEqual(db.constructionSites.length, 0);
assert.strictEqual(db.issues.length, 0);

console.log("TEST-SEED VERIFICATION PASSED: 6 constructions (C3->C1->C2 / C4->C5->C6), 6 issues, E3 exact=1403.085, clean=0!");
