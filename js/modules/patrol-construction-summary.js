/**
 * 施工监管日/月统计汇总与报表弹窗模块。
 * 拆出自 patrol-checks.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _pc() { return (App.Modules && App.Modules["patrol-checks"]) || {}; }
  function getConstructionSites() {
    const project = App.ProjectConfig;
    const scope = project?.getScopeFilter?.();
    return (_pc().getConstructionSites?.() || []).filter(function (site) {
      return site && !site.deleted && !isNonLaneWork(site) && (!scope || !project.matchesScope || project.matchesScope(site, scope));
    });
  }
  function getShiftCtx() { return _pc().getShiftCtx ? _pc().getShiftCtx() : { date: "", shiftKey: "morning", shiftName: "早班" }; }
  function getConstructionState(s) { return _pc().getConstructionState(s); }
  function isNonLaneWork(s) { return _pc().isNonLaneWork ? _pc().isNonLaneWork(s) : false; }
  function normalizeDirection(raw) { return _pc().normalizeDirection ? _pc().normalizeDirection(raw) : String(raw || ""); }

  /**
   * 提取施工点“YYYY-MM-DD”日期字符串（用于当日/月度汇总归类）。
   * @param {number | string | undefined} tsOrText - 时间戳或文本
   * @returns {string} 日期字符串或空串
   */
  function toDateOnlyStr(tsOrText) {
    if (!tsOrText) return "";
    if (typeof tsOrText === "number" && Number.isFinite(tsOrText)) {
      return App.Utils.formatDateOnly(new Date(tsOrText));
    }
    const m = String(tsOrText).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) {
      return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
    }
    return "";
  }

  function getNoEntryDate(site) {
    if (site.noEntryReason === "已过期自动归档") return toDateOnlyStr(site.date || site.schedule);
    return toDateOnlyStr(site.updatedAt) || toDateOnlyStr(site.date || site.schedule);
  }

  /**
   * 计算指定日期的施工汇总（当日检查、当日未进场、正在撤场、已撤场）。
   * @param {string} dateStr - 目标日期 YYYY-MM-DD
   * @returns {object} 统计结果对象
   */
  function computeDailyConstructionSummary(dateStr) {
    const sites = getConstructionSites();
    const prefix = dateStr + "_";
    let checkedSitesCount = 0;
    let totalCheckCount = 0;
    let exitCheckCount = 0;
    const checkedItems = [];
    const notEnteredItems = [];
    const exitingItems = [];
    const exitedTodayItems = [];

    sites.forEach(function (s) {
      const state = getConstructionState(s);
      if (state === "no-entry") {
        const noEntryDate = getNoEntryDate(s);
        if (!noEntryDate || noEntryDate === dateStr) notEnteredItems.push(s);
        return;
      }
      if (state === "pending") return;
      const entryHits = (Array.isArray(s.countedShiftTokens) ? s.countedShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const exitHits = (Array.isArray(s.countedExitShiftTokens) ? s.countedExitShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const lastCheckedToday = s.lastCheckShiftDate === dateStr;
      if (entryHits.length > 0 || exitHits.length > 0 || lastCheckedToday) {
        checkedSitesCount += 1;
        totalCheckCount += entryHits.length + exitHits.length;
        exitCheckCount += exitHits.length;
        checkedItems.push(s);
      }
      if (state === "exiting") {
        exitingItems.push(s);
      }
      if (state === "withdrawn" && (toDateOnlyStr(s.exitedAt) === dateStr || exitHits.length > 0 || toDateOnlyStr(s.updatedAt) === dateStr)) {
        exitedTodayItems.push(s);
      }
    });

    return {
      date: dateStr,
      checkedSitesCount: checkedSitesCount,
      totalCheckCount: totalCheckCount,
      exitCheckCount: exitCheckCount,
      notEnteredCount: notEnteredItems.length,
      exitingCount: exitingItems.length,
      exitedTodayCount: exitedTodayItems.length,
      checkedItems: checkedItems,
      notEnteredItems: notEnteredItems,
      exitingItems: exitingItems,
      exitedTodayItems: exitedTodayItems
    };
  }

  /**
   * 计算指定月份的施工月度汇总。
   * @param {string} monthStr - 目标月份 YYYY-MM
   * @returns {object} 月度统计结果对象
   */
  function computeMonthlyConstructionSummary(monthStr) {
    const sites = getConstructionSites();
    const prefix = monthStr + "-";
    let totalSites = 0;
    let checkedSitesCount = 0;
    let totalCheckCount = 0;
    let notEnteredCount = 0;
    let exitedCount = 0;
    let rectifyTotal = 0;
    let rectifyPending = 0;

    sites.forEach(function (s) {
      const state = getConstructionState(s);
      const entryHits = (Array.isArray(s.countedShiftTokens) ? s.countedShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const exitHits = (Array.isArray(s.countedExitShiftTokens) ? s.countedExitShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const createdInMonth = toDateOnlyStr(s.createdAt).indexOf(prefix) === 0;
      const updatedInMonth = toDateOnlyStr(s.updatedAt).indexOf(prefix) === 0;
      const checkedInMonth = state !== "pending" && state !== "no-entry" && (
        entryHits.length > 0 || exitHits.length > 0 || String(s.lastCheckShiftDate || "").indexOf(prefix) === 0);
      const noEntryInMonth = state === "no-entry" && getNoEntryDate(s).startsWith(prefix);
      const related = createdInMonth || updatedInMonth || checkedInMonth || noEntryInMonth;

      if (related) {
        totalSites += 1;
      }
      if (checkedInMonth) {
        checkedSitesCount += 1;
        totalCheckCount += entryHits.length + exitHits.length;
      }
      if (noEntryInMonth) {
        notEnteredCount += 1;
      }
      if (state === "withdrawn" && related) {
        exitedCount += 1;
      }
      (Array.isArray(s.rectifyLogs) ? s.rectifyLogs : []).forEach(function (r) {
        if (r && String(r.shiftDate || "").indexOf(prefix) === 0) {
          rectifyTotal += 1;
          if (!r.resolved) rectifyPending += 1;
        }
      });
    });

    return {
      month: monthStr,
      totalSites: totalSites,
      checkedSitesCount: checkedSitesCount,
      totalCheckCount: totalCheckCount,
      notEnteredCount: notEnteredCount,
      exitedCount: exitedCount,
      rectifyTotal: rectifyTotal,
      rectifyPending: rectifyPending
    };
  }

  /**
   * 打开「施工检查汇总（当日 / 月度）」弹窗。
   * @returns {void}
   */
  function openConstructionSummaryModal() {
    const ctx = getShiftCtx();
    let mode = "daily";
    let selectedDate = ctx.date;
    let selectedMonth = String(ctx.date || App.Utils.formatDateOnly(new Date())).slice(0, 7);

    const body = document.createElement("div");
    body.className = "section-stack";

    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";

    const pickerWrap = document.createElement("div");
    const contentWrap = document.createElement("div");
    contentWrap.className = "section-stack";

    function buildSummaryText() {
      if (mode === "daily") {
        const d = computeDailyConstructionSummary(selectedDate);
        const lines = [
          "【施工检查日报 · " + d.date + "】",
          "· 已检查占道施工：" + d.checkedSitesCount + " 处（共 " + d.totalCheckCount + " 次，含撤场 " + d.exitCheckCount + " 次）",
          "· 当日未进场：" + d.notEnteredCount + " 处",
          "· 正在撤场 / 已撤场：" + d.exitingCount + " 处 / " + d.exitedTodayCount + " 处"
        ];
        if (d.notEnteredItems.length > 0) {
          lines.push("");
          lines.push("未进场明细：");
          d.notEnteredItems.forEach(function (s, idx) {
            lines.push((idx + 1) + ". " + [s.stake || "", normalizeDirection(s.direction), s.title || "涉路施工"].filter(Boolean).join(" "));
          });
        }
        return lines.join("\n");
      }
      const m = computeMonthlyConstructionSummary(selectedMonth);
      return [
        "【施工检查月报 · " + m.month + "】",
        "· 涉及占道施工：" + m.totalSites + " 处",
        "· 已检查施工：" + m.checkedSitesCount + " 处（累计 " + m.totalCheckCount + " 次）",
        "· 本月未进场：" + m.notEnteredCount + " 处",
        "· 本月已撤场：" + m.exitedCount + " 处",
        "· 施工整改：" + m.rectifyTotal + " 条（待整改 " + m.rectifyPending + " 条）"
      ].join("\n");
    }

    function renderStatGrid(cards) {
      const grid = document.createElement("div");
      grid.className = "stats-grid";
      cards.forEach(function (c) {
        const box = document.createElement("div");
        box.className = "stat-card";
        const lbl = document.createElement("div");
        lbl.className = "stat-label";
        lbl.textContent = c.label;
        const val = document.createElement("div");
        val.className = "stat-value";
        if (c.color) val.style.color = c.color;
        val.textContent = c.value;
        box.appendChild(lbl);
        box.appendChild(val);
        grid.appendChild(box);
      });
      return grid;
    }

    function renderContent() {
      modeSwitch.textContent = "";
      [
        { key: "daily", label: "当日汇总" },
        { key: "monthly", label: "月度汇总" }
      ].forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (mode === t.key ? " is-active" : "");
        b.textContent = t.label;
        b.addEventListener("click", function () {
          mode = t.key;
          renderContent();
        });
        modeSwitch.appendChild(b);
      });

      pickerWrap.textContent = "";
      contentWrap.textContent = "";

      if (mode === "daily") {
        const di = document.createElement("input");
        di.type = "date";
        di.className = "form-control";
        di.value = selectedDate;
        di.addEventListener("change", function () {
          selectedDate = di.value || ctx.date;
          renderContent();
        });
        pickerWrap.appendChild(App.UI.createFormGroup("选择汇总日期", di));

        const d = computeDailyConstructionSummary(selectedDate);
        contentWrap.appendChild(
          renderStatGrid([
            { label: "当日已检查", value: d.checkedSitesCount + " 处" },
            { label: "检查总次(含撤场)", value: d.totalCheckCount + " 次" },
            { label: "当日未进场", value: d.notEnteredCount + " 处", color: d.notEnteredCount > 0 ? "var(--danger)" : "" },
            { label: "正在撤场 / 已撤场", value: d.exitingCount + " / " + d.exitedTodayCount }
          ])
        );

        const listTitle = document.createElement("div");
        listTitle.className = "text-muted";
        listTitle.style.fontWeight = "600";
        listTitle.textContent = "未进场施工清单（" + d.notEnteredItems.length + " 处）";
        contentWrap.appendChild(listTitle);

        if (d.notEnteredItems.length === 0) {
          const okDiv = document.createElement("div");
          okDiv.className = "backup-status-ok";
          okDiv.textContent = "当日无未进场施工点。";
          contentWrap.appendChild(okDiv);
        } else {
          d.notEnteredItems.forEach(function (s) {
            const row = document.createElement("div");
            row.className = "card";
            row.style.padding = "10px 12px";
            row.textContent = (s.stake ? s.stake + " " : "") + normalizeDirection(s.direction) + " · " + (s.title || "涉路施工");
            contentWrap.appendChild(row);
          });
        }
      } else {
        const mi = document.createElement("input");
        mi.type = "month";
        mi.className = "form-control";
        mi.value = selectedMonth;
        mi.addEventListener("change", function () {
          selectedMonth = mi.value || selectedMonth;
          renderContent();
        });
        pickerWrap.appendChild(App.UI.createFormGroup("选择汇总月份", mi));

        const m = computeMonthlyConstructionSummary(selectedMonth);
        contentWrap.appendChild(
          renderStatGrid([
            { label: "本月涉及施工", value: m.totalSites + " 处" },
            { label: "本月已检查", value: m.checkedSitesCount + " 处 / " + m.totalCheckCount + " 次" },
            { label: "本月未进场", value: m.notEnteredCount + " 处", color: m.notEnteredCount > 0 ? "var(--danger)" : "" },
            { label: "本月已撤场", value: m.exitedCount + " 处" }
          ])
        );

        const rectInfo = document.createElement("div");
        rectInfo.className = "card";
        rectInfo.style.padding = "10px 12px";
        rectInfo.textContent = "本月施工问题整改记录：共 " + m.rectifyTotal + " 条（待整改 " + m.rectifyPending + " 条）";
        contentWrap.appendChild(rectInfo);
      }
    }

    body.appendChild(modeSwitch);
    body.appendChild(pickerWrap);
    body.appendChild(contentWrap);
    renderContent();

    const footer = document.createDocumentFragment();
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制汇总文本";
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(buildSummaryText()).then(function (ok) {
        App.UI.showToast(ok ? "已复制施工汇总文本" : "复制失败", ok ? "success" : "error");
      });
    });
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";
    footer.appendChild(copyBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "施工检查汇总（当日 / 月度）",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  // 内部两视图：construction（施工检查） / serviceArea（服务区检查）；沿线顺路已移至「事件跟踪」
  let activeView = "construction";
  let onlyMySquad = true; // 默认仅看本中队辖区桩号范围内的施工点
  let nonLaneExpanded = false; // 「不占道 / 移动作业（备查）」默认折叠
  let nonLaneKeyword = "";

  App.Modules = App.Modules || {};
  App.Modules["patrol-construction-summary"] = {
    toDateOnlyStr: toDateOnlyStr,
    computeDailyConstructionSummary: computeDailyConstructionSummary,
    computeMonthlyConstructionSummary: computeMonthlyConstructionSummary,
    openConstructionSummaryModal: openConstructionSummaryModal
  };
})(window);
