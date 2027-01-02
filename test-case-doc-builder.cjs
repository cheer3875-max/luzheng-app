/**
 * 路产赔（补）偿案件文书构建器（js/case-doc-builder.js）最小定向单元测试。
 * 夹具全部使用虚构脱敏占位数据，零真实姓名/站名/案号。
 */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const builderPath = path.join(__dirname, "js", "case-doc-builder.js");
const builder = require(builderPath);

// 0. 工程红线静态检查：无后行断言、无 DOM/本地存储读写
const src = fs.readFileSync(builderPath, "utf8");
assert.equal(src.includes("(?<!") || src.includes("(?<="), false, "禁止使用正则后行断言");
assert.equal(/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\./.test(src), false, "禁止依赖 DOM 或本地存储");

// 1. 高精度未取整小数保留（0.478125、0.024）与 BigInt 精确乘加一致性（对标 compensation.js exactMul/exactAdd）
assert.equal(builder.cleanNumberText(0.478125), "0.478125");
assert.equal(builder.cleanNumberText("0.02400"), "0.024");
assert.equal(builder.exactMul(0.478125, 1000), 478.125);
assert.equal(builder.exactMul(0.024, 500), 12);
assert.equal(builder.exactAdd([0.1, 0.2]), 0.3);

// 2. 时间链校验（正常 vs 倒置）
const validChain = builder.validateTimeChain({
  accidentTime: "2027-01-02 10:00",
  inspectStart: "2027-01-02 10:15",
  photoTime: "2027-01-02 10:20",
  inquiryTime: "2027-01-02 10:25",
  inspectEnd: "2027-01-02 10:40"
});
assert.equal(validChain.valid, true);
assert.equal(validChain.errors.length, 0);

const invalidChain = builder.validateTimeChain({
  accidentTime: "2027-01-02 10:30",
  inspectStart: "2027-01-02 10:15",
  photoTime: "2027-01-02 10:10",
  inquiryTime: "2027-01-02 10:50",
  inspectEnd: "2027-01-02 10:40"
});
assert.equal(invalidChain.valid, false);
assert.ok(invalidChain.errors.length >= 3);

// 3. 主/挂车牌拆分与 onSite / offSite 适配器映射
assert.deepEqual(builder.splitPlateNumbers("粤A00001（粤A0001挂）"), {
  plateNo: "粤A00001",
  trailerPlateNo: "粤A0001挂"
});
assert.deepEqual(builder.splitPlateNumbers("粤A00001/粤A0002挂"), {
  plateNo: "粤A00001",
  trailerPlateNo: "粤A0002挂"
});

const onSiteInput = builder.adaptCompensationRecordToDocInput(
  {
    plateNo: "粤A00001（粤A0001挂）",
    vehicleType: "重型半挂牵引车",
    direction: "往甲方向",
    stake: "K100+100",
    vehicleSceneStatus: "onSite",
    vehicleScenePos: "停在应急车道",
    items: [
      { name: "波形护栏板", unit: "m³", qty: "0.478125", price: "1000", standard: "1998" },
      { name: "防眩板", unit: "块", qty: "0.024", price: "500", standard: "2020" }
    ]
  },
  {
    caseYear: "2027",
    caseSeq: "001",
    accidentTime: "2027-01-02 10:00",
    inspectStart: "2027-01-02 10:15",
    photoTime: "2027-01-02 10:20",
    inquiryTime: "2027-01-02 10:25",
    inspectEnd: "2027-01-02 10:40",
    driverName: "当事人甲",
    officer1: { name: "执法员甲" },
    officer2: { name: "执法员乙" }
  }
);
assert.equal(onSiteInput.plateNo, "粤A00001");
assert.equal(onSiteInput.trailerPlateNo, "粤A0001挂");
assert.equal(onSiteInput.movedToStationName, "");
assert.equal(onSiteInput.postPosition, "停在应急车道");

const offSiteInput = builder.adaptCompensationRecordToDocInput(
  {
    plateNo: "粤B00002",
    vehicleType: "小型轿车",
    direction: "往乙方向",
    stake: "K200+200",
    vehicleSceneStatus: "offSite",
    vehicleScenePos: "示例出口站广场",
    items: []
  },
  {}
);
assert.equal(offSiteInput.movedToStationName, "示例出口站广场");
assert.equal(offSiteInput.stationLocationFull, "示例出口站广场");

