/**
 * GH-LZ-5-006 路产设施报修单号生成、12列 TSV/CSV 导出、报修发群与路产汇总弹窗。
 * 拆出自 issues.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _isClosed(status) { return status === "已闭环" || status === "已销号"; }
  function _getTags(item) {
    return App.Modules && App.Modules.issues && typeof App.Modules.issues.getIssueAutoTags === "function"
      ? App.Modules.issues.getIssueAutoTags(item)
      : (Array.isArray(item && item.autoTags) ? item.autoTags : []);
  }

  /**
   * 按指定日期（YYYY-MM-DD / 时间戳）预生成报修单号：TZS-GH-YYYYMMDD-XXX。
   * 自动扫描现有事件中同日期最大流水号并递增，不足 3 位左侧补 0。
   * @param {string|number|Date} dateVal
   * @param {Array<object>} issues
   * @returns {string}
   */
  function generateNextRepairNo(dateVal, issues) {
    let ymd = "";
    if (typeof dateVal === "string" && /^\d{4}-\d{2}-\d{2}/.test(dateVal.trim())) {
      ymd = dateVal.trim().slice(0, 10).replace(/-/g, "");
    } else {
      const d = dateVal ? (dateVal instanceof Date ? dateVal : new Date(dateVal)) : new Date();
      const safe = isNaN(d.getTime()) ? new Date() : d;
      ymd = String(safe.getFullYear()) + String(safe.getMonth() + 1).padStart(2, "0") + String(safe.getDate()).padStart(2, "0");
    }
    const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const noPrefix = String(sqCfg.repairNoPrefix || "TZS-GH").trim().toUpperCase().replace(/-+$/, "") || "TZS-GH";
    const prefix = noPrefix + "-" + ymd + "-";
    let maxSeq = 0;
    (Array.isArray(issues) ? issues : []).forEach(function (item) {
      const no = String((item && item.repairNo) || "").trim().toUpperCase();
      if (no.indexOf(prefix) === 0) {
        const tail = no.slice(prefix.length);
        const m = tail.match(/^(\d+)/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (!isNaN(n) && n > maxSeq) {
            maxSeq = n;
          }
        }
      }
    });
    return prefix + String(maxSeq + 1).padStart(3, "0");
  }

  /**
   * 将时间戳或日期对象转为 input[type="date"] 可用的 YYYY-MM-DD 字符串。
   * @param {string|number|Date} ts
   * @returns {string}
   */
  function toDateInputValue(ts) {
    if (typeof ts === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ts.trim())) {
      return ts.trim();
    }
    const d = ts ? (ts instanceof Date ? ts : new Date(ts)) : new Date();
    const safe = isNaN(d.getTime()) ? new Date() : d;
    return String(safe.getFullYear()) + "-" + String(safe.getMonth() + 1).padStart(2, "0") + "-" + String(safe.getDate()).padStart(2, "0");
  }

  /**
   * 将时间戳/日期字符串格式化为 WPS 表格常用的 YYYY/M/D 格式。
   * @param {string|number|Date} ts
   * @returns {string}
   */
  function formatSlashDate(ts) {
    if (!ts) {
      return "";
    }
    const d = ts instanceof Date ? ts : new Date(ts);
    if (isNaN(d.getTime())) {
      return "";
    }
    return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate();
  }

  /**
   * 提取事件的方向及桩号（供报修登记表 F 列使用）。
   * @param {object} item
   * @returns {string}
   */
  function getIssueDirectionAndStake(item) {
    const rawStake = String((item && item.stake) || "").trim();
    const desc = String((item && item.description) || "");
    const combined = rawStake + " " + desc;
    let dir = "";
    const dirMatch = combined.match(/(广州方向|广西方向|上行|下行|南行|北行|怀集方向|往广州|往广西|双向)/);
    if (dirMatch) {
      dir =
        App.Utils && typeof App.Utils.normalizeDirection === "function"
          ? App.Utils.normalizeDirection(dirMatch[1])
          : dirMatch[1];
    } else if (item) {
      const tags = _getTags(item);
      if (tags.indexOf("双向") !== -1) {
        dir = "双向";
      } else if (tags.indexOf("广州方向") !== -1) {
        dir =
          App.Utils && typeof App.Utils.normalizeDirection === "function"
            ? App.Utils.normalizeDirection("广州方向")
            : "广州方向";
      } else if (tags.indexOf("广西方向") !== -1) {
        dir =
          App.Utils && typeof App.Utils.normalizeDirection === "function"
            ? App.Utils.normalizeDirection("广西方向")
            : "广西方向";
      }
    }
    if (rawStake) {
      if (dirMatch && rawStake.indexOf(dirMatch[1]) !== -1) {
        return rawStake.replace(dirMatch[1], dir);
      }
      if (dir && rawStake.indexOf(dir) === -1) {
        return dir + rawStake;
      }
      return rawStake;
    }
    return dir;
  }

  /**
   * 构建《路产设施报修情况登记表》（GH-LZ-5-006）12 列字段数组（A~L）。
   * @param {object} item - 事件对象
   * @param {number} seq - 序号（从 1 开始）
   * @returns {Array<string>} 12 列字段
   */
  function buildRepairTableRowFields(item, seq) {
    const squadSettings =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : {};
    let defaultHandler = "";
    try {
      defaultHandler = String(global.localStorage.getItem("luzheng_default_repair_handler_v1") || "").trim();
    } catch (_) {}
    const closed = _isClosed(item && item.status);
    const repairNo = String((item && item.repairNo) || "").trim();
    const cleanCell = function (val) {
      return String(val == null ? "" : val).replace(/[\t\r\n]+/g, " ").trim();
    };
    return [
      String(seq || 1),
      cleanCell(squadSettings.squadName || ""),
      cleanCell((item && (item.repairReporter || item.shiftTeam)) || ""),
      cleanCell(repairNo),
      formatSlashDate((item && (item.repairDate || item.createdAt)) || ""),
      cleanCell(getIssueDirectionAndStake(item)),
      cleanCell(item && item.description),
      cleanCell((item && item.repairOpinion) || "无") || "无",
      cleanCell((item && item.repairHandler) || defaultHandler),
      closed ? formatSlashDate(item && item.closedAt) : "",
      closed ? "已修复" : "未修复",
      item && item.isUrge ? "是/ " + repairNo : ""
    ];
  }

  /**
   * 生成单条报修记录的 12 列 TSV 行（可直接粘贴进 WPS 表格）。
   * @param {object} item - 事件对象
   * @param {number} seq - 序号
   * @returns {string}
   */
  function buildRepairTableRowTsv(item, seq) {
    return buildRepairTableRowFields(item, seq).join("\t");
  }

  /**
   * 生成简洁的报修发群文本（如：【三中队报修】方向桩号，内容。单号：TZS-GH-XXXX @经办人）。
   * @param {object} item - 报修事件对象
   * @returns {string}
   */
  function buildRepairGroupText(item) {
    const sqCfg = App.Storage && typeof App.Storage.loadSquadSettings === "function" ? App.Storage.loadSquadSettings() : {};
    const squadName = String((item && item.squadName) || sqCfg.squadName || "三中队").trim();
    const loc = String(getIssueDirectionAndStake(item) || "").trim();
    let desc = String((item && item.description) || "").replace(/\s+/g, " ").trim().replace(/[。；;]+$/, "");
    if (loc && desc.indexOf(loc) === 0) {
      desc = desc.slice(loc.length).replace(/^[，,：:\s]+/, "");
    }
    const header = "【" + squadName + "报修" + (item && item.isUrge ? "·催修" : "") + "】";
    const body = [loc, desc].filter(Boolean).join("，");
    const repairNo = String((item && item.repairNo) || "").trim();
    const handler = String((item && item.repairHandler) || "").trim();
    const parts = [header + (body ? body + "。" : "")];
    if (repairNo) parts.push("单号：" + repairNo);
    if (handler) parts.push("@" + handler);
    return parts.join(" ");
  }

  /**
   * 导出全部报修类事件为《路产设施报修情况登记表》（GH-LZ-5-006）CSV 文件（UTF-8 BOM）。
   * @param {Array<object>} issues - 事件列表
   */
  function exportRepairTableCsv(issues) {
    const list = (issues || []).filter(function (item) {
      return item && (item.countAsDefectReport || item.repairNo);
    });
    if (list.length === 0) {
      App.UI.showToast("暂无已标记报修或填有报修单号的事件可导出", "info");
      return;
    }
    const headers = [
      "序号",
      "所属中队",
      "报修人",
      "报修单号",
      "报修日期",
      "方向及桩号",
      "报修内容",
      "养护处理意见",
      "养护经办人",
      "处理日期",
      "修复情况",
      "是否催修/原保修单号"
    ];
    const csvEscape = function (val) {
      const s = String(val == null ? "" : val);
      return "\"" + s.replace(/"/g, "\"\"") + "\"";
    };
    const rows = [headers.map(csvEscape).join(",")];
    list.forEach(function (item, idx) {
      rows.push(buildRepairTableRowFields(item, idx + 1).map(csvEscape).join(","));
    });
    const csvContent = "\uFEFF" + rows.join("\r\n");
    const dateStr = App.Utils && typeof App.Utils.formatDateOnly === "function"
      ? App.Utils.formatDateOnly(new Date())
      : formatSlashDate(new Date()).replace(/\//g, "-");
    App.Utils.triggerBlobDownload(
      csvContent,
      "路产设施报修情况登记表_" + dateStr + ".csv",
      "text/csv;charset=utf-8"
    );
    App.UI.showToast("已导出 " + list.length + " 条报修记录（CSV）", "success");
  }

  /**
   * 打开「路产损坏高频汇总报表」弹窗（按设施部位、原因/状态统计宗数与闭环率，一键复制月报文本）。
   * @param {Array<object>} issues
   */
  function openDamageStatsModal(issues) {
    const FACILITY_TAGS = ["隔离栅/编织网", "护栏", "排水设施", "伸缩缝", "泄水孔", "隧道壁/瓷砖", "交安标志", "坑槽"];
    const REASON_TAGS = ["自然损坏", "脱落", "堵塞", "事故/清障", "逃逸"];
    const now = new Date();
    const curMonthPrefix = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    let scope = "month"; // "month" | "all"

    const body = document.createElement("div");
    body.className = "section-stack";

    const switchRow = document.createElement("div");
    switchRow.style.display = "flex";
    switchRow.style.gap = "8px";
    const monthBtn = document.createElement("button");
    monthBtn.type = "button";
    monthBtn.textContent = "本月（" + curMonthPrefix + "）";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.textContent = "全部记录";
    switchRow.appendChild(monthBtn);
    switchRow.appendChild(allBtn);
    body.appendChild(switchRow);

    const kpiBox = document.createElement("div");
    kpiBox.style.display = "grid";
    kpiBox.style.gridTemplateColumns = "repeat(4, 1fr)";
    kpiBox.style.gap = "8px";
    body.appendChild(kpiBox);

    const detailBox = document.createElement("div");
    detailBox.className = "section-stack";
    body.appendChild(detailBox);

    let lastReportText = "";

    function calcBucket(list, tagList) {
      const counts = {};
      tagList.forEach(function (t) { counts[t] = { total: 0, closed: 0 }; });
      list.forEach(function (it) {
        const tags = _getTags(it);
        const closed = _isClosed(it.status);
        tagList.forEach(function (t) {
          if (tags.indexOf(t) !== -1) {
            counts[t].total += 1;
            if (closed) counts[t].closed += 1;
          }
        });
      });
      return tagList
        .map(function (t) { return { tag: t, total: counts[t].total, closed: counts[t].closed }; })
        .filter(function (x) { return x.total > 0; })
        .sort(function (a, b) { return b.total - a.total; });
    }

    function renderStats() {
      monthBtn.className = "btn btn-sm " + (scope === "month" ? "btn-primary" : "btn-outline");
      allBtn.className = "btn btn-sm " + (scope === "all" ? "btn-primary" : "btn-outline");

      const allList = (Array.isArray(issues) ? issues : []).filter(function (it) {
        if (!it) return false;
        const tags = _getTags(it);
        return Boolean(
          it.countAsDefectReport ||
          it.repairNo ||
          tags.indexOf("路产设施") !== -1 ||
          tags.indexOf("路面病害") !== -1 ||
          tags.indexOf("设施报修") !== -1
        );
      });

      const scoped = scope === "all"
        ? allList
        : allList.filter(function (it) {
            const dStr = String(it.repairDate || it.createdAt || "");
            if (/^\d{4}-\d{2}/.test(dStr)) {
              return dStr.slice(0, 7) === curMonthPrefix;
            }
            const d = new Date(it.createdAt);
            if (isNaN(d.getTime())) return false;
            return (d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")) === curMonthPrefix;
          });

      const total = scoped.length;
      const closedCount = scoped.filter(function (it) { return _isClosed(it.status); }).length;
      const openCount = total - closedCount;
      const rate = total > 0 ? Math.round((closedCount / total) * 100) + "%" : "0%";

      kpiBox.textContent = "";
      [
        ["总宗数", String(total)],
        ["已闭环", String(closedCount)],
        ["未闭环", String(openCount)],
        ["闭环率", rate]
      ].forEach(function (pair) {
        const card = document.createElement("div");
        card.style.padding = "8px 6px";
        card.style.textAlign = "center";
        card.style.borderRadius = "8px";
        card.style.background = "var(--bg-subtle)";
        card.style.border = "1px solid var(--border)";
        const num = document.createElement("div");
        num.style.fontSize = "18px";
        num.style.fontWeight = "800";
        num.style.color = "var(--primary)";
        num.textContent = pair[1];
        const lbl = document.createElement("div");
        lbl.className = "text-muted";
        lbl.style.fontSize = "11px";
        lbl.textContent = pair[0];
        card.appendChild(num);
        card.appendChild(lbl);
        kpiBox.appendChild(card);
      });

      const facRows = calcBucket(scoped, FACILITY_TAGS);
      const rsnRows = calcBucket(scoped, REASON_TAGS);

      detailBox.textContent = "";
      const drawSection = function (titleText, rows) {
        const box = document.createElement("div");
        box.style.padding = "10px";
        box.style.borderRadius = "8px";
        box.style.border = "1px solid var(--border)";
        box.style.background = "var(--bg-subtle)";
        const h = document.createElement("strong");
        h.style.display = "block";
        h.style.fontSize = "13px";
        h.style.marginBottom = "6px";
        h.textContent = titleText;
        box.appendChild(h);
        if (rows.length === 0) {
          const empty = document.createElement("div");
          empty.className = "text-muted";
          empty.style.fontSize = "12px";
          empty.textContent = "暂无命中记录";
          box.appendChild(empty);
        } else {
          rows.forEach(function (r) {
            const line = document.createElement("div");
            line.style.display = "flex";
            line.style.justifyContent = "space-between";
            line.style.fontSize = "13px";
            line.style.padding = "3px 0";
            const left = document.createElement("span");
            left.textContent = r.tag;
            const right = document.createElement("span");
            right.className = "text-muted";
            right.textContent = r.total + " 宗（闭环 " + r.closed + "）";
            line.appendChild(left);
            line.appendChild(right);
            box.appendChild(line);
          });
        }
        detailBox.appendChild(box);
      };

      drawSection("按设施部位汇总", facRows);
      drawSection("按原因 / 状态汇总", rsnRows);

      const reportLines = [
        "【路产损坏与报修汇总（" + (scope === "month" ? curMonthPrefix : "全部") + "）】",
        "总计：" + total + " 宗 · 已闭环：" + closedCount + " 宗 · 未闭环：" + openCount + " 宗 · 闭环率：" + rate
      ];
      if (facRows.length > 0) {
        reportLines.push("设施部位：" + facRows.map(function (r) { return r.tag + " " + r.total + "宗"; }).join("、"));
      }
      if (rsnRows.length > 0) {
        reportLines.push("原因/状态：" + rsnRows.map(function (r) { return r.tag + " " + r.total + "宗"; }).join("、"));
      }
      lastReportText = reportLines.join("\n");
    }

    monthBtn.addEventListener("click", function () { scope = "month"; renderStats(); });
    allBtn.addEventListener("click", function () { scope = "all"; renderStats(); });
    renderStats();

    const footer = document.createElement("div");
    footer.className = "modal-footer-row";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制汇总文本";
    footer.appendChild(closeBtn);
    footer.appendChild(copyBtn);

    const close = App.UI.openModal({
      title: "路产损坏高频汇总报表",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(lastReportText).then(function (ok) {
        App.UI.showToast(ok ? "已复制路产汇总文本，可直接粘贴月报" : "复制失败", ok ? "success" : "error");
      });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["issues-repair-tools"] = {
    generateNextRepairNo: generateNextRepairNo,
    toDateInputValue: toDateInputValue,
    formatSlashDate: formatSlashDate,
    getIssueDirectionAndStake: getIssueDirectionAndStake,
    buildRepairTableRowFields: buildRepairTableRowFields,
    buildRepairTableRowTsv: buildRepairTableRowTsv,
    buildRepairGroupText: buildRepairGroupText,
    exportRepairTableCsv: exportRepairTableCsv,
    openDamageStatsModal: openDamageStatsModal
  };
})(window);
