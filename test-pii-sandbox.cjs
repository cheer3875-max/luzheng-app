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
let writes = 0;
const notices = [];
const mockWindow = {
  LuzhengApp: {
    UI: { showToast: message => notices.push(message) },
    getPiiWhitelistPlates: () => ["粤H·D7966"],
    isSilentSandbox: function () {
      return sandboxFlag;
    }
  },
  localStorage: {
    getItem: function (k) { return store.has(k) ? store.get(k) : null; },
    setItem: function (k, v) { writes++; store.set(k, String(v)); },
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

// 3. 静默模式下拦截敏感录入，普通记录与原有隐藏记录合并保存。
const guard = mockWindow.LuzhengApp.PiiGuard;
const { detectSensitivePii } = require("./js/storage.js");
const historyIssue = { id: "history-i", description: "占位联系电话 13800000000", updatedAt: 123 };
const historyComp = { id: "history-c", partyName: "人员A", plateNo: "粤A00001", totalAmount: 9999 };
assert.equal(Storage.saveData({ issues: [historyIssue], compensations: [historyComp], lastCompensationPlate: "粤A00001" }), true);
const rawKey = "luzheng_workbench_data_v1";
const historyBytes = store.get(rawKey);
sandboxFlag = true;
for (const payload of [
  { description: "涉事车辆 粤A00001" }, { note: "外部车辆 粤AD12345" },
  { content: "联系 13800000000" }, { title: "证件 11000020000101001x" },
  { partyName: "人员B" }, { plateNo: "待核实车牌" }, { idDocIds: ["demo-photo"] },
  { details: [{ platePhotoId: "demo-photo" }] }
]) {
  const before = writes;
  assert.equal(detectSensitivePii(payload).hasPii, true, JSON.stringify(payload));
  assert.equal(Storage.saveData({ issues: [{ id: "new", ...payload }] }), false);
  assert.equal(writes, before, "敏感录入不得调用 setItem");
  assert.equal(store.get(rawKey), historyBytes);
}
assert.ok(notices.length && notices.every(message => !message.includes("沙箱")));
const event = { id: "event", description: "路面散落物已清理" };
const repair = { id: "repair", description: "报修，护栏松动", repairHandler: "人员C" };
const construction = { id: "site", title: "施工占道复核" };
const comp = { id: "ordinary-comp", note: "护栏恢复", totalAmount: 200 };
assert.equal(Storage.saveData({ issues: [event, repair], compensations: [comp], constructionSites: [construction] }), true);
const persisted = JSON.parse(store.get(rawKey));
assert.deepEqual(Array.from(guard.filterVisibleRecords(persisted.issues)), [event, repair]);
assert.deepEqual(Array.from(guard.filterVisibleRecords(persisted.constructionSites)), [construction]);
assert.deepEqual(Array.from(guard.filterVisibleRecords(persisted.compensations)), [comp]);
assert.equal(persisted.lastCompensationPlate, "粤A00001");
assert.deepEqual(persisted.issues.find(item => item.id === historyIssue.id), historyIssue);
assert.deepEqual(persisted.compensations.find(item => item.id === historyComp.id), historyComp);
const normalized = Storage.loadData();
assert.equal(Storage.saveData(normalized), true, "渲染数据归一化后仍可保存普通记录");
for (const plateNo of ["粤H·D7966", "粤HD7966", "粤 h•d79-66"]) {
  assert.equal(detectSensitivePii({ plateNo, note: "巡查车辆 " + plateNo }, ["粤 h-d7966"]).hasPii, false);
  assert.equal(Storage.saveShiftDraft({ vehicles: [{ plateNo }], note: "巡查车辆 " + plateNo }), true);
}
const blockedDraftWrites = writes;
assert.equal(Storage.saveShiftDraft({ note: "联系 13800000000" }), false);
assert.equal(writes, blockedDraftWrites);
const customDbSrc = fs.readFileSync(path.join(__dirname, "js", "data", "custom-db.js"), "utf8");
vm.runInNewContext(customDbSrc, mockWindow, { filename: "js/data/custom-db.js" });
const db = mockWindow.LuzhengApp.CustomDB;
const patrol = { id: "test-run", plateNo: "粤h • d7966", entries: [{ entryId: "e-a", name: "站点A", note: "巡查正常" }] };
assert.ok(db.savePatrolRouteRun(patrol), "白名单车辆可用于巡查记录");
const beforeBlockedPatrol = writes;
assert.equal(db.savePatrolRouteRun({ ...patrol, entries: [{ ...patrol.entries[0], note: "联系 13800000000" }] }), null);
assert.equal(writes, beforeBlockedPatrol);
assert.equal(db.getPatrolRouteRuns().find(run => run.id === patrol.id).entries[0].note, "巡查正常");
sandboxFlag = false;
const afterFullMode = JSON.parse(store.get(rawKey));
assert.deepEqual(guard.filterVisibleRecords(afterFullMode.issues).find(item => item.id === historyIssue.id), historyIssue);
assert.deepEqual(guard.filterVisibleRecords(afterFullMode.compensations).find(item => item.id === historyComp.id), historyComp);
const fullModeIssue = { id: "full-mode", description: "占位车辆粤A00001，联系13800000000" };
assert.equal(Storage.saveData({ ...afterFullMode, issues: [...afterFullMode.issues, fullModeIssue] }), true);
assert.deepEqual(guard.filterVisibleRecords(JSON.parse(store.get(rawKey)).issues).at(-1), fullModeIssue);

// 4. 校验 js/app.js 解锁键已改为 localStorage 持久保持
const appSrc = fs.readFileSync(path.join(__dirname, "js", "app.js"), "utf8");
assert.equal(appSrc.includes("sessionStorage.getItem(FULL_MODE_SESSION_KEY)"), false, "不应再使用 sessionStorage 读取解锁键");
assert.ok(appSrc.includes("localStorage.getItem(FULL_MODE_SESSION_KEY)"), "应使用 localStorage 读取解锁键");
assert.ok(appSrc.includes("localStorage.setItem(FULL_MODE_SESSION_KEY, \"1\")"), "应使用 localStorage 写入解锁键");
assert.ok(appSrc.includes("localStorage.removeItem(FULL_MODE_SESSION_KEY)"), "应使用 localStorage 移除解锁键");

console.log("PASS test-pii-sandbox.cjs: 73h超期、1h已结案、12h未结案、幂等、报修放行、敏感信息拦截、历史零丢失、白名单归一化和完整模式放行均通过");