// 4. 混合标准（1998 + 2020）汇总一致性（零分差）与全量占位符校验
const built = builder.buildCaseDocData(onSiteInput, {
  squadFullName: "示例高速路政中队",
  maintenanceContractName: "示例养护合同"
});
assert.equal(built.validation.valid, true);
assert.equal(built.placeholders.totalAmountNum, "490.125");
assert.equal(built.meta.totalAmount, 490.125);
assert.match(built.placeholders.inspectResultText, /0\.478125m³/);
assert.match(built.placeholders.inspectResultText, /0\.024块/);
assert.match(built.meta.legalStandard, /1998.*2020/);
assert.equal(built.placeholders.accidentLocation, "往甲方向K100+100");
assert.equal(built.placeholders.driverUnitTitle, "司机");
assert.equal(built.placeholders.driverUnitTitle.includes("当事人甲"), false, "未填单位时 driverUnitTitle 不得拼接当事人姓名");
assert.match(built.placeholders.inquiryLocation, /往甲方向K100\+100/);

// 校验填写 companyName 时拼接 `${companyName}司机`
const withCompany = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, { companyName: "示例物流有限公司" }),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(withCompany.placeholders.driverUnitTitle, "示例物流有限公司司机");

// 校验 squadFullName 优先级：input.squadFullName > squadConfig.squadFullName > squadConfig.name
const sqOverride = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, { squadFullName: "示例高速路政大队第三中队" }),
  { name: "三中队", squadFullName: "旧配置全称" }
);
assert.equal(sqOverride.placeholders.squadFullName, "示例高速路政大队第三中队");

// 校验 companyName 等于 driverName（个人车主）时仍只输出「司机」，禁止拼入姓名
const sameOwner = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, { driverName: "示例姓名", companyName: "示例姓名" }),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(sameOwner.placeholders.driverUnitTitle, "司机");

// 校验尺寸乘号可配置（默认 '×' 与自定义 'X'）
const dimDefaultBuilt = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, {
    damages: [{ name: "波形护栏板", unit: "m³", qty: "0.478125", price: "1000", length: 2.5, width: 0.3, height: 0.6375, standard: "1998" }]
  }),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(dimDefaultBuilt.meta.dimensionMultiplySymbol, "×");
assert.ok(dimDefaultBuilt.placeholders.inspectResultText.includes("长2.5米×宽0.3米×高0.6375米"));

const dimXBuilt = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, {
    damages: [{ name: "波形护栏板", unit: "m³", qty: "0.478125", price: "1000", length: 2.5, width: 0.3, height: 0.6375, standard: "1998" }]
  }),
  { squadFullName: "示例高速路政中队", dimensionMultiplySymbol: "X" }
);
assert.equal(dimXBuilt.meta.dimensionMultiplySymbol, "X");
assert.ok(dimXBuilt.placeholders.inspectResultText.includes("长2.5米X宽0.3米X高0.6375米"));

