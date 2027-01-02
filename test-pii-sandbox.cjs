/**
 * 静默沙箱与 3天/结案自动消去敏感信息（purgeExpiredCasePII）定向单测。
 * 夹具全部使用虚构脱敏占位数据，零真实姓名/站名/案号。
 */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// 轻量 mock 浏览器环境加载 js/storage.js
const store = new Map();
let sandboxFlag = false;
const mockWindow = {
  LuzhengApp: {
    isSilentSandbox: function () {
      return sandboxFlag;
    }
  },
  localStorage: {
    getItem: function (k) { return store.has(k) ? store.get(k) : null; },
    setItem: function (k, v) { store.set(k, String(v)); },
    removeItem: function (k) { store.delete(k); }
  },
  console: console
};
mockWindow.window = mockWindow;
mockWindow.globalThis = mockWindow;

const storageSrc = fs.readFileSync(path.join(__dirname, "js", "storage.js"), "utf8");
assert.equal(storageSrc.includes("(?<!") || storageSrc.includes("(?<="), false, "禁止使用正则后行断言");
vm.runInNewContext(storageSrc, mockWindow, { filename: "js/storage.js" });

const Storage = mockWindow.LuzhengApp.Storage;
assert.equal(typeof Storage.purgeExpiredCasePII, "function", "应导出 purgeExpiredCasePII");

const now = Date.UTC(2027, 0, 10, 12, 0, 0);
const h73Ago = now - 73 * 3600 * 1000;
const h1Ago = now - 1 * 3600 * 1000;
const h12Ago = now - 12 * 3600 * 1000;

const sampleData = {
  version: 1,
  lastCompensationPlate: "粤A00001",
  compensations: [
    {
      id: "comp_73h",
      shiftDate: "2027-01-07",
      shiftKey: "morning",
      createdAt: h73Ago,
      updatedAt: h73Ago,
      claimStatus: "待索赔",
      isInsurance: true,
      insuranceSettled: false,
      incidentTime: "2027年01月07日11时00分",
      direction: "往甲方向",
      stake: "K100+100",
      vehicleType: "小型轿车",
      partyName: "张三",
      partyGender: "男",
      partyAge: "36",
      partyPhone: "13800138000",
      partyIdNo: "440000199001010000",
      partyAddress: "某某省某某市某某路1号",
      postcode: "510000",
      ownerName: "张三",
      ownerAddress: "某某省某某市某某路1号",
      companyName: "某某运输有限公司",
      legalRep: "李四",
      plateNo: "粤A00001",
      trailerPlateNo: "粤A0001挂",
      customInspectResultText: "当事人张三驾驶粤A00001...",
      note: "手填电话13800138000",
      idDocIds: ["img_1"],
      licenseDocIds: ["img_2"],
      items: [{ name: "波形护栏板", unit: "米", qty: 2, unitPrice: 1000, subtotal: 2000 }],
      rawTotal: 2000,
      adjustAmount: 400,
      totalAmount: 2400
    },
    {
      id: "comp_1h_closed",
      shiftDate: "2027-01-10",
      shiftKey: "morning",
      createdAt: h1Ago,
      updatedAt: h1Ago,
      claimStatus: "已赔付结案",
      isInsurance: false,
      incidentTime: "2027年01月10日11时00分",
      direction: "往乙方向",
      stake: "K100+200",
      vehicleType: "重型半挂牵引车",
      partyName: "李四",
      partyPhone: "13800138000",
      plateNo: "粤A00002",
      customInspectResultText: "李四事故正文",
      note: "备注含粤A00002",
      items: [{ name: "防眩板", unit: "块", qty: 1, unitPrice: 500, subtotal: 500 }],
      totalAmount: 500
    },
    {
      id: "comp_12h_open",
      shiftDate: "2027-01-10",
      shiftKey: "night",
      createdAt: h12Ago,
      updatedAt: h12Ago,
      claimStatus: "待索赔",
      partyName: "张三",
      plateNo: "粤A00003",
      note: "保留备注",
      items: [{ name: "立柱", unit: "根", qty: 1, unitPrice: 300, subtotal: 300 }],
      totalAmount: 300
    }
  ],
  issues: [
    {
      id: "issue_acc_73h",
      category: "事故",
      status: "跟进中",
      createdAt: h73Ago,
      partyName: "张三",
      plateNo: "粤A00001",
      phone: "13800138000",
      note: "手填车牌粤A00001",
      description: "事故现场常规记录"
    },
    {
      id: "issue_repair_73h",
      category: "报修缺陷",
      status: "已闭环",
      createdAt: h73Ago,
      description: "护栏螺栓松动已修复",
      note: "养护班组已完成"
    }
  ]
};

