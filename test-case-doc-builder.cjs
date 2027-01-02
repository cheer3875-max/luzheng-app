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
assert.match(built.placeholders.inquiryLocation, /往甲方向 K100\+100/);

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
