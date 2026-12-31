/**
 * 通用离线 Excel / CSV 施工计划智能分析与导入引擎（App.ConstructionExcelImport）
 * - 零硬编码原则：核心解析、方向反推、5 态管段归属、去重与回滚模块内严禁硬编码任何地名、桩号边界、方向文案、中队名或班制。
 * - 100% 离线可用：纯浏览器端解析 .csv（UTF-8 / BOM / GBK / GB18030）、.xlsx（ZIP + 原生 DecompressionStream）、.xls（XML/HTML 表兼容）与预解析工作簿对象。
 * - 安全与隔离：剥离 HTML 标签与危险控制字符、绝不执行公式、导出转义公式注入、批次级 importBatchId 一键回滚、表头映射记忆按 projectId + headerFingerprint 隔离。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var PROFILES_KEY = "luzheng_excel_import_profiles_v1";
  var BATCHES_KEY = "luzheng_construction_import_batches_v1";
  var SOFT_ROW_LIMIT = 500;
  var SUMMARY_SKIP_RE = /^(合计|总计|小计|制表人?|审核人?|填表人?|备注说明|说明|注[:：]|单位[:：]|日期[:：])/;
  var SUMMARY_SHEET_RE = /^(汇总|统计|说明|目录|封面|summary|readme|index)$/i;

  var GENERIC_HEADER_DICT = {
    lineCode: ["line", "linecode", "线路", "路线", "高速", "路段编号"],
    stakeStart: ["startstake", "起始桩号", "起点桩号", "开始桩号", "起桩号"],
    stakeEnd: ["endstake", "结束桩号", "终点桩号", "终止桩号", "止桩号"],
    stake: ["stake", "桩号", "起止桩号", "施工桩号", "作业桩号", "施工区域", "施工区间", "作业区域", "作业路段", "地点", "位置", "区间"],
    direction: ["direction", "方向", "行车方向", "上下行", "幅别"],
    title: ["title", "content", "施工内容", "作业内容", "施工项目", "项目名称", "工程名称", "内容"],
    laneClosure: ["lanes", "lanec", "占用车道", "封闭车道", "围蔽车道", "占用路面情况", "占用路面", "交通组织", "占道情况", "车道"],
    dateStart: ["startdate", "开始日期", "起始日期", "施工日期"],
    dateEnd: ["enddate", "结束日期", "终止日期", "完工日期"],
    time: ["schedule", "time", "施工时间", "作业时间段", "作业时间", "计划时间", "起止时间", "时间"],
    unit: ["contractor", "unit", "施工单位（标段）", "施工单位", "作业单位", "养护单位", "标段", "单位"],
    owner: ["owner", "contact", "施工现场负责人及联系方式", "现场负责人及联系方式", "施工现场负责人", "负责人", "安全员", "联系人", "联系方式", "电话"],
    status: ["status", "状态", "施工状态", "当前状态", "进度", "阶段"]
  };

  // ==================== 安全清洗与防注入 ====================

  function sanitizeCellText(val) {
    if (val === null || val === undefined) return "";
    var s = String(val);
    // 剥离 HTML 标签（防 XSS）与危险控制字符（保留换行与常规标点）
    s = s.replace(/<script[\s\S]*?<\/script>/gi, "");
    s = s.replace(/<style[\s\S]*?<\/style>/gi, "");
    s = s.replace(/<[^>]*>/g, "");
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    return s.trim();
  }

  /**
   * 二次导出 CSV/Excel 时的公式注入防护（跳过纯数值与合法电话）。
   */
  function escapeFormulaForExport(val) {
    var s = sanitizeCellText(val);
    if (!s) return "";
    if (/^[+-]?\d+(\.\d+)?$/.test(s)) return s;
    if (/^\+?\d[\d\s\-()]{6,18}$/.test(s)) return s;
    if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
    return s;
  }

  function simpleHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function getConfig(projectConfig) {
    if (projectConfig && typeof projectConfig === "object") return projectConfig;
    if (App.ProjectConfig && App.ProjectConfig.DEFAULT_PROJECT_CONFIG) return App.ProjectConfig.DEFAULT_PROJECT_CONFIG;
    return { orgId: "org_default", projectId: "proj_default", timezoneOffset: "+08:00", stakeFormat: {}, lines: [], squads: [] };
  }

  // ==================== CSV / XLSX / XLS 离线解码 ====================

  function decodeCsvBytes(uint8) {
    // UTF-8 BOM
    if (uint8.length >= 3 && uint8[0] === 0xEF && uint8[1] === 0xBB && uint8[2] === 0xBF) {
      return new TextDecoder("utf-8").decode(uint8.subarray(3));
    }
    try {
      var utf8Txt = new TextDecoder("utf-8", { fatal: true }).decode(uint8);
      return utf8Txt;
    } catch (_) {
      try {
        return new TextDecoder("gb18030").decode(uint8);
      } catch (_2) {
        try { return new TextDecoder("gbk").decode(uint8); } catch (_3) {
          return new TextDecoder("utf-8").decode(uint8);
        }
      }
    }
  }

  function parseCsvRows(text) {
    var rows = [];
    var row = [];
    var cur = "";
    var inQuotes = false;
    var s = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cur += '"'; i += 1; }
          else { inQuotes = false; }
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { row.push(cur); cur = ""; }
        else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
        else { cur += ch; }
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur);
      rows.push(row);
    }
    return rows;
  }

  function colLettersToIndex(letters) {
    var idx = 0;
    var s = String(letters || "").toUpperCase();
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code < 65 || code > 90) break;
      idx = idx * 26 + (code - 64);
    }
    return idx - 1;
  }

  function parseCellRef(ref) {
    var m = String(ref || "").match(/^([A-Za-z]+)(\d+)$/);
    if (!m) return null;
    return { c: colLettersToIndex(m[1]), r: parseInt(m[2], 10) - 1 };
  }

  function xmlUnescape(str) {
    return String(str || "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&amp;/g, "&");
  }

  async function unzipEntries(arrayBuffer) {
    var view = new DataView(arrayBuffer);
    var u8 = new Uint8Array(arrayBuffer);
    var files = {};
    // Locate EOCD
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("无效的 XLSX/ZIP 文件结构");
    var totalEntries = view.getUint16(eocd + 10, true);
    var cdOffset = view.getUint32(eocd + 16, true);
    var pos = cdOffset;
    var dec = new TextDecoder("utf-8");
    for (var e = 0; e < totalEntries; e++) {
      if (pos + 46 > u8.length || view.getUint32(pos, true) !== 0x02014b50) break;
      var method = view.getUint16(pos + 10, true);
      var compSize = view.getUint32(pos + 20, true);
      var nameLen = view.getUint16(pos + 28, true);
      var extraLen = view.getUint16(pos + 30, true);
      var commentLen = view.getUint16(pos + 32, true);
      var localOffset = view.getUint32(pos + 42, true);
      var name = dec.decode(u8.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;
      if (localOffset + 30 > u8.length || view.getUint32(localOffset, true) !== 0x04034b50) continue;
      var lNameLen = view.getUint16(localOffset + 26, true);
      var lExtraLen = view.getUint16(localOffset + 28, true);
      var dataStart = localOffset + 30 + lNameLen + lExtraLen;
      var compSlice = u8.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        files[name] = compSlice;
      } else if (method === 8 && typeof global.DecompressionStream === "function") {
        var ds = new global.DecompressionStream("deflate-raw");
        var writer = ds.writable.getWriter();
        writer.write(compSlice);
        writer.close();
        var buf = await new Response(ds.readable).arrayBuffer();
        files[name] = new Uint8Array(buf);
      }
    }
    return files;
  }

  function parseXlsxXmlSheet(xmlText, sharedStrings) {
    var rows = [];
    var merges = [];
    var mergeRe = /<mergeCell[^>]*ref="([^"]+)"/g;
    var mm;
    while ((mm = mergeRe.exec(xmlText)) !== null) {
      var parts = mm[1].split(":");
      if (parts.length === 2) {
        var sRef = parseCellRef(parts[0]);
        var eRef = parseCellRef(parts[1]);
        if (sRef && eRef) merges.push({ s: sRef, e: eRef });
      }
    }
    var rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    var rm;
    while ((rm = rowRe.exec(xmlText)) !== null) {
      var rowContent = rm[1];
      var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      var cm;
      var rArr = [];
      var rIdx = rows.length;
      while ((cm = cellRe.exec(rowContent)) !== null) {
        var attrs = cm[1] || "";
        var inner = cm[2] || "";
        var refM = attrs.match(/\br="([A-Za-z]+\d+)"/);
        var parsedRef = refM ? parseCellRef(refM[1]) : null;
        if (parsedRef) rIdx = parsedRef.r;
        var cIdx = parsedRef ? parsedRef.c : rArr.length;
        var tM = attrs.match(/\bt="([^"]+)"/);
        var cType = tM ? tM[1] : "";
        var val = "";
        if (cType === "inlineStr") {
          var tParts = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
          val = tParts.map(function (tp) { return xmlUnescape(tp.replace(/<[^>]*>/g, "")); }).join("");
        } else if (cType === "s") {
          var vM = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          var sIdx = vM ? parseInt(vM[1], 10) : -1;
          val = (sIdx >= 0 && sharedStrings[sIdx] !== undefined) ? sharedStrings[sIdx] : "";
        } else if (cType === "str") {
          var vMs = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          val = vMs ? xmlUnescape(vMs[1]) : "";
        } else {
          var vMn = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          val = vMn ? xmlUnescape(vMn[1]) : "";
        }
        rArr[cIdx] = sanitizeCellText(val);
      }
      rows[rIdx] = rArr;
    }
    for (var ri = 0; ri < rows.length; ri++) {
      if (!rows[ri]) rows[ri] = [];
    }
    return { rows: rows, merges: merges };
  }

  /**
   * 安全读取工作簿（.xlsx / .xls / .csv），保留 date1904 标记与软上限提示。
   * @param {ArrayBuffer|Uint8Array|string} input
   * @param {string} fileName
   * @param {object} [options]
   */
  async function readWorkbookSafely(input, fileName, options) {
    var o = options || {};
    var nameLower = String(fileName || "").toLowerCase();
    var u8 = typeof input === "string"
      ? new TextEncoder().encode(input)
      : (input instanceof Uint8Array ? input : new Uint8Array(input || 0));

    // CSV 路径（自动 UTF-8 / BOM / GBK / GB18030）
    if (nameLower.endsWith(".csv") || nameLower.endsWith(".tsv") || typeof input === "string") {
      var csvText = typeof input === "string" ? input : decodeCsvBytes(u8);
      var csvRows = nameLower.endsWith(".tsv")
        ? csvText.replace(/\r\n/g, "\n").split("\n").map(function (ln) { return ln.split("\t"); })
        : parseCsvRows(csvText);
      return {
        fileName: String(fileName || "import.csv"),
        date1904: false,
        SheetNames: ["Sheet1"],
        Sheets: { Sheet1: { rows: csvRows, merges: [], hidden: false } },
        rowCountWarning: csvRows.length > (o.softRowLimit || SOFT_ROW_LIMIT)
      };
    }

    // XLSX (ZIP XML) 路径
    if (u8.length >= 2 && u8[0] === 0x50 && u8[1] === 0x4B) {
      var files = await unzipEntries(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      var dec = new TextDecoder("utf-8");
      var wbXml = files["xl/workbook.xml"] ? dec.decode(files["xl/workbook.xml"]) : "";
      var date1904 = /date1904="(1|true)"/i.test(wbXml);
      var sharedStrings = [];
      if (files["xl/sharedStrings.xml"]) {
        var ssXml = dec.decode(files["xl/sharedStrings.xml"]);
        var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
        var sim;
        while ((sim = siRe.exec(ssXml)) !== null) {
          var tAll = sim[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
          sharedStrings.push(sanitizeCellText(tAll.map(function (t) { return xmlUnescape(t.replace(/<[^>]*>/g, "")); }).join("")));
        }
      }
      var relsMap = {};
      if (files["xl/_rels/workbook.xml.rels"]) {
        var relXml = dec.decode(files["xl/_rels/workbook.xml.rels"]);
        var rRe = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g;
        var rm;
        while ((rm = rRe.exec(relXml)) !== null) {
          var target = rm[2].replace(/^\//, "");
          relsMap[rm[1]] = target.indexOf("xl/") === 0 ? target : ("xl/" + target);
        }
      }
      var sheetNames = [];
      var sheets = {};
      var totalWarn = false;
      var shRe = /<sheet\b([^>]*?)\/>/g;
      var shm;
      var fallbackIdx = 1;
      while ((shm = shRe.exec(wbXml)) !== null) {
        var a = shm[1];
        var nmM = a.match(/\bname="([^"]+)"/);
        var stM = a.match(/\bstate="([^"]+)"/);
        var ridM = a.match(/\br:id="([^"]+)"/);
        var sName = nmM ? xmlUnescape(nmM[1]) : ("Sheet" + fallbackIdx);
        var hidden = Boolean(stM && (stM[1] === "hidden" || stM[1] === "veryHidden"));
        var targetPath = (ridM && relsMap[ridM[1]]) ? relsMap[ridM[1]] : ("xl/worksheets/sheet" + fallbackIdx + ".xml");
        fallbackIdx += 1;
        if (!files[targetPath]) continue;
        var parsed = parseXlsxXmlSheet(dec.decode(files[targetPath]), sharedStrings);
        parsed.hidden = hidden;
        sheetNames.push(sName);
        sheets[sName] = parsed;
        if (parsed.rows.length > (o.softRowLimit || SOFT_ROW_LIMIT)) totalWarn = true;
      }
      return {
        fileName: String(fileName || "import.xlsx"),
        date1904: date1904,
        SheetNames: sheetNames,
        Sheets: sheets,
        rowCountWarning: totalWarn
      };
    }

    // XLS 回退（HTML 表格或文本/CSV 形式）
    var fallbackText = decodeCsvBytes(u8);
    if (/<tr[\s>]/i.test(fallbackText)) {
      var htmlRows = [];
      var trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      var trm;
      while ((trm = trRe.exec(fallbackText)) !== null) {
        var cells = [];
        var tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
        var tdm;
        while ((tdm = tdRe.exec(trm[1])) !== null) {
          cells.push(sanitizeCellText(xmlUnescape(tdm[1])));
        }
        if (cells.length > 0) htmlRows.push(cells);
      }
      return {
        fileName: String(fileName || "import.xls"),
        date1904: false,
        SheetNames: ["Sheet1"],
        Sheets: { Sheet1: { rows: htmlRows, merges: [], hidden: false } },
        rowCountWarning: htmlRows.length > (o.softRowLimit || SOFT_ROW_LIMIT)
      };
    }
    throw new Error("暂不支持旧版二进制 BIFF .xls 文件，请另存为 .xlsx 或 .csv 后重试");
  }

  // ==================== 合并单元格展开、Sheet 择优与表头指纹 ====================

  function expandDataMerges(rawRows, merges, startRowIdx) {
    var rows = (Array.isArray(rawRows) ? rawRows : []).map(function (r) { return Array.isArray(r) ? r.slice() : []; });
    var minR = Math.max(0, Number(startRowIdx) || 0);
    (Array.isArray(merges) ? merges : []).forEach(function (mg) {
      if (!mg || !mg.s || !mg.e) return;
      // 仅展开数据区纵向/局部合并单元格，绝不将顶部标题横幅铺满全表
      if (mg.e.r < minR) return;
      var val = (rows[mg.s.r] && rows[mg.s.r][mg.s.c] !== undefined) ? rows[mg.s.r][mg.s.c] : "";
      for (var r = Math.max(minR, mg.s.r); r <= mg.e.r; r++) {
        if (!rows[r]) rows[r] = [];
        for (var c = mg.s.c; c <= mg.e.c; c++) {
          if (rows[r][c] === undefined || rows[r][c] === "") rows[r][c] = val;
        }
      }
    });
    return rows;
  }

  function buildCombinedHeaderRow(rawRows, merges, headerRowIdx) {
    var base = (rawRows[headerRowIdx] || []).slice();
    var nextRow = rawRows[headerRowIdx + 1];
    var mList = Array.isArray(merges) ? merges : [];
    // 检测纵向合并（如 B3:B4..R3:R4 导致 Row 4 仅为合并延续行 / 审批子项如「交警已同意」）
    var vertHeaderMerges = mList.filter(function (mg) {
      return mg && mg.s && mg.e && mg.s.r <= headerRowIdx && mg.e.r > headerRowIdx && mg.e.c === mg.s.c && (mg.e.r - headerRowIdx) <= 2;
    });
    var maxVertEnd = headerRowIdx;
    vertHeaderMerges.forEach(function (mg) { if (mg.e.r > maxVertEnd) maxVertEnd = mg.e.r; });
    if (vertHeaderMerges.length >= 3 && maxVertEnd > headerRowIdx) {
      return { headerRow: base.map(sanitizeCellText), dataStartRowIndex: maxVertEnd + 1, isDoubleHeader: true };
    }

    var subMerges = mList.filter(function (mg) {
      return mg && mg.s && mg.e && mg.s.r === headerRowIdx && mg.e.r === headerRowIdx && (mg.e.c - mg.s.c) >= 1 && (mg.e.c - mg.s.c) <= 4;
    });
    if (subMerges.length > 0 && Array.isArray(nextRow)) {
      var hasShortSub = subMerges.some(function (mg) {
        for (var c = mg.s.c; c <= mg.e.c; c++) {
          var sv = sanitizeCellText(nextRow[c]);
          if (sv && sv.length <= 12 && !/[kK]\s*\d+\s*\+\s*\d+/.test(sv)) return true;
        }
        return false;
      });
      if (hasShortSub) {
        var maxLen = Math.max(base.length, nextRow.length);
        var combined = [];
        for (var ci = 0; ci < maxLen; ci++) {
          var pVal = sanitizeCellText(base[ci]);
          if (!pVal) {
            var hitMg = subMerges.find(function (mg) { return ci >= mg.s.c && ci <= mg.e.c; });
            if (hitMg) pVal = sanitizeCellText(base[hitMg.s.c]);
          }
          var sVal = sanitizeCellText(nextRow[ci]);
          if (pVal && sVal && pVal !== sVal) combined[ci] = pVal + "-" + sVal;
          else combined[ci] = sVal || pVal || "";
        }
        return { headerRow: combined, dataStartRowIndex: headerRowIdx + 2, isDoubleHeader: true };
      }
    }
    return { headerRow: base.map(sanitizeCellText), dataStartRowIndex: headerRowIdx + 1, isDoubleHeader: false };
  }

  function scoreHeaderCandidate(cells, rawRows, rowIdx, maxColSpan, effectiveCols, projectConfig) {
    var cleanCells = (Array.isArray(cells) ? cells : []).map(sanitizeCellText);
    var nonEmpty = cleanCells.filter(Boolean);
    if (nonEmpty.length === 0) return -100;
    // 排除大跨度标题/填报说明横幅
    if (maxColSpan >= Math.max(3, Math.ceil(effectiveCols * 0.5))) return -100;
    var avgLen = nonEmpty.reduce(function (acc, s) { return acc + s.length; }, 0) / nonEmpty.length;
    if (avgLen > 16) return -50;

    var mapped = mapColumns(cleanCells, projectConfig, null);
    var coreFields = { stake: 3, stakeStart: 2.5, title: 3, direction: 2.5, time: 2.5, dateStart: 2, laneClosure: 2.5 };
    var score = 0;
    Object.keys(mapped).forEach(function (f) {
      score += coreFields[f] || 1.5;
    });
    if (Object.keys(mapped).length === 0) return -20;

    // 惩罚含超长说明句的单元格
    var longExplainCnt = nonEmpty.filter(function (s) { return s.length > 24 || (s.length > 16 && /[（(]/.test(s)); }).length;
    score -= longExplainCnt * 4;

    // 前瞻校验（Lookahead）：下方 1-5 行若出现桩号或日期/时间数据行，大幅加分
    var lookLimit = Math.min(rawRows.length, rowIdx + 6);
    var hasDataBelow = false;
    for (var lr = rowIdx + 1; lr < lookLimit; lr++) {
      var lineJoined = (rawRows[lr] || []).map(sanitizeCellText).join(" ");
      if (/K\d+\+\d+/i.test(lineJoined) || /\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}|\d{1,2}:\d{2}/.test(lineJoined)) {
        hasDataBelow = true;
        break;
      }
    }
    if (hasDataBelow) score += 5;
    return score;
  }

  function buildHeaderFingerprint(headerRow) {
    var norm = (Array.isArray(headerRow) ? headerRow : [])
      .map(function (c) { return sanitizeCellText(c).replace(/\s+/g, "").toLowerCase(); })
      .filter(Boolean)
      .sort()
      .join("|");
    return "hf_" + simpleHash(norm);
  }

  /**
   * 在 !merges 横向铺满之前基于原始行与合并跨度评分，跳过横幅/说明行，支持双层表头与人工指定表头行。
   */
  function detectSheetAndHeader(workbook, projectConfig, preferredSheetName, forcedHeaderRowIndex) {
    var names = (workbook && Array.isArray(workbook.SheetNames)) ? workbook.SheetNames : [];
    var candidates = [];
    var best = null;
    names.forEach(function (nm) {
      var sh = workbook.Sheets && workbook.Sheets[nm];
      if (!sh || sh.hidden) return;
      var rawRows = (Array.isArray(sh.rows) ? sh.rows : []).map(function (r) { return Array.isArray(r) ? r.slice() : []; });
      var merges = Array.isArray(sh.merges) ? sh.merges : [];
      var isSummary = SUMMARY_SHEET_RE.test(String(nm).trim());
      var scanLimit = Math.min(15, rawRows.length);
      var effectiveCols = 0;
      var hasRichRowAfter = [];
      for (var r0 = 0; r0 < scanLimit; r0++) {
        var cnt0 = (rawRows[r0] || []).filter(function (c) { return Boolean(sanitizeCellText(c)); }).length;
        if (cnt0 > effectiveCols) effectiveCols = cnt0;
        hasRichRowAfter[r0] = cnt0;
      }
      var bestRowIdx = 0;
      var bestScore = -999;
      if (typeof forcedHeaderRowIndex === "number" && forcedHeaderRowIndex >= 0 && forcedHeaderRowIndex < rawRows.length) {
        bestRowIdx = forcedHeaderRowIndex;
        bestScore = 100;
      } else {
        for (var ri = 0; ri < scanLimit; ri++) {
          var rawCnt = hasRichRowAfter[ri] || 0;
          var laterHas4 = hasRichRowAfter.slice(ri + 1).some(function (n) { return n >= 4; });
          if (rawCnt <= 2 && laterHas4) continue;
          var maxSpan = 1;
          merges.forEach(function (mg) {
            if (mg && mg.s && mg.e && ri >= mg.s.r && ri <= mg.e.r) {
              var sp = mg.e.c - mg.s.c + 1;
              if (sp > maxSpan) maxSpan = sp;
            }
          });
          var comb = buildCombinedHeaderRow(rawRows, merges, ri);
          var sc = scoreHeaderCandidate(comb.headerRow, rawRows, ri, maxSpan, effectiveCols, projectConfig);
          if (sc > bestScore) { bestScore = sc; bestRowIdx = ri; }
        }
      }
      var chosenHeader = buildCombinedHeaderRow(rawRows, merges, bestRowIdx);
      var expandedRows = expandDataMerges(rawRows, merges, chosenHeader.dataStartRowIndex);
      var cand = {
        sheetName: nm,
        rawRows: rawRows,
        rows: expandedRows,
        headerRowIndex: bestRowIdx,
        dataStartRowIndex: chosenHeader.dataStartRowIndex,
        isDoubleHeader: chosenHeader.isDoubleHeader,
        headerRow: chosenHeader.headerRow,
        score: isSummary ? (bestScore - 15) : bestScore,
        isSummary: isSummary,
        headerFingerprint: buildHeaderFingerprint(chosenHeader.headerRow)
      };
      candidates.push(cand);
      if (preferredSheetName && nm === preferredSheetName) {
        best = cand;
      } else if (!preferredSheetName && (!best || cand.score > best.score)) {
        best = cand;
      }
    });
    if (!best && candidates.length > 0) best = candidates[0];
    return {
      selected: best,
      candidates: candidates.map(function (c) { return { sheetName: c.sheetName, score: c.score, isSummary: c.isSummary, rowCount: c.rows.length }; })
    };
  }

  // ==================== 列映射与记忆模板 ====================

  function loadAllHeaderProfiles() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(PROFILES_KEY);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (_) { return {}; }
  }

  function loadHeaderProfile(projectId, headerFingerprint) {
    var all = loadAllHeaderProfiles();
    return all[String(projectId || "default") + "::" + String(headerFingerprint || "")] || null;
  }

  function saveHeaderProfile(projectId, headerFingerprint, columnMap) {
    if (!headerFingerprint || !columnMap) return;
    try {
      var all = loadAllHeaderProfiles();
      all[String(projectId || "default") + "::" + String(headerFingerprint)] = {
        columnMap: Object.assign({}, columnMap),
        updatedAt: Date.now()
      };
      if (global.localStorage) global.localStorage.setItem(PROFILES_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  function mapColumns(headerRow, projectConfig, savedProfile) {
    var cfg = getConfig(projectConfig);
    var aliasObj = cfg.excelHeaderAliases || {};
    var ignored = (Array.isArray(cfg.ignoredHeaderPatterns) ? cfg.ignoredHeaderPatterns : []).map(function (p) { return String(p).toLowerCase(); });
    var colMap = {};
    var usedCols = {};

    // 1. 优先应用用户人工修正记忆
    if (savedProfile && savedProfile.columnMap && typeof savedProfile.columnMap === "object") {
      Object.keys(savedProfile.columnMap).forEach(function (field) {
        var ci = savedProfile.columnMap[field];
        if (typeof ci === "number" && ci >= 0 && ci < (headerRow || []).length) {
          colMap[field] = ci;
          usedCols[ci] = true;
        }
      });
    }

    var fields = Object.keys(GENERIC_HEADER_DICT);
    function matchHeader(cellText, terms, exactOnly) {
      var cleanRaw = sanitizeCellText(cellText).replace(/[\s\n\r\u00A0\u200B\uFEFF]+/g, "").toLowerCase();
      // 去掉括号提示（如「占用路面情况（第xx、xx车道）」「施工单位（标段）」）后一并比对
      var cleanNoParen = cleanRaw.replace(/[（(][^）)]*[）)]/g, "");
      if (!cleanRaw || cleanNoParen.length > 20) return false;
      if (ignored.some(function (pat) { return pat && cleanRaw.indexOf(pat) !== -1; })) return false;
      return terms.some(function (t) {
        var tl = String(t).replace(/[\s\u00A0\u200B\uFEFF]+/g, "").toLowerCase();
        var tlNoParen = tl.replace(/[（(][^）)]*[）)]/g, "");
        if (exactOnly) return cleanRaw === tl || cleanNoParen === tl || (tlNoParen && cleanNoParen === tlNoParen);
        return cleanRaw === tl || cleanRaw.indexOf(tl) !== -1 || (tlNoParen && cleanNoParen.indexOf(tlNoParen) !== -1);
      });
    }

    // 2. 先做精确匹配，再做子串匹配（防止「止桩号」误抢「起止桩号」）；projectConfig 优先于内置通用词典
    [true, false].forEach(function (exactOnly) {
      fields.forEach(function (field) {
        if (colMap[field] !== undefined) return;
        var cfgTerms = Array.isArray(aliasObj[field]) ? aliasObj[field] : [];
        for (var c = 0; c < (headerRow || []).length; c++) {
          if (usedCols[c]) continue;
          if (cfgTerms.length > 0 && matchHeader(headerRow[c], cfgTerms, exactOnly)) {
            colMap[field] = c; usedCols[c] = true; break;
          }
        }
      });
      fields.forEach(function (field) {
        if (colMap[field] !== undefined) return;
        var genTerms = GENERIC_HEADER_DICT[field] || [];
        for (var c = 0; c < (headerRow || []).length; c++) {
          if (usedCols[c]) continue;
          if (matchHeader(headerRow[c], genTerms, exactOnly)) {
            colMap[field] = c; usedCols[c] = true; break;
          }
        }
      });
    });
    return colMap;
  }

  // ==================== 日期、桩号、方向与 5 态归属解析 ====================

  function excelSerialToDateParts(serial, date1904) {
    var num = Number(serial);
    if (!isFinite(num) || num <= 0) return null;
    var baseUtc = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    var ms = baseUtc + Math.round(num * 86400000);
    var d = new Date(ms);
    return {
      y: d.getUTCFullYear(),
      m: String(d.getUTCMonth() + 1).padStart(2, "0"),
      d: String(d.getUTCDate()).padStart(2, "0"),
      hh: String(d.getUTCHours()).padStart(2, "0"),
      mm: String(d.getUTCMinutes()).padStart(2, "0")
    };
  }

  function normalizeTimeString(raw, date1904, timezoneOffset) {
    var s = sanitizeCellText(raw).replace(/：/g, ":").replace(/－/g, "-");
    if (!s) return "";
    var tz = String(timezoneOffset || "+08:00");
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      var p = excelSerialToDateParts(Number(s), date1904);
      if (p) return p.y + "-" + p.m + "-" + p.d + (p.hh !== "00" || p.mm !== "00" ? (" " + p.hh + ":" + p.mm + " (" + tz + ")") : "");
    }
    // 兼容拼接字符串内嵌的 Excel 5 位日期序列号（如 "46384 7:00-24:00" -> "2026-12-28 7:00-24:00"）
    s = s.replace(/\b(\d{5})\b/g, function (match, numStr) {
      var n = Number(numStr);
      if (n >= 35000 && n <= 65000) {
        var dp = excelSerialToDateParts(n, date1904);
        if (dp) return dp.y + "-" + dp.m + "-" + dp.d;
      }
      return match;
    });
    return s.replace(/(\d{4})[.\/](\d{1,2})[.\/](\d{1,2})/g, function (_, y, m, d) {
      return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    });
  }

  function parseStakeToMetersLocal(str) {
    if (App.RoadFeatures && typeof App.RoadFeatures.parseStakeToMeters === "function") {
      var v = App.RoadFeatures.parseStakeToMeters(str);
      if (v !== null && isFinite(v)) return v;
    }
    var m = String(str || "").toUpperCase().replace(/＋/g, "+").match(/K(\d+)(?:\+(\d{1,3}))?/);
    if (!m) return null;
    return parseInt(m[1], 10) * 1000 + (m[2] ? parseInt(m[2], 10) : 0);
  }

  function parseStakeRange(rawStart, rawEnd) {
    var combined = [sanitizeCellText(rawStart), sanitizeCellText(rawEnd)]
      .filter(Boolean).join("-")
      .replace(/ｋ/gi, "K")
      .replace(/＋/g, "+")
      .replace(/[－—–~～至]/g, "-")
      .toUpperCase();
    var matches = combined.match(/K\s*\d+(?:\s*\+\s*\d{1,3})?/g) || [];
    if (matches.length >= 2) {
      var n1 = matches[0].replace(/\s+/g, "");
      var n2 = matches[1].replace(/\s+/g, "");
      var m1 = parseStakeToMetersLocal(n1);
      var m2 = parseStakeToMetersLocal(n2);
      if (m1 !== null && m2 !== null) {
        return { startRaw: n1, endRaw: n2, firstM: m1, secondM: m2, minM: Math.min(m1, m2), maxM: Math.max(m1, m2), display: n1 + "-" + n2 };
      }
    }
    if (matches.length === 1) {
      var n0 = matches[0].replace(/\s+/g, "");
      var m0 = parseStakeToMetersLocal(n0);
      if (m0 !== null) {
        return { startRaw: n0, endRaw: n0, firstM: m0, secondM: m0, minM: m0, maxM: m0, display: n0 };
      }
    }
    return { startRaw: combined, endRaw: "", firstM: null, secondM: null, minM: null, maxM: null, display: combined };
  }

  function resolveDirection(rawDir, stakeRange, projectConfig) {
    var sf = (projectConfig && projectConfig.stakeFormat) || {};
    var asc = sf.ascendingDir || { code: "up", label: "上行", aliases: ["上行", "up"] };
    var desc = sf.descendingDir || { code: "down", label: "下行", aliases: ["下行", "down"] };
    var both = sf.bothDir || { code: "both", label: "双向", aliases: ["双向", "both"] };
    var txt = sanitizeCellText(rawDir).toLowerCase();
    if (txt) {
      if ((both.aliases || []).some(function (a) { return txt.indexOf(String(a).toLowerCase()) !== -1; })) {
        return { code: both.code, label: both.label, needsReview: false };
      }
      if ((asc.aliases || []).some(function (a) { return txt.indexOf(String(a).toLowerCase()) !== -1; })) {
        return { code: asc.code, label: asc.label, needsReview: false };
      }
      if ((desc.aliases || []).some(function (a) { return txt.indexOf(String(a).toLowerCase()) !== -1; })) {
        return { code: desc.code, label: desc.label, needsReview: false };
      }
    }
    // 缺失方向时按起止桩号自动反推（< ascending, > descending）
    if (stakeRange && stakeRange.firstM !== null && stakeRange.secondM !== null && stakeRange.firstM !== stakeRange.secondM) {
      return stakeRange.firstM < stakeRange.secondM
        ? { code: asc.code, label: asc.label, needsReview: false, inferredFromStake: true }
        : { code: desc.code, label: desc.label, needsReview: false, inferredFromStake: true };
    }
    return { code: "", label: "", needsReview: true };
  }

  function resolveLineCode(rawLine, stakeRaw, projectConfig) {
    if (App.ProjectConfig && App.ProjectConfig.resolveConstructionLine) {
      return App.ProjectConfig.resolveConstructionLine(sanitizeCellText(rawLine), sanitizeCellText(stakeRaw), projectConfig);
    }
    var lines = Array.isArray(projectConfig && projectConfig.lines) ? projectConfig.lines : [];
    var combined = (sanitizeCellText(rawLine) + " " + sanitizeCellText(stakeRaw)).toUpperCase();
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var aliases = [ln.lineCode, ln.lineName].concat(ln.aliases || []);
      if (aliases.some(function (a) { return a && combined.indexOf(String(a).toUpperCase()) !== -1; })) {
        return String(ln.lineCode);
      }
    }
    if (lines.length === 1) return String(lines[0].lineCode);
    return sanitizeCellText(rawLine);
  }

  function splitOwnerAndPhone(raw) {
    var s = sanitizeCellText(raw);
    if (!s) return { ownerName: "", ownerPhone: "" };
    var phoneM = s.match(/(1[3-9]\d{9}|0\d{2,3}-?\d{7,8})/);
    var phone = phoneM ? phoneM[1] : "";
    var name = phone ? s.replace(phone, "").replace(/[（()）,，、/:\s]+/g, " ").trim() : s;
    return { ownerName: name, ownerPhone: phone };
  }

  function normalizeStatus(rawStatus, projectConfig) {
    var s = sanitizeCellText(rawStatus);
    if (!s) return "未进场";
    var al = (projectConfig && projectConfig.constructionStatusAliases) || {};
    if ((al.withdrawn || []).some(function (x) { return s.indexOf(x) !== -1; })) return "已结束";
    if ((al.rectify || []).some(function (x) { return s.indexOf(x) !== -1; })) return "待整改";
    if ((al.inProgress || []).some(function (x) { return s.indexOf(x) !== -1; })) return "在施";
    if ((al.notEntered || []).some(function (x) { return s.indexOf(x) !== -1; })) return "未进场";
    return "未进场";
  }

  function classifyOwnership(lineCode, stakeRange, projectConfig, activeSquadId) {
    var squads = Array.isArray(projectConfig && projectConfig.squads) ? projectConfig.squads : [];
    var activeSq = squads.find(function (s) { return s && s.squadId === activeSquadId; });
    var activeSegs = (activeSq && Array.isArray(activeSq.segments)) ? activeSq.segments : [];
    if (activeSegs.length === 0) {
      return { ownershipStatus: "pending_scope", ownerSquadId: activeSquadId, ownerSquadName: (activeSq && activeSq.squadName) || activeSquadId, defaultChecked: true, note: "待核实归属（管段未配置）" };
    }
    if (!stakeRange || stakeRange.minM === null || stakeRange.maxM === null) {
      return { ownershipStatus: "pending_scope", ownerSquadId: activeSquadId, ownerSquadName: activeSq.squadName || activeSquadId, defaultChecked: true, note: "待核实归属（缺少有效桩号）" };
    }
    if (!lineCode) {
      return { ownershipStatus: "pending_scope", ownerSquadId: activeSquadId, ownerSquadName: activeSq.squadName || activeSquadId, defaultChecked: true, note: "待核实归属（缺少线路）" };
    }
    function segRelation(seg) {
      if (seg.lineCode && lineCode && String(seg.lineCode).toUpperCase() !== String(lineCode).toUpperCase()) return "line_mismatch";
      if (stakeRange.minM >= seg.startM && stakeRange.maxM <= seg.endM) return "inside";
      if (stakeRange.maxM >= seg.startM && stakeRange.minM <= seg.endM) return "overlap";
      return "outside";
    }
    for (var i = 0; i < activeSegs.length; i++) {
      var rel = segRelation(activeSegs[i]);
      if (rel === "inside") {
        return { ownershipStatus: "in_current_squad", ownerSquadId: activeSq.squadId, ownerSquadName: activeSq.squadName, defaultChecked: true, note: "" };
      }
      if (rel === "overlap") {
        var outSide = stakeRange.minM < activeSegs[i].startM ? ("K" + Math.floor(stakeRange.minM / 1000)) : ("K" + Math.floor(stakeRange.maxM / 1000));
        return { ownershipStatus: "cross_boundary", ownerSquadId: activeSq.squadId, ownerSquadName: activeSq.squadName, defaultChecked: true, note: "含管段外 " + outSide };
      }
    }
    for (var j = 0; j < squads.length; j++) {
      var other = squads[j];
      if (!other || other.squadId === activeSquadId || !Array.isArray(other.segments)) continue;
      for (var k = 0; k < other.segments.length; k++) {
        var oRel = segRelation(other.segments[k]);
        if (oRel === "inside" || oRel === "overlap") {
          return { ownershipStatus: "other_squad_same_project", ownerSquadId: other.squadId, ownerSquadName: other.squadName, defaultChecked: false, note: "归属" + other.squadName };
        }
      }
    }
    return { ownershipStatus: "out_of_project", ownerSquadId: "", ownerSquadName: "", defaultChecked: false, note: "项目外/线路不符" };
  }

  function isSoftDeleted(rec) {
    return Boolean(!rec || rec.deleted === true || (rec.deletedAt !== null && rec.deletedAt !== undefined && rec.deletedAt !== ""));
  }

  function isArchivedOrWithdrawn(rec) {
    if (!rec) return false;
    return Boolean(
      rec.archived === true ||
      Boolean(rec.archivedAt) ||
      rec.status === "已结束" ||
      rec.exitStatus === "已撤场" ||
      rec.entryStatus === "不进场"
    );
  }

  function extractDateKeys(str) {
    var m = String(str || "").match(/\d{4}-\d{2}-\d{2}/g);
    return m ? Array.from(new Set(m)) : [];
  }

  function schedulesOverlapOrUnspecified(schA, schB) {
    var da = extractDateKeys(schA);
    var db = extractDateKeys(schB);
    if (da.length === 0 || db.length === 0) return true;
    return da.some(function (d) { return db.indexOf(d) !== -1; });
  }

  function buildDedupeFingerprint(rec, scope) {
    return [
      String(rec.orgId || scope.orgId),
      String(rec.projectId || scope.projectId),
      String(rec.squadId || scope.squadId),
      String(rec.lineCode || "").toUpperCase(),
      String(rec.stake || "").replace(/\s+/g, "").toUpperCase(),
      String(rec.directionCode || ""),
      String(rec.title || rec.contractor || "").replace(/\s+/g, "").toLowerCase().slice(0, 24)
    ].join("|");
  }

  /**
   * 标准化并执行方向反推、5 态管段判定与作用域内去重。
   */
  function normalizeAndClassifyRow(rawRow, columnMap, projectConfig, activeSquadId, existingRecords, options) {
    var cfg = getConfig(projectConfig);
    var o = options || {};
    var get = function (field) {
      var ci = columnMap && columnMap[field];
      return (typeof ci === "number" && ci >= 0 && Array.isArray(rawRow)) ? sanitizeCellText(rawRow[ci]) : "";
    };
    var stakeRaw = get("stake");
    var stakeStart = get("stakeStart");
    var stakeEnd = get("stakeEnd");
    var titleRaw = get("title");
    var unitRaw = get("unit");
    var joinedRow = (Array.isArray(rawRow) ? rawRow : []).map(sanitizeCellText).join("").trim();
    if (!joinedRow) return null;
    if (SUMMARY_SKIP_RE.test(sanitizeCellText(rawRow[0])) || (!stakeRaw && !stakeStart && !titleRaw)) return null;
    // 疑似表头行拦截：绝不让「施工区域 / 作业内容 / 施工单位（标段）」等列头文本混入待导入清单
    var headerEchoTerms = ["施工区域", "施工区间", "作业内容", "施工内容", "施工单位（标段）", "施工单位", "占用路面情况", "占用车道", "施工现场负责人", "方向"];
    var echoHits = 0;
    (Array.isArray(rawRow) ? rawRow : []).forEach(function (cell) {
      var cNoP = sanitizeCellText(cell).replace(/[\s\n\r]+/g, "").replace(/[（(][^）)]*[）)]/g, "");
      if (headerEchoTerms.some(function (ht) { return cNoP && cNoP === ht.replace(/[（(][^）)]*[）)]/g, ""); })) echoHits += 1;
    });
    if (echoHits >= 2) return null;

    var stakeRange = parseStakeRange(stakeStart || stakeRaw, stakeEnd);
    // 兜底防漏：若映射列无有效桩号，自动从该行其余单元格识别标准桩号区间（兼容异常列名或旧表头记忆缓存）
    if (stakeRange.minM === null && Array.isArray(rawRow)) {
      for (var scIdx = 0; scIdx < rawRow.length; scIdx++) {
        var candText = sanitizeCellText(rawRow[scIdx]);
        if (candText && /[kKｋ]\s*\d+\s*[+＋]\s*\d+/.test(candText)) {
          var candRange = parseStakeRange(candText, "");
          if (candRange.minM !== null) {
            stakeRange = candRange;
            break;
          }
        }
      }
    }
    var dirInfo = resolveDirection(get("direction"), stakeRange, cfg);
    var lineCode = resolveLineCode(get("lineCode"), [stakeRaw, stakeStart, stakeEnd].filter(Boolean).join(" "), cfg);
    var ownerInfo = splitOwnerAndPhone(get("owner"));
    var scheduleParts = [get("dateStart"), get("dateEnd"), get("time")].filter(Boolean).map(function (part) {
      return normalizeTimeString(part, Boolean(o.date1904), cfg.timezoneOffset);
    });
    var schedule = scheduleParts.join(" ");
    var ownership = classifyOwnership(lineCode, stakeRange, cfg, activeSquadId);
    var status = normalizeStatus(get("status"), cfg);

    var normalized = {
      orgId: String(cfg.orgId || "org_default"),
      projectId: String(cfg.projectId || "proj_default"),
      squadId: ownership.ownerSquadId || String(activeSquadId || ""),
      ownerSquadName: ownership.ownerSquadName || "",
      lineCode: lineCode,
      stake: stakeRange.display,
      stakeMinM: stakeRange.minM,
      stakeMaxM: stakeRange.maxM,
      direction: dirInfo.label,
      directionCode: dirInfo.code,
      directionNeedsReview: Boolean(dirInfo.needsReview),
      title: titleRaw || "涉路施工作业",
      lanes: get("laneClosure"),
      schedule: schedule,
      contractor: [unitRaw, ownerInfo.ownerName, ownerInfo.ownerPhone].filter(Boolean).join(" "),
      unit: unitRaw,
      ownerName: ownerInfo.ownerName,
      ownerPhone: ownerInfo.ownerPhone,
      status: status,
      ownershipStatus: ownership.ownershipStatus,
      ownershipNote: ownership.note,
      defaultChecked: Boolean(ownership.defaultChecked)
    };
    var activeScope = { orgId: normalized.orgId, projectId: normalized.projectId, squadId: String(activeSquadId || "") };
    var fp = buildDedupeFingerprint(normalized, activeScope);
    normalized.dedupeKey = fp;

    // 4 态作用域去重：
    // 1) 忽略软删墓碑（deleted / deletedAt != null），绝不复活旧墓碑 ID；
    // 2) 仅命中历史归档/已撤场记录：日期不重合 -> new（历史曾施工）；日期重合/缺日期 -> matched_archived；
    // 3) 命中当前活跃记录 -> duplicate_active（跳过模式默认不勾）。
    var matchedActive = null;
    var matchedArchived = null;
    if (stakeRange.minM !== null && Array.isArray(existingRecords)) {
      for (var exi = 0; exi < existingRecords.length; exi++) {
        var ex = existingRecords[exi];
        if (!ex || isSoftDeleted(ex)) continue;
        if (buildDedupeFingerprint(ex, activeScope) !== fp) continue;
        if (isArchivedOrWithdrawn(ex)) {
          if (!matchedArchived) matchedArchived = ex;
        } else {
          matchedActive = ex;
          break;
        }
      }
    }
    if (matchedActive) {
      normalized.duplicateStatus = "duplicate_active";
      normalized.matchedExistingId = String(matchedActive.id || "");
      normalized.defaultChecked = false;
    } else if (matchedArchived) {
      if (schedulesOverlapOrUnspecified(normalized.schedule, matchedArchived.schedule)) {
        normalized.duplicateStatus = "matched_archived";
        normalized.matchedExistingId = String(matchedArchived.id || "");
        normalized.archivedReason = "曾归档/已撤场" + (matchedArchived.archivedAt ? ("（" + String(matchedArchived.archivedAt).slice(0, 10) + "）") : "");
        normalized.defaultChecked = true;
      } else {
        normalized.duplicateStatus = "new";
        normalized.matchedExistingId = "";
        normalized.historyNote = "历史曾施工";
      }
    } else {
      normalized.duplicateStatus = "new";
      normalized.matchedExistingId = "";
    }
    return normalized;
  }

  // ==================== 批次入库与一键回滚 ====================

  function loadBatches() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(BATCHES_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (_) { return []; }
  }

  function saveBatches(list) {
    try {
      if (!global.localStorage) throw new Error("无法保存导入历史，请检查本地存储权限");
      global.localStorage.setItem(BATCHES_KEY, JSON.stringify(list.slice(0, 30)));
    } catch (err) {
      if (err && err.name === "QuotaExceededError") {
        throw new Error("本地存储空间已满，请先清理旧备份或历史批次");
      }
      throw err;
    }
  }

  function getImportScope() {
    return App.ProjectConfig && App.ProjectConfig.getScopeFilter();
  }

  function hasCompleteImportScope(scope) {
    return Boolean(scope && [scope.orgId, scope.projectId, scope.squadId].every(function (id) {
      return typeof id === "string" && id.trim();
    }));
  }

  function getBatchScopeBlock(batch, scope) {
    if (!hasCompleteImportScope(batch)) return "旧批次缺少中队归属，需先确认归属后再操作";
    if (!hasCompleteImportScope(scope) || !App.ProjectConfig.matchesScope(batch, scope)) {
      return "该批次不属于当前组织、项目或中队";
    }
    return "";
  }

  function commitImportData(data, options) {
    if (typeof options.commitFn === "function") return options.commitFn(data) !== false;
    return typeof App.commitData === "function" && App.commitData() === true;
  }

  function stableVersion(value) {
    return JSON.stringify(value, function (_, item) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      var ordered = Object.create(null);
      Object.keys(item).sort().forEach(function (key) { ordered[key] = item[key]; });
      return ordered;
    });
  }

  /**
   * 记录导入后的内容版本和关联动作，使用备份归一化口径兼容刷新补齐的默认字段。
   * @param {Array<object>} sites - 待比较的施工记录
   * @param {object} data - 含有关联动作流水的业务数据
   * @returns {object} 以施工 ID 为键的版本校验值
   */
  function getImportRecordVersions(sites, data) {
    var versions = Object.create(null);
    if (sites.length === 0) return versions;
    var normalized = App.Storage && typeof App.Storage.parseBackupPayload === "function"
      ? App.Storage.parseBackupPayload(JSON.stringify({ data: { constructionSites: sites } })).data.constructionSites
      : sites;
    var normalizedById = new Map(normalized.map(function (site) { return [site.id, site]; }));
    var actionsBySite = new Map();
    (Array.isArray(data.constructionActionLogs) ? data.constructionActionLogs : []).forEach(function (action) {
      if (!action || !normalizedById.has(action.siteId)) return;
      if (!actionsBySite.has(action.siteId)) actionsBySite.set(action.siteId, []);
      actionsBySite.get(action.siteId).push(stableVersion(action));
    });
    sites.forEach(function (site) {
      var record = normalizedById.get(site.id);
      if (!record) return;
      // 巡查页会为未进场记录补写同义状态，无需把该默认值判为现场修改。
      if (record.status === "未进场" && record.entryStatus === "未进场") {
        record = Object.assign({}, record, { entryStatus: "" });
      }
      // 归档标记不在主数据归一化清单中，现场归档仍须阻止回滚。
      versions[site.id] = stableVersion([
        record, Boolean(site.archived), site.archivedAt || "",
        (actionsBySite.get(site.id) || []).sort()
      ]);
    });
    return versions;
  }

  function commitConstructionImportBatch(selectedRows, options) {
    var o = options || {};
    var d = o.targetData || (App.getData ? App.getData() : null);
    if (!d) throw new Error("业务数据尚未就绪");
    var scope = getImportScope();
    if (!hasCompleteImportScope(scope) || (o.previewScope && getBatchScopeBlock(o.previewScope, scope))) {
      throw new Error("当前项目或中队归属已变化，请重新打开导入预览");
    }
    var originalSites = d.constructionSites;
    var sites = Array.isArray(originalSites) ? originalSites.slice() : [];
    var dupStrategy = o.duplicateStrategy || "skip"; // skip | update
    var archivedStrategy = o.archivedStrategy || "create_new"; // create_new | restore | skip
    var batchId = "imp_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000);
    var createdIds = [];
    var snapshotsById = new Map();
    var skippedCount = 0;
    var restoredCount = 0;
    var breakdown = { active: 0, planned: 0, withdrawn: 0 };
    var now = Date.now();

    function prepareUpdate(row, fields) {
      var rowScope = {
        orgId: row.orgId || scope.orgId, projectId: row.projectId || scope.projectId,
        squadId: row.squadId || scope.squadId
      };
      if (!App.ProjectConfig.matchesScope(rowScope, scope)) return null;
      var matchingSites = sites.filter(function (site) {
        return site && !isSoftDeleted(site) && site.id === row.matchedExistingId &&
          App.ProjectConfig.matchesScope(site, scope);
      });
      if (matchingSites.length !== 1) return null;
      var site = matchingSites[0];
      var idx = sites.indexOf(site);
      var snapshot = snapshotsById.get(site.id);
      if (!snapshot) {
        snapshot = { id: site.id, prev: {}, missing: [] };
        snapshotsById.set(site.id, snapshot);
      }
      fields.forEach(function (field) {
        if (Object.prototype.hasOwnProperty.call(snapshot.prev, field) ||
            snapshot.missing.indexOf(field) !== -1) return;
        if (site[field] === undefined) snapshot.missing.push(field);
        else snapshot.prev[field] = site[field];
      });
      sites[idx] = Object.assign({}, site);
      return sites[idx];
    }

    function tallyStatus(st) {
      if (st === "已结束") breakdown.withdrawn += 1;
      else if (st === "未进场") breakdown.planned += 1;
      else breakdown.active += 1;
    }

    (Array.isArray(selectedRows) ? selectedRows : []).forEach(function (row) {
      if (!row) return;
      var isDupActive = (row.duplicateStatus === "duplicate_active" || row.duplicateStatus === "duplicate") && row.matchedExistingId;
      var isMatchedArch = row.duplicateStatus === "matched_archived" && row.matchedExistingId;

      if (isDupActive) {
        if (dupStrategy === "skip") { skippedCount += 1; return; }
        var ex = prepareUpdate(row, ["stake", "direction", "directionCode", "title", "lanes",
          "schedule", "contractor", "status"]);
        if (ex) {
          ex.stake = row.stake || ex.stake;
          ex.direction = row.direction || ex.direction;
          ex.directionCode = row.directionCode || ex.directionCode;
          ex.title = row.title || ex.title;
          ex.lanes = row.lanes || ex.lanes;
          ex.schedule = row.schedule || ex.schedule;
          ex.contractor = row.contractor || ex.contractor;
          ex.status = row.status || ex.status;
          ex.updatedAt = Math.max(now, (Number(ex.updatedAt) || 0) + 1);
          tallyStatus(ex.status);
          return;
        }
        skippedCount += 1;
        return;
      }

      if (isMatchedArch) {
        if (archivedStrategy === "skip") { skippedCount += 1; return; }
        if (archivedStrategy === "restore") {
          var archTarget = prepareUpdate(row, ["archived", "archivedAt", "restoredAt", "exitStatus",
            "entryStatus", "status", "schedule", "lanes", "contractor"]);
          if (archTarget) {
            archTarget.archived = false;
            archTarget.archivedAt = "";
            archTarget.restoredAt = now;
            archTarget.exitStatus = "";
            archTarget.status = (row.status && row.status !== "已结束") ? row.status : "在施";
            archTarget.entryStatus = archTarget.status === "在施" ? "已进场" : "";
            archTarget.schedule = row.schedule || archTarget.schedule;
            archTarget.lanes = row.lanes || archTarget.lanes;
            archTarget.contractor = row.contractor || archTarget.contractor;
            archTarget.updatedAt = Math.max(now, (Number(archTarget.updatedAt) || 0) + 1);
            restoredCount += 1;
            tallyStatus(archTarget.status);
            return;
          }
          skippedCount += 1;
          return;
        }
        // archivedStrategy === "create_new" -> fall through and insert fresh active record
      }

      var newId = (App.Utils && typeof App.Utils.generateId === "function")
        ? App.Utils.generateId("csite")
        : ("csite_" + now.toString(36) + "_" + Math.floor(Math.random() * 10000));
      var nextSt = row.status || "未进场";
      sites.unshift({
        id: newId,
        orgId: row.orgId || scope.orgId,
        projectId: row.projectId || scope.projectId,
        squadId: row.squadId || scope.squadId,
        ownerSquadName: row.ownerSquadName || "",
        lineCode: row.lineCode || "",
        ownershipStatus: row.ownershipStatus || "",
        directionCode: row.directionCode || "",
        importBatchId: batchId,
        stake: row.stake || "",
        direction: row.direction || "",
        title: row.title || "涉路施工作业",
        schedule: row.schedule || "",
        contractor: row.contractor || "",
        lanes: row.lanes || "",
        status: nextSt,
        entryStatus: nextSt === "在施" ? "已进场" : "",
        stage: "",
        exitStatus: nextSt === "已结束" ? "已撤场" : "",
        archived: false,
        archivedAt: "",
        rectifyLogs: [],
        createdAt: now,
        updatedAt: now
      });
      createdIds.push(newId);
      tallyStatus(nextSt);
    });

    var createdSet = new Set(createdIds);
    var touchedSites = sites.filter(function (site) {
      return site && (createdSet.has(site.id) || snapshotsById.has(site.id));
    });
    var batchMeta = Object.assign({}, scope, {
      batchId: batchId,
      fileName: String(o.fileName || "Excel 导入"),
      createdAt: now,
      createdIds: createdIds,
      updatedSnapshots: Array.from(snapshotsById.values()),
      recordVersions: getImportRecordVersions(touchedSites, d),
      skippedCount: skippedCount,
      restoredCount: restoredCount,
      breakdown: breakdown
    });
    var batches = loadBatches();
    // 先预留回滚元数据的存储空间，避免导入成功却没有可用的回滚记录。
    saveBatches([batchMeta].concat(batches));
    var committed = false;
    d.constructionSites = sites;
    try {
      committed = commitImportData(d, o);
      if (!committed) throw new Error("保存导入数据失败，施工记录未变更");
    } finally {
      if (!committed) {
        d.constructionSites = originalSites;
        saveBatches(batches);
      }
    }
    return batchMeta;
  }

  function rollbackConstructionImportBatch(batchId, options) {
    var o = options || {};
    var result = { ok: false, removed: 0, restored: 0, conflicts: [] };
    var d = o.targetData || (App.getData ? App.getData() : null);
    var batches = loadBatches();
    var idx = batches.findIndex(function (b) { return b && b.batchId === batchId; });
    if (idx < 0) return Object.assign(result, { error: "找不到该导入批次" });
    var b = batches[idx];
    var scope = getImportScope();
    var blocked = getBatchScopeBlock(b, scope);
    if (blocked) return Object.assign(result, { error: blocked });
    if (!d || !Array.isArray(d.constructionSites)) {
      return Object.assign(result, { error: "施工数据尚未就绪" });
    }

    var originalSites = d.constructionSites;
    var targetsById = new Map();
    originalSites.forEach(function (site) {
      if (!site) return;
      // 同一 ID 对应多条记录时，不做可能影响其他记录的删除或恢复。
      targetsById.set(site.id, targetsById.has(site.id) ? null : site);
    });
    var createdIds = Array.isArray(b.createdIds) ? b.createdIds : [];
    var snapshots = Array.isArray(b.updatedSnapshots) ? b.updatedSnapshots.filter(Boolean) : [];
    var touchedIds = Array.from(new Set(createdIds.concat(snapshots.map(function (snap) { return snap.id; }))));
    var targets = touchedIds.map(function (id) { return targetsById.get(id); }).filter(function (site) {
      return site && App.ProjectConfig.matchesScope(site, scope);
    });
    var versions = getImportRecordVersions(targets, d);
    var recordedVersions = b.recordVersions || {};
    var removedIds = new Set();
    var restoredSites = new Map();

    function mayRollback(id, type) {
      var site = targetsById.get(id);
      var inScope = site && App.ProjectConfig.matchesScope(site, scope);
      var reason = "";
      if (!inScope) reason = "记录已不存在、ID 重复或不属于当前中队";
      else if (!Object.prototype.hasOwnProperty.call(recordedVersions, id)) reason = "缺少导入时的记录版本";
      else if (isSoftDeleted(site) || versions[id] !== recordedVersions[id] ||
          (type === "新增" && site.importBatchId !== b.batchId)) reason = "导入后记录或检查流水已变化";
      if (!reason) return true;
      result.conflicts.push({
        id: id, type: type, reason: reason,
        label: inScope ? [site.stake, site.title].filter(Boolean).join(" · ") : ""
      });
      return false;
    }

    createdIds.forEach(function (id) {
      if (mayRollback(id, "新增")) removedIds.add(id);
    });
    snapshots.forEach(function (snap) {
      if (!mayRollback(snap.id, "更新")) return;
      if (!snap.prev || typeof snap.prev !== "object") {
        result.conflicts.push({ id: snap.id, type: "更新", reason: "缺少可恢复的原始字段" });
        return;
      }
      var site = targetsById.get(snap.id);
      var restored = Object.assign({}, site, snap.prev);
      (Array.isArray(snap.missing) ? snap.missing : []).forEach(function (key) { delete restored[key]; });
      // 恢复内容属于一次新修改，以免云合并用旧快照覆盖本次回滚。
      restored.updatedAt = Math.max(Date.now(), (Number(site.updatedAt) || 0) + 1);
      restoredSites.set(snap.id, restored);
    });

    if (removedIds.size || restoredSites.size) {
      var nextSites = originalSites.filter(function (site) {
        return !site || !removedIds.has(site.id);
      }).map(function (site) {
        return (site && restoredSites.get(site.id)) || site;
      });
      var committed = false;
      var patrol = App.Modules && App.Modules["patrol-checks"];
      if (removedIds.size && patrol && typeof patrol.commitConstructionCorrection === "function") {
        committed = patrol.commitConstructionCorrection(d, nextSites, removedIds, "回滚施工导入批次", function () {
          return commitImportData(d, o);
        });
      } else {
        if (removedIds.size && (d.constructionActionLogs || []).some(function (action) {
          return action && !action.revoked && removedIds.has(action.siteId);
        })) return Object.assign(result, { error: "施工统计模块未就绪，无法安全回滚关联流水" });
        d.constructionSites = nextSites;
        try {
          committed = commitImportData(d, o);
        } finally {
          if (!committed) d.constructionSites = originalSites;
        }
      }
      if (!committed) return Object.assign(result, { error: "保存回滚失败，施工记录和批次状态未变更" });
      if (!o.commitFn && App.Sync && typeof App.Sync.recordTombstone === "function") {
        removedIds.forEach(function (id) { App.Sync.recordTombstone(id); });
      }
    }

    result.removed = removedIds.size;
    result.restored = restoredSites.size;
    // 保留冲突项的原始版本和备份，只从批次中移除已回滚的记录。
    if (result.conflicts.length) {
      var remainingVersions = Object.create(null);
      result.conflicts.forEach(function (conflict) {
        if (Object.prototype.hasOwnProperty.call(recordedVersions, conflict.id)) {
          remainingVersions[conflict.id] = recordedVersions[conflict.id];
        }
      });
      batches[idx] = Object.assign({}, b, {
        createdIds: createdIds.filter(function (id) { return !removedIds.has(id); }),
        updatedSnapshots: snapshots.filter(function (snap) { return !restoredSites.has(snap.id); }),
        recordVersions: remainingVersions,
        rollbackConflicts: result.conflicts
      });
    } else {
      batches.splice(idx, 1);
    }
    try {
      saveBatches(batches);
    } catch (err) {
      result.error = (result.removed || result.restored ? "施工回滚已保存，但导入历史更新失败：" : "导入历史更新失败：") +
        String((err && err.message) || "请检查本地存储");
      return result;
    }
    result.ok = true;
    return result;
  }

  // ==================== 预览弹窗与导入记录 UI ====================

  function openExcelImportModal(file, options) {
    if (!file || !App.UI || typeof App.UI.openModal !== "function") return;
    var o = options || {};
    var ctx = (App.ProjectConfig && App.ProjectConfig.getActiveProjectContext)
      ? App.ProjectConfig.getActiveProjectContext(o.projectConfig, o.squadId)
      : { projectId: "proj_default", activeSquadId: "squad_3", config: getConfig(o.projectConfig) };
    var cfg = ctx.config;

    file.arrayBuffer().then(function (buf) {
      return readWorkbookSafely(buf, file.name);
    }).then(function (wb) {
      var det = detectSheetAndHeader(wb, cfg);
      if (!det.selected) { App.UI.showToast("未找到可解析的工作表", "warning"); return; }

      var body = document.createElement("div");
      body.className = "section-stack";
      var curSheet = det.selected;
      var savedProf = loadHeaderProfile(ctx.projectId, curSheet.headerFingerprint);
      function autoDetectStakeColIfMissing(targetColMap, sheetObj) {
        var dataRows = (sheetObj && Array.isArray(sheetObj.rows)) ? sheetObj.rows.slice(sheetObj.dataStartRowIndex || (sheetObj.headerRowIndex + 1), (sheetObj.dataStartRowIndex || (sheetObj.headerRowIndex + 1)) + 10) : [];
        if (dataRows.length === 0) return;
        function countStakeHits(colIdx) {
          if (typeof colIdx !== "number" || colIdx < 0) return 0;
          var h = 0;
          dataRows.forEach(function (rr) {
            var v = rr && sanitizeCellText(rr[colIdx]);
            if (v && /[kKｋ]\s*\d+\s*[+＋]\s*\d+/.test(v)) h += 1;
          });
          return h;
        }
        if (countStakeHits(targetColMap.stake) > 0 || countStakeHits(targetColMap.stakeStart) > 0) return;
        var bestCol = -1;
        var bestHits = 0;
        var maxCols = 0;
        dataRows.forEach(function (rr) { if (rr && rr.length > maxCols) maxCols = rr.length; });
        for (var ci = 0; ci < maxCols; ci++) {
          var hits = countStakeHits(ci);
          if (hits > bestHits) { bestHits = hits; bestCol = ci; }
        }
        if (bestCol >= 0 && bestHits > 0) targetColMap.stake = bestCol;
      }

      var colMap = mapColumns(curSheet.headerRow, cfg, savedProf);
      autoDetectStakeColIfMissing(colMap, curSheet);
      var dupStrategy = "skip";
      var archivedStrategy = "create_new";
      var checkedMap = {};
      var rememberChk = null;
      var parsedRows = [];

      function rebuildRows() {
        var existing = (App.getData && App.getData().constructionSites) || [];
        parsedRows = [];
        var startR = typeof curSheet.dataStartRowIndex === "number" ? curSheet.dataStartRowIndex : (curSheet.headerRowIndex + 1);
        for (var r = startR; r < curSheet.rows.length; r++) {
          var item = normalizeAndClassifyRow(curSheet.rows[r], colMap, cfg, ctx.activeSquadId, existing, { date1904: wb.date1904 });
          if (item) {
            item._rowKey = String(r);
            if (checkedMap[item._rowKey] === undefined) checkedMap[item._rowKey] = item.defaultChecked;
            parsedRows.push(item);
          }
        }
      }

      var footer = document.createElement("div");
      footer.style.cssText = "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;width:100%;";
      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "取消";
      var confirmBtn = document.createElement("button");
      confirmBtn.type = "button"; confirmBtn.className = "btn btn-primary"; confirmBtn.textContent = "确认导入";
      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);

      function syncConfirmBtn() {
        var pickedCnt = parsedRows.filter(function (r) { return Boolean(checkedMap[r._rowKey]); }).length;
        confirmBtn.disabled = pickedCnt === 0;
        confirmBtn.textContent = dupStrategy === "update"
          ? ("确认导入/更新（" + pickedCnt + " 条）")
          : ("确认导入（" + pickedCnt + " 条）");
      }

      var close = App.UI.openModal({ title: "智能导入施工计划 · " + sanitizeCellText(file.name).slice(0, 22), bodyEl: body, footerEl: footer });
      cancelBtn.addEventListener("click", close);

      function switchSheetOrHeader(sheetName, forcedHeaderIdx) {
        curSheet = detectSheetAndHeader(wb, cfg, sheetName, forcedHeaderIdx).selected;
        savedProf = loadHeaderProfile(ctx.projectId, curSheet.headerFingerprint);
        colMap = mapColumns(curSheet.headerRow, cfg, savedProf);
        autoDetectStakeColIfMissing(colMap, curSheet);
        checkedMap = {};
        renderBody();
      }

      function renderBody() {
        rebuildRows();
        syncConfirmBtn();
        body.textContent = "";
        if (wb.rowCountWarning) {
          var warn = document.createElement("div");
          warn.className = "badge badge-warning";
          warn.textContent = "提示：表格超过 " + SOFT_ROW_LIMIT + " 行，解析可能略慢，请耐心等待或筛选导入";
          body.appendChild(warn);
        }

        // 工作表 + 表头行切换器
        var topPickGrid = document.createElement("div");
        topPickGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
        var shSel = document.createElement("select");
        shSel.className = "form-control";
        shSel.style.fontSize = "12.5px";
        det.candidates.forEach(function (c) {
          var opt = document.createElement("option");
          opt.value = c.sheetName;
          opt.textContent = c.sheetName + "（" + c.rowCount + " 行）";
          if (c.sheetName === curSheet.sheetName) opt.selected = true;
          shSel.appendChild(opt);
        });
        shSel.addEventListener("change", function () { switchSheetOrHeader(shSel.value, undefined); });
        topPickGrid.appendChild(App.UI.createFormGroup("工作表", shSel));

        var hdrSel = document.createElement("select");
        hdrSel.className = "form-control";
        hdrSel.style.fontSize = "12.5px";
        var rawPreviewSource = curSheet.rawRows || curSheet.rows || [];
        var hdrLimit = Math.min(15, rawPreviewSource.length);
        for (var hi = 0; hi < hdrLimit; hi++) {
          var opH = document.createElement("option");
          opH.value = String(hi);
          var snippet = (rawPreviewSource[hi] || []).map(sanitizeCellText).filter(function (x) { return x && !/^\d{1,3}$/.test(x); }).slice(0, 4).join(" | ").slice(0, 28);
          opH.textContent = "第 " + (hi + 1) + " 行" + (snippet ? ("：" + snippet) : "（空）");
          if (hi === curSheet.headerRowIndex) opH.selected = true;
          hdrSel.appendChild(opH);
        }
        hdrSel.addEventListener("change", function () {
          switchSheetOrHeader(curSheet.sheetName, parseInt(hdrSel.value, 10));
        });
        topPickGrid.appendChild(App.UI.createFormGroup("表头行", hdrSel));
        body.appendChild(topPickGrid);

        // 折叠式列映射核对条（含 lineCode，保证「已识别 N 列」与下拉框非忽略数 100% 一致）
        var mapFields = [
          ["stake", "桩号"], ["direction", "方向"], ["title", "施工内容"], ["laneClosure", "占用车道"],
          ["time", "施工时间"], ["unit", "施工单位"], ["owner", "负责人/电话"], ["status", "状态"], ["lineCode", "线路"]
        ];
        var recognizedCnt = mapFields.filter(function (pair) { return typeof colMap[pair[0]] === "number" && colMap[pair[0]] >= 0; }).length;
        var mapDet = document.createElement("details");
        if (parsedRows.length === 0 || colMap.stake === undefined) mapDet.open = true;
        var mapSum = document.createElement("summary");
        mapSum.style.cssText = "cursor:pointer;font-size:12.5px;font-weight:600;color:var(--primary);";
        mapSum.textContent = "列映射核对（已识别 " + recognizedCnt + " 列" + (curSheet.isDoubleHeader ? " · 双层表头" : "") + "）";
        mapDet.appendChild(mapSum);
        var mapGrid = document.createElement("div");
        mapGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px;";
        mapFields.forEach(function (pair) {
          var wrap = document.createElement("div");
          var lbl = document.createElement("div"); lbl.style.fontSize = "11px"; lbl.textContent = pair[1];
          var sel = document.createElement("select"); sel.className = "form-control"; sel.style.fontSize = "12px";
          var emptyOpt = document.createElement("option"); emptyOpt.value = "-1"; emptyOpt.textContent = "（忽略）"; sel.appendChild(emptyOpt);
          (curSheet.headerRow || []).forEach(function (h, ci) {
            var op = document.createElement("option"); op.value = String(ci); op.textContent = (sanitizeCellText(h) || ("列" + (ci + 1))).slice(0, 22);
            if (colMap[pair[0]] === ci) op.selected = true;
            sel.appendChild(op);
          });
          sel.addEventListener("change", function () {
            var v = parseInt(sel.value, 10);
            if (v >= 0) colMap[pair[0]] = v; else delete colMap[pair[0]];
            checkedMap = {};
            renderBody();
          });
          wrap.appendChild(lbl); wrap.appendChild(sel); mapGrid.appendChild(wrap);
        });
        mapDet.appendChild(mapGrid);
        var remLbl = document.createElement("label");
        remLbl.style.cssText = "display:flex;align-items:center;gap:6px;font-size:12px;margin-top:6px;";
        rememberChk = document.createElement("input"); rememberChk.type = "checkbox"; rememberChk.checked = Boolean(savedProf);
        remLbl.appendChild(rememberChk);
        remLbl.appendChild(document.createTextNode("记住此表头模板（按当前项目自动复用）"));
        mapDet.appendChild(remLbl);
        body.appendChild(mapDet);

        // 0 条或未识别桩号时自动展示前 8 行原始预览（点击任意行可直接设为表头行）
        if (parsedRows.length === 0 || colMap.stake === undefined) {
          var rawWarn = document.createElement("div");
          rawWarn.style.cssText = "font-size:12px;padding:8px;border-radius:8px;border:1px solid rgba(245,158,11,0.45);background:rgba(245,158,11,0.12);display:flex;flex-direction:column;gap:6px;";
          var rwHead = document.createElement("div");
          rwHead.style.fontWeight = "600";
          rwHead.textContent = colMap.stake === undefined
            ? "未识别到「桩号」列：请点击下方原始行设为表头行，或在上方手动指定列"
            : "当前表头下识别 0 条施工记录：可点击下方原始行切换表头行";
          rawWarn.appendChild(rwHead);
          var rawList = document.createElement("div");
          rawList.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:150px;overflow-y:auto;";
          rawPreviewSource.slice(0, 8).forEach(function (rr, rIdx) {
            var rb = document.createElement("button");
            rb.type = "button";
            rb.className = "btn btn-sm " + (rIdx === curSheet.headerRowIndex ? "btn-primary" : "btn-outline");
            rb.style.cssText = "text-align:left;justify-content:flex-start;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            var txtRow = (rr || []).map(sanitizeCellText).filter(Boolean).slice(0, 5).join(" | ") || "（空行）";
            rb.textContent = "第 " + (rIdx + 1) + " 行：" + txtRow.slice(0, 48);
            rb.addEventListener("click", function () { switchSheetOrHeader(curSheet.sheetName, rIdx); });
            rawList.appendChild(rb);
          });
          rawWarn.appendChild(rawList);
          body.appendChild(rawWarn);
        }

        // 异常诊断提醒（当出现「无桩号 / 待核实 / 0 条」时展示脱敏诊断摘要并支持一键复制，方便秒级定位根因）
        var missingStakeCnt = parsedRows.filter(function (r) { return r.stakeMinM === null; }).length;
        if (parsedRows.length === 0 || missingStakeCnt > 0) {
          var diagBox = document.createElement("details");
          diagBox.style.cssText = "font-size:11.5px;padding:6px 8px;border-radius:8px;border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.1);";
          var diagSum = document.createElement("summary");
          diagSum.style.cssText = "cursor:pointer;font-weight:600;color:#f87171;";
          diagSum.textContent = "解析异常诊断（" + (parsedRows.length === 0 ? "0 条数据" : (missingStakeCnt + " 条缺有效桩号")) + " · 点此查看/复制排查信息）";
          diagBox.appendChild(diagSum);
          var firstDataRow = curSheet.rows[typeof curSheet.dataStartRowIndex === "number" ? curSheet.dataStartRowIndex : (curSheet.headerRowIndex + 1)] || [];
          var colSummary = mapFields.map(function (p) {
            var idx = colMap[p[0]];
            if (typeof idx !== "number" || idx < 0) return p[0] + ":未映射";
            var sampleVal = sanitizeCellText(firstDataRow[idx]);
            var hasK = /[kKｋ]\s*\d+\s*[+＋]\s*\d+/.test(sampleVal);
            return p[0] + "=col" + idx + "(" + (sampleVal ? (hasK ? "含桩号" : ("长" + sampleVal.length)) : "空") + ")";
          }).join("; ");
          var diagText = [
            "版本: " + ((App.Data && App.Data.APP_VERSION) || "unknown"),
            "工作表: " + curSheet.sheetName + " | 总行: " + curSheet.rows.length + " | 表头行: 第" + (curSheet.headerRowIndex + 1) + "行 | 数据起始行: 第" + ((curSheet.dataStartRowIndex || (curSheet.headerRowIndex + 1)) + 1) + "行",
            "列映射与首行状态(已脱敏): " + colSummary,
            "首数据行非空列索引: " + firstDataRow.map(function (v, i) { return sanitizeCellText(v) ? ("col" + i) : ""; }).filter(Boolean).join(",")
          ].join("\n");
          var diagPre = document.createElement("pre");
          diagPre.style.cssText = "margin:6px 0;white-space:pre-wrap;word-break:break-all;font-size:11px;line-height:1.4;color:var(--text-sub);";
          diagPre.textContent = diagText;
          var copyDiagBtn = document.createElement("button");
          copyDiagBtn.type = "button";
          copyDiagBtn.className = "btn btn-sm btn-outline";
          copyDiagBtn.textContent = "复制排查信息（已脱敏）";
          copyDiagBtn.addEventListener("click", function () {
            if (App.Utils && typeof App.Utils.copyText === "function") {
              App.Utils.copyText(diagText).then(function (ok) {
                App.UI.showToast(ok ? "已复制脱敏排查信息" : "复制失败", ok ? "success" : "warning");
              });
            }
          });
          diagBox.appendChild(diagPre);
          diagBox.appendChild(copyDiagBtn);
          body.appendChild(diagBox);
        }

        // 动态汇总条
        var counts = { in_current_squad: 0, cross_boundary: 0, other_squad_same_project: 0, pending_scope: 0, out_of_project: 0, dup: 0, fresh: 0 };
        parsedRows.forEach(function (r) {
          counts[r.ownershipStatus] = (counts[r.ownershipStatus] || 0) + 1;
          if (r.duplicateStatus === "duplicate") counts.dup += 1; else counts.fresh += 1;
        });
        var sumDiv = document.createElement("div");
        sumDiv.style.cssText = "font-size:12px;padding:6px 8px;border-radius:8px;background:var(--surface-2,rgba(148,163,184,0.12));";
        sumDiv.textContent = "识别 " + parsedRows.length + " 条 · 本中队 " + counts.in_current_squad +
          " / 跨界 " + counts.cross_boundary +
          " / 其他中队 " + counts.other_squad_same_project +
          " / 待核实 " + counts.pending_scope +
          " / 项目外 " + counts.out_of_project +
          "（新增 " + counts.fresh + " / 已存在 " + counts.dup + "）";
        body.appendChild(sumDiv);

        // 重复项策略（自适应宽度，防文字截断）
        var stratRow = document.createElement("div");
        stratRow.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;";
        var stSel = document.createElement("select"); stSel.className = "form-control"; stSel.style.cssText = "min-width:210px;width:auto;max-width:100%;";
        [{ v: "skip", t: "重复项：跳过已存在" }, { v: "update", t: "重复项：更新已存在" }].forEach(function (it) {
          var op = document.createElement("option"); op.value = it.v; op.textContent = it.t; if (dupStrategy === it.v) op.selected = true; stSel.appendChild(op);
        });
        stSel.addEventListener("change", function () {
          dupStrategy = stSel.value;
          parsedRows.forEach(function (r) {
            if (r.duplicateStatus === "duplicate_active" || r.duplicateStatus === "duplicate") {
              checkedMap[r._rowKey] = (dupStrategy === "update") && r.ownershipStatus !== "out_of_project" && r.ownershipStatus !== "other_squad_same_project";
            }
          });
          renderBody();
        });
        stratRow.appendChild(stSel);

        var hasArchivedMatch = parsedRows.some(function (r) { return r.duplicateStatus === "matched_archived"; });
        if (hasArchivedMatch) {
          var archSel = document.createElement("select");
          archSel.className = "form-control";
          archSel.style.cssText = "min-width:210px;width:auto;max-width:100%;";
          [
            { v: "create_new", t: "归档同项：新建记录（推荐）" },
            { v: "restore", t: "归档同项：恢复原记录并更新" },
            { v: "skip", t: "归档同项：跳过" }
          ].forEach(function (it) {
            var op = document.createElement("option"); op.value = it.v; op.textContent = it.t; if (archivedStrategy === it.v) op.selected = true; archSel.appendChild(op);
          });
          archSel.addEventListener("change", function () {
            archivedStrategy = archSel.value;
            parsedRows.forEach(function (r) {
              if (r.duplicateStatus === "matched_archived") {
                checkedMap[r._rowKey] = (archivedStrategy !== "skip") && r.ownershipStatus !== "out_of_project" && r.ownershipStatus !== "other_squad_same_project";
              }
            });
            renderBody();
          });
          stratRow.appendChild(archSel);
        }
        body.appendChild(stratRow);

        // 行列表
        var listBox = document.createElement("div");
        listBox.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:260px;overflow-y:auto;";
        parsedRows.forEach(function (row) {
          var rc = document.createElement("label");
          rc.style.cssText = "display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:12px;" + (row.ownershipStatus === "out_of_project" ? "opacity:0.55;" : "");
          var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = Boolean(checkedMap[row._rowKey]);
          cb.addEventListener("change", function () { checkedMap[row._rowKey] = cb.checked; syncConfirmBtn(); });
          var txt = document.createElement("div"); txt.style.cssText = "flex:1;min-width:0;word-break:break-word;";
          var line1 = document.createElement("div");
          line1.style.fontWeight = "600";
          line1.textContent = [row.stake || "无桩号", row.direction || "待选方向", row.title].join(" · ");
          var line2 = document.createElement("div");
          line2.className = "text-muted";
          line2.style.fontSize = "11px";
          var stTag = row.duplicateStatus === "duplicate_active" || row.duplicateStatus === "duplicate"
            ? "活跃已存在"
            : (row.duplicateStatus === "matched_archived" ? (row.archivedReason || "曾归档/已撤场") : (row.historyNote || "新增"));
          line2.textContent = [row.ownershipNote || "本中队", stTag, row.contractor].filter(Boolean).join(" · ");
          txt.appendChild(line1); txt.appendChild(line2);
          rc.appendChild(cb); rc.appendChild(txt);
          listBox.appendChild(rc);
        });
        body.appendChild(listBox);
      }

      confirmBtn.addEventListener("click", function () {
        var picked = parsedRows.filter(function (r) { return Boolean(checkedMap[r._rowKey]); });
        if (picked.length === 0) { App.UI.showToast("请至少勾选 1 条记录", "warning"); return; }
        try {
          var meta = commitConstructionImportBatch(picked, {
            fileName: file.name, duplicateStrategy: dupStrategy, archivedStrategy: archivedStrategy,
            previewScope: { orgId: ctx.orgId, projectId: ctx.projectId, squadId: ctx.activeSquadId }
          });
          if (rememberChk && rememberChk.checked) {
            saveHeaderProfile(ctx.projectId, curSheet.headerFingerprint, colMap);
          }
          close();
          var bd = meta.breakdown || { active: 0, planned: 0, withdrawn: 0 };
          var totalDone = meta.createdIds.length + meta.updatedSnapshots.length;
          App.UI.showToast(
            "已导入 " + totalDone + " 条（在施/待查 " + bd.active + " · 待进场 " + bd.planned + " · 已撤场 " + bd.withdrawn +
            (meta.restoredCount > 0 ? (" · 恢复 " + meta.restoredCount) : "") +
            (meta.skippedCount > 0 ? (" · 跳过 " + meta.skippedCount) : "") + "）",
            "success"
          );
          if (typeof o.onImported === "function") o.onImported(meta);
          else if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
        } catch (err) {
          App.UI.showToast(String((err && err.message) || "导入失败"), "error");
        }
      });

      renderBody();
    }).catch(function (err) {
      App.UI.showToast("解析失败：" + String((err && err.message) || "未知错误"), "error");
    });
  }

  function openImportHistoryModal(options) {
    if (!App.UI || typeof App.UI.openModal !== "function") return;
    var o = options || {};
    var body = document.createElement("div");
    body.className = "section-stack";
    var closeRef = null;
    function draw() {
      body.textContent = "";
      var scope = getImportScope();
      var batches = loadBatches().filter(function (batch) {
        return !scope ? !hasCompleteImportScope(batch) : App.ProjectConfig.matchesScope(batch, scope);
      });
      if (batches.length === 0) {
        var empty = document.createElement("div"); empty.className = "text-muted"; empty.style.fontSize = "12.5px";
        empty.textContent = "暂无 Excel 导入记录";
        body.appendChild(empty);
        return;
      }
      batches.forEach(function (b) {
        var card = document.createElement("div");
        card.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;flex-wrap:wrap;";
        var info = document.createElement("div");
        info.style.fontSize = "12px";
        var t = document.createElement("div"); t.style.fontWeight = "600"; t.textContent = sanitizeCellText(b.fileName);
        var sub = document.createElement("div"); sub.className = "text-muted"; sub.style.fontSize = "11px";
        sub.textContent = "新增 " + (b.createdIds ? b.createdIds.length : 0) + " · 更新 " + (b.updatedSnapshots ? b.updatedSnapshots.length : 0) + " · " + new Date(b.createdAt).toLocaleString();
        info.appendChild(t); info.appendChild(sub);
        var blocked = getBatchScopeBlock(b, scope);
        if (blocked) {
          var hint = document.createElement("div");
          hint.className = "text-muted"; hint.textContent = blocked;
          info.appendChild(hint);
        }
        if (Array.isArray(b.rollbackConflicts) && b.rollbackConflicts.length) {
          var conflicts = document.createElement("ul");
          b.rollbackConflicts.forEach(function (conflict) {
            var item = document.createElement("li");
            item.textContent = (conflict.label || conflict.id) + "（" + conflict.type + "）：" + conflict.reason;
            conflicts.appendChild(item);
          });
          info.appendChild(conflicts);
        }
        var rbBtn = document.createElement("button");
        rbBtn.type = "button"; rbBtn.className = "btn btn-sm btn-danger-outline"; rbBtn.textContent = "一键回滚";
        rbBtn.disabled = Boolean(blocked);
        rbBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认回滚该导入批次？", "只撤销「" + sanitizeCellText(b.fileName) + "」中导入后未修改的记录。有现场修改或检查流水变化的记录将保留并列出。", { confirmText: "确认回滚", danger: true }).then(function (ok) {
            if (!ok) return;
            var res = rollbackConstructionImportBatch(b.batchId);
            draw();
            if (!res.ok) {
              App.UI.showToast(res.error, "error");
              return;
            }
            var summary = "已移除 " + res.removed + " 条，恢复 " + res.restored + " 条";
            App.UI.showToast(res.conflicts.length ? summary + "，保留 " + res.conflicts.length + " 条冲突，请查看清单" : summary,
              res.conflicts.length ? "warning" : "success");
            if (typeof o.onRolledBack === "function") o.onRolledBack(res);
            else if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
          }).catch(function (err) {
            App.UI.showToast(String((err && err.message) || "回滚失败，请重试"), "error");
          });
        });
        card.appendChild(info); card.appendChild(rbBtn);
        body.appendChild(card);
      });
    }
    draw();
    closeRef = App.UI.openModal({ title: "Excel 导入记录与回滚", bodyEl: body });
    return closeRef;
  }

  App.ConstructionExcelImport = {
    parseXlsxXmlSheet: parseXlsxXmlSheet,
    sanitizeCellText: sanitizeCellText,
    escapeFormulaForExport: escapeFormulaForExport,
    readWorkbookSafely: readWorkbookSafely,
    detectSheetAndHeader: detectSheetAndHeader,
    buildHeaderFingerprint: buildHeaderFingerprint,
    mapColumns: mapColumns,
    loadHeaderProfile: loadHeaderProfile,
    saveHeaderProfile: saveHeaderProfile,
    normalizeAndClassifyRow: normalizeAndClassifyRow,
    commitConstructionImportBatch: commitConstructionImportBatch,
    rollbackConstructionImportBatch: rollbackConstructionImportBatch,
    listImportBatches: loadBatches,
    openExcelImportModal: openExcelImportModal,
    openImportHistoryModal: openImportHistoryModal
  };
})(window);
