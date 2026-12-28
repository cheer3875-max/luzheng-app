(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DIRECTIONS = ["广州方向", "广西方向", "双向"];
  // 全局小设置：撤场核查是否计入当班「检查施工点」次数（默认开启，贴合三中队；其他中队可关闭）
  const EXIT_COUNT_STORAGE_KEY = "luzheng_construction_exit_counts_v1";

  function loadExitCountsAsCheck() {
    try {
      const val = global.localStorage.getItem(EXIT_COUNT_STORAGE_KEY);
      if (val === "false") {
        return false;
      }
    } catch (_) {
      // 忽略异常
    }
    return true;
  }

  function saveExitCountsAsCheck(enabled) {
    try {
      global.localStorage.setItem(EXIT_COUNT_STORAGE_KEY, enabled ? "true" : "false");
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 从施工点 schedule / date 字段提取标准日期字符串 YYYY-MM-DD（支持 2026/12/27、2026-12-27、12月27日 等）。
   * @param {object} site - 施工点对象
   * @returns {string} YYYY-MM-DD 或空串
   */
  function extractConstructionDateStr(site) {
    if (!site || typeof site !== "object") return "";
    const text = String(site.date || site.schedule || "").trim();
    if (!text) return "";
    const full = /(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/.exec(text);
    if (full) {
      return full[1] + "-" + String(full[2]).padStart(2, "0") + "-" + String(full[3]).padStart(2, "0");
    }
    return "";
  }

  /**
   * 判断施工点日期是否严格大于今天（即未来日期报备计划，如明日 2026/12/27）。
   * @param {object} site - 施工点对象
   * @returns {"none"|"tomorrow"|"future"}
   */
  function getFuturePlanKind(site) {
    const siteDate = extractConstructionDateStr(site);
    if (!siteDate) return "none";
    const today = App.Utils.formatDateOnly(new Date());
    if (siteDate <= today) return "none";
    const tDate = new Date(today + "T00:00:00");
    const sDate = new Date(siteDate + "T00:00:00");
    const diffDays = Math.round((sDate - tDate) / 86400000);
    return diffDays === 1 ? "tomorrow" : "future";
  }

  function isFutureConstructionSite(site) {
    return getFuturePlanKind(site) !== "none";
  }

  /**
   * 判断施工点报备日期是否严格早于今天（过期计划）。
   * 仅用于自动归档「从未进场」的过期报备；已进场未撤场的施工必须保留移交跟进。
   * @param {object} site - 施工点对象
   * @returns {boolean}
   */
  function isPastConstructionSite(site) {
    const siteDate = extractConstructionDateStr(site);
    if (!siteDate) return false;
    const today = App.Utils.formatDateOnly(new Date());
    return siteDate < today;
  }

  function getEntryStatus(site) {
    if (!site) return "未进场";
    if (site.entryStatus === "不进场") return "不进场";
    return site.entryStatus === "已进场" ? "已进场" : "未进场";
  }

  function getExitStatus(site) {
    if (!site) return "未撤场";
    if (site.status === "已结束" || site.exitStatus === "已撤场") return "已撤场";
    if (site.exitStatus === "正在撤场") return "正在撤场";
    return "未撤场";
  }

  /**
   * 计算施工点的唯一主状态徽章，避免“未进场”和“在施”同时出现造成混淆。
   * 只有点击确认已进场后，才会显示为「在施」。
   * @param {object} site - 施工点对象
   * @returns {{label: string, tone: string}} 主状态标签与样式色调
   */
  function getDisplayStatusBadge(site) {
    const entry = getEntryStatus(site);
    const exit = getExitStatus(site);
    if (exit === "未进场（已归档）" || site.entryStatus === "不进场") {
      if (site.noEntryReason === "已过期自动归档") {
        return { label: "已过期（自动归档）", tone: "neutral" };
      }
      return { label: "未进场（已归档）", tone: "neutral" };
    }
    if (exit === "已撤场") {
      return { label: "已撤场", tone: "neutral" };
    }
    if (site && site.status === "待整改") {
      return { label: "待整改", tone: "danger" };
    }
    if (exit === "正在撤场") {
      return { label: "正在撤场", tone: "warning" };
    }
    if (entry !== "已进场") {
      const fKind = getFuturePlanKind(site);
      if (fKind === "tomorrow") {
        return { label: "未到时间 / 明日计划", tone: "neutral" };
      }
      if (fKind === "future") {
        return { label: "未到时间 / 计划", tone: "neutral" };
      }
      return { label: "未进场", tone: "neutral" };
    }
    return { label: "在施", tone: "primary" };
  }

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
      if (!s) return;
      const entry = getEntryStatus(s);
      const exit = getExitStatus(s);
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
      if (exit !== "已撤场" && entry !== "已进场") {
        notEnteredItems.push(s);
      }
      if (exit === "正在撤场") {
        exitingItems.push(s);
      }
      if (exit === "已撤场" && (toDateOnlyStr(s.exitedAt) === dateStr || exitHits.length > 0 || toDateOnlyStr(s.updatedAt) === dateStr)) {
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
      if (!s) return;
      const entryHits = (Array.isArray(s.countedShiftTokens) ? s.countedShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const exitHits = (Array.isArray(s.countedExitShiftTokens) ? s.countedExitShiftTokens : []).filter(function (t) {
        return typeof t === "string" && t.indexOf(prefix) === 0;
      });
      const createdInMonth = toDateOnlyStr(s.createdAt).indexOf(prefix) === 0;
      const updatedInMonth = toDateOnlyStr(s.updatedAt).indexOf(prefix) === 0;
      const checkedInMonth =
        entryHits.length > 0 || exitHits.length > 0 || String(s.lastCheckShiftDate || "").indexOf(prefix) === 0;
      const related = createdInMonth || updatedInMonth || checkedInMonth;

      if (related) {
        totalSites += 1;
      }
      if (checkedInMonth) {
        checkedSitesCount += 1;
        totalCheckCount += entryHits.length + exitHits.length;
      }
      if (getExitStatus(s) !== "已撤场" && getEntryStatus(s) !== "已进场" && related) {
        notEnteredCount += 1;
      }
      if (getExitStatus(s) === "已撤场" && related) {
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
          "【当日施工检查汇总 · " + d.date + "】",
          "当日已检查施工：" + d.checkedSitesCount + " 处（计 " + d.totalCheckCount + " 次，含已撤场 " + d.exitCheckCount + " 次）",
          "当日未进场施工：" + d.notEnteredCount + " 处",
          "正在撤场：" + d.exitingCount + " 处 ｜ 当日已撤场：" + d.exitedTodayCount + " 处"
        ];
        if (d.notEnteredItems.length > 0) {
          lines.push("未进场明细：" + d.notEnteredItems.map(function (s) { return (s.stake || "") + (s.title || ""); }).join("；"));
        }
        return lines.join("\n");
      }
      const m = computeMonthlyConstructionSummary(selectedMonth);
      return [
        "【月度施工检查汇总 · " + m.month + "】",
        "本月涉及施工点：" + m.totalSites + " 处",
        "本月已检查施工：" + m.checkedSitesCount + " 处（累计检查 " + m.totalCheckCount + " 次）",
        "当前未进场施工：" + m.notEnteredCount + " 处",
        "本月已撤场：" + m.exitedCount + " 处",
        "本月施工整改：" + m.rectifyTotal + " 条（待整改 " + m.rectifyPending + " 条）"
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
            { label: "当前未进场", value: m.notEnteredCount + " 处", color: m.notEnteredCount > 0 ? "var(--danger)" : "" },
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
  let siteFilter = "active"; // "active"（在施+待整改） | "planned"（待进场/计划） | "rectify"（待整改） | "ended"（已结束）
  let onlyMySquad = true; // 默认仅看本中队辖区桩号范围内的施工点
  let nonLaneExpanded = false; // 「不占道 / 移动作业（备查）」默认折叠
  let nonLaneKeyword = "";

  function isNonLaneWork(site) {
    if (!site || typeof site !== "object") {
      return false;
    }
    if (site.isNonLane === true || site.jobCategory === "nonLane") {
      return true;
    }
    const lanesText = String(site.lanes || "");
    if (lanesText.indexOf("不占道") !== -1) {
      return true;
    }
    const typeText = String(site.termType || "") + " " + String(site.workType || "");
    if (typeText.indexOf("移动") !== -1) {
      return true;
    }
    const titleText = String(site.title || "");
    return /移动保洁|扫路车|日常巡查|临时清障|喷洒农药|绿化修剪/.test(titleText);
  }

  /**
   * 将单桩号或区间桩号（如 K2659+600-K2659+050、K2593+000-2592+350）解析为升序米数区间 [min, max]。
   * @param {string} stakeStr - 桩号文本
   * @returns {[number, number] | null}
   */
  function parseStakeRangeMeters(stakeStr) {
    const raw = String(stakeStr || "").trim();
    const matches = [];
    const re = /[kK]?\s*(\d+)(?:\s*\+\s*(\d{1,4}))?/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const km = parseInt(m[1], 10);
      const meters = m[2] ? parseInt(m[2], 10) : 0;
      if (Number.isFinite(km) && Number.isFinite(meters)) {
        matches.push(km * 1000 + meters);
      }
      if (matches.length >= 2) break;
    }
    if (matches.length === 0) return null;
    if (matches.length === 1) return [matches[0], matches[0]];
    return [Math.min(matches[0], matches[1]), Math.max(matches[0], matches[1])];
  }

  /**
   * 读取「中队与路段自定义设置」中的管辖起止桩号并转换为 [minMeters, maxMeters]。
   * @returns {[number, number]}
   */
  function getJurisdictionRangeMeters() {
    let minStr = "K2658+639";
    let maxStr = "K2706+000";
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      const cfg = App.Storage.loadSquadSettings();
      if (cfg) {
        if (cfg.jurisdictionMin) minStr = cfg.jurisdictionMin;
        if (cfg.jurisdictionMax) maxStr = cfg.jurisdictionMax;
      }
    }
    const rMin = parseStakeRangeMeters(minStr);
    const rMax = parseStakeRangeMeters(maxStr);
    const a = rMin ? rMin[0] : 2658639;
    const b = rMax ? rMax[1] : 2706000;
    return [Math.min(a, b), Math.max(a, b)];
  }

  /**
   * 判断施工点桩号是否与本中队管辖桩号区间存在交集（跨界施工也视为本中队）。
   * 若桩号无法解析（空或纯文字），默认返回 true 避免误隐藏。
   * @param {string} stakeStr - 施工桩号或区间
   * @returns {boolean}
   */
  function isStakeInJurisdiction(stakeStr) {
    const range = parseStakeRangeMeters(stakeStr);
    if (!range) return true;
    const jRange = getJurisdictionRangeMeters();
    return range[0] <= jRange[1] && range[1] >= jRange[0];
  }
  let siteSort = "stake_asc"; // "stake_asc" | "stake_desc" | "updated"
  let saFilter = "all"; // "all" | "pending"（待整改） | "shift"（本班记录）
  let routeOrder = "asc"; // "asc"（广州方向：从小到大） | "desc"（广西方向：从大到小）
  let routeDirFilter = "全部"; // "全部" | "广州方向" | "广西方向"
  let routeIncludeNormalCz = false;
  // 巡查路线特殊场景开关（平时关闭不占空间，雨天防汛或节假日一键点亮顺路提醒高危点位）
  let routeRainMode = false;
  let routeHolidayMode = false;

  /**
   * 规范化方向文案，向后兼容历史数据中的“上行/下行/两侧”。
   * 广州方向对应桩号从小到大，广西方向对应桩号从大到小。
   * @param {string} raw - 原始方向文本
   * @returns {"广州方向"|"广西方向"|"双向"} 规范化方向
   */
  function normalizeDirection(raw) {
    if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
      const normalized = App.Utils.normalizeDirection(raw);
      if (normalized) {
        return normalized;
      }
      const dm = typeof App.Utils.getDirectionMapping === "function" ? App.Utils.getDirectionMapping() : null;
      return dm ? dm.ascLabel : "广州方向";
    }
    const s = String(raw || "").trim();
    if (s === "下行" || s === "广西方向" || s === "往广西" || s === "往广西方向") {
      return "广西方向";
    }
    if (s === "上行" || s === "广州方向" || s === "往广州" || s === "往广州方向") {
      return "广州方向";
    }
    if (s === "两侧" || s === "双向" || s === "双幅") {
      return "双向";
    }
    return s || "广州方向";
  }

  /**
   * 兜底获取动态施工点数组。
   * @returns {Array<object>} 施工点列表
   */
  function getConstructionSites() {
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }
    if (!Array.isArray(data.constructionSites)) {
      data.constructionSites = [];
    }
    // 自动纠偏：
    // 1）未来日期（如明日）且无用户手动确认进场标记 → 强制恢复为「未进场」
    // 2）已过期日期（严格早于今天）且从未进场 → 自动归档为「不进场（已过期自动归档）」，不干扰今日施工与巡查路线
    let autoArchivedAny = false;
    data.constructionSites.forEach(function (s) {
      if (!s || typeof s !== "object") return;
      if (s.status === "已结束" || s.exitStatus === "已撤场" || s.entryStatus === "不进场") return;
      if (isFutureConstructionSite(s) && !s.manualEnteredAt) {
        s.entryStatus = "未进场";
        if (s.status === "在施") {
          s.status = "未进场";
        }
      } else if (isPastConstructionSite(s) && getEntryStatus(s) !== "已进场" && !s.manualEnteredAt) {
        s.entryStatus = "不进场";
        s.status = "已结束";
        s.noEntryReason = "已过期自动归档";
        s.updatedAt = Date.now();
        autoArchivedAny = true;
      }
    });
    if (autoArchivedAny && App.Storage && typeof App.Storage.saveData === "function") {
      try { App.Storage.saveData(data); } catch (_) {}
    }
    return data.constructionSites;
  }

  /**
   * 兜底获取服务区检查记录数组。
   * @returns {Array<object>} 服务区检查记录列表
   */
  function getServiceAreaLogs() {
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }
    if (!Array.isArray(data.serviceAreaLogs)) {
      data.serviceAreaLogs = [];
    }
    return data.serviceAreaLogs;
  }

  /**
   * 获取当前当班日期与班次上下文。
   * @returns {{date: string, shiftKey: string, token: string}} 当班上下文与唯一班次标识
   */
  function getShiftCtx() {
    const sm = App.Modules && App.Modules["shift-stats"];
    const ctx =
      sm && typeof sm.getCurrentShiftContext === "function"
        ? sm.getCurrentShiftContext()
        : { date: App.Utils.formatDateOnly(new Date()), shiftKey: "morning" };
    return {
      date: ctx.date,
      shiftKey: ctx.shiftKey,
      token: ctx.date + "_" + ctx.shiftKey
    };
  }

  /**
   * 生成简短“MM-DD HH:mm”时间字符串。
   * @param {Date} [d=new Date()] - 时间对象
   * @returns {string} 格式化时间
   */
  function shortNow(d) {
    return App.Utils.formatMonthDayTime ? App.Utils.formatMonthDayTime(d || new Date()) : App.Utils.formatDateTime(d || new Date());
  }

  /**
   * 解析文本或对象中的主桩号数值（复用 issues.parseStakeValue 保证全站排序一致）。
   * @param {string | object} raw - 文本或对象
   * @returns {number | null} 公里数值或 null
   */
  function parseStakeNum(raw) {
    if (App.Modules && App.Modules.issues && typeof App.Modules.issues.parseStakeValue === "function") {
      if (typeof raw === "string") {
        return App.Modules.issues.parseStakeValue(raw);
      }
      if (raw && typeof raw === "object") {
        return App.Modules.issues.parseStakeValue({
          stake: raw.stake,
          description: raw.title || raw.description || raw.areaName || "",
          note: raw.schedule || raw.note || ""
        });
      }
    }
    const text = typeof raw === "string" ? raw : (raw && raw.stake) || "";
    const m = String(text).match(/[kK]\s*(\d+(?:\.\d+)?)\s*(?:\+\s*(\d{1,4}))?/);
    if (m) {
      return Number(m[1]) + (m[2] ? Number(m[2]) / 1000 : 0);
    }
    return null;
  }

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
    return rows;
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

  /**
   * 格式化单条施工点为易发群的报备信息文本。
   * @param {object} site - 施工点对象
   * @returns {string}
   */
  /**
   * 推算当前班次的下一班名称：早班 → 中班，中班 → 晚班，晚班 → 早班。
   * @param {string} shiftKey - 当前班次键
   * @returns {string} 下一班名称
   */
  function getNextShiftName(shiftKey) {
    if (shiftKey === "morning") return "中班";
    if (shiftKey === "middle") return "晚班";
    if (shiftKey === "night") return "早班";
    return "中班";
  }

  /**
   * 扫描全部「已进场但未撤场（在施 / 正在撤场 / 待整改）」的施工点，
   * 自动生成移交下一班跟进撤场的标准交接文案。
   * 若施工点已标记「已撤场」或「不进场（已归档）」，则自动排除避免重复移交。
   * @param {string} [shiftKey="morning"] - 当前班次键
   * @returns {string[]} 移交文案数组
   */
  function buildConstructionHandoverLines(shiftKey) {
    const nextShift = getNextShiftName(shiftKey);
    const sites = getConstructionSites();
    const lines = [];
    sites.forEach(function (s) {
      if (!s) return;
      if (isNonLaneWork(s)) return;
      if (getEntryStatus(s) !== "已进场") return;
      if (s.status === "已结束") return;
      if (getExitStatus(s) === "已撤场") return;
      const dir = normalizeDirection(s.direction || "");
      const stake = String(s.stake || "").trim();
      const title = String(s.title || "涉路施工作业").trim();
      lines.push("移交" + nextShift + "跟进" + dir + stake + title + "路面占道施工撤场情况");
    });
    return lines;
  }

  /**
   * 打开「标记不进场并归档」轻量弹窗（支持快捷标签：天气原因 / 临时取消 / 其他）。
   * @param {object} site - 施工点对象
   * @returns {void}
   */
  function openNoEntryModal(site) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("div");
    tip.className = "text-muted";
    tip.style.fontSize = "13px";
    tip.textContent = "确认将「" + [site.direction, site.stake, site.title].filter(Boolean).join(" ") + "」标记为未进场并归档？";
    body.appendChild(tip);

    let selectedReason = "";
    const reasonInput = document.createElement("input");
    reasonInput.type = "text";
    reasonInput.className = "form-control";
    reasonInput.placeholder = "原因备注（选填，也可直接点上方快捷标签）";

    const chipRow = document.createElement("div");
    chipRow.style.display = "flex";
    chipRow.style.flexWrap = "wrap";
    chipRow.style.gap = "8px";
    const chipBtns = [];
    ["天气原因", "临时取消", "其他"].forEach(function (r) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = r;
      b.addEventListener("click", function () {
        selectedReason = r;
        reasonInput.value = r;
        chipBtns.forEach(function (x) {
          x.el.classList.toggle("is-active", x.label === r);
        });
      });
      chipBtns.push({ label: r, el: b });
      chipRow.appendChild(b);
    });
    body.appendChild(chipRow);
    body.appendChild(App.UI.createFormGroup("不进场原因（选填）", reasonInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "确认归档";
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "标记不进场（归档）",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    okBtn.addEventListener("click", function () {
      const reason = reasonInput.value.trim() || selectedReason || "";
      site.entryStatus = "不进场";
      site.status = "已结束";
      site.exitStatus = "未进场（已归档）";
      site.noEntryReason = reason;
      site.updatedAt = Date.now();
      App.commitData();
      close();
      App.UI.showToast(
        reason ? "已标记为未进场归档（" + reason + "）" : "已标记为未进场并归档",
        "info"
      );
    });
  }

  function parseStartStakeMeters(stakeStr) {
    const raw = String(stakeStr || "").trim();
    const m = /[kK]?\s*(\d+)(?:\s*\+\s*(\d{1,4}))?/.exec(raw);
    if (!m) {
      return null;
    }
    const km = parseInt(m[1], 10);
    const meters = m[2] ? parseInt(m[2], 10) : 0;
    if (!Number.isFinite(km) || !Number.isFinite(meters)) {
      return null;
    }
    return km * 1000 + meters;
  }

  function formatSingleConstructionText(site) {
    const s = site || {};
    const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
    const lines = ["【涉路施工报备信息】" + (isLt ? " [长期]" : "")];
    lines.push("位置：" + [s.direction ? normalizeDirection(s.direction) : "", s.stake || ""].filter(Boolean).join(" "));
    lines.push("内容：" + (s.title || "涉路施工作业"));
    if (s.schedule) {
      lines.push("时段：" + s.schedule);
    }
    if (s.contractor) {
      lines.push("施工单位/安全员：" + s.contractor);
    }
    return lines.join("\n");
  }

  /**
   * 按方向分组并按起始桩号数值排序批量格式化施工报备汇总（不含「当前状态」）：
   * - 升序方向（默认广州方向）：从小到大升序
   * - 降序方向（默认广西方向）：从大到小降序
   * @param {Array<object>} sites - 当前筛选后的施工点数组
   * @returns {string}
   */
  function formatFilteredConstructionSummary(sites) {
    const list = Array.isArray(sites) ? sites : [];
    const dm =
      App.Utils && typeof App.Utils.getDirectionMapping === "function"
        ? App.Utils.getDirectionMapping()
        : { ascLabel: "广州方向", descLabel: "广西方向" };
    const ascGroup = [];
    const descGroup = [];
    const other = [];

    list.forEach(function (s) {
      if (!s) return;
      const dir = s.direction ? normalizeDirection(s.direction) : "";
      if (dir === dm.ascLabel) {
        ascGroup.push(s);
      } else if (dir === dm.descLabel) {
        descGroup.push(s);
      } else {
        other.push(s);
      }
    });

    function sortByStake(arr, asc) {
      return arr.slice().sort(function (a, b) {
        const va = parseStartStakeMeters(a.stake);
        const vb = parseStartStakeMeters(b.stake);
        if (va === null && vb === null) return 0;
        if (va === null) return 1;
        if (vb === null) return -1;
        return asc ? va - vb : vb - va;
      });
    }

    function formatRow(s) {
      const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
      const parts = [
        (isLt ? "[长期] " : "") + (s.stake || ""),
        s.title || "涉路施工作业"
      ];
      if (s.schedule) parts.push("时段：" + s.schedule);
      if (s.contractor) parts.push("施工单位/安全员：" + s.contractor);
      return parts.filter(Boolean).join(" | ");
    }

    const sections = ["【当班涉路施工报备汇总（共 " + list.length + " 处）】"];
    const sortedAsc = sortByStake(ascGroup, true);
    const sortedDesc = sortByStake(descGroup, false);
    const sortedOther = sortByStake(other, true);

    if (sortedAsc.length > 0) {
      sections.push("");
      sections.push("▶ " + dm.ascLabel + "（" + sortedAsc.length + " 处）");
      sortedAsc.forEach(function (s) {
        sections.push(formatRow(s));
      });
    }
    if (sortedDesc.length > 0) {
      sections.push("");
      sections.push("▶ " + dm.descLabel + "（" + sortedDesc.length + " 处）");
      sortedDesc.forEach(function (s) {
        sections.push(formatRow(s));
      });
    }
    if (sortedOther.length > 0) {
      sections.push("");
      sections.push("▶ 双向/其他（" + sortedOther.length + " 处）");
      sortedOther.forEach(function (s) {
        sections.push(formatRow(s));
      });
    }

    return sections.join("\n");
  }

  /**
   * 联动当班统计中的「检查施工点（个）」与「纠正违规（次）」（不触碰 26 项外业清单）。
   * 同一施工点在同一班次内仅首次检查时 +1 个施工点，防止重复点击多记点位数；每次问题整改均累加纠正违规次数。
   * @param {object} site - 施工点对象
   * @param {number} correctedDelta - 本次纠正违规增量（0 或 1）
   * @returns {{checkedAdded: number, correctedAdded: number}} 实际联动增量
   */
  function syncConstructionCheckToShift(site, correctedDelta) {
    const ctx = getShiftCtx();
    if (!Array.isArray(site.countedShiftTokens)) {
      site.countedShiftTokens = [];
    }
    let checkedAdd = 0;
    // 仅在施工点已进场时才自动计入当班「检查施工点」次数
    if (getEntryStatus(site) === "已进场" && site.countedShiftTokens.indexOf(ctx.token) === -1) {
      site.countedShiftTokens.push(ctx.token);
      checkedAdd = 1;
    }
    const corrAdd = Number(correctedDelta) > 0 ? Math.floor(Number(correctedDelta)) : 0;

    const sm = App.Modules && App.Modules["shift-stats"];
    if ((checkedAdd > 0 || corrAdd > 0) && sm && typeof sm.adjustConstructionStats === "function") {
      sm.adjustConstructionStats(ctx.date, ctx.shiftKey, checkedAdd, corrAdd);
    }
    return { checkedAdded: checkedAdd, correctedAdded: corrAdd };
  }

  /**
   * 撤场检查独立计次：开启「撤场计入检查次数」时，同一班次内查了进场又查了撤场共算 2 次。
   * 使用独立令牌 `${date}_${shift}_exit` 去重，防止连点重复累加。
   * @param {object} site - 施工点对象
   * @returns {number} 本次实际新增的检查次数（0 或 1）
   */
  function syncConstructionExitToShift(site) {
    if (!loadExitCountsAsCheck()) {
      return 0;
    }
    const ctx = getShiftCtx();
    if (!Array.isArray(site.countedExitShiftTokens)) {
      site.countedExitShiftTokens = [];
    }
    const exitToken = ctx.token + "_exit";
    if (site.countedExitShiftTokens.indexOf(exitToken) !== -1) {
      return 0;
    }
    site.countedExitShiftTokens.push(exitToken);
    const sm = App.Modules && App.Modules["shift-stats"];
    if (sm && typeof sm.adjustConstructionStats === "function") {
      sm.adjustConstructionStats(ctx.date, ctx.shiftKey, 1, 0);
    }
    return 1;
  }

  function confirmConstructionEntry(site) {
    site.entryStatus = "已进场";
    site.status = "在施";
    site.manualEnteredAt = Date.now();
    site.enteredAt = shortNow();
    site.updatedAt = Date.now();
    App.commitData();
    App.UI.showToast("已确认进场，检查后将自动计入当班「检查施工点」", "success");
  }

  function setConstructionExitStatus(site, nextExit) {
    site.exitStatus = nextExit;
    const nowText = shortNow();
    let added = 0;
    if (nextExit === "正在撤场") {
      site.exitingAt = nowText;
      if (site.status === "已结束") {
        site.status = "在施";
      }
      // 仅「已撤场」计入撤场检查次数，“正在撤场”只做状态标记并结转下一班跟进
      site.updatedAt = Date.now();
      App.commitData();
      App.UI.showToast("已标记「正在撤场」（不计次），将自动带入下一班跟进", "info");
      return;
    }
    if (nextExit === "已撤场") {
      site.exitedAt = nowText;
      site.status = "已结束";
      added = syncConstructionExitToShift(site);
      site.updatedAt = Date.now();
      App.commitData();
      App.UI.showToast(
        added > 0 ? "已标记「已撤场」（当班检查 +1 个）并归档" : "已归档为撤场结束",
        "success"
      );
      return;
    }
    site.updatedAt = Date.now();
    App.commitData();
  }

  /**
   * 打开「新增 / 编辑施工点」弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原对象
   * @param {object | null} [prefill=null] - 粘贴识别后的预填对象
   * @returns {void}
   */
  function openConstructionModal(existing, prefill) {
    const isEdit = Boolean(existing);
    const pre = !isEdit && prefill && typeof prefill === "object" ? prefill : null;
    const form = document.createElement("div");

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K2615+300 或 K2610-K2612";
    stakeInput.value = isEdit ? existing.stake || "" : (pre && pre.stake) || "";
    form.appendChild(App.UI.createFormGroup("施工桩号 / 区间", stakeInput, { required: true }));

    let selectedDir = isEdit
      ? normalizeDirection(existing.direction)
      : pre && pre.direction
        ? normalizeDirection(pre.direction)
        : "广州方向";
    const dirRow = document.createElement("div");
    dirRow.className = "cz-dir-grid";
    function renderDirs() {
      dirRow.textContent = "";
      DIRECTIONS.forEach(function (d) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-dir-btn" + (selectedDir === d ? " is-active" : "");
        btn.textContent = d;
        btn.addEventListener("click", function () {
          selectedDir = d;
          renderDirs();
        });
        dirRow.appendChild(btn);
      });
    }
    renderDirs();
    form.appendChild(App.UI.createFormGroup("方向 / 幅别", dirRow));

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "如：路面坑槽修补、交安护栏更换、绿化修剪";
    titleInput.value = isEdit ? existing.title || "" : (pre && pre.title) || "";
    form.appendChild(App.UI.createFormGroup("施工内容 / 类型", titleInput, { required: true }));

    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const scheduleInput = document.createElement("input");
    scheduleInput.type = "text";
    scheduleInput.className = "form-control";
    scheduleInput.placeholder = "选填，如：08:00-17:30";
    scheduleInput.value = isEdit ? existing.schedule || "" : (pre && pre.schedule) || "";

    const contractorInput = document.createElement("input");
    contractorInput.type = "text";
    contractorInput.className = "form-control";
    contractorInput.placeholder = "选填，单位或现场负责人电话";
    contractorInput.value = isEdit ? existing.contractor || "" : (pre && pre.contractor) || "";

    row2.appendChild(App.UI.createFormGroup("计划作业时段（选填）", scheduleInput));
    row2.appendChild(App.UI.createFormGroup("施工单位/负责人（选填）", contractorInput));
    form.appendChild(row2);

    const row3 = document.createElement("div");
    row3.className = "form-row-2";

    const lanesInput = document.createElement("input");
    lanesInput.type = "text";
    lanesInput.className = "form-control";
    lanesInput.placeholder = "选填，如：超车道 / 慢车道、应急车道";
    lanesInput.value = isEdit ? existing.lanes || "" : (pre && pre.lanes) || "";

    const termSelect = document.createElement("select");
    termSelect.className = "form-control";
    ["临时", "短期", "长期"].forEach(function (t) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t + (t === "长期" ? "（挂起，中班提醒询问进度/转场）" : "");
      termSelect.appendChild(opt);
    });
    const initTerm = isEdit
      ? existing.isLongTerm || /长期/.test(String(existing.termType || ""))
        ? "长期"
        : /临时/.test(String(existing.termType || ""))
          ? "临时"
          : "短期"
      : pre && /长期/.test(String(pre.termType || ""))
        ? "长期"
        : pre && /临时/.test(String(pre.termType || ""))
          ? "临时"
          : "短期";
    termSelect.value = initTerm;

    row3.appendChild(App.UI.createFormGroup("占用车道（选填）", lanesInput));
    row3.appendChild(App.UI.createFormGroup("施工周期", termSelect));
    form.appendChild(row3);

    // 显式的「长期施工」标记开关，与「施工周期」下拉框双向联动
    const longTermWrap = document.createElement("label");
    longTermWrap.className = "inline-check-row";
    longTermWrap.style.margin = "2px 0 6px";
    const longTermCb = document.createElement("input");
    longTermCb.type = "checkbox";
    longTermCb.className = "routine-checkbox";
    longTermCb.style.marginTop = "0";
    longTermCb.checked = initTerm === "长期";
    const longTermSpan = document.createElement("span");
    longTermSpan.textContent = "标记为长期施工（卡片显示「长期」徽章，跨日交接/清理默认保留）";
    longTermWrap.appendChild(longTermCb);
    longTermWrap.appendChild(longTermSpan);
    form.appendChild(longTermWrap);

    let prevNonLongTerm = initTerm === "长期" ? "短期" : initTerm;
    termSelect.addEventListener("change", function () {
      if (termSelect.value === "长期") {
        longTermCb.checked = true;
      } else {
        prevNonLongTerm = termSelect.value || "短期";
        longTermCb.checked = false;
      }
    });
    longTermCb.addEventListener("change", function () {
      termSelect.value = longTermCb.checked ? "长期" : prevNonLongTerm;
    });

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存施工点";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑施工点信息" : "登记在施 / 计划施工点",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const stake = stakeInput.value.trim();
      const title = titleInput.value.trim();
      if (!stake) {
        App.UI.showToast("请填写施工桩号或区间", "warning");
        stakeInput.focus();
        return;
      }
      if (!title) {
        App.UI.showToast("请填写施工内容", "warning");
        titleInput.focus();
        return;
      }

      const sites = getConstructionSites();
      const now = Date.now();
      const selectedTerm = termSelect.value || "短期";
      const isLongTerm = selectedTerm === "长期";
      if (isEdit) {
        existing.stake = stake;
        existing.direction = selectedDir;
        existing.title = title;
        existing.schedule = scheduleInput.value.trim();
        existing.contractor = contractorInput.value.trim();
        existing.lanes = lanesInput.value.trim();
        existing.termType = selectedTerm;
        existing.isLongTerm = isLongTerm;
        existing.updatedAt = now;
      } else {
        sites.unshift({
          id: App.Utils.generateId("csite"),
          stake: stake,
          direction: selectedDir,
          title: title,
          schedule: scheduleInput.value.trim(),
          contractor: contractorInput.value.trim(),
          lanes: lanesInput.value.trim(),
          termType: selectedTerm,
          isLongTerm: isLongTerm,
          relocationHistory: [],
          status: "未进场",
          entryStatus: "未进场",
          exitStatus: "未撤场",
          lastCheckedAt: "",
          lastCheckShiftDate: "",
          lastCheckShiftKey: "",
          lastCheckResult: "",
          countedShiftTokens: [],
          countedExitShiftTokens: [],
          rectifyLogs: [],
          createdAt: now,
          updatedAt: now
        });
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "施工点已更新" : "已登记施工点（默认未进场，确认进场后可计入检查）", "success");
    });

    global.requestAnimationFrame(function () {
      if (!stakeInput.value) {
        stakeInput.focus();
      }
    });
  }

  /**
   * 规范化单个施工点的转场历史记录数组，兼容旧数据缺失该字段的情况。
   * @param {object} site - 施工点对象
   * @returns {Array<{time: string, oldDirection: string, oldStake: string, newDirection: string, newStake: string, note: string}>}
   */
  function getRelocationHistory(site) {
    if (!site || !Array.isArray(site.relocationHistory)) {
      return [];
    }
    return site.relocationHistory.filter(function (x) {
      return x && typeof x === "object";
    });
  }

  /**
   * 打开「施工一键转场」弹窗：更新施工方向与桩号，保留原轨迹写入 relocationHistory，
   * 并触发全局重新渲染使「当班情况 → 巡查路线分段视图」自动重新归属路段。
   * @param {object} site - 待转场的施工点对象
   * @returns {void}
   */
  function openRelocateConstructionModal(site) {
    if (!site) return;
    if (!(site.isLongTerm || /长期/.test(String(site.termType || "")))) {
      App.UI.showToast("仅长期施工支持转场，请先在编辑中标记为长期施工", "warning");
      return;
    }
    const oldDir = normalizeDirection(site.direction);
    const oldStake = String(site.stake || "").trim();

    const body = document.createElement("div");
    body.className = "section-stack";

    // 只读对照：当前方向与桩号
    const curBox = document.createElement("div");
    curBox.className = "card";
    curBox.style.padding = "10px 12px";
    curBox.style.background = "var(--surface-muted, var(--bg-page))";
    const curTitle = document.createElement("div");
    curTitle.className = "text-muted";
    curTitle.style.fontSize = "12px";
    curTitle.textContent = "当前位置（转场前 · 只读对照）";
    const curVal = document.createElement("div");
    curVal.style.fontWeight = "700";
    curVal.style.marginTop = "4px";
    curVal.textContent = oldDir + " · " + (oldStake || "未填桩号") + (site.title ? "（" + site.title + "）" : "");
    curBox.appendChild(curTitle);
    curBox.appendChild(curVal);
    body.appendChild(curBox);

    // 新方向（默认同当前，可选 广州方向 / 广西方向 / 双向）
    let newDir = oldDir;
    const dirRow = document.createElement("div");
    dirRow.className = "cz-dir-grid";
    function renderRelocDirs() {
      dirRow.textContent = "";
      DIRECTIONS.forEach(function (d) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-dir-btn" + (newDir === d ? " is-active" : "");
        btn.textContent = d;
        btn.addEventListener("click", function () {
          newDir = d;
          renderRelocDirs();
        });
        dirRow.appendChild(btn);
      });
    }
    renderRelocDirs();
    body.appendChild(App.UI.createFormGroup("新方向", dirRow));

    // 新起止桩号（必填）
    const newStakeInput = document.createElement("input");
    newStakeInput.type = "text";
    newStakeInput.className = "form-control";
    newStakeInput.placeholder = "如：K2685+200-K2686+500 或 K2685+200";
    newStakeInput.value = "";
    body.appendChild(App.UI.createFormGroup("新起止桩号", newStakeInput, { required: true }));

    // 转场备注（选填）
    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "选填，如：推进至下一作业段、移至对幅";
    body.appendChild(App.UI.createFormGroup("转场备注（选填）", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认转场";

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "施工一键转场",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      const nextStake = newStakeInput.value.trim();
      if (!nextStake) {
        App.UI.showToast("请填写新起止桩号", "warning");
        newStakeInput.focus();
        return;
      }
      if (newDir === oldDir && nextStake === oldStake) {
        App.UI.showToast("新方向和新桩号与当前完全相同，请修改后再转场", "warning");
        newStakeInput.focus();
        return;
      }

      if (!Array.isArray(site.relocationHistory)) {
        site.relocationHistory = [];
      }
      site.relocationHistory.push({
        time: shortNow(),
        oldDirection: oldDir,
        oldStake: oldStake,
        newDirection: newDir,
        newStake: nextStake,
        note: noteInput.value.trim()
      });
      site.direction = newDir;
      site.stake = nextStake;
      site.updatedAt = Date.now();

      // commitData 会持久化至 localStorage 并触发当前视图（含巡查路线分段视图）自动重新计算与刷新
      App.commitData();
      close();
      App.UI.showToast("已完成转场，已更新为 " + newDir + " " + nextStake, "success");
    });

    global.requestAnimationFrame(function () {
      newStakeInput.focus();
    });
  }

  /**
   * 打开专属「粘贴 WPS 内容」批量识别导入弹窗：
   * 兼容 WPS 表格（Tab \t 分隔多行）与 WPS 文档（空格/标点分隔），移除文件上传入口，
   * 支持解析预览勾选/微调后一键入库，缺失字段标橙色提示不阻断导入。
   * @returns {void}
   */
  function openPasteConstructionModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.style.fontSize = "13px";
    tip.textContent = "直接从 WPS 表格（选中多行复制）或 WPS 文档中复制粘贴到此处，自动按行/制表符识别（自动跳过表头行）。";
    body.appendChild(tip);

    const textarea = document.createElement("textarea");
    textarea.className = "form-control";
    textarea.rows = 5;
    textarea.placeholder = "直接粘贴 WPS 表格多行或 WPS 文档报备文字…\n示例：K2659+600-K2659+050\t北行\t2026/12/26 7:00-17:30\t中交瑞通路桥养护科技有限公司\t刘耀芳 13925117332\t抢修慢车道桥面伸缩缝";
    body.appendChild(App.UI.createFormGroup("粘贴 WPS 报备内容", textarea, { required: true }));

    const previewBox = document.createElement("div");
    previewBox.className = "section-stack";
    previewBox.hidden = true;
    body.appendChild(previewBox);

    let lastEntries = [];

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const parseBtn = document.createElement("button");
    parseBtn.type = "button";
    parseBtn.className = "btn btn-secondary";
    parseBtn.textContent = "识别预览";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认导入（0 条）";
    confirmBtn.hidden = true;

    function refreshConfirmBtnCount() {
      const count = lastEntries.filter(function (e) { return e.checked; }).length;
      confirmBtn.textContent = "确认导入（" + count + " 条）";
      confirmBtn.disabled = count === 0;
    }

    function renderPreview() {
      previewBox.textContent = "";
      const raw = textarea.value.trim();
      if (!raw) {
        lastEntries = [];
        previewBox.hidden = true;
        confirmBtn.hidden = true;
        return;
      }
      lastEntries = parseConstructionPlanText(raw).map(function (p) {
        // 不占道/移动作业不做中队桩号强拦截，默认勾选允许导入备查
        const inScope = p.isNonLane ? true : isStakeInJurisdiction(p.stake);
        return { checked: inScope, inScope: inScope, isNonLane: Boolean(p.isNonLane), data: p };
      });
      if (lastEntries.length === 0) {
        previewBox.hidden = false;
        confirmBtn.hidden = true;
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = "未能识别出有效施工点，请检查粘贴内容。";
        previewBox.appendChild(empty);
        return;
      }
      previewBox.hidden = false;
      confirmBtn.hidden = false;
      refreshConfirmBtnCount();

      const inCount = lastEntries.filter(function (e) { return e.inScope; }).length;
      const outCount = lastEntries.length - inCount;
      const head = document.createElement("div");
      head.style.fontWeight = "700";
      head.style.fontSize = "13px";
      head.textContent =
        "共识别 " + lastEntries.length + " 条，本中队辖区 " + inCount + " 条（已默认勾选），非本中队 " + outCount + " 条（已跳过）";
      previewBox.appendChild(head);

      lastEntries.forEach(function (entry, idx) {
        const p = entry.data;
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "8px 10px";
        card.style.display = "flex";
        card.style.flexDirection = "column";
        card.style.gap = "6px";
        if (!entry.inScope) {
          card.style.opacity = "0.68";
        }

        const topRow = document.createElement("div");
        topRow.style.display = "flex";
        topRow.style.alignItems = "center";
        topRow.style.gap = "6px";
        topRow.style.flexWrap = "wrap";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = entry.checked;
        cb.addEventListener("change", function () {
          entry.checked = cb.checked;
          refreshConfirmBtnCount();
        });

        const dirSel = document.createElement("select");
        dirSel.className = "form-control";
        dirSel.style.width = "92px";
        dirSel.style.padding = "4px 6px";
        dirSel.style.height = "30px";
        dirSel.style.fontSize = "12px";
        ["广州方向", "广西方向", "双向"].forEach(function (d) {
          const o = document.createElement("option");
          o.value = d;
          o.textContent = d;
          dirSel.appendChild(o);
        });
        dirSel.value = p.direction || "广州方向";
        dirSel.addEventListener("change", function () {
          p.direction = dirSel.value;
        });

        const stakeIn = document.createElement("input");
        stakeIn.type = "text";
        stakeIn.className = "form-control";
        stakeIn.placeholder = "桩号（未识别）";
        stakeIn.value = p.stake || "";
        stakeIn.style.flex = "1";
        stakeIn.style.height = "30px";
        stakeIn.style.fontSize = "12px";
        stakeIn.style.padding = "4px 6px";
        if (!p.stake) stakeIn.style.borderColor = "#EA580C";
        stakeIn.addEventListener("input", function () {
          p.stake = stakeIn.value.trim();
        });

        const numTag = document.createElement("span");
        numTag.className = "text-muted";
        numTag.style.fontSize = "12px";
        numTag.style.fontWeight = "700";
        numTag.textContent = "#" + (idx + 1);

        topRow.appendChild(cb);
        topRow.appendChild(numTag);
        if (entry.isNonLane) {
          topRow.appendChild(App.UI.createBadge("不占道·备查", "neutral"));
        } else if (!entry.inScope) {
          topRow.appendChild(App.UI.createBadge("非本中队辖区", "warning"));
        }
        topRow.appendChild(dirSel);
        topRow.appendChild(stakeIn);
        card.appendChild(topRow);

        const titleIn = document.createElement("input");
        titleIn.type = "text";
        titleIn.className = "form-control";
        titleIn.placeholder = "施工内容（未识别，可手动补全）";
        titleIn.value = p.title || "";
        titleIn.style.height = "30px";
        titleIn.style.fontSize = "12px";
        titleIn.style.padding = "4px 6px";
        if (!p.title) titleIn.style.borderColor = "#EA580C";
        titleIn.addEventListener("input", function () {
          p.title = titleIn.value.trim();
        });
        card.appendChild(titleIn);

        const subRow = document.createElement("div");
        subRow.className = "form-row-2";
        const schedIn = document.createElement("input");
        schedIn.type = "text";
        schedIn.className = "form-control";
        schedIn.placeholder = "施工时段（选填）";
        schedIn.value = p.schedule || "";
        schedIn.style.height = "30px";
        schedIn.style.fontSize = "12px";
        schedIn.style.padding = "4px 6px";
        schedIn.addEventListener("input", function () {
          p.schedule = schedIn.value.trim();
        });

        const contrIn = document.createElement("input");
        contrIn.type = "text";
        contrIn.className = "form-control";
        contrIn.placeholder = "施工单位/安全员/电话";
        contrIn.value = p.contractor || "";
        contrIn.style.height = "30px";
        contrIn.style.fontSize = "12px";
        contrIn.style.padding = "4px 6px";
        contrIn.addEventListener("input", function () {
          p.contractor = contrIn.value.trim();
        });
        subRow.appendChild(schedIn);
        subRow.appendChild(contrIn);
        card.appendChild(subRow);

        const missing = [];
        if (!p.stake) missing.push("桩号");
        if (!p.schedule) missing.push("时段");
        if (!p.phone) missing.push("安全员电话");
        if (missing.length > 0) {
          const warn = document.createElement("div");
          warn.style.fontSize = "11px";
          warn.style.color = "#C2410C";
          warn.textContent = "待补全：" + missing.join("、") + "（可先导入后再编辑）";
          card.appendChild(warn);
        }

        previewBox.appendChild(card);
      });
    }

    textarea.addEventListener("paste", function () {
      global.setTimeout(renderPreview, 50);
    });

    footer.appendChild(cancelBtn);
    footer.appendChild(parseBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "粘贴 WPS 施工报备计划",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    parseBtn.addEventListener("click", function () {
      if (!textarea.value.trim()) {
        App.UI.showToast("请先粘贴 WPS 表格或文档内容", "warning");
        textarea.focus();
        return;
      }
      renderPreview();
    });
    confirmBtn.addEventListener("click", function () {
      const selected = lastEntries.filter(function (e) { return e.checked; }).map(function (e) { return e.data; });
      if (selected.length === 0) {
        App.UI.showToast("请至少勾选 1 条施工点", "warning");
        return;
      }
      const sites = getConstructionSites();
      const now = Date.now();
      selected.forEach(function (p) {
        sites.unshift({
          id: App.Utils.generateId("csite"),
          stake: p.stake || "",
          direction: p.direction || "广州方向",
          title: p.title || "涉路施工作业",
          schedule: p.schedule || "",
          lanes: p.lanes || "",
          company: p.company || "",
          siteLead: p.siteLead || "",
          safetyOfficer: p.safetyOfficer || "",
          phone: p.phone || "",
          workers: p.workers || "",
          vehicles: p.vehicles || "",
          remark: p.remark || "",
          reporter: p.reporter || "",
          isNonLane: Boolean(p.isNonLane),
          jobCategory: p.isNonLane ? "nonLane" : "laneOccupied",
          contractor: p.contractor || "",
          status: p.isNonLane ? "备查" : "未进场",
          entryStatus: "未进场",
          exitStatus: "未撤场",
          lastCheckedAt: "",
          lastCheckShiftDate: "",
          lastCheckShiftKey: "",
          lastCheckResult: "",
          countedShiftTokens: [],
          countedExitShiftTokens: [],
          rectifyLogs: [],
          createdAt: now,
          updatedAt: now
        });
      });
      App.commitData();
      close();
      App.UI.showToast("已批量导入 " + selected.length + " 处施工点", "success");
    });

    global.requestAnimationFrame(function () {
      textarea.focus();
    });
  }

  /**
   * 施工点一键标记「正常已查」：更新时间并联动当班统计「检查施工点 +1 个」（不自动勾选 26 项外业清单）。
   * @param {object} site - 施工点对象
   * @returns {void}
   */
  function markConstructionNormal(site) {
    if (getEntryStatus(site) !== "已进场") {
      App.UI.showToast("请先点击「确认已进场」，进场后再检查才计入统计", "warning");
      return;
    }
    const ctx = getShiftCtx();
    site.lastCheckedAt = shortNow();
    site.lastCheckShiftDate = ctx.date;
    site.lastCheckShiftKey = ctx.shiftKey;
    site.lastCheckResult = "正常";
    const hasUnresolved = (site.rectifyLogs || []).some(function (r) {
      return r && !r.resolved;
    });
    if (!hasUnresolved && site.status !== "已结束") {
      site.status = "在施";
    }
    site.updatedAt = Date.now();

    const syncRes = syncConstructionCheckToShift(site, 0);
    App.commitData();
    App.UI.showToast(
      syncRes.checkedAdded > 0
        ? "已记录检查正常，当班「检查施工点」自动 +1 个"
        : "已更新本班检查时间（本班已计入过该施工点）",
      "success"
    );
  }

  /**
   * 打开施工点「发现问题整改」精简弹窗（无胶囊点检，直接记录问题与整改要求，联动检查+1、纠违+1）。
   * @param {object} site - 施工点对象
   * @returns {void}
   */
  function openConstructionRectifyModal(site) {
    const form = document.createElement("div");

    const siteBanner = document.createElement("div");
    siteBanner.className = "card-note";
    siteBanner.style.marginTop = "0";
    siteBanner.style.marginBottom = "10px";
    siteBanner.textContent = "施工点：" + (site.stake ? site.stake + " " : "") + site.direction + " · " + site.title;
    form.appendChild(siteBanner);

    // 整改类型 2 选 1：施工整改 / 停工整改（停工整改自动联动「正在撤场」、开停工统计+1、生成跟踪整改回执事件）
    let rectifyType = "施工整改";
    const typeRow = document.createElement("div");
    typeRow.className = "comp-mode-switch";

    const exitingWrap = document.createElement("label");
    exitingWrap.className = "inline-check-row";
    exitingWrap.style.marginBottom = "8px";
    exitingWrap.style.display = "none";
    const exitingCb = document.createElement("input");
    exitingCb.type = "checkbox";
    exitingCb.className = "routine-checkbox";
    exitingCb.style.marginTop = "0";
    exitingCb.checked = true;
    const exitingTxt = document.createElement("span");
    exitingTxt.textContent = "同步标记施工点为「正在撤场」（取消勾选则保持当前状态）";
    exitingWrap.appendChild(exitingCb);
    exitingWrap.appendChild(exitingTxt);

    const toIssueTxt = document.createElement("span");
    toIssueTxt.textContent = "同步生成「事件跟踪」记录（需跨班持续复查时勾选）";

    const toIssueCb = document.createElement("input");
    toIssueCb.type = "checkbox";
    toIssueCb.className = "routine-checkbox";
    toIssueCb.style.marginTop = "0";
    toIssueCb.checked = false;

    function renderRectifyTypeButtons() {
      typeRow.textContent = "";
      ["施工整改", "停工整改"].forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (rectifyType === t ? " is-active" : "");
        b.textContent = t;
        b.addEventListener("click", function () {
          rectifyType = t;
          if (t === "停工整改") {
            exitingWrap.style.display = "";
            exitingCb.checked = true;
            toIssueCb.checked = true;
            toIssueTxt.textContent = "开具后在「事件跟踪」生成跟踪整改回执事项（已默认勾选）";
          } else {
            exitingWrap.style.display = "none";
            toIssueCb.checked = false;
            toIssueTxt.textContent = "同步生成「事件跟踪」记录（需跨班持续复查时勾选）";
          }
          renderRectifyTypeButtons();
        });
        typeRow.appendChild(b);
      });
    }
    renderRectifyTypeButtons();
    form.appendChild(App.UI.createFormGroup("整改类型", typeRow));

    const problemInput = document.createElement("textarea");
    problemInput.className = "form-control";
    problemInput.rows = 3;
    problemInput.placeholder = "填写发现的违规或安全隐患（如：过渡区锥桶间距过大、夜间警示灯不亮、现场无安全员盯守）...";
    form.appendChild(App.UI.createFormGroup("存在问题", problemInput, { required: true }));

    const actionInput = document.createElement("input");
    actionInput.type = "text";
    actionInput.className = "form-control";
    actionInput.placeholder = "选填，如：已责令现场立即加密锥桶 / 下发整改通知";
    form.appendChild(App.UI.createFormGroup("整改要求 / 现场处置（选填）", actionInput));

    const fixedNowRow = document.createElement("label");
    fixedNowRow.className = "inline-check-row";
    fixedNowRow.style.marginBottom = "8px";
    const fixedNowCb = document.createElement("input");
    fixedNowCb.type = "checkbox";
    fixedNowCb.className = "routine-checkbox";
    fixedNowCb.style.marginTop = "0";
    fixedNowCb.checked = false;
    const fixedNowTxt = document.createElement("span");
    fixedNowTxt.textContent = "现场已立即整改完毕（不勾则保留“待整改”高亮提示）";
    fixedNowRow.appendChild(fixedNowCb);
    fixedNowRow.appendChild(fixedNowTxt);
    form.appendChild(fixedNowRow);

    const toIssueRow = document.createElement("label");
    toIssueRow.className = "inline-check-row";
    toIssueRow.style.marginBottom = "12px";
    toIssueRow.appendChild(toIssueCb);
    toIssueRow.appendChild(toIssueTxt);
    form.appendChild(exitingWrap);
    form.appendChild(toIssueRow);

    const imagePicker = App.UI.createImagePicker({
      initialIds: [],
      label: "现场照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-danger";
    saveBtn.textContent = "保存整改记录";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: "施工现场问题整改",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候", "warning");
        return;
      }
      const problem = problemInput.value.trim();
      if (!problem) {
        App.UI.showToast("请填写发现的问题", "warning");
        problemInput.focus();
        return;
      }

      const action = actionInput.value.trim();
      const resolvedNow = Boolean(fixedNowCb.checked);
      const ctx = getShiftCtx();
      const nowTimeStr = shortNow();
      const now = Date.now();
      const imgIds = imagePicker.getImageIds();

      const isStopWork = rectifyType === "停工整改";
      const markExitingNow = isStopWork && Boolean(exitingCb.checked);
      if (!Array.isArray(site.rectifyLogs)) {
        site.rectifyLogs = [];
      }
      site.rectifyLogs.unshift({
        id: App.Utils.generateId("crect"),
        time: nowTimeStr,
        shiftDate: ctx.date,
        shiftKey: ctx.shiftKey,
        rectifyType: rectifyType,
        problem: problem,
        action: action,
        resolved: resolvedNow,
        resolvedAt: resolvedNow ? nowTimeStr : "",
        imageIds: imgIds
      });

      site.lastCheckedAt = nowTimeStr;
      site.lastCheckShiftDate = ctx.date;
      site.lastCheckShiftKey = ctx.shiftKey;
      site.lastCheckResult = "发现问题";
      const stillPending = site.rectifyLogs.some(function (r) {
        return r && !r.resolved;
      });
      site.status = stillPending ? "待整改" : "在施";
      if (markExitingNow) {
        site.exitStatus = "正在撤场";
        site.exitingAt = nowTimeStr;
      }
      site.updatedAt = now;

      const syncRes = syncConstructionCheckToShift(site, isStopWork ? 0 : 1);
      if (isStopWork) {
        const sm = App.Modules && App.Modules["shift-stats"];
        if (sm && typeof sm.adjustStopWorkNotices === "function") {
          sm.adjustStopWorkNotices(ctx.date, ctx.shiftKey, 1);
        }
      }

      if (toIssueCb.checked) {
        const data = App.getData();
        const issuePrefix = isStopWork ? "[停工整改·跟进回执] " : "[施工整改] ";
        data.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: issuePrefix + (site.stake ? site.stake + " " : "") + site.direction + " " + site.title + "：" + problem,
          stake: site.stake || "",
          source: "现场巡查",
          status: resolvedNow ? "已闭环" : "跟进中",
          note: [
            isStopWork ? "跟踪整改回执（停工整改通知书）" : "",
            action ? "处置要求：" + action : "",
            site.contractor ? "施工方：" + site.contractor : ""
          ]
            .filter(Boolean)
            .join("；"),
          autoTags: isStopWork ? ["涉路施工", "停工整改", "跟踪回执"] : ["涉路施工"],
          eventTypes: ["涉路施工"],
          remindAt: "",
          imageIds: [],
          progressLogs: action
            ? [{ id: App.Utils.generateId("prg"), time: nowTimeStr, text: action }]
            : [],
          closedAt: resolvedNow ? now : "",
          createdAt: now,
          updatedAt: now
        });
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(
        isStopWork
          ? "已记录停工整改（开停工通知书 +1 份" +
            (markExitingNow ? "、已标正在撤场" : "") +
            (toIssueCb.checked ? "、已生成跟踪回执事件" : "") +
            "）"
          : "已记录施工问题整改（当班检查 +" + syncRes.checkedAdded + " 个，纠正违规 +1 次）",
        "warning"
      );
    });

    global.requestAnimationFrame(function () {
      problemInput.focus();
    });
  }

  // ==================== 服务区检查（常用服务区管理 + 正常打卡 / 问题整改） ====================

  /**
   * 打开「常用服务区/停车区设置」弹窗（独立存入 luzheng_service_areas，适配各中队）。
   * @returns {void}
   */
  function openServiceAreaManagerModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：广宁服务区、怀集服务区、古水停车区";

    const row2 = document.createElement("div");
    row2.className = "form-row-2";
    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "选填，如：K2645";

    const dirSelect = document.createElement("select");
    dirSelect.className = "form-control";
    ["双向", "广州方向", "广西方向"].forEach(function (d) {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      dirSelect.appendChild(opt);
    });

    row2.appendChild(App.UI.createFormGroup("对应桩号（选填）", stakeInput));
    row2.appendChild(App.UI.createFormGroup("方向", dirSelect));

    const splitLabel = document.createElement("label");
    splitLabel.className = "inline-check-row";
    splitLabel.style.margin = "2px 0 10px";
    const splitCb = document.createElement("input");
    splitCb.type = "checkbox";
    splitCb.className = "routine-checkbox";
    splitCb.style.marginTop = "0";
    splitCb.checked = true;
    const splitTxt = document.createElement("span");
    splitTxt.textContent = "自动生成南区、北区（如：龙甫服务区 → 南区 / 北区，自动防重）";
    splitLabel.appendChild(splitCb);
    splitLabel.appendChild(splitTxt);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加常用服务区";

    addCard.appendChild(App.UI.createFormGroup("服务区 / 停车区名称", nameInput));
    addCard.appendChild(row2);
    addCard.appendChild(splitLabel);
    addCard.appendChild(addBtn);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const list = App.getServiceAreas ? App.getServiceAreas().slice() : [];
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂未配置常用服务区", "添加本中队辖区服务区后，进场检查只需点一下按钮即可完成记录。")
        );
        return;
      }

      list.forEach(function (sa, idx) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = sa.name;
        const meta = document.createElement("div");
        meta.className = "text-muted";
        meta.textContent = [sa.stake || "", sa.direction || "双向"].filter(Boolean).join(" · ");
        info.appendChild(title);
        info.appendChild(meta);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = App.getServiceAreas().filter(function (_, i) {
            return i !== idx;
          });
          App.setServiceAreas(next);
          renderList();
          App.renderCurrentTab();
          App.UI.showToast("已移除该服务区", "info");
        });

        head.appendChild(info);
        head.appendChild(delBtn);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      if (!name) {
        App.UI.showToast("请输入服务区或停车区名称", "warning");
        nameInput.focus();
        return;
      }
      const list = App.getServiceAreas ? App.getServiceAreas().slice() : [];
      const stakeVal = stakeInput.value.trim();
      const shouldSplit = splitCb.checked && !/[南北东西]区/.test(name);

      if (shouldSplit) {
        const candidates = [
          { name: name + "（南区）", direction: "广州方向" },
          { name: name + "（北区）", direction: "广西方向" }
        ];
        let added = 0;
        candidates.forEach(function (c) {
          if (!list.some(function (x) { return x.name === c.name; })) {
            list.push({
              id: App.Utils.generateId("sa"),
              name: c.name,
              stake: stakeVal,
              direction: c.direction
            });
            added += 1;
          }
        });
        if (added === 0) {
          App.UI.showToast(name + " 的南区、北区均已在列表中", "warning");
          return;
        }
        App.setServiceAreas(list);
        nameInput.value = "";
        stakeInput.value = "";
        renderList();
        App.renderCurrentTab();
        App.UI.showToast("已自动添加 " + name + "（南区 / 北区）", "success");
        return;
      }

      if (list.some(function (x) { return x.name === name; })) {
        App.UI.showToast("该服务区已在列表中", "warning");
        return;
      }
      list.push({
        id: App.Utils.generateId("sa"),
        name: name,
        stake: stakeVal,
        direction: dirSelect.value
      });
      App.setServiceAreas(list);
      nameInput.value = "";
      stakeInput.value = "";
      renderList();
      App.renderCurrentTab();
      App.UI.showToast("已添加常用服务区：" + name, "success");
    });

    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "常用服务区 / 停车区设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 服务区一键记录「巡查正常」（不自动勾选 26 项外业清单）。
   * 若本班已有该服务区的“正常”记录则更新时间，避免同班重复堆叠空记录。
   * @param {{name: string, stake?: string, direction?: string}} area - 服务区配置
   * @returns {void}
   */
  function markServiceAreaNormal(area) {
    const ctx = getShiftCtx();
    const logs = getServiceAreaLogs();
    const now = Date.now();
    const timeStr = shortNow();

    const existingSameShift = logs.find(function (l) {
      return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey && !l.hasIssue;
    });

    if (existingSameShift) {
      existingSameShift.checkedAt = timeStr;
      existingSameShift.updatedAt = now;
    } else {
      logs.unshift({
        id: App.Utils.generateId("salog"),
        areaName: area.name,
        stake: area.stake || "",
        direction: area.direction || "双向",
        shiftDate: ctx.date,
        shiftKey: ctx.shiftKey,
        checkedAt: timeStr,
        hasIssue: false,
        problem: "",
        rectifyDemand: "",
        rectifyStatus: "正常",
        linkedIssueId: "",
        imageIds: [],
        createdAt: now,
        updatedAt: now
      });
    }

    App.commitData();
    App.UI.showToast("已记录「" + area.name + "」本班巡查正常", "success");
  }

  /**
   * 打开服务区「发现问题整改」精简弹窗（去掉胶囊点检，只保留问题与整改功能，支持同步转事件跟踪）。
   * @param {{name?: string, stake?: string, direction?: string} | null} presetArea - 预选服务区
   * @param {object | null} [existingLog=null] - 编辑已有记录
   * @returns {void}
   */
  function openServiceAreaRectifyModal(presetArea, existingLog) {
    const isEdit = Boolean(existingLog);
    const form = document.createElement("div");
    const managedAreas = App.getServiceAreas ? App.getServiceAreas() : [];

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "输入或点选下方常用服务区名称";
    nameInput.value = isEdit ? existingLog.areaName || "" : (presetArea && presetArea.name) || "";
    const nameGroup = App.UI.createFormGroup("服务区 / 停车区", nameInput, { required: true });

    if (!isEdit && managedAreas.length > 0) {
      const quickBar = document.createElement("div");
      quickBar.className = "quick-tags-box";
      managedAreas.forEach(function (sa) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-tag-btn";
        chip.textContent = sa.name;
        chip.addEventListener("click", function () {
          nameInput.value = sa.name;
        });
        quickBar.appendChild(chip);
      });
      nameGroup.appendChild(quickBar);
    }
    form.appendChild(nameGroup);

    const problemInput = document.createElement("textarea");
    problemInput.className = "form-control";
    problemInput.rows = 3;
    problemInput.placeholder = "填写发现的问题（如：无障碍卫生间扶手松动、后场区隔离栅破损、危化品车违停、消防通道被占）...";
    problemInput.value = isEdit ? existingLog.problem || "" : "";
    form.appendChild(App.UI.createFormGroup("存在问题", problemInput, { required: true }));

    const demandInput = document.createElement("input");
    demandInput.type = "text";
    demandInput.className = "form-control";
    demandInput.placeholder = "选填，如：已通知服务区经理限期整改 / 现场已劝离";
    demandInput.value = isEdit ? existingLog.rectifyDemand || "" : "";
    form.appendChild(App.UI.createFormGroup("整改要求 / 现场处置（选填）", demandInput));

    const statusSelect = document.createElement("select");
    statusSelect.className = "form-control";
    [
      { value: "待整改", label: "待整改（需后续复查闭环）" },
      { value: "已整改", label: "已整改（现场已立整立改）" }
    ].forEach(function (optCfg) {
      const opt = document.createElement("option");
      opt.value = optCfg.value;
      opt.textContent = optCfg.label;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit && existingLog.rectifyStatus === "已整改" ? "已整改" : "待整改";
    form.appendChild(App.UI.createFormGroup("当前整改状态", statusSelect));

    let toIssueCb = null;
    let noticeCb = null;
    if (!isEdit) {
      const noticeRow = document.createElement("label");
      noticeRow.className = "inline-check-row";
      noticeRow.style.marginBottom = "8px";
      noticeCb = document.createElement("input");
      noticeCb.type = "checkbox";
      noticeCb.className = "routine-checkbox";
      noticeCb.style.marginTop = "0";
      noticeCb.checked = true;
      const noticeTxt = document.createElement("span");
      noticeTxt.textContent = "开具服务区整改通知书（保存后自动联动当班统计 +1 份）";
      noticeRow.appendChild(noticeCb);
      noticeRow.appendChild(noticeTxt);
      form.appendChild(noticeRow);

      const toIssueRow = document.createElement("label");
      toIssueRow.className = "inline-check-row";
      toIssueRow.style.marginBottom = "12px";
      toIssueCb = document.createElement("input");
      toIssueCb.type = "checkbox";
      toIssueCb.className = "routine-checkbox";
      toIssueCb.style.marginTop = "0";
      toIssueCb.checked = true;
      const toIssueTxt = document.createElement("span");
      toIssueTxt.textContent = "同步转入「事件跟踪」持续盯办（推荐待整改问题勾选）";
      toIssueRow.appendChild(toIssueCb);
      toIssueRow.appendChild(toIssueTxt);
      form.appendChild(toIssueRow);

      statusSelect.addEventListener("change", function () {
        if (statusSelect.value === "已整改") {
          toIssueCb.checked = false;
        }
      });
    }

    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingLog.imageIds : [],
      label: "现场问题照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-danger";
    saveBtn.textContent = isEdit ? "保存修改" : "保存整改记录";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑服务区问题整改" : "服务区问题整改登记",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候", "warning");
        return;
      }
      const areaName = nameInput.value.trim();
      if (!areaName) {
        App.UI.showToast("请填写服务区名称", "warning");
        nameInput.focus();
        return;
      }
      const problem = problemInput.value.trim();
      if (!problem) {
        App.UI.showToast("请填写存在问题", "warning");
        problemInput.focus();
        return;
      }

      const demand = demandInput.value.trim();
      const rectStatus = statusSelect.value === "已整改" ? "已整改" : "待整改";
      const ctx = getShiftCtx();
      const now = Date.now();
      const timeStr = shortNow();
      const matchedArea = managedAreas.find(function (x) { return x.name === areaName; });
      const stake = isEdit ? existingLog.stake || "" : (presetArea && presetArea.stake) || (matchedArea && matchedArea.stake) || "";
      const direction = isEdit
        ? existingLog.direction || ""
        : (presetArea && presetArea.direction) || (matchedArea && matchedArea.direction) || "双向";

      if (isEdit) {
        existingLog.areaName = areaName;
        existingLog.problem = problem;
        existingLog.rectifyDemand = demand;
        existingLog.hasIssue = true;
        existingLog.rectifyStatus = rectStatus;
        existingLog.imageIds = imagePicker.getImageIds();
        existingLog.updatedAt = now;
      } else {
        let linkedIssueId = "";
        if (toIssueCb && toIssueCb.checked) {
          const data = App.getData();
          linkedIssueId = App.Utils.generateId("issue");
          data.issues.unshift({
            id: linkedIssueId,
            description: "[" + areaName + "] " + problem,
            stake: stake,
            source: "现场巡查",
            status: rectStatus === "已整改" ? "已闭环" : "跟进中",
            note: demand ? "整改要求：" + demand : "",
            autoTags: ["服务区"],
            eventTypes: [],
            remindAt: "",
            imageIds: [],
            progressLogs: demand ? [{ id: App.Utils.generateId("prg"), time: timeStr, text: demand }] : [],
            closedAt: rectStatus === "已整改" ? now : "",
            createdAt: now,
            updatedAt: now
          });
        }

        const issuedNotice = Boolean(noticeCb && noticeCb.checked);
        getServiceAreaLogs().unshift({
          id: App.Utils.generateId("salog"),
          areaName: areaName,
          stake: stake,
          direction: direction,
          shiftDate: ctx.date,
          shiftKey: ctx.shiftKey,
          checkedAt: timeStr,
          hasIssue: true,
          problem: problem,
          rectifyDemand: demand,
          rectifyStatus: rectStatus,
          issuedNotice: issuedNotice,
          linkedIssueId: linkedIssueId,
          imageIds: imagePicker.getImageIds(),
          createdAt: now,
          updatedAt: now
        });

        if (issuedNotice) {
          const sm = App.Modules && App.Modules["shift-stats"];
          if (sm && typeof sm.adjustServiceAreaNotices === "function") {
            sm.adjustServiceAreaNotices(ctx.date, ctx.shiftKey, 1);
          }
        }
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(
        isEdit
          ? "已更新服务区整改记录"
          : Boolean(noticeCb && noticeCb.checked)
            ? "已保存服务区整改记录（当班「服务区整改通知」自动 +1 份）"
            : "已保存服务区问题整改记录",
        "success"
      );
    });

    global.requestAnimationFrame(function () {
      if (!nameInput.value) {
        nameInput.focus();
      } else {
        problemInput.focus();
      }
    });
  }

  // ==================== 交接班文本汇总与跨班施工点输出 ====================

  /**
   * 生成指定班次的施工问题整改与服务区巡查简明汇报行（无记录返回空数组，严格遵循 0 值不导出）。
   * @param {string} dateStr - 当班日期
   * @param {string} shiftKey - 班次键
   * @returns {string[]} 文本行数组
   */
  function buildShiftPatrolReportLines(dateStr, shiftKey) {
    const lines = [];

    // 1. 本班施工问题整改明细（排除不占道/移动作业备查项）
    const rectifyParts = [];
    getConstructionSites().forEach(function (site) {
      if (!site || isNonLaneWork(site)) {
        return;
      }
      (site.rectifyLogs || []).forEach(function (r) {
        if (r && r.shiftDate === dateStr && r.shiftKey === shiftKey && r.problem) {
          const loc = [site.stake, site.direction, site.title].filter(Boolean).join(" ");
          rectifyParts.push(
            loc + "：" + r.problem + (r.action ? "（" + r.action + "）" : "") + (r.resolved ? "[已立改]" : "[待整改]")
          );
        }
      });
    });
    if (rectifyParts.length > 0) {
      lines.push("施工问题整改：" + rectifyParts.join("；"));
    }

    // 2. 本班服务区检查记录
    const saLogs = getServiceAreaLogs().filter(function (l) {
      return l && l.shiftDate === dateStr && l.shiftKey === shiftKey;
    });
    if (saLogs.length > 0) {
      const saParts = saLogs.map(function (l) {
        if (!l.hasIssue) {
          return l.areaName + "（正常）";
        }
        return (
          l.areaName +
          "（问题：" +
          l.problem +
          (l.rectifyDemand ? "，" + l.rectifyDemand : "") +
          (l.rectifyStatus === "已整改" ? " [已整改]" : " [待整改]") +
          "）"
        );
      });
      lines.push("服务区巡查：" + saParts.join("；"));
    }

    return lines;
  }

  /**
   * 生成当前所有未结束（在施 / 待整改）施工点的标准交班文本块，供下一班一键粘贴导入。
   * @returns {string} 标准文本块；无在施点位返回空字符串
   */
  function buildActiveConstructionHandoverBlock() {
    const active = getConstructionSites().filter(function (s) {
      return s && !isNonLaneWork(s) && s.status !== "已结束" && s.entryStatus !== "不进场";
    });
    if (active.length === 0) {
      return "";
    }
    const lines = ["【在施/未撤场施工点（共 " + active.length + " 处）】"];
    active.forEach(function (s, idx) {
      const entry = getEntryStatus(s);
      const exit = getExitStatus(s);
      let tagText = "未进场";
      if (s.status === "待整改") {
        tagText = "施工待整改";
      } else if (exit === "正在撤场") {
        tagText = "正在撤场";
      } else if (entry === "已进场") {
        tagText = "已进场·未撤场";
      }
      const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
      const tag = (isLt ? "[长期]" : "") + "[" + tagText + "]";
      const extras = [];
      if (s.schedule) {
        extras.push("时段：" + s.schedule);
      }
      const pendingRect = (s.rectifyLogs || []).find(function (r) {
        return r && !r.resolved && r.problem;
      });
      if (pendingRect) {
        extras.push("待整改：" + pendingRect.problem);
      }
      lines.push(
        idx +
          1 +
          ". " +
          tag +
          " 桩号：" +
          (s.stake || "未填") +
          " ｜ " +
          normalizeDirection(s.direction) +
          " ｜ " +
          (s.title || "涉路施工") +
          (extras.length > 0 ? "（" + extras.join(" ｜ ") + "）" : "")
      );
    });
    return lines.join("\n");
  }

  // ==================== 三大子视图渲染 ====================

  // 记录哪些施工点卡片已展开「已归档整改通知书 PDF」列表
  const expandedArchiveSiteIds = new Set();

  /**
   * 规范化单个施工点关联的整改通知书 PDF 元数据列表。
   * @param {object} site - 施工点对象
   * @returns {Array<object>} 规范化后的归档列表
   */
  function getSiteRectifyPdfs(site) {
    if (!site || !Array.isArray(site.rectifyPdfs)) {
      return [];
    }
    return site.rectifyPdfs.filter(function (x) {
      return x && typeof x === "object" && x.fileId;
    });
  }

  /**
   * 直接导入已经扫描好的整改通知书 PDF 文件并归档到当前施工点（存入 IndexedDB）。
   * @param {object} site - 施工点对象
   * @param {Function} [onDone] - 导入成功后的回调
   * @returns {void}
   */
  function triggerImportExistingRectifyPdf(site, onDone) {
    if (!App.FileStore) {
      App.UI.showToast("本地文件存储模块未加载", "error");
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.multiple = true;
    input.hidden = true;
    document.body.appendChild(input);

    input.addEventListener("change", function () {
      const files = Array.prototype.slice.call(input.files || []);
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
      if (files.length === 0) return;

      const validPdfs = files.filter(function (f) {
        return App.FileStore.isPdfFile ? App.FileStore.isPdfFile(f) : /\.pdf$/i.test(f.name);
      });
      if (validPdfs.length === 0) {
        App.UI.showToast("请选择 PDF 格式的整改通知书文件", "warning");
        return;
      }

      let okCount = 0;
      let failCount = 0;
      validPdfs
        .reduce(function (chain, file) {
          return chain.then(function () {
            return App.FileStore.saveFile(file)
              .then(function (savedMeta) {
                if (!Array.isArray(site.rectifyPdfs)) {
                  site.rectifyPdfs = [];
                }
                site.rectifyPdfs.unshift({
                  id: App.Utils.generateId("rpdf"),
                  fileId: savedMeta.id,
                  fileName: savedMeta.name || file.name || "整改通知书.pdf",
                  siteId: site.id,
                  stake: site.stake || "",
                  contractor: site.contractor || "",
                  pageCount: 0,
                  imported: true,
                  size: savedMeta.size,
                  createdAt: shortNow()
                });
                okCount += 1;
              })
              .catch(function (err) {
                console.error("[luzheng-scan] 导入整改通知书 PDF 失败:", err);
                failCount += 1;
              });
          });
        }, Promise.resolve())
        .then(function () {
          if (okCount > 0) {
            site.updatedAt = Date.now();
            expandedArchiveSiteIds.add(site.id);
            App.commitData();
            App.UI.showToast(
              "已导入 " + okCount + " 份整改通知书 PDF" + (failCount > 0 ? "（另有 " + failCount + " 份失败）" : ""),
              failCount > 0 ? "warning" : "success"
            );
            if (typeof onDone === "function") onDone();
          } else {
            App.UI.showToast("导入 PDF 失败，请检查文件大小（≤50MB）", "error");
          }
        });
    });

    input.click();
  }

  /**
   * 预览或下载已归档的整改通知书 PDF（新窗口打开，若被拦截则自动触发下载）。
   * @param {object} pdfMeta - 归档元数据
   * @returns {void}
   */
  function previewOrDownloadRectifyPdf(pdfMeta) {
    if (!pdfMeta || !pdfMeta.fileId || !App.FileStore) {
      App.UI.showToast("未找到本地 PDF 文件", "warning");
      return;
    }
    App.FileStore.getFileObjectUrl(pdfMeta.fileId).then(function (res) {
      if (!res || !res.url) {
        App.UI.showToast("本机离线库中未找到该 PDF（可能已清理或来自其他设备的文字备份）", "warning");
        return;
      }
      const win = global.open(res.url, "_blank");
      if (!win) {
        App.FileStore.downloadFile(pdfMeta.fileId, pdfMeta.fileName || "整改通知书.pdf");
        App.UI.showToast("已触发 PDF 下载保存", "success");
      }
    });
  }

  /**
   * 打开「扫描整改通知书 (PDF) 归档」弹窗：
   * 支持后置摄像头连拍 / 相册多选（1~10页）、删页、排序、旋转90°、文档增强滤镜与合成 A4 PDF。
   * @param {object} site - 关联的施工检查点
   * @returns {void}
   */
  function openScanRectifyPdfModal(site) {
    if (!App.PdfScanner || !App.FileStore) {
      App.UI.showToast("扫描模块未加载，请刷新页面重试", "error");
      return;
    }
    const maxPages = App.PdfScanner.MAX_PAGES || 10;
    /** @type {Array<{id: string, file: File, previewUrl: string, rotation: number}>} */
    const pages = [];
    let enhanceEnabled = false;
    let generating = false;

    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 采集按钮栏（后置摄像头连拍 + 相册多选）
    const cameraInput = document.createElement("input");
    cameraInput.type = "file";
    cameraInput.accept = "image/*";
    cameraInput.setAttribute("capture", "environment");
    cameraInput.multiple = true;
    cameraInput.hidden = true;

    const albumInput = document.createElement("input");
    albumInput.type = "file";
    albumInput.accept = "image/*";
    albumInput.multiple = true;
    albumInput.hidden = true;

    const captureRow = document.createElement("div");
    captureRow.className = "form-row-2";

    const cameraBtn = document.createElement("button");
    cameraBtn.type = "button";
    cameraBtn.className = "btn btn-sm btn-primary btn-block";
    cameraBtn.textContent = "拍照连拍（后置）";
    cameraBtn.addEventListener("click", function () {
      cameraInput.value = "";
      cameraInput.click();
    });

    const albumBtn = document.createElement("button");
    albumBtn.type = "button";
    albumBtn.className = "btn btn-sm btn-secondary btn-block";
    albumBtn.textContent = "从相册多选";
    albumBtn.addEventListener("click", function () {
      albumInput.value = "";
      albumInput.click();
    });

    captureRow.appendChild(cameraBtn);
    captureRow.appendChild(albumBtn);
    body.appendChild(cameraInput);
    body.appendChild(albumInput);
    body.appendChild(captureRow);

    // 2. 文档增强开关（默认关闭）
    const enhanceLabel = document.createElement("label");
    enhanceLabel.className = "inline-check-row";
    const enhanceCb = document.createElement("input");
    enhanceCb.type = "checkbox";
    enhanceCb.className = "routine-checkbox";
    enhanceCb.style.marginTop = "0";
    enhanceCb.checked = false;
    const enhanceTxt = document.createElement("span");
    enhanceTxt.textContent = "开启文档增强（白底黑字高对比度，保留红色公章）";
    enhanceLabel.appendChild(enhanceCb);
    enhanceLabel.appendChild(enhanceTxt);
    body.appendChild(enhanceLabel);

    // 3. 默认归档文件名
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.value = App.PdfScanner.buildDefaultRectifyFileName(site);
    body.appendChild(App.UI.createFormGroup("归档 PDF 文件名", nameInput, { required: true }));

    // 4. 缩略图网格预览区
    const countTip = document.createElement("div");
    countTip.className = "text-muted";
    body.appendChild(countTip);

    const grid = document.createElement("div");
    grid.className = "scan-pages-grid";
    body.appendChild(grid);

    function cleanupUrls() {
      pages.forEach(function (p) {
        if (p.previewUrl) {
          try {
            URL.revokeObjectURL(p.previewUrl);
          } catch (_) {
            // 忽略释放异常
          }
        }
      });
    }

    function renderPages() {
      countTip.textContent =
        "已选 " + pages.length + " / " + maxPages + " 页（可旋转 90°、调整页序或删除单页）";
      grid.textContent = "";
      if (pages.length === 0) {
        grid.style.display = "block";
        grid.appendChild(
          App.UI.createEmptyState("暂无扫描页面", "点击上方「拍照连拍」或「从相册多选」添加整改通知书照片。")
        );
        return;
      }
      grid.style.display = "grid";
      pages.forEach(function (p, idx) {
        const card = document.createElement("div");
        card.className = "scan-page-card";

        const preview = document.createElement("div");
        preview.className = "scan-page-preview" + (enhanceEnabled ? " is-enhanced" : "");
        const img = document.createElement("img");
        img.src = p.previewUrl;
        img.alt = "第 " + (idx + 1) + " 页";
        img.style.transform = "rotate(" + p.rotation + "deg)";
        preview.appendChild(img);
        card.appendChild(preview);

        const controls = document.createElement("div");
        controls.className = "scan-page-controls";

        const pageNo = document.createElement("span");
        pageNo.className = "text-muted";
        pageNo.style.fontWeight = "700";
        pageNo.textContent = "第" + (idx + 1) + "页";

        const btnGroup = document.createElement("div");
        btnGroup.className = "badge-row";

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "btn btn-sm btn-outline";
        leftBtn.textContent = "←";
        leftBtn.disabled = idx === 0;
        leftBtn.setAttribute("aria-label", "前移一页");
        leftBtn.addEventListener("click", function () {
          const tmp = pages[idx - 1];
          pages[idx - 1] = pages[idx];
          pages[idx] = tmp;
          renderPages();
        });

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "btn btn-sm btn-outline";
        rightBtn.textContent = "→";
        rightBtn.disabled = idx === pages.length - 1;
        rightBtn.setAttribute("aria-label", "后移一页");
        rightBtn.addEventListener("click", function () {
          const tmp = pages[idx + 1];
          pages[idx + 1] = pages[idx];
          pages[idx] = tmp;
          renderPages();
        });

        const rotBtn = document.createElement("button");
        rotBtn.type = "button";
        rotBtn.className = "btn btn-sm btn-secondary";
        rotBtn.textContent = "旋转90°";
        rotBtn.addEventListener("click", function () {
          p.rotation = (p.rotation + 90) % 360;
          renderPages();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删";
        delBtn.setAttribute("aria-label", "删除这一页");
        delBtn.addEventListener("click", function () {
          try {
            URL.revokeObjectURL(p.previewUrl);
          } catch (_) {
            // 忽略异常
          }
          pages.splice(idx, 1);
          renderPages();
        });

        btnGroup.appendChild(leftBtn);
        btnGroup.appendChild(rightBtn);
        btnGroup.appendChild(rotBtn);
        btnGroup.appendChild(delBtn);
        controls.appendChild(pageNo);
        controls.appendChild(btnGroup);
        card.appendChild(controls);
        grid.appendChild(card);
      });
    }

    function handleFilesSelected(fileList) {
      const files = Array.prototype.slice.call(fileList || []);
      if (files.length === 0) return;
      const remain = maxPages - pages.length;
      if (remain <= 0) {
        App.UI.showToast("每份整改通知书最多 " + maxPages + " 页", "warning");
        return;
      }
      const chosen = files.slice(0, remain);
      let added = 0;
      chosen.forEach(function (file) {
        if (file.type && file.type.indexOf("image/") !== 0) {
          return;
        }
        pages.push({
          id: App.Utils.generateId("pg"),
          file: file,
          previewUrl: URL.createObjectURL(file),
          rotation: 0
        });
        added += 1;
      });
      if (files.length > remain) {
        App.UI.showToast("已达 " + maxPages + " 页上限，仅添加前 " + remain + " 张", "warning");
      } else if (added > 0) {
        App.UI.showToast("已添加 " + added + " 页照片", "success");
      }
      renderPages();
    }

    cameraInput.addEventListener("change", function () {
      handleFilesSelected(cameraInput.files);
    });
    albumInput.addEventListener("change", function () {
      handleFilesSelected(albumInput.files);
    });
    enhanceCb.addEventListener("change", function () {
      enhanceEnabled = enhanceCb.checked;
      renderPages();
    });

    renderPages();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const genBtn = document.createElement("button");
    genBtn.type = "button";
    genBtn.className = "btn btn-primary";
    genBtn.textContent = "生成并归档 PDF";

    footer.appendChild(cancelBtn);
    footer.appendChild(genBtn);

    const close = App.UI.openModal({
      title: "扫描整改通知书 (PDF) 归档",
      bodyEl: body,
      footerEl: footer,
      onClose: cleanupUrls
    });

    cancelBtn.addEventListener("click", close);
    genBtn.addEventListener("click", function () {
      if (generating) return;
      if (pages.length === 0) {
        App.UI.showToast("请先拍照或从相册添加至少 1 页照片", "warning");
        return;
      }
      const finalName = App.PdfScanner.sanitizePdfFileName(nameInput.value.trim());
      generating = true;
      genBtn.disabled = true;
      cancelBtn.disabled = true;

      App.PdfScanner.buildA4PdfBlob(pages, {
        enhance: enhanceEnabled,
        onProgress: function (_cur, _total, msg) {
          genBtn.textContent = msg;
        }
      })
        .then(function (pdfBlob) {
          const pdfFile = new File([pdfBlob], finalName, { type: "application/pdf" });
          return App.FileStore.saveFile(pdfFile).then(function (savedMeta) {
            if (!Array.isArray(site.rectifyPdfs)) {
              site.rectifyPdfs = [];
            }
            site.rectifyPdfs.unshift({
              id: App.Utils.generateId("rpdf"),
              fileId: savedMeta.id,
              fileName: finalName,
              siteId: site.id,
              stake: site.stake || "",
              contractor: site.contractor || "",
              pageCount: pages.length,
              size: savedMeta.size,
              createdAt: shortNow()
            });
            site.updatedAt = Date.now();
            expandedArchiveSiteIds.add(site.id);
            App.commitData();
            close();
            App.UI.showToast(
              "已生成并归档「" + finalName + "」（" + pages.length + " 页，" + App.FileStore.formatBytes(savedMeta.size) + "）",
              "success"
            );
          });
        })
        .catch(function (err) {
          generating = false;
          genBtn.disabled = false;
          cancelBtn.disabled = false;
          genBtn.textContent = "生成并归档 PDF";
          console.error("[luzheng-scan] 生成整改通知书 PDF 失败:", err);
          App.UI.showToast((err && err.message) || "生成 PDF 失败，请重试", "error");
        });
    });
  }

  /**
   * 公共施工操作按钮组（供「施工检查」卡片与「当班巡查路线」施工项共用，保证两端逻辑完全同步）。
   * @param {HTMLElement} targetEl - 按钮挂载容器
   * @param {object} site - 施工点对象
   * @param {{checkedThisShift?: boolean}} [opts] - 可选配置
   * @returns {void}
   */
  function appendConstructionActionButtons(targetEl, site, opts) {
    const entryStatus = getEntryStatus(site);
    const exitStatus = getExitStatus(site);
    const checkedThisShift = Boolean(opts && opts.checkedThisShift);
    const isLt = Boolean(site && (site.isLongTerm || /长期/.test(String(site.termType || ""))));

    if (entryStatus !== "已进场") {
      // 未进场（待确认）状态：仅显示「已进场」与「不进场」两个前置选择按钮
      const enterBtn = document.createElement("button");
      enterBtn.type = "button";
      enterBtn.className = "btn btn-sm btn-primary";
      enterBtn.textContent = "已进场";
      enterBtn.addEventListener("click", function () {
        confirmConstructionEntry(site);
      });
      targetEl.appendChild(enterBtn);

      const noEntryBtn = document.createElement("button");
      noEntryBtn.type = "button";
      noEntryBtn.className = "btn btn-sm btn-outline";
      noEntryBtn.textContent = "不进场";
      noEntryBtn.addEventListener("click", function () {
        openNoEntryModal(site);
      });
      targetEl.appendChild(noEntryBtn);
    } else {
      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-sm btn-primary";
      okBtn.textContent = checkedThisShift && site.lastCheckResult === "正常" ? "本班已查 ✓" : "正常已查";
      okBtn.addEventListener("click", function () {
        markConstructionNormal(site);
      });
      targetEl.appendChild(okBtn);

      const rectBtn = document.createElement("button");
      rectBtn.type = "button";
      rectBtn.className = "btn btn-sm btn-danger-outline";
      rectBtn.textContent = "问题整改";
      rectBtn.addEventListener("click", function () {
        openConstructionRectifyModal(site);
      });
      targetEl.appendChild(rectBtn);

      if (exitStatus !== "正在撤场") {
        const exitingBtn = document.createElement("button");
        exitingBtn.type = "button";
        exitingBtn.className = "btn btn-sm btn-outline";
        exitingBtn.textContent = "正在撤场";
        exitingBtn.addEventListener("click", function () {
          setConstructionExitStatus(site, "正在撤场");
        });
        targetEl.appendChild(exitingBtn);
      }

      const finishBtn = document.createElement("button");
      finishBtn.type = "button";
      finishBtn.className = "btn btn-sm btn-secondary";
      finishBtn.textContent = "已撤场";
      finishBtn.addEventListener("click", function () {
        setConstructionExitStatus(site, "已撤场");
      });
      targetEl.appendChild(finishBtn);
    }

    // 仅长期施工配备「转场」按钮，其他施工正常撤场
    if (isLt) {
      const relocBtn = document.createElement("button");
      relocBtn.type = "button";
      relocBtn.className = "btn btn-sm btn-outline";
      relocBtn.textContent = "转场";
      relocBtn.addEventListener("click", function () {
        openRelocateConstructionModal(site);
      });
      targetEl.appendChild(relocBtn);
    }
  }

  /**
   * 渲染「施工检查」子视图。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function renderConstructionView(wrap) {
    const rawAllSites = getConstructionSites();
    const nonLaneSites = rawAllSites.filter(function (s) { return isNonLaneWork(s); });
    const laneOnlySites = rawAllSites.filter(function (s) { return !isNonLaneWork(s); });
    const allSites = onlyMySquad
      ? laneOnlySites.filter(function (s) { return isStakeInJurisdiction(s.stake); })
      : laneOnlySites;
    const ctx = getShiftCtx();

    const activeCount = allSites.filter(function (s) {
      return s.status !== "已结束" && getEntryStatus(s) === "已进场";
    }).length;
    const plannedCount = allSites.filter(function (s) {
      return s.status !== "已结束" && getEntryStatus(s) !== "已进场";
    }).length;
    const rectifyCount = allSites.filter(function (s) { return s.status === "待整改"; }).length;
    const endedCount = allSites.filter(function (s) { return s.status === "已结束"; }).length;

    // 顶部操作与筛选卡片
    const ctrlCard = document.createElement("section");
    ctrlCard.className = "card issue-filter-card";

    const topBtnRow = document.createElement("div");
    topBtnRow.className = "form-row-2";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary btn-block";
    addBtn.textContent = "+ 登记施工点";
    addBtn.addEventListener("click", function () {
      openConstructionModal(null, null);
    });

    const pasteBtn = document.createElement("button");
    pasteBtn.type = "button";
    pasteBtn.className = "btn btn-sm btn-secondary btn-block";
    pasteBtn.textContent = "粘贴施工报备计划";
    pasteBtn.addEventListener("click", openPasteConstructionModal);

    topBtnRow.appendChild(addBtn);
    topBtnRow.appendChild(pasteBtn);
    ctrlCard.appendChild(topBtnRow);

    const summaryRow = document.createElement("div");
    summaryRow.style.display = "flex";
    summaryRow.style.gap = "8px";
    summaryRow.style.marginTop = "8px";

    const summaryBtn = document.createElement("button");
    summaryBtn.type = "button";
    summaryBtn.className = "btn btn-sm btn-outline";
    summaryBtn.style.flex = "1";
    summaryBtn.style.minWidth = "0";
    const todaySum = computeDailyConstructionSummary(ctx.date);
    summaryBtn.textContent =
      "施工汇总（已查 " +
      todaySum.checkedSitesCount +
      " / 未进场 " +
      todaySum.notEnteredCount +
      " · 月度）";
    summaryBtn.addEventListener("click", openConstructionSummaryModal);

    const copySumBtn = document.createElement("button");
    copySumBtn.type = "button";
    copySumBtn.className = "btn btn-sm btn-secondary";
    copySumBtn.style.flexShrink = "0";
    copySumBtn.textContent = "复制汇总";
    copySumBtn.addEventListener("click", function () {
      const listToCopy = (onlyMySquad
        ? getConstructionSites().filter(function (s) { return s && !isNonLaneWork(s) && isStakeInJurisdiction(s.stake); })
        : getConstructionSites().filter(function (s) { return s && !isNonLaneWork(s); })
      ).filter(function (s) {
        if (s.entryStatus === "不进场") return false;
        if (siteFilter === "planned") return s.status !== "已结束" && getEntryStatus(s) !== "已进场";
        if (siteFilter === "rectify") return s.status === "待整改";
        if (siteFilter === "ended") return s.status === "已结束";
        return s.status !== "已结束" && getEntryStatus(s) === "已进场";
      });
      if (listToCopy.length === 0) {
        App.UI.showToast("当前筛选下暂无施工点可复制", "warning");
        return;
      }
      const fLabel =
        siteFilter === "planned"
          ? "待进场/计划"
          : siteFilter === "rectify"
            ? "待整改"
            : siteFilter === "ended"
              ? "已撤场"
              : "在施/待查";
      App.Utils.copyText(formatFilteredConstructionSummary(listToCopy, fLabel)).then(function (ok) {
        App.UI.showToast(ok ? "已复制 " + listToCopy.length + " 处施工汇总" : "复制失败", ok ? "success" : "error");
      });
    });

    summaryRow.appendChild(summaryBtn);
    summaryRow.appendChild(copySumBtn);
    ctrlCard.appendChild(summaryRow);

    const filterRow = document.createElement("div");
    filterRow.className = "chip-scroll-x issue-filter-row";
    [
      { key: "active", label: "在施/待查 (" + activeCount + ")", cls: "" },
      { key: "planned", label: "待进场/计划 (" + plannedCount + ")", cls: "" },
      { key: "rectify", label: "待整改 (" + rectifyCount + ")", cls: rectifyCount > 0 ? " chip-btn-danger" : "" },
      { key: "ended", label: "已撤场 (" + endedCount + ")", cls: "" }
    ].forEach(function (f) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + f.cls + (siteFilter === f.key ? " is-active" : "");
      btn.textContent = f.label;
      btn.addEventListener("click", function () {
        siteFilter = f.key;
        App.renderCurrentTab();
      });
      filterRow.appendChild(btn);
    });

    [
      { key: "stake_asc", label: "按桩号↑" },
      { key: "stake_desc", label: "按桩号↓" },
      { key: "updated", label: "按最新" }
    ].forEach(function (s) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (siteSort === s.key ? " is-active" : "");
      btn.textContent = s.label;
      btn.addEventListener("click", function () {
        siteSort = s.key;
        App.renderCurrentTab();
      });
      filterRow.appendChild(btn);
    });

    const squadToggleBtn = document.createElement("button");
    squadToggleBtn.type = "button";
    squadToggleBtn.className = "chip-btn" + (onlyMySquad ? " is-active" : "");
    squadToggleBtn.textContent = "仅看本中队：" + (onlyMySquad ? "开" : "关");
    squadToggleBtn.addEventListener("click", function () {
      onlyMySquad = !onlyMySquad;
      App.renderCurrentTab();
    });
    filterRow.appendChild(squadToggleBtn);

    const exitCountOn = loadExitCountsAsCheck();
    const exitToggleBtn = document.createElement("button");
    exitToggleBtn.type = "button";
    exitToggleBtn.className = "chip-btn" + (exitCountOn ? " is-active" : "");
    exitToggleBtn.textContent = "撤场计次：" + (exitCountOn ? "开" : "关");
    exitToggleBtn.title = "开启后，标记「已撤场」会再计入当班「检查施工点」+1（同班查进场+已撤场共算2次；正在撤场不计次）";
    exitToggleBtn.addEventListener("click", function () {
      const next = !loadExitCountsAsCheck();
      saveExitCountsAsCheck(next);
      App.renderCurrentTab();
      App.UI.showToast(
        next ? "已开启：撤场核查计入当班检查次数（同班进场+撤场算2次）" : "已关闭：仅进场检查计入当班检查次数",
        "info"
      );
    });
    filterRow.appendChild(exitToggleBtn);

    ctrlCard.appendChild(filterRow);
    wrap.appendChild(ctrlCard);

    const filtered = allSites
      .filter(function (s) {
        if (siteFilter === "planned") {
          return s.status !== "已结束" && getEntryStatus(s) !== "已进场";
        }
        if (siteFilter === "rectify") {
          return s.status === "待整改";
        }
        if (siteFilter === "ended") {
          return s.status === "已结束";
        }
        return s.status !== "已结束" && getEntryStatus(s) === "已进场";
      })
      .sort(function (a, b) {
        if (siteSort === "stake_asc" || siteSort === "stake_desc") {
          const sa = parseStakeNum(a);
          const sb = parseStakeNum(b);
          if (sa !== null && sb === null) return -1;
          if (sa === null && sb !== null) return 1;
          if (sa !== null && sb !== null && sa !== sb) {
            return siteSort === "stake_asc" ? sa - sb : sb - sa;
          }
        }
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });

    if (filtered.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          siteFilter === "ended" ? "暂无已撤场的施工记录" : "当前暂无在施施工点",
          "中班审核计划或巡查出车前，可点击上方「粘贴施工报备计划」或「+ 登记施工点」，巡查途中沿线核查。"
        )
      );
    } else {
      filtered.forEach(function (site) {
      const isPendingRect = site.status === "待整改";
      const isEnded = site.status === "已结束";
      const checkedThisShift = site.lastCheckShiftDate === ctx.date && site.lastCheckShiftKey === ctx.shiftKey;

      const card = document.createElement("article");
      card.className = "card" + (isPendingRect ? " patrol-rectify-card" : "");

      const head = document.createElement("div");
      head.className = "card-header";

      const badgeRow = document.createElement("div");
      badgeRow.className = "badge-row";
      const mainStatus = getDisplayStatusBadge(site);
      badgeRow.appendChild(App.UI.createBadge(mainStatus.label, mainStatus.tone));
      badgeRow.appendChild(App.UI.createBadge(normalizeDirection(site.direction), "neutral"));
      const isLtSite = Boolean(site.isLongTerm || /长期/.test(String(site.termType || "")));
      if (isLtSite) {
        badgeRow.appendChild(App.UI.createBadge("长期", "warning"));
      } else if (/临时/.test(String(site.termType || ""))) {
        badgeRow.appendChild(App.UI.createBadge("临时", "primary"));
      }
      if (checkedThisShift) {
        badgeRow.appendChild(
          App.UI.createBadge(
            "本班已查 · " + (site.lastCheckResult || "正常"),
            site.lastCheckResult === "发现问题" ? "warning" : "success"
          )
        );
      }
      const sitePdfs = getSiteRectifyPdfs(site);
      if (sitePdfs.length > 0) {
        const archBadge = App.UI.createBadge("已归档 " + sitePdfs.length + " 份", "primary");
        archBadge.classList.add("scan-archive-badge");
        archBadge.title = "点击展开/收起已归档的整改通知书 PDF";
        archBadge.addEventListener("click", function () {
          if (expandedArchiveSiteIds.has(site.id)) {
            expandedArchiveSiteIds.delete(site.id);
          } else {
            expandedArchiveSiteIds.add(site.id);
          }
          App.renderCurrentTab();
        });
        badgeRow.appendChild(archBadge);
      }

      head.appendChild(badgeRow);
      if (site.lastCheckedAt) {
        const timeEl = document.createElement("span");
        timeEl.className = "text-muted";
        timeEl.textContent = "最近检查 " + site.lastCheckedAt;
        head.appendChild(timeEl);
      }
      card.appendChild(head);

      const titleEl = document.createElement("h3");
      titleEl.className = "card-title";
      titleEl.textContent = (site.stake ? site.stake + " " : "") + site.title;
      card.appendChild(titleEl);

      const metaParts = [
        site.schedule ? "时段：" + site.schedule : "",
        site.lanes ? "占用车道：" + site.lanes : "",
        site.contractor ? "施工方：" + site.contractor : ""
      ].filter(Boolean);
      if (metaParts.length > 0) {
        const meta = document.createElement("div");
        meta.className = "card-meta";
        meta.style.marginTop = "4px";
        metaParts.forEach(function (t) {
          const sp = document.createElement("span");
          sp.textContent = t;
          meta.appendChild(sp);
        });
        card.appendChild(meta);
      }

      // 展示问题整改记录
      const rectLogs = Array.isArray(site.rectifyLogs) ? site.rectifyLogs : [];
      if (rectLogs.length > 0) {
        const rectWrap = document.createElement("div");
        rectWrap.className = "patrol-rectify-list";
        rectLogs.forEach(function (r) {
          const box = document.createElement("div");
          box.className = "patrol-rectify-box" + (r.resolved ? " is-resolved" : "");

          const rTop = document.createElement("div");
          rTop.className = "patrol-rectify-head";
          const rTitle = document.createElement("strong");
          const rTypePrefix = r.rectifyType === "停工整改" ? "[停工整改] " : "";
          rTitle.textContent = (r.resolved ? "[已整改] " : "[待整改] ") + rTypePrefix + r.problem;
          rTop.appendChild(rTitle);

          if (!r.resolved) {
            const resolveBtn = document.createElement("button");
            resolveBtn.type = "button";
            resolveBtn.className = "btn btn-sm btn-primary";
            resolveBtn.textContent = "已整改完成";
            resolveBtn.addEventListener("click", function () {
              r.resolved = true;
              r.resolvedAt = shortNow();
              const anyLeft = site.rectifyLogs.some(function (x) {
                return x && !x.resolved;
              });
              if (!anyLeft && site.status === "待整改") {
                site.status = "在施";
              }
              site.updatedAt = Date.now();
              App.commitData();
              App.UI.showToast("已标记该施工问题整改完成", "success");
            });
            rTop.appendChild(resolveBtn);
          }
          box.appendChild(rTop);

          const subMeta = [
            r.time ? "记录时间：" + r.time : "",
            r.action ? "要求/处置：" + r.action : "",
            r.resolved && r.resolvedAt ? "销项：" + r.resolvedAt : ""
          ].filter(Boolean);
          if (subMeta.length > 0) {
            const mDiv = document.createElement("div");
            mDiv.className = "text-muted";
            mDiv.style.marginTop = "4px";
            mDiv.textContent = subMeta.join(" ｜ ");
            box.appendChild(mDiv);
          }

          const strip = App.UI.createImageStrip({ imageIds: r.imageIds });
          if (strip) {
            box.appendChild(strip);
          }
          rectWrap.appendChild(box);
        });
        card.appendChild(rectWrap);
      }

      // 展示已归档的整改通知书 PDF 列表（点击「已归档 N 份」角标展开/收起）
      if (sitePdfs.length > 0 && expandedArchiveSiteIds.has(site.id)) {
        const pdfWrap = document.createElement("div");
        pdfWrap.className = "scan-archive-list";
        sitePdfs.forEach(function (pm) {
          const row = document.createElement("div");
          row.className = "scan-archive-item";

          const info = document.createElement("div");
          const fn = document.createElement("strong");
          fn.style.fontSize = "13px";
          fn.textContent = pm.fileName || "整改通知书.pdf";
          const metaSub = document.createElement("div");
          metaSub.className = "text-muted";
          metaSub.textContent =
            (pm.imported ? "已导入 PDF" : (pm.pageCount || 1) + " 页") +
            " · " +
            (App.FileStore ? App.FileStore.formatBytes(pm.size) : "") +
            (pm.createdAt ? " · " + pm.createdAt : "");
          info.appendChild(fn);
          info.appendChild(metaSub);

          const ops = document.createElement("div");
          ops.className = "badge-row";

          const viewPdfBtn = document.createElement("button");
          viewPdfBtn.type = "button";
          viewPdfBtn.className = "btn btn-sm btn-primary";
          viewPdfBtn.textContent = "预览/下载";
          viewPdfBtn.addEventListener("click", function () {
            previewOrDownloadRectifyPdf(pm);
          });

          const delPdfBtn = document.createElement("button");
          delPdfBtn.type = "button";
          delPdfBtn.className = "btn btn-sm btn-danger-outline";
          delPdfBtn.textContent = "删除";
          delPdfBtn.addEventListener("click", function () {
            App.UI.confirmDialog("删除归档 PDF", "确认删除「" + (pm.fileName || "整改通知书.pdf") + "」吗？", {
              confirmText: "删除",
              danger: true
            }).then(function (ok) {
              if (!ok) return;
              if (App.FileStore && pm.fileId) {
                App.FileStore.deleteFile(pm.fileId);
              }
              site.rectifyPdfs = getSiteRectifyPdfs(site).filter(function (x) {
                return x.id !== pm.id;
              });
              site.updatedAt = Date.now();
              App.commitData();
              App.UI.showToast("已删除该份整改通知书 PDF", "info");
            });
          });

          ops.appendChild(viewPdfBtn);
          ops.appendChild(delPdfBtn);
          row.appendChild(info);
          row.appendChild(ops);
          pdfWrap.appendChild(row);
        });
        card.appendChild(pdfWrap);
      }

      const actions = document.createElement("div");
      actions.className = "card-actions";

      if (!isEnded) {
        appendConstructionActionButtons(actions, site, { checkedThisShift: checkedThisShift });
      } else {
        const reopenBtn = document.createElement("button");
        reopenBtn.type = "button";
        reopenBtn.className = "btn btn-sm btn-secondary";
        reopenBtn.textContent = "恢复在施";
        reopenBtn.addEventListener("click", function () {
          if (site.exitStatus === "未进场（已归档）" || site.entryStatus === "不进场") {
            site.entryStatus = "未进场";
          }
          site.status = "在施";
          site.exitStatus = "未撤场";
          site.updatedAt = Date.now();
          App.commitData();
          App.UI.showToast("已恢复为在施未撤场状态", "info");
        });
        actions.appendChild(reopenBtn);
      }

      // 只有存在问题整改记录（待整改 / 有整改历史 / 已有归档PDF）时，才显示整改通知书归档按钮
      const hasRectifyRecord = rectLogs.length > 0 || isPendingRect || sitePdfs.length > 0;
      let scanPdfBtn = null;
      let importPdfBtn = null;
      if (hasRectifyRecord) {
        scanPdfBtn = document.createElement("button");
        scanPdfBtn.type = "button";
        scanPdfBtn.className = "btn btn-sm btn-secondary";
        scanPdfBtn.textContent = "扫描整改通知书";
        scanPdfBtn.addEventListener("click", function () {
          openScanRectifyPdfModal(site);
        });

        importPdfBtn = document.createElement("button");
        importPdfBtn.type = "button";
        importPdfBtn.className = "btn btn-sm btn-outline";
        importPdfBtn.textContent = "导入整改通知书 (PDF)";
        importPdfBtn.addEventListener("click", function () {
          triggerImportExistingRectifyPdf(site);
        });
      }

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-sm btn-outline";
      copyBtn.textContent = "复制";
      copyBtn.addEventListener("click", function () {
        App.Utils.copyText(formatSingleConstructionText(site)).then(function (ok) {
          App.UI.showToast(ok ? "已复制施工信息" : "复制失败", ok ? "success" : "error");
        });
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-outline";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", function () {
        openConstructionModal(site, null);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("删除施工点", "确认删除「" + site.stake + " " + site.title + "」记录吗？", {
          confirmText: "删除",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          const imgToDel = [];
          (site.rectifyLogs || []).forEach(function (r) {
            (r.imageIds || []).forEach(function (id) {
              imgToDel.push(id);
            });
          });
          if (App.ImageStore && imgToDel.length > 0) {
            App.ImageStore.deleteImages(imgToDel);
          }
          if (App.FileStore) {
            getSiteRectifyPdfs(site).forEach(function (pm) {
              if (pm.fileId) {
                App.FileStore.deleteFile(pm.fileId);
              }
            });
          }
          App.getData().constructionSites = getConstructionSites().filter(function (x) {
            return x.id !== site.id;
          });
          App.commitData();
          App.UI.showToast("已删除施工点", "info");
        });
      });

      if (scanPdfBtn) {
        actions.appendChild(scanPdfBtn);
      }
      if (importPdfBtn) {
        actions.appendChild(importPdfBtn);
      }
      actions.appendChild(copyBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);

      // 若存在转场历史，卡片底部显示可折叠的「转场记录 (X)」，按时间倒序展示历次方向与桩号变化
      const relocList = getRelocationHistory(site);
      if (relocList.length > 0) {
        const relocDetails = document.createElement("details");
        relocDetails.className = "audit-more-details";
        relocDetails.style.marginTop = "8px";
        relocDetails.style.paddingTop = "6px";
        relocDetails.style.borderTop = "1px dashed var(--border-color, #e2e8f0)";

        const relocSummary = document.createElement("summary");
        relocSummary.style.cursor = "pointer";
        relocSummary.style.fontSize = "12px";
        relocSummary.style.fontWeight = "600";
        relocSummary.style.color = "var(--primary, #2563eb)";
        relocSummary.textContent = "转场记录 (" + relocList.length + ")";
        relocDetails.appendChild(relocSummary);

        const histWrap = document.createElement("div");
        histWrap.className = "section-stack";
        histWrap.style.gap = "6px";
        histWrap.style.marginTop = "6px";

        relocList.slice().reverse().forEach(function (rh) {
          const row = document.createElement("div");
          row.className = "text-muted";
          row.style.fontSize = "12px";
          row.style.lineHeight = "1.45";
          const routeText =
            (rh.oldDirection || "") +
            " " +
            (rh.oldStake || "未填") +
            " → " +
            (rh.newDirection || "") +
            " " +
            (rh.newStake || "未填");
          const parts = [];
          if (rh.time) parts.push("[" + rh.time + "]");
          parts.push(routeText);
          if (rh.note) parts.push("（" + rh.note + "）");
          row.textContent = parts.join(" ");
          histWrap.appendChild(row);
        });
        relocDetails.appendChild(histWrap);
        card.appendChild(relocDetails);
      }

      wrap.appendChild(card);
    });
    }

    // ==================== 底部默认折叠：「不占道 / 移动作业（备查）」独立区域 ====================
    const nlCard = document.createElement("section");
    nlCard.className = "card";
    nlCard.style.marginTop = "12px";

    const nlHead = document.createElement("div");
    nlHead.className = "card-header";
    nlHead.style.marginBottom = "0";
    nlHead.style.gap = "8px";

    const nlTitleWrap = document.createElement("div");
    const nlTitle = document.createElement("h3");
    nlTitle.className = "card-title";
    nlTitle.textContent = "不占道 / 移动作业（备查）（" + nonLaneSites.length + "）";
    const nlSub = document.createElement("div");
    nlSub.className = "text-muted";
    nlSub.style.fontSize = "12px";
    nlSub.textContent = "不计入在施统计、不进巡查路线、不自动移交下一班";
    nlTitleWrap.appendChild(nlTitle);
    nlTitleWrap.appendChild(nlSub);

    const nlToggleBtn = document.createElement("button");
    nlToggleBtn.type = "button";
    nlToggleBtn.className = "btn btn-sm btn-outline";
    nlToggleBtn.style.flexShrink = "0";
    nlToggleBtn.textContent = nonLaneExpanded ? "收起 ▲" : "展开 ▼";

    nlHead.appendChild(nlTitleWrap);
    nlHead.appendChild(nlToggleBtn);
    nlCard.appendChild(nlHead);

    const nlBody = document.createElement("div");
    nlBody.className = "section-stack";
    nlBody.style.marginTop = "10px";
    nlBody.hidden = !nonLaneExpanded;
    nlBody.style.display = nonLaneExpanded ? "flex" : "none";

    const nlSearch = document.createElement("input");
    nlSearch.type = "search";
    nlSearch.className = "form-control";
    nlSearch.placeholder = "搜索内容、车牌、负责人/安全员姓名、桩号…";
    nlSearch.value = nonLaneKeyword;
    nlBody.appendChild(nlSearch);

    const nlListBox = document.createElement("div");
    nlListBox.className = "section-stack";
    nlBody.appendChild(nlListBox);

    function appendClickablePhones(containerEl, label, rawText) {
      if (!rawText) return;
      const line = document.createElement("div");
      line.style.fontSize = "12px";
      const prefix = document.createElement("span");
      prefix.className = "text-muted";
      prefix.textContent = label + "：";
      line.appendChild(prefix);
      const phoneRe = /(1[3-9]\d{9})/g;
      let lastIdx = 0;
      let m;
      while ((m = phoneRe.exec(rawText)) !== null) {
        if (m.index > lastIdx) {
          line.appendChild(document.createTextNode(rawText.slice(lastIdx, m.index)));
        }
        const a = document.createElement("a");
        a.href = "tel:" + m[1];
        a.textContent = m[1];
        a.style.color = "var(--primary, #1D4ED8)";
        a.style.fontWeight = "600";
        line.appendChild(a);
        lastIdx = m.index + m[1].length;
      }
      if (lastIdx < rawText.length) {
        line.appendChild(document.createTextNode(rawText.slice(lastIdx)));
      }
      containerEl.appendChild(line);
    }

    function renderNonLaneList() {
      nlListBox.textContent = "";
      const kw = nonLaneKeyword.trim().toLowerCase();
      const matched = nonLaneSites.filter(function (s) {
        if (!kw) return true;
        const hay = [s.title, s.vehicles, s.siteLead, s.safetyOfficer, s.phone, s.contractor, s.stake, s.workers, s.remark]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.indexOf(kw) !== -1;
      });
      if (matched.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = nonLaneSites.length === 0 ? "暂无不占道/移动作业备查记录。" : "未找到匹配的备查记录。";
        nlListBox.appendChild(empty);
        return;
      }

      matched.forEach(function (s) {
        const c = document.createElement("div");
        c.className = "card";
        c.style.padding = "10px 12px";

        const headLine = document.createElement("div");
        headLine.style.fontWeight = "700";
        headLine.style.fontSize = "14px";
        headLine.textContent = [s.direction, s.stake, s.title].filter(Boolean).join(" · ");
        c.appendChild(headLine);

        if (s.schedule) {
          const sd = document.createElement("div");
          sd.className = "text-muted";
          sd.style.fontSize = "12px";
          sd.style.marginTop = "2px";
          sd.textContent = "时段：" + s.schedule;
          c.appendChild(sd);
        }
        if (s.company) {
          const cp = document.createElement("div");
          cp.className = "text-muted";
          cp.style.fontSize = "12px";
          cp.textContent = "单位：" + s.company;
          c.appendChild(cp);
        }
        appendClickablePhones(c, "现场负责人", s.siteLead);
        appendClickablePhones(c, "安全员", s.safetyOfficer ? [s.safetyOfficer, s.phone].filter(Boolean).join(" ") : (s.phone || ""));
        if (s.vehicles) {
          const vEl = document.createElement("div");
          vEl.className = "text-muted";
          vEl.style.fontSize = "12px";
          vEl.textContent = "作业车辆：" + s.vehicles;
          c.appendChild(vEl);
        }
        if (s.workers) {
          const wEl = document.createElement("div");
          wEl.className = "text-muted";
          wEl.style.fontSize = "12px";
          wEl.textContent = "作业人员：" + s.workers;
          c.appendChild(wEl);
        }
        if (s.remark) {
          const rEl = document.createElement("div");
          rEl.style.fontSize = "12px";
          rEl.style.marginTop = "2px";
          rEl.textContent = "备注：" + s.remark;
          c.appendChild(rEl);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "6px";

        const cpBtn = document.createElement("button");
        cpBtn.type = "button";
        cpBtn.className = "btn btn-sm btn-outline";
        cpBtn.textContent = "复制";
        cpBtn.addEventListener("click", function () {
          App.Utils.copyText(formatSingleConstructionText(s)).then(function (ok) {
            App.UI.showToast(ok ? "已复制备查信息" : "复制失败", ok ? "success" : "error");
          });
        });

        const delNlBtn = document.createElement("button");
        delNlBtn.type = "button";
        delNlBtn.className = "btn btn-sm btn-danger-outline";
        delNlBtn.textContent = "删除";
        delNlBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除备查记录", "确认删除「" + (s.title || "移动作业") + "」吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            App.getData().constructionSites = getConstructionSites().filter(function (x) {
              return x.id !== s.id;
            });
            App.commitData();
            App.UI.showToast("已删除备查记录", "info");
          });
        });

        ops.appendChild(cpBtn);
        ops.appendChild(delNlBtn);
        c.appendChild(ops);
        nlListBox.appendChild(c);
      });
    }

    nlSearch.addEventListener("input", function () {
      nonLaneKeyword = nlSearch.value;
      renderNonLaneList();
    });
    nlToggleBtn.addEventListener("click", function () {
      nonLaneExpanded = !nonLaneExpanded;
      nlBody.hidden = !nonLaneExpanded;
      nlBody.style.display = nonLaneExpanded ? "flex" : "none";
      nlToggleBtn.textContent = nonLaneExpanded ? "收起 ▲" : "展开 ▼";
      nlHead.style.marginBottom = nonLaneExpanded ? "4px" : "0";
      if (nonLaneExpanded) {
        renderNonLaneList();
      }
    });
    if (nonLaneExpanded) {
      renderNonLaneList();
    }

    nlCard.appendChild(nlBody);
    wrap.appendChild(nlCard);
  }

  /**
   * 渲染「服务区检查」子视图（极简：常用服务区一键正常/问题整改 + 整改闭环台账）。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function renderServiceAreaView(wrap) {
    const areas = App.getServiceAreas ? App.getServiceAreas() : [];
    const logs = getServiceAreaLogs();
    const ctx = getShiftCtx();

    // 1. 常用服务区快捷点检卡片
    const presetCard = document.createElement("section");
    presetCard.className = "card";

    const head = document.createElement("div");
    head.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "辖区服务区快捷记录";

    const headOps = document.createElement("div");
    headOps.className = "badge-row";

    const addRectBtn = document.createElement("button");
    addRectBtn.type = "button";
    addRectBtn.className = "btn btn-sm btn-danger-outline";
    addRectBtn.textContent = "+ 问题整改";
    addRectBtn.addEventListener("click", function () {
      openServiceAreaRectifyModal(null, null);
    });

    const cfgBtn = document.createElement("button");
    cfgBtn.type = "button";
    cfgBtn.className = "btn btn-sm btn-outline";
    cfgBtn.textContent = "服务区设置（" + areas.length + "）";
    cfgBtn.addEventListener("click", openServiceAreaManagerModal);

    headOps.appendChild(addRectBtn);
    headOps.appendChild(cfgBtn);
    head.appendChild(title);
    head.appendChild(headOps);
    presetCard.appendChild(head);

    if (areas.length === 0) {
      const emptyTip = document.createElement("p");
      emptyTip.className = "text-muted";
      emptyTip.style.margin = "0 0 10px";
      emptyTip.textContent = "先在「服务区设置」添加本中队辖区的服务区/停车区，进场巡查时即可一键记录正常或登记问题整改。";
      presetCard.appendChild(emptyTip);

      const quickCfgBtn = document.createElement("button");
      quickCfgBtn.type = "button";
      quickCfgBtn.className = "btn btn-sm btn-primary";
      quickCfgBtn.textContent = "+ 添加本中队常用服务区";
      quickCfgBtn.addEventListener("click", openServiceAreaManagerModal);
      presetCard.appendChild(quickCfgBtn);
    } else {
      // 本班双幅/各服务区防漏状态胶囊条：一眼看清哪一侧已查、哪一侧待查（点待查直接打卡）
      const checkStrip = document.createElement("div");
      checkStrip.className = "chip-scroll-x";
      checkStrip.style.marginBottom = "10px";
      areas.forEach(function (area) {
        const doneThisShift = logs.some(function (l) {
          return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
        });
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "chip-btn" + (doneThisShift ? " is-active" : "");
        pill.textContent = (doneThisShift ? "✓ " : "待查 · ") + area.name;
        pill.title = doneThisShift ? "本班已完成该服务区巡查" : "点击一键记录本班巡查正常";
        pill.addEventListener("click", function () {
          markServiceAreaNormal(area);
        });
        checkStrip.appendChild(pill);
      });
      presetCard.appendChild(checkStrip);

      const areaGrid = document.createElement("div");
      areaGrid.className = "section-stack";
      areas.forEach(function (area) {
        const shiftLogsForArea = logs.filter(function (l) {
          return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
        });
        const pendingCount = logs.filter(function (l) {
          return l && l.areaName === area.name && l.hasIssue && l.rectifyStatus === "待整改";
        }).length;

        const row = document.createElement("div");
        row.className = "sa-quick-row";

        const left = document.createElement("div");
        left.className = "sa-quick-info";
        const nameEl = document.createElement("strong");
        nameEl.className = "sa-quick-name";
        nameEl.textContent = area.name;
        left.appendChild(nameEl);

        const subRow = document.createElement("div");
        subRow.className = "badge-row";
        subRow.style.marginTop = "4px";
        if (area.stake || area.direction) {
          const locSpan = document.createElement("span");
          locSpan.className = "text-muted";
          locSpan.textContent = [area.stake, area.direction].filter(Boolean).join(" · ");
          subRow.appendChild(locSpan);
        }
        if (shiftLogsForArea.length > 0) {
          subRow.appendChild(App.UI.createBadge("本班已查 · " + shiftLogsForArea[0].checkedAt, "success"));
        }
        if (pendingCount > 0) {
          subRow.appendChild(App.UI.createBadge("待整改 " + pendingCount, "danger"));
        }
        left.appendChild(subRow);

        const right = document.createElement("div");
        right.className = "badge-row";

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-primary";
        okBtn.textContent = "巡查正常";
        okBtn.addEventListener("click", function () {
          markServiceAreaNormal(area);
        });

        const issueBtn = document.createElement("button");
        issueBtn.type = "button";
        issueBtn.className = "btn btn-sm btn-danger-outline";
        issueBtn.textContent = "问题整改";
        issueBtn.addEventListener("click", function () {
          openServiceAreaRectifyModal(area, null);
        });

        right.appendChild(okBtn);
        right.appendChild(issueBtn);
        row.appendChild(left);
        row.appendChild(right);
        areaGrid.appendChild(row);
      });
      presetCard.appendChild(areaGrid);
    }
    wrap.appendChild(presetCard);

    // 2. 服务区问题整改与巡查记录筛选及列表
    const pendingTotal = logs.filter(function (l) { return l.hasIssue && l.rectifyStatus === "待整改"; }).length;
    const shiftTotal = logs.filter(function (l) { return l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey; }).length;

    const filterBar = document.createElement("div");
    filterBar.className = "chip-scroll-x";
    [
      { key: "all", label: "全部记录 (" + logs.length + ")", cls: "" },
      { key: "pending", label: "待整改 (" + pendingTotal + ")", cls: pendingTotal > 0 ? " chip-btn-danger" : "" },
      { key: "shift", label: "本班记录 (" + shiftTotal + ")", cls: "" }
    ].forEach(function (f) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + f.cls + (saFilter === f.key ? " is-active" : "");
      btn.textContent = f.label;
      btn.addEventListener("click", function () {
        saFilter = f.key;
        App.renderCurrentTab();
      });
      filterBar.appendChild(btn);
    });
    wrap.appendChild(filterBar);

    const filteredLogs = logs.filter(function (l) {
      if (saFilter === "pending") {
        return l.hasIssue && l.rectifyStatus === "待整改";
      }
      if (saFilter === "shift") {
        return l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
      }
      return true;
    });

    if (filteredLogs.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState("暂无匹配的服务区记录", "进场巡查无异常点「巡查正常」，发现问题点「问题整改」登记跟进。")
      );
      return;
    }

    filteredLogs.forEach(function (log) {
      const isPending = log.hasIssue && log.rectifyStatus === "待整改";
      const card = document.createElement("article");
      card.className = "card" + (isPending ? " patrol-rectify-card" : "");

      const cHead = document.createElement("div");
      cHead.className = "card-header";
      const bRow = document.createElement("div");
      bRow.className = "badge-row";
      bRow.appendChild(
        App.UI.createBadge(
          !log.hasIssue ? "巡查正常" : log.rectifyStatus === "已整改" ? "已整改" : "待整改",
          !log.hasIssue || log.rectifyStatus === "已整改" ? "success" : "danger"
        )
      );
      const areaTitle = document.createElement("strong");
      areaTitle.textContent = log.areaName;
      bRow.appendChild(areaTitle);
      cHead.appendChild(bRow);

      const timeTxt = document.createElement("span");
      timeTxt.className = "text-muted";
      timeTxt.textContent = log.checkedAt || log.shiftDate || "";
      cHead.appendChild(timeTxt);
      card.appendChild(cHead);

      if (log.hasIssue) {
        const probP = document.createElement("p");
        probP.className = "card-note";
        probP.style.marginTop = "4px";
        probP.textContent = "存在问题：" + log.problem + (log.rectifyDemand ? "（要求/处置：" + log.rectifyDemand + "）" : "");
        card.appendChild(probP);
      }

      const strip = App.UI.createImageStrip({ imageIds: log.imageIds });
      if (strip) {
        card.appendChild(strip);
      }

      const actions = document.createElement("div");
      actions.className = "card-actions";

      if (isPending) {
        const doneBtn = document.createElement("button");
        doneBtn.type = "button";
        doneBtn.className = "btn btn-sm btn-primary";
        doneBtn.textContent = "已整改完成";
        doneBtn.addEventListener("click", function () {
          log.rectifyStatus = "已整改";
          log.updatedAt = Date.now();
          App.commitData();
          App.UI.showToast("已标记该服务区问题整改完成", "success");
        });
        actions.appendChild(doneBtn);
      }

      if (log.hasIssue) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openServiceAreaRectifyModal(null, log);
        });
        actions.appendChild(editBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        if (App.ImageStore && Array.isArray(log.imageIds) && log.imageIds.length > 0) {
          App.ImageStore.deleteImages(log.imageIds);
        }
        App.getData().serviceAreaLogs = getServiceAreaLogs().filter(function (x) {
          return x.id !== log.id;
        });
        App.commitData();
        App.UI.showToast("已删除该条服务区记录", "info");
      });
      actions.appendChild(delBtn);

      card.appendChild(actions);
      wrap.appendChild(card);
    });
  }

  /**
   * 汇总全线沿线待查点位（未闭环事件 + 在施施工点 + 建控区待查/整改点）并按桩号排序。
   * @param {{order?: "asc"|"desc", direction?: string, includeNormalCz?: boolean}} [opts] - 排序与筛选参数
   * @returns {Array<object>} 串联后的沿线点位列表
   */
  function collectRouteWaypoints(opts) {
    const cfg = opts || {};
    const order = cfg.order || "asc";
    const dirFilter = cfg.direction || "全部";
    const incNormalCz = Boolean(cfg.includeNormalCz);
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }

    const items = [];

    // 1. 未闭环事件（若已“咨询养护定时间并归档”，未到期前从沿线顺路隐藏，到期后自动恢复并提醒）
    // 同步全局班组筛选状态（本班 / 全部班组）
    const nowTs = Date.now();
    const globalTeamMode = typeof App.getGlobalTeamFilter === "function" ? App.getGlobalTeamFilter() : "ALL";
    const curShiftTeam = typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "A班";
    (data.issues || []).forEach(function (iss) {
      if (!iss || iss.status === "已闭环" || iss.status === "已销号") {
        return;
      }
      if (globalTeamMode === "CURRENT" && String(iss.shiftTeam || "").trim() !== curShiftTeam) {
        return;
      }
      let repairDuePassed = false;
      if (iss.archivedInRoute) {
        const dueTs = iss.repairPlanDate ? new Date(iss.repairPlanDate).getTime() : NaN;
        if (!Number.isNaN(dueTs) && nowTs < dueTs) {
          return;
        }
        if (!Number.isNaN(dueTs) && nowTs >= dueTs) {
          repairDuePassed = true;
        } else {
          // 已归档且无截止时间时保持隐藏
          return;
        }
      }
      const combined = [iss.stake, iss.description, iss.note].filter(Boolean).join(" ");
      let dir = "双向";
      if (/下行|往广西|广西方向|怀集方向/.test(combined)) dir = "广西方向";
      else if (/上行|往广州|广州方向|肇庆方向/.test(combined)) dir = "广州方向";
      const stakeNum = parseStakeNum(iss);
      const stakeMatch = combined.match(/[kK]\s*\d+(?:\+\d{1,4})?/);
      items.push({
        kind: "issue",
        kindLabel: repairDuePassed ? "已到修复期限" : "事件跟踪",
        tone: repairDuePassed ? "danger" : iss.status === "待处理" ? "warning" : "primary",
        stakeNum: stakeNum,
        stakeLabel: iss.stake || (stakeMatch ? stakeMatch[0].toUpperCase() : "未标桩号"),
        direction: dir,
        title: iss.description || "",
        sub:
          "状态：" +
          (iss.status || "待处理") +
          (repairDuePassed ? " ｜ 养护约定修复时间已到" : "") +
          (iss.note ? " ｜ " + iss.note : ""),
        raw: iss
      });
    });

    // 2. 在施 / 待整改施工点（排除不占道/移动作业备查记录）
    getConstructionSites().forEach(function (site) {
      if (!site || site.status === "已结束" || isNonLaneWork(site)) {
        return;
      }
      items.push({
        kind: "construction",
        kindLabel: site.status === "待整改" ? "施工待整改" : "在施施工",
        tone: site.status === "待整改" ? "danger" : "primary",
        stakeNum: parseStakeNum(site),
        stakeLabel: site.stake || "未标桩号",
        direction: normalizeDirection(site.direction),
        title: site.title || "涉路施工",
        sub: [site.schedule ? "时段：" + site.schedule : "", site.lastCheckedAt ? "最近查：" + site.lastCheckedAt : "本班待查"]
          .filter(Boolean)
          .join(" ｜ "),
        raw: site
      });
    });

    // 3. 建控区重点点位
    const czList = (data.controlZone && data.controlZone.records) || [];
    czList.forEach(function (cz) {
      if (!cz || cz.status === "已闭环") {
        return;
      }
      if (!incNormalCz && cz.status === "正常监控") {
        return;
      }
      const d = normalizeDirection(cz.direction || "双向");
      items.push({
        kind: "controlZone",
        kindLabel: "建控区·" + (cz.status || "待核查"),
        tone: cz.status === "跟进整改" ? "danger" : "warning",
        stakeNum: parseStakeNum(cz),
        stakeLabel: cz.stake || "未标桩号",
        direction: d,
        title: (cz.title || cz.category || "建控区点位"),
        sub: [cz.category, cz.lastReviewedAt ? "最近复查：" + cz.lastReviewedAt : "尚未复查"].filter(Boolean).join(" ｜ "),
        raw: cz
      });
    });

    return items
      .filter(function (w) {
        if (dirFilter === "全部") {
          return true;
        }
        return w.direction === dirFilter || w.direction === "双向";
      })
      .sort(function (a, b) {
        const aHas = a.stakeNum !== null;
        const bHas = b.stakeNum !== null;
        if (aHas && !bHas) return -1;
        if (!aHas && bHas) return 1;
        if (aHas && bHas && a.stakeNum !== b.stakeNum) {
          return order === "asc" ? a.stakeNum - b.stakeNum : b.stakeNum - a.stakeNum;
        }
        return 0;
      });
  }

  /**
   * 渲染「施工与服务区」主面板（挂载在「当班情况」第 2 个子 Tab）。
   * @param {HTMLElement} container - 挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const activeSitesCount = getConstructionSites().filter(function (s) {
      return s && !isNonLaneWork(s) && s.status !== "已结束" && s.entryStatus !== "不进场";
    }).length;
    const saPendingCount = getServiceAreaLogs().filter(function (l) { return l.hasIssue && l.rectifyStatus === "待整改"; }).length;

    // 顶部两模式切换胶囊条（沿线顺路已移至「事件跟踪」）
    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";
    [
      { key: "construction", label: "施工检查 (" + activeSitesCount + ")" },
      { key: "serviceArea", label: "服务区" + (saPendingCount > 0 ? " (待改" + saPendingCount + ")" : "") }
    ].forEach(function (tab) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "comp-mode-btn" + (activeView === tab.key ? " is-active" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", function () {
        if (activeView !== tab.key) {
          activeView = tab.key;
          App.renderCurrentTab();
        }
      });
      modeSwitch.appendChild(btn);
    });
    wrap.appendChild(modeSwitch);

    if (activeView === "serviceArea") {
      renderServiceAreaView(wrap);
    } else {
      renderConstructionView(wrap);
    }

    container.appendChild(wrap);
  }

  /**
   * 返回当前子视图下右下角悬浮 + 按钮行为。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    if (activeView === "serviceArea") {
      return {
        label: "登记服务区问题整改",
        action: function () {
          openServiceAreaRectifyModal(null, null);
        }
      };
    }
    return {
      label: "登记施工点",
      action: function () {
        openConstructionModal(null, null);
      }
    };
  }

  const ROUTE_STORAGE_KEY = "luzheng_patrol_route_v1";
  const PRESET_ROUTES_STORAGE_KEY = "luzheng_preset_routes_v1";
  const KEY_STAKES_STORAGE_KEY = "luzheng_key_stakes_v1";
  let routePlannerExpanded = false;
  let routePlannerTab = "construction"; // "construction"（施工） | "events"（事件跟踪与其他）
  let activeRouteId = "";

  // 三中队参考固定路线（仅在用户点击「一键导入参考路线」时写入，支持自由改名与调整节点）
  const DEFAULT_PRESET_ROUTES = [
    {
      id: "route_demo_1",
      name: "路线一（先云东海后黄田）",
      start: "龙甫服务区",
      turn: "云东海收费站",
      turn2: "黄田收费站",
      end: "龙甫服务区"
    },
    {
      id: "route_demo_2",
      name: "路线二（先黄田后云东海）",
      start: "龙甫服务区",
      turn: "黄田收费站",
      turn2: "云东海收费站",
      end: "龙甫服务区"
    }
  ];

  // 三中队辖区默认核心重要桩号模板（优先读取全线桩号库 stake-library.js，精确到米）
  const DEFAULT_KEY_STAKES =
    App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getSquadStakes === "function"
      ? App.Data.StakeLibrary.getSquadStakes("squad3", { coreOnly: true })
      : [
          { name: "黄田互通", stake: "K2658+639", note: "二/三中队交界" },
          { name: "黄田收费站", stake: "K2659+073", note: "2入3出" },
          { name: "英兴隧道", stake: "K2660+384", note: "K2660+384～K2660+599（长215米）" },
          { name: "英兴互通立交", stake: "K2661+160", note: "接汕湛高速" },
          { name: "大崛岭2号隧道", stake: "K2662+126", note: "K2662+126～K2662+570（长445米）" },
          { name: "大崛岭1号隧道", stake: "K2662+757", note: "K2662+757～K2663+809（长1052米）" },
          { name: "马头塘隧道", stake: "K2665+066", note: "K2665+066～K2666+101（长1035米）" },
          { name: "下布隧道", stake: "K2669+464", note: "K2669+464～K2669+884（长420米）" },
          { name: "四会西收费站", stake: "K2671+133", note: "3入4出" },
          { name: "龙甫服务区", stake: "K2677+794", note: "南区/北区服务区检查点" },
          { name: "张洞互通立交", stake: "K2686+883", note: "接肇花高速/广佛肇高速" },
          { name: "沙沥互通立交", stake: "K2691+686", note: "沙沥互通枢纽" },
          { name: "大旺收费站", stake: "K2693+786", note: "4入4出" },
          { name: "北江特大桥", stake: "K2695+740", note: "长2913.38米" },
          { name: "肇庆佛山分界点", stake: "K2699+100", note: "肇庆/佛山市界" },
          { name: "唐家收费站", stake: "K2705+942", note: "4入6出" },
          { name: "云东海站", stake: "K2706+000", note: "云东海收费站，三中队终点调头位" }
        ];

  /**
   * 读取本地保存的重要桩号列表（按桩号从小到大排序）。
   * @returns {Array<{id: string, name: string, stake: string, note: string}>} 重要桩号数组
   */
  function loadKeyStakes() {
    try {
      const raw = global.localStorage.getItem(KEY_STAKES_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(function (x) {
          return x && typeof x === "object" && String(x.name || "").trim() && String(x.stake || "").trim();
        })
        .map(function (x, i) {
          const exact = parseExactStake(x.stake);
          const riskTags = Array.isArray(x.riskTags)
            ? x.riskTags.map(function (t) { return String(t || "").trim(); }).filter(Boolean)
            : [];
          return {
            id: typeof x.id === "string" && x.id ? x.id : "ks_" + (i + 1) + "_" + Date.now(),
            name: String(x.name || "").trim(),
            stake: exact !== null ? formatExactStake(exact) : String(x.stake || "").trim(),
            riskTags: riskTags,
            customRisk: typeof x.customRisk === "string" ? x.customRisk.trim() : "",
            note: typeof x.note === "string" ? x.note.trim() : ""
          };
        })
        .sort(function (a, b) {
          const na = parseExactStake(a.stake);
          const nb = parseExactStake(b.stake);
          if (na !== null && nb !== null) return na - nb;
          return 0;
        });
    } catch (_) {
      return [];
    }
  }

  /**
   * 保存重要桩号列表至 localStorage。
   * @param {Array<{id: string, name: string, stake: string, note?: string}>} list - 重要桩号列表
   * @returns {void}
   */
  function saveKeyStakes(list) {
    try {
      const sorted = (Array.isArray(list) ? list : [])
        .slice()
        .sort(function (a, b) {
          const na = parseExactStake(a.stake);
          const nb = parseExactStake(b.stake);
          if (na !== null && nb !== null) return na - nb;
          return 0;
        });
      global.localStorage.setItem(KEY_STAKES_STORAGE_KEY, JSON.stringify(sorted));
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 解析路线节点输入（支持直接填精确桩号如 K2677+790，也支持填已保存的重要桩号名称如「龙甫服务区」）。
   * @param {string} raw - 用户输入文本
   * @param {Array<object>} [keyStakes] - 可选传入的重要桩号列表
   * @returns {{km: number, label: string, name: string} | null} 解析结果或 null
   */
  function resolveRouteNode(raw, keyStakes) {
    const text = String(raw || "").trim();
    if (!text) {
      return null;
    }
    const list = Array.isArray(keyStakes) ? keyStakes : loadKeyStakes();
    // 1. 优先精准匹配重要桩号名称（或兼容“收费站/站”后缀差异，如“黄田收费站”匹配“黄田站”）
    const normNodeText = text.replace(/(收费站|站)$/, "");
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const normItemName = String(item.name || "").replace(/(收费站|站)$/, "");
      if (
        text === item.name ||
        text.indexOf(item.name) === 0 ||
        (normNodeText && normItemName && normNodeText === normItemName)
      ) {
        const km = parseExactStake(item.stake);
        if (km !== null) {
          return { km: km, label: item.name + " " + formatExactStake(km), name: item.name };
        }
      }
    }
    // 2. 尝试按精确桩号解析
    const directKm = parseExactStake(text);
    if (directKm !== null) {
      // 若恰好匹配某个重要桩号，顺带附带名称更直观
      const matched = list.find(function (item) {
        const ikm = parseExactStake(item.stake);
        return ikm !== null && Math.abs(ikm - directKm) < 0.0005;
      });
      return {
        km: directKm,
        label: matched ? matched.name + " " + formatExactStake(directKm) : formatExactStake(directKm),
        name: matched ? matched.name : ""
      };
    }
    return null;
  }

  /**
   * 打开「重要桩号管理」弹窗（支持新增、编辑、删除及一键导入三中队 13 个默认桩号）。
   * @param {Function} [onChanged] - 数据变更回调
   * @returns {void}
   */
  // 重点管控桩号段预设风险分类标签
  const KEY_STAKE_RISK_TAGS = [
    "隧道",
    "桥梁",
    "高边坡",
    "雨天防汛",
    "节假日/潮汐",
    "燃气管道交叉段",
    "建筑控制区易违建段",
    "其他重点段"
  ];

  /**
   * 获取重点桩号的风险分类标签（完全向后兼容旧记录：未填 riskTags 时按名称自动识别隧道/桥梁）。
   * @param {object} item - 重要桩号对象
   * @returns {string[]} 风险标签数组
   */
  function getKeyStakeRiskTags(item) {
    if (!item || typeof item !== "object") {
      return [];
    }
    const tags = [];
    if (Array.isArray(item.riskTags) && item.riskTags.length > 0) {
      item.riskTags.forEach(function (t) {
        const clean = String(t || "").trim();
        if (clean && tags.indexOf(clean) === -1) {
          tags.push(clean);
        }
      });
    } else {
      const name = String(item.name || "");
      if (/隧道/.test(name)) tags.push("隧道");
      else if (/大桥|高架|桥/.test(name)) tags.push("桥梁");
    }
    if (item.customRisk && String(item.customRisk).trim()) {
      const cr = String(item.customRisk).trim();
      if (tags.indexOf(cr) === -1) {
        tags.push(cr);
      }
    }
    return tags;
  }

  /**
   * 打开「重点管控桩号段（原重要桩号/隧道）」管理弹窗：
   * 支持风险分类多选标签、管控提示/备注、编辑、按风险筛选与桩号升/降序排列。
   * @param {Function} [onChanged] - 变更回调
   * @returns {void}
   */
  function openKeyStakesModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    let selectedRisks = new Set();
    let filterRisk = "全部";
    let searchQuery = "";
    let sortOrder = "asc"; // "asc" | "desc"

    /**
     * 打开独立的二级「修改桩号/桥梁」弹窗：原地修改名称、精确桩号、风险标签与备注，
     * 保存后保持列表当前筛选与滚动位置不跳动。
     * @param {object} targetItem - 待修改的重点桩号对象
     * @returns {void}
     */
    function openEditKeyStakeModal(targetItem) {
      if (!targetItem) return;
      const editBody = document.createElement("div");
      editBody.className = "section-stack";

      const eNameIn = document.createElement("input");
      eNameIn.type = "text";
      eNameIn.className = "form-control";
      eNameIn.placeholder = "名称（如：北江特大桥、犁公顶隧道）";
      eNameIn.value = targetItem.name || "";

      const eStakeIn = document.createElement("input");
      eStakeIn.type = "text";
      eStakeIn.className = "form-control";
      eStakeIn.placeholder = "精确桩号（如：K2695+740）";
      eStakeIn.value = targetItem.stake || "";

      const eRow1 = document.createElement("div");
      eRow1.className = "form-row-2";
      eRow1.appendChild(App.UI.createFormGroup("点位 / 桥梁名称", eNameIn, { required: true }));
      eRow1.appendChild(App.UI.createFormGroup("精确桩号", eStakeIn, { required: true }));
      editBody.appendChild(eRow1);

      const eRisks = new Set(
        Array.isArray(targetItem.riskTags) && targetItem.riskTags.length > 0
          ? targetItem.riskTags.filter(function (t) { return KEY_STAKE_RISK_TAGS.indexOf(t) !== -1; })
          : getKeyStakeRiskTags(targetItem).filter(function (t) { return KEY_STAKE_RISK_TAGS.indexOf(t) !== -1; })
      );

      const eRiskBox = document.createElement("div");
      eRiskBox.className = "chip-scroll-x";

      const eCustomIn = document.createElement("input");
      eCustomIn.type = "text";
      eCustomIn.className = "form-control";
      eCustomIn.placeholder = "输入自定义风险类型（如：易积水段、团雾多发段）";
      eCustomIn.value = targetItem.customRisk || "";
      const eCustomGroup = App.UI.createFormGroup("自定义风险说明（选填）", eCustomIn);

      function renderEditRiskChips() {
        eRiskBox.textContent = "";
        KEY_STAKE_RISK_TAGS.forEach(function (tag) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "chip-btn" + (eRisks.has(tag) ? " is-active" : "");
          btn.textContent = tag;
          btn.addEventListener("click", function () {
            if (eRisks.has(tag)) eRisks.delete(tag);
            else eRisks.add(tag);
            renderEditRiskChips();
          });
          eRiskBox.appendChild(btn);
        });
        eCustomGroup.hidden = !eRisks.has("其他重点段");
      }
      renderEditRiskChips();
      editBody.appendChild(App.UI.createFormGroup("风险类型标签（可多选）", eRiskBox));
      editBody.appendChild(eCustomGroup);

      const eNoteIn = document.createElement("input");
      eNoteIn.type = "text";
      eNoteIn.className = "form-control";
      eNoteIn.placeholder = "如：特大桥、3入4出、跨线渡槽、注意观察护栏";
      eNoteIn.value = targetItem.note || "";
      editBody.appendChild(App.UI.createFormGroup("管控提示 / 备注（选填）", eNoteIn));

      const eFooter = document.createDocumentFragment();
      const eCancelBtn = document.createElement("button");
      eCancelBtn.type = "button";
      eCancelBtn.className = "btn btn-outline";
      eCancelBtn.textContent = "取消";
      const eSaveBtn = document.createElement("button");
      eSaveBtn.type = "button";
      eSaveBtn.className = "btn btn-primary";
      eSaveBtn.textContent = "保存修改";
      eFooter.appendChild(eCancelBtn);
      eFooter.appendChild(eSaveBtn);

      const closeEdit = App.UI.openModal({
        title: "修改桩号 / 桥梁信息",
        bodyEl: editBody,
        footerEl: eFooter
      });

      eCancelBtn.addEventListener("click", closeEdit);

      function commitEdit() {
        const nextName = eNameIn.value.trim();
        const nextStakeRaw = eStakeIn.value.trim();
        const nextKm = parseExactStake(nextStakeRaw);
        if (!nextName) {
          App.UI.showToast("请填写点位或桥梁名称", "warning");
          eNameIn.focus();
          return;
        }
        if (nextKm === null) {
          App.UI.showToast("请输入有效的精确桩号（如 K2677+794）", "warning");
          eStakeIn.focus();
          return;
        }
        const formatted = formatExactStake(nextKm);
        const list = loadKeyStakes();
        const idx = list.findIndex(function (x) { return x.id === targetItem.id; });
        if (idx === -1) {
          closeEdit();
          return;
        }
        list[idx] = Object.assign({}, list[idx], {
          name: nextName,
          stake: formatted,
          riskTags: Array.from(eRisks),
          customRisk: eRisks.has("其他重点段") ? eCustomIn.value.trim() : "",
          note: eNoteIn.value.trim()
        });
        saveKeyStakes(list);
        closeEdit();
        renderFilterBar();
        renderList();
        notify();
        App.UI.showToast("已修改：" + nextName + " " + formatted, "success");
      }

      eSaveBtn.addEventListener("click", commitEdit);
      [eNameIn, eStakeIn, eNoteIn].forEach(function (inp) {
        inp.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commitEdit();
          }
        });
      });

      global.requestAnimationFrame(function () {
        eNameIn.focus();
      });
    }

    // 1. 分中队全线官方桩号库快捷导入卡（支持一/二/三中队按核心或全量导入）
    const stakeLib = App.Data && App.Data.StakeLibrary ? App.Data.StakeLibrary : null;
    const squadImportCard = document.createElement("div");
    squadImportCard.className = "card";
    squadImportCard.style.padding = "10px 12px";

    const currentSquadName =
      App.Modules && App.Modules["squad-settings"] && typeof App.Modules["squad-settings"].getConfig === "function"
        ? App.Modules["squad-settings"].getConfig().squadName
        : "";
    let selectedSquadKey = stakeLib ? stakeLib.detectSquadKey(currentSquadName) : "squad3";

    const squadHeader = document.createElement("div");
    squadHeader.className = "card-header";
    squadHeader.style.marginBottom = "8px";
    const squadTitle = document.createElement("strong");
    squadTitle.textContent = "二广高速全线分中队桩号库导入";
    squadHeader.appendChild(squadTitle);
    squadImportCard.appendChild(squadHeader);

    const squadSelect = document.createElement("select");
    squadSelect.className = "form-control";
    const squadList = stakeLib
      ? stakeLib.SQUADS
      : [{ key: "squad3", name: "三中队", rangeLabel: "黄田互通 — 云东海收费站" }];
    squadList.forEach(function (sq) {
      const opt = document.createElement("option");
      opt.value = sq.key;
      opt.textContent = sq.name + "（" + sq.rangeLabel + " · " + sq.jurisdictionMin + "～" + sq.jurisdictionMax + "）";
      squadSelect.appendChild(opt);
    });
    squadSelect.value = selectedSquadKey;
    squadImportCard.appendChild(squadSelect);

    const importBtnRow = document.createElement("div");
    importBtnRow.className = "form-row-2";
    importBtnRow.style.marginTop = "8px";

    const importCoreBtn = document.createElement("button");
    importCoreBtn.type = "button";
    importCoreBtn.className = "btn btn-secondary btn-block";

    const importAllBtn = document.createElement("button");
    importAllBtn.type = "button";
    importAllBtn.className = "btn btn-outline btn-block";

    function updateSquadImportLabels() {
      const coreItems = stakeLib ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: true }) : DEFAULT_KEY_STAKES;
      const allItems = stakeLib ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: false }) : DEFAULT_KEY_STAKES;
      importCoreBtn.textContent = "导入核心点位 (" + coreItems.length + ")";
      importAllBtn.textContent = "导入全部构造物 (" + allItems.length + ")";
    }
    updateSquadImportLabels();
    squadSelect.addEventListener("change", function () {
      selectedSquadKey = squadSelect.value;
      updateSquadImportLabels();
    });

    importBtnRow.appendChild(importCoreBtn);
    importBtnRow.appendChild(importAllBtn);
    squadImportCard.appendChild(importBtnRow);

    const importHint = document.createElement("div");
    importHint.className = "text-muted";
    importHint.style.fontSize = "12px";
    importHint.style.marginTop = "6px";
    importHint.textContent = "核心点位含互通、收费站、服务区、隧道、特大桥、西气东输管线及潮汐开口；全部构造物另含沿线全部大中桥/高架/分离立交。";
    squadImportCard.appendChild(importHint);
    body.appendChild(squadImportCard);

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "名称（如：大崛岭1号隧道、某燃气交叉段）";

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "精确桩号（如：K2663+500）";

    const row1 = document.createElement("div");
    row1.className = "form-row-2";
    row1.appendChild(App.UI.createFormGroup("点位名称", nameInput));
    row1.appendChild(App.UI.createFormGroup("精确桩号", stakeInput));
    addCard.appendChild(row1);

    // 风险类型标签多选胶囊
    const riskBox = document.createElement("div");
    riskBox.className = "chip-scroll-x";
    riskBox.style.marginBottom = "8px";

    const customRiskInput = document.createElement("input");
    customRiskInput.type = "text";
    customRiskInput.className = "form-control";
    customRiskInput.placeholder = "输入自定义风险类型（如：易积水段、团雾多发段）";
    const customRiskGroup = App.UI.createFormGroup("自定义风险说明（选填）", customRiskInput);
    customRiskGroup.hidden = true;

    function renderRiskChips() {
      riskBox.textContent = "";
      KEY_STAKE_RISK_TAGS.forEach(function (tag) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (selectedRisks.has(tag) ? " is-active" : "");
        btn.textContent = tag;
        btn.addEventListener("click", function () {
          if (selectedRisks.has(tag)) {
            selectedRisks.delete(tag);
          } else {
            selectedRisks.add(tag);
          }
          renderRiskChips();
        });
        riskBox.appendChild(btn);
      });
      customRiskGroup.hidden = !selectedRisks.has("其他重点段");
    }
    renderRiskChips();

    addCard.appendChild(App.UI.createFormGroup("风险类型标签（可多选）", riskBox));
    addCard.appendChild(customRiskGroup);

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "如：驾车降速观察隔离栅、留意动土反光物";
    addCard.appendChild(App.UI.createFormGroup("管控提示 / 备注（选填）", noteInput));

    const btnRow = document.createElement("div");
    btnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加重点桩号";

    btnRow.appendChild(addBtn);
    addCard.appendChild(btnRow);
    body.appendChild(addCard);

    function resetForm() {
      nameInput.value = "";
      stakeInput.value = "";
      noteInput.value = "";
      customRiskInput.value = "";
      selectedRisks = new Set();
      renderRiskChips();
    }

    // 筛选、搜索与排序条
    const filterBar = document.createElement("div");
    filterBar.className = "card";
    filterBar.style.padding = "8px 10px";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "快速检索点位名称或桩号（如：2662、隧道、古水、西气东输）...";
    searchInput.style.marginBottom = "8px";
    searchInput.addEventListener("input", function () {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderFilterBar();
      renderList();
    });
    filterBar.appendChild(searchInput);

    const riskFilterRow = document.createElement("div");
    riskFilterRow.className = "chip-scroll-x";
    filterBar.appendChild(riskFilterRow);

    const sortRow = document.createElement("div");
    sortRow.className = "badge-row";
    sortRow.style.marginTop = "8px";
    filterBar.appendChild(sortRow);
    body.appendChild(filterBar);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notify() {
      if (typeof onChanged === "function") {
        onChanged();
      }
      App.renderCurrentTab();
    }

    function renderFilterBar() {
      riskFilterRow.textContent = "";
      ["全部"].concat(KEY_STAKE_RISK_TAGS).forEach(function (tg) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (filterRisk === tg ? " is-active" : "");
        b.textContent = tg === "全部" ? "全部类型" : tg;
        b.addEventListener("click", function () {
          filterRisk = tg;
          renderFilterBar();
          renderList();
        });
        riskFilterRow.appendChild(b);
      });

      sortRow.textContent = "";
      [
        { key: "asc", label: "按桩号升序 ↑" },
        { key: "desc", label: "按桩号降序 ↓" }
      ].forEach(function (s) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (sortOrder === s.key ? "btn-primary" : "btn-outline");
        b.textContent = s.label;
        b.addEventListener("click", function () {
          sortOrder = s.key;
          renderFilterBar();
          renderList();
        });
        sortRow.appendChild(b);
      });

      // 批量清理按钮：支持「删除当前筛选」与「一键清空全部」，防止误导其他中队桩号后逐条删
      const curList = loadKeyStakes();
      if (curList.length > 0) {
        const isFiltered = filterRisk !== "全部" || Boolean(searchQuery);
        if (isFiltered) {
          const matched = curList.filter(function (item) {
            if (filterRisk !== "全部" && getKeyStakeRiskTags(item).indexOf(filterRisk) === -1) return false;
            if (searchQuery) {
              const hay = [item.name, item.stake, item.note, item.customRisk].join(" ").toLowerCase();
              if (hay.indexOf(searchQuery) === -1) return false;
            }
            return true;
          });
          if (matched.length > 0 && matched.length < curList.length) {
            const delMatchedBtn = document.createElement("button");
            delMatchedBtn.type = "button";
            delMatchedBtn.className = "btn btn-sm btn-danger-outline";
            delMatchedBtn.textContent = "删当前筛选 (" + matched.length + ")";
            delMatchedBtn.addEventListener("click", function () {
              App.UI.confirmDialog(
                "删除当前筛选的桩号",
                "确认批量删除当前筛选命中的 " + matched.length + " 个重点桩号？其余 " + (curList.length - matched.length) + " 个点位将保留。",
                { confirmText: "确认删除", danger: true }
              ).then(function (ok) {
                if (!ok) return;
                const dropIds = new Set(matched.map(function (m) { return m.id; }));
                const remain = loadKeyStakes().filter(function (x) { return !dropIds.has(x.id); });
                saveKeyStakes(remain);
                renderFilterBar();
                renderList();
                notify();
                App.UI.showToast("已批量删除 " + matched.length + " 个桩号", "info");
              });
            });
            sortRow.appendChild(delMatchedBtn);
          }
        }

        const clearAllBtn = document.createElement("button");
        clearAllBtn.type = "button";
        clearAllBtn.className = "btn btn-sm btn-danger-outline";
        clearAllBtn.style.marginLeft = "auto";
        clearAllBtn.textContent = "一键清空 (" + curList.length + ")";
        clearAllBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "一键清空桩号库",
            "确认清空当前全部 " + curList.length + " 个重点管控桩号？清空后可在上方重新选择本中队一键导入（不会删除历史事件记录）。",
            { confirmText: "确认清空", danger: true }
          ).then(function (ok) {
            if (!ok) return;
            saveKeyStakes([]);
            resetForm();
            filterRisk = "全部";
            searchQuery = "";
            searchInput.value = "";
            renderFilterBar();
            renderList();
            notify();
            App.UI.showToast("已清空全部重点桩号，可重新选择中队导入", "success");
          });
        });
        sortRow.appendChild(clearAllBtn);
      }
    }

    function renderList() {
      listBox.textContent = "";
      const rawList = loadKeyStakes();
      if (rawList.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            "暂无重点管控桩号段",
            "可在上方选择一/二/三中队一键导入官方桩号库，或手动添加自定义重点点位。"
          )
        );
        return;
      }

      const filtered = rawList
        .filter(function (item) {
          if (filterRisk !== "全部" && getKeyStakeRiskTags(item).indexOf(filterRisk) === -1) {
            return false;
          }
          if (searchQuery) {
            const hay = [item.name, item.stake, item.note, item.customRisk].join(" ").toLowerCase();
            if (hay.indexOf(searchQuery) === -1) return false;
          }
          return true;
        })
        .slice()
        .sort(function (a, b) {
          const ka = parseExactStake(a.stake);
          const kb = parseExactStake(b.stake);
          if (ka !== null && kb !== null && ka !== kb) {
            return sortOrder === "asc" ? ka - kb : kb - ka;
          }
          return 0;
        });

      const countTip = document.createElement("div");
      countTip.className = "text-muted";
      countTip.style.fontSize = "12px";
      countTip.textContent = "已入库 " + rawList.length + " 个点位" + (filtered.length !== rawList.length ? "（当前匹配 " + filtered.length + " 个）" : "");
      listBox.appendChild(countTip);

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无匹配的重点桩号", "可清空搜索关键词或切换风险类型标签。")
        );
        return;
      }

      filtered.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.name;
        const meta = document.createElement("span");
        meta.className = "badge badge-primary";
        meta.style.marginLeft = "8px";
        meta.textContent = item.stake;
        info.appendChild(title);
        info.appendChild(meta);

        // 展示风险分类标签
        const rTags = getKeyStakeRiskTags(item);
        if (rTags.length > 0) {
          const rRow = document.createElement("div");
          rRow.className = "badge-row";
          rRow.style.marginTop = "6px";
          rTags.forEach(function (rt) {
            const tone = rt === "隧道" || rt === "燃气管道交叉段" || rt === "高边坡" ? "warning" : "primary";
            rRow.appendChild(App.UI.createBadge(rt, tone));
          });
          info.appendChild(rRow);
        }

        if (item.note) {
          const noteDiv = document.createElement("div");
          noteDiv.className = "text-muted";
          noteDiv.style.marginTop = "4px";
          noteDiv.textContent = "管控提示：" + item.note;
          info.appendChild(noteDiv);
        }

        // 显示该重点桩号周边（±500m）的未闭环与历史累计事件数量
        const nearStats = countEventsNearKeyStake(item, 0.5);
        const statRow = document.createElement("div");
        statRow.className = "badge-row";
        statRow.style.marginTop = "6px";
        statRow.appendChild(
          App.UI.createBadge("待办 " + nearStats.openCount, nearStats.openCount > 0 ? "danger" : "neutral")
        );
        statRow.appendChild(App.UI.createBadge("累计 " + nearStats.totalCount, "neutral"));
        info.appendChild(statRow);

        const ops = document.createElement("div");
        ops.className = "badge-row";

        if (nearStats.totalCount > 0) {
          const viewEventsBtn = document.createElement("button");
          viewEventsBtn.type = "button";
          viewEventsBtn.className = "btn btn-sm btn-secondary";
          viewEventsBtn.textContent = "看事件";
          viewEventsBtn.addEventListener("click", function () {
            const centerKm = parseExactStake(item.stake);
            if (centerKm !== null && App.Modules && App.Modules.issues && App.Modules.issues.focusByKeyStake) {
              App.Modules.issues.focusByKeyStake(item.name, centerKm, 0.5);
              App.navigateTo("issues");
            }
          });
          ops.appendChild(viewEventsBtn);
        }

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "修改";
        editBtn.addEventListener("click", function () {
          openEditKeyStakeModal(item);
        });
        ops.appendChild(editBtn);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = loadKeyStakes().filter(function (x) {
            return x.id !== item.id;
          });
          saveKeyStakes(next);
          renderFilterBar();
          renderList();
          notify();
          App.UI.showToast("已删除该重点桩号", "info");
        });
        ops.appendChild(delBtn);

        head.appendChild(info);
        head.appendChild(ops);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      const stakeRaw = stakeInput.value.trim();
      const km = parseExactStake(stakeRaw);
      if (!name) {
        App.UI.showToast("请填写点位名称", "warning");
        nameInput.focus();
        return;
      }
      if (km === null) {
        App.UI.showToast("请输入有效的精确桩号（如 K2677+790）", "warning");
        stakeInput.focus();
        return;
      }
      const list = loadKeyStakes();
      const formatted = formatExactStake(km);
      const riskTags = Array.from(selectedRisks);
      const customRisk = selectedRisks.has("其他重点段") ? customRiskInput.value.trim() : "";
      const note = noteInput.value.trim();

      const existsIdx = list.findIndex(function (x) { return x.name === name; });
      if (existsIdx !== -1) {
        list[existsIdx].stake = formatted;
        list[existsIdx].riskTags = riskTags;
        list[existsIdx].customRisk = customRisk;
        list[existsIdx].note = note;
      } else {
        list.push({
          id: App.Utils.generateId("ks"),
          name: name,
          stake: formatted,
          riskTags: riskTags,
          customRisk: customRisk,
          note: note
        });
      }
      saveKeyStakes(list);
      resetForm();
      renderFilterBar();
      renderList();
      notify();
      App.UI.showToast("已保存重点桩号：" + name + " " + formatted, "success");
    });

    function importFromSquadLibrary(coreOnly) {
      const sqMeta = stakeLib ? stakeLib.getSquadMeta(selectedSquadKey) : { name: "三中队" };
      const templates = stakeLib
        ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: coreOnly })
        : DEFAULT_KEY_STAKES;
      const list = loadKeyStakes();
      let added = 0;
      let updated = 0;
      templates.forEach(function (def, i) {
        const autoTags = Array.isArray(def.riskTags) && def.riskTags.length > 0 ? def.riskTags.slice() : getKeyStakeRiskTags(def);
        const existing = list.find(function (x) { return x.name === def.name; });
        if (!existing) {
          list.push({
            id: App.Utils.generateId("ks" + i),
            name: def.name,
            stake: def.stake,
            riskTags: autoTags,
            customRisk: "",
            note: def.note || ""
          });
          added += 1;
        } else if (existing.stake !== def.stake) {
          // 已有同名旧估算点位自动校准为路线图精确桩号，同时保留用户原有备注与风险标签
          existing.stake = def.stake;
          if (!existing.note && def.note) existing.note = def.note;
          if ((!existing.riskTags || existing.riskTags.length === 0) && autoTags.length > 0) {
            existing.riskTags = autoTags;
          }
          updated += 1;
        }
      });
      if (added === 0 && updated === 0) {
        App.UI.showToast(sqMeta.name + (coreOnly ? "核心点位" : "全部构造物") + "均已在桩号库中", "info");
        return;
      }
      saveKeyStakes(list);
      renderFilterBar();
      renderList();
      notify();
      const msgParts = [];
      if (added > 0) msgParts.push("新增 " + added + " 个");
      if (updated > 0) msgParts.push("校准桩号 " + updated + " 个");
      App.UI.showToast(sqMeta.name + "桩号库：" + msgParts.join("，"), "success");
    }

    importCoreBtn.addEventListener("click", function () {
      importFromSquadLibrary(true);
    });
    importAllBtn.addEventListener("click", function () {
      importFromSquadLibrary(false);
    });

    renderFilterBar();
    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "重点管控桩号段管理",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 精确到米的桩号解析函数，兼容“广州方向K2610+500”“广西方向K2685+050”“K2610+500”“2610.5”等格式。
   * @param {string | object} raw - 原始文本或记录对象
   * @returns {number | null} 精确到米的公里数值（如 2610.5 表示 K2610+500），无法解析返回 null
   */
  function parseExactStake(raw) {
    const candidates =
      typeof raw === "string"
        ? [raw]
        : raw && typeof raw === "object"
          ? [raw.stake, raw.title, raw.description, raw.areaName, raw.note]
          : [];
    for (let i = 0; i < candidates.length; i += 1) {
      const text = String(candidates[i] || "").trim();
      if (!text) {
        continue;
      }
      // 优先匹配 K2610+500 或 2610+500（精确到米）
      const plusMatch = text.match(/[kK]?\s*(\d{1,5})\s*\+\s*(\d{1,4})/);
      if (plusMatch) {
        const km = Number(plusMatch[1]);
        const meters = Number(plusMatch[2]);
        if (Number.isFinite(km) && Number.isFinite(meters)) {
          return Math.round((km * 1000 + meters)) / 1000;
        }
      }
      // 其次匹配 K2610.5 或 K2610
      const kMatch = text.match(/[kK]\s*(\d{1,5}(?:\.\d{1,3})?)/);
      if (kMatch) {
        const val = Number(kMatch[1]);
        if (Number.isFinite(val)) {
          return Math.round(val * 1000) / 1000;
        }
      }
      // 纯数字输入（如路线框里直接填 2610.5）
      const pureMatch = text.match(/^(\d{1,5}(?:\.\d{1,3})?)$/);
      if (pureMatch) {
        const num = Number(pureMatch[1]);
        if (Number.isFinite(num)) {
          return Math.round(num * 1000) / 1000;
        }
      }
    }
    return null;
  }

  /**
   * 将公里数值格式化为标准精确桩号（如 2610.5 -> K2610+500）。
   * @param {number} kmVal - 精确到米的公里数值
   * @returns {string} 标准桩号字符串
   */
  function formatExactStake(kmVal) {
    if (!Number.isFinite(kmVal)) {
      return "";
    }
    const totalMeters = Math.round(kmVal * 1000);
    const km = Math.floor(totalMeters / 1000);
    const m = Math.abs(totalMeters % 1000);
    return "K" + km + "+" + String(m).padStart(3, "0");
  }

  /**
   * 读取保存的本班巡查路线节点（出发 / 调头1 / 调头2 / 结束）。
   * @returns {{start: string, turn: string, turn2: string, end: string}} 路线节点对象
   */
  function loadSavedRoute() {
    try {
      const raw = global.localStorage.getItem(ROUTE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            start: typeof parsed.start === "string" ? parsed.start : "",
            turn: typeof parsed.turn === "string" ? parsed.turn : "",
            turn2: typeof parsed.turn2 === "string" ? parsed.turn2 : "",
            end: typeof parsed.end === "string" ? parsed.end : ""
          };
        }
      }
    } catch (_) {
      // 忽略异常
    }
    return { start: "", turn: "", turn2: "", end: "" };
  }

  /**
   * 根据出发、调头1、调头2（选填）、结束（选填，留空同出发）生成完整一趟的顺路待办清单。
   * 支持直接填精确桩号（如 K2677+790）或已保存的重要桩号名称（如 龙甫服务区）。
   * 广州方向：桩号从小到大（asc）；广西方向：桩号从大到小（desc）。
   * @param {string} startRaw - 出发点
   * @param {string} turn1Raw - 调头点 1
   * @param {string} endRaw - 结束点（留空默认等于出发点）
   * @param {{includeNormalCz?: boolean, turn2Raw?: string}} [opts] - 附加选项（含调头点 2）
   * @returns {{legs: Array<object>, totalCount: number, hasValidRoute: boolean, unlocatedCount: number}} 规划结果
   */
  function planRouteLegs(startRaw, turn1Raw, endRaw, opts) {
    const keyStakes = loadKeyStakes();
    const startNode = resolveRouteNode(startRaw, keyStakes);
    const turn1Node = resolveRouteNode(turn1Raw, keyStakes);
    const turn2Raw = opts && typeof opts.turn2Raw === "string" ? opts.turn2Raw : "";
    const turn2Node = String(turn2Raw || "").trim() ? resolveRouteNode(turn2Raw, keyStakes) : null;
    const endNode = String(endRaw || "").trim() ? resolveRouteNode(endRaw, keyStakes) : startNode;
    const incNormalCz = Boolean(opts && opts.includeNormalCz);
    const rainMode = Boolean(opts && opts.rainMode);
    const holidayMode = Boolean(opts && opts.holidayMode);

    const allPoints = collectRouteWaypoints({
      order: "asc",
      direction: "全部",
      includeNormalCz: incNormalCz
    }).map(function (wp) {
      const exact = parseExactStake(wp.stakeLabel) !== null ? parseExactStake(wp.stakeLabel) : parseExactStake(wp.raw);
      return Object.assign({}, wp, {
        stakeNum: exact,
        stakeLabel: exact !== null ? formatExactStake(exact) : wp.stakeLabel
      });
    });

    // 当开启「雨天防汛」或「节假日/潮汐」场景开关时，把带对应标签的重点管控桩号顺路插入路线
    if (rainMode || holidayMode) {
      keyStakes.forEach(function (ks) {
        if (!ks) return;
        const km = Number.isFinite(ks.stakeKm) ? ks.stakeKm : parseExactStake(ks.stake);
        if (km === null) return;
        const tags = getKeyStakeRiskTags(ks);
        const nameAndNote = String(ks.name || "") + " " + String(ks.note || "");
        const hitRain = rainMode && (tags.indexOf("雨天防汛") !== -1 || tags.indexOf("高边坡") !== -1 || /积水|边坡|排水|超高/.test(nameAndNote));
        const hitHoliday = holidayMode && (tags.indexOf("节假日/潮汐") !== -1 || tags.indexOf("隧道") !== -1 || /潮汐|服务区|隧道/.test(nameAndNote));
        if (!hitRain && !hitHoliday) return;
        const sceneLbl = hitRain && hitHoliday ? "防汛·节假日重点" : hitRain ? "雨天防汛重点" : "节假日/潮汐重点";
        allPoints.push({
          kind: "sceneAlert",
          kindLabel: sceneLbl,
          tone: hitRain ? "warning" : "danger",
          direction: "双向",
          stakeNum: km,
          stakeLabel: formatExactStake(km),
          title: ks.name + (ks.note ? "（" + ks.note + "）" : ""),
          raw: ks
        });
      });
    }

    // 联动「桥下空间」：存在隐患的点位始终顺路展示；开启雨天防汛时同步展示本月未查桥下空间
    const appDataForUb = App.getData ? App.getData() : null;
    const ubList = appDataForUb && Array.isArray(appDataForUb.underBridgeSites) ? appDataForUb.underBridgeSites : [];
    const curMonthKey = App.Utils && App.Utils.getCurrentMonthKey ? App.Utils.getCurrentMonthKey(new Date()) : "";
    ubList.forEach(function (ub) {
      if (!ub) return;
      const isHazard = ub.status === "存在隐患";
      const doneMonth = ub.lastCheckedMonth === curMonthKey || String(ub.lastCheckedAt || "").indexOf(curMonthKey) === 0;
      if (!isHazard && !(rainMode && !doneMonth)) return;
      const km = parseExactStake(ub.stake);
      if (km === null) return;
      allPoints.push({
        kind: "underBridge",
        kindLabel: isHazard ? "桥下隐患" : "桥下本月未查",
        tone: isHazard ? "danger" : "warning",
        direction: "双向",
        stakeNum: km,
        stakeLabel: formatExactStake(km),
        title: ub.name + (isHazard && ub.hazardDesc ? "：" + ub.hazardDesc : ub.accessNote ? "（" + ub.accessNote + "）" : ""),
        raw: ub
      });
    });

    const unlocatedCount = allPoints.filter(function (p) {
      return p.stakeNum === null;
    }).length;

    // 构建顺序节点链：出发 -> 调头1 -> (调头2) -> (结束)
    const nodes = [];
    if (startNode) nodes.push(startNode);
    if (turn1Node && (!nodes.length || nodes[nodes.length - 1].km !== turn1Node.km)) {
      nodes.push(turn1Node);
    }
    if (turn2Node && (!nodes.length || nodes[nodes.length - 1].km !== turn2Node.km)) {
      nodes.push(turn2Node);
    }
    if (endNode && (!nodes.length || nodes[nodes.length - 1].km !== endNode.km)) {
      nodes.push(endNode);
    }

    if (nodes.length < 2) {
      return {
        legs: [],
        totalCount: 0,
        hasValidRoute: false,
        unlocatedCount: unlocatedCount
      };
    }

    function buildLeg(label, fromNode, toNode) {
      const isAsc = toNode.km > fromNode.km;
      const direction = isAsc ? "广州方向" : "广西方向";
      const minKm = Math.min(fromNode.km, toNode.km);
      const maxKm = Math.max(fromNode.km, toNode.km);
      const points = allPoints
        .filter(function (p) {
          if (p.stakeNum === null) {
            return false;
          }
          if (p.stakeNum < minKm || p.stakeNum > maxKm) {
            return false;
          }
          return p.direction === direction || p.direction === "双向";
        })
        .sort(function (a, b) {
          return isAsc ? a.stakeNum - b.stakeNum : b.stakeNum - a.stakeNum;
        });

      return {
        label: label,
        direction: direction,
        fromLabel: fromNode.label,
        toLabel: toNode.label,
        orderSymbol: isAsc ? "↑" : "↓",
        points: points
      };
    }

    const legs = [];
    const segCount = nodes.length - 1;
    for (let i = 0; i < segCount; i += 1) {
      const label = segCount === 2 ? (i === 0 ? "去程" : "返程") : "第 " + (i + 1) + " 段";
      legs.push(buildLeg(label, nodes[i], nodes[i + 1]));
    }

    const totalCount = legs.reduce(function (sum, leg) {
      return sum + leg.points.length;
    }, 0);

    return {
      legs: legs,
      totalCount: totalCount,
      hasValidRoute: true,
      unlocatedCount: unlocatedCount
    };
  }

  /**
   * 计算指定桩号（或事件/记录对象）相对于重点桩号库的临近点位与所属区间文案。
   * 例如：“近龙甫服务区（约350m）” 或 “四会西站 ↔ 龙甫服务区”。
   * @param {string | object} raw - 桩号文本或事件/施工/建控区对象
   * @param {Array<object>} [keyStakes] - 可选传入重点桩号列表
   * @returns {{km: number, nearLabel: string, segmentLabel: string, badgeLabel: string} | null} 定位描述或 null
   */
  function describeStakeLocation(raw, keyStakes) {
    const list = Array.isArray(keyStakes) ? keyStakes : loadKeyStakes();
    if (list.length === 0) {
      return null;
    }
    const km = parseExactStake(raw);
    if (km === null) {
      return null;
    }
    const parsedList = list
      .map(function (it) {
        return { name: it.name, km: parseExactStake(it.stake) };
      })
      .filter(function (it) {
        return it.km !== null;
      })
      .sort(function (a, b) {
        return a.km - b.km;
      });
    if (parsedList.length === 0) {
      return null;
    }

    // 1. 找最近点位
    let nearest = parsedList[0];
    let minDiff = Math.abs(km - nearest.km);
    for (let i = 1; i < parsedList.length; i += 1) {
      const diff = Math.abs(km - parsedList[i].km);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = parsedList[i];
      }
    }
    const diffMeters = Math.round(minDiff * 1000);
    let nearLabel = "";
    if (diffMeters <= 30) {
      nearLabel = nearest.name;
    } else if (diffMeters <= 500) {
      nearLabel = "近" + nearest.name + "（约" + diffMeters + "m）";
    }

    // 2. 找所属区间（前后两个重点桩号）
    let segmentLabel = "";
    for (let j = 0; j < parsedList.length - 1; j += 1) {
      const a = parsedList[j];
      const b = parsedList[j + 1];
      if (km >= a.km && km <= b.km) {
        segmentLabel = a.name + " ↔ " + b.name;
        break;
      }
    }
    if (!segmentLabel) {
      if (km < parsedList[0].km) {
        segmentLabel = parsedList[0].name + "以北";
      } else if (km > parsedList[parsedList.length - 1].km) {
        segmentLabel = parsedList[parsedList.length - 1].name + "以南";
      }
    }

    return {
      km: km,
      nearLabel: nearLabel,
      segmentLabel: segmentLabel,
      badgeLabel: nearLabel || segmentLabel
    };
  }

  /**
   * 统计某个重点桩号周边（默认 ±500m）的未闭环事件数与历史累计事件数。
   * @param {{km?: number, stake?: string}} item - 重点桩号对象
   * @param {number} [radiusKm=0.5] - 半径（公里）
   * @returns {{openCount: number, totalCount: number}} 统计结果
   */
  function countEventsNearKeyStake(item, radiusKm) {
    const center = typeof item.km === "number" ? item.km : parseExactStake(item.stake);
    const radius = typeof radiusKm === "number" ? radiusKm : 0.5;
    if (center === null) {
      return { openCount: 0, totalCount: 0 };
    }
    const issues = (App.getData && App.getData().issues) || [];
    let openCount = 0;
    let totalCount = 0;
    issues.forEach(function (iss) {
      if (!iss) return;
      const km = parseExactStake(iss);
      if (km !== null && Math.abs(km - center) <= radius) {
        totalCount += 1;
        if (iss.status !== "已闭环" && iss.status !== "已销号") {
          openCount += 1;
        }
      }
    });
    return { openCount: openCount, totalCount: totalCount };
  }

  /**
   * 读取保存的固定巡查路线列表。
   * @returns {Array<{id: string, name: string, start: string, turn: string, turn2: string, end: string}>} 固定路线数组
   */
  function loadPresetRoutes() {
    try {
      const raw = global.localStorage.getItem(PRESET_ROUTES_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(function (x) {
          return x && typeof x === "object" && String(x.name || "").trim();
        })
        .map(function (x, i) {
          return {
            id: typeof x.id === "string" && x.id ? x.id : "route_" + (i + 1),
            name: String(x.name || "").trim(),
            start: String(x.start || "").trim(),
            turn: String(x.turn || "").trim(),
            turn2: String(x.turn2 || "").trim(),
            end: String(x.end || "").trim()
          };
        });
    } catch (_) {
      return [];
    }
  }

  /**
   * 保存固定巡查路线列表。
   * @param {Array<object>} list - 路线列表
   * @returns {void}
   */
  function savePresetRoutes(list) {
    try {
      global.localStorage.setItem(PRESET_ROUTES_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 生成本趟巡查重点提示纯文本（发车前一键发班组群提醒司机与副驾）。
   * @param {string} routeName - 当前路线名称
   * @param {object} plan - planRouteLegs 返回结果
   * @returns {string} 简明重点提示文本
   */
  function buildRouteBriefText(routeName, plan) {
    const lines = [
      "【本趟巡查重点 · " + (routeName || "固定路线") + "】",
      "共 " + (plan && plan.totalCount ? plan.totalCount : 0) + " 处沿途重点事项："
    ];
    const keyStakes = loadKeyStakes();
    (plan && plan.legs ? plan.legs : []).forEach(function (leg) {
      if (!leg.points || leg.points.length === 0) {
        return;
      }
      lines.push("▸ " + leg.label + "（" + leg.direction + "：" + leg.fromLabel + " " + leg.orderSymbol + " " + leg.toLabel + "）");
      leg.points.forEach(function (wp, idx) {
        const loc = describeStakeLocation(wp.stakeLabel, keyStakes);
        const locTag = loc && loc.badgeLabel ? "（" + loc.badgeLabel + "）" : "";
        lines.push("  " + (idx + 1) + ". [" + wp.kindLabel + "] " + wp.stakeLabel + locTag + " " + wp.title);
      });
    });
    return lines.join("\n");
  }

  /**
   * 打开「固定巡查路线设置」弹窗（支持维护中队常用的 2 条或多条路线及一键导入参考模板）。
   * @param {Function} [onChanged] - 变更回调
   * @returns {void}
   */
  function openPresetRoutesModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "路线名称（如：路线一 · 全线北南往返）";

    const datalistId = "luzheng-key-stakes-modal-dl";
    const dl = document.createElement("datalist");
    dl.id = datalistId;
    loadKeyStakes().forEach(function (ks) {
      const opt = document.createElement("option");
      opt.value = ks.name;
      opt.label = ks.stake;
      dl.appendChild(opt);
    });
    addCard.appendChild(dl);

    const sInput = document.createElement("input");
    sInput.type = "text";
    sInput.className = "form-control";
    sInput.setAttribute("list", datalistId);
    sInput.placeholder = "出发（如 龙甫服务区）";

    const t1Input = document.createElement("input");
    t1Input.type = "text";
    t1Input.className = "form-control";
    t1Input.setAttribute("list", datalistId);
    t1Input.placeholder = "调头1（如 唐家站）";

    const t2Input = document.createElement("input");
    t2Input.type = "text";
    t2Input.className = "form-control";
    t2Input.setAttribute("list", datalistId);
    t2Input.placeholder = "调头2 选填（如 黄田站）";

    const eInput = document.createElement("input");
    eInput.type = "text";
    eInput.className = "form-control";
    eInput.setAttribute("list", datalistId);
    eInput.placeholder = "结束 选填（留空同出发）";

    const grid = document.createElement("div");
    grid.className = "shift-route-inputs";
    grid.appendChild(App.UI.createFormGroup("出发点", sInput));
    grid.appendChild(App.UI.createFormGroup("调头位 1", t1Input));
    grid.appendChild(App.UI.createFormGroup("调头位 2（选填）", t2Input));
    grid.appendChild(App.UI.createFormGroup("结束点（选填）", eInput));

    const btnRow = document.createElement("div");
    btnRow.className = "form-row-2";
    btnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 保存为固定路线";

    const cancelEditBtn = document.createElement("button");
    cancelEditBtn.type = "button";
    cancelEditBtn.className = "btn btn-outline btn-block";
    cancelEditBtn.textContent = "取消编辑";
    cancelEditBtn.hidden = true;

    const demoBtn = document.createElement("button");
    demoBtn.type = "button";
    demoBtn.className = "btn btn-secondary btn-block";
    demoBtn.textContent = "导入参考路线(2条)";

    btnRow.appendChild(addBtn);
    btnRow.appendChild(demoBtn);
    btnRow.appendChild(cancelEditBtn);

    let editingRouteId = null;
    function resetRouteForm() {
      editingRouteId = null;
      nameInput.value = "";
      sInput.value = "";
      t1Input.value = "";
      t2Input.value = "";
      eInput.value = "";
      addBtn.textContent = "+ 保存为固定路线";
      demoBtn.hidden = false;
      cancelEditBtn.hidden = true;
    }
    cancelEditBtn.addEventListener("click", resetRouteForm);

    addCard.appendChild(App.UI.createFormGroup("路线名称", nameInput));
    addCard.appendChild(grid);
    addCard.appendChild(btnRow);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notify() {
      if (typeof onChanged === "function") onChanged();
      App.renderCurrentTab();
    }

    function renderRoutesList() {
      listBox.textContent = "";
      const list = loadPresetRoutes();
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无固定路线", "添加本中队常用的 2 条路线后，出车前点一下即可切换查看整趟顺路待办。")
        );
        return;
      }
      list.forEach(function (r) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = r.name;
        const seq = [r.start, r.turn, r.turn2, r.end || r.start].filter(Boolean).join(" → ");
        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.marginTop = "2px";
        sub.textContent = seq;
        info.appendChild(title);
        info.appendChild(sub);

        const opGroup = document.createElement("div");
        opGroup.className = "badge-row";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-secondary";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          editingRouteId = r.id;
          nameInput.value = r.name || "";
          sInput.value = r.start || "";
          t1Input.value = r.turn || "";
          t2Input.value = r.turn2 || "";
          eInput.value = r.end || "";
          addBtn.textContent = "保存路线修改";
          demoBtn.hidden = true;
          cancelEditBtn.hidden = false;
          nameInput.focus();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = loadPresetRoutes().filter(function (x) {
            return x.id !== r.id;
          });
          savePresetRoutes(next);
          if (editingRouteId === r.id) {
            resetRouteForm();
          }
          if (activeRouteId === r.id) {
            activeRouteId = next[0] ? next[0].id : "";
          }
          renderRoutesList();
          notify();
          App.UI.showToast("已删除该固定路线", "info");
        });

        opGroup.appendChild(editBtn);
        opGroup.appendChild(delBtn);
        head.appendChild(info);
        head.appendChild(opGroup);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      const start = sInput.value.trim();
      const turn = t1Input.value.trim();
      if (!name || !start || !turn) {
        App.UI.showToast("请填写路线名称、出发点与调头位1", "warning");
        return;
      }
      const list = loadPresetRoutes();
      if (editingRouteId) {
        const updated = list.map(function (item) {
          if (item.id === editingRouteId) {
            return {
              id: item.id,
              name: name,
              start: start,
              turn: turn,
              turn2: t2Input.value.trim(),
              end: eInput.value.trim()
            };
          }
          return item;
        });
        savePresetRoutes(updated);
        activeRouteId = editingRouteId;
        resetRouteForm();
        renderRoutesList();
        notify();
        App.UI.showToast("已更新固定路线：" + name, "success");
        return;
      }
      const newId = App.Utils.generateId("rt");
      list.push({
        id: newId,
        name: name,
        start: start,
        turn: turn,
        turn2: t2Input.value.trim(),
        end: eInput.value.trim()
      });
      savePresetRoutes(list);
      activeRouteId = newId;
      resetRouteForm();
      renderRoutesList();
      notify();
      App.UI.showToast("已保存固定路线：" + name, "success");
    });

    demoBtn.addEventListener("click", function () {
      const list = loadPresetRoutes();
      let added = 0;
      DEFAULT_PRESET_ROUTES.forEach(function (d) {
        if (!list.some(function (x) { return x.name === d.name; })) {
          list.push(Object.assign({}, d, { id: App.Utils.generateId("rt") }));
          added += 1;
        }
      });
      if (added === 0) {
        App.UI.showToast("参考路线已在列表中", "info");
        return;
      }
      savePresetRoutes(list);
      if (!activeRouteId && list[0]) {
        activeRouteId = list[0].id;
      }
      renderRoutesList();
      notify();
      App.UI.showToast("已导入 " + added + " 条参考路线，可自由修改", "success");
    });

    renderRoutesList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "固定巡查路线设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 获取当前激活固定路线的简短摘要（供合并后的“班次+路线”锁定栏显示）。
   * @returns {{name: string, constructionCount: number, eventCount: number} | null} 路线摘要
   */
  function getActiveRouteId() {
    const routes = loadPresetRoutes();
    if (!routes.some(function (r) { return r.id === activeRouteId; })) {
      activeRouteId = routes[0] ? routes[0].id : "";
    }
    return activeRouteId;
  }

  function setActiveRouteId(id) {
    activeRouteId = String(id || "");
  }

  function getActiveRouteSummary() {
    const routes = loadPresetRoutes();
    const activeRoute = routes.find(function (r) { return r.id === activeRouteId; }) || routes[0] || null;
    if (!activeRoute) {
      return null;
    }
    const plan = planRouteLegs(activeRoute.start, activeRoute.turn, activeRoute.end, {
      turn2Raw: activeRoute.turn2,
      includeNormalCz: routeIncludeNormalCz
    });
    let cCount = 0;
    let eCount = 0;
    if (plan.hasValidRoute) {
      plan.legs.forEach(function (leg) {
        leg.points.forEach(function (wp) {
          if (wp.kind === "construction") cCount += 1;
          else eCount += 1;
        });
      });
    }
    return {
      name: activeRoute.name,
      constructionCount: cCount,
      eventCount: eCount
    };
  }

  /**
   * 渲染可嵌入「当班情况 → 班次与路线合并卡片」的「本班巡查路线」区块。
   * 优先展示 2 条（或多条）固定路线一键切换，附「重要桩号」「路线设置」「复制本趟重点」。
   * 当班次已锁定时，路线按钮点击会弹出修改确认提示。
   * @param {HTMLElement} wrap - 挂载容器
   * @param {{locked?: boolean, embedded?: boolean}} [opts] - 合并与锁定配置
   * @returns {void}
   */
  function renderShiftRoutePlanner(wrap, opts) {
    const cfg = opts || {};
    const isLocked = Boolean(cfg.locked);
    const isEmbedded = Boolean(cfg.embedded);
    const hideSummary = Boolean(cfg.hideSummary);
    const routes = loadPresetRoutes();
    if (!routes.some(function (r) { return r.id === activeRouteId; })) {
      activeRouteId = routes[0] ? routes[0].id : "";
    }
    const activeRoute = routes.find(function (r) { return r.id === activeRouteId; }) || null;
    const saved = loadSavedRoute();
    const curRouteData = activeRoute
      ? { start: activeRoute.start, turn: activeRoute.turn, turn2: activeRoute.turn2, end: activeRoute.end }
      : saved;

    const initialPlan = planRouteLegs(curRouteData.start, curRouteData.turn, curRouteData.end, {
      turn2Raw: curRouteData.turn2,
      includeNormalCz: routeIncludeNormalCz,
      rainMode: routeRainMode,
      holidayMode: routeHolidayMode
    });

    // 分别统计「施工」与「事件跟踪（含建控区）」两类数量，方便早班巡查分模块聚焦查看
    let totalConstruction = 0;
    let totalEvents = 0;
    if (initialPlan.hasValidRoute) {
      initialPlan.legs.forEach(function (leg) {
        leg.points.forEach(function (wp) {
          if (wp.kind === "construction") {
            totalConstruction += 1;
          } else {
            totalEvents += 1;
          }
        });
      });
    }

    const details = document.createElement(hideSummary ? "div" : "details");
    details.className = isEmbedded ? "shift-route-details is-embedded" : "card shift-route-details";
    if (!hideSummary) {
      details.open = isLocked ? false : isEmbedded ? true : routePlannerExpanded;
      details.addEventListener("toggle", function () {
        routePlannerExpanded = details.open;
      });
    }

    if (!hideSummary) {
      const summary = document.createElement("summary");
      summary.className = "shift-route-summary";
      const titleWrap = document.createElement("span");
      titleWrap.className = "shift-route-title";
      titleWrap.textContent = activeRoute
        ? "本班路线：" + activeRoute.name
        : "本班巡查路线（固定路线切换）";
      const countBadge = App.UI.createBadge(
        initialPlan.hasValidRoute ? "施工 " + totalConstruction + " · 事件 " + totalEvents : "点击选择",
        initialPlan.hasValidRoute && totalConstruction + totalEvents > 0 ? "primary" : "neutral"
      );
      summary.appendChild(titleWrap);
      summary.appendChild(countBadge);
      details.appendChild(summary);
    }

    const body = document.createElement("div");
    body.className = "shift-route-body";

    // 1. 固定路线大号切换按钮栏
    if (routes.length > 0) {
      const routeBtnGrid = document.createElement("div");
      routeBtnGrid.className = "preset-route-grid";
      routes.forEach(function (r) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "preset-route-btn" + (r.id === activeRouteId ? " is-active" : "");
        const nSpan = document.createElement("strong");
        nSpan.textContent = r.name;
        const seqSpan = document.createElement("span");
        seqSpan.textContent = [r.start, r.turn, r.turn2, r.end || r.start].filter(Boolean).join(" → ");
        btn.appendChild(nSpan);
        btn.appendChild(seqSpan);
        btn.addEventListener("click", function () {
          if (activeRouteId === r.id) {
            return;
          }
          if (isLocked) {
            App.UI.confirmDialog(
              "修改本班巡查路线",
              "当前班次与路线已锁定，确定要切换为「" + r.name + "」吗？",
              { confirmText: "确认切换" }
            ).then(function (ok) {
              if (!ok) return;
              activeRouteId = r.id;
              App.renderCurrentTab();
            });
            return;
          }
          activeRouteId = r.id;
          App.renderCurrentTab();
        });
        routeBtnGrid.appendChild(btn);
      });
      body.appendChild(routeBtnGrid);
    } else {
      const emptyTip = document.createElement("div");
      emptyTip.className = "text-muted";
      emptyTip.style.marginBottom = "8px";
      emptyTip.textContent = "暂未配置固定路线：点击「路线设置」添加本中队常用 2 条路线，此后出车前点一下即可。";
      body.appendChild(emptyTip);
    }

    // 2. 操作栏：重要桩号 + 路线设置 + 复制本趟重点（含正常监控建控区仅在“事件跟踪”模块显示）
    const optRow = document.createElement("div");
    optRow.className = "shift-route-opt-row";
    optRow.style.flexWrap = "wrap";

    const czLabel = document.createElement("label");
    czLabel.className = "inline-check-row";
    if (routePlannerTab !== "events") {
      czLabel.style.display = "none";
    }
    const czCb = document.createElement("input");
    czCb.type = "checkbox";
    czCb.className = "routine-checkbox";
    czCb.style.marginTop = "0";
    czCb.checked = routeIncludeNormalCz;
    const czSpan = document.createElement("span");
    czSpan.textContent = "含正常监控建控区";
    czLabel.appendChild(czCb);
    czLabel.appendChild(czSpan);

    const rightOps = document.createElement("div");
    rightOps.className = "badge-row";

    const keyStakeBtn = document.createElement("button");
    keyStakeBtn.type = "button";
    keyStakeBtn.className = "btn btn-sm btn-secondary";
    keyStakeBtn.textContent = "重要桩号(" + loadKeyStakes().length + ")";
    keyStakeBtn.addEventListener("click", function () {
      openKeyStakesModal(function () {
        keyStakeBtn.textContent = "重要桩号(" + loadKeyStakes().length + ")";
      });
    });

    const routeCfgBtn = document.createElement("button");
    routeCfgBtn.type = "button";
    routeCfgBtn.className = "btn btn-sm btn-outline";
    routeCfgBtn.textContent = "路线设置";
    routeCfgBtn.addEventListener("click", function () {
      openPresetRoutesModal();
    });

    const copyBriefBtn = document.createElement("button");
    copyBriefBtn.type = "button";
    copyBriefBtn.className = "btn btn-sm btn-primary";
    copyBriefBtn.textContent = "复制本趟重点";
    copyBriefBtn.addEventListener("click", function () {
      if (!initialPlan.hasValidRoute || initialPlan.totalCount === 0) {
        App.UI.showToast("当前路线暂无可复制的沿途重点事项", "info");
        return;
      }
      const text = buildRouteBriefText(activeRoute ? activeRoute.name : "本班路线", initialPlan);
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制本趟巡查重点，可直接发班组群" : "复制失败", ok ? "success" : "error");
      });
    });

    rightOps.appendChild(keyStakeBtn);
    rightOps.appendChild(routeCfgBtn);
    rightOps.appendChild(copyBriefBtn);
    optRow.appendChild(czLabel);
    optRow.appendChild(rightOps);
    body.appendChild(optRow);

    // 异常天气 / 节假日顺路重点点位开关（仅在「事件跟踪」分栏展示，平时关闭零干扰）
    if (routePlannerTab === "events") {
      const sceneRow = document.createElement("div");
      sceneRow.className = "chip-scroll-x";
      sceneRow.style.marginTop = "6px";

      const rainBtn = document.createElement("button");
      rainBtn.type = "button";
      rainBtn.className = "chip-btn" + (routeRainMode ? " is-active" : "");
      rainBtn.textContent = "雨天防汛重点";
      rainBtn.title = "开启后将高边坡、易积水、雨天防汛重点桩号顺路插入本趟清单";
      rainBtn.addEventListener("click", function () {
        routeRainMode = !routeRainMode;
        App.renderCurrentTab();
      });

      const holidayBtn = document.createElement("button");
      holidayBtn.type = "button";
      holidayBtn.className = "chip-btn" + (routeHolidayMode ? " is-active" : "");
      holidayBtn.textContent = "节假日/潮汐重点";
      holidayBtn.title = "开启后将潮汐借道、隧道、服务区等节假日重点桩号顺路插入本趟清单";
      holidayBtn.addEventListener("click", function () {
        routeHolidayMode = !routeHolidayMode;
        App.renderCurrentTab();
      });

      sceneRow.appendChild(rainBtn);
      sceneRow.appendChild(holidayBtn);
      body.appendChild(sceneRow);
    }

    czCb.addEventListener("change", function () {
      routeIncludeNormalCz = czCb.checked;
      App.renderCurrentTab();
    });

    // 3. 分模块切换（「施工」 / 「事件跟踪」）与分段顺路列表，避免报修过多造成页面臃肿
    const resultBox = document.createElement("div");
    resultBox.className = "section-stack";
    resultBox.style.marginTop = "10px";

    if (!initialPlan.hasValidRoute) {
      const quickDemoBtn = document.createElement("button");
      quickDemoBtn.type = "button";
      quickDemoBtn.className = "btn btn-sm btn-primary";
      quickDemoBtn.textContent = "+ 立即配置本中队固定路线";
      quickDemoBtn.addEventListener("click", function () {
        openPresetRoutesModal();
      });
      resultBox.appendChild(quickDemoBtn);
    } else {
      const modSwitch = document.createElement("div");
      modSwitch.className = "comp-mode-switch";
      [
        { key: "construction", label: "施工 (" + totalConstruction + ")" },
        { key: "events", label: "事件跟踪 (" + totalEvents + ")" }
      ].forEach(function (tab) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (routePlannerTab === tab.key ? " is-active" : "");
        b.textContent = tab.label;
        b.addEventListener("click", function () {
          if (routePlannerTab !== tab.key) {
            routePlannerTab = tab.key;
            App.renderCurrentTab();
          }
        });
        modSwitch.appendChild(b);
      });
      resultBox.appendChild(modSwitch);

      if (routePlannerTab === "events") {
        const teamFilterMode = typeof App.getGlobalTeamFilter === "function" ? App.getGlobalTeamFilter() : "ALL";
        const curTeamName = typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "A班";
        const routeTeamBar = document.createElement("div");
        routeTeamBar.className = "badge-row";
        routeTeamBar.style.marginTop = "2px";
        [
          { key: "ALL", label: "全部班组" },
          { key: "CURRENT", label: "本班（" + curTeamName + "）" }
        ].forEach(function (opt) {
          const tb = document.createElement("button");
          tb.type = "button";
          tb.className = "chip-btn" + (teamFilterMode === opt.key ? " is-active" : "");
          tb.textContent = opt.label;
          tb.addEventListener("click", function () {
            if (typeof App.setGlobalTeamFilter === "function") {
              App.setGlobalTeamFilter(opt.key);
            }
            App.renderCurrentTab();
          });
          routeTeamBar.appendChild(tb);
        });
        resultBox.appendChild(routeTeamBar);
      }

      const keyStakes = loadKeyStakes();
      initialPlan.legs.forEach(function (leg) {
        const filteredPoints = leg.points.filter(function (wp) {
          return routePlannerTab === "construction" ? wp.kind === "construction" : wp.kind !== "construction";
        });

        const legCard = document.createElement("div");
        legCard.className = "route-leg-block";

        const legHead = document.createElement("div");
        legHead.className = "route-leg-head";
        const legTitle = document.createElement("strong");
        legTitle.textContent =
          leg.label + " · " + leg.direction + "（" + leg.fromLabel + " " + leg.orderSymbol + " " + leg.toLabel + "）";
        const legCount = App.UI.createBadge(filteredPoints.length + " 处", filteredPoints.length > 0 ? "primary" : "neutral");
        legHead.appendChild(legTitle);
        legHead.appendChild(legCount);
        legCard.appendChild(legHead);

        if (filteredPoints.length === 0) {
          const emptyP = document.createElement("div");
          emptyP.className = "text-muted";
          emptyP.style.padding = "6px 2px";
          emptyP.textContent =
            routePlannerTab === "construction"
              ? "本段路线内暂无在施/待查施工点。"
              : "本段路线内暂无待处理事件或待查建控区。";
          legCard.appendChild(emptyP);
        } else {
          filteredPoints.forEach(function (wp) {
            const item = document.createElement("div");
            item.className = "route-leg-item";
            item.style.display = "flex";
            item.style.alignItems = "center";
            item.style.justifyContent = "space-between";
            item.style.flexWrap = "wrap";
            item.style.gap = "12px";

            // 左侧信息区（自适应占满剩余空间）
            const leftInfo = document.createElement("div");
            leftInfo.style.flex = "1";
            leftInfo.style.minWidth = "200px";

            const topRow = document.createElement("div");
            topRow.className = "badge-row";
            const sBadge = App.UI.createBadge(wp.stakeLabel, "primary");
            sBadge.classList.add("route-stake-pill");
            topRow.appendChild(sBadge);
            const locInfo = describeStakeLocation(wp.stakeLabel, keyStakes);
            if (locInfo && locInfo.badgeLabel) {
              topRow.appendChild(App.UI.createBadge(locInfo.badgeLabel, "neutral"));
            }
            if (wp.kind === "construction") {
              const stBadge = getDisplayStatusBadge(wp.raw);
              topRow.appendChild(App.UI.createBadge(stBadge.label, stBadge.tone));
              if (wp.raw && (wp.raw.isLongTerm || /长期/.test(String(wp.raw.termType || "")))) {
                topRow.appendChild(App.UI.createBadge("长期", "warning"));
              }
            } else {
              topRow.appendChild(App.UI.createBadge(wp.kindLabel, wp.tone));
            }
            leftInfo.appendChild(topRow);

            const tEl = document.createElement("div");
            tEl.className = "route-leg-item-title";
            tEl.style.marginTop = "4px";
            tEl.textContent = wp.title;
            leftInfo.appendChild(tEl);

            // 第 3 行：施工日期和时间段（兼容 schedule / timeRange / period / date / startTime / endTime）
            if (wp.kind === "construction" && wp.raw) {
              const rawS = wp.raw;
              const rangePart =
                rawS.timeRange ||
                rawS.period ||
                (rawS.startTime && rawS.endTime ? rawS.startTime + "-" + rawS.endTime : "");
              const schedText =
                rawS.schedule ||
                [rawS.date || "", rangePart].filter(Boolean).join(" ").trim();
              if (schedText) {
                const schedEl = document.createElement("div");
                schedEl.className = "text-muted";
                schedEl.style.fontSize = "12px";
                schedEl.style.marginTop = "3px";
                schedEl.textContent = "时段：" + schedText;
                leftInfo.appendChild(schedEl);
              }
            }

            // 右侧操作按钮区（固定靠右对齐）
            const actRow = document.createElement("div");
            actRow.style.flexShrink = "0";
            actRow.style.display = "flex";
            actRow.style.flexWrap = "wrap";
            actRow.style.justifyContent = "flex-end";
            actRow.style.gap = "8px";

            if (wp.kind === "construction") {
              appendConstructionActionButtons(actRow, wp.raw);
            } else if (wp.kind === "underBridge") {
              const ubMod = App.Modules && App.Modules["under-bridge"];
              if (wp.raw && wp.raw.status === "存在隐患") {
                const resUbBtn = document.createElement("button");
                resUbBtn.type = "button";
                resUbBtn.className = "btn btn-sm btn-primary";
                resUbBtn.textContent = "已清理销号";
                resUbBtn.addEventListener("click", function () {
                  if (ubMod && typeof ubMod.resolveSiteHazard === "function") {
                    ubMod.resolveSiteHazard(wp.raw);
                  }
                });
                actRow.appendChild(resUbBtn);
              } else if (wp.raw) {
                const okUbBtn = document.createElement("button");
                okUbBtn.type = "button";
                okUbBtn.className = "btn btn-sm btn-primary";
                okUbBtn.textContent = "本月无异常 ✓";
                okUbBtn.addEventListener("click", function () {
                  if (ubMod && typeof ubMod.markSiteNormal === "function") {
                    ubMod.markSiteNormal(wp.raw);
                  }
                });
                actRow.appendChild(okUbBtn);
              }
            } else if (wp.kind === "issue") {
              const doneBtn = document.createElement("button");
              doneBtn.type = "button";
              doneBtn.className = "btn btn-sm btn-primary";
              doneBtn.textContent = "一键闭环";
              doneBtn.addEventListener("click", function () {
                const now = Date.now();
                wp.raw.status = "已闭环";
                wp.raw.closedAt = now;
                wp.raw.updatedAt = now;
                App.commitData();
                App.UI.showToast("事件已闭环", "success");
              });
              const viewBtn = document.createElement("button");
              viewBtn.type = "button";
              viewBtn.className = "btn btn-sm btn-outline";
              viewBtn.textContent = "查看/编辑";
              viewBtn.addEventListener("click", function () {
                if (App.Modules && App.Modules.issues && App.Modules.issues.openIssueModal) {
                  App.Modules.issues.openIssueModal(wp.raw);
                }
              });
              actRow.appendChild(doneBtn);
              actRow.appendChild(viewBtn);
            } else if (wp.kind === "controlZone") {
              const revBtn = document.createElement("button");
              revBtn.type = "button";
              revBtn.className = "btn btn-sm btn-primary";
              revBtn.textContent = "今日已复查";
              revBtn.addEventListener("click", function () {
                wp.raw.lastReviewedAt = App.Utils.formatDateOnly(new Date());
                wp.raw.updatedAt = Date.now();
                App.commitData();
                App.UI.showToast("已更新建控区最近复查日期", "success");
              });
              actRow.appendChild(revBtn);
            }

            item.appendChild(leftInfo);
            item.appendChild(actRow);
            legCard.appendChild(item);
          });
        }
        resultBox.appendChild(legCard);
      });
    }

    body.appendChild(resultBox);
    details.appendChild(body);
    wrap.appendChild(details);
  }

  App.Modules = App.Modules || {};
  App.Modules["patrol-checks"] = {
    render: render,
    getFabConfig: getFabConfig,
    openConstructionModal: openConstructionModal,
    openRelocateConstructionModal: openRelocateConstructionModal,
    parseConstructionPlanText: parseConstructionPlanText,
    formatSingleConstructionText: formatSingleConstructionText,
    formatFilteredConstructionSummary: formatFilteredConstructionSummary,
    openPasteConstructionModal: openPasteConstructionModal,
    openConstructionRectifyModal: openConstructionRectifyModal,
    openServiceAreaManagerModal: openServiceAreaManagerModal,
    openServiceAreaRectifyModal: openServiceAreaRectifyModal,
    parseConstructionPlanText: parseConstructionPlanText,
    parseExactStake: parseExactStake,
    formatExactStake: formatExactStake,
    loadKeyStakes: loadKeyStakes,
    saveKeyStakes: saveKeyStakes,
    KEY_STAKE_RISK_TAGS: KEY_STAKE_RISK_TAGS,
    getKeyStakeRiskTags: getKeyStakeRiskTags,
    resolveRouteNode: resolveRouteNode,
    openKeyStakesModal: openKeyStakesModal,
    DEFAULT_KEY_STAKES: DEFAULT_KEY_STAKES,
    DEFAULT_PRESET_ROUTES: DEFAULT_PRESET_ROUTES,
    describeStakeLocation: describeStakeLocation,
    countEventsNearKeyStake: countEventsNearKeyStake,
    loadPresetRoutes: loadPresetRoutes,
    getActiveRouteId: getActiveRouteId,
    setActiveRouteId: setActiveRouteId,
    savePresetRoutes: savePresetRoutes,
    buildRouteBriefText: buildRouteBriefText,
    openPresetRoutesModal: openPresetRoutesModal,
    planRouteLegs: planRouteLegs,
    getActiveRouteSummary: getActiveRouteSummary,
    renderShiftRoutePlanner: renderShiftRoutePlanner,
    normalizeDirection: normalizeDirection,
    collectRouteWaypoints: collectRouteWaypoints,
    buildShiftPatrolReportLines: buildShiftPatrolReportLines,
    buildConstructionHandoverLines: buildConstructionHandoverLines,
    getNextShiftName: getNextShiftName,
    parseStakeRangeMeters: parseStakeRangeMeters,
    isStakeInJurisdiction: isStakeInJurisdiction,
    isNonLaneWork: isNonLaneWork,
    buildActiveConstructionHandoverBlock: buildActiveConstructionHandoverBlock
  };
})(window);