// 1. 首次自动消去
const res1 = Storage.purgeExpiredCasePII(sampleData, now);
assert.equal(res1.changed, true);
assert.deepEqual(Array.from(res1.purgedCompIds), ["comp_73h", "comp_1h_closed"]);
assert.deepEqual(Array.from(res1.purgedIssueIds), ["issue_acc_73h"]);

// 73h 超期记录断言
const c73 = res1.data.compensations.find((x) => x.id === "comp_73h");
assert.equal(c73.piiPurgedAt, now);
for (const k of ["partyName", "partyGender", "partyAge", "partyPhone", "partyIdNo", "partyAddress", "postcode", "ownerName", "ownerAddress", "companyName", "legalRep", "plateNo", "trailerPlateNo", "customInspectResultText", "note"]) {
  assert.equal(c73[k], "", "应清空字段: " + k);
}
assert.deepEqual(Array.from(c73.idDocIds), []);
assert.deepEqual(Array.from(c73.licenseDocIds), []);
// 保留业务字段
assert.equal(c73.incidentTime, "2027年01月07日11时00分");
assert.equal(c73.direction, "往甲方向");
assert.equal(c73.stake, "K100+100");
assert.equal(c73.vehicleType, "小型轿车");
assert.equal(c73.items.length, 1);
assert.equal(c73.totalAmount, 2400);
assert.equal(c73.isInsurance, true);
assert.equal(res1.data.lastCompensationPlate, "");

// 1h 已结案断言
const c1 = res1.data.compensations.find((x) => x.id === "comp_1h_closed");
assert.equal(c1.piiPurgedAt, now);
assert.equal(c1.partyName, "");
assert.equal(c1.plateNo, "");
assert.equal(c1.note, "");
assert.equal(c1.totalAmount, 500);

// 12h 未结案断言（原样保留）
const c12 = res1.data.compensations.find((x) => x.id === "comp_12h_open");
assert.equal(Boolean(c12.piiPurgedAt), false);
assert.equal(c12.partyName, "张三");
assert.equal(c12.plateNo, "粤A00003");
assert.equal(c12.note, "保留备注");

// 普通报修事件不得被误清空
const rep = res1.data.issues.find((x) => x.id === "issue_repair_73h");
assert.equal(Boolean(rep.piiPurgedAt), false);
assert.equal(rep.description, "护栏螺栓松动已修复");
assert.equal(rep.note, "养护班组已完成");

// 2. 幂等断言
const res2 = Storage.purgeExpiredCasePII(res1.data, now + 1000);
assert.equal(res2.changed, false);
assert.deepEqual(Array.from(res2.purgedCompIds), []);
assert.deepEqual(Array.from(res2.purgedIssueIds), []);

// 3. 沙箱态 saveData 定向字段级拦截断言
sandboxFlag = false;
Storage.saveData({
  version: 1,
  issues: [{ id: "real_i1", description: "真实事故" }],
  compensations: [{ id: "real_c1", totalAmount: 9999 }],
  lastCompensationPlate: "粤A88888",
  priceMemory: [{ name: "护栏" }]
});

sandboxFlag = true;
Storage.saveData({
  version: 1,
  issues: [{ id: "fake_i1", description: "沙箱假事件" }],
  compensations: [{ id: "fake_c1", totalAmount: 1 }],
  lastCompensationPlate: "粤A00001",
  priceMemory: [{ name: "护栏" }, { name: "防眩板" }]
});

const persistedAfter = JSON.parse(store.get("luzheng_workbench_data_v1"));
assert.equal(persistedAfter.issues[0].id, "real_i1", "沙箱态不得覆盖真实 issues");
assert.equal(persistedAfter.compensations[0].id, "real_c1", "沙箱态不得覆盖真实 compensations");
assert.equal(persistedAfter.lastCompensationPlate, "粤A88888", "沙箱态不得覆盖真实 lastCompensationPlate");
assert.equal(persistedAfter.priceMemory.length, 2, "沙箱态允许内部非涉事数据正常落盘");

// 4. 校验 js/app.js 解锁键已改为 localStorage 持久保持
const appSrc = fs.readFileSync(path.join(__dirname, "js", "app.js"), "utf8");
assert.equal(appSrc.includes("sessionStorage.getItem(FULL_MODE_SESSION_KEY)"), false, "不应再使用 sessionStorage 读取解锁键");
assert.ok(appSrc.includes("localStorage.getItem(FULL_MODE_SESSION_KEY)"), "应使用 localStorage 读取解锁键");
assert.ok(appSrc.includes("localStorage.setItem(FULL_MODE_SESSION_KEY, \"1\")"), "应使用 localStorage 写入解锁键");
assert.ok(appSrc.includes("localStorage.removeItem(FULL_MODE_SESSION_KEY)"), "应使用 localStorage 移除解锁键");

console.log("PASS test-pii-sandbox.cjs: 73h超期、1h已结案、12h未结案、幂等、报修豁免与沙箱字段级拦截全部通过");
