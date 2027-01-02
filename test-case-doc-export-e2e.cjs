/**
 * 路产赔（补）偿 7 份文书离线导出引擎（js/case-doc-exporter.js）端到端测试。
 * 使用全虚构脱敏数据（含 &、<、> 特殊字符与 0.478125 未取整小数）+ 4 张最小合法 JPEG 字节。
 */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

global.window = global;
require(path.join(__dirname, "lib", "pizzip.min.js"));
const PizZip = global.window.PizZip;
const createInjector = require(path.join(__dirname, "js", "docx-photo-injector.js"));
const DocxPhotoInjector = createInjector(PizZip);

const builder = require(path.join(__dirname, "js", "case-doc-builder.js"));
const exporter = require(path.join(__dirname, "js", "case-doc-exporter.js"));

// 0. 静态红线检查
const exporterSrc = fs.readFileSync(path.join(__dirname, "js", "case-doc-exporter.js"), "utf8");
assert.equal(exporterSrc.includes("(?<!") || exporterSrc.includes("(?<="), false, "禁止使用正则后行断言");

// 1. 加载 7 份真实模板字节
const tplDir = path.join(__dirname, "assets", "templates");
const templates = {};
for (const meta of exporter.TEMPLATE_FILES) {
  templates[meta.name] = fs.readFileSync(path.join(tplDir, meta.name));
}

// 2. 构造全脱敏模拟案件（含 &、<、> 与 0.478125 未取整小数）
const input = builder.adaptCompensationRecordToDocInput(
  {
    plateNo: "粤A00001（粤A0001挂）",
    vehicleType: "重型半挂牵引车",
    direction: "往甲方向",
    stake: "K100+200",
    vehicleSceneStatus: "onSite",
    vehicleScenePos: "停在应急车道<内侧>",
    items: [
      { name: "波形护栏板 & 立柱", unit: "m³", qty: "0.478125", price: "1000", standard: "1998", remark: "A<B>C" },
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
    driverName: "当事人甲&乙",
    companyName: "示例物流<测试>有限公司",
    legalRep: "法人丙",
    photoRemark: "含特殊字符 & < > 测试",
    officer1: { name: "执法员甲" },
    officer2: { name: "执法员乙" }
  }
);
const built = builder.buildCaseDocData(input, { squadFullName: "示例高速路政中队" });
assert.equal(built.validation.valid, true);

// 3. 构造 4 张最小合法 JPEG 字节（SOI FF D8 FF E0 ... EOI FF D9）
const tinyJpeg = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
]);
const photos = [
  { bytes: tinyJpeg },
  { bytes: tinyJpeg },
  { bytes: tinyJpeg },
  { bytes: tinyJpeg }
];

// 4. 整包导出 .zip 并立即解压校验
const result = exporter.exportCaseDocBundle({
  placeholders: built.placeholders,
  templates,
  photos,
  deps: { PizZip, DocxPhotoInjector }
});
assert.ok(Buffer.isBuffer(result.buffer), "Node 环境应返回 Buffer");
assert.equal(result.files.length, 7, "应包含全部 7 份文书");

const outZip = new PizZip(result.buffer);
const outNames = Object.keys(outZip.files).sort();
assert.equal(outNames.length, 7, "zip 解压应包含 7 个文件");

// 校验 2 份静态目录表字节完全一致
for (const staticName of ["副卷卷内目录.xlsx", "正卷卷内目录.xlsx"]) {
  const actual = outZip.file(staticName).asUint8Array();
  const expected = templates[staticName];
  assert.equal(actual.length, expected.length, staticName + " 字节长度不一致");
  assert.equal(Buffer.compare(Buffer.from(actual), expected), 0, staticName + " 字节内容被意外修改");
}

// 校验 4 份动态 .xlsx：无残留 {...}、特殊字符已转义、保留 0.478125
for (const xlsxName of ["文书勘验笔录.xlsx", "文书询问笔录.xlsx", "结案报告.xlsx", "调查报告.xlsx"]) {
  const subZip = new PizZip(outZip.file(xlsxName).asUint8Array());
  const parts = [];
  if (subZip.file("xl/sharedStrings.xml")) parts.push(subZip.file("xl/sharedStrings.xml").asText());
  Object.keys(subZip.files).forEach((n) => {
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(n)) parts.push(subZip.file(n).asText());
  });
  const combinedXml = parts.join("\n");
  const plainText = combinedXml.replace(/<[^>]+>/g, "");
  const leftover = plainText.match(/\{[^{}]+\}/g) || [];
  assert.equal(leftover.length, 0, xlsxName + " 存在未替换占位符: " + JSON.stringify(leftover));

  // 确认未出现裸 &（所有 & 都必须是合法 XML 实体）
  const badAmp = combinedXml.match(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/g) || [];
  assert.equal(badAmp.length, 0, xlsxName + " 存在未转义的裸 & 字符");

  if (xlsxName === "文书勘验笔录.xlsx" || xlsxName === "结案报告.xlsx" || xlsxName === "调查报告.xlsx") {
    assert.ok(combinedXml.includes("0.478125"), xlsxName + " 应保留未取整小数 0.478125");
    assert.ok(combinedXml.includes("&amp;"), xlsxName + " 应包含转义后的 &amp;");
    assert.ok(combinedXml.includes("&lt;") && combinedXml.includes("&gt;"), xlsxName + " 应包含转义后的 &lt; / &gt;");
  }
}

// 校验 1 份 .docx：无残留 {...}、特殊字符正确转义、4 张图片已注入
const outDocxZip = new PizZip(outZip.file("现场照片张贴表模板.docx").asUint8Array());
const docXml = outDocxZip.file("word/document.xml").asText();
const docPlain = docXml.replace(/<[^>]+>/g, "");
const docLeftover = docPlain.match(/\{[^{}]+\}/g) || [];
assert.equal(docLeftover.length, 0, "docx 存在未替换占位符: " + JSON.stringify(docLeftover));
assert.ok(docXml.includes("&amp;") && docXml.includes("&lt;") && docXml.includes("&gt;"), "docx 应包含正确转义的特殊字符");

const mediaFiles = Object.keys(outDocxZip.files).filter((n) => n.startsWith("word/media/"));
assert.equal(mediaFiles.length, 4, "docx 应注入 4 张现场照片");
assert.ok(docXml.includes('cx="3420000"'), "docx 照片宽度必须锁定为 3420000 EMU (9.50 cm)");
assert.ok(docXml.includes('cy="5259600"'), "docx 照片高度必须锁定为 5259600 EMU (14.61 cm)");

console.log("PASS test-case-doc-export-e2e.cjs: 7 份文书整包导出、XML 转义、0.478125 精度、2 份静态目录无损保留与 4 图注入全部通过");
