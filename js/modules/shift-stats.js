(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 中班（16:00–24:00）默认置顶重点提醒：施工计划审核
  const MIDDLE_SHIFT_AUDIT_REMINDER = {
    title: "施工计划审核",
    detail: "核查作业时段与天气、占道布控与夜间反光标志、人员设备资质、报备手续与应急撤离预案"
  };

  // 三班次定义及建议模板（仅在用户主动点击“一键填入建议模板”时写入自定义列表）
  const SHIFTS = [
    {
      key: "morning",
      name: "早班",
      timeRange: "08:00–16:00",
      suggestions: [
        "施工检查：核查辖区涉路施工许可、围蔽规范与现场交通引导情况",
        "路面坑槽：重点排查路面坑槽、抛洒物及桥面伸缩缝安全隐患"
      ]
    },
    {
      key: "middle",
      name: "中班",
      timeRange: "16:00–24:00",
      suggestions: [
        MIDDLE_SHIFT_AUDIT_REMINDER.title + "：" + MIDDLE_SHIFT_AUDIT_REMINDER.detail,
        "入口拒超：盯防收费站入口超限超载车辆劝返与联动处置",
        "车流疏导：关注晚高峰及重点互通车流缓行、异常事件快处快撤"
      ]
    },
    {
      key: "night",
      name: "晚班",
      timeRange: "00:00–08:00",
      suggestions: [
        "夜间反光设施：排查轮廓标、标志牌、护栏反光膜及防撞设施可视状态",
        "照明排查：核查收费广场、隧道及重点互通照明与警示灯运行状态"
      ]
    }
  ];

  const SHIFT_MAP = {};
  SHIFTS.forEach(function (s) {
    SHIFT_MAP[s.key] = s;
  });

  /** @type {object | null} */
  let draft = null;
  let draftLoadedFromStorage = false;
  let draftToastTimer = null;
  let activeSubTab = "shift";
  let showNewsIdeas = false;
  let includeOpenIssuesOnCopy = false;
  let includeActiveConstructionOnCopy = false;
  let moreStatsExpanded = false;
  let kmManualOverride = null; // null=自动（有车+接班收起、下班前45分钟展开），true=手动展开，false=手动收起
  let lockedRouteExpanded = false;

  /**
   * 创建当班数据统计初始结构（全 0）：
   * - 4 项核心常用统计（直接展示）
   * - 10 项扩展统计（收纳在可折叠收缩栏中，按广东路政管理系统本日汇总）
   * @returns {object} 初始化后的统计字段对象
   */
  function createEmptyDailySummary() {
    return {
      // 核心 4 项
      facilityDefects: 0,
      constructionChecked: 0,
      constructionCorrected: 0,
      roadObstacles: 0,
      compensationAmount: 0,
      compensationCases: 0,
      // 扩展 10 项（折叠收纳）
      accidentTotal: 0,
      accidentRoadDamage: 0,
      accidentNoDamageExtra: null,
      insuranceAmount: 0,
      insuranceCases: 0,
      illegalFound: 0,
      illegalCorrected: 0,
      brokenVehicleHelped: 0,
      enforcementNotified: 0,
      legalDocsIssued: 0,
      legalDocsManual: null,
      pedestriansRemoved: 0,
      pedestriansRemovedTimes: 0,
      medianBarrierRestored: 0,
      diversionCount: 0,
      rushGateCount: 0,
      // 新系统 23 项补充字段
      bridgeChecks: 0,
      shoulderVehicleRemoved: 0,
      bridgeDebrisCleared: 0,
      stopWorkNotices: 0,
      illegalBuildChecked: 0,
      illegalBuildRemoved: 0,
      illegalAdChecked: 0,
      illegalAdRemoved: 0,
      otherViolations: 0,
      publicityEvents: 0,
      facilitiesRecovered: 0,
      serviceAreaNotices: 0,
      rescueNotices: 0
    };
  }

  /**
   * 清洗单个非负数值（整数或保留两位小数的金额）。
   * @param {unknown} raw - 原始值
   * @param {boolean} [allowDecimal=false] - 是否允许小数
   * @returns {number} 合法非负数
   */
  function sanitizeCount(raw, allowDecimal) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      return 0;
    }
    return allowDecimal ? App.Utils.roundMoney(num) : Math.floor(num);
  }

  /**
   * 从新旧当班记录或草稿中规范化全部统计字段，确保历史数据向后兼容不报错。
   * @param {object} rec - 当班记录或草稿
   * @returns {object} 规范化统计对象
   */
  function normalizeDailySummary(rec) {
    const base = createEmptyDailySummary();
    if (!rec || typeof rec !== "object") {
      return base;
    }
    const src = rec.dailySummary && typeof rec.dailySummary === "object" ? rec.dailySummary : null;
    if (src) {
      base.facilityDefects = sanitizeCount(src.facilityDefects, false);
      base.constructionChecked = sanitizeCount(src.constructionChecked, false);
      base.constructionCorrected = sanitizeCount(src.constructionCorrected, false);
      base.roadObstacles = sanitizeCount(src.roadObstacles, false);
      base.compensationAmount = sanitizeCount(src.compensationAmount, true);
      base.compensationCases = sanitizeCount(src.compensationCases, false);
      base.accidentTotal = sanitizeCount(src.accidentTotal, false);
      base.accidentRoadDamage = sanitizeCount(src.accidentRoadDamage, false);
      base.accidentNoDamageExtra =
        typeof src.accidentNoDamageExtra === "number" && Number.isFinite(src.accidentNoDamageExtra)
          ? Math.max(0, Math.floor(src.accidentNoDamageExtra))
          : null;
      base.insuranceAmount = sanitizeCount(src.insuranceAmount, true);
      base.insuranceCases = sanitizeCount(src.insuranceCases, false);
      base.illegalFound = sanitizeCount(src.illegalFound, false);
      base.illegalCorrected = sanitizeCount(src.illegalCorrected, false);
      base.brokenVehicleHelped = sanitizeCount(src.brokenVehicleHelped, false);
      base.enforcementNotified = sanitizeCount(src.enforcementNotified, false);
      base.legalDocsIssued = sanitizeCount(src.legalDocsIssued, false);
      base.legalDocsManual =
        typeof src.legalDocsManual === "number" && Number.isFinite(src.legalDocsManual)
          ? Math.max(0, Math.floor(src.legalDocsManual))
          : null;
      base.pedestriansRemoved = sanitizeCount(src.pedestriansRemoved, false);
      base.pedestriansRemovedTimes = sanitizeCount(src.pedestriansRemovedTimes, false);
      base.medianBarrierRestored = sanitizeCount(src.medianBarrierRestored, false);
      base.diversionCount = sanitizeCount(src.diversionCount, false);
      base.rushGateCount = sanitizeCount(src.rushGateCount, false);
      base.bridgeChecks = sanitizeCount(src.bridgeChecks, false);
      base.shoulderVehicleRemoved = sanitizeCount(src.shoulderVehicleRemoved, false);
      base.bridgeDebrisCleared = sanitizeCount(src.bridgeDebrisCleared, false);
      base.stopWorkNotices = sanitizeCount(src.stopWorkNotices, false);
      base.illegalBuildChecked = sanitizeCount(src.illegalBuildChecked, false);
      base.illegalBuildRemoved = sanitizeCount(src.illegalBuildRemoved, false);
      base.illegalAdChecked = sanitizeCount(src.illegalAdChecked, false);
      base.illegalAdRemoved = sanitizeCount(src.illegalAdRemoved, false);
      base.otherViolations = sanitizeCount(src.otherViolations, false);
      base.publicityEvents = sanitizeCount(src.publicityEvents, false);
      base.facilitiesRecovered = sanitizeCount(src.facilitiesRecovered, false);
      base.serviceAreaNotices = sanitizeCount(src.serviceAreaNotices, false);
      base.rescueNotices = sanitizeCount(src.rescueNotices, false);
      return base;
    }

    // 兼容更早版本历史记录
    if (rec.constructionChecks) {
      base.constructionChecked = sanitizeCount(rec.constructionChecks, false);
    }
    if (rec.repairCount) {
      base.facilityDefects = sanitizeCount(rec.repairCount, false);
    }
    return base;
  }

  /**
   * 统计收缩栏内 10 项扩展数据中非零项的个数（用于在折叠标题上显示已填数量）。
   * @param {object} ds - 规范化后的 dailySummary
   * @returns {number} 非零扩展项个数
   */
  function countNonZeroExtraStats(ds) {
    if (!ds || typeof ds !== "object") {
      return 0;
    }
    let count = 0;
    if (ds.accidentTotal > 0 || ds.accidentRoadDamage > 0) count += 1;
    if (ds.insuranceAmount > 0 || ds.insuranceCases > 0) count += 1;
    if (ds.illegalFound > 0) count += 1;
    if (ds.illegalCorrected > 0) count += 1;
    if (ds.brokenVehicleHelped > 0) count += 1;
    if (ds.enforcementNotified > 0) count += 1;
    if (ds.legalDocsIssued > 0) count += 1;
    if (ds.pedestriansRemoved > 0) count += 1;
    if (ds.medianBarrierRestored > 0) count += 1;
    if (ds.diversionCount > 0) count += 1;
    if (ds.rushGateCount > 0) count += 1;
    return count;
  }

  /**
   * 汇总「赔补偿计算」模块中归属指定日期与班次的记录总金额与宗数。
   * @param {string} dateStr - 日期“YYYY-MM-DD”
   * @param {string} shiftKey - 班次键（morning / middle / night）
   * @param {{compensationAmount?: number, compensationCases?: number}} [fallback] - 无联动记录时的历史回退值
   * @returns {{amount: number, cases: number, hasLinkedRecords: boolean}} 实时汇总结果
   */
  function getLinkedCompensationTotals(dateStr, shiftKey, fallback) {
    const data = App.getData ? App.getData() : null;
    const comps = data && Array.isArray(data.compensations) ? data.compensations : [];
    let amount = 0;
    let cases = 0;

    comps.forEach(function (rec) {
      if (!rec || typeof rec !== "object") {
        return;
      }
      if (rec.shiftDate === dateStr && rec.shiftKey === shiftKey) {
        cases += 1;
        amount = App.Utils.roundMoney(amount + sanitizeCount(rec.totalAmount, true));
      }
    });

    if (cases > 0) {
      return { amount: amount, cases: cases, hasLinkedRecords: true };
    }

    if (fallback && (sanitizeCount(fallback.compensationAmount, true) > 0 || sanitizeCount(fallback.compensationCases, false) > 0)) {
      return {
        amount: sanitizeCount(fallback.compensationAmount, true),
        cases: sanitizeCount(fallback.compensationCases, false),
        hasLinkedRecords: false
      };
    }

    return { amount: 0, cases: 0, hasLinkedRecords: false };
  }

  /**
   * 计算本班「发出法律文书（份）」实时有效值：
   * 法律文书数量 = 本班赔补偿案件宗数 + 手动微调数（legalDocsManual）。
   * 若为旧数据且无 legalDocsManual 字段，兼容取 max(历史 legalDocsIssued, compCases)。
   * @param {object} ds - 规范化后的 dailySummary
   * @param {number} compCases - 本班赔补偿案件宗数
   * @returns {number} 实时法律文书份数
   */
  function getEffectiveLegalDocs(ds, compCases) {
    const safeComp = sanitizeCount(compCases, false);
    if (ds && typeof ds.legalDocsManual === "number" && Number.isFinite(ds.legalDocsManual)) {
      return safeComp + Math.max(0, Math.floor(ds.legalDocsManual));
    }
    return Math.max(sanitizeCount(ds && ds.legalDocsIssued, false), safeComp);
  }

  /**
   * 计算本班「交通事故 / 涉及路产」实时有效统计：
   * - 涉及路产（宗） = 本班赔补偿案件宗数（自动联动）
   * - 交通事故（宗） = 本班赔补偿案件宗数 + 手动补充的无路损事故数（accidentNoDamageExtra）
   * 向后兼容无 accidentNoDamageExtra 的旧数据。
   * @param {object} ds - 规范化后的 dailySummary
   * @param {number} compCases - 本班赔补偿案件宗数
   * @returns {{roadDamage: number, noDamageExtra: number, total: number}}
   */
  function getEffectiveAccidentStats(ds, compCases) {
    const roadDamage = sanitizeCount(compCases, false);
    if (
      ds &&
      typeof ds.accidentNoDamageExtra === "number" &&
      Number.isFinite(ds.accidentNoDamageExtra)
    ) {
      const extra = Math.max(0, Math.floor(ds.accidentNoDamageExtra));
      return {
        roadDamage: roadDamage,
        noDamageExtra: extra,
        total: roadDamage + extra
      };
    }
    const legacyExtra = Math.max(
      0,
      sanitizeCount(ds && ds.accidentTotal, false) -
        sanitizeCount(ds && ds.accidentRoadDamage, false)
    );
    return {
      roadDamage: roadDamage,
      noDamageExtra: legacyExtra,
      total: roadDamage + legacyExtra
    };
  }

  /**
   * 将赔补偿汇总同步写入目标 dailySummary，并联动更新法律文书（份）与交通事故/涉及路产（宗）。
   * @param {object} ds - 目标 dailySummary 对象
   * @param {{amount: number, cases: number}} totals - 最新赔补偿汇总
   * @returns {void}
   */
  function applyCompensationLinkToSummary(ds, totals) {
    const prevCases = sanitizeCount(ds.compensationCases, false);
    const prevRoadDamage = sanitizeCount(ds.accidentRoadDamage, false);
    const prevManual =
      typeof ds.legalDocsManual === "number" && Number.isFinite(ds.legalDocsManual)
        ? Math.max(0, Math.floor(ds.legalDocsManual))
        : Math.max(0, sanitizeCount(ds.legalDocsIssued, false) - prevCases);
    const prevNoDamage =
      typeof ds.accidentNoDamageExtra === "number" && Number.isFinite(ds.accidentNoDamageExtra)
        ? Math.max(0, Math.floor(ds.accidentNoDamageExtra))
        : Math.max(0, sanitizeCount(ds.accidentTotal, false) - prevRoadDamage);
    ds.legalDocsManual = prevManual;
    ds.accidentNoDamageExtra = prevNoDamage;
    ds.compensationAmount = totals.amount;
    ds.compensationCases = totals.cases;
    ds.legalDocsIssued = totals.cases + prevManual;
    ds.accidentRoadDamage = totals.cases;
    ds.accidentTotal = totals.cases + prevNoDamage;
  }

  /**
   * 供「赔补偿计算」模块在保存/编辑/删除记录后调用，实时同步对应班次的路产损害赔偿（元/宗）与法律文书（份）。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @returns {{amount: number, cases: number}} 同步后的最新汇总
   */
  function syncCompensationToShiftLogs(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    if (!data || !dateStr || !shiftKey) {
      return { amount: 0, cases: 0 };
    }
    const totals = getLinkedCompensationTotals(dateStr, shiftKey, null);

    // 同步更新历史台账中对应日期与班次的已保存记录
    if (Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          applyCompensationLinkToSummary(log.dailySummary, totals);
          log.updatedAt = Date.now();
        }
      });
    }

    // 若当前草稿恰好为该日期与班次，同步刷新草稿暂存
    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      applyCompensationLinkToSummary(cur.dailySummary, totals);
      persistDraft();
    }

    return { amount: totals.amount, cases: totals.cases };
  }

  /**
   * 供「事件跟踪」模块在新增/编辑/删除报修类事件时，增量同步对应班次的「发现报送道路、交安设施缺陷（处）」。
   * 采用增量 +1 / -1（下限为 0），既防重复计数，又保留当班页面手动 +/- 微调的自由度。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} delta - 增减量（如 +1 或 -1）
   * @returns {boolean} 是否触发了同步
   */
  function adjustFacilityDefects(dateStr, shiftKey, delta) {
    const step = Number(delta);
    if (!dateStr || !shiftKey || !Number.isFinite(step) || step === 0) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.facilityDefects = Math.max(0, log.dailySummary.facilityDefects + step);
          log.repairCount = log.dailySummary.facilityDefects;
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.facilityDefects = Math.max(0, cur.dailySummary.facilityDefects + step);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 供「施工检查」模块在现场标记“正常已查”或“问题整改”时，增量同步对应班次的「检查施工点（个）」与「纠正违规（次）」。
   * @param {string} dateStr - 归属日期“YYYY-MM-DD”
   * @param {string} shiftKey - 归属班次键
   * @param {number} checkedDelta - 检查施工点增量
   * @param {number} correctedDelta - 纠正违规增量
   * @returns {boolean} 是否触发同步
   */
  function adjustConstructionStats(dateStr, shiftKey, checkedDelta, correctedDelta) {
    const chkStep = Number(checkedDelta) || 0;
    const corStep = Number(correctedDelta) || 0;
    if (!dateStr || !shiftKey || (chkStep === 0 && corStep === 0)) {
      return false;
    }
    const data = App.getData ? App.getData() : null;
    if (data && Array.isArray(data.shiftLogs)) {
      data.shiftLogs.forEach(function (log) {
        if (log && log.date === dateStr && log.shiftKey === shiftKey) {
          log.dailySummary = normalizeDailySummary(log);
          log.dailySummary.constructionChecked = Math.max(0, log.dailySummary.constructionChecked + chkStep);
          log.dailySummary.constructionCorrected = Math.max(0, log.dailySummary.constructionCorrected + corStep);
          log.constructionChecks = log.dailySummary.constructionChecked;
          log.updatedAt = Date.now();
        }
      });
    }

    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.constructionChecked = Math.max(0, cur.dailySummary.constructionChecked + chkStep);
      cur.dailySummary.constructionCorrected = Math.max(0, cur.dailySummary.constructionCorrected + corStep);
      persistDraft({ silent: true });
    }
    return true;
  }

  /**
   * 获取当前「当班情况」对应的日期与班次上下文，供赔补偿与事件报修保存时自动绑定。
   * @returns {{date: string, shiftKey: string}} 当班上下文
   */
  function getCurrentShiftContext() {
    const cur = ensureDraft();
    return {
      date: cur.date || App.Utils.formatDateOnly(new Date()),
      shiftKey: cur.shiftKey || inferDefaultShiftKey()
    };
  }

  // 星期一至星期日顺序配置与可选默认示例（仅在用户主动点击“一键填入默认示例”时写入）
  const WEEKDAY_ITEMS = [
    { key: "1", short: "周一", full: "星期一" },
    { key: "2", short: "周二", full: "星期二" },
    { key: "3", short: "周三", full: "星期三" },
    { key: "4", short: "周四", full: "星期四" },
    { key: "5", short: "周五", full: "星期五" },
    { key: "6", short: "周六", full: "星期六" },
    { key: "0", short: "周日", full: "星期日" }
  ];

  const DEFAULT_WEEKDAY_EXAMPLES = {
    "1": ["检查情报板"],
    "3": ["服务区专项检查"],
    "4": ["检查情报板"]
  };

  /**
   * 根据日期字符串读取用户自定义的固定日工作提醒；若当天未配置任何提醒返回 null。
   * @param {string} dateStr - 日期字符串“YYYY-MM-DD”
   * @returns {{dayKey: string, weekdayLabel: string, title: string, items: string[]} | null} 当天固定日提醒信息
   */
  function getWeekdayFixedReminder(dateStr) {
    const info = App.Utils.getWeekdayInfo(dateStr);
    const dayKey = String(info.day);
    const map = App.getWeekdayReminders ? App.getWeekdayReminders() : {};
    const items = Array.isArray(map[dayKey])
      ? map[dayKey].filter(function (x) {
          return typeof x === "string" && x.trim();
        })
      : [];
    if (items.length === 0) {
      return null;
    }
    return {
      dayKey: dayKey,
      weekdayLabel: info.label,
      title: "固定日工作提醒（" + info.label + "）",
      items: items
    };
  }

  /**
   * 打开「固定日工作提醒」配置弹窗（支持星期一至星期日新增、编辑、删除及可选一键填入默认示例）。
   * @param {string} [initialDayKey] - 默认选中的星期键（"0"~"6"）
   * @returns {void}
   */
  function openWeekdayReminderModal(initialDayKey) {
    let selectedDay =
      typeof initialDayKey === "string" && ["0", "1", "2", "3", "4", "5", "6"].indexOf(initialDayKey) !== -1
        ? initialDayKey
        : String(App.Utils.getWeekdayInfo(ensureDraft().date).day);

    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 顶部 7 天星期切换标签
    const tabsGrid = document.createElement("div");
    tabsGrid.className = "weekday-tabs-grid";
    body.appendChild(tabsGrid);

    // 2. 新增与可选一键填入默认示例区
    const addCard = document.createElement("div");
    addCard.className = "card";

    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入该固定日提醒内容（如：检查情报板、服务区专项检查）";
    addInput.maxLength = 100;

    const addBtnRow = document.createElement("div");
    addBtnRow.className = "form-row-2";
    addBtnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加提醒";

    const fillExampleBtn = document.createElement("button");
    fillExampleBtn.type = "button";
    fillExampleBtn.className = "btn btn-secondary btn-block";
    fillExampleBtn.textContent = "一键填入默认示例";

    addBtnRow.appendChild(addBtn);
    addBtnRow.appendChild(fillExampleBtn);

    const addGroupLabel = document.createElement("div");
    addGroupLabel.className = "form-label";
    addGroupLabel.style.marginBottom = "6px";
    addCard.appendChild(addGroupLabel);
    addCard.appendChild(addInput);
    addCard.appendChild(addBtnRow);
    body.appendChild(addCard);

    // 3. 当前选中星期的提醒列表
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function cloneMap() {
      const cur = App.getWeekdayReminders ? App.getWeekdayReminders() : {};
      const next = {};
      WEEKDAY_ITEMS.forEach(function (w) {
        next[w.key] = Array.isArray(cur[w.key]) ? cur[w.key].slice() : [];
      });
      return next;
    }

    function getDayMeta(dayKey) {
      return (
        WEEKDAY_ITEMS.find(function (w) {
          return w.key === dayKey;
        }) || WEEKDAY_ITEMS[0]
      );
    }

    function renderModalContent() {
      const map = cloneMap();
      const meta = getDayMeta(selectedDay);
      addGroupLabel.textContent = "新增「" + meta.full + "」固定日提醒";

      // 渲染 7 天标签
      tabsGrid.textContent = "";
      WEEKDAY_ITEMS.forEach(function (w) {
        const count = (map[w.key] || []).length;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "weekday-tab-btn" + (selectedDay === w.key ? " is-active" : "");
        btn.textContent = count > 0 ? w.short + "(" + count + ")" : w.short;
        btn.addEventListener("click", function () {
          selectedDay = w.key;
          renderModalContent();
        });
        tabsGrid.appendChild(btn);
      });

      // 渲染当天列表
      listBox.textContent = "";
      const items = map[selectedDay] || [];
      if (items.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            meta.full + "暂无固定日提醒",
            "可在上方自由添加本中队固定工作项，或点击「一键填入默认示例」（周一/四情报板、周三服务区专项检查）。"
          )
        );
        return;
      }

      items.forEach(function (text, idx) {
        const row = document.createElement("div");
        row.className = "card";
        row.style.padding = "10px 12px";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = text;
        editInput.maxLength = 100;

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn btn-sm btn-secondary";
        saveBtn.textContent = "保存修改";
        saveBtn.addEventListener("click", function () {
          const val = editInput.value.trim();
          if (!val) {
            App.UI.showToast("提醒内容不能为空，如需移除请点删除", "warning");
            editInput.focus();
            return;
          }
          const copy = cloneMap();
          copy[selectedDay][idx] = val;
          App.setWeekdayReminders(copy);
          renderModalContent();
          App.renderCurrentTab();
          App.UI.showToast("已保存固定日提醒", "success");
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const copy = cloneMap();
          copy[selectedDay].splice(idx, 1);
          App.setWeekdayReminders(copy);
          renderModalContent();
          App.renderCurrentTab();
          App.UI.showToast("已删除该条固定日提醒", "info");
        });

        ops.appendChild(saveBtn);
        ops.appendChild(delBtn);
        row.appendChild(editInput);
        row.appendChild(ops);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const val = addInput.value.trim();
      if (!val) {
        App.UI.showToast("请输入提醒内容", "warning");
        addInput.focus();
        return;
      }
      const copy = cloneMap();
      if (copy[selectedDay].indexOf(val) !== -1) {
        App.UI.showToast("该提醒已存在", "warning");
        return;
      }
      copy[selectedDay].push(val);
      App.setWeekdayReminders(copy);
      addInput.value = "";
      addInput.focus();
      renderModalContent();
      App.renderCurrentTab();
      App.UI.showToast("已添加固定日提醒", "success");
    }

    addBtn.addEventListener("click", handleAdd);
    addInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    fillExampleBtn.addEventListener("click", function () {
      const copy = cloneMap();
      let added = 0;
      Object.keys(DEFAULT_WEEKDAY_EXAMPLES).forEach(function (dayKey) {
        DEFAULT_WEEKDAY_EXAMPLES[dayKey].forEach(function (txt) {
          if (copy[dayKey].indexOf(txt) === -1) {
            copy[dayKey].push(txt);
            added += 1;
          }
        });
      });
      if (added === 0) {
        App.UI.showToast("默认示例均已在配置中", "info");
        return;
      }
      App.setWeekdayReminders(copy);
      renderModalContent();
      App.renderCurrentTab();
      App.UI.showToast("已填入 " + added + " 条默认示例（周一/四情报板、周三服务区），可自由修改", "success");
    });

    renderModalContent();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "固定日工作提醒设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 取消尚未触发的暂存防抖轻提示。
   * @returns {void}
   */
  function cancelDraftToast() {
    if (draftToastTimer) {
      global.clearTimeout(draftToastTimer);
      draftToastTimer = null;
    }
  }

  /**
   * 实时将当前草稿写入 localStorage 独立暂存键（luzheng_shift_draft），
   * 并经 650ms 防抖后弹出 1.5 秒非阻塞轻提示“数据已暂存”。
   * @param {{silent?: boolean}} [options] - silent 为 true 时仅静默写入不弹提示
   * @returns {void}
   */
  function persistDraft(options) {
    if (!draft || !App.Storage || typeof App.Storage.saveShiftDraft !== "function") {
      return;
    }
    const ok = App.Storage.saveShiftDraft(draft);
    if (!ok || (options && options.silent)) {
      return;
    }
    cancelDraftToast();
    draftToastTimer = global.setTimeout(function () {
      draftToastTimer = null;
      if (App.UI && typeof App.UI.showToast === "function") {
        App.UI.showToast("数据已暂存", "info", { duration: 1500, key: "shift-draft-saved" });
      }
    }, 650);
  }

  /**
   * 创建单条空白车辆里程记录（支持巡查班 / 机动班切换）。
   * @param {string} [name=""] - 预填车辆名称/车牌号
   * @param {"patrol"|"mobile"} [teamType="patrol"] - 所属班次类型
   * @returns {{id: string, teamType: "patrol"|"mobile", name: string, startKm: string, endKm: string, directKm?: string}} 车辆对象
   */
  function createVehicleEntry(name, teamType) {
    return {
      id: App.Utils.generateId("veh"),
      teamType: teamType === "mobile" ? "mobile" : "patrol",
      name: String(name || "").trim(),
      startKm: "",
      endKm: "",
      directKm: ""
    };
  }

  /**
   * 根据名称查找常用车辆管理列表中的车辆对象（含待维修状态与故障描述）。
   * @param {string} name - 车辆名称
   * @returns {object | null} 车辆对象或 null
   */
  function findManagedVehicleByName(name) {
    const target = String(name || "").trim();
    if (!target || !App.getVehicles) {
      return null;
    }
    const list = App.getVehicles();
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].name === target) {
        return list[i];
      }
    }
    return null;
  }

  // 车辆异常状态常量（向后兼容旧版“待维修”）
  const VEHICLE_ISSUE_STATUS = "存在问题";

  // 巡查班各班次里程合理区间（结合三中队单趟 60+/90+/110+ km，早班 2 趟、中晚班 1~1.5 趟）
  const PATROL_MILEAGE_BOUNDS = {
    morning: { min: 100, max: 500, label: "早班" },
    middle: { min: 50, max: 350, label: "中班" },
    night: { min: 50, max: 350, label: "晚班" }
  };

  /**
   * 规范化车辆的逐条问题列表，完全向后兼容旧版单字段 faultDesc / faultTime。
   * @param {object | null} veh - 车辆对象
   * 读取车辆全部问题列表（含未解决 open 与已解决归档 resolved，兼容旧版单条 faultDesc）。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 全部问题数组
   */
  function getAllVehicleFaults(veh) {
    if (!veh || typeof veh !== "object") {
      return [];
    }
    if (Array.isArray(veh.faults)) {
      return veh.faults
        .filter(function (f) {
          return f && typeof f === "object" && String(f.desc || "").trim();
        })
        .map(function (f) {
          const st = f.status === "resolved" ? "resolved" : "open";
          return {
            id: typeof f.id === "string" && f.id ? f.id : App.Utils.generateId("vf"),
            desc: String(f.desc || "").trim(),
            time: String(f.time || "").trim(),
            status: st,
            resolvedAt: st === "resolved" ? String(f.resolvedAt || "").trim() : "",
            solution: String(f.solution || "").trim()
          };
        });
    }
    if (String(veh.faultDesc || "").trim()) {
      return [
        {
          id: App.Utils.generateId("vf"),
          desc: String(veh.faultDesc).trim(),
          time: String(veh.faultTime || "").trim(),
          status: "open",
          resolvedAt: "",
          solution: ""
        }
      ];
    }
    return [];
  }

  /**
   * 读取车辆当前未解决（open）问题列表。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 未解决问题数组
   */
  function getVehicleFaults(veh) {
    return getAllVehicleFaults(veh).filter(function (f) {
      return f.status !== "resolved";
    });
  }

  /**
   * 读取车辆已解决归档（resolved）问题列表（按解决时间/报修时间倒序）。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 已解决问题数组
   */
  function getResolvedVehicleFaults(veh) {
    return getAllVehicleFaults(veh)
      .filter(function (f) {
        return f.status === "resolved";
      })
      .sort(function (a, b) {
        const ta = a.resolvedAt || a.time || "";
        const tb = b.resolvedAt || b.time || "";
        return tb.localeCompare(ta);
      });
  }

  /**
   * 判断车辆是否处于“存在问题”状态（兼容新版 faults 数组与旧版 faultDesc / 待维修）。
   * @param {object | null} veh - 车辆对象
   * @returns {boolean} 是否存在问题
   */
  function isVehicleFaulty(veh) {
    if (!veh) {
      return false;
    }
    const faults = getVehicleFaults(veh);
    if (faults.length > 0) {
      return true;
    }
    return veh.status === VEHICLE_ISSUE_STATUS || veh.status === "待维修";
  }

  /**
   * 判断当前时间是否已进入所选班次的“下班前 45 分钟”窗口（自动展开车辆公里数卡片便于填写交班数）。
   * 早班：15:15–16:00；中班：23:15–24:00；晚班：07:15–08:00。
   * @param {string} shiftKey - 班次键
   * @param {Date} [nowDate=new Date()] - 当前时间
   * @returns {boolean} 是否处于下班前 45 分钟
   */
  function isBeforeShiftEnd45Min(shiftKey, nowDate) {
    const now = nowDate instanceof Date ? nowDate : new Date();
    const min = now.getHours() * 60 + now.getMinutes();
    if (shiftKey === "morning") {
      return min >= 15 * 60 + 15 && min <= 16 * 60 + 15;
    }
    if (shiftKey === "middle") {
      return min >= 23 * 60 + 15 || min <= 15;
    }
    if (shiftKey === "night") {
      return min >= 7 * 60 + 15 && min <= 8 * 60 + 15;
    }
    return false;
  }

  /**
   * 核查巡查班行驶里程是否超出当前班次常规范围（仅在已填写接/交班公里数且非负数时触发）。
   * @param {string} shiftKey - 班次键（morning / middle / night）
   * @param {number} distance - 计算出的巡查行驶里程（公里）
   * @param {boolean} hasRange - 是否已完整填写接班与交班公里数
   * @returns {{isAbnormal: boolean, reason: string, min: number, max: number}} 核查结果
   */
  function checkPatrolMileageAnomaly(shiftKey, distance, hasRange) {
    const bounds = PATROL_MILEAGE_BOUNDS[shiftKey] || PATROL_MILEAGE_BOUNDS.morning;
    if (!hasRange || !Number.isFinite(distance)) {
      return { isAbnormal: false, reason: "", min: bounds.min, max: bounds.max };
    }
    if (distance < bounds.min) {
      return {
        isAbnormal: true,
        reason: bounds.label + "巡查里程偏低（一般不少于 " + bounds.min + " 公里，当前仅 " + formatKm(distance) + " 公里）",
        min: bounds.min,
        max: bounds.max
      };
    }
    if (distance > bounds.max) {
      return {
        isAbnormal: true,
        reason: bounds.label + "巡查里程偏高（一般不超过 " + bounds.max + " 公里，当前达 " + formatKm(distance) + " 公里）",
        min: bounds.min,
        max: bounds.max
      };
    }
    return { isAbnormal: false, reason: "", min: bounds.min, max: bounds.max };
  }

  /**
   * 将指定车辆的单条或全部未解决问题归档为「已解决（resolved）」，不从 localStorage 删除。
   * @param {string} vehicleName - 车辆名称
   * @param {string} [faultId] - 若传入则仅归档该条问题，否则归档全部未解决问题
   * @param {string} [solution=""] - 可选处理/维修方式备注
   * @returns {boolean} 是否更新成功
   */
  function markVehicleRepaired(vehicleName, faultId, solution) {
    if (!App.getVehicles || !App.setVehicles) {
      return false;
    }
    const nowText = App.Utils.formatDateTime(new Date());
    const cleanSolution = typeof solution === "string" ? solution.trim() : "";
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        updated = true;
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          const shouldResolve = faultId ? f.id === faultId : f.status !== "resolved";
          if (shouldResolve && f.status !== "resolved") {
            return {
              id: f.id,
              desc: f.desc,
              time: f.time,
              status: "resolved",
              resolvedAt: nowText,
              solution: cleanSolution || f.solution || ""
            };
          }
          return f;
        });
        const openRemain = allFaults.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: allFaults,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast(
        faultId ? "已归档至维修档案（已解决）" : "已将「" + vehicleName + "」全部问题归档为已解决",
        "success"
      );
    }
    return updated;
  }

  /**
   * 将一条已解决归档的车辆问题恢复为未解决（open）。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @returns {boolean} 是否成功
   */
  function restoreVehicleFault(vehicleName, faultId) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          if (f.id === faultId) {
            updated = true;
            return {
              id: f.id,
              desc: f.desc,
              time: f.time,
              status: "open",
              resolvedAt: "",
              solution: f.solution || ""
            };
          }
          return f;
        });
        const openRemain = allFaults.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: allFaults,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast("已恢复为未解决问题", "warning");
    }
    return updated;
  }

  /**
   * 更新车辆问题记录的处理/维修方式备注。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @param {string} solution - 维修方式/备注文本
   * @returns {boolean} 是否成功
   */
  function updateVehicleFaultSolution(vehicleName, faultId, solution) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    const cleanSolution = typeof solution === "string" ? solution.trim() : "";
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          if (f.id === faultId) {
            updated = true;
            return Object.assign({}, f, { solution: cleanSolution });
          }
          return f;
        });
        return Object.assign({}, v, { faults: allFaults });
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.UI.showToast("已保存维修备注", "success");
    }
    return updated;
  }

  /**
   * 彻底删除一条车辆问题记录（不可恢复）。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @returns {boolean} 是否成功
   */
  function deleteVehicleFaultPermanently(vehicleName, faultId) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const before = getAllVehicleFaults(v);
        const remainAll = before.filter(function (f) {
          return f.id !== faultId;
        });
        if (remainAll.length !== before.length) {
          updated = true;
        }
        const openRemain = remainAll.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: remainAll,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast("已彻底删除该条维修记录", "info");
    }
    return updated;
  }

  /**
   * 格式化当前所有“存在问题”车辆的交接班汇总行；无问题车辆返回空字符串。
   * @returns {string} 存在问题车辆汇总行或空字符串
   */
  function formatRepairVehiclesReportLine() {
    const list = App.getVehicles ? App.getVehicles() : [];
    const faulty = list.filter(function (v) {
      return isVehicleFaulty(v);
    });
    if (faulty.length === 0) {
      return "";
    }
    const parts = faulty.map(function (v) {
      const faults = getVehicleFaults(v);
      if (faults.length === 0) {
        return v.name + "（存在问题）";
      }
      const detail = faults.map(function (f) {
        return f.desc + (f.time ? "，" + f.time : "");
      });
      return v.name + "（" + detail.join("；") + "）";
    });
    return "存在问题车辆：" + parts.join(" ｜ ");
  }

  /**
   * 打开「车辆问题记录与维修档案」弹窗：
   * - 默认自动锁定当前已选定的巡查车辆（无需再手动挑车）
   * - 每发现一个问题独立新增一条，不再混写在同一个文本框中
   * - 提供「未解决」/「已解决历史」两个标签页切换，支持维修备注编辑、恢复未解决、关键词搜索与彻底删除
   * @param {string} [defaultVehicleName=""] - 可选默认选中车辆（留空时自动取当班巡查车）
   * @param {string} [initialTab="open"] - 初始标签页："open" | "resolved"
   * @returns {void}
   */
  function openReportVehicleFaultModal(defaultVehicleName, initialTab) {
    const list = App.getVehicles ? App.getVehicles().slice() : [];
    if (list.length === 0) {
      App.UI.showToast("请先在「车辆设置」中添加常用车辆", "warning");
      openVehicleManagerModal();
      return;
    }

    const currentPatrolName =
      draft && Array.isArray(draft.vehicles) && draft.vehicles[0] && draft.vehicles[0].name
        ? draft.vehicles[0].name
        : "";
    const autoBoundName =
      defaultVehicleName && list.some(function (v) { return v.name === defaultVehicleName; })
        ? defaultVehicleName
        : currentPatrolName && list.some(function (v) { return v.name === currentPatrolName; })
          ? currentPatrolName
          : list[0].name;

    const lockedToPatrol = Boolean(currentPatrolName && autoBoundName === currentPatrolName && initialTab !== "resolved");
    let selectedName = autoBoundName;
    let activeFaultTab = initialTab === "resolved" ? "resolved" : "open";
    let archiveKeyword = "";

    const body = document.createElement("div");
    body.className = "section-stack";

    // 若当班已选定巡查车，直接锁定显示该车辆；仅在未选巡查车或从档案入口进入时提供下拉选择
    if (lockedToPatrol) {
      const boundBar = document.createElement("div");
      boundBar.className = "backup-status-ok";
      boundBar.style.padding = "6px 12px";
      boundBar.style.fontSize = "13px";
      boundBar.style.borderRadius = "8px";
      boundBar.style.fontWeight = "600";
      boundBar.textContent = "已自动关联当班巡查车辆：" + selectedName;
      body.appendChild(boundBar);
    } else {
      const vehSelect = document.createElement("select");
      vehSelect.className = "form-control";
      list.forEach(function (v) {
        const opt = document.createElement("option");
        opt.value = v.name;
        opt.textContent = isVehicleFaulty(v) ? "[存在问题] " + v.name : v.name;
        vehSelect.appendChild(opt);
      });
      vehSelect.value = selectedName;
      vehSelect.addEventListener("change", function () {
        selectedName = vehSelect.value;
        renderTabContent();
      });
      body.appendChild(App.UI.createFormGroup("选择车辆", vehSelect, { required: true }));
    }

    // 新增单条问题表单卡片
    const addBox = document.createElement("div");
    addBox.className = "card";
    addBox.style.padding = "12px";

    const faultInput = document.createElement("input");
    faultInput.type = "text";
    faultInput.className = "form-control";
    faultInput.placeholder = "输入新发现的一个问题（如：左前轮异响、警灯不亮）";

    const timeInput = document.createElement("input");
    timeInput.type = "text";
    timeInput.className = "form-control";
    timeInput.value = App.Utils.formatDateTime(new Date());

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-danger btn-block";
    addBtn.style.marginTop = "8px";
    addBtn.textContent = "+ 新增一条车辆问题";

    addBox.appendChild(App.UI.createFormGroup("新增问题描述", faultInput, { required: true }));
    addBox.appendChild(App.UI.createFormGroup("发现时间", timeInput));
    addBox.appendChild(addBtn);

    function createSectionHeading(dotColor, labelText) {
      const heading = document.createElement("div");
      heading.style.display = "flex";
      heading.style.alignItems = "center";
      heading.style.gap = "8px";
      heading.style.fontWeight = "700";
      heading.style.fontSize = "14px";
      heading.style.color = "var(--text-main)";
      heading.style.padding = "2px 0";

      const dot = document.createElement("span");
      dot.style.width = "8px";
      dot.style.height = "8px";
      dot.style.borderRadius = "50%";
      dot.style.background = dotColor;
      dot.style.flexShrink = "0";
      heading.appendChild(dot);

      const textSpan = document.createElement("span");
      textSpan.textContent = labelText;
      heading.appendChild(textSpan);

      return { el: heading, textEl: textSpan };
    }

    // 上方区块：未解决（N）
    const openSection = document.createElement("div");
    openSection.className = "section-stack";
    const openHeading = createSectionHeading("#DC2626", "未解决（0）");
    openSection.appendChild(openHeading.el);
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    openSection.appendChild(listBox);

    // 下方区块：已解决历史（N）
    const resolvedSection = document.createElement("div");
    resolvedSection.className = "section-stack";
    resolvedSection.style.marginTop = "6px";
    resolvedSection.style.paddingTop = "10px";
    resolvedSection.style.borderTop = "1px solid var(--border-color)";
    const resolvedHeading = createSectionHeading("#16A34A", "已解决历史（0）");
    resolvedSection.appendChild(resolvedHeading.el);

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索维修档案（如：异响、轮胎、电瓶、更换）";
    searchInput.addEventListener("input", function () {
      archiveKeyword = searchInput.value.trim().toLowerCase();
      renderResolvedArchive();
    });
    resolvedSection.appendChild(searchInput);

    const archiveBox = document.createElement("div");
    archiveBox.className = "section-stack";
    resolvedSection.appendChild(archiveBox);

    if (initialTab === "resolved") {
      // 从「维修档案」入口进入时将历史档案置于显眼位置，仍同页平铺显示两组
      body.appendChild(resolvedSection);
      body.appendChild(openSection);
      body.appendChild(addBox);
    } else {
      body.appendChild(addBox);
      body.appendChild(openSection);
      body.appendChild(resolvedSection);
    }

    function updateTabHeader() {
      const target = findManagedVehicleByName(selectedName);
      const openCount = getVehicleFaults(target).length;
      const resolvedCount = getResolvedVehicleFaults(target).length;
      openHeading.textEl.textContent = "未解决（" + openCount + "）";
      resolvedHeading.textEl.textContent = "已解决历史（" + resolvedCount + "）";
      searchInput.hidden = resolvedCount === 0;
    }

    function renderExistingFaults() {
      listBox.textContent = "";
      const target = findManagedVehicleByName(selectedName);
      const faults = getVehicleFaults(target);
      if (faults.length === 0) {
        const emptyTip = document.createElement("div");
        emptyTip.className = "backup-status-ok";
        emptyTip.style.padding = "6px 12px";
        emptyTip.style.fontSize = "13px";
        emptyTip.style.borderRadius = "8px";
        emptyTip.textContent = "当前无未解决车辆问题，状态正常。";
        listBox.appendChild(emptyTip);
        return;
      }
      faults.forEach(function (f, idx) {
        const row = document.createElement("div");
        row.className = "vehicle-fault-bar";
        row.style.flexDirection = "column";
        row.style.alignItems = "stretch";
        row.style.gap = "8px";

        const topLine = document.createElement("div");
        topLine.style.display = "flex";
        topLine.style.justifyContent = "space-between";
        topLine.style.alignItems = "flex-start";
        topLine.style.gap = "8px";

        const txt = document.createElement("div");
        txt.className = "vehicle-fault-text";
        txt.textContent = idx + 1 + ". " + f.desc + (f.time ? "（" + f.time + "）" : "");

        const solInput = document.createElement("input");
        solInput.type = "text";
        solInput.className = "form-control";
        solInput.style.fontSize = "13px";
        solInput.placeholder = "处理/维修方式备注（选填，如：更换球头 / 紧固螺丝）";
        solInput.value = f.solution || "";

        const ops = document.createElement("div");
        ops.className = "badge-row";
        ops.style.flexShrink = "0";
        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
        okBtn.textContent = "已解决";
        okBtn.addEventListener("click", function () {
          markVehicleRepaired(selectedName, f.id, solInput.value.trim());
          renderTabContent();
        });
        ops.appendChild(okBtn);

        topLine.appendChild(txt);
        topLine.appendChild(ops);
        row.appendChild(topLine);
        row.appendChild(solInput);
        listBox.appendChild(row);
      });
    }

    function renderResolvedArchive() {
      archiveBox.textContent = "";
      const target = findManagedVehicleByName(selectedName);
      const allResolved = getResolvedVehicleFaults(target);
      const filtered = archiveKeyword
        ? allResolved.filter(function (f) {
            const hay = [f.desc, f.solution, f.time, f.resolvedAt].filter(Boolean).join(" ").toLowerCase();
            return hay.indexOf(archiveKeyword) !== -1;
          })
        : allResolved;

      if (allResolved.length === 0) {
        const emptyLine = document.createElement("div");
        emptyLine.className = "text-muted";
        emptyLine.style.fontSize = "13px";
        emptyLine.style.padding = "4px 2px";
        emptyLine.textContent = "暂无已解决记录";
        archiveBox.appendChild(emptyLine);
        return;
      }

      if (filtered.length === 0) {
        const noMatch = document.createElement("div");
        noMatch.className = "text-muted";
        noMatch.style.padding = "12px 0";
        noMatch.style.textAlign = "center";
        noMatch.textContent = "未找到匹配「" + archiveKeyword + "」的维修记录。";
        archiveBox.appendChild(noMatch);
        return;
      }

      filtered.forEach(function (f) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const descEl = document.createElement("div");
        descEl.style.fontWeight = "700";
        descEl.style.fontSize = "14px";
        descEl.textContent = f.desc;
        head.appendChild(descEl);
        head.appendChild(App.UI.createBadge("已解决", "success"));
        card.appendChild(head);

        const dateLine = document.createElement("div");
        dateLine.className = "text-muted";
        dateLine.style.fontSize = "12px";
        dateLine.style.marginBottom = "8px";
        dateLine.textContent =
          "报修：" + (f.time || "未记录") + " → 解决：" + (f.resolvedAt || "未记录");
        card.appendChild(dateLine);

        const solInput = document.createElement("input");
        solInput.type = "text";
        solInput.className = "form-control";
        solInput.style.fontSize = "13px";
        solInput.placeholder = "补充处理/维修方式、配件、维修厂或费用…";
        solInput.value = f.solution || "";
        card.appendChild(solInput);

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const saveNoteBtn = document.createElement("button");
        saveNoteBtn.type = "button";
        saveNoteBtn.className = "btn btn-sm btn-secondary";
        saveNoteBtn.textContent = "保存备注";
        saveNoteBtn.addEventListener("click", function () {
          updateVehicleFaultSolution(selectedName, f.id, solInput.value);
        });

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn btn-sm btn-outline";
        restoreBtn.textContent = "恢复为未解决";
        restoreBtn.addEventListener("click", function () {
          restoreVehicleFault(selectedName, f.id);
          renderTabContent();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "彻底删除";
        delBtn.addEventListener("click", function () {
          const ok = global.confirm("确认彻底删除「" + f.desc + "」这条维修档案？删除后无法恢复。");
          if (!ok) {
            return;
          }
          deleteVehicleFaultPermanently(selectedName, f.id);
          renderTabContent();
        });

        ops.appendChild(saveNoteBtn);
        ops.appendChild(restoreBtn);
        ops.appendChild(delBtn);
        card.appendChild(ops);
        archiveBox.appendChild(card);
      });
    }

    function renderTabContent() {
      updateTabHeader();
      renderExistingFaults();
      renderResolvedArchive();
    }

    function handleAddFault() {
      const desc = faultInput.value.trim();
      if (!desc) {
        App.UI.showToast("请填写问题描述", "warning");
        faultInput.focus();
        return;
      }
      const foundTime = timeInput.value.trim() || App.Utils.formatDateTime(new Date());
      const nextList = App.getVehicles().map(function (v) {
        if (v.name === selectedName) {
          const allFaults = getAllVehicleFaults(v);
          allFaults.push({
            id: App.Utils.generateId("vf"),
            desc: desc,
            time: foundTime,
            status: "open",
            resolvedAt: "",
            solution: ""
          });
          const openFaults = allFaults.filter(function (f) {
            return f.status !== "resolved";
          });
          return {
            id: v.id,
            name: v.name,
            status: VEHICLE_ISSUE_STATUS,
            faults: allFaults,
            faultDesc: openFaults[0] ? openFaults[0].desc : desc,
            faultTime: openFaults[0] ? openFaults[0].time : foundTime
          };
        }
        return v;
      });
      App.setVehicles(nextList);
      faultInput.value = "";
      timeInput.value = App.Utils.formatDateTime(new Date());
      renderTabContent();
      App.renderCurrentTab();
      App.UI.showToast("已新增 1 条车辆问题", "warning");
    }

    addBtn.addEventListener("click", handleAddFault);
    faultInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAddFault();
      }
    });

    renderTabContent();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";

    const close = App.UI.openModal({
      title: "车辆问题与维修档案",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);

    if (activeFaultTab === "open") {
      global.requestAnimationFrame(function () {
        faultInput.focus();
      });
    }
  }

  /**
   * 查找指定车辆在历史当班台账中最近一次的交班公里数，供新建/选车时自动带入接班公里数。
   * @param {string} vehicleName - 车辆名称或车牌号
   * @param {string | null} [excludeLogId=null] - 编辑历史记录时排除自身 ID
   * @returns {string} 上一班交班公里数字符串；无历史记录返回空字符串
   */
  function findLastEndKmForVehicle(vehicleName, excludeLogId) {
    const target = String(vehicleName || "").trim();
    if (!target || !App.getData) {
      return "";
    }
    const logs = getSortedLogs(App.getData().shiftLogs || []);
    for (let i = 0; i < logs.length; i += 1) {
      const log = logs[i];
      if (!log || (excludeLogId && log.id === excludeLogId)) {
        continue;
      }
      const allVehs = normalizeVehicles(log).concat(normalizeMobileVehicles(log));
      for (let j = 0; j < allVehs.length; j += 1) {
        const v = allVehs[j];
        if (v && v.name === target && parseOptionalNumber(v.endKm) !== null) {
          return String(v.endKm).trim();
        }
      }
    }
    return "";
  }

  /**
   * 打开「常用车辆管理」弹窗（支持新增、编辑、删除车辆，独立存入 luzheng_vehicles）。
   * @param {Function} [onChanged] - 车辆列表变更后的回调
   * @returns {void}
   */
  function openVehicleManagerModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入车牌号或车辆简称（如：粤HXXXX、巡查1号、机动1号）";
    addInput.maxLength = 30;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.style.marginTop = "8px";
    addBtn.textContent = "+ 添加车辆";

    addCard.appendChild(App.UI.createFormGroup("新增常用车辆", addInput));
    addCard.appendChild(addBtn);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notifyChange() {
      if (typeof onChanged === "function") {
        onChanged();
      }
      App.renderCurrentTab();
    }

    function renderVehicleList() {
      listBox.textContent = "";
      const list = App.getVehicles ? App.getVehicles().slice() : [];
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            "暂无常用车辆",
            "添加车牌号或车辆简称后，在「当班情况」即可直接下拉选择。"
          )
        );
        return;
      }

      list.forEach(function (veh, idx) {
        const isFaulty = isVehicleFaulty(veh);
        const row = document.createElement("div");
        row.className = "card" + (isFaulty ? " vehicle-manage-faulty" : "");
        row.style.padding = "10px 12px";

        const topRow = document.createElement("div");
        topRow.className = "card-header";
        topRow.style.marginBottom = "8px";
        const statusBadge = App.UI.createBadge(isFaulty ? VEHICLE_ISSUE_STATUS : "正常", isFaulty ? "danger" : "success");
        const timeSpan = document.createElement("span");
        timeSpan.className = "text-muted";
        timeSpan.textContent = isFaulty && veh.faultTime ? "发现：" + veh.faultTime : "车况正常";
        topRow.appendChild(statusBadge);
        topRow.appendChild(timeSpan);
        row.appendChild(topRow);

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = veh.name || "";
        editInput.maxLength = 30;
        editInput.placeholder = "车牌号或车辆简称";
        row.appendChild(editInput);

        const statusSelect = document.createElement("select");
        statusSelect.className = "form-control";
        statusSelect.style.marginTop = "8px";
        ["正常", VEHICLE_ISSUE_STATUS].forEach(function (st) {
          const opt = document.createElement("option");
          opt.value = st;
          opt.textContent = "车况状态：" + st;
          statusSelect.appendChild(opt);
        });
        statusSelect.value = isFaulty ? VEHICLE_ISSUE_STATUS : "正常";
        row.appendChild(statusSelect);

        const faultInput = document.createElement("input");
        faultInput.type = "text";
        faultInput.className = "form-control";
        faultInput.style.marginTop = "8px";
        faultInput.placeholder = "问题描述（存在问题时填写）";
        faultInput.value = veh.faultDesc || "";
        faultInput.hidden = !isFaulty;
        row.appendChild(faultInput);

        statusSelect.addEventListener("change", function () {
          faultInput.hidden = statusSelect.value !== VEHICLE_ISSUE_STATUS;
        });

        const rowOps = document.createElement("div");
        rowOps.className = "card-actions";
        rowOps.style.marginTop = "8px";
        rowOps.style.paddingTop = "8px";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn btn-sm btn-secondary";
        saveBtn.textContent = "保存修改";
        saveBtn.addEventListener("click", function () {
          const nextName = editInput.value.trim();
          if (!nextName) {
            App.UI.showToast("车辆名称不能为空，如需移除请点删除", "warning");
            editInput.focus();
            return;
          }
          const copy = App.getVehicles().slice();
          const duplicate = copy.some(function (item, i) {
            return i !== idx && item.name === nextName;
          });
          if (duplicate) {
            App.UI.showToast("已存在同名车辆", "warning");
            return;
          }
          const nextStatus = statusSelect.value === VEHICLE_ISSUE_STATUS ? VEHICLE_ISSUE_STATUS : "正常";
          const keptFaults = getAllVehicleFaults(veh);
          const nextFaults = keptFaults.slice();
          if (nextStatus === VEHICLE_ISSUE_STATUS && faultInput.value.trim()) {
            const hasOpen = nextFaults.some(function (f) { return f.status !== "resolved"; });
            if (!hasOpen) {
              nextFaults.push({
                id: App.Utils.generateId("vf"),
                desc: faultInput.value.trim(),
                time: veh.faultTime || App.Utils.formatDateTime(new Date()),
                status: "open",
                resolvedAt: "",
                solution: ""
              });
            }
          }
          copy[idx] = {
            id: veh.id,
            name: nextName,
            status: nextStatus,
            faults: nextFaults,
            faultDesc: nextStatus === VEHICLE_ISSUE_STATUS ? faultInput.value.trim() : "",
            faultTime: nextStatus === VEHICLE_ISSUE_STATUS ? veh.faultTime || App.Utils.formatDateTime(new Date()) : ""
          };
          App.setVehicles(copy);
          renderVehicleList();
          notifyChange();
          App.UI.showToast("已更新车辆信息", "success");
        });

        rowOps.appendChild(saveBtn);

        const archiveCount = getAllVehicleFaults(veh).length;
        const archiveBtn = document.createElement("button");
        archiveBtn.type = "button";
        archiveBtn.className = "btn btn-sm btn-outline";
        archiveBtn.textContent = "维修档案（" + archiveCount + "）";
        archiveBtn.addEventListener("click", function () {
          openReportVehicleFaultModal(veh.name, "resolved");
        });
        rowOps.appendChild(archiveBtn);

        if (isFaulty) {
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-primary";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(veh.name);
            renderVehicleList();
            if (typeof onChanged === "function") {
              onChanged();
            }
          });
          rowOps.appendChild(fixedBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const copy = App.getVehicles().filter(function (item) {
            return item.id !== veh.id;
          });
          App.setVehicles(copy);
          renderVehicleList();
          notifyChange();
          App.UI.showToast("已删除该车辆", "info");
        });

        rowOps.appendChild(delBtn);
        row.appendChild(rowOps);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const name = addInput.value.trim();
      if (!name) {
        App.UI.showToast("请输入车牌号或车辆简称", "warning");
        addInput.focus();
        return;
      }
      const list = App.getVehicles ? App.getVehicles().slice() : [];
      if (list.some(function (v) { return v.name === name; })) {
        App.UI.showToast("该车辆已存在", "warning");
        return;
      }
      list.push({
        id: App.Utils.generateId("veh"),
        name: name,
        status: "正常",
        faultDesc: "",
        faultTime: ""
      });
      App.setVehicles(list);
      addInput.value = "";
      addInput.focus();
      renderVehicleList();
      notifyChange();
      App.UI.showToast("已添加车辆：" + name, "success");
    }

    addBtn.addEventListener("click", handleAdd);
    addInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    renderVehicleList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "常用车辆管理",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 格式化公里数，保留合理小数精度并消除二进制浮点尾数。
   * @param {number} value - 公里数值
   * @returns {string} 易读公里数文本
   */
  function formatKm(value) {
    return String(App.Utils.roundMoney(value));
  }

  /**
   * 解析非负数字输入，空白或非法值返回 null 以区分“未填”与“0”。
   * @param {string|number} raw - 原始输入
   * @returns {number | null} 有效非负数或 null
   */
  function parseOptionalNumber(raw) {
    const str = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!str) {
      return null;
    }
    const num = Number(str);
    if (!Number.isFinite(num) || num < 0) {
      return null;
    }
    return num;
  }

  /**
   * 计算单台车辆起止公里数差值；交班小于接班时标记异常并归零防负数。
   * @param {string|number} startRaw - 接班公里数
   * @param {string|number} endRaw - 交班公里数
   * @returns {{distance: number, isNegative: boolean, hasRange: boolean}} 计算结果
   */
  function calcRangeDistance(startRaw, endRaw) {
    const start = parseOptionalNumber(startRaw);
    const end = parseOptionalNumber(endRaw);
    if (start === null || end === null) {
      return { distance: 0, isNegative: false, hasRange: false };
    }
    const diff = App.Utils.roundMoney(end - start);
    if (diff < 0) {
      return { distance: 0, isNegative: true, hasRange: true };
    }
    return { distance: diff, isNegative: false, hasRange: true };
  }

  /**
   * 从新旧结构记录中统一提取全部车辆里程列表（自动合并旧版 mobileVehicles / mobileKmList 并标注 teamType）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, teamType: "patrol"|"mobile", name: string, startKm: string, endKm: string, directKm?: string}>} 统一车辆列表
   */
  function normalizeVehicles(rec) {
    if (!rec || typeof rec !== "object") {
      return [];
    }

    const result = [];
    if (Array.isArray(rec.vehicles)) {
      rec.vehicles.forEach(function (v) {
        if (!v || typeof v !== "object") {
          return;
        }
        result.push({
          id: typeof v.id === "string" && v.id ? v.id : App.Utils.generateId("veh"),
          teamType: v.teamType === "mobile" ? "mobile" : "patrol",
          name: typeof v.name === "string" ? v.name.trim() : "",
          startKm: v.startKm !== undefined && v.startKm !== null ? String(v.startKm).trim() : "",
          endKm: v.endKm !== undefined && v.endKm !== null ? String(v.endKm).trim() : "",
          directKm: v.directKm !== undefined && v.directKm !== null ? String(v.directKm).trim() : ""
        });
      });
    } else {
      const baseStart = rec.baseStartKm !== undefined && rec.baseStartKm !== null ? String(rec.baseStartKm).trim() : String(rec.mainStartKm || "").trim();
      const baseEnd = rec.baseEndKm !== undefined && rec.baseEndKm !== null ? String(rec.baseEndKm).trim() : String(rec.mainEndKm || "").trim();
      if (baseStart || baseEnd) {
        result.push({
          id: App.Utils.generateId("veh"),
          teamType: "patrol",
          name: "主巡查车",
          startKm: baseStart,
          endKm: baseEnd,
          directKm: ""
        });
      }
    }

    // 兼容上一版拆分的 mobileVehicles / mobileKmList，合并为 teamType = "mobile"
    const legacyMobile = normalizeMobileVehicles(rec);
    legacyMobile.forEach(function (mv) {
      result.push(Object.assign({}, mv, { teamType: "mobile" }));
    });

    return result;
  }

  /**
   * 仅提取旧结构中独立存放的机动班车辆列表（用于历史数据向后兼容合并）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, teamType: "mobile", name: string, startKm: string, endKm: string, directKm?: string}>} 旧版机动班车辆列表
   */
  function normalizeMobileVehicles(rec) {
    if (!rec || typeof rec !== "object") {
      return [];
    }

    if (Array.isArray(rec.mobileVehicles)) {
      return rec.mobileVehicles
        .filter(function (v) {
          return Boolean(v) && typeof v === "object";
        })
        .map(function (v) {
          return {
            id: typeof v.id === "string" && v.id ? v.id : App.Utils.generateId("mveh"),
            teamType: "mobile",
            name: typeof v.name === "string" ? v.name.trim() : "",
            startKm: v.startKm !== undefined && v.startKm !== null ? String(v.startKm).trim() : "",
            endKm: v.endKm !== undefined && v.endKm !== null ? String(v.endKm).trim() : "",
            directKm: v.directKm !== undefined && v.directKm !== null ? String(v.directKm).trim() : ""
          };
        });
    }

    // 兼容旧版仅填直接公里数的 mobileKmList
    const legacy = [];
    if (Array.isArray(rec.mobileKmList)) {
      rec.mobileKmList.forEach(function (m, idx) {
        const val = parseOptionalNumber(m && m.km);
        if (val !== null && val > 0) {
          legacy.push({
            id: (m && m.id) || App.Utils.generateId("mveh"),
            teamType: "mobile",
            name: "机动班" + (idx + 1),
            startKm: "",
            endKm: "",
            directKm: formatKm(val)
          });
        }
      });
    }
    return legacy;
  }

  /**
   * 计算单组车辆列表的行驶里程明细与小计。
   * @param {Array<object>} list - 车辆列表
   * @returns {{entries: Array<object>, subtotal: number, hasNegative: boolean}} 分组里程统计
   */
  function calcVehicleGroupMileage(list) {
    let subtotal = 0;
    let hasNegative = false;
    const entries = (list || []).map(function (v) {
      const isMobile = v && v.teamType === "mobile";
      if (isMobile) {
        const direct = parseOptionalNumber(v.directKm);
        if (direct !== null) {
          const dist = App.Utils.roundMoney(direct);
          subtotal = App.Utils.roundMoney(subtotal + dist);
          return {
            vehicle: v,
            distance: dist,
            isNegative: false,
            hasRange: false
          };
        }
      }
      const range = calcRangeDistance(v.startKm, v.endKm);
      let distance = range.distance;
      if (!range.hasRange && v.directKm) {
        const directFallback = parseOptionalNumber(v.directKm);
        if (directFallback !== null) {
          distance = App.Utils.roundMoney(directFallback);
        }
      }
      if (range.isNegative) {
        hasNegative = true;
      }
      subtotal = App.Utils.roundMoney(subtotal + distance);
      return {
        vehicle: v,
        distance: distance,
        isNegative: range.isNegative,
        hasRange: range.hasRange
      };
    });
    return {
      entries: entries,
      subtotal: subtotal,
      hasNegative: hasNegative
    };
  }

  /**
   * 汇总巡查班小计、机动班小计及本班总行驶里程。
   * @param {object} rec - 草稿或历史记录
   * @returns {{entries: Array<object>, mobileEntries: Array<object>, dutyTotal: number, mobileTotal: number, hasNegative: boolean, total: number}} 汇总结果
   */
  function calculateMileageSummary(rec) {
    const all = normalizeVehicles(rec);
    const patrolList = all.filter(function (v) {
      return v.teamType !== "mobile";
    });
    const mobileList = all.filter(function (v) {
      return v.teamType === "mobile";
    });
    const dutyGroup = calcVehicleGroupMileage(patrolList);
    const mobileGroup = calcVehicleGroupMileage(mobileList);
    return {
      entries: dutyGroup.entries,
      mobileEntries: mobileGroup.entries,
      dutyTotal: dutyGroup.subtotal,
      mobileTotal: mobileGroup.subtotal,
      hasNegative: dutyGroup.hasNegative || mobileGroup.hasNegative,
      total: App.Utils.roundMoney(dutyGroup.subtotal + mobileGroup.subtotal)
    };
  }

  /**
   * 判断草稿是否包含用户已填写的实质内容（用于显示“草稿已实时暂存”徽标）。
   * @param {object} d - 草稿对象
   * @returns {boolean} 是否有实质内容
   */
  function hasDraftContent(d) {
    if (!d || typeof d !== "object") {
      return false;
    }
    if (d.editingId || (Number(d.mobilePeople) || 0) > 0) {
      return true;
    }
    if (
      Array.isArray(d.vehicles) &&
      d.vehicles.some(function (v) {
        return (
          v &&
          (String(v.name || "").trim() !== "" ||
            String(v.startKm || "").trim() !== "" ||
            String(v.endKm || "").trim() !== "" ||
            String(v.directKm || "").trim() !== "")
        );
      })
    ) {
      return true;
    }
    if (
      Array.isArray(d.mobileVehicles) &&
      d.mobileVehicles.some(function (v) {
        return (
          v &&
          (String(v.name || "").trim() !== "" ||
            String(v.startKm || "").trim() !== "" ||
            String(v.endKm || "").trim() !== "" ||
            String(v.directKm || "").trim() !== "")
        );
      })
    ) {
      return true;
    }
    if (Array.isArray(d.obstacleHits) && d.obstacleHits.length > 0) {
      return true;
    }
    if (String(d.handoverNote || "").trim() !== "") {
      return true;
    }
    const ds = normalizeDailySummary(d);
    return (
      ds.facilityDefects > 0 ||
      ds.constructionChecked > 0 ||
      ds.constructionCorrected > 0 ||
      ds.roadObstacles > 0 ||
      countNonZeroExtraStats(ds) > 0
    );
  }

  /**
   * 进入“通讯稿灵感”子视图并同步右下角悬浮按钮状态。
   * @returns {void}
   */
  function openNewsIdeasView() {
    showNewsIdeas = true;
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 退出“通讯稿灵感”子视图返回当班情况。
   * @returns {void}
   */
  function closeNewsIdeasView() {
    showNewsIdeas = false;
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 打开“新建当班情况”快捷弹窗，选择日期与班次后初始化空白表单。
   * @returns {void}
   */
  function openNewShiftModal() {
    const form = document.createElement("div");

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.className = "form-control";
    dateInput.value = App.Utils.formatDateOnly(new Date());

    const shiftSelect = document.createElement("select");
    shiftSelect.className = "form-control";
    SHIFTS.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = s.key;
      opt.textContent = s.name + "（" + s.timeRange + "）";
      shiftSelect.appendChild(opt);
    });
    shiftSelect.value = inferDefaultShiftKey();

    form.appendChild(App.UI.createFormGroup("当班日期", dateInput));
    form.appendChild(App.UI.createFormGroup("选择班次", shiftSelect));

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "确认后将新建一份空白当班情况草稿（覆盖当前未保存草稿），并定位到填写区顶部。";
    form.appendChild(tip);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "开始新建";

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "新建当班情况",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      draft = createDraft(shiftSelect.value);
      draft.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      persistDraft();
      activeSubTab = "shift";
      showNewsIdeas = false;
      close();
      App.renderCurrentTab();
      global.scrollTo(0, 0);
      App.UI.showToast("已新建空白当班情况", "success");
    });
  }

  /**
   * 返回当前当班情况视图下右下角悬浮 + 按钮的标签与点击行为。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    if (showNewsIdeas) {
      return {
        label: "新增灵感",
        action: function () {
          if (App.Modules && App.Modules["news-ideas"]) {
            App.Modules["news-ideas"].openIdeaModal(null);
          }
        }
      };
    }
    if (activeSubTab === "patrolChecks") {
      if (App.Modules && App.Modules["patrol-checks"] && App.Modules["patrol-checks"].getFabConfig) {
        return App.Modules["patrol-checks"].getFabConfig();
      }
    }
    if (activeSubTab === "compensation") {
      return {
        label: "新增赔补偿项目行",
        action: function () {
          if (App.Modules && App.Modules.compensation && App.Modules.compensation.addEmptyItem) {
            App.Modules.compensation.addEmptyItem();
          }
        }
      };
    }
    return {
      label: "新建当班情况",
      action: openNewShiftModal
    };
  }

  /**
   * 按日期与创建时间倒序排列当班情况历史记录。
   * @param {Array<object>} logs - 历史记录数组
   * @returns {Array<object>} 排序后的新数组
   */
  function getSortedLogs(logs) {
    return (logs || []).slice().sort(function (a, b) {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) {
        return db.localeCompare(da);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  /**
   * 按当前时间推测默认班次（提前 30 分钟切换，贴合交接班前提前进入工作台习惯）：
   * - 07:30–15:29：早班
   * - 15:30–23:29：中班
   * - 23:30–次日 07:29：晚班
   * @returns {"morning"|"middle"|"night"} 推荐班次键
   */
  function inferDefaultShiftKey() {
    const now = new Date();
    const totalMin = now.getHours() * 60 + now.getMinutes();
    if (totalMin >= 7 * 60 + 30 && totalMin < 15 * 60 + 30) {
      return "morning";
    }
    if (totalMin >= 15 * 60 + 30 && totalMin < 23 * 60 + 30) {
      return "middle";
    }
    return "night";
  }

  /**
   * 获取当前时间的“HH:mm”字符串，供撞障碍物记录默认时间使用。
   * @returns {string} 时:分
   */
  function getCurrentTimeHHmm() {
    const now = new Date();
    return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  }

  const DEFAULT_OBSTACLE_HANDLING = "车辆已自行前往高速交警二大队处理";
  const OBSTACLE_VEHICLE_TYPES = ["小型轿车", "小型普通客车", "中型/大型货车", "其他车型"];

  /**
   * 将 "HH:mm" 时间格式转为中文公文格式 "HH时mm分"（如 "21:05" -> "21时05分"）。
   * @param {string} hhmm - 时间文本
   * @returns {string} 格式化时间
   */
  function formatTimeCN(hhmm) {
    const m = String(hhmm || "").trim().match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
    if (!m) {
      return String(hhmm || "").trim();
    }
    return String(m[1]).padStart(2, "0") + "时" + String(m[2]).padStart(2, "0") + "分";
  }

  /**
   * 生成车辆撞障碍物标准记录话术。
   * @param {object} hit - 撞障碍物记录对象
   * @param {number} [seq=1] - 序号（从 1 开始）
   * @returns {string} 标准话术纯文本
   */
  function buildObstacleScript(hit, seq) {
    const idx = typeof seq === "number" && seq > 0 ? seq : 1;
    const reportTime = formatTimeCN(hit.reportTime || hit.time || getCurrentTimeHHmm());
    const incidentTime = formatTimeCN(hit.incidentTime || hit.time || "");
    const plate = String(hit.plate || "").trim().toUpperCase();
    const vType = String(hit.vehicleType || "小型轿车").trim();
    const dir = String(hit.direction || "广西方向").trim();
    const stake = String(hit.stake || "").trim();
    const obstacle = String(hit.obstacle || "路面障碍物").trim() || "路面障碍物";
    const handling = String(hit.handling || DEFAULT_OBSTACLE_HANDLING).trim() || DEFAULT_OBSTACLE_HANDLING;
    return (
      "（" +
      idx +
      "）" +
      reportTime +
      "接监控中心来电，" +
      incidentTime +
      plate +
      vType +
      "行驶至" +
      dir +
      stake +
      "路段，因撞" +
      obstacle +
      "导致车辆损坏，" +
      handling +
      "，当班人员做好记录。"
    );
  }

  /**
   * 自动计算本班施工“纠正违规（次）”联动数：
   * 统计本班「施工检查」中标记为问题整改（待整改/有本班整改记录）或已归档整改通知书 PDF 的记录数。
   * @param {string} dateStr - 当班日期 YYYY-MM-DD
   * @param {string} shiftKey - 当班班次
   * @returns {number} 自动统计次数
   */
  function computeLinkedConstructionCorrected(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    if (!data || !Array.isArray(data.constructionSites)) {
      return 0;
    }
    let count = 0;
    data.constructionSites.forEach(function (site) {
      if (!site || typeof site !== "object") return;
      const logs = Array.isArray(site.rectifyLogs) ? site.rectifyLogs : [];
      logs.forEach(function (r) {
        if (r && r.shiftDate === dateStr && (!r.shiftKey || r.shiftKey === shiftKey)) {
          count += 1;
        }
      });
      const pdfs = Array.isArray(site.rectifyPdfs) ? site.rectifyPdfs : [];
      const shortDate = String(dateStr || "").slice(5); // MM-DD
      pdfs.forEach(function (pm) {
        if (pm && pm.createdAt && shortDate && String(pm.createdAt).indexOf(shortDate) === 0) {
          count += 1;
        }
      });
    });
    return count;
  }

  /**
   * 自动计算本班「清障（次）」联动数：
   * 扫描本班「事件跟踪」中描述/备注/自动标签包含“清障”“拖车”“拯救”的记录数。
   * @param {string} dateStr - 当班日期 YYYY-MM-DD
   * @returns {number} 自动统计次数
   */
  function computeLinkedClearanceCount(dateStr) {
    const data = App.getData ? App.getData() : null;
    if (!data || !Array.isArray(data.issues)) {
      return 0;
    }
    const kwRe = /清障|拖车|拯救/;
    let count = 0;
    data.issues.forEach(function (iss) {
      if (!iss || typeof iss !== "object") return;
      const createdDate = iss.createdAt ? App.Utils.formatDateOnly(new Date(iss.createdAt)) : "";
      if (createdDate !== dateStr) return;
      const hay = [
        iss.description,
        iss.note,
        Array.isArray(iss.autoTags) ? iss.autoTags.join(" ") : "",
        Array.isArray(iss.eventTypes) ? iss.eventTypes.join(" ") : ""
      ].join(" ");
      if (kwRe.test(hay)) {
        count += 1;
      }
    });
    return count;
  }

  /**
   * 清洗并规范化当班“车辆撞障碍物记录”数组，兼容旧历史数据与损坏条目。
   * @param {unknown} rawList - 原始列表
   * @returns {Array<object>} 规范化数组
   */
  function normalizeObstacleHits(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    return rawList
      .filter(function (item) {
        return Boolean(item) && typeof item === "object";
      })
      .map(function (item) {
        const legacyTime = String(item.time || "").trim();
        return {
          id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("obs"),
          plate: String(item.plate || "").trim().toUpperCase(),
          time: legacyTime,
          reportTime: String(item.reportTime || legacyTime || "").trim(),
          incidentTime: String(item.incidentTime || legacyTime || "").trim(),
          vehicleType: String(item.vehicleType || "小型轿车").trim(),
          direction: String(item.direction || "广西方向").trim(),
          stake: String(item.stake || "").trim(),
          obstacle: String(item.obstacle || "路面障碍物").trim(),
          handling: String(item.handling || DEFAULT_OBSTACLE_HANDLING).trim(),
          note: String(item.note || "").trim(),
          imageIds: App.ImageStore
            ? App.ImageStore.normalizeImageIds(item.imageIds)
            : Array.isArray(item.imageIds)
              ? item.imageIds.slice()
              : []
        };
      })
      .filter(function (item) {
        return item.plate !== "";
      });
  }

  /**
   * 将当班撞障碍物记录格式化为单行汇总文案。
   * @param {Array<object>} hits - 撞障碍物记录列表
   * @returns {string} 汇总文本
   */
  function formatObstacleSummary(hits) {
    const list = normalizeObstacleHits(hits);
    if (list.length === 0) {
      return "撞障碍物：0起";
    }
    const details = list.map(function (item) {
      const parts = [item.plate, item.time, item.stake, item.obstacle].filter(Boolean);
      if (item.note) {
        parts.push("备注：" + item.note);
      }
      return parts.join("，");
    });
    return "撞障碍物：" + list.length + "起（" + details.join("；") + "）";
  }

  /**
   * 创建全新的当班情况表单草稿（默认提供 1 条空白当班车辆行，机动班车辆按需添加）。
   * @param {string} [preferredShift] - 保持的班次键
   * @returns {object} 表单草稿对象
   */
  const DEFAULT_RUSH_ROAD_STATUS = "沿途路况正常，收费站已落实入口拒超工作";
  const DEFAULT_RUSH_WEIGHT_STATUS = "现场无称重数据，未造成设施设备损坏";
  const DEFAULT_RUSH_FOLLOW = "已报高速交警及执法局，当班人员做好记录并在现场协助开展入口拒超工作";

  /**
   * 规范化冲卡车处置记录数组，兼容旧历史数据无该字段。
   * @param {unknown} rawList - 原始列表
   * @returns {Array<object>} 规范化数组
   */
  function normalizeRushGateLogs(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    return rawList
      .filter(function (item) {
        return Boolean(item) && typeof item === "object";
      })
      .map(function (item) {
        return {
          id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("rush"),
          reportTime: String(item.reportTime || "").trim(),
          startDir: String(item.startDir || "广西方向").trim(),
          startStake: String(item.startStake || "").trim(),
          tollStation: String(item.tollStation || "").trim(),
          arriveTime: String(item.arriveTime || "").trim(),
          verifyTime: String(item.verifyTime || "").trim(),
          vehicleDesc: String(item.vehicleDesc || "").trim(),
          lane: String(item.lane || "").trim(),
          roadStatus: String(item.roadStatus || DEFAULT_RUSH_ROAD_STATUS).trim(),
          weightStatus: String(item.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS).trim(),
          reportFollow: String(item.reportFollow || DEFAULT_RUSH_FOLLOW).trim(),
          createdAt: item.createdAt || Date.now()
        };
      });
  }

  /**
   * 生成冲卡车处置标准话术。
   * @param {object} rec - 冲卡车处置记录
   * @returns {string} 标准话术纯文本
   */
  function buildRushGateScript(rec) {
    const r = rec || {};
    const reportTime = formatTimeCN(r.reportTime || getCurrentTimeHHmm());
    const station = String(r.tollStation || "收费站").trim() || "收费站";
    const startDir = String(r.startDir || "广西方向").trim();
    const startStake = String(r.startStake || "").trim();
    const arriveTime = formatTimeCN(r.arriveTime || "");
    const roadStatus = String(r.roadStatus || DEFAULT_RUSH_ROAD_STATUS).trim() || DEFAULT_RUSH_ROAD_STATUS;
    const verifyTime = formatTimeCN(r.verifyTime || "");
    const vehDesc = String(r.vehicleDesc || "冲卡车辆").trim() || "冲卡车辆";
    const lane = String(r.lane || "").trim();
    const weightStatus = String(r.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS).trim() || DEFAULT_RUSH_WEIGHT_STATUS;
    const follow = String(r.reportFollow || DEFAULT_RUSH_FOLLOW).trim() || DEFAULT_RUSH_FOLLOW;

    return (
      reportTime +
      "接监控中心来电，" +
      station +
      "有车辆强行冲卡上高速，当班人员接报后立即从" +
      startDir +
      startStake +
      "出发前往现场处理。" +
      arriveTime +
      "到达" +
      station +
      "，" +
      roadStatus +
      "。" +
      verifyTime +
      "经现场了解，" +
      vehDesc +
      "在" +
      station +
      lane +
      "强行冲卡上高速，" +
      weightStatus +
      "，" +
      follow +
      "。"
    );
  }

  /**
   * 打开「冲卡车速记与标准话术生成」弹窗。
   * @param {object} targetDraft - 当前当班草稿
   * @param {object | null} [existing=null] - 编辑时传入原记录
   * @param {number} [editIndex=-1] - 编辑索引
   * @returns {void}
   */
  function openRushGateModal(targetDraft, existing, editIndex) {
    const isEdit = Boolean(existing) && typeof editIndex === "number" && editIndex >= 0;
    const form = document.createElement("div");
    const nowHHmm = getCurrentTimeHHmm();

    const reportTimeInput = document.createElement("input");
    reportTimeInput.type = "time";
    reportTimeInput.className = "form-control";
    reportTimeInput.value = isEdit ? existing.reportTime || nowHHmm : nowHHmm;

    const arriveTimeInput = document.createElement("input");
    arriveTimeInput.type = "time";
    arriveTimeInput.className = "form-control";
    arriveTimeInput.value = isEdit ? existing.arriveTime || nowHHmm : nowHHmm;

    const verifyTimeInput = document.createElement("input");
    verifyTimeInput.type = "time";
    verifyTimeInput.className = "form-control";
    verifyTimeInput.value = isEdit ? existing.verifyTime || nowHHmm : nowHHmm;

    const timeRow = document.createElement("div");
    timeRow.className = "form-row-2";
    timeRow.appendChild(App.UI.createFormGroup("接报时间", reportTimeInput));
    timeRow.appendChild(App.UI.createFormGroup("到达时间", arriveTimeInput));
    form.appendChild(timeRow);
    form.appendChild(App.UI.createFormGroup("核实时间", verifyTimeInput));

    // 出发方向 + 出发桩号
    let selectedDir = isEdit && existing.startDir ? existing.startDir : "广西方向";
    const dirRow = document.createElement("div");
    dirRow.className = "comp-mode-switch";
    function renderDirs() {
      dirRow.textContent = "";
      ["广西方向", "广州方向"].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (selectedDir === d ? " is-active" : "");
        b.textContent = d;
        b.addEventListener("click", function () {
          selectedDir = d;
          renderDirs();
          refreshPreview();
        });
        dirRow.appendChild(b);
      });
    }
    renderDirs();

    const startStakeInput = document.createElement("input");
    startStakeInput.type = "text";
    startStakeInput.className = "form-control";
    startStakeInput.placeholder = "如：K2671+000";
    startStakeInput.value = isEdit ? existing.startStake || "" : "";

    const startRow = document.createElement("div");
    startRow.className = "form-row-2";
    startRow.appendChild(App.UI.createFormGroup("出发方向", dirRow));
    startRow.appendChild(App.UI.createFormGroup("出发桩号", startStakeInput));
    form.appendChild(startRow);

    // 收费站（支持快捷点选常用站）+ 冲卡车道
    const stationInput = document.createElement("input");
    stationInput.type = "text";
    stationInput.className = "form-control";
    stationInput.placeholder = "如：唐家站";
    stationInput.value = isEdit ? existing.tollStation || "" : "";

    const laneInput = document.createElement("input");
    laneInput.type = "text";
    laneInput.className = "form-control";
    laneInput.placeholder = "如：82车道";
    laneInput.value = isEdit ? existing.lane || "" : "";

    const stRow = document.createElement("div");
    stRow.className = "form-row-2";
    stRow.appendChild(App.UI.createFormGroup("收费站名称", stationInput, { required: true }));
    stRow.appendChild(App.UI.createFormGroup("冲卡车道", laneInput));
    form.appendChild(stRow);

    // 从「重点管控桩号段」读取辖区常用站供快捷点选
    const pcMod = App.Modules && App.Modules["patrol-checks"];
    const stationNames = (pcMod && pcMod.loadKeyStakes ? pcMod.loadKeyStakes() : [])
      .filter(function (k) { return k && /站$/.test(String(k.name || "")); })
      .map(function (k) { return k.name; });
    if (stationNames.length > 0) {
      const chipBox = document.createElement("div");
      chipBox.className = "quick-tags-box";
      stationNames.forEach(function (nm) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quick-tag-btn";
        b.textContent = nm;
        b.addEventListener("click", function () {
          stationInput.value = nm;
          refreshPreview();
        });
        chipBox.appendChild(b);
      });
      form.appendChild(chipBox);
    }

    const vehDescInput = document.createElement("input");
    vehDescInput.type = "text";
    vehDescInput.className = "form-control";
    vehDescInput.placeholder = "如：两辆无牌半挂牵引车";
    vehDescInput.value = isEdit ? existing.vehicleDesc || "" : "";
    form.appendChild(App.UI.createFormGroup("车辆描述", vehDescInput, { required: true }));

    const roadStatusInput = document.createElement("textarea");
    roadStatusInput.className = "form-control";
    roadStatusInput.rows = 2;
    roadStatusInput.value = isEdit ? existing.roadStatus || DEFAULT_RUSH_ROAD_STATUS : DEFAULT_RUSH_ROAD_STATUS;
    form.appendChild(App.UI.createFormGroup("路况与处置状态", roadStatusInput));

    const weightStatusInput = document.createElement("textarea");
    weightStatusInput.className = "form-control";
    weightStatusInput.rows = 2;
    weightStatusInput.value = isEdit ? existing.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS : DEFAULT_RUSH_WEIGHT_STATUS;
    form.appendChild(App.UI.createFormGroup("称重与设施情况", weightStatusInput));

    const followInput = document.createElement("textarea");
    followInput.className = "form-control";
    followInput.rows = 2;
    followInput.value = isEdit ? existing.reportFollow || DEFAULT_RUSH_FOLLOW : DEFAULT_RUSH_FOLLOW;
    form.appendChild(App.UI.createFormGroup("上报与后续", followInput));

    const previewBox = document.createElement("div");
    previewBox.className = "obs-script-preview";
    form.appendChild(App.UI.createFormGroup("标准话术实时预览", previewBox));

    function collectObj() {
      return {
        id: isEdit ? existing.id : App.Utils.generateId("rush"),
        reportTime: reportTimeInput.value || nowHHmm,
        startDir: selectedDir,
        startStake: startStakeInput.value.trim(),
        tollStation: stationInput.value.trim(),
        arriveTime: arriveTimeInput.value || nowHHmm,
        verifyTime: verifyTimeInput.value || nowHHmm,
        vehicleDesc: vehDescInput.value.trim(),
        lane: laneInput.value.trim(),
        roadStatus: roadStatusInput.value.trim() || DEFAULT_RUSH_ROAD_STATUS,
        weightStatus: weightStatusInput.value.trim() || DEFAULT_RUSH_WEIGHT_STATUS,
        reportFollow: followInput.value.trim() || DEFAULT_RUSH_FOLLOW,
        createdAt: isEdit ? existing.createdAt || Date.now() : Date.now()
      };
    }

    function refreshPreview() {
      previewBox.textContent = buildRushGateScript(collectObj());
    }

    [
      reportTimeInput,
      arriveTimeInput,
      verifyTimeInput,
      startStakeInput,
      stationInput,
      laneInput,
      vehDescInput,
      roadStatusInput,
      weightStatusInput,
      followInput
    ].forEach(function (el) {
      el.addEventListener("input", refreshPreview);
      el.addEventListener("change", refreshPreview);
    });
    refreshPreview();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const copyOnlyBtn = document.createElement("button");
    copyOnlyBtn.type = "button";
    copyOnlyBtn.className = "btn btn-secondary";
    copyOnlyBtn.textContent = "复制话术";

    const copyAndAddBtn = document.createElement("button");
    copyAndAddBtn.type = "button";
    copyAndAddBtn.className = "btn btn-primary";
    copyAndAddBtn.textContent = isEdit ? "保存并复制话术" : "复制并记入冲卡 +1";

    footer.appendChild(cancelBtn);
    footer.appendChild(copyOnlyBtn);
    footer.appendChild(copyAndAddBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑冲卡车处置记录" : "冲卡车处置速记",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    copyOnlyBtn.addEventListener("click", function () {
      const txt = buildRushGateScript(collectObj());
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制冲卡车处置话术" : "复制失败", ok ? "success" : "error");
      });
    });

    copyAndAddBtn.addEventListener("click", function () {
      const rec = collectObj();
      if (!rec.tollStation) {
        App.UI.showToast("请填写收费站名称", "warning");
        stationInput.focus();
        return;
      }
      if (!rec.vehicleDesc) {
        App.UI.showToast("请填写车辆描述", "warning");
        vehDescInput.focus();
        return;
      }
      if (!Array.isArray(targetDraft.rushGateLogs)) {
        targetDraft.rushGateLogs = [];
      }
      if (isEdit) {
        targetDraft.rushGateLogs[editIndex] = rec;
      } else {
        targetDraft.rushGateLogs.push(rec);
        targetDraft.dailySummary.rushGateCount = sanitizeCount(targetDraft.dailySummary.rushGateCount, false) + 1;
      }
      persistDraft();
      const txt = buildRushGateScript(rec);
      close();
      App.renderCurrentTab();
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(
          isEdit
            ? ok ? "已保存并复制话术" : "已保存修改"
            : ok ? "已保存并记入冲卡 +1，话术已复制" : "已保存并记入冲卡 +1",
          "success"
        );
      });
    });
  }

  function createDraft(preferredShift) {
    return {
      editingId: null,
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: preferredShift || inferDefaultShiftKey(),
      crewName: loadLastCrewName(),
      shiftLocked: false,
      vehicles: [createVehicleEntry("", "patrol")],
      mobilePeople: 0,
      dailySummary: createEmptyDailySummary(),
      obstacleHits: [],
      rushGateLogs: [],
      handoverNote: ""
    };
  }

  const LAST_CREW_KEY = "luzheng_last_crew_name_v1";
  let historyLedgerExpanded = false;
  let histRangePreset = "month"; // "month" | "lastMonth" | "all" | "custom"
  let histCustomStart = "";
  let histCustomEnd = "";
  let histCrewFilter = "ALL";
  let histShiftFilter = "ALL";

  function loadLastCrewName() {
    try {
      return String(global.localStorage.getItem(LAST_CREW_KEY) || "A班").trim() || "A班";
    } catch (_) {
      return "A班";
    }
  }

  function saveLastCrewName(name) {
    try {
      global.localStorage.setItem(LAST_CREW_KEY, String(name || "").trim());
    } catch (_) {
      // 忽略异常
    }
  }

  function getCrewPresets() {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const list = cfg && Array.isArray(cfg.crewPresets) ? cfg.crewPresets.filter(Boolean) : [];
    return list.length > 0 ? list : ["A班", "B班", "C班"];
  }

  function saveCrewPresets(nextList) {
    if (!App.Storage || typeof App.Storage.loadSquadSettings !== "function") {
      return;
    }
    const cfg = App.Storage.loadSquadSettings();
    cfg.crewPresets = Array.isArray(nextList)
      ? nextList.map(function (s) { return String(s || "").trim(); }).filter(Boolean)
      : ["A班", "B班", "C班"];
    App.Storage.saveSquadSettings(cfg);
  }

  function getNextShiftKey(shiftKey) {
    if (shiftKey === "morning") return "middle";
    if (shiftKey === "middle") return "night";
    return "morning";
  }

  function getShiftServiceAreaCount(dateStr, shiftKey) {
    const data = App.getData ? App.getData() : null;
    const logs = data && Array.isArray(data.serviceAreaLogs) ? data.serviceAreaLogs : [];
    return logs.filter(function (l) {
      return l && l.shiftDate === dateStr && l.shiftKey === shiftKey;
    }).length;
  }

  /**
   * 按「中队名称 + 当前班次」自动计算新系统填报中的「检查服务区」次数（不在界面外露，仅用于复制填报清单与归档）：
   * - 早班：二中队默认 8 次（双边各 4 次）；其他中队/默认 4 次（一边 2 次，共 4 次）
   * - 中班 / 晚班：默认 2 次（一边 1 次，共 2 次）
   * 若本班服务区模块实际记录次数高于默认值，取较大值。
   * @param {string} dateStr - 当班日期
   * @param {string} shiftKey - 班次键 morning / middle / night
   * @returns {number} 检查服务区次数
   */
  function getAutoServiceAreaChecks(dateStr, shiftKey) {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const squadName = cfg && cfg.squadName ? String(cfg.squadName) : "";
    let defVal = 2;
    if (shiftKey === "morning") {
      defVal = squadName.indexOf("二中队") !== -1 ? 8 : 4;
    }
    const logged = getShiftServiceAreaCount(dateStr, shiftKey);
    return Math.max(defVal, logged);
  }

  /**
   * 按新系统 23 项（3 列网格）顺序生成极简「复制填报清单」文本：
   * - 每日事件固定为 0（界面隐藏）
   * - 检查服务区由 getAutoServiceAreaChecks() 自动计算（界面隐藏）
   */
  function buildNewSystemChecklistText(rec) {
    const dateStr = (rec && rec.date) || App.Utils.formatDateOnly(new Date());
    const shiftKey = (rec && rec.shiftKey) || "morning";
    const ds = normalizeDailySummary(rec);
    const linkedComp = getLinkedCompensationTotals(dateStr, shiftKey, ds);
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    const linkedCorrected = computeLinkedConstructionCorrected(dateStr, shiftKey);
    const rectNotices = Math.max(sanitizeCount(ds.constructionCorrected, false), linkedCorrected);
    const saChecks = getAutoServiceAreaChecks(dateStr, shiftKey);

    const pairs = [
      ["每日事件", 0],
      ["事故(宗)", effAcc.total],
      ["帮助救障车(次)", sanitizeCount(ds.brokenVehicleHelped, false)],
      ["检查服务区", saChecks],
      ["检查桥涵(次)", sanitizeCount(ds.bridgeChecks, false)],
      ["劝离路肩停放车辆", sanitizeCount(ds.shoulderVehicleRemoved, false)],
      ["劝离行人(人/次)", sanitizeCount(ds.pedestriansRemoved, false) + "/" + sanitizeCount(ds.pedestriansRemovedTimes, false)],
      ["开施工整改通知书", rectNotices],
      ["恢复中央活动栏杆", sanitizeCount(ds.medianBarrierRestored, false)],
      ["分流", sanitizeCount(ds.diversionCount, false)],
      ["清理桥下杂物", sanitizeCount(ds.bridgeDebrisCleared, false)],
      ["开停工整改通知书", sanitizeCount(ds.stopWorkNotices, false)],
      ["查处违章建筑", sanitizeCount(ds.illegalBuildChecked, false)],
      ["拆除违章建筑", sanitizeCount(ds.illegalBuildRemoved, false)],
      ["查处违章设置广告", sanitizeCount(ds.illegalAdChecked, false)],
      ["拆除违章广告", sanitizeCount(ds.illegalAdRemoved, false)],
      ["其他违章行为", sanitizeCount(ds.otherViolations, false)],
      ["组织宣传", sanitizeCount(ds.publicityEvents, false)],
      ["收回交通设施", sanitizeCount(ds.facilitiesRecovered, false)],
      ["保险案件宗数", sanitizeCount(ds.insuranceCases, false)],
      ["发送服务区整改通知", sanitizeCount(ds.serviceAreaNotices, false)],
      ["发送拯救整改通知", sanitizeCount(ds.rescueNotices, false)],
      ["路产赔补偿(宗/元)", linkedComp.cases + "/" + App.Utils.formatMoney(linkedComp.amount)]
    ];

    const lines = [];
    for (let i = 0; i < pairs.length; i += 3) {
      const chunk = pairs.slice(i, i + 3).map(function (p) {
        return p[0] + "：" + p[1];
      });
      lines.push(chunk.join(" | "));
    }
    return lines.join("\n");
  }

  function buildShiftHistoryStats23(rec, ds, linkedComp, totalKm) {
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    const effLegal = getEffectiveLegalDocs(ds, linkedComp.cases);
    const saCount = getAutoServiceAreaChecks(rec.date, rec.shiftKey);
    return {
      巡查总里程km: Number(totalKm) || 0,
      机动班人数: sanitizeCount(rec.mobilePeople, false),
      每日事件: 0,
      检查服务区: saCount,
      报修缺陷处数: sanitizeCount(ds.facilityDefects, false),
      检查施工点个: sanitizeCount(ds.constructionChecked, false),
      纠正施工违规次: sanitizeCount(ds.constructionCorrected, false),
      处理路面障碍物处: sanitizeCount(ds.roadObstacles, false),
      撞障碍物记录起: normalizeObstacleHits(rec.obstacleHits).length,
      冲卡车处置次: sanitizeCount(ds.rushGateCount, false),
      冲卡车记录起: normalizeRushGateLogs(rec.rushGateLogs).length,
      交通事故宗: effAcc.total,
      涉及路产损害宗: effAcc.roadDamage,
      路产赔补偿宗: linkedComp.cases,
      路产赔补偿元: App.Utils.roundMoney ? App.Utils.roundMoney(linkedComp.amount) : Number(linkedComp.amount) || 0,
      保险理赔宗: sanitizeCount(ds.insuranceCases, false),
      保险理赔元: App.Utils.roundMoney ? App.Utils.roundMoney(ds.insuranceAmount) : Number(ds.insuranceAmount) || 0,
      发现违法行为宗: sanitizeCount(ds.illegalFound, false),
      纠正违法行为宗: sanitizeCount(ds.illegalCorrected, false),
      帮助故障车辆: sanitizeCount(ds.brokenVehicleHelped, false),
      告知执法局处理宗: sanitizeCount(ds.enforcementNotified, false),
      发出法律文书份: effLegal,
      劝离行人次: sanitizeCount(ds.pedestriansRemoved, false),
      恢复中央活动栏杆处: sanitizeCount(ds.medianBarrierRestored, false),
      分流次数次: sanitizeCount(ds.diversionCount, false)
    };
  }

  function formatHistoryChecklistText(h) {
    const shiftMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
    const st = h.stats23 || {};
    const lines = [
      "【班次归档填报清单】",
      "日期：" + (h.date || "") + " ｜ 班次：" + shiftMeta.name + " ｜ 班组/记录人：" + (h.crewName || "未填"),
      "归档时间：" + (h.archivedAt ? h.archivedAt.slice(0, 16).replace("T", " ") : "")
    ];
    Object.keys(st).forEach(function (k) {
      lines.push(k + "：" + st[k]);
    });
    return lines.join("\n");
  }

  function exportShiftHistoryCsv(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      App.UI.showToast("当前筛选下暂无归档记录可导出", "warning");
      return;
    }
    const statKeys = [
      "巡查总里程km", "机动班人数", "每日事件", "检查服务区", "报修缺陷处数",
      "检查施工点个", "纠正施工违规次", "处理路面障碍物处", "撞障碍物记录起",
      "冲卡车处置次", "冲卡车记录起", "交通事故宗", "涉及路产损害宗",
      "路产赔补偿宗", "路产赔补偿元", "保险理赔宗", "保险理赔元",
      "发现违法行为宗", "纠正违法行为宗", "帮助故障车辆", "告知执法局处理宗",
      "发出法律文书份", "劝离行人次", "恢复中央活动栏杆处", "分流次数次"
    ];
    function esc(v) {
      const s = String(v === undefined || v === null ? "" : v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    const header = ["归档ID", "日期", "班次", "班组/记录人", "归档时间"].concat(statKeys).concat(["交接班备注"]);
    const csvLines = [header.map(esc).join(",")];
    rows.forEach(function (h) {
      const shiftMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
      const st = h.stats23 || {};
      const row = [
        h.id || "",
        h.date || "",
        shiftMeta.name,
        h.crewName || "",
        h.archivedAt ? h.archivedAt.slice(0, 16).replace("T", " ") : ""
      ];
      statKeys.forEach(function (k) {
        row.push(st[k] !== undefined ? st[k] : 0);
      });
      row.push(h.handoverNote || "");
      csvLines.push(row.map(esc).join(","));
    });
    const stamp = App.Utils.formatDateOnly(new Date());
    App.Utils.triggerBlobDownload("\uFEFF" + csvLines.join("\r\n"), "班次归档台账_" + stamp + ".csv", "text/csv;charset=utf-8");
    App.UI.showToast("已导出 " + rows.length + " 条班次归档 CSV", "success");
  }

  /**
   * 规范化草稿车辆数组顺序：确保第 1 台车（索引 0）固定为巡查班，后续新增均为机动班，同时不丢失历史旧数据。
   * @param {Array<object>} list - 原始车辆数组
   * @returns {Array<object>} 排序后的车辆数组
   */
  function enforcePatrolFirstVehicles(list) {
    const arr = Array.isArray(list) ? list.slice() : [];
    if (arr.length === 0) {
      return [createVehicleEntry("", "patrol")];
    }
    const patrolIdx = arr.findIndex(function (v) {
      return v && v.teamType !== "mobile";
    });
    if (patrolIdx === -1) {
      // 全是机动班旧记录时，在首位补一条空巡查班位，保留原有全部机动班车辆
      arr.unshift(createVehicleEntry("", "patrol"));
    } else if (patrolIdx > 0) {
      const firstPatrol = arr.splice(patrolIdx, 1)[0];
      arr.unshift(firstPatrol);
    }
    arr[0].teamType = "patrol";
    return arr;
  }

  /**
   * 规范化从 localStorage 恢复的草稿对象，兼容旧版拆分的 mobileVehicles。
   * @param {object} raw - 原始草稿
   * @returns {object} 规范化后的草稿
   */
  function hydrateDraft(raw) {
    const base = createDraft();
    if (!raw || typeof raw !== "object") {
      return base;
    }
    const vehicles = enforcePatrolFirstVehicles(normalizeVehicles(raw));
    return {
      editingId: typeof raw.editingId === "string" && raw.editingId ? raw.editingId : null,
      date: typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : base.date,
      shiftKey: SHIFT_MAP[raw.shiftKey] ? raw.shiftKey : base.shiftKey,
      shiftLocked: Boolean(raw.shiftLocked),
      vehicles: vehicles,
      mobilePeople: sanitizeCount(raw.mobilePeople, false),
      dailySummary: normalizeDailySummary(raw),
      obstacleHits: normalizeObstacleHits(raw.obstacleHits),
      rushGateLogs: normalizeRushGateLogs(raw.rushGateLogs),
      handoverNote: typeof raw.handoverNote === "string" ? raw.handoverNote : ""
    };
  }

  /**
   * 获取当前编辑中的表单草稿；首次打开或刷新页面时自动从 localStorage 恢复未保存草稿。
   * @returns {object} 当前草稿
   */
  function ensureDraft() {
    if (!draft) {
      if (!draftLoadedFromStorage && App.Storage && typeof App.Storage.loadShiftDraft === "function") {
        draftLoadedFromStorage = true;
        const savedDraft = App.Storage.loadShiftDraft();
        if (savedDraft) {
          draft = hydrateDraft(savedDraft);
        }
      }
      if (!draft) {
        draft = createDraft();
      }
    }
    draft.vehicles = enforcePatrolFirstVehicles(draft.vehicles);
    if (!draft.dailySummary || typeof draft.dailySummary !== "object") {
      draft.dailySummary = normalizeDailySummary(draft);
    }
    return draft;
  }

  /**
   * 生成规整的交接班纯文本报告：自动剔除所有数值为 0 或空内容的项，仅导出有数据的记录。
   * @param {object} rec - 统计记录（草稿或已保存历史记录）
   * @returns {string} 规整纯文本
   */
  function buildHandoverReport(rec) {
    const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
    const mileage = calculateMileageSummary(rec);
    const people = sanitizeCount(rec.mobilePeople, false);
    const dateStr = rec.date || App.Utils.formatDateOnly(new Date());
    const weekday = App.Utils.getWeekdayInfo(dateStr).label;
    const ds = normalizeDailySummary(rec);
    const linkedComp = getLinkedCompensationTotals(dateStr, rec.shiftKey || shiftMeta.key, ds);

    const lines = [
      "【路政当班情况与交接班报告】",
      "日期：" + dateStr + (weekday ? "（" + weekday + "）" : "") + " " + shiftMeta.name + "（" + shiftMeta.timeRange + "）"
    ];

    let nonZeroVehicleCount = 0;

    // 仅输出行驶里程 > 0 的巡查车辆
    mileage.entries.forEach(function (entry, idx) {
      if (!(entry.distance > 0)) {
        return;
      }
      nonZeroVehicleCount += 1;
      const v = entry.vehicle;
      const label = v.name || "车辆" + (idx + 1);
      if (entry.hasRange) {
        lines.push(
          "巡查车辆[" +
            label +
            "]：" +
            formatKm(entry.distance) +
            " 公里（接班 " +
            v.startKm +
            " → 交班 " +
            v.endKm +
            "）"
        );
      } else {
        lines.push("巡查车辆[" + label + "]：" + formatKm(entry.distance) + " 公里");
      }
    });

    if (people > 0) {
      lines.push("机动班人数：" + people + " 人");
    }

    // 仅输出行驶里程 > 0 的机动班车辆
    mileage.mobileEntries.forEach(function (entry, idx) {
      if (!(entry.distance > 0)) {
        return;
      }
      nonZeroVehicleCount += 1;
      const v = entry.vehicle;
      const label = v.name || "车辆" + (idx + 1);
      lines.push("机动班（" + label + "）：" + formatKm(entry.distance) + " km");
    });

    // 仅当同时存在巡查班与机动班里程，或有多台非零出车记录时才汇总总行驶里程，避免单车重复显示
    if (mileage.total > 0 && (mileage.mobileTotal > 0 || nonZeroVehicleCount > 1)) {
      if (mileage.dutyTotal > 0 && mileage.mobileTotal > 0) {
        lines.push(
          "总行驶里程：" +
            formatKm(mileage.total) +
            " 公里（巡查班 " +
            formatKm(mileage.dutyTotal) +
            " + 机动班 " +
            formatKm(mileage.mobileTotal) +
            "）"
        );
      } else if (nonZeroVehicleCount > 1) {
        lines.push("总行驶里程：" + formatKm(mileage.total) + " 公里");
      }
    }

    // 仅输出非零的当班统计项（核心 4 项 + 收缩栏 10 项扩展统计）；全为 0 时不输出标题行
    const statLines = [];
    if (ds.facilityDefects > 0) {
      statLines.push("发现报送道路、交安设施缺陷：" + ds.facilityDefects + " 处");
    }
    if (ds.constructionChecked > 0 || ds.constructionCorrected > 0) {
      statLines.push(
        "检查施工点：" +
          ds.constructionChecked +
          " 个" +
          (ds.constructionCorrected > 0 ? "（纠正违规 " + ds.constructionCorrected + " 次）" : "")
      );
    }
    if (ds.roadObstacles > 0) {
      statLines.push("处理路面障碍物：" + ds.roadObstacles + " 处");
    }
    if (linkedComp.cases > 0 || linkedComp.amount > 0) {
      statLines.push("处理路产损害赔偿：" + App.Utils.formatMoney(linkedComp.amount) + " 元 / " + linkedComp.cases + " 宗");
    }
    const effAcc = getEffectiveAccidentStats(ds, linkedComp.cases);
    if (effAcc.total > 0 || effAcc.roadDamage > 0) {
      statLines.push("发生交通事故/涉及路产损害：" + effAcc.total + " 宗 / " + effAcc.roadDamage + " 宗");
    }
    if (ds.insuranceAmount > 0 || ds.insuranceCases > 0) {
      statLines.push("处理路产保险理赔案件：" + App.Utils.formatMoney(ds.insuranceAmount) + " 元 / " + ds.insuranceCases + " 宗");
    }
    if (ds.illegalFound > 0) {
      statLines.push("发现违法行为：" + ds.illegalFound + " 宗");
    }
    if (ds.illegalCorrected > 0) {
      statLines.push("纠正违法行为：" + ds.illegalCorrected + " 宗");
    }
    if (ds.brokenVehicleHelped > 0) {
      statLines.push("帮助故障车：" + ds.brokenVehicleHelped + " 辆");
    }
    if (ds.enforcementNotified > 0) {
      statLines.push("告知交通综合行政执法局处理案件：" + ds.enforcementNotified + " 宗");
    }
    const effectiveLegalDocs = getEffectiveLegalDocs(ds, linkedComp.cases);
    if (effectiveLegalDocs > 0) {
      statLines.push("发出法律文书：" + effectiveLegalDocs + " 份");
    }
    if (ds.pedestriansRemoved > 0) {
      statLines.push("劝离行人：" + ds.pedestriansRemoved + " 人/次");
    }
    if (ds.medianBarrierRestored > 0) {
      statLines.push("恢复中央活动栏杆：" + ds.medianBarrierRestored + " 处");
    }
    if (ds.diversionCount > 0) {
      statLines.push("分流次数：" + ds.diversionCount + " 次");
    }
    if (ds.rushGateCount > 0) {
      statLines.push("冲卡车处置：" + ds.rushGateCount + " 次");
    }

    if (statLines.length > 0) {
      lines.push("—— 当班数据统计 ——");
      statLines.forEach(function (l) {
        lines.push(l);
      });
    }

    // 仅在有本班施工问题整改或服务区巡查记录时输出
    const patrolMod = App.Modules && App.Modules["patrol-checks"];
    if (patrolMod && typeof patrolMod.buildShiftPatrolReportLines === "function") {
      const patrolLines = patrolMod.buildShiftPatrolReportLines(
        dateStr,
        rec.shiftKey || shiftMeta.key
      );
      if (Array.isArray(patrolLines)) {
        patrolLines.forEach(function (pl) {
          lines.push(pl);
        });
      }
    }

    // 自动移交「已进场但未撤场」的占道施工点给下一班
    if (patrolMod && typeof patrolMod.buildConstructionHandoverLines === "function") {
      const handoverLines = patrolMod.buildConstructionHandoverLines(rec.shiftKey || shiftMeta.key);
      if (Array.isArray(handoverLines) && handoverLines.length > 0) {
        lines.push("—— 占道施工移交 ——");
        handoverLines.forEach(function (hl) {
          lines.push(hl);
        });
      }
    }

    // 仅在有撞障碍物记录（起数 > 0）时输出
    const validHits = normalizeObstacleHits(rec.obstacleHits);
    if (validHits.length > 0) {
      lines.push(formatObstacleSummary(validHits));
    }

    // 仅在有交接班备注时输出（过滤掉已由「占道施工移交」自动生成的重复行）
    const noteText = stripAutoHandoverLines(rec.handoverNote).trim();
    if (noteText) {
      lines.push("交接班备注：" + noteText);
    }

    // 自动附加待维修车辆信息（当前无待维修车辆时不显示该行）
    const repairLine = formatRepairVehiclesReportLine();
    if (repairLine) {
      lines.push(repairLine);
    }

    return lines.join("\n");
  }

  /**
   * 打开“车辆撞障碍物速记 → 标准话术自动生成”弹窗，支持实时预览、一键复制话术与保存。
   * @param {object} targetDraft - 当前当班草稿
   * @param {object | null} [existingHit=null] - 编辑时传入原记录
   * @param {number} [editIndex=-1] - 编辑索引
   * @returns {void}
   */
  function openObstacleHitModal(targetDraft, existingHit, editIndex) {
    const isEdit = Boolean(existingHit) && typeof editIndex === "number" && editIndex >= 0;
    const seqNum = isEdit
      ? editIndex + 1
      : Array.isArray(targetDraft.obstacleHits)
        ? targetDraft.obstacleHits.length + 1
        : 1;
    const form = document.createElement("div");

    const nowHHmm = getCurrentTimeHHmm();
    const reportTimeInput = document.createElement("input");
    reportTimeInput.type = "time";
    reportTimeInput.className = "form-control";
    reportTimeInput.value = isEdit ? existingHit.reportTime || existingHit.time || nowHHmm : nowHHmm;

    const incidentTimeInput = document.createElement("input");
    incidentTimeInput.type = "time";
    incidentTimeInput.className = "form-control";
    incidentTimeInput.value = isEdit ? existingHit.incidentTime || existingHit.time || nowHHmm : nowHHmm;

    const rowTime = document.createElement("div");
    rowTime.className = "form-row-2";
    rowTime.appendChild(App.UI.createFormGroup("接报时间", reportTimeInput));
    rowTime.appendChild(App.UI.createFormGroup("事发时间", incidentTimeInput));
    form.appendChild(rowTime);

    const plateInput = document.createElement("input");
    plateInput.type = "text";
    plateInput.className = "form-control";
    plateInput.placeholder = "如：粤EA16770";
    plateInput.value = isEdit ? existingHit.plate || "" : "";

    const vehicleTypeInput = document.createElement("input");
    vehicleTypeInput.type = "text";
    vehicleTypeInput.className = "form-control";
    vehicleTypeInput.placeholder = "如：小型轿车";
    vehicleTypeInput.value = isEdit ? existingHit.vehicleType || "小型轿车" : "小型轿车";

    const vTypeChips = document.createElement("div");
    vTypeChips.className = "quick-tags-box";
    OBSTACLE_VEHICLE_TYPES.forEach(function (vt) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "quick-tag-btn";
      b.textContent = vt;
      b.addEventListener("click", function () {
        vehicleTypeInput.value = vt;
        updateScriptPreview();
      });
      vTypeChips.appendChild(b);
    });

    const rowVeh = document.createElement("div");
    rowVeh.className = "form-row-2";
    rowVeh.appendChild(App.UI.createFormGroup("车牌号", plateInput, { required: true }));
    rowVeh.appendChild(App.UI.createFormGroup("车型", vehicleTypeInput));
    form.appendChild(rowVeh);
    form.appendChild(vTypeChips);

    // 方向单选（广西方向 / 广州方向）+ 桩号
    let selectedDir = isEdit && existingHit.direction ? existingHit.direction : "广西方向";
    const dirRow = document.createElement("div");
    dirRow.className = "comp-mode-switch";
    function renderDirToggle() {
      dirRow.textContent = "";
      ["广西方向", "广州方向"].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (selectedDir === d ? " is-active" : "");
        b.textContent = d;
        b.addEventListener("click", function () {
          selectedDir = d;
          renderDirToggle();
          updateScriptPreview();
        });
        dirRow.appendChild(b);
      });
    }
    renderDirToggle();

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K2659";
    stakeInput.value = isEdit ? existingHit.stake || "" : "";

    const rowLoc = document.createElement("div");
    rowLoc.className = "form-row-2";
    rowLoc.appendChild(App.UI.createFormGroup("行驶方向", dirRow));
    rowLoc.appendChild(App.UI.createFormGroup("桩号", stakeInput));
    form.appendChild(rowLoc);

    const obstacleInput = document.createElement("input");
    obstacleInput.type = "text";
    obstacleInput.className = "form-control";
    obstacleInput.placeholder = "默认：路面障碍物";
    obstacleInput.value = isEdit ? existingHit.obstacle || "路面障碍物" : "路面障碍物";
    form.appendChild(App.UI.createFormGroup("障碍物名称", obstacleInput));

    const handlingInput = document.createElement("textarea");
    handlingInput.className = "form-control";
    handlingInput.rows = 2;
    handlingInput.value = isEdit
      ? existingHit.handling || DEFAULT_OBSTACLE_HANDLING
      : DEFAULT_OBSTACLE_HANDLING;
    form.appendChild(App.UI.createFormGroup("处置情况", handlingInput));

    // 实时标准话术预览区
    const previewBox = document.createElement("div");
    previewBox.className = "obs-script-preview";
    form.appendChild(App.UI.createFormGroup("标准话术实时预览", previewBox));

    function collectHitObj() {
      return {
        id: isEdit ? existingHit.id : App.Utils.generateId("obs"),
        plate: plateInput.value.trim().toUpperCase(),
        time: incidentTimeInput.value || reportTimeInput.value || nowHHmm,
        reportTime: reportTimeInput.value || nowHHmm,
        incidentTime: incidentTimeInput.value || nowHHmm,
        vehicleType: vehicleTypeInput.value.trim() || "小型轿车",
        direction: selectedDir,
        stake: stakeInput.value.trim(),
        obstacle: obstacleInput.value.trim() || "路面障碍物",
        handling: handlingInput.value.trim() || DEFAULT_OBSTACLE_HANDLING,
        note: noteInput.value.trim(),
        imageIds: imagePicker.getImageIds()
      };
    }

    function updateScriptPreview() {
      previewBox.textContent = buildObstacleScript(
        {
          reportTime: reportTimeInput.value || nowHHmm,
          incidentTime: incidentTimeInput.value || nowHHmm,
          plate: plateInput.value.trim().toUpperCase() || "粤XXXXX",
          vehicleType: vehicleTypeInput.value.trim() || "小型轿车",
          direction: selectedDir,
          stake: stakeInput.value.trim() || "K26XX",
          obstacle: obstacleInput.value.trim() || "路面障碍物",
          handling: handlingInput.value.trim() || DEFAULT_OBSTACLE_HANDLING
        },
        seqNum
      );
    }

    var noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "选填：补充备注...";
    noteInput.value = isEdit ? existingHit.note || "" : "";
    form.appendChild(App.UI.createFormGroup("补充备注（选填）", noteInput));

    var imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingHit.imageIds : [],
      label: "现场照片（异物 / 受损部位，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    [reportTimeInput, incidentTimeInput, plateInput, vehicleTypeInput, stakeInput, obstacleInput, handlingInput].forEach(
      function (el) {
        el.addEventListener("input", updateScriptPreview);
        el.addEventListener("change", updateScriptPreview);
      }
    );
    updateScriptPreview();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const copyAndSaveBtn = document.createElement("button");
    copyAndSaveBtn.type = "button";
    copyAndSaveBtn.className = "btn btn-secondary";
    copyAndSaveBtn.textContent = "复制话术并保存";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "仅保存";

    footer.appendChild(cancelBtn);
    footer.appendChild(copyAndSaveBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑撞障碍物记录" : "撞障碍物速记（自动生成话术）",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    function commitHit(doCopy) {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候片刻", "warning");
        return;
      }
      const plate = plateInput.value.trim().toUpperCase();
      if (!plate) {
        App.UI.showToast("请填写车牌号", "warning");
        plateInput.focus();
        return;
      }
      const hit = collectHitObj();
      if (!Array.isArray(targetDraft.obstacleHits)) {
        targetDraft.obstacleHits = [];
      }
      if (isEdit) {
        targetDraft.obstacleHits[editIndex] = hit;
      } else {
        targetDraft.obstacleHits.push(hit);
      }
      saved = true;
      imagePicker.commitDeletions();
      persistDraft();
      const scriptText = buildObstacleScript(hit, seqNum);
      close();
      App.renderCurrentTab();
      if (doCopy) {
        App.Utils.copyText(scriptText).then(function (ok) {
          App.UI.showToast(ok ? "已保存并复制标准话术" : "已保存，但复制失败", ok ? "success" : "warning");
        });
      } else {
        App.UI.showToast(isEdit ? "已更新撞障碍物记录" : "已添加撞障碍物记录", "success");
      }
    }

    cancelBtn.addEventListener("click", close);
    copyAndSaveBtn.addEventListener("click", function () { commitHit(true); });
    saveBtn.addEventListener("click", function () { commitHit(false); });
  }

  /**
   * 打开当前选中班次的“编辑工作侧重点提醒”弹窗，支持自由新增、修改与删除。
   * @param {"morning"|"middle"|"night"} shiftKey - 班次键
   * @returns {void}
   */
  function openReminderEditor(shiftKey) {
    const shiftMeta = SHIFT_MAP[shiftKey] || SHIFTS[0];
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入该班次侧重点提醒内容...";
    addInput.maxLength = 120;

    const addBtnRow = document.createElement("div");
    addBtnRow.className = "form-row-2";
    addBtnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 新增提醒";

    const suggestBtn = document.createElement("button");
    suggestBtn.type = "button";
    suggestBtn.className = "btn btn-secondary btn-block";
    suggestBtn.textContent = "填入常用建议";

    addBtnRow.appendChild(addBtn);
    addBtnRow.appendChild(suggestBtn);
    addCard.appendChild(App.UI.createFormGroup("新增 " + shiftMeta.name + " 提醒", addInput));
    addCard.appendChild(addBtnRow);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function cloneReminders() {
      const cur = App.getShiftReminders();
      return {
        morning: cur.morning.slice(),
        middle: cur.middle.slice(),
        night: cur.night.slice()
      };
    }

    function renderList() {
      listBox.textContent = "";
      const items = (App.getShiftReminders()[shiftKey] || []).slice();
      if (items.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            shiftMeta.name + "暂无自定义侧重点提醒",
            "可在上方自行新增，或点击“填入常用建议”后再按需修改。"
          )
        );
        return;
      }

      items.forEach(function (text, idx) {
        const row = document.createElement("div");
        row.className = "card";
        row.style.padding = "10px 12px";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = text;
        editInput.maxLength = 120;

        const rowActions = document.createElement("div");
        rowActions.className = "card-actions";
        rowActions.style.marginTop = "8px";
        rowActions.style.paddingTop = "8px";

        const saveItemBtn = document.createElement("button");
        saveItemBtn.type = "button";
        saveItemBtn.className = "btn btn-sm btn-secondary";
        saveItemBtn.textContent = "保存修改";
        saveItemBtn.addEventListener("click", function () {
          const nextText = editInput.value.trim();
          if (!nextText) {
            App.UI.showToast("提醒内容不能为空，如需移除请点删除", "warning");
            editInput.focus();
            return;
          }
          const copy = cloneReminders();
          copy[shiftKey][idx] = nextText;
          App.setShiftReminders(copy);
          renderList();
          App.renderCurrentTab();
          App.UI.showToast("已保存提醒修改", "success");
        });

        const delItemBtn = document.createElement("button");
        delItemBtn.type = "button";
        delItemBtn.className = "btn btn-sm btn-danger-outline";
        delItemBtn.textContent = "删除";
        delItemBtn.addEventListener("click", function () {
          const copy = cloneReminders();
          copy[shiftKey].splice(idx, 1);
          App.setShiftReminders(copy);
          renderList();
          App.renderCurrentTab();
          App.UI.showToast("已删除该条提醒", "info");
        });

        rowActions.appendChild(saveItemBtn);
        rowActions.appendChild(delItemBtn);
        row.appendChild(editInput);
        row.appendChild(rowActions);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const val = addInput.value.trim();
      if (!val) {
        App.UI.showToast("请输入提醒内容", "warning");
        addInput.focus();
        return;
      }
      const copy = cloneReminders();
      if (copy[shiftKey].indexOf(val) !== -1) {
        App.UI.showToast("该提醒已存在", "warning");
        return;
      }
      copy[shiftKey].push(val);
      App.setShiftReminders(copy);
      addInput.value = "";
      addInput.focus();
      renderList();
      App.renderCurrentTab();
      App.UI.showToast("已新增提醒", "success");
    }

    addBtn.addEventListener("click", handleAdd);
    addInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    suggestBtn.addEventListener("click", function () {
      const copy = cloneReminders();
      let added = 0;
      shiftMeta.suggestions.forEach(function (sug) {
        if (copy[shiftKey].indexOf(sug) === -1) {
          copy[shiftKey].push(sug);
          added += 1;
        }
      });
      if (added === 0) {
        App.UI.showToast("常用建议均已在列表中", "info");
        return;
      }
      App.setShiftReminders(copy);
      renderList();
      App.renderCurrentTab();
      App.UI.showToast("已填入 " + added + " 条常用建议，可自由修改", "success");
    });

    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "编辑 " + shiftMeta.name + " 侧重点提醒",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 创建通用单手大按钮计数行（- / 数字输入 / +），供机动班人数使用。
   * @param {string} labelText - 显示名称
   * @param {number} initialValue - 初始数值
   * @param {Function} onValueChange - 数值变更回调
   * @returns {HTMLDivElement} 计数行元素
   */
  function createCounterRow(labelText, initialValue, onValueChange) {
    const row = document.createElement("div");
    row.className = "counter-row";

    const labelEl = document.createElement("span");
    labelEl.className = "counter-label";
    labelEl.textContent = labelText;

    const stepper = document.createElement("div");
    stepper.className = "counter-stepper";

    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "counter-step-btn";
    minusBtn.setAttribute("aria-label", labelText + "减1");
    minusBtn.textContent = "−";

    const numInput = document.createElement("input");
    numInput.type = "number";
    numInput.inputMode = "numeric";
    numInput.min = "0";
    numInput.step = "1";
    numInput.className = "counter-value-input";
    numInput.setAttribute("aria-label", labelText);
    let currentVal = sanitizeCount(initialValue, false);
    numInput.value = String(currentVal);

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "counter-step-btn is-plus";
    plusBtn.setAttribute("aria-label", labelText + "加1");
    plusBtn.textContent = "+";

    function applyValue(nextVal) {
      currentVal = sanitizeCount(nextVal, false);
      numInput.value = String(currentVal);
      onValueChange(currentVal);
    }

    minusBtn.addEventListener("click", function () {
      applyValue(currentVal - 1);
    });

    plusBtn.addEventListener("click", function () {
      applyValue(currentVal + 1);
    });

    numInput.addEventListener("input", function () {
      if (numInput.value === "") {
        currentVal = 0;
        onValueChange(0);
        return;
      }
      currentVal = sanitizeCount(numInput.value, false);
      onValueChange(currentVal);
    });

    numInput.addEventListener("blur", function () {
      applyValue(currentVal);
    });

    stepper.appendChild(minusBtn);
    stepper.appendChild(numInput);
    stepper.appendChild(plusBtn);
    row.appendChild(labelEl);
    row.appendChild(stepper);
    return row;
  }

  const AUTO_HANDOVER_LINE_RE = /^移交(?:早班|中班|晚班|夜班|下一班)跟进.+路面占道施工撤场情况$/;

  /**
   * 去除交接班备注中自动生成的占道施工移交行，保留用户手动备注。
   * @param {string} rawNote - 原备注文本
   * @returns {string} 仅含手动备注的文本
   */
  function stripAutoHandoverLines(rawNote) {
    return String(rawNote || "")
      .split(/\r?\n/)
      .filter(function (line) {
        const t = line.trim();
        return t && !AUTO_HANDOVER_LINE_RE.test(t);
      })
      .join("\n");
  }

  /**
   * 将当前未撤场施工移交文案与手动备注合并（自动去重，不覆盖用户手写内容）。
   * @param {string} rawNote - 原备注文本
   * @param {string[]} autoLines - 最新生成的移交文案数组
   * @returns {string} 合并后的备注文本
   */
  function mergeHandoverLinesIntoNote(rawNote, autoLines) {
    const manual = stripAutoHandoverLines(rawNote).trim();
    const seen = new Set();
    const dedupAuto = (Array.isArray(autoLines) ? autoLines : []).filter(function (line) {
      const t = String(line || "").trim();
      if (!t || seen.has(t)) return false;
      seen.add(t);
      return true;
    });
    if (manual && dedupAuto.length > 0) {
      return manual + "\n" + dedupAuto.join("\n");
    }
    return manual || dedupAuto.join("\n");
  }

  /**
   * 创建单数值统计卡片（支持 - / 直接输入 / +，实时暂存草稿）。
   * @param {{label: string, unit: string, value: number, onChange: Function}} cfg - 配置
   * @returns {HTMLDivElement} 卡片节点
   */
  function createStatSingleCell(cfg) {
    const isCompact = Boolean(cfg && cfg.compact);
    const cell = document.createElement("div");
    cell.className = "gd-stat-cell" + (isCompact ? " is-compact" : "");

    const head = document.createElement("div");
    head.className = "gd-stat-head";
    const label = document.createElement("span");
    label.className = "gd-stat-label";
    label.textContent = cfg.label;
    head.appendChild(label);
    if (cfg.unit) {
      const unit = document.createElement("span");
      unit.className = isCompact ? "gd-stat-unit-inline" : "gd-stat-unit";
      unit.textContent = isCompact ? "（" + cfg.unit + "）" : cfg.unit;
      head.appendChild(unit);
    }
    cell.appendChild(head);

    const ctrl = document.createElement("div");
    ctrl.className = "gd-stepper";

    let val = sanitizeCount(cfg.value, false);
    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "gd-step-btn";
    minus.setAttribute("aria-label", cfg.label + "减1");
    minus.textContent = "−";

    const input = document.createElement("input");
    input.type = "number";
    input.inputMode = "numeric";
    input.min = "0";
    input.step = "1";
    input.className = "gd-num-input";
    input.setAttribute("aria-label", cfg.label);
    input.value = String(val);

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "gd-step-btn is-plus";
    plus.setAttribute("aria-label", cfg.label + "加1");
    plus.textContent = "+";

    function sync(next) {
      val = sanitizeCount(next, false);
      input.value = String(val);
      cfg.onChange(val);
    }

    minus.addEventListener("click", function () {
      sync(val - 1);
    });
    plus.addEventListener("click", function () {
      sync(val + 1);
    });
    input.addEventListener("input", function () {
      val = input.value === "" ? 0 : sanitizeCount(input.value, false);
      cfg.onChange(val);
    });
    input.addEventListener("blur", function () {
      sync(val);
    });

    ctrl.appendChild(minus);
    ctrl.appendChild(input);
    ctrl.appendChild(plus);
    cell.appendChild(ctrl);
    return cell;
  }

  /**
   * 渲染「当班情况」主视图（含“班次与交接 / 赔补偿计算”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const outerWrap = document.createElement("div");
    outerWrap.className = "section-stack";

    if (showNewsIdeas) {
      if (App.Modules && App.Modules["news-ideas"]) {
        App.Modules["news-ideas"].render(outerWrap, {
          onBack: closeNewsIdeasView
        });
      }
      container.appendChild(outerWrap);
      return;
    }

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs sub-tabs-3";
    [
      { key: "shift", label: "班次与交接" },
      { key: "patrolChecks", label: "施工与服务区" },
      { key: "compensation", label: "赔补偿计算" }
    ].forEach(function (tab) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sub-tab-btn" + (activeSubTab === tab.key ? " is-active" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", function () {
        if (activeSubTab !== tab.key) {
          activeSubTab = tab.key;
          App.renderCurrentTab();
        }
      });
      subTabs.appendChild(btn);
    });
    outerWrap.appendChild(subTabs);

    if (activeSubTab === "patrolChecks") {
      if (App.Modules && App.Modules["patrol-checks"]) {
        App.Modules["patrol-checks"].render(outerWrap);
      }
      container.appendChild(outerWrap);
      return;
    }

    if (activeSubTab === "compensation") {
      if (App.Modules && App.Modules.compensation) {
        App.Modules.compensation.render(outerWrap);
      }
      container.appendChild(outerWrap);
      return;
    }

    const dataForCount = App.getData();
    const ideaCount = Array.isArray(dataForCount.newsIdeas) ? dataForCount.newsIdeas.length : 0;

    const data = App.getData();
    const current = ensureDraft();
    const activeShift = SHIFT_MAP[current.shiftKey] || SHIFTS[0];
    const weekdayInfo = App.Utils.getWeekdayInfo(current.date);
    const fixedDayReminder = getWeekdayFixedReminder(current.date);
    const linkedComp = getLinkedCompensationTotals(current.date, current.shiftKey, current.dailySummary);
    const wrap = outerWrap;

    // ==================== 1. 三班次大号切换区、日期（星期几）与内置固定日提醒 ====================
    const shiftCard = document.createElement("section");
    shiftCard.className = "card";

    const shiftHead = document.createElement("div");
    shiftHead.className = "card-header shift-card-head";

    // 紧凑的当班日期 + 星期几直接置顶（不再保留冗余的“编辑当班情况记录 / 选择当班班次”标题行）
    const dateRow = document.createElement("div");
    dateRow.className = "shift-date-inline";

    const dateInput = document.createElement("input");
    dateInput.id = "shift-date-input";
    dateInput.type = "date";
    dateInput.className = "form-control shift-date-input-compact";
    dateInput.setAttribute("aria-label", "当班日期");
    dateInput.value = current.date;
    dateInput.addEventListener("change", function () {
      current.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      persistDraft();
      App.renderCurrentTab();
    });

    const weekdayPill = App.UI.createBadge(weekdayInfo.label, "primary");
    weekdayPill.classList.add("shift-weekday-pill");

    dateRow.appendChild(dateInput);
    dateRow.appendChild(weekdayPill);
    shiftHead.appendChild(dateRow);

    // 班组 / 记录人快捷标识（预设可选 + 自定义维护名单）
    const crewRow = document.createElement("div");
    crewRow.className = "shift-crew-row";
    const crewLbl = document.createElement("span");
    crewLbl.className = "shift-crew-label";
    crewLbl.textContent = "当前班组 / 记录人";

    const crewPresets = getCrewPresets();
    if (!current.crewName) {
      current.crewName = loadLastCrewName();
    }
    const crewSelect = document.createElement("select");
    crewSelect.className = "form-control shift-crew-select";
    crewSelect.setAttribute("aria-label", "当前班组或记录人");
    crewPresets.forEach(function (name) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      crewSelect.appendChild(opt);
    });
    if (current.crewName && crewPresets.indexOf(current.crewName) === -1) {
      const curOpt = document.createElement("option");
      curOpt.value = current.crewName;
      curOpt.textContent = current.crewName;
      crewSelect.appendChild(curOpt);
    }
    const customOpt = document.createElement("option");
    customOpt.value = "__CUSTOM__";
    customOpt.textContent = "+ 自定义/维护名单…";
    crewSelect.appendChild(customOpt);
    crewSelect.value = current.crewName || crewPresets[0];

    crewSelect.addEventListener("change", function () {
      if (crewSelect.value === "__CUSTOM__") {
        const nextName = global.prompt("输入新的班组或记录人姓名（将自动加入快捷名单）：", current.crewName || "");
        const trimmed = String(nextName || "").trim();
        if (trimmed) {
          const list = getCrewPresets();
          if (list.indexOf(trimmed) === -1) {
            list.push(trimmed);
            saveCrewPresets(list);
          }
          current.crewName = trimmed;
          saveLastCrewName(trimmed);
          persistDraft();
        }
        App.renderCurrentTab();
        return;
      }
      current.crewName = crewSelect.value;
      saveLastCrewName(current.crewName);
      persistDraft();
    });

    crewRow.appendChild(crewLbl);
    crewRow.appendChild(crewSelect);

    if (current.editingId) {
      const cancelEditBtn = document.createElement("button");
      cancelEditBtn.type = "button";
      cancelEditBtn.className = "btn btn-sm btn-outline";
      cancelEditBtn.textContent = "取消编辑";
      cancelEditBtn.addEventListener("click", function () {
        draft = createDraft(current.shiftKey);
        if (App.Storage && App.Storage.clearShiftDraft) {
          App.Storage.clearShiftDraft();
        }
        App.renderCurrentTab();
      });
      shiftHead.appendChild(cancelEditBtn);
    } else {
      const headOps = document.createElement("div");
      headOps.className = "shift-head-ops";

      const pasteShiftBtn = document.createElement("button");
      pasteShiftBtn.type = "button";
      pasteShiftBtn.className = "btn btn-sm btn-secondary";
      pasteShiftBtn.textContent = "粘贴导入交班";
      pasteShiftBtn.addEventListener("click", function () {
        if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
          App.HandoverSync.openImportModal();
        }
      });
      headOps.appendChild(pasteShiftBtn);

      const ideaQuickBtn = document.createElement("button");
      ideaQuickBtn.type = "button";
      ideaQuickBtn.className = "btn btn-sm btn-ghost-subtle";
      ideaQuickBtn.textContent = "灵感" + (ideaCount > 0 ? "(" + ideaCount + ")" : "");
      ideaQuickBtn.addEventListener("click", openNewsIdeasView);
      headOps.appendChild(ideaQuickBtn);

      if (hasDraftContent(current)) {
        const clearDraftBtn = document.createElement("button");
        clearDraftBtn.type = "button";
        clearDraftBtn.className = "btn btn-sm btn-ghost-subtle";
        clearDraftBtn.textContent = "清空草稿";
        clearDraftBtn.addEventListener("click", function () {
          App.UI.confirmDialog("清空当前草稿", "将重置当前未保存的所有当班输入内容，是否继续？", {
            confirmText: "确认清空",
            danger: true
          }).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            draft = createDraft(current.shiftKey);
            if (App.Storage && App.Storage.clearShiftDraft) {
              App.Storage.clearShiftDraft();
            }
            App.renderCurrentTab();
            App.UI.showToast("已清空当前当班草稿", "info");
          });
        });
        headOps.appendChild(clearDraftBtn);
      }

      shiftHead.appendChild(headOps);
    }
    shiftCard.appendChild(shiftHead);
    shiftCard.appendChild(crewRow);

    const shiftGrid = document.createElement("div");
    shiftGrid.className = "shift-btn-grid";
    SHIFTS.forEach(function (shift) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shift-choice-btn" + (current.shiftKey === shift.key ? " is-active" : "");
      const nameSpan = document.createElement("span");
      nameSpan.className = "shift-choice-name";
      nameSpan.textContent = shift.name;
      const timeSpan = document.createElement("span");
      timeSpan.className = "shift-choice-time";
      timeSpan.textContent = shift.timeRange;
      btn.appendChild(nameSpan);
      btn.appendChild(timeSpan);
      btn.addEventListener("click", function () {
        current.shiftKey = shift.key;
        kmManualOverride = null;
        persistDraft();
        App.renderCurrentTab();
      });
      shiftGrid.appendChild(btn);
    });

    const isShiftLocked = Boolean(current.shiftLocked);
    const patrolVeh0 = current.vehicles && current.vehicles[0] ? current.vehicles[0] : null;
    const vehNameRaw = patrolVeh0 && String(patrolVeh0.name || "").trim();
    const startKmRaw = patrolVeh0 && String(patrolVeh0.startKm || "").trim();
    const startKmLabel = startKmRaw ? "接班 " + startKmRaw + "km" : "待填公里数";

    if (isShiftLocked) {
      // 合并「班次 + 路线 + 巡查车辆 + 接班公里数」为单行紧凑摘要条，右侧点「修改」展开
      const mergedBar = document.createElement("div");
      mergedBar.className = "shift-locked-merged-bar";

      const pcMod = App.Modules && App.Modules["patrol-checks"];
      const activeRouteInfo =
        pcMod && typeof pcMod.getActiveRouteSummary === "function" ? pcMod.getActiveRouteSummary() : null;

      const toggleLeftBtn = document.createElement("button");
      toggleLeftBtn.type = "button";
      toggleLeftBtn.className = "shift-locked-toggle";
      toggleLeftBtn.setAttribute("aria-expanded", lockedRouteExpanded ? "true" : "false");

      const infoSpan = document.createElement("span");
      infoSpan.className = "shift-locked-main";
      const mainStrong = document.createElement("strong");
      mainStrong.textContent = activeShift.name;
      const routeSpan = document.createElement("span");
      routeSpan.className = "text-muted";
      routeSpan.textContent =
        " · " +
        (activeRouteInfo ? activeRouteInfo.name : "暂未选路线") +
        (vehNameRaw ? " · " + vehNameRaw : "") +
        " · " +
        startKmLabel;
      infoSpan.appendChild(mainStrong);
      infoSpan.appendChild(routeSpan);

      // 中间空白处动态提示文字（桌面端完整文案，手机窄屏自动精简）
      const hintSpan = document.createElement("span");
      hintSpan.className = "shift-locked-hint";
      const hintDesktop = document.createElement("span");
      hintDesktop.className = "shift-hint-desktop";
      hintDesktop.textContent = lockedRouteExpanded ? "点击收起详情 ▴" : "点击查看详情 ▾";
      const hintMobile = document.createElement("span");
      hintMobile.className = "shift-hint-mobile";
      hintMobile.textContent = lockedRouteExpanded ? "收起 ▴" : "详情 ▾";
      hintSpan.appendChild(hintDesktop);
      hintSpan.appendChild(hintMobile);

      toggleLeftBtn.appendChild(infoSpan);
      toggleLeftBtn.appendChild(hintSpan);
      toggleLeftBtn.addEventListener("click", function () {
        lockedRouteExpanded = !lockedRouteExpanded;
        App.renderCurrentTab();
      });

      const rightWrap = document.createElement("div");
      rightWrap.className = "shift-locked-right";

      if (activeRouteInfo) {
        rightWrap.appendChild(
          App.UI.createBadge("施工 " + activeRouteInfo.constructionCount, activeRouteInfo.constructionCount > 0 ? "primary" : "neutral")
        );
        rightWrap.appendChild(
          App.UI.createBadge("事件 " + activeRouteInfo.eventCount, activeRouteInfo.eventCount > 0 ? "warning" : "neutral")
        );
      }

      const unlockBtn = document.createElement("button");
      unlockBtn.type = "button";
      unlockBtn.className = "btn btn-sm btn-ghost-subtle";
      unlockBtn.textContent = "修改";
      unlockBtn.addEventListener("click", function () {
        current.shiftLocked = false;
        lockedRouteExpanded = false;
        persistDraft();
        App.renderCurrentTab();
      });
      rightWrap.appendChild(unlockBtn);

      mergedBar.appendChild(toggleLeftBtn);
      mergedBar.appendChild(rightWrap);
      shiftCard.appendChild(mergedBar);
    } else {
      shiftCard.appendChild(shiftGrid);
    }

    // 固定日提醒合入当班卡片内部（未配置时自动隐藏不占空间）
    if (fixedDayReminder) {
      const fixedAlert = document.createElement("div");
      fixedAlert.className = "alert-banner is-warning shift-fixed-day-alert";
      fixedAlert.style.marginTop = "10px";
      fixedAlert.style.marginBottom = "0";
      fixedAlert.setAttribute("role", "status");

      const fixedHead = document.createElement("div");
      fixedHead.className = "alert-banner-title";
      const fixedTitleSpan = document.createElement("span");
      fixedTitleSpan.textContent = fixedDayReminder.title;

      const fixedCfgBtn = document.createElement("button");
      fixedCfgBtn.type = "button";
      fixedCfgBtn.className = "btn btn-sm btn-outline";
      fixedCfgBtn.textContent = "固定日设置";
      fixedCfgBtn.addEventListener("click", function () {
        openWeekdayReminderModal(fixedDayReminder.dayKey);
      });

      fixedHead.appendChild(fixedTitleSpan);
      fixedHead.appendChild(fixedCfgBtn);
      fixedAlert.appendChild(fixedHead);

      const ulFixed = document.createElement("ul");
      ulFixed.className = "alert-banner-list";
      fixedDayReminder.items.forEach(function (txt) {
        const li = document.createElement("li");
        li.style.fontWeight = "700";
        li.textContent = txt;
        ulFixed.appendChild(li);
      });
      fixedAlert.appendChild(ulFixed);

      shiftCard.appendChild(fixedAlert);
    }

    // ==================== 1.2 展开态：巡查班车辆与接班公里数（置于施工/事件上方）+ 「开始巡查」 ====================
    if (!isShiftLocked) {
      const patrolSetupRow = document.createElement("div");
      patrolSetupRow.className = "form-row-2";
      patrolSetupRow.style.marginTop = "10px";

      const vehList = App.getVehicles ? App.getVehicles() : [];
      const vehSelectTop = document.createElement("select");
      vehSelectTop.className = "form-control";
      vehSelectTop.setAttribute("aria-label", "选择巡查车辆");
      const emptyVehOpt = document.createElement("option");
      emptyVehOpt.value = "";
      emptyVehOpt.textContent = vehList.length > 0 ? "请选择巡查车辆" : "暂未配置车辆";
      vehSelectTop.appendChild(emptyVehOpt);
      vehList.forEach(function (v) {
        if (!v || !v.name) return;
        const o = document.createElement("option");
        o.value = v.name;
        o.textContent = v.name;
        vehSelectTop.appendChild(o);
      });
      if (vehNameRaw && !Array.from(vehSelectTop.options).some(function (o) { return o.value === vehNameRaw; })) {
        const extra = document.createElement("option");
        extra.value = vehNameRaw;
        extra.textContent = vehNameRaw;
        vehSelectTop.appendChild(extra);
      }
      vehSelectTop.value = vehNameRaw || "";
      vehSelectTop.addEventListener("change", function () {
        if (!Array.isArray(current.vehicles) || current.vehicles.length === 0) {
          current.vehicles = [createVehicleEntry("", "patrol")];
        }
        current.vehicles[0].name = vehSelectTop.value;
        persistDraft();
      });

      const quickStartKmInput = document.createElement("input");
      quickStartKmInput.type = "number";
      quickStartKmInput.inputMode = "decimal";
      quickStartKmInput.min = "0";
      quickStartKmInput.step = "0.1";
      quickStartKmInput.className = "form-control";
      quickStartKmInput.placeholder = "接班公里数（如 5900）";
      quickStartKmInput.value = patrolVeh0 ? patrolVeh0.startKm || "" : "";
      quickStartKmInput.addEventListener("input", function () {
        if (!Array.isArray(current.vehicles) || current.vehicles.length === 0) {
          current.vehicles = [createVehicleEntry("", "patrol")];
        }
        current.vehicles[0].startKm = quickStartKmInput.value;
        current.vehicles[0]._autoStartKm = false;
        persistDraft();
      });

      patrolSetupRow.appendChild(App.UI.createFormGroup("巡查班车辆", vehSelectTop));
      patrolSetupRow.appendChild(App.UI.createFormGroup("接班公里数（km）", quickStartKmInput));
      shiftCard.appendChild(patrolSetupRow);

      const startPatrolGuide = document.createElement("p");
      startPatrolGuide.className = "shift-compact-empty";
      startPatrolGuide.style.marginTop = "6px";
      startPatrolGuide.textContent = "请先选择巡查车辆并填写接班公里数后点击「开始巡查」，下方将展开施工 / 事件跟踪列表。";
      shiftCard.appendChild(startPatrolGuide);

      const startPatrolBtn = document.createElement("button");
      startPatrolBtn.type = "button";
      startPatrolBtn.className = "btn btn-primary btn-block";
      startPatrolBtn.style.marginTop = "8px";
      startPatrolBtn.textContent = "开始巡查";
      startPatrolBtn.addEventListener("click", function () {
        current.shiftLocked = true;
        lockedRouteExpanded = true;
        persistDraft();
        App.renderCurrentTab();
        App.UI.showToast("已开始巡查，已展开沿线施工 / 事件跟踪", "success");
      });
      shiftCard.appendChild(startPatrolBtn);
    }

    // ==================== 1.3 路线与施工/事件明细区（点击「开始巡查」后自动展开） ====================
    if (
      App.Modules &&
      App.Modules["patrol-checks"] &&
      typeof App.Modules["patrol-checks"].renderShiftRoutePlanner === "function" &&
      isShiftLocked &&
      lockedRouteExpanded
    ) {
      const routeHost = document.createElement("div");
      routeHost.className = "shift-route-expanded-body";
      App.Modules["patrol-checks"].renderShiftRoutePlanner(routeHost, {
        locked: true,
        embedded: true,
        hideSummary: true
      });
      shiftCard.appendChild(routeHost);
    }

    wrap.appendChild(shiftCard);

    // ==================== 2. 中班专属「施工计划审核」+ 长期施工进度询问提醒 ====================
    if (current.shiftKey === "middle") {
      const auditCard = document.createElement("section");
      auditCard.className = "card shift-reminder-card";
      const auditBox = document.createElement("div");
      auditBox.className = "shift-audit-box";
      const auditTitle = document.createElement("div");
      auditTitle.className = "shift-audit-title";
      auditTitle.textContent = "中班重点 · " + MIDDLE_SHIFT_AUDIT_REMINDER.title;
      const auditDesc = document.createElement("div");
      auditDesc.className = "shift-audit-desc";
      auditDesc.textContent = MIDDLE_SHIFT_AUDIT_REMINDER.detail;
      const auditTextWrap = document.createElement("div");
      auditTextWrap.className = "shift-audit-text";
      auditTextWrap.appendChild(auditTitle);
      auditTextWrap.appendChild(auditDesc);
      auditBox.appendChild(auditTextWrap);

      // 长期施工挂起提醒：中班需询问施工进度、是否转场或调整围蔽
      const longTermSites = (data.constructionSites || []).filter(function (s) {
        return s && s.status !== "已结束" && (s.isLongTerm || /长期/.test(String(s.termType || "")));
      });
      let ltAlertEl = null;
      if (longTermSites.length > 0) {
        const ltAlert = document.createElement("div");
        ltAlert.className = "alert-banner is-warning";
        ltAlert.style.marginTop = "8px";
        ltAlert.style.marginBottom = "4px";
        const ltTitle = document.createElement("div");
        ltTitle.className = "alert-banner-title";
        ltTitle.textContent = "长期施工挂起提醒（" + longTermSites.length + " 处 · 需询问进度/是否转场）";
        ltAlert.appendChild(ltTitle);
        const ltUl = document.createElement("ul");
        ltUl.className = "alert-banner-list";
        longTermSites.forEach(function (s) {
          const li = document.createElement("li");
          li.textContent =
            (s.stake ? s.stake + " " : "") +
            (s.title || "涉路施工") +
            (s.contractor ? "（" + s.contractor + "）" : "");
          ltUl.appendChild(li);
        });
        ltAlert.appendChild(ltUl);

        const copyAskBtn = document.createElement("button");
        copyAskBtn.type = "button";
        copyAskBtn.className = "btn btn-sm btn-secondary";
        copyAskBtn.style.marginTop = "6px";
        copyAskBtn.textContent = "复制询问进度/转场提示";
        copyAskBtn.addEventListener("click", function () {
          const msg =
            "【中班长期施工进度询问】请各长期施工单位回复今日施工进度、明日是否转场及围蔽调整情况：\n" +
            longTermSites
              .map(function (s, idx) {
                return idx + 1 + ". " + (s.stake || "") + " " + (s.title || "") + (s.contractor ? "（" + s.contractor + "）" : "");
              })
              .join("\n");
          App.Utils.copyText(msg).then(function (ok) {
            App.UI.showToast(ok ? "已复制长期施工询问文案" : "复制失败", ok ? "success" : "error");
          });
        });
        ltAlert.appendChild(copyAskBtn);
        ltAlertEl = ltAlert;
      }

      // 中班审核施工计划快捷入口（宽屏左文右按钮，手机端上下堆叠平分宽度）
      const auditActions = document.createElement("div");
      auditActions.className = "shift-audit-actions";

      const activeSitesCount = (data.constructionSites || []).filter(function (s) {
        return s && s.status !== "已结束";
      }).length;
      const viewSitesBtn = document.createElement("button");
      viewSitesBtn.type = "button";
      viewSitesBtn.className = "btn btn-sm btn-outline";
      viewSitesBtn.textContent = "查看施工检查 (" + activeSitesCount + ") →";
      viewSitesBtn.addEventListener("click", function () {
        activeSubTab = "patrolChecks";
        App.renderCurrentTab();
        global.scrollTo(0, 0);
      });

      const auditHelperBtn = document.createElement("button");
      auditHelperBtn.type = "button";
      auditHelperBtn.className = "btn btn-sm btn-primary";
      auditHelperBtn.textContent = "施工审核助手";
      auditHelperBtn.addEventListener("click", function () {
        if (App.Modules && App.Modules["construction-audit"] && App.Modules["construction-audit"].openAuditModal) {
          App.Modules["construction-audit"].openAuditModal();
        }
      });

      auditActions.appendChild(auditHelperBtn);
      auditActions.appendChild(viewSitesBtn);
      auditBox.appendChild(auditActions);
      if (ltAlertEl) {
        auditCard.appendChild(auditBox);
        auditCard.appendChild(ltAlertEl);
      } else {
        auditCard.appendChild(auditBox);
      }
      wrap.appendChild(auditCard);
    }

    // ==================== 3. 统一的「车辆公里数统计」卡片（选车+接班后自动收起，下班前45分钟展开） ====================
    const managedVehicles = App.getVehicles ? App.getVehicles() : [];
    const primaryPatrol = current.vehicles[0] || {};
    const hasPrimaryReady = Boolean(primaryPatrol.name && String(primaryPatrol.startKm || "").trim() !== "");
    const inEndWindow = isBeforeShiftEnd45Min(current.shiftKey);
    const shouldCollapseKm =
      kmManualOverride === false
        ? true
        : kmManualOverride === true
          ? false
          : hasPrimaryReady && !inEndWindow;

    const kmCard = document.createElement("section");
    kmCard.className = "card";

    const kmHead = document.createElement("div");
    kmHead.className = "card-header";
    const kmTitleWrap = document.createElement("div");
    kmTitleWrap.className = "km-title-wrap";
    const kmTitle = document.createElement("h2");
    kmTitle.className = "card-title";
    kmTitle.textContent = inEndWindow && hasPrimaryReady ? "当班里程数（已到交班前45分钟）" : "当班里程数";
    kmTitleWrap.appendChild(kmTitle);
    if (shouldCollapseKm) {
      const autoTip = document.createElement("span");
      autoTip.className = "text-muted km-auto-tip";
      autoTip.textContent = "下班前45分钟自动展开";
      kmTitleWrap.appendChild(autoTip);
    }

    const kmHeadBtns = document.createElement("div");
    kmHeadBtns.className = "badge-row";

    const faultReportBtn = document.createElement("button");
    faultReportBtn.type = "button";
    faultReportBtn.className = "btn btn-sm btn-danger-outline";
    faultReportBtn.textContent = "记录车辆问题";
    faultReportBtn.addEventListener("click", function () {
      openReportVehicleFaultModal(primaryPatrol.name || "");
    });

    const toggleKmBtn = document.createElement("button");
    toggleKmBtn.type = "button";
    toggleKmBtn.className = "btn btn-sm btn-outline";
    toggleKmBtn.textContent = shouldCollapseKm ? "展开" : "收起";
    toggleKmBtn.addEventListener("click", function () {
      kmManualOverride = shouldCollapseKm ? true : false;
      App.renderCurrentTab();
    });

    const vehSettingBtn = document.createElement("button");
    vehSettingBtn.type = "button";
    vehSettingBtn.className = "btn btn-sm btn-outline";
    vehSettingBtn.textContent = "车辆设置（" + managedVehicles.length + "）";
    vehSettingBtn.addEventListener("click", function () {
      openVehicleManagerModal();
    });

    const addVehicleBtn = document.createElement("button");
    addVehicleBtn.type = "button";
    addVehicleBtn.className = "btn btn-sm btn-primary";
    addVehicleBtn.textContent = "+ 新增机动班车辆";
    addVehicleBtn.addEventListener("click", function () {
      current.vehicles.push(createVehicleEntry("", "mobile"));
      kmManualOverride = true;
      persistDraft();
      App.renderCurrentTab();
    });

    kmHeadBtns.appendChild(faultReportBtn);
    kmHeadBtns.appendChild(toggleKmBtn);
    if (!shouldCollapseKm) {
      kmHeadBtns.appendChild(vehSettingBtn);
      kmHeadBtns.appendChild(addVehicleBtn);
    }
    kmHead.appendChild(kmTitleWrap);
    kmHead.appendChild(kmHeadBtns);
    kmCard.appendChild(kmHead);

    if (shouldCollapseKm) {
      const compactKm = document.createElement("div");
      compactKm.className = "km-merged-status-bar";
      const infoSum = calculateMileageSummary(current);
      const compactTxt = document.createElement("div");
      compactTxt.className = "shift-locked-text";
      compactTxt.textContent =
        "巡查车：" +
        primaryPatrol.name +
        "（接班 " +
        primaryPatrol.startKm +
        (primaryPatrol.endKm ? " → 交班 " + primaryPatrol.endKm : "") +
        "）· 合计 " +
        formatKm(infoSum.total) +
        " km" +
        (current.mobilePeople > 0 ? " · 机动班 " + current.mobilePeople + "人" : "");
      compactKm.appendChild(compactTxt);

      // 若该车辆存在未解决问题，同一行右侧以红色警示胶囊展示，点击直达车辆问题详情
      const pInfo = findManagedVehicleByName(primaryPatrol.name);
      const pFaults = getVehicleFaults(pInfo);
      if (pFaults.length > 0) {
        const faultPill = document.createElement("button");
        faultPill.type = "button";
        faultPill.className = "km-fault-pill";
        const firstDesc = pFaults[0].desc || "车辆异常";
        faultPill.textContent =
          pFaults.length + "条未解决：" + firstDesc + (pFaults.length > 1 ? " 等" : "");
        faultPill.title = "点击查看或管理车辆问题";
        faultPill.addEventListener("click", function () {
          openReportVehicleFaultModal(primaryPatrol.name || "");
        });
        compactKm.appendChild(faultPill);
      }

      kmCard.appendChild(compactKm);
      wrap.appendChild(kmCard);
    } else {

    // 卡片顶部保留「机动班人数」输入项
    const mobilePeopleRow = createCounterRow("机动班人数（人）", current.mobilePeople, function (val) {
      current.mobilePeople = val;
      persistDraft();
    });
    mobilePeopleRow.style.marginBottom = "12px";
    kmCard.appendChild(mobilePeopleRow);

    const patrolSubVal = document.createElement("strong");
    patrolSubVal.className = "km-summary-num";
    const mobileSubVal = document.createElement("strong");
    mobileSubVal.className = "km-summary-num";
    const totalVal = document.createElement("strong");
    totalVal.className = "km-summary-num is-total";

    function refreshTotalMileageDisplay() {
      const summary = calculateMileageSummary(current);
      patrolSubVal.textContent = formatKm(summary.dutyTotal) + " km";
      mobileSubVal.textContent = formatKm(summary.mobileTotal) + " km";
      totalVal.textContent = formatKm(summary.total) + " km";
    }

    /**
     * 构建单条车辆里程卡片：第 1 台固定为巡查班（接/交班公里数），新增的均固定为机动班（直接填行驶公里数）。
     * @param {object} veh - 车辆里程对象
     * @param {number} idx - 索引（0 为巡查班主车，>=1 为机动班车辆）
     * @returns {HTMLDivElement} 车辆卡片节点
     */
    function buildUnifiedVehicleCard(veh, idx) {
      const isPatrolPrimary = idx === 0;
      // 第 1 台车固定为巡查班，后续新增均固定为机动班
      if (isPatrolPrimary) {
        veh.teamType = "patrol";
      } else if (veh.teamType !== "mobile") {
        veh.teamType = "mobile";
      }
      const isMobile = !isPatrolPrimary;
      const vCard = document.createElement("div");
      vCard.className = "vehicle-km-card" + (isMobile ? " is-mobile" : "");

      const vHead = document.createElement("div");
      vHead.className = "line-item-head";

      const roleBadge = App.UI.createBadge(
        isPatrolPrimary ? "巡查班车辆" : "机动班车辆 #" + idx,
        isPatrolPrimary ? "primary" : "info"
      );
      roleBadge.classList.add("vehicle-role-badge");
      vHead.appendChild(roleBadge);

      if (isMobile) {
        const delVehBtn = document.createElement("button");
        delVehBtn.type = "button";
        delVehBtn.className = "btn btn-sm btn-danger-outline";
        delVehBtn.textContent = "删除";
        delVehBtn.addEventListener("click", function () {
          current.vehicles.splice(idx, 1);
          persistDraft();
          App.renderCurrentTab();
        });
        vHead.appendChild(delVehBtn);
      }
      vCard.appendChild(vHead);

      // 车辆下拉选择（存在问题的车辆醒目标注 [存在问题]）
      const selectRow = document.createElement("div");
      selectRow.className = "vehicle-select-row";

      const vehSelect = document.createElement("select");
      vehSelect.className = "form-control";

      if (managedVehicles.length === 0) {
        const emptyOpt = document.createElement("option");
        emptyOpt.value = "";
        emptyOpt.textContent = "请先在车辆设置中添加车辆";
        vehSelect.appendChild(emptyOpt);
        if (veh.name) {
          const histOpt = document.createElement("option");
          histOpt.value = veh.name;
          histOpt.textContent = veh.name + "（历史记录）";
          vehSelect.appendChild(histOpt);
          vehSelect.value = veh.name;
        }
      } else {
        const placeholderOpt = document.createElement("option");
        placeholderOpt.value = "";
        placeholderOpt.textContent = "请选择车辆";
        vehSelect.appendChild(placeholderOpt);

        let foundInManaged = false;
        managedVehicles.forEach(function (mv) {
          const opt = document.createElement("option");
          opt.value = mv.name;
          opt.textContent = isVehicleFaulty(mv) ? "[存在问题] " + mv.name : mv.name;
          vehSelect.appendChild(opt);
          if (mv.name === veh.name) {
            foundInManaged = true;
          }
        });

        if (veh.name && !foundInManaged) {
          const legacyOpt = document.createElement("option");
          legacyOpt.value = veh.name;
          legacyOpt.textContent = veh.name + "（未在当前列表）";
          vehSelect.appendChild(legacyOpt);
        }
        vehSelect.value = veh.name || "";
      }

      selectRow.appendChild(vehSelect);

      if (managedVehicles.length === 0) {
        const quickSetBtn = document.createElement("button");
        quickSetBtn.type = "button";
        quickSetBtn.className = "btn btn-sm btn-secondary";
        quickSetBtn.textContent = "去添加车辆";
        quickSetBtn.addEventListener("click", function () {
          openVehicleManagerModal();
        });
        selectRow.appendChild(quickSetBtn);
      }

      vCard.appendChild(App.UI.createFormGroup("选择车辆", selectRow));

      // 若所选车辆处于「存在问题」状态，逐条展示红色问题提示及独立「已解决」按钮
      const faultAlertBox = document.createElement("div");
      faultAlertBox.className = "section-stack";
      function renderFaultNotice() {
        faultAlertBox.textContent = "";
        const info = findManagedVehicleByName(veh.name);
        const faults = getVehicleFaults(info);
        if (!isVehicleFaulty(info)) {
          faultAlertBox.hidden = true;
          return;
        }
        faultAlertBox.hidden = false;
        if (faults.length === 0) {
          const bar = document.createElement("div");
          bar.className = "vehicle-fault-bar";
          const msg = document.createElement("span");
          msg.className = "vehicle-fault-text";
          msg.textContent = "存在问题：车辆存在异常";
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(info.name);
          });
          bar.appendChild(msg);
          bar.appendChild(fixedBtn);
          faultAlertBox.appendChild(bar);
          return;
        }
        faults.forEach(function (f, fIdx) {
          const bar = document.createElement("div");
          bar.className = "vehicle-fault-bar";
          const msg = document.createElement("span");
          msg.className = "vehicle-fault-text";
          msg.textContent =
            "问题" + (fIdx + 1) + "：" + f.desc + (f.time ? "（" + f.time + "）" : "");
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(info.name, f.id);
          });
          bar.appendChild(msg);
          bar.appendChild(fixedBtn);
          faultAlertBox.appendChild(bar);
        });
      }
      renderFaultNotice();
      vCard.appendChild(faultAlertBox);

      let startInput = null;
      let endInput = null;
      let directInput = null;
      const resultBox = document.createElement("div");
      resultBox.className = "km-highlight-box";

      function refreshThisVehicle() {
        if (isMobile) {
          const val = parseOptionalNumber(veh.directKm);
          const dist = val !== null ? App.Utils.roundMoney(val) : calcRangeDistance(veh.startKm, veh.endKm).distance;
          resultBox.className = "km-highlight-box";
          resultBox.textContent = "机动班本车行驶里程：" + formatKm(dist) + " 公里";
        } else {
          const range = calcRangeDistance(veh.startKm, veh.endKm);
          if (range.isNegative) {
            resultBox.className = "km-highlight-box is-error";
            resultBox.textContent = "里程异常：交班公里数不能小于接班公里数";
          } else {
            const dist = range.hasRange ? range.distance : parseOptionalNumber(veh.directKm) || 0;
            const anomaly = checkPatrolMileageAnomaly(current.shiftKey, dist, range.hasRange);
            if (anomaly.isAbnormal) {
              resultBox.className = "km-highlight-box is-warning";
              resultBox.textContent =
                "巡查班本车行驶里程：" +
                formatKm(dist) +
                " 公里（" +
                anomaly.reason +
                "，请核对接班/交班公里数）";
            } else {
              resultBox.className = "km-highlight-box";
              resultBox.textContent = "巡查班本车行驶里程：" + formatKm(dist) + " 公里";
            }
          }
        }
        refreshTotalMileageDisplay();
      }

      if (isMobile) {
        // 机动班：取消接班/交班两个输入框，直接填写单个「行驶公里数（km）」
        directInput = document.createElement("input");
        directInput.type = "number";
        directInput.inputMode = "decimal";
        directInput.min = "0";
        directInput.step = "0.1";
        directInput.className = "form-control";
        directInput.placeholder = "直接输入本车行驶公里数（如 45）";
        const fallbackDist =
          veh.directKm !== "" && veh.directKm !== undefined
            ? veh.directKm
            : calcRangeDistance(veh.startKm, veh.endKm).hasRange
              ? formatKm(calcRangeDistance(veh.startKm, veh.endKm).distance)
              : "";
        directInput.value = fallbackDist;
        if (!veh.directKm && fallbackDist) {
          veh.directKm = fallbackDist;
        }
        directInput.addEventListener("input", function () {
          veh.directKm = directInput.value;
          veh.startKm = "";
          veh.endKm = "";
          persistDraft();
          refreshThisVehicle();
        });
        vCard.appendChild(App.UI.createFormGroup("行驶公里数（km）", directInput));
      } else {
        // 巡查班：保持接班公里数 + 交班公里数
        const kmRow = document.createElement("div");
        kmRow.className = "form-row-2";

        startInput = document.createElement("input");
        startInput.type = "number";
        startInput.inputMode = "decimal";
        startInput.min = "0";
        startInput.step = "0.1";
        startInput.className = "form-control";
        startInput.placeholder = "接班公里数";
        startInput.value = veh.startKm || "";

        endInput = document.createElement("input");
        endInput.type = "number";
        endInput.inputMode = "decimal";
        endInput.min = "0";
        endInput.step = "0.1";
        endInput.className = "form-control";
        endInput.placeholder = "交班公里数";
        endInput.value = veh.endKm || "";

        startInput.addEventListener("input", function () {
          veh.startKm = startInput.value;
          veh.directKm = "";
          veh._autoStartKm = false;
          persistDraft();
          refreshThisVehicle();
        });
        endInput.addEventListener("input", function () {
          veh.endKm = endInput.value;
          veh.directKm = "";
          persistDraft();
          refreshThisVehicle();
        });

        kmRow.appendChild(App.UI.createFormGroup("接班公里数", startInput));
        kmRow.appendChild(App.UI.createFormGroup("交班公里数", endInput));
        vCard.appendChild(kmRow);
      }

      vehSelect.addEventListener("change", function () {
        veh.name = vehSelect.value;
        renderFaultNotice();
        persistDraft();
        refreshThisVehicle();
      });

      refreshThisVehicle();
      vCard.appendChild(resultBox);
      return vCard;
    }

    const vehiclesListBox = document.createElement("div");
    vehiclesListBox.className = "section-stack";
    current.vehicles.forEach(function (veh, idx) {
      vehiclesListBox.appendChild(buildUnifiedVehicleCard(veh, idx));
    });
    kmCard.appendChild(vehiclesListBox);

    // 底部三项实时汇总：巡查班小计 / 机动班小计 / 本班总行驶里程
    const summaryStrip = document.createElement("div");
    summaryStrip.className = "km-summary-grid";

    const patrolBox = document.createElement("div");
    patrolBox.className = "km-summary-item";
    const patrolLbl = document.createElement("span");
    patrolLbl.className = "km-summary-label";
    patrolLbl.textContent = "巡查班小计";
    patrolBox.appendChild(patrolLbl);
    patrolBox.appendChild(patrolSubVal);

    const mobileBox = document.createElement("div");
    mobileBox.className = "km-summary-item";
    const mobileLbl = document.createElement("span");
    mobileLbl.className = "km-summary-label";
    mobileLbl.textContent = "机动班小计";
    mobileBox.appendChild(mobileLbl);
    mobileBox.appendChild(mobileSubVal);

    const totalBox = document.createElement("div");
    totalBox.className = "km-summary-item is-total";
    const totalLbl = document.createElement("span");
    totalLbl.className = "km-summary-label";
    totalLbl.textContent = "本班总行驶里程";
    totalBox.appendChild(totalLbl);
    totalBox.appendChild(totalVal);

    summaryStrip.appendChild(patrolBox);
    summaryStrip.appendChild(mobileBox);
    summaryStrip.appendChild(totalBox);
    kmCard.appendChild(summaryStrip);
    refreshTotalMileageDisplay();
    wrap.appendChild(kmCard);
    }

    // ==================== 4. 当班数据统计（自动联动汇总区 + 高频手动计数区 + 可折叠其余项） ====================
    const counterCard = document.createElement("section");
    counterCard.className = "card";

    const counterHead = document.createElement("div");
    counterHead.className = "card-header";
    counterHead.style.alignItems = "center";
    const counterTitle = document.createElement("h2");
    counterTitle.className = "card-title";
    counterTitle.textContent = "当班数据统计";
    const copyChecklistBtn = document.createElement("button");
    copyChecklistBtn.type = "button";
    copyChecklistBtn.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    copyChecklistBtn.textContent = "复制填报清单";
    copyChecklistBtn.addEventListener("click", function () {
      const txt = buildNewSystemChecklistText(current);
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制新系统 23 项填报清单" : "复制失败，请检查剪贴板权限", ok ? "success" : "error");
      });
    });
    counterHead.appendChild(counterTitle);
    counterHead.appendChild(copyChecklistBtn);
    counterCard.appendChild(counterHead);

    // 4.0 顶部核心/自动联动汇总区（隐藏每日事件与检查服务区，仅保留需一眼看到的核心项）
    const linkedCorrected = computeLinkedConstructionCorrected(current.date, current.shiftKey);
    const displayCorrected = Math.max(sanitizeCount(current.dailySummary.constructionCorrected, false), linkedCorrected);
    const effectiveLegalDocs = getEffectiveLegalDocs(current.dailySummary, linkedComp.cases);
    const effAccTop = getEffectiveAccidentStats(current.dailySummary, linkedComp.cases);
    // 实时同步草稿显示值（确保折叠角标与导出一致）
    current.dailySummary.legalDocsIssued = effectiveLegalDocs;

    const autoGrid = document.createElement("div");
    autoGrid.className = "auto-stats-grid sys23-top-grid";

    [
      {
        label: "事故（宗）",
        value: effAccTop.total + " 宗",
        onClick: function () { activeSubTab = "compensation"; App.renderCurrentTab(); global.scrollTo(0, 0); }
      },
      {
        label: "开施工整改通知书",
        value: displayCorrected + " 份",
        onClick: function () { activeSubTab = "patrolChecks"; App.renderCurrentTab(); global.scrollTo(0, 0); }
      },
      {
        label: "路产赔补偿",
        value: "¥" + App.Utils.formatMoney(linkedComp.amount) + " / " + linkedComp.cases + "宗",
        onClick: function () { activeSubTab = "compensation"; App.renderCurrentTab(); global.scrollTo(0, 0); }
      }
    ].forEach(function (item) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "auto-stat-pill";
      const lbl = document.createElement("span");
      lbl.className = "auto-stat-label";
      lbl.textContent = item.label;
      const val = document.createElement("strong");
      val.className = "auto-stat-value";
      val.textContent = item.value;
      cell.appendChild(lbl);
      cell.appendChild(val);
      cell.addEventListener("click", item.onClick);
      autoGrid.appendChild(cell);
    });
    counterCard.appendChild(autoGrid);

    // 4.0b 高频单行紧凑区（- 0 +）
    const statStack = document.createElement("div");
    statStack.className = "section-stack";
    statStack.style.marginTop = "8px";
    statStack.style.gap = "6px";

    statStack.appendChild(
      createStatSingleCell({
        label: "处理路面障碍物",
        unit: "处",
        compact: true,
        value: current.dailySummary.roadObstacles,
        onChange: function (val) { current.dailySummary.roadObstacles = val; persistDraft(); }
      })
    );
    statStack.appendChild(
      createStatSingleCell({
        label: "帮助救障车",
        unit: "次",
        compact: true,
        value: current.dailySummary.brokenVehicleHelped,
        onChange: function (val) { current.dailySummary.brokenVehicleHelped = val; persistDraft(); }
      })
    );
    statStack.appendChild(
      createStatSingleCell({
        label: "检查桥涵",
        unit: "次",
        compact: true,
        value: current.dailySummary.bridgeChecks,
        onChange: function (val) { current.dailySummary.bridgeChecks = val; persistDraft(); }
      })
    );
    statStack.appendChild(
      createStatSingleCell({
        label: "劝离路肩停放车辆",
        unit: "辆",
        compact: true,
        value: current.dailySummary.shoulderVehicleRemoved,
        onChange: function (val) { current.dailySummary.shoulderVehicleRemoved = val; persistDraft(); }
      })
    );

    // 劝离行人：同一行左右拆分为「人」与「次」两个紧凑步进器
    const pedRow = document.createElement("div");
    pedRow.className = "gd-stat-cell is-compact sys23-ped-row";
    const pedLabel = document.createElement("span");
    pedLabel.className = "gd-stat-label";
    pedLabel.textContent = "劝离行人";
    const pedCtrls = document.createElement("div");
    pedCtrls.className = "sys23-ped-ctrls";

    function createMiniStepper(unitText, initVal, onChange) {
      const box = document.createElement("div");
      box.className = "sys23-mini-stepper";
      const u = document.createElement("span");
      u.className = "gd-stat-unit-inline";
      u.textContent = unitText;
      let v = sanitizeCount(initVal, false);
      const m = document.createElement("button");
      m.type = "button";
      m.className = "gd-step-btn sys23-mini-btn";
      m.textContent = "−";
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = "0";
      inp.className = "gd-num-input sys23-mini-input";
      inp.value = String(v);
      const p = document.createElement("button");
      p.type = "button";
      p.className = "gd-step-btn is-plus sys23-mini-btn";
      p.textContent = "+";
      function sync(next) {
        v = sanitizeCount(next, false);
        inp.value = String(v);
        onChange(v);
      }
      m.addEventListener("click", function () { sync(v - 1); });
      p.addEventListener("click", function () { sync(v + 1); });
      inp.addEventListener("input", function () { v = inp.value === "" ? 0 : sanitizeCount(inp.value, false); onChange(v); });
      inp.addEventListener("blur", function () { sync(v); });
      box.appendChild(u);
      box.appendChild(m);
      box.appendChild(inp);
      box.appendChild(p);
      return box;
    }

    pedCtrls.appendChild(createMiniStepper("人", current.dailySummary.pedestriansRemoved, function (val) {
      current.dailySummary.pedestriansRemoved = val; persistDraft();
    }));
    pedCtrls.appendChild(createMiniStepper("次", current.dailySummary.pedestriansRemovedTimes, function (val) {
      current.dailySummary.pedestriansRemovedTimes = val; persistDraft();
    }));
    pedRow.appendChild(pedLabel);
    pedRow.appendChild(pedCtrls);
    statStack.appendChild(pedRow);

    counterCard.appendChild(statStack);

    // 4.0c 低频 14 项系统统计（默认收起，紧凑 2 列网格）
    const lowFreqItems = [
      { key: "medianBarrierRestored", label: "恢复中央活动栏杆" },
      { key: "diversionCount", label: "分流" },
      { key: "bridgeDebrisCleared", label: "清理桥下杂物" },
      { key: "stopWorkNotices", label: "开停工整改通知书" },
      { key: "illegalBuildChecked", label: "查处违章建筑" },
      { key: "illegalBuildRemoved", label: "拆除违章建筑" },
      { key: "illegalAdChecked", label: "查处违章设置广告" },
      { key: "illegalAdRemoved", label: "拆除违章广告" },
      { key: "otherViolations", label: "其他违章行为" },
      { key: "publicityEvents", label: "组织宣传" },
      { key: "facilitiesRecovered", label: "收回交通设施" },
      { key: "insuranceCases", label: "保险案件宗数" },
      { key: "serviceAreaNotices", label: "发送服务区整改通知" },
      { key: "rescueNotices", label: "发送拯救整改通知" }
    ];
    const lowFilledCount = lowFreqItems.filter(function (it) {
      return sanitizeCount(current.dailySummary[it.key], false) > 0;
    }).length;
    const lowDetails = document.createElement("details");
    lowDetails.className = "issue-collapse-filter";
    lowDetails.style.marginTop = "8px";
    const lowSummary = document.createElement("summary");
    function refreshLowSummary() {
      const c = lowFreqItems.filter(function (it) {
        return sanitizeCount(current.dailySummary[it.key], false) > 0;
      }).length;
      lowSummary.textContent = "展开更多系统统计项（已填 " + c + " 项）";
    }
    refreshLowSummary();
    lowDetails.appendChild(lowSummary);

    const lowGrid = document.createElement("div");
    lowGrid.className = "sys23-low-grid";
    lowFreqItems.forEach(function (it) {
      lowGrid.appendChild(
        createStatSingleCell({
          label: it.label,
          unit: "",
          compact: true,
          value: current.dailySummary[it.key],
          onChange: function (val) {
            current.dailySummary[it.key] = val;
            refreshLowSummary();
            persistDraft();
          }
        })
      );
    });
    lowDetails.appendChild(lowGrid);
    counterCard.appendChild(lowDetails);

    // 可折叠「手动微调」：仅在需临时覆盖自动联动值时展开
    const tuneDetails = document.createElement("details");
    tuneDetails.className = "issue-collapse-filter";
    tuneDetails.style.marginTop = "8px";
    tuneDetails.style.marginBottom = "10px";
    const tuneSummary = document.createElement("summary");
    tuneSummary.textContent = "手动微调自动联动项（报修缺陷 / 检查施工点 / 纠正违规）";
    tuneDetails.appendChild(tuneSummary);

    const tuneGrid = document.createElement("div");
    tuneGrid.className = "gd-summary-grid";
    tuneGrid.style.marginTop = "8px";
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "报修缺陷（微调）",
        unit: "处",
        value: current.dailySummary.facilityDefects,
        onChange: function (val) {
          current.dailySummary.facilityDefects = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "检查施工点（微调）",
        unit: "个",
        value: current.dailySummary.constructionChecked,
        onChange: function (val) {
          current.dailySummary.constructionChecked = val;
          persistDraft();
        }
      })
    );
    tuneGrid.appendChild(
      createStatSingleCell({
        label: "纠正违规（微调）",
        unit: "次",
        value: displayCorrected,
        onChange: function (val) {
          current.dailySummary.constructionCorrected = val;
          persistDraft();
        }
      })
    );
    tuneDetails.appendChild(tuneGrid);
    counterCard.appendChild(tuneDetails);

    // 4.1 其余 10 项统计与撞障碍物记录收缩栏（默认折叠，导出时仍自动剔除 0 值）
    const currentHits = normalizeObstacleHits(current.obstacleHits);
    current.obstacleHits = currentHits;

    const moreStatsDetails = document.createElement("details");
    moreStatsDetails.className = "shift-more-stats";
    moreStatsDetails.style.marginBottom = "14px";
    moreStatsDetails.open = moreStatsExpanded;
    moreStatsDetails.addEventListener("toggle", function () {
      moreStatsExpanded = moreStatsDetails.open;
    });

    const moreSummary = document.createElement("summary");
    moreSummary.className = "shift-more-stats-summary";
    const moreSummaryTitle = document.createElement("span");
    moreSummaryTitle.className = "shift-more-stats-title";
    moreSummaryTitle.textContent = "展开更多统计项（其他 10 项 · 撞障碍物记录）";
    const moreCountBadge = App.UI.createBadge("", "primary");
    moreCountBadge.classList.add("shift-more-stats-badge");

    function refreshMoreStatsBadge() {
      const filled = countNonZeroExtraStats(current.dailySummary) + (currentHits.length > 0 ? 1 : 0);
      if (filled > 0) {
        moreCountBadge.textContent = "已填 " + filled + " 项";
        moreCountBadge.hidden = false;
      } else {
        moreCountBadge.hidden = true;
      }
    }
    refreshMoreStatsBadge();

    moreSummary.appendChild(moreSummaryTitle);
    moreSummary.appendChild(moreCountBadge);
    moreStatsDetails.appendChild(moreSummary);

    function buildIntStepper(subTitle, initVal, onChg) {
      const box = document.createElement("div");
      box.className = "gd-pair-box";
      const sub = document.createElement("span");
      sub.className = "gd-pair-sub";
      sub.textContent = subTitle;
      box.appendChild(sub);

      const ctrl = document.createElement("div");
      ctrl.className = "gd-stepper is-compact";
      let v = sanitizeCount(initVal, false);

      const mBtn = document.createElement("button");
      mBtn.type = "button";
      mBtn.className = "gd-step-btn";
      mBtn.textContent = "−";

      const inp = document.createElement("input");
      inp.type = "number";
      inp.inputMode = "numeric";
      inp.min = "0";
      inp.step = "1";
      inp.className = "gd-num-input";
      inp.value = String(v);

      const pBtn = document.createElement("button");
      pBtn.type = "button";
      pBtn.className = "gd-step-btn is-plus";
      pBtn.textContent = "+";

      function apply(next) {
        v = sanitizeCount(next, false);
        inp.value = String(v);
        onChg(v);
      }
      mBtn.addEventListener("click", function () { apply(v - 1); });
      pBtn.addEventListener("click", function () { apply(v + 1); });
      inp.addEventListener("input", function () {
        v = inp.value === "" ? 0 : sanitizeCount(inp.value, false);
        onChg(v);
      });
      inp.addEventListener("blur", function () { apply(v); });

      ctrl.appendChild(mBtn);
      ctrl.appendChild(inp);
      ctrl.appendChild(pBtn);
      box.appendChild(ctrl);
      return box;
    }

    const moreGrid = document.createElement("div");
    moreGrid.className = "gd-summary-grid shift-more-stats-grid";

    // 扩展 1：发生交通事故 / 其中涉及路产损害（自动联动赔补偿案件，仅保留无路损事故补充）
    const accCell = document.createElement("div");
    accCell.className = "gd-stat-cell is-pair";
    accCell.style.gap = "6px";
    accCell.style.padding = "10px 12px";

    const accTopRow = document.createElement("div");
    accTopRow.style.display = "flex";
    accTopRow.style.alignItems = "center";
    accTopRow.style.justifyContent = "space-between";
    accTopRow.style.flexWrap = "wrap";
    accTopRow.style.gap = "8px";

    const accSummaryWrap = document.createElement("div");
    accSummaryWrap.style.display = "flex";
    accSummaryWrap.style.flexDirection = "column";
    accSummaryWrap.style.gap = "2px";

    const accTotalText = document.createElement("strong");
    accTotalText.style.fontSize = "15px";
    accTotalText.style.color = "var(--text-main)";

    const accSubText = document.createElement("span");
    accSubText.className = "text-muted";
    accSubText.style.fontSize = "12px";

    function refreshAccSummaryDisplay() {
      const eff = getEffectiveAccidentStats(current.dailySummary, linkedComp.cases);
      current.dailySummary.accidentRoadDamage = eff.roadDamage;
      current.dailySummary.accidentTotal = eff.total;
      accTotalText.textContent = "交通事故：" + eff.total + " 宗";
      accSubText.textContent = "其中涉及路产：" + eff.roadDamage + " 宗（自动联动）";
    }
    refreshAccSummaryDisplay();

    accSummaryWrap.appendChild(accTotalText);
    accSummaryWrap.appendChild(accSubText);

    const initAcc = getEffectiveAccidentStats(current.dailySummary, linkedComp.cases);
    const noDamageStepper = buildIntStepper("无路损补充（宗）", initAcc.noDamageExtra, function (val) {
      current.dailySummary.accidentNoDamageExtra = sanitizeCount(val, false);
      refreshAccSummaryDisplay();
      refreshMoreStatsBadge();
      persistDraft();
    });
    noDamageStepper.style.minWidth = "140px";

    accTopRow.appendChild(accSummaryWrap);
    accTopRow.appendChild(noDamageStepper);
    accCell.appendChild(accTopRow);

    const accHint = document.createElement("div");
    accHint.className = "text-muted";
    accHint.style.fontSize = "11px";
    accHint.textContent =
      "有路损案件已在保存赔补偿时自动计入交通事故与涉及路产，此处仅需手动补充极少数无路损事故";
    accCell.appendChild(accHint);
    moreGrid.appendChild(accCell);

    // 扩展 2：处理路产保险理赔案件（元 / 宗）
    const insCell = document.createElement("div");
    insCell.className = "gd-stat-cell is-pair";
    const insHead = document.createElement("div");
    insHead.className = "gd-stat-head";
    const insLabel = document.createElement("span");
    insLabel.className = "gd-stat-label";
    insLabel.textContent = "处理路产保险理赔案件";
    const insUnit = document.createElement("span");
    insUnit.className = "gd-stat-unit";
    insUnit.textContent = "元 / 宗";
    insHead.appendChild(insLabel);
    insHead.appendChild(insUnit);
    insCell.appendChild(insHead);

    const insPair = document.createElement("div");
    insPair.className = "gd-pair-inputs";
    const insMoneyBox = document.createElement("div");
    insMoneyBox.className = "gd-pair-box";
    const insMoneySub = document.createElement("span");
    insMoneySub.className = "gd-pair-sub";
    insMoneySub.textContent = "金额（元）";
    const insMoneyInput = document.createElement("input");
    insMoneyInput.type = "number";
    insMoneyInput.inputMode = "decimal";
    insMoneyInput.min = "0";
    insMoneyInput.step = "0.01";
    insMoneyInput.className = "gd-num-input is-money";
    insMoneyInput.value = current.dailySummary.insuranceAmount ? String(current.dailySummary.insuranceAmount) : "0";
    insMoneyInput.addEventListener("input", function () {
      current.dailySummary.insuranceAmount = insMoneyInput.value === "" ? 0 : sanitizeCount(insMoneyInput.value, true);
      refreshMoreStatsBadge();
      persistDraft();
    });
    insMoneyInput.addEventListener("blur", function () {
      insMoneyInput.value = String(sanitizeCount(current.dailySummary.insuranceAmount, true));
    });
    insMoneyBox.appendChild(insMoneySub);
    insMoneyBox.appendChild(insMoneyInput);

    const insSlash = document.createElement("span");
    insSlash.className = "gd-pair-slash";
    insSlash.textContent = "/";

    insPair.appendChild(insMoneyBox);
    insPair.appendChild(insSlash);
    insPair.appendChild(
      buildIntStepper("宗数（宗）", current.dailySummary.insuranceCases, function (val) {
        current.dailySummary.insuranceCases = val;
        refreshMoreStatsBadge();
        persistDraft();
      })
    );
    insCell.appendChild(insPair);
    moreGrid.appendChild(insCell);

    // 扩展 3~10：单数值步进项
    [
      { key: "illegalFound", label: "发现违法行为", unit: "宗" },
      { key: "illegalCorrected", label: "纠正违法行为", unit: "宗" },
      { key: "brokenVehicleHelped", label: "帮助故障车", unit: "辆" },
      { key: "enforcementNotified", label: "告知交通综合行政执法局处理案件", unit: "宗" },
      {
        key: "legalDocsIssued",
        label: linkedComp.cases > 0
          ? "发出法律文书（随赔补偿自动联动 +" + linkedComp.cases + "）"
          : "发出法律文书（随赔补偿自动联动）",
        unit: "份",
        value: effectiveLegalDocs,
        onChange: function (val) {
          const safeVal = sanitizeCount(val, false);
          current.dailySummary.legalDocsManual = Math.max(0, safeVal - linkedComp.cases);
          current.dailySummary.legalDocsIssued = linkedComp.cases + current.dailySummary.legalDocsManual;
        }
      },
      { key: "pedestriansRemoved", label: "劝离行人", unit: "人/次" },
      { key: "medianBarrierRestored", label: "恢复中央活动栏杆", unit: "处" },
      { key: "diversionCount", label: "分流次数", unit: "次" },
      { key: "rushGateCount", label: "冲卡车处置", unit: "次" }
    ].forEach(function (item) {
      moreGrid.appendChild(
        createStatSingleCell({
          label: item.label,
          unit: item.unit,
          value: item.value !== undefined ? item.value : current.dailySummary[item.key],
          onChange: function (val) {
            if (typeof item.onChange === "function") {
              item.onChange(val);
            } else {
              current.dailySummary[item.key] = val;
            }
            refreshMoreStatsBadge();
            persistDraft();
          }
        })
      );
    });

    moreStatsDetails.appendChild(moreGrid);

    // 4.2 车辆撞障碍物记录（收纳在更多统计项收缩栏内，紧凑排版）
    const obsSection = document.createElement("div");
    obsSection.className = "shift-more-obs-section";

    const obsHead = document.createElement("div");
    obsHead.className = "form-label-row shift-compact-head";

    const obsLabel = document.createElement("span");
    obsLabel.className = "form-label";
    obsLabel.textContent = "车辆撞障碍物记录（" + currentHits.length + " 起）";

    const addObsBtn = document.createElement("button");
    addObsBtn.type = "button";
    addObsBtn.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    addObsBtn.textContent = "+ 添加记录";
    addObsBtn.addEventListener("click", function () {
      openObstacleHitModal(current, null, -1);
    });

    obsHead.appendChild(obsLabel);
    obsHead.appendChild(addObsBtn);
    obsSection.appendChild(obsHead);

    if (currentHits.length === 0) {
      const obsEmpty = document.createElement("p");
      obsEmpty.className = "shift-compact-empty";
      obsEmpty.textContent = "本班暂无记录";
      obsSection.appendChild(obsEmpty);
    } else {
      const obsList = document.createElement("div");
      obsList.className = "section-stack shift-compact-list";
      currentHits.forEach(function (hit, idx) {
        const itemEl = document.createElement("div");
        itemEl.className = "obstacle-item is-compact";

        const headRow = document.createElement("div");
        headRow.className = "obstacle-item-compact-row";

        const infoCol = document.createElement("div");
        infoCol.className = "obstacle-item-compact-info";
        const infoParts = [
          hit.plate + (hit.time ? " · " + hit.time : ""),
          hit.stake || "",
          hit.obstacle || "",
          hit.note || ""
        ].filter(Boolean);
        infoCol.textContent = infoParts.join(" | ");

        const btnGroup = document.createElement("div");
        btnGroup.className = "obstacle-item-compact-ops";

        const ideaBtn = document.createElement("button");
        ideaBtn.type = "button";
        ideaBtn.className = "btn btn-sm btn-secondary shift-compact-op-btn";
        ideaBtn.textContent = "记灵感";
        ideaBtn.addEventListener("click", function () {
          if (App.Modules && App.Modules["news-ideas"]) {
            const timeText = [current.date || App.Utils.formatDateOnly(new Date()), hit.time].filter(Boolean).join(" ");
            const detailParts = [
              "涉事车牌：" + hit.plate,
              hit.obstacle ? "障碍物：" + hit.obstacle : "",
              hit.note ? "现场情况：" + hit.note : ""
            ].filter(Boolean);
            App.Modules["news-ideas"].openIdeaModal({
              title: (hit.stake ? hit.stake + " " : "") + "快速处置" + (hit.obstacle || "路面障碍物"),
              category: "应急处突",
              time: timeText,
              location: hit.stake || "",
              highlights: detailParts.join("；")
            });
          }
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline shift-compact-op-btn";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openObstacleHitModal(current, hit, idx);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          if (App.ImageStore && Array.isArray(hit.imageIds) && hit.imageIds.length > 0) {
            App.ImageStore.deleteImages(hit.imageIds);
          }
          current.obstacleHits.splice(idx, 1);
          persistDraft();
          App.renderCurrentTab();
        });

        const copyScriptBtn = document.createElement("button");
        copyScriptBtn.type = "button";
        copyScriptBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        copyScriptBtn.textContent = "复制话术";
        copyScriptBtn.addEventListener("click", function () {
          App.Utils.copyText(buildObstacleScript(hit, idx + 1)).then(function (ok) {
            App.UI.showToast(ok ? "已复制标准话术" : "复制失败", ok ? "success" : "error");
          });
        });

        btnGroup.appendChild(copyScriptBtn);
        btnGroup.appendChild(ideaBtn);
        btnGroup.appendChild(editBtn);
        btnGroup.appendChild(delBtn);
        headRow.appendChild(infoCol);
        headRow.appendChild(btnGroup);
        itemEl.appendChild(headRow);

        const hitStrip = App.UI.createImageStrip({
          imageIds: hit.imageIds,
          onDeleteImage: function (deletedId) {
            hit.imageIds = (hit.imageIds || []).filter(function (id) {
              return id !== deletedId;
            });
            if (App.ImageStore) {
              App.ImageStore.deleteImage(deletedId);
            }
            persistDraft();
            App.renderCurrentTab();
            App.UI.showToast("已删除该现场照片", "info");
          }
        });
        if (hitStrip) {
          itemEl.appendChild(hitStrip);
        }

        obsList.appendChild(itemEl);
      });
      obsSection.appendChild(obsList);
    }
    moreStatsDetails.appendChild(obsSection);

    // 4.3 冲卡车处置记录（紧凑排版，方便晚班交接与汇报汇总）
    const rushSection = document.createElement("div");
    rushSection.className = "shift-compact-section";
    const currentRushes = normalizeRushGateLogs(current.rushGateLogs);
    current.rushGateLogs = currentRushes;

    const rushHead = document.createElement("div");
    rushHead.className = "form-label-row shift-compact-head";
    const rushLabel = document.createElement("span");
    rushLabel.className = "form-label";
    rushLabel.textContent = "冲卡车处置记录（" + currentRushes.length + " 起）";

    const addRushBtn = document.createElement("button");
    addRushBtn.type = "button";
    addRushBtn.className = "btn btn-sm btn-secondary shift-compact-pill-btn";
    addRushBtn.textContent = "+ 添加冲卡记录";
    addRushBtn.addEventListener("click", function () {
      openRushGateModal(current, null, -1);
    });
    rushHead.appendChild(rushLabel);
    rushHead.appendChild(addRushBtn);
    rushSection.appendChild(rushHead);

    if (currentRushes.length === 0) {
      const rushEmpty = document.createElement("p");
      rushEmpty.className = "shift-compact-empty";
      rushEmpty.textContent = "本班暂无记录";
      rushSection.appendChild(rushEmpty);
    } else {
      const rushList = document.createElement("div");
      rushList.className = "section-stack shift-compact-list";
      currentRushes.forEach(function (r, idx) {
        const itemEl = document.createElement("div");
        itemEl.className = "obstacle-item is-compact";

        const hRow = document.createElement("div");
        hRow.className = "obstacle-item-compact-row";

        const infoCol = document.createElement("div");
        infoCol.className = "obstacle-item-compact-info";
        const parts = [
          (r.tollStation || "收费站") + (r.reportTime ? " · " + r.reportTime : ""),
          r.vehicleDesc || "",
          r.lane || ""
        ].filter(Boolean);
        infoCol.textContent = parts.join(" | ");

        const bGrp = document.createElement("div");
        bGrp.className = "obstacle-item-compact-ops";

        const cpBtn = document.createElement("button");
        cpBtn.type = "button";
        cpBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        cpBtn.textContent = "复制话术";
        cpBtn.addEventListener("click", function () {
          App.Utils.copyText(buildRushGateScript(r)).then(function (ok) {
            App.UI.showToast(ok ? "已复制冲卡车话术" : "复制失败", ok ? "success" : "error");
          });
        });

        const edBtn = document.createElement("button");
        edBtn.type = "button";
        edBtn.className = "btn btn-sm btn-outline shift-compact-op-btn";
        edBtn.textContent = "编辑";
        edBtn.addEventListener("click", function () {
          openRushGateModal(current, r, idx);
        });

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        dlBtn.textContent = "删除";
        dlBtn.addEventListener("click", function () {
          current.rushGateLogs.splice(idx, 1);
          if (current.dailySummary.rushGateCount > 0) {
            current.dailySummary.rushGateCount -= 1;
          }
          persistDraft();
          App.renderCurrentTab();
        });

        bGrp.appendChild(cpBtn);
        bGrp.appendChild(edBtn);
        bGrp.appendChild(dlBtn);
        hRow.appendChild(infoCol);
        hRow.appendChild(bGrp);
        itemEl.appendChild(hRow);
        rushList.appendChild(itemEl);
      });
      rushSection.appendChild(rushList);
    }
    moreStatsDetails.appendChild(rushSection);
    counterCard.appendChild(moreStatsDetails);

    // 若备注中已存在旧的自动移交行，按最新施工撤场状态静默同步一次（移除已撤场项）
    const patrolModForNote = App.Modules && App.Modules["patrol-checks"];
    if (
      patrolModForNote &&
      typeof patrolModForNote.buildConstructionHandoverLines === "function" &&
      String(current.handoverNote || "")
        .split(/\r?\n/)
        .some(function (l) { return AUTO_HANDOVER_LINE_RE.test(l.trim()); })
    ) {
      const synced = mergeHandoverLinesIntoNote(
        current.handoverNote,
        patrolModForNote.buildConstructionHandoverLines(current.shiftKey)
      );
      if (synced !== current.handoverNote) {
        current.handoverNote = synced;
        persistDraft();
      }
    }

    const handoverGroup = document.createElement("div");
    handoverGroup.className = "form-group";

    const handoverHead = document.createElement("div");
    handoverHead.className = "form-label-row shift-handover-head";

    const handoverLabel = document.createElement("label");
    handoverLabel.className = "form-label";
    handoverLabel.htmlFor = "shift-handover-note";
    handoverLabel.textContent = "交接班备注";

    const fillHandoverBtn = document.createElement("button");
    fillHandoverBtn.type = "button";
    fillHandoverBtn.className = "btn btn-sm btn-outline shift-compact-pill-btn";
    fillHandoverBtn.textContent = "一键填入未撤场施工";

    const handoverInput = document.createElement("textarea");
    handoverInput.id = "shift-handover-note";
    handoverInput.className = "form-control";
    handoverInput.placeholder = "记录需下一班重点跟进的隐患、未闭环施工或特殊情况...";
    handoverInput.value = current.handoverNote || "";
    handoverInput.addEventListener("input", function () {
      current.handoverNote = handoverInput.value;
      persistDraft();
    });

    fillHandoverBtn.addEventListener("click", function () {
      const pMod = App.Modules && App.Modules["patrol-checks"];
      const autoLines =
        pMod && typeof pMod.buildConstructionHandoverLines === "function"
          ? pMod.buildConstructionHandoverLines(current.shiftKey)
          : [];
      const nextNote = mergeHandoverLinesIntoNote(handoverInput.value, autoLines);
      current.handoverNote = nextNote;
      handoverInput.value = nextNote;
      persistDraft();
      if (autoLines.length > 0) {
        App.UI.showToast("已更新 " + autoLines.length + " 条未撤场施工移交文案", "success");
      } else {
        App.UI.showToast("当前暂无未撤场占道施工点，已清理旧移交文案", "info");
      }
    });

    handoverHead.appendChild(handoverLabel);
    handoverHead.appendChild(fillHandoverBtn);
    handoverGroup.appendChild(handoverHead);
    handoverGroup.appendChild(handoverInput);
    counterCard.appendChild(handoverGroup);

    const attachRow = document.createElement("label");
    attachRow.className = "inline-check-row";
    attachRow.style.marginBottom = "8px";
    const attachCb = document.createElement("input");
    attachCb.type = "checkbox";
    attachCb.className = "routine-checkbox";
    attachCb.style.marginTop = "0";
    attachCb.checked = includeOpenIssuesOnCopy;
    attachCb.addEventListener("change", function () {
      includeOpenIssuesOnCopy = attachCb.checked;
    });
    const attachText = document.createElement("span");
    attachText.textContent = "复制交接班报告时附带「未闭环事件清单」（供下一班粘贴导入）";
    attachRow.appendChild(attachCb);
    attachRow.appendChild(attachText);
    counterCard.appendChild(attachRow);

    const attachSitesRow = document.createElement("label");
    attachSitesRow.className = "inline-check-row";
    attachSitesRow.style.marginBottom = "12px";
    const attachSitesCb = document.createElement("input");
    attachSitesCb.type = "checkbox";
    attachSitesCb.className = "routine-checkbox";
    attachSitesCb.style.marginTop = "0";
    attachSitesCb.checked = includeActiveConstructionOnCopy;
    attachSitesCb.addEventListener("change", function () {
      includeActiveConstructionOnCopy = attachSitesCb.checked;
    });
    const attachSitesText = document.createElement("span");
    attachSitesText.textContent = "复制交接班报告时附带「在施/待查施工点」（中班交接次日施工计划时可勾选）";
    attachSitesRow.appendChild(attachSitesCb);
    attachSitesRow.appendChild(attachSitesText);
    counterCard.appendChild(attachSitesRow);

    const actionRow = document.createElement("div");
    actionRow.className = "form-row-2";

    function validateBeforeAction() {
      const summary = calculateMileageSummary(current);
      if (summary.hasNegative) {
        App.UI.showToast("存在车辆交班公里数小于接班公里数，请先修正", "warning");
        return false;
      }
      return true;
    }

    /**
     * 检查巡查班公里数是否超出当前班次常规区间；若异常则弹窗请用户二次核对后再继续。
     * @returns {Promise<boolean>} true 表示正常或用户确认继续，false 表示返回修改
     */
    function confirmPatrolMileageIfAbnormal() {
      const summary = calculateMileageSummary(current);
      const warnings = [];
      summary.entries.forEach(function (entry) {
        if (!entry.hasRange || entry.isNegative) {
          return;
        }
        const check = checkPatrolMileageAnomaly(current.shiftKey, entry.distance, true);
        if (check.isAbnormal) {
          const vLabel = entry.vehicle && entry.vehicle.name ? "「" + entry.vehicle.name + "」" : "巡查班车辆";
          warnings.push(vLabel + check.reason);
        }
      });
      if (warnings.length === 0) {
        return Promise.resolve(true);
      }
      return App.UI.confirmDialog(
        "巡查里程异常提醒",
        warnings.join("；") + "。请核对接班/交班公里数是否填错，确定要继续吗？",
        {
          confirmText: "确认无误，继续",
          cancelText: "返回核对",
          danger: true
        }
      );
    }

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary btn-block";
    copyBtn.textContent = "一键复制交接班报告";
    copyBtn.addEventListener("click", function () {
      if (!validateBeforeAction()) {
        return;
      }
      confirmPatrolMileageIfAbnormal()
        .then(function (okToProceed) {
          if (!okToProceed) {
            return;
          }
          try {
            let reportText = buildHandoverReport(current);
            if (
              includeActiveConstructionOnCopy &&
              App.Modules &&
              App.Modules["patrol-checks"] &&
              typeof App.Modules["patrol-checks"].buildActiveConstructionHandoverBlock === "function"
            ) {
              const sitesBlock = App.Modules["patrol-checks"].buildActiveConstructionHandoverBlock();
              if (sitesBlock) {
                reportText += "\n\n" + sitesBlock;
              }
            }
            if (
              includeOpenIssuesOnCopy &&
              App.Modules &&
              App.Modules.issues &&
              typeof App.Modules.issues.buildOpenIssuesReport === "function"
            ) {
              const openIssuesText = App.Modules.issues.buildOpenIssuesReport(data && data.issues);
              if (openIssuesText) {
                reportText += "\n\n" + openIssuesText;
              }
            }
            App.Utils.copyText(reportText).then(function (ok) {
              App.UI.showToast(
                ok ? "已复制交接班报告" : "复制失败，请检查浏览器剪贴板权限",
                ok ? "success" : "error"
              );
            });
          } catch (err) {
            console.error("[luzheng] 生成或复制交接班报告失败:", err);
            App.UI.showToast("生成交接班报告失败：" + ((err && err.message) || "未知错误"), "error");
          }
        })
        .catch(function (err) {
          console.error("[luzheng] 交接班报告前置校验失败:", err);
          App.UI.showToast("复制失败：" + ((err && err.message) || "未知错误"), "error");
        });
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.textContent = current.editingId ? "保存修改" : "保存本班记录";
    saveBtn.addEventListener("click", function () {
      if (!validateBeforeAction()) {
        return;
      }
      confirmPatrolMileageIfAbnormal().then(function (okToProceed) {
        if (!okToProceed) {
          return;
        }
        const cleanedAll = normalizeVehicles(current).filter(function (v) {
          return v.name || v.startKm || v.endKm || v.directKm;
        });
        const mileageSummary = calculateMileageSummary({
          vehicles: cleanedAll
        });
        const ds = normalizeDailySummary(current);
        const compTotals = getLinkedCompensationTotals(
          current.date || App.Utils.formatDateOnly(new Date()),
          current.shiftKey,
          ds
        );
        applyCompensationLinkToSummary(ds, compTotals);
        const now = Date.now();

        const record = {
          id: current.editingId || App.Utils.generateId("shift"),
          date: current.date || App.Utils.formatDateOnly(new Date()),
          shiftKey: current.shiftKey,
          vehicles: cleanedAll,
          totalDistance: mileageSummary.total,
          mobilePeople: sanitizeCount(current.mobilePeople, false),
          dailySummary: ds,
          // 向后保留兼容字段
          constructionChecks: ds.constructionChecked,
          repairCount: ds.facilityDefects,
          obstacleHits: normalizeObstacleHits(current.obstacleHits),
          rushGateLogs: normalizeRushGateLogs(current.rushGateLogs),
          handoverNote: String(current.handoverNote || "").trim(),
          createdAt: now,
          updatedAt: now
        };

        if (!Array.isArray(data.shiftLogs)) {
          data.shiftLogs = [];
        }

        const wasEditing = Boolean(current.editingId);
        if (wasEditing) {
          data.shiftLogs = data.shiftLogs.map(function (item) {
            if (item.id === current.editingId) {
              record.createdAt = item.createdAt || now;
              return record;
            }
            return item;
          });
        } else {
          data.shiftLogs.unshift(record);
        }

        cancelDraftToast();
        if (App.Storage && App.Storage.clearShiftDraft) {
          App.Storage.clearShiftDraft();
        }
        draft = createDraft(current.shiftKey);
        App.commitData();
        App.UI.showToast(wasEditing ? "当班情况已更新" : "本班记录已保存", "success");
      });
    });

    const archiveNextBtn = document.createElement("button");
    archiveNextBtn.type = "button";
    archiveNextBtn.className = "btn btn-outline btn-block";
    archiveNextBtn.textContent = "归档本班并开启下一班";
    archiveNextBtn.addEventListener("click", function () {
      const cleanedAll = normalizeVehicles(current).filter(function (v) {
        return v.name || v.startKm || v.endKm || v.directKm;
      });
      const mileageSummary = calculateMileageSummary({ vehicles: cleanedAll });
      const ds = normalizeDailySummary(current);
      const dateStr = current.date || App.Utils.formatDateOnly(new Date());
      const compTotals = getLinkedCompensationTotals(dateStr, current.shiftKey, ds);
      applyCompensationLinkToSummary(ds, compTotals);
      const stats23 = buildShiftHistoryStats23(current, ds, compTotals, mileageSummary.total);
      const nonZeroCount = Object.keys(stats23).filter(function (k) {
        return Number(stats23[k]) > 0;
      }).length;
      const crewLabel = String(current.crewName || loadLastCrewName() || "A班").trim();
      const shiftMeta = SHIFT_MAP[current.shiftKey] || SHIFTS[0];
      const nextShiftKey = getNextShiftKey(current.shiftKey);
      const nextShiftMeta = SHIFT_MAP[nextShiftKey] || SHIFTS[0];

      App.UI.confirmDialog(
        "归档本班并开启下一班",
        "即将归档：" + dateStr + " " + shiftMeta.name + "（" + crewLabel + "）\n" +
          "巡查总里程：" + formatKm(mileageSummary.total) + " km · 非 0 统计项：" + nonZeroCount + " 项\n\n" +
          "确认后将写入「历史台账与汇总」，并仅归零本班统计与里程，切换到「" + nextShiftMeta.name + "」。\n" +
          "未撤场占道施工、未闭环服务区隐患与大队交办任务不会被清除。",
        { confirmText: "确认归档并开启下一班" }
      ).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const now = Date.now();
        const histRec = {
          id: App.Utils.generateId("hist"),
          date: dateStr,
          shiftKey: current.shiftKey,
          shiftName: shiftMeta.name,
          crewName: crewLabel,
          vehicles: cleanedAll,
          totalDistance: mileageSummary.total,
          mobilePeople: sanitizeCount(current.mobilePeople, false),
          dailySummary: ds,
          stats23: stats23,
          obstacleHits: normalizeObstacleHits(current.obstacleHits),
          rushGateLogs: normalizeRushGateLogs(current.rushGateLogs),
          handoverNote: String(current.handoverNote || "").trim(),
          archivedAt: new Date(now).toISOString(),
          createdAt: now,
          updatedAt: now
        };
        if (!Array.isArray(data.shiftHistory)) {
          data.shiftHistory = [];
        }
        data.shiftHistory.unshift(histRec);

        cancelDraftToast();
        if (App.Storage && App.Storage.clearShiftDraft) {
          App.Storage.clearShiftDraft();
        }
        draft = createDraft(nextShiftKey);
        draft.crewName = crewLabel;
        historyLedgerExpanded = true;
        App.commitData();
        App.UI.showToast("已归档「" + shiftMeta.name + "」并开启「" + nextShiftMeta.name + "」", "success");
      });
    });

    actionRow.appendChild(copyBtn);
    actionRow.appendChild(saveBtn);
    counterCard.appendChild(actionRow);
    const archiveRow = document.createElement("div");
    archiveRow.style.marginTop = "8px";
    archiveRow.appendChild(archiveNextBtn);
    counterCard.appendChild(archiveRow);
    wrap.appendChild(counterCard);

    // ==================== 4.8 历史班次台账与汇总（按 shiftHistory 独立归档，支持班组/班次/日期筛选与 CSV 导出） ====================
    const allHistory = Array.isArray(data.shiftHistory) ? data.shiftHistory.slice() : [];
    const ledgerCard = document.createElement("section");
    ledgerCard.className = "card";

    const ledgerHead = document.createElement("div");
    ledgerHead.className = "card-header";
    ledgerHead.style.marginBottom = "0";
    ledgerHead.style.gap = "8px";

    const ledgerTitle = document.createElement("h2");
    ledgerTitle.className = "card-title";
    ledgerTitle.textContent = "历史台账与汇总（" + allHistory.length + "）";

    const ledgerOps = document.createElement("div");
    ledgerOps.className = "badge-row";

    const ledgerToggleBtn = document.createElement("button");
    ledgerToggleBtn.type = "button";
    ledgerToggleBtn.className = "btn btn-sm btn-outline";
    ledgerToggleBtn.textContent = historyLedgerExpanded ? "收起 ▲" : "展开 ▼";

    ledgerOps.appendChild(ledgerToggleBtn);
    ledgerHead.appendChild(ledgerTitle);
    ledgerHead.appendChild(ledgerOps);
    ledgerCard.appendChild(ledgerHead);

    const ledgerBody = document.createElement("div");
    ledgerBody.className = "section-stack";
    ledgerBody.style.marginTop = "10px";
    ledgerBody.hidden = !historyLedgerExpanded;
    ledgerBody.style.display = historyLedgerExpanded ? "flex" : "none";

    ledgerToggleBtn.addEventListener("click", function () {
      historyLedgerExpanded = !historyLedgerExpanded;
      ledgerBody.hidden = !historyLedgerExpanded;
      ledgerBody.style.display = historyLedgerExpanded ? "flex" : "none";
      ledgerToggleBtn.textContent = historyLedgerExpanded ? "收起 ▲" : "展开 ▼";
    });

    // 计算日期范围
    const nowDt = new Date();
    const monthPrefix = nowDt.getFullYear() + "-" + String(nowDt.getMonth() + 1).padStart(2, "0");
    const lastMonthDt = new Date(nowDt.getFullYear(), nowDt.getMonth() - 1, 1);
    const lastMonthPrefix = lastMonthDt.getFullYear() + "-" + String(lastMonthDt.getMonth() + 1).padStart(2, "0");

    const filterRow = document.createElement("div");
    filterRow.className = "form-row-2";

    const rangeSel = document.createElement("select");
    rangeSel.className = "form-control";
    [
      { v: "month", l: "本月" },
      { v: "lastMonth", l: "上月" },
      { v: "all", l: "全部日期" },
      { v: "custom", l: "自定义范围" }
    ].forEach(function (o) {
      const opt = document.createElement("option");
      opt.value = o.v;
      opt.textContent = o.l;
      rangeSel.appendChild(opt);
    });
    rangeSel.value = histRangePreset;
    rangeSel.addEventListener("change", function () {
      histRangePreset = rangeSel.value;
      App.renderCurrentTab();
    });

    const crewFilterSel = document.createElement("select");
    crewFilterSel.className = "form-control";
    const crewSet = new Set(getCrewPresets());
    allHistory.forEach(function (h) { if (h && h.crewName) crewSet.add(h.crewName); });
    const allCrewOpt = document.createElement("option");
    allCrewOpt.value = "ALL";
    allCrewOpt.textContent = "全部班组 / 记录人";
    crewFilterSel.appendChild(allCrewOpt);
    Array.from(crewSet).forEach(function (c) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      crewFilterSel.appendChild(opt);
    });
    crewFilterSel.value = histCrewFilter;
    crewFilterSel.addEventListener("change", function () {
      histCrewFilter = crewFilterSel.value;
      App.renderCurrentTab();
    });

    filterRow.appendChild(rangeSel);
    filterRow.appendChild(crewFilterSel);
    ledgerBody.appendChild(filterRow);

    const filterRow2 = document.createElement("div");
    filterRow2.className = "form-row-2";
    const shiftFilterSel = document.createElement("select");
    shiftFilterSel.className = "form-control";
    [
      { v: "ALL", l: "全部班次" },
      { v: "morning", l: "早班" },
      { v: "middle", l: "中班" },
      { v: "night", l: "晚班" }
    ].forEach(function (o) {
      const opt = document.createElement("option");
      opt.value = o.v;
      opt.textContent = o.l;
      shiftFilterSel.appendChild(opt);
    });
    shiftFilterSel.value = histShiftFilter;
    shiftFilterSel.addEventListener("change", function () {
      histShiftFilter = shiftFilterSel.value;
      App.renderCurrentTab();
    });

    const exportLedgerCsvBtn = document.createElement("button");
    exportLedgerCsvBtn.type = "button";
    exportLedgerCsvBtn.className = "btn btn-secondary btn-block";
    exportLedgerCsvBtn.textContent = "导出 CSV";

    filterRow2.appendChild(shiftFilterSel);
    filterRow2.appendChild(exportLedgerCsvBtn);
    ledgerBody.appendChild(filterRow2);

    if (histRangePreset === "custom") {
      const customDateRow = document.createElement("div");
      customDateRow.className = "form-row-2";
      const sIn = document.createElement("input");
      sIn.type = "date";
      sIn.className = "form-control";
      sIn.value = histCustomStart;
      sIn.addEventListener("change", function () { histCustomStart = sIn.value; App.renderCurrentTab(); });
      const eIn = document.createElement("input");
      eIn.type = "date";
      eIn.className = "form-control";
      eIn.value = histCustomEnd;
      eIn.addEventListener("change", function () { histCustomEnd = eIn.value; App.renderCurrentTab(); });
      customDateRow.appendChild(sIn);
      customDateRow.appendChild(eIn);
      ledgerBody.appendChild(customDateRow);
    }

    const filteredHistory = allHistory.filter(function (h) {
      if (!h) return false;
      const dStr = String(h.date || "");
      if (histRangePreset === "month" && dStr.indexOf(monthPrefix) !== 0) return false;
      if (histRangePreset === "lastMonth" && dStr.indexOf(lastMonthPrefix) !== 0) return false;
      if (histRangePreset === "custom") {
        if (histCustomStart && dStr < histCustomStart) return false;
        if (histCustomEnd && dStr > histCustomEnd) return false;
      }
      if (histCrewFilter !== "ALL" && String(h.crewName || "") !== histCrewFilter) return false;
      if (histShiftFilter !== "ALL" && String(h.shiftKey || "") !== histShiftFilter) return false;
      return true;
    }).sort(function (a, b) {
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    exportLedgerCsvBtn.addEventListener("click", function () {
      exportShiftHistoryCsv(filteredHistory);
    });

    // 汇总卡片
    let sumKm = 0;
    let sumObs = 0;
    let sumSites = 0;
    let sumAcc = 0;
    let sumCompAmt = 0;
    let sumCompCases = 0;
    let sumLegal = 0;
    let sumRush = 0;
    let sumSa = 0;
    filteredHistory.forEach(function (h) {
      const st = h.stats23 || {};
      sumKm += Number(st.巡查总里程km || h.totalDistance || 0);
      sumObs += Number(st.处理路面障碍物处 || 0);
      sumSites += Number(st.检查施工点个 || 0);
      sumAcc += Number(st.交通事故宗 || 0);
      sumCompAmt += Number(st.路产赔补偿元 || 0);
      sumCompCases += Number(st.路产赔补偿宗 || 0);
      sumLegal += Number(st.发出法律文书份 || 0);
      sumRush += Number(st.冲卡车处置次 || 0);
      sumSa += Number(st.检查服务区 || 0);
    });

    const sumGrid = document.createElement("div");
    sumGrid.className = "auto-stats-grid";
    [
      { l: "归档班次", v: filteredHistory.length + " 班" },
      { l: "总巡查里程", v: formatKm(sumKm) + " km" },
      { l: "路产赔补偿", v: "¥" + App.Utils.formatMoney(sumCompAmt) + " / " + sumCompCases + "宗" },
      { l: "施工/服务区", v: sumSites + " 个 / " + sumSa + " 次" },
      { l: "障碍物/冲卡", v: sumObs + " 处 / " + sumRush + " 次" },
      { l: "事故/法律文书", v: sumAcc + " 宗 / " + sumLegal + " 份" }
    ].forEach(function (m) {
      const pill = document.createElement("div");
      pill.className = "auto-stat-pill";
      pill.style.cursor = "default";
      const ml = document.createElement("span");
      ml.className = "auto-stat-label";
      ml.textContent = m.l;
      const mv = document.createElement("strong");
      mv.className = "auto-stat-value";
      mv.textContent = m.v;
      pill.appendChild(ml);
      pill.appendChild(mv);
      sumGrid.appendChild(pill);
    });
    ledgerBody.appendChild(sumGrid);

    if (filteredHistory.length === 0) {
      const emp = document.createElement("p");
      emp.className = "shift-compact-empty";
      emp.textContent = "当前筛选条件下暂无已归档班次记录。点击上方「归档本班并开启下一班」即可生成独立台账。";
      ledgerBody.appendChild(emp);
    } else {
      filteredHistory.forEach(function (h) {
        const sMeta = SHIFT_MAP[h.shiftKey] || SHIFTS[0];
        const st = h.stats23 || {};
        const item = document.createElement("div");
        item.className = "obstacle-item is-compact";
        const row = document.createElement("div");
        row.className = "obstacle-item-compact-row";
        const info = document.createElement("div");
        info.className = "obstacle-item-compact-info";
        info.textContent =
          (h.date || "") + " · " + sMeta.name + " · " + (h.crewName || "未填") +
          " | " + formatKm(Number(st.巡查总里程km || h.totalDistance || 0)) + " km" +
          " | 障碍" + (st.处理路面障碍物处 || 0) + " 施工" + (st.检查施工点个 || 0) + " 事故" + (st.交通事故宗 || 0);
        const ops = document.createElement("div");
        ops.className = "obstacle-item-compact-ops";

        const copyHistBtn = document.createElement("button");
        copyHistBtn.type = "button";
        copyHistBtn.className = "btn btn-sm btn-primary shift-compact-op-btn";
        copyHistBtn.textContent = "复制清单";
        copyHistBtn.addEventListener("click", function () {
          App.Utils.copyText(formatHistoryChecklistText(h)).then(function (ok) {
            App.UI.showToast(ok ? "已复制该班归档填报清单" : "复制失败", ok ? "success" : "error");
          });
        });

        const delHistBtn = document.createElement("button");
        delHistBtn.type = "button";
        delHistBtn.className = "btn btn-sm btn-danger-outline shift-compact-op-btn";
        delHistBtn.textContent = "删除";
        delHistBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除归档记录", "确认删除 " + (h.date || "") + " " + sMeta.name + "（" + (h.crewName || "") + "）的归档记录？", {
            confirmText: "确认删除",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            data.shiftHistory = (data.shiftHistory || []).filter(function (x) { return x && x.id !== h.id; });
            App.commitData();
            App.UI.showToast("已删除该条归档记录", "info");
          });
        });

        ops.appendChild(copyHistBtn);
        ops.appendChild(delHistBtn);
        row.appendChild(info);
        row.appendChild(ops);
        item.appendChild(row);
        ledgerBody.appendChild(item);
      });
    }

    ledgerCard.appendChild(ledgerBody);
    wrap.appendChild(ledgerCard);

    // ==================== 5. 历史当班情况台账（按日期倒序） ====================
    const sortedLogs = getSortedLogs(data.shiftLogs);
    const historyHeadCard = document.createElement("section");
    historyHeadCard.className = "card";
    const historyHeadRow = document.createElement("div");
    historyHeadRow.className = "card-header";
    historyHeadRow.style.marginBottom = "0";
    const historyTitle = document.createElement("h2");
    historyTitle.className = "card-title";
    historyTitle.textContent = "历史当班情况台账（" + sortedLogs.length + "）";
    const rangeSummaryBtn = document.createElement("button");
    rangeSummaryBtn.type = "button";
    rangeSummaryBtn.className = "btn btn-sm btn-primary";
    rangeSummaryBtn.textContent = "月度 / 区间汇总";
    rangeSummaryBtn.addEventListener("click", function () {
      openRangeSummaryModal();
    });
    historyHeadRow.appendChild(historyTitle);
    historyHeadRow.appendChild(rangeSummaryBtn);
    historyHeadCard.appendChild(historyHeadRow);
    wrap.appendChild(historyHeadCard);

    if (sortedLogs.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          "暂无当班情况历史记录",
          "在上方录入车辆公里数、机动班人数与核心数据后点击「保存本班记录」，即可长期留存。"
        )
      );
    } else {
      sortedLogs.forEach(function (rec) {
        const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
        const mileage = calculateMileageSummary(rec);
        const recHits = normalizeObstacleHits(rec.obstacleHits);
        const recWeekday = rec.date ? App.Utils.getWeekdayInfo(rec.date).label : "";
        const recDs = normalizeDailySummary(rec);
        const recComp = getLinkedCompensationTotals(rec.date, rec.shiftKey || shiftMeta.key, recDs);

        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";

        const titleWrap = document.createElement("div");
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent =
          (rec.date || "未填日期") + (recWeekday ? "（" + recWeekday + "）" : "") + " · " + shiftMeta.name;
        const subTime = document.createElement("div");
        subTime.className = "text-muted";
        subTime.textContent = shiftMeta.timeRange;
        titleWrap.appendChild(h3);
        titleWrap.appendChild(subTime);

        head.appendChild(titleWrap);
        head.appendChild(App.UI.createBadge("总计 " + formatKm(mileage.total) + " km", "primary"));
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        mileage.entries.forEach(function (entry, idx) {
          const v = entry.vehicle;
          const vSpan = document.createElement("span");
          const vName = v.name || "当班车" + (idx + 1);
          vSpan.textContent =
            vName +
            "：" +
            formatKm(entry.distance) +
            " km" +
            (entry.hasRange ? "（" + v.startKm + "→" + v.endKm + "）" : "");
          meta.appendChild(vSpan);
        });

        const peopleSpan = document.createElement("span");
        peopleSpan.textContent = "机动班：" + sanitizeCount(rec.mobilePeople, false) + "人";
        meta.appendChild(peopleSpan);

        mileage.mobileEntries.forEach(function (entry, idx) {
          const v = entry.vehicle;
          const mvSpan = document.createElement("span");
          const vName = v.name || "机动班车" + (idx + 1);
          mvSpan.textContent =
            "机动[" +
            vName +
            "]：" +
            formatKm(entry.distance) +
            " km" +
            (entry.hasRange ? "（" + v.startKm + "→" + v.endKm + "）" : "");
          meta.appendChild(mvSpan);
        });
        card.appendChild(meta);

        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.style.marginTop = "8px";
        badgeRow.appendChild(App.UI.createBadge("设施缺陷 " + recDs.facilityDefects + "处", "neutral"));
        badgeRow.appendChild(
          App.UI.createBadge(
            "检查施工 " +
              recDs.constructionChecked +
              "个" +
              (recDs.constructionCorrected > 0 ? "/纠违" + recDs.constructionCorrected + "次" : ""),
            "neutral"
          )
        );
        badgeRow.appendChild(App.UI.createBadge("障碍物 " + recDs.roadObstacles + "处", "neutral"));
        badgeRow.appendChild(
          App.UI.createBadge(
            "路产赔偿 ¥" + App.Utils.formatMoney(recComp.amount) + " / " + recComp.cases + "宗",
            recComp.cases > 0 ? "primary" : "neutral"
          )
        );
        const recEffAcc = getEffectiveAccidentStats(recDs, recComp.cases);
        if (recEffAcc.total > 0 || recEffAcc.roadDamage > 0) {
          badgeRow.appendChild(
            App.UI.createBadge("事故 " + recEffAcc.total + "宗/涉路产" + recEffAcc.roadDamage + "宗", "neutral")
          );
        }
        if (recDs.insuranceAmount > 0 || recDs.insuranceCases > 0) {
          badgeRow.appendChild(
            App.UI.createBadge("保险理赔 ¥" + App.Utils.formatMoney(recDs.insuranceAmount) + "/" + recDs.insuranceCases + "宗", "neutral")
          );
        }
        if (recDs.illegalFound > 0) {
          badgeRow.appendChild(App.UI.createBadge("发现违法 " + recDs.illegalFound + "宗", "neutral"));
        }
        if (recDs.illegalCorrected > 0) {
          badgeRow.appendChild(App.UI.createBadge("纠正违法 " + recDs.illegalCorrected + "宗", "neutral"));
        }
        if (recDs.brokenVehicleHelped > 0) {
          badgeRow.appendChild(App.UI.createBadge("帮故障车 " + recDs.brokenVehicleHelped + "辆", "neutral"));
        }
        if (recDs.enforcementNotified > 0) {
          badgeRow.appendChild(App.UI.createBadge("告知执法 " + recDs.enforcementNotified + "宗", "neutral"));
        }
        const recEffectiveLegalDocs = getEffectiveLegalDocs(recDs, recComp.cases);
        if (recEffectiveLegalDocs > 0) {
          badgeRow.appendChild(App.UI.createBadge("法律文书 " + recEffectiveLegalDocs + "份", "neutral"));
        }
        if (recDs.pedestriansRemoved > 0) {
          badgeRow.appendChild(App.UI.createBadge("劝离行人 " + recDs.pedestriansRemoved + "人次", "neutral"));
        }
        if (recDs.medianBarrierRestored > 0) {
          badgeRow.appendChild(App.UI.createBadge("活动栏杆 " + recDs.medianBarrierRestored + "处", "neutral"));
        }
        if (recDs.diversionCount > 0) {
          badgeRow.appendChild(App.UI.createBadge("分流 " + recDs.diversionCount + "次", "neutral"));
        }
        if (recDs.rushGateCount > 0) {
          badgeRow.appendChild(App.UI.createBadge("冲卡 " + recDs.rushGateCount + "次", "warning"));
        }
        if (recHits.length > 0) {
          badgeRow.appendChild(App.UI.createBadge("撞障碍物 " + recHits.length + "起", "warning"));
        }
        card.appendChild(badgeRow);

        if (recHits.length > 0) {
          const obsSummary = document.createElement("p");
          obsSummary.className = "card-note";
          obsSummary.textContent = formatObstacleSummary(recHits);
          card.appendChild(obsSummary);

          const histImageIds = [];
          recHits.forEach(function (h) {
            (h.imageIds || []).forEach(function (id) {
              if (histImageIds.indexOf(id) === -1) {
                histImageIds.push(id);
              }
            });
          });
          const histStrip = App.UI.createImageStrip({ imageIds: histImageIds });
          if (histStrip) {
            card.appendChild(histStrip);
          }
        }

        if (rec.handoverNote) {
          const hn = document.createElement("p");
          hn.className = "card-note";
          hn.textContent = "交接班备注：" + rec.handoverNote;
          card.appendChild(hn);
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const copyItemBtn = document.createElement("button");
        copyItemBtn.type = "button";
        copyItemBtn.className = "btn btn-sm btn-secondary";
        copyItemBtn.textContent = "复制报告";
        copyItemBtn.addEventListener("click", function () {
          App.Utils.copyText(buildHandoverReport(rec)).then(function (ok) {
            App.UI.showToast(ok ? "已复制交接班报告" : "复制失败", ok ? "success" : "error");
          });
        });

        const editItemBtn = document.createElement("button");
        editItemBtn.type = "button";
        editItemBtn.className = "btn btn-sm btn-outline";
        editItemBtn.textContent = "编辑";
        editItemBtn.addEventListener("click", function () {
          const normVehs = enforcePatrolFirstVehicles(normalizeVehicles(rec));
          draft = {
            editingId: rec.id,
            date: rec.date || App.Utils.formatDateOnly(new Date()),
            shiftKey: rec.shiftKey || "morning",
            vehicles: normVehs,
            mobilePeople: sanitizeCount(rec.mobilePeople, false),
            dailySummary: normalizeDailySummary(rec),
            obstacleHits: normalizeObstacleHits(rec.obstacleHits),
            handoverNote: rec.handoverNote || ""
          };
          persistDraft({ silent: true });
          App.renderCurrentTab();
          global.scrollTo(0, 0);
        });

        const delItemBtn = document.createElement("button");
        delItemBtn.type = "button";
        delItemBtn.className = "btn btn-sm btn-danger-outline";
        delItemBtn.textContent = "删除";
        delItemBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除 " + rec.date + " " + shiftMeta.name + " 的当班情况记录吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const obsIdsToDelete = [];
            normalizeObstacleHits(rec.obstacleHits).forEach(function (h) {
              (h.imageIds || []).forEach(function (id) {
                obsIdsToDelete.push(id);
              });
            });
            if (App.ImageStore && obsIdsToDelete.length > 0) {
              App.ImageStore.deleteImages(obsIdsToDelete);
            }
            data.shiftLogs = (data.shiftLogs || []).filter(function (x) {
              return x.id !== rec.id;
            });
            if (draft && draft.editingId === rec.id) {
              if (App.Storage && App.Storage.clearShiftDraft) {
                App.Storage.clearShiftDraft();
              }
              draft = createDraft(current.shiftKey);
            }
            App.commitData();
            App.UI.showToast("已删除当班情况记录", "info");
          });
        });

        actions.appendChild(copyItemBtn);
        actions.appendChild(editItemBtn);
        actions.appendChild(delItemBtn);
        card.appendChild(actions);
        wrap.appendChild(card);
      });
    }

    container.appendChild(wrap);
  }

  /**
   * 计算指定月份的起止日期（YYYY-MM-01 至 YYYY-MM-DD）。
   * @param {string} monthKey - 月份字符串“YYYY-MM”
   * @returns {{startDate: string, endDate: string, label: string}} 起止日期与展示标题
   */
  function getMonthDateBounds(monthKey) {
    const parts = String(monthKey || "").split("-");
    if (parts.length !== 2) {
      const fallback = App.Utils.getCurrentMonthKey(new Date());
      return getMonthDateBounds(fallback);
    }
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
      const fallback = App.Utils.getCurrentMonthKey(new Date());
      return getMonthDateBounds(fallback);
    }
    const lastDay = new Date(year, month, 0).getDate();
    const mm = String(month).padStart(2, "0");
    return {
      startDate: year + "-" + mm + "-01",
      endDate: year + "-" + mm + "-" + String(lastDay).padStart(2, "0"),
      label: year + "年" + month + "月"
    };
  }

  /**
   * 对指定日期区间内的当班情况记录进行全指标汇总（总里程、分车辆里程、全量统计项与赔补偿）。
   * @param {Array<object>} logs - 全部历史当班记录
   * @param {string} startDate - 开始日期“YYYY-MM-DD”（含）
   * @param {string} endDate - 结束日期“YYYY-MM-DD”（含）
   * @param {string} [periodLabel=""] - 区间展示标签
   * @returns {object} 汇总结果对象
   */
  function aggregateShiftLogs(logs, startDate, endDate, periodLabel) {
    const start = String(startDate || "").trim();
    const end = String(endDate || "").trim();
    const matched = (logs || [])
      .filter(function (rec) {
        if (!rec || typeof rec !== "object") {
          return false;
        }
        const d = String(rec.date || "").trim();
        if (!d) {
          return false;
        }
        if (start && d < start) {
          return false;
        }
        if (end && d > end) {
          return false;
        }
        return true;
      })
      .sort(function (a, b) {
        const da = String(a.date || "");
        const db = String(b.date || "");
        if (da !== db) {
          return da.localeCompare(db);
        }
        const order = { morning: 0, middle: 1, night: 2 };
        return (order[a.shiftKey] || 0) - (order[b.shiftKey] || 0);
      });

    const stats = createEmptyDailySummary();
    const shiftCounts = { morning: 0, middle: 0, night: 0 };
    const vehicleTotalsMap = new Map();
    let patrolKm = 0;
    let mobileKm = 0;
    let totalKm = 0;
    let mobilePeopleTotal = 0;
    let obstacleHitsTotal = 0;

    function addVehicleStat(name, type, dist) {
      if (!(dist > 0)) {
        return;
      }
      const key = String(name || "").trim() || (type === "mobile" ? "未命名机动班车辆" : "未命名巡查车辆");
      let entry = vehicleTotalsMap.get(key);
      if (!entry) {
        entry = { name: key, patrolKm: 0, mobileKm: 0, totalKm: 0, trips: 0 };
        vehicleTotalsMap.set(key, entry);
      }
      if (type === "mobile") {
        entry.mobileKm = App.Utils.roundMoney(entry.mobileKm + dist);
      } else {
        entry.patrolKm = App.Utils.roundMoney(entry.patrolKm + dist);
      }
      entry.totalKm = App.Utils.roundMoney(entry.totalKm + dist);
      entry.trips += 1;
    }

    const rows = matched.map(function (rec) {
      const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
      if (shiftCounts[shiftMeta.key] !== undefined) {
        shiftCounts[shiftMeta.key] += 1;
      }
      const mileage = calculateMileageSummary(rec);
      patrolKm = App.Utils.roundMoney(patrolKm + mileage.dutyTotal);
      mobileKm = App.Utils.roundMoney(mobileKm + mileage.mobileTotal);
      totalKm = App.Utils.roundMoney(totalKm + mileage.total);

      mileage.entries.forEach(function (e) {
        addVehicleStat(e.vehicle && e.vehicle.name, "patrol", e.distance);
      });
      mileage.mobileEntries.forEach(function (e) {
        addVehicleStat(e.vehicle && e.vehicle.name, "mobile", e.distance);
      });

      const mPeople = sanitizeCount(rec.mobilePeople, false);
      mobilePeopleTotal += mPeople;

      const ds = normalizeDailySummary(rec);
      const comp = getLinkedCompensationTotals(rec.date, rec.shiftKey || shiftMeta.key, ds);
      const hits = normalizeObstacleHits(rec.obstacleHits);
      obstacleHitsTotal += hits.length;

      stats.facilityDefects += ds.facilityDefects;
      stats.constructionChecked += ds.constructionChecked;
      stats.constructionCorrected += ds.constructionCorrected;
      stats.roadObstacles += ds.roadObstacles;
      stats.compensationAmount = App.Utils.roundMoney(stats.compensationAmount + comp.amount);
      stats.compensationCases += comp.cases;
      const effAcc = getEffectiveAccidentStats(ds, comp.cases);
      ds.accidentTotal = effAcc.total;
      ds.accidentRoadDamage = effAcc.roadDamage;
      stats.accidentTotal += effAcc.total;
      stats.accidentRoadDamage += effAcc.roadDamage;
      stats.insuranceAmount = App.Utils.roundMoney(stats.insuranceAmount + ds.insuranceAmount);
      stats.insuranceCases += ds.insuranceCases;
      stats.illegalFound += ds.illegalFound;
      stats.illegalCorrected += ds.illegalCorrected;
      stats.brokenVehicleHelped += ds.brokenVehicleHelped;
      stats.enforcementNotified += ds.enforcementNotified;
      const effectiveLegal = getEffectiveLegalDocs(ds, comp.cases);
      ds.legalDocsIssued = effectiveLegal;
      stats.legalDocsIssued += effectiveLegal;
      stats.pedestriansRemoved += ds.pedestriansRemoved;
      stats.medianBarrierRestored += ds.medianBarrierRestored;
      stats.diversionCount += ds.diversionCount;
      stats.rushGateCount += ds.rushGateCount;

      return {
        rec: rec,
        shiftName: shiftMeta.name,
        mileage: mileage,
        mobilePeople: mPeople,
        ds: ds,
        comp: comp,
        hitsCount: hits.length
      };
    });

    const vehicleBreakdown = Array.from(vehicleTotalsMap.values()).sort(function (a, b) {
      return b.totalKm - a.totalKm;
    });

    return {
      startDate: start,
      endDate: end,
      periodLabel: periodLabel || (start && end ? start + " 至 " + end : "全部日期"),
      shiftCount: matched.length,
      shiftCounts: shiftCounts,
      patrolKm: patrolKm,
      mobileKm: mobileKm,
      totalKm: totalKm,
      mobilePeopleTotal: mobilePeopleTotal,
      obstacleHitsTotal: obstacleHitsTotal,
      vehicleBreakdown: vehicleBreakdown,
      stats: stats,
      rows: rows
    };
  }

  /**
   * 将区间汇总对象格式化为可直接发群/填报表的纯文本（自动剔除为 0 的扩展统计项）。
   * @param {object} agg - aggregateShiftLogs 的返回对象
   * @returns {string} 汇总纯文本
   */
  function buildRangeSummaryText(agg) {
    const lines = [
      "【路政当班情况阶段汇总】",
      "统计区间：" + agg.periodLabel + (agg.startDate && agg.endDate ? "（" + agg.startDate + " ~ " + agg.endDate + "）" : ""),
      "统计班次：共 " +
        agg.shiftCount +
        " 班（早班 " +
        agg.shiftCounts.morning +
        " / 中班 " +
        agg.shiftCounts.middle +
        " / 晚班 " +
        agg.shiftCounts.night +
        "）",
      "总行驶里程：" +
        formatKm(agg.totalKm) +
        " 公里（巡查班 " +
        formatKm(agg.patrolKm) +
        " 公里" +
        (agg.mobileKm > 0 ? " + 机动班 " + formatKm(agg.mobileKm) + " 公里" : "") +
        "）"
    ];

    if (agg.mobilePeopleTotal > 0) {
      lines.push("机动班出勤累计：" + agg.mobilePeopleTotal + " 人次");
    }

    if (agg.vehicleBreakdown.length > 0) {
      lines.push("—— 分车辆行驶里程 ——");
      agg.vehicleBreakdown.forEach(function (v) {
        const sub = [];
        if (v.patrolKm > 0) {
          sub.push("巡查 " + formatKm(v.patrolKm));
        }
        if (v.mobileKm > 0) {
          sub.push("机动 " + formatKm(v.mobileKm));
        }
        lines.push(
          v.name +
            "：" +
            formatKm(v.totalKm) +
            " 公里（" +
            v.trips +
            " 班" +
            (sub.length > 1 ? "，" + sub.join(" / ") : "") +
            "）"
        );
      });
    }

    const s = agg.stats;
    const statLines = [];
    if (s.facilityDefects > 0) statLines.push("发现报送道路、交安设施缺陷：" + s.facilityDefects + " 处");
    if (s.constructionChecked > 0 || s.constructionCorrected > 0) {
      statLines.push(
        "检查施工点：" + s.constructionChecked + " 个" + (s.constructionCorrected > 0 ? "（纠正违规 " + s.constructionCorrected + " 次）" : "")
      );
    }
    if (s.roadObstacles > 0) statLines.push("处理路面障碍物：" + s.roadObstacles + " 处");
    if (s.compensationCases > 0 || s.compensationAmount > 0) {
      statLines.push("处理路产损害赔偿：" + App.Utils.formatMoney(s.compensationAmount) + " 元 / " + s.compensationCases + " 宗");
    }
    if (s.accidentTotal > 0 || s.accidentRoadDamage > 0) {
      statLines.push("发生交通事故/涉及路产损害：" + s.accidentTotal + " 宗 / " + s.accidentRoadDamage + " 宗");
    }
    if (s.insuranceAmount > 0 || s.insuranceCases > 0) {
      statLines.push("处理路产保险理赔案件：" + App.Utils.formatMoney(s.insuranceAmount) + " 元 / " + s.insuranceCases + " 宗");
    }
    if (s.illegalFound > 0) statLines.push("发现违法行为：" + s.illegalFound + " 宗");
    if (s.illegalCorrected > 0) statLines.push("纠正违法行为：" + s.illegalCorrected + " 宗");
    if (s.brokenVehicleHelped > 0) statLines.push("帮助故障车：" + s.brokenVehicleHelped + " 辆");
    if (s.enforcementNotified > 0) statLines.push("告知交通综合行政执法局处理案件：" + s.enforcementNotified + " 宗");
    if (s.legalDocsIssued > 0) statLines.push("发出法律文书：" + s.legalDocsIssued + " 份");
    if (s.pedestriansRemoved > 0) statLines.push("劝离行人：" + s.pedestriansRemoved + " 人/次");
    if (s.medianBarrierRestored > 0) statLines.push("恢复中央活动栏杆：" + s.medianBarrierRestored + " 处");
    if (s.diversionCount > 0) statLines.push("分流次数：" + s.diversionCount + " 次");
    if (s.rushGateCount > 0) statLines.push("冲卡车处置：" + s.rushGateCount + " 次");
    if (agg.obstacleHitsTotal > 0) statLines.push("车辆撞障碍物记录：" + agg.obstacleHitsTotal + " 起");

    if (statLines.length > 0) {
      lines.push("—— 业务数据汇总 ——");
      statLines.forEach(function (l) {
        lines.push(l);
      });
    }

    return lines.join("\n");
  }

  /**
   * 转义单个 CSV 单元格文本，防止英文逗号、引号或换行破坏表格列结构。
   * @param {unknown} val - 单元格原始值
   * @returns {string} 转义后的 CSV 字段
   */
  function escapeCsvCell(val) {
    const str = String(val === null || val === undefined ? "" : val);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  /**
   * 生成带 UTF-8 BOM 的阶段汇总 + 逐班明细 CSV 字符串，Excel 打开无中文乱码。
   * @param {object} agg - aggregateShiftLogs 返回对象
   * @returns {string} CSV 内容
   */
  function buildRangeCsv(agg) {
    const s = agg.stats;
    const header = [
      "日期",
      "班次",
      "巡查班里程(km)",
      "机动班里程(km)",
      "总里程(km)",
      "机动班人数",
      "设施缺陷(处)",
      "检查施工点(个)",
      "施工纠违(次)",
      "路面障碍物(处)",
      "路产赔偿(元)",
      "路产赔偿(宗)",
      "交通事故(宗)",
      "涉路产事故(宗)",
      "保险理赔(元)",
      "保险理赔(宗)",
      "发现违法(宗)",
      "纠正违法(宗)",
      "帮助故障车(辆)",
      "告知执法局(宗)",
      "法律文书(份)",
      "劝离行人(人次)",
      "恢复活动栏杆(处)",
      "分流次数(次)",
      "冲卡车处置(次)",
      "撞障碍物(起)",
      "车辆明细",
      "交接班备注"
    ];

    const csvRows = [header.map(escapeCsvCell).join(",")];

    agg.rows.forEach(function (r) {
      const vehParts = [];
      r.mileage.entries.forEach(function (e) {
        if (e.distance > 0) {
          vehParts.push("巡查[" + (e.vehicle.name || "未命名") + "]" + formatKm(e.distance) + "km");
        }
      });
      r.mileage.mobileEntries.forEach(function (e) {
        if (e.distance > 0) {
          vehParts.push("机动[" + (e.vehicle.name || "未命名") + "]" + formatKm(e.distance) + "km");
        }
      });

      const line = [
        r.rec.date || "",
        r.shiftName,
        formatKm(r.mileage.dutyTotal),
        formatKm(r.mileage.mobileTotal),
        formatKm(r.mileage.total),
        r.mobilePeople,
        r.ds.facilityDefects,
        r.ds.constructionChecked,
        r.ds.constructionCorrected,
        r.ds.roadObstacles,
        App.Utils.formatMoney(r.comp.amount),
        r.comp.cases,
        r.ds.accidentTotal,
        r.ds.accidentRoadDamage,
        App.Utils.formatMoney(r.ds.insuranceAmount),
        r.ds.insuranceCases,
        r.ds.illegalFound,
        r.ds.illegalCorrected,
        r.ds.brokenVehicleHelped,
        r.ds.enforcementNotified,
        r.ds.legalDocsIssued,
        r.ds.pedestriansRemoved,
        r.ds.medianBarrierRestored,
        r.ds.diversionCount,
        r.ds.rushGateCount,
        r.hitsCount,
        vehParts.join("；"),
        r.rec.handoverNote || ""
      ];
      csvRows.push(line.map(escapeCsvCell).join(","));
    });

    // 追加合计行
    const totalLine = [
      "合计（" + agg.shiftCount + "班）",
      agg.periodLabel,
      formatKm(agg.patrolKm),
      formatKm(agg.mobileKm),
      formatKm(agg.totalKm),
      agg.mobilePeopleTotal,
      s.facilityDefects,
      s.constructionChecked,
      s.constructionCorrected,
      s.roadObstacles,
      App.Utils.formatMoney(s.compensationAmount),
      s.compensationCases,
      s.accidentTotal,
      s.accidentRoadDamage,
      App.Utils.formatMoney(s.insuranceAmount),
      s.insuranceCases,
      s.illegalFound,
      s.illegalCorrected,
      s.brokenVehicleHelped,
      s.enforcementNotified,
      s.legalDocsIssued,
      s.pedestriansRemoved,
      s.medianBarrierRestored,
      s.diversionCount,
      s.rushGateCount,
      agg.obstacleHitsTotal,
      agg.vehicleBreakdown
        .map(function (v) {
          return v.name + ":" + formatKm(v.totalKm) + "km";
        })
        .join("；"),
      ""
    ];
    csvRows.push(totalLine.map(escapeCsvCell).join(","));

    return "\uFEFF" + csvRows.join("\r\n");
  }

  /**
   * 打开「当班情况月度 / 区间汇总」弹窗（支持按月、上月、自定义起止日期统计，一键复制文本或导出 CSV）。
   * @returns {void}
   */
  function openRangeSummaryModal() {
    let mode = "month"; // "month" | "custom"
    let selectedMonth = App.Utils.getCurrentMonthKey(new Date());
    const initBounds = getMonthDateBounds(selectedMonth);
    let customStart = initBounds.startDate;
    let customEnd = initBounds.endDate;

    const body = document.createElement("div");
    body.className = "section-stack";

    // 模式切换：按月份 / 自定义区间
    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";
    const monthModeBtn = document.createElement("button");
    monthModeBtn.type = "button";
    monthModeBtn.className = "comp-mode-btn is-active";
    monthModeBtn.textContent = "按月份统计";
    const customModeBtn = document.createElement("button");
    customModeBtn.type = "button";
    customModeBtn.className = "comp-mode-btn";
    customModeBtn.textContent = "自定义日期区间";
    modeSwitch.appendChild(monthModeBtn);
    modeSwitch.appendChild(customModeBtn);
    body.appendChild(modeSwitch);

    // 控件区
    const controlsWrap = document.createElement("div");
    body.appendChild(controlsWrap);

    // 汇总结果展示区
    const resultWrap = document.createElement("div");
    resultWrap.className = "section-stack";
    body.appendChild(resultWrap);

    let currentAgg = null;

    function getPrevMonthKey(monthStr) {
      const parts = String(monthStr || "").split("-");
      const y = Number(parts[0]) || new Date().getFullYear();
      const m = Number(parts[1]) || new Date().getMonth() + 1;
      const d = new Date(y, m - 2, 1);
      return App.Utils.getCurrentMonthKey(d);
    }

    function renderControls() {
      controlsWrap.textContent = "";
      monthModeBtn.classList.toggle("is-active", mode === "month");
      customModeBtn.classList.toggle("is-active", mode === "custom");

      if (mode === "month") {
        const row = document.createElement("div");
        row.className = "shift-date-row";

        const monthInput = document.createElement("input");
        monthInput.type = "month";
        monthInput.className = "form-control";
        monthInput.value = selectedMonth;
        monthInput.addEventListener("change", function () {
          if (monthInput.value) {
            selectedMonth = monthInput.value;
            renderSummary();
          }
        });

        const prevBtn = document.createElement("button");
        prevBtn.type = "button";
        prevBtn.className = "btn btn-sm btn-outline";
        prevBtn.textContent = "上月";
        prevBtn.addEventListener("click", function () {
          selectedMonth = getPrevMonthKey(App.Utils.getCurrentMonthKey(new Date()));
          monthInput.value = selectedMonth;
          renderSummary();
        });

        const curBtn = document.createElement("button");
        curBtn.type = "button";
        curBtn.className = "btn btn-sm btn-secondary";
        curBtn.textContent = "本月";
        curBtn.addEventListener("click", function () {
          selectedMonth = App.Utils.getCurrentMonthKey(new Date());
          monthInput.value = selectedMonth;
          renderSummary();
        });

        row.appendChild(monthInput);
        row.appendChild(prevBtn);
        row.appendChild(curBtn);
        controlsWrap.appendChild(row);
      } else {
        const row = document.createElement("div");
        row.className = "form-row-2";

        const sInput = document.createElement("input");
        sInput.type = "date";
        sInput.className = "form-control";
        sInput.value = customStart;
        sInput.addEventListener("change", function () {
          customStart = sInput.value;
          renderSummary();
        });

        const eInput = document.createElement("input");
        eInput.type = "date";
        eInput.className = "form-control";
        eInput.value = customEnd;
        eInput.addEventListener("change", function () {
          customEnd = eInput.value;
          renderSummary();
        });

        row.appendChild(App.UI.createFormGroup("开始日期", sInput));
        row.appendChild(App.UI.createFormGroup("结束日期", eInput));
        controlsWrap.appendChild(row);
      }
    }

    function renderSummary() {
      resultWrap.textContent = "";
      const logs = (App.getData && App.getData().shiftLogs) || [];
      let bounds;
      if (mode === "month") {
        bounds = getMonthDateBounds(selectedMonth);
        currentAgg = aggregateShiftLogs(logs, bounds.startDate, bounds.endDate, bounds.label);
      } else {
        currentAgg = aggregateShiftLogs(logs, customStart, customEnd, (customStart || "不限") + " 至 " + (customEnd || "不限"));
      }

      if (currentAgg.shiftCount === 0) {
        resultWrap.appendChild(
          App.UI.createEmptyState("所选区间暂无已保存的当班记录", "请切换其他月份/日期区间，或先在当班情况页保存本班记录。")
        );
        return;
      }

      // 顶部 3 格核心汇总
      const kpiGrid = document.createElement("div");
      kpiGrid.className = "km-summary-grid";
      [
        { label: "统计班次", value: currentAgg.shiftCount + " 班", total: false },
        { label: "巡查 / 机动", value: formatKm(currentAgg.patrolKm) + " / " + formatKm(currentAgg.mobileKm), total: false },
        { label: "区间总里程", value: formatKm(currentAgg.totalKm) + " km", total: true }
      ].forEach(function (k) {
        const box = document.createElement("div");
        box.className = "km-summary-item" + (k.total ? " is-total" : "");
        const lbl = document.createElement("span");
        lbl.className = "km-summary-label";
        lbl.textContent = k.label;
        const val = document.createElement("strong");
        val.className = "km-summary-num" + (k.total ? " is-total" : "");
        val.textContent = k.value;
        box.appendChild(lbl);
        box.appendChild(val);
        kpiGrid.appendChild(box);
      });
      resultWrap.appendChild(kpiGrid);

      // 分车辆里程明细
      if (currentAgg.vehicleBreakdown.length > 0) {
        const vCard = document.createElement("div");
        vCard.className = "card";
        vCard.style.padding = "10px 12px";
        const vt = document.createElement("div");
        vt.className = "form-label";
        vt.style.marginBottom = "6px";
        vt.textContent = "分车辆行驶里程明细";
        vCard.appendChild(vt);

        const vList = document.createElement("div");
        vList.className = "summary-kv-list";
        currentAgg.vehicleBreakdown.forEach(function (v) {
          const row = document.createElement("div");
          row.className = "summary-kv-row";
          const k = document.createElement("span");
          k.textContent = v.name + "（" + v.trips + " 班）";
          const val = document.createElement("strong");
          val.textContent = formatKm(v.totalKm) + " km";
          row.appendChild(k);
          row.appendChild(val);
          vList.appendChild(row);
        });
        vCard.appendChild(vList);
        resultWrap.appendChild(vCard);
      }

      // 业务统计项汇总
      const s = currentAgg.stats;
      const metrics = [
        { label: "发现报送道路、交安设施缺陷", value: s.facilityDefects + " 处", show: true },
        {
          label: "检查施工点 / 纠正违规",
          value: s.constructionChecked + " 个 / " + s.constructionCorrected + " 次",
          show: true
        },
        { label: "处理路面障碍物", value: s.roadObstacles + " 处", show: true },
        {
          label: "处理路产损害赔偿",
          value: "¥" + App.Utils.formatMoney(s.compensationAmount) + " / " + s.compensationCases + " 宗",
          show: true
        },
        { label: "机动班累计出勤", value: currentAgg.mobilePeopleTotal + " 人次", show: currentAgg.mobilePeopleTotal > 0 },
        { label: "发生交通事故 / 涉路产", value: s.accidentTotal + " 宗 / " + s.accidentRoadDamage + " 宗", show: s.accidentTotal > 0 || s.accidentRoadDamage > 0 },
        { label: "处理路产保险理赔", value: "¥" + App.Utils.formatMoney(s.insuranceAmount) + " / " + s.insuranceCases + " 宗", show: s.insuranceAmount > 0 || s.insuranceCases > 0 },
        { label: "发现违法行为", value: s.illegalFound + " 宗", show: s.illegalFound > 0 },
        { label: "纠正违法行为", value: s.illegalCorrected + " 宗", show: s.illegalCorrected > 0 },
        { label: "帮助故障车", value: s.brokenVehicleHelped + " 辆", show: s.brokenVehicleHelped > 0 },
        { label: "告知执法局处理案件", value: s.enforcementNotified + " 宗", show: s.enforcementNotified > 0 },
        { label: "发出法律文书", value: s.legalDocsIssued + " 份", show: s.legalDocsIssued > 0 },
        { label: "劝离行人", value: s.pedestriansRemoved + " 人/次", show: s.pedestriansRemoved > 0 },
        { label: "恢复中央活动栏杆", value: s.medianBarrierRestored + " 处", show: s.medianBarrierRestored > 0 },
        { label: "分流次数", value: s.diversionCount + " 次", show: s.diversionCount > 0 },
      { label: "冲卡车处置", value: s.rushGateCount + " 次", show: s.rushGateCount > 0 },
        { label: "车辆撞障碍物记录", value: currentAgg.obstacleHitsTotal + " 起", show: currentAgg.obstacleHitsTotal > 0 }
      ];

      const statCard = document.createElement("div");
      statCard.className = "card";
      statCard.style.padding = "10px 12px";
      const stTitle = document.createElement("div");
      stTitle.className = "form-label";
      stTitle.style.marginBottom = "6px";
      stTitle.textContent = "当班业务数据汇总";
      statCard.appendChild(stTitle);

      const kvList = document.createElement("div");
      kvList.className = "summary-kv-list";
      metrics.forEach(function (m) {
        if (!m.show) {
          return;
        }
        const row = document.createElement("div");
        row.className = "summary-kv-row";
        const k = document.createElement("span");
        k.textContent = m.label;
        const val = document.createElement("strong");
        val.textContent = m.value;
        row.appendChild(k);
        row.appendChild(val);
        kvList.appendChild(row);
      });
      statCard.appendChild(kvList);
      resultWrap.appendChild(statCard);
    }

    monthModeBtn.addEventListener("click", function () {
      if (mode !== "month") {
        mode = "month";
        renderControls();
        renderSummary();
      }
    });
    customModeBtn.addEventListener("click", function () {
      if (mode !== "custom") {
        mode = "custom";
        renderControls();
        renderSummary();
      }
    });

    renderControls();
    renderSummary();

    const footer = document.createDocumentFragment();
    const copyTextBtn = document.createElement("button");
    copyTextBtn.type = "button";
    copyTextBtn.className = "btn btn-secondary";
    copyTextBtn.textContent = "复制汇总文本";

    const exportCsvBtn = document.createElement("button");
    exportCsvBtn.type = "button";
    exportCsvBtn.className = "btn btn-primary";
    exportCsvBtn.textContent = "导出 Excel (CSV)";

    footer.appendChild(copyTextBtn);
    footer.appendChild(exportCsvBtn);

    App.UI.openModal({
      title: "当班情况月度 / 区间汇总",
      bodyEl: body,
      footerEl: footer
    });

    copyTextBtn.addEventListener("click", function () {
      if (!currentAgg || currentAgg.shiftCount === 0) {
        App.UI.showToast("当前区间暂无可复制的数据", "warning");
        return;
      }
      App.Utils.copyText(buildRangeSummaryText(currentAgg)).then(function (ok) {
        App.UI.showToast(ok ? "已复制区间汇总文本" : "复制失败", ok ? "success" : "error");
      });
    });

    exportCsvBtn.addEventListener("click", function () {
      if (!currentAgg || currentAgg.shiftCount === 0) {
        App.UI.showToast("当前区间暂无可导出的数据", "warning");
        return;
      }
      const csv = buildRangeCsv(currentAgg);
      const safeName = (currentAgg.periodLabel || "区间").replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, "_");
      App.Utils.triggerBlobDownload(csv, "路政当班汇总_" + safeName + ".csv", "text/csv;charset=utf-8");
      App.UI.showToast("已导出 CSV 表格，可直接用 Excel / WPS 打开", "success");
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-stats"] = {
    render: render,
    buildHandoverReport: buildHandoverReport,
    aggregateShiftLogs: aggregateShiftLogs,
    buildRangeSummaryText: buildRangeSummaryText,
    buildRangeCsv: buildRangeCsv,
    openRangeSummaryModal: openRangeSummaryModal,
    formatObstacleSummary: formatObstacleSummary,
    formatTimeCN: formatTimeCN,
    buildObstacleScript: buildObstacleScript,
    normalizeRushGateLogs: normalizeRushGateLogs,
    buildRushGateScript: buildRushGateScript,
    openRushGateModal: openRushGateModal,
    computeLinkedConstructionCorrected: computeLinkedConstructionCorrected,
    computeLinkedClearanceCount: computeLinkedClearanceCount,
    normalizeVehicles: normalizeVehicles,
    normalizeMobileVehicles: normalizeMobileVehicles,
    calculateMileageSummary: calculateMileageSummary,
    checkPatrolMileageAnomaly: checkPatrolMileageAnomaly,
    findLastEndKmForVehicle: findLastEndKmForVehicle,
    openVehicleManagerModal: openVehicleManagerModal,
    openReportVehicleFaultModal: openReportVehicleFaultModal,
    getAllVehicleFaults: getAllVehicleFaults,
    getResolvedVehicleFaults: getResolvedVehicleFaults,
    markVehicleRepaired: markVehicleRepaired,
    restoreVehicleFault: restoreVehicleFault,
    deleteVehicleFaultPermanently: deleteVehicleFaultPermanently,
    markVehicleRepaired: markVehicleRepaired,
    formatRepairVehiclesReportLine: formatRepairVehiclesReportLine,
    createEmptyDailySummary: createEmptyDailySummary,
    normalizeDailySummary: normalizeDailySummary,
    getCurrentShiftContext: getCurrentShiftContext,
    getLinkedCompensationTotals: getLinkedCompensationTotals,
    syncCompensationToShiftLogs: syncCompensationToShiftLogs,
    getAutoServiceAreaChecks: getAutoServiceAreaChecks,
    buildNewSystemChecklistText: buildNewSystemChecklistText,
    adjustFacilityDefects: adjustFacilityDefects,
    adjustConstructionStats: adjustConstructionStats,
    getWeekdayFixedReminder: getWeekdayFixedReminder,
    openWeekdayReminderModal: openWeekdayReminderModal,
    getFabConfig: getFabConfig,
    openNewsIdeasView: openNewsIdeasView,
    closeNewsIdeasView: closeNewsIdeasView
  };
})(window);