// 校验手动微调金额优先级：totalAmountNum / reportBodyText / closeDecisionText 均精确等于微调后最终金额
const adjustedRecord = {
  plateNo: "粤A00001",
  vehicleType: "小型轿车",
  direction: "往甲方向",
  stake: "K100+100",
  items: [
    { name: "波形护栏板", unit: "m³", qty: "0.478125", price: "1000", standard: "1998" },
    { name: "防眩板", unit: "块", qty: "0.024", price: "500", standard: "2020" }
  ],
  rawTotal: 490.125,
  adjustAmount: -10.12,
  totalAmount: 480.005,
  adjustNote: "协商微调"
};
const adjustedBuilt = builder.buildCaseDocData(
  builder.adaptCompensationRecordToDocInput(adjustedRecord, { driverName: "当事人甲" }),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(adjustedBuilt.placeholders.totalAmountNum, "480.005");
assert.ok(adjustedBuilt.placeholders.reportBodyText.includes("480.005元。"), "reportBodyText 应使用微调后最终金额");
assert.ok(adjustedBuilt.placeholders.closeDecisionText.includes("480.005元。"), "closeDecisionText 应使用微调后最终金额");

// 仅传入 adjustAmount 时也应使用 BigInt 精确计算最终金额
const adjDeltaOnlyBuilt = builder.buildCaseDocData(
  builder.adaptCompensationRecordToDocInput(
    {
      plateNo: "粤A00001",
      vehicleType: "小型轿车",
      items: [{ name: "波形护栏板", unit: "m³", qty: "0.478125", price: "1000", standard: "1998" }],
      adjustAmount: -0.025
    },
    { driverName: "当事人甲" }
  ),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(adjDeltaOnlyBuilt.placeholders.totalAmountNum, "478.1");
assert.ok(adjDeltaOnlyBuilt.placeholders.reportBodyText.includes("478.1元。"));
assert.ok(adjDeltaOnlyBuilt.placeholders.closeDecisionText.includes("478.1元。"));

// 校验 customInspectResultText 优先覆盖默认拼接
const customInsp = builder.buildCaseDocData(
  builder.adaptCompensationRecordToDocInput(
    { plateNo: "粤A00001", vehicleType: "小型轿车", customInspectResultText: "手动修订后的勘验情况及结果。", items: [] },
    {}
  ),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(customInsp.placeholders.inspectResultText, "手动修订后的勘验情况及结果。");

// 校验执法员单位及职务自动拼接（不重复拼接）
const officerTitleCheck = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, {
    squadFullName: "示例高速路政大队第三中队",
    officer1: { name: "执法员甲", title: "路政员" },
    officer2: { name: "执法员乙", title: "示例高速路政大队第三中队中队长" }
  }),
  { name: "三中队" }
);
assert.equal(officerTitleCheck.placeholders.officer1Title, "示例高速路政大队第三中队路政员");
assert.equal(officerTitleCheck.placeholders.officer2Title, "示例高速路政大队第三中队中队长");
assert.equal(officerTitleCheck.placeholders.recorderTitle, "示例高速路政大队第三中队中队长");

// 校验 inquiryA1 高速路名前缀、事故发生后车辆衔接去重、车损描述及跨行不断词「路产」
const inquiryCheck = builder.buildCaseDocData(
  Object.assign({}, onSiteInput, {
    accidentLocation: "方向AK2665+800",
    postPosition: "停在第三车道",
    vehicleDamageText: "车辆一般损坏"
  }),
  { squadFullName: "示例高速路政大队第三中队", highwayPrefix: "示例高速公路(G99)" }
);
const inquiryA1Combined =
  inquiryCheck.placeholders.inquiryA1_1 +
  inquiryCheck.placeholders.inquiryA1_2 +
  inquiryCheck.placeholders.inquiryA1_3;
assert.ok(inquiryA1Combined.includes("示例高速公路(G99)方向AK2665+800"), "inquiryA1 应自动补齐高速路名前缀");
assert.ok(inquiryA1Combined.includes("事故发生后车辆停在第三车道，车辆一般损坏。"), "inquiryA1 应补全衔接语与车损描述");
assert.equal(
  inquiryCheck.placeholders.inquiryA1_2.endsWith("路") && inquiryCheck.placeholders.inquiryA1_3.startsWith("产"),
  false,
  "inquiryA1_2 / inquiryA1_3 交界处不得劈开「路产」"
);
assert.equal(/^[，。；、：！？]/.test(inquiryCheck.placeholders.inquiryA1_3), false, "行首不得出现孤立标点");

// 验证 offSite 询问地点切换到站场
const offBuilt = builder.buildCaseDocData(
  builder.adaptCompensationRecordToDocInput(
    {
      plateNo: "粤B00002",
      vehicleType: "小型轿车",
      vehicleSceneStatus: "offSite",
      vehicleScenePos: "示例出口站广场",
      items: []
    },
    { accidentLocation: "K200+200" }
  ),
  { squadFullName: "示例高速路政中队" }
);
assert.equal(offBuilt.placeholders.inquiryLocation, "示例出口站广场");

// 核对全部 44 个占位符均为字符串且无 undefined / null / NaN
const expectedKeys = [
  "caseYear", "caseSeq", "caseCause", "squadFullName",
  "accidentLocation", "inspectStart", "inspectEnd", "weather", "photoTime", "photoRemark", "inquiryTime", "inquiryLocation",
  "officer1Name", "officer1Title", "officer2Name", "officer2Title", "inquirerName", "recorderName", "recorderTitle",
  "driverName", "driverGender", "driverAge", "driverRelation", "driverUnitTitle", "driverPhone", "driverAddress", "driverZip",
  "repName", "repTitle", "invitedName", "invitedTitle", "companyName", "legalRep", "plateNo", "vehicleType", "vehicleRegion",
  "inquiryA1_1", "inquiryA1_2", "inquiryA1_3", "casualtyText", "driverRoleText", "hasInsuranceText", "inquiryLegalQ_1", "inquiryLegalQ_2",
  "inspectResultText", "reportBodyText", "closeDecisionText", "totalAmountNum"
];
for (const key of expectedKeys) {
  assert.equal(typeof built.placeholders[key], "string", "占位符必须为字符串: " + key);
  assert.equal(/^(undefined|null|NaN)$/.test(built.placeholders[key]), false, "占位符不得为非法值: " + key);
}

console.log("PASS test-case-doc-builder.cjs: 精度一致、时间链、onSite/offSite 映射、车牌拆分与全量占位符校验通过");
