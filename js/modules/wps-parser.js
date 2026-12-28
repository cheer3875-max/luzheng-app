/**
 * WPS 18/19 列施工报备计划与微信群文本智能解析模块（纯函数，无状态）。
 * 拆出自 patrol-checks.js，便于独立维护与单元测试。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 从一段微信施工报备文字中智能提取一条或多条施工计划（桩号、方向、时段、内容）。
   * @param {string} rawText - 粘贴的原始文本
   * @returns {Array<{stake: string, direction: string, title: string, schedule: string, contractor: string}>} 解析出的施工计划数组
   */
  /**
   * 标准状态机式 TSV（Tab \t 分隔）解析器：
   * - 单元格以双引号 " 开头时，直到配对的闭合 " 为止，中间的换行符均视为同一单元格内容，不会误切行；
   * - 连续两个 "" 转义为一个 "。
   * @param {string} rawText - 原始粘贴文本
   * @returns {Array<string[]>} 二维行/列数组
   */
  function parseTsvRows(rawText) {
    const src = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"' && cell.length === 0) {
        inQuotes = true;
      } else if (ch === "\t") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        if (row.some(function (c) { return c.trim() !== ""; })) {
          rows.push(row);
        }
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    if (row.some(function (c) { return c.trim() !== ""; })) {
      rows.push(row);
    }

    // 合并从微信/WPS粘贴时未加双引号的单元格内换行（如 “2026/12/28-\n2026/12/29”、“张博\n13756424302”）
    const merged = [];
    for (let r = 0; r < rows.length; r += 1) {
      const cur = rows[r];
      const firstTrim = String(cur[0] || "").trim();
      const startsNewRecord = /^\d{1,4}$/.test(firstTrim) && cur.length >= 2;
      if (merged.length > 0 && !startsNewRecord) {
        const prev = merged[merged.length - 1];
        const prevIsShort = prev.length < 19;
        const prevEndsWithDash = /[-–—/]\s*$/.test(String(prev[prev.length - 1] || ""));
        const curStartsWithDateOrPhone = /^(?:\d{4}[/\-]\d{1,2}|1\d{10}|\d{1,2}:\d{2})/.test(firstTrim);
        if (prevIsShort && (prevEndsWithDash || curStartsWithDateOrPhone || prev.length + cur.length - 1 <= 20)) {
          prev[prev.length - 1] = String(prev[prev.length - 1] || "").trim() + " " + String(cur[0] || "").trim();
          for (let c = 1; c < cur.length; c += 1) {
            prev.push(cur[c]);
          }
          continue;
        }
      }
      merged.push(cur);
    }
    return merged;
  }

  function cleanCellText(val) {
    return String(val || "")
      .replace(/\r?\n+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function cleanPhoneBreaks(val) {
    // 清理如 18617311\n911 被断行的手机号，同时保留姓名与号码之间的空格/冒号
    let txt = String(val || "").replace(/\r?\n+/g, " ").trim();
    txt = txt.replace(/(\d)\s+(\d)/g, "$1$2");
    txt = txt.replace(/(\d)\s+(\d)/g, "$1$2");
    return txt.replace(/\s{2,}/g, " ").trim();
  }

  function parseConstructionPlanText(rawText) {
    const raw = String(rawText || "");
    if (!raw.trim()) {
      return [];
    }

    const stakeRe = /[kK]\s*\d+(?:\+\d{1,4})?(?:\s*[-~至到]\s*[kK]?\s*\d+(?:\+\d{1,4})?)?/;
    const timeRe = /(?:\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\s*|\d{1,2}月\d{1,2}日\s*|\d{1,2}[\/\-]\d{1,2}\s*)?\d{1,2}[:：]\d{2}\s*[-~至到]\s*\d{1,2}[:：]\d{2}/;
    const headerRowRe = /序号|施工区域|作业内容|施工单位|占用路面|安全员/;
    const phoneRe = /1[3-9]\d{9}/;
    const namePhoneRe = /([\u4e00-\u9fa5·]{2,4})\s*[:：]?\s*(1[3-9]\d{9})/;
    const companyRe = /(?:施工单位[:：]?\s*)?([\u4e00-\u9fa5A-Za-z0-9]{2,24}(?:有限公司|工程公司|养护中心|养护公司|项目部|工程队|交通局|公司))/;
    const safetyRe = /(?:安全员|现场负责人|联系人|负责人)[:：]?\s*([\u4e00-\u9fa5·]{2,5})/;

    function mapDirection(txt, fallback) {
      const s = String(txt || "").trim();
      const dm =
        App.Utils && typeof App.Utils.getDirectionMapping === "function"
          ? App.Utils.getDirectionMapping()
          : { ascLabel: "广州方向", descLabel: "广西方向" };
      if (!s) {
        return fallback !== undefined ? fallback : dm.ascLabel;
      }
      if (/双向|双幅|两侧/.test(s)) return "双向";
      if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
        const res = App.Utils.normalizeDirection(s);
        if (res && (res === dm.ascLabel || res === dm.descLabel || res === "双向")) {
          return res;
        }
      }
      // 兼容默认常见简称
      if (/南行|广向|往广州|广州方向|肇庆方向|三水方向|上行/.test(s)) return dm.ascLabel;
      if (/北行|桂向|往广西|广西方向|怀集方向|贺州方向|下行/.test(s)) return dm.descLabel;
      return fallback !== undefined ? fallback : s;
    }

    const tsvRows = parseTsvRows(raw);
    const hasStructuredTable = tsvRows.some(function (r) {
      return r.length >= 15;
    });

    if (hasStructuredTable) {
      const results = [];
      tsvRows.forEach(function (cols) {
        const joined = cols.join(" ");
        const stakeCell = cleanCellText(cols[9]);
        // 跳过表头行与无桩号空行
        if (!stakeRe.test(stakeCell) && headerRowRe.test(joined)) {
          return;
        }
        if (cols.length < 15) {
          return;
        }

        const dateStr = cleanCellText(cols[1]);
        const timeRange = cleanCellText(cols[2]).replace(/：/g, ":");
        const schedule = [dateStr, timeRange].filter(Boolean).join(" ");
        const workTypeCol = cleanCellText(cols[3]); // D 列：作业类型（如 移动 / 临时 / 短期 / 长期）
        const company = cleanCellText(cols[4]);
        const stakeRaw = stakeCell.replace(/\s+/g, "").toUpperCase();
        const dirRaw = cleanCellText(cols[10]);
        const direction = mapDirection(dirRaw, "广州方向");
        const lanes = cleanCellText(cols[11]);
        const siteLead = cleanPhoneBreaks(cols[12]);
        const safetyCol = cleanPhoneBreaks(cols[13]); // N 列优先作为安全员
        const workersCol = cleanCellText(cols[14]); // O 列：现场作业人员（仅备查/搜索）
        const vehiclesCol = cleanCellText(cols[15]); // P 列：作业车辆车牌（仅备查/搜索）
        const jobContent = cleanCellText(cols[16]); // Q 列为作业内容（排除 O/P 人员与车辆）
        const reporterCol = cleanPhoneBreaks(cols[17]); // R 列仅作备查
        const remarkCol = cleanCellText(cols[18]); // S 列：备注

        const nonLaneRe = /移动保洁|扫路车|日常巡查|临时清障|喷洒农药|绿化修剪/;
        const isNonLane = workTypeCol.indexOf("移动") !== -1 || nonLaneRe.test(jobContent);

        const npMatch = safetyCol.match(namePhoneRe);
        const pMatch = npMatch ? [npMatch[2]] : safetyCol.match(phoneRe);
        const safetyOfficer = npMatch ? npMatch[1].trim() : safetyCol.replace(phoneRe, "").replace(/[:：]/g, "").trim();
        const phone = pMatch ? pMatch[0] : "";

        const contractorParts = [];
        if (company) contractorParts.push(company);
        if (safetyCol) {
          contractorParts.push("安全员:" + safetyCol);
        }

        if (!stakeRaw && !jobContent && !company) {
          return;
        }

        results.push({
          stake: stakeRaw,
          direction: direction,
          directionMatched: Boolean(dirRaw),
          title: jobContent || "涉路施工作业",
          schedule: schedule,
          workType: workTypeCol,
          lanes: lanes,
          company: company,
          siteLead: siteLead,
          safetyOfficer: safetyOfficer,
          phone: phone,
          workers: workersCol,
          vehicles: vehiclesCol,
          remark: remarkCol,
          reporter: reporterCol,
          isNonLane: isNonLane,
          contractor: contractorParts.join(" ")
        });
      });
      return results;
    }

    // 非表格文本兜底解析（列数 < 10 的微信群纯文字 / 短行）
    const plainLines = raw
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map(function (l) { return l.trim(); })
      .filter(Boolean)
      .filter(function (l) {
        return !(!stakeRe.test(l) && /^(?=.*(?:序号|编号))(?=.*(?:方向|桩号|施工单位|施工内容|时间|时段))/.test(l));
      });
    if (plainLines.length === 0) {
      return [];
    }

    const stakeLines = plainLines.filter(function (l) { return stakeRe.test(l); });
    const chunks = stakeLines.length >= 2 ? stakeLines : [plainLines.join(" ")];

    return chunks
      .map(function (chunk) {
        const clean = chunk.replace(/^\d+[\.、）)]\s*/, "").replace(/\t+/g, " ").trim();
        const sMatch = clean.match(stakeRe);
        const tMatch = clean.match(timeRe);
        const npMatch = clean.match(namePhoneRe);
        const pMatch = npMatch ? [npMatch[2]] : clean.match(phoneRe);
        const cMatch = clean.match(companyRe);
        const safeMatch = clean.match(safetyRe);

        const stake = sMatch ? sMatch[0].replace(/\s+/g, "").toUpperCase() : "";
        const schedule = tMatch ? tMatch[0].replace(/：/g, ":").trim() : "";
        const direction = mapDirection(clean, "");
        const phone = pMatch ? pMatch[0] : "";
        const companyName = cMatch ? cMatch[1].trim() : "";
        const safetyName = (npMatch && npMatch[1])
          ? npMatch[1].trim()
          : (safeMatch ? safeMatch[1].trim() : "");

        const contractorParts = [];
        if (companyName) contractorParts.push(companyName);
        if (safetyName || phone) {
          contractorParts.push("安全员:" + [safetyName, phone].filter(Boolean).join(" "));
        }

        let rest = clean;
        if (sMatch) rest = rest.replace(sMatch[0], " ");
        if (tMatch) rest = rest.replace(tMatch[0], " ");
        if (npMatch) rest = rest.replace(npMatch[0], " ");
        else if (pMatch) rest = rest.replace(pMatch[0], " ");
        if (cMatch) rest = rest.replace(cMatch[0], " ");
        if (safeMatch) rest = rest.replace(safeMatch[0], " ");
        rest = rest
          .replace(/上行|下行|南行|北行|广向|桂向|双向|往广西方向|往广州方向|广西方向|广州方向|往广西|往广州|施工单位|安全员|现场负责人|负责人|联系人/g, " ")
          .replace(/^[\s,，;；:：｜|\-]+|[\s,，;；:：｜|\-]+$/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();

        return {
          stake: stake,
          direction: direction || "广州方向",
          directionMatched: Boolean(direction),
          title: rest || "",
          schedule: schedule,
          lanes: "",
          company: companyName,
          safetyOfficer: safetyName,
          phone: phone,
          contractor: contractorParts.join(" ")
        };
      })
      .filter(function (item) {
        return Boolean(item.stake || item.title || item.company || item.phone);
      });
  }

  App.Modules = App.Modules || {};
  App.Modules["wps-parser"] = {
    parseTsvRows: parseTsvRows,
    cleanCellText: cleanCellText,
    cleanPhoneBreaks: cleanPhoneBreaks,
    parseConstructionPlanText: parseConstructionPlanText
  };
})(window);
