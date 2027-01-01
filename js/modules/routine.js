(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 四个外业工作周期定义：每日、每周（周一重置）、每月25日前（自然月重置）、专项/临时（不自动重置）
  const CYCLES = [
    { key: "daily", label: "每日", shortHint: "每日零点自动重置" },
    { key: "weekly", label: "每周", shortHint: "每周一自动重置" },
    { key: "monthly", label: "每月25日前", shortHint: "跨自然月自动重置，20~25日未完成红牌提醒" },
    { key: "special", label: "专项/临时", shortHint: "不自动重置，完成后可手动删除" }
  ];

  const BUILTIN_SPECIAL_FLAG = "luzheng_routine_special_20261225";

  // 首次自动收录一次的专项工作安排（图 2《元旦、春运前联动单位检查》，用户可自由增删改）
  const BUILTIN_SPECIAL_ITEMS = [
    { title: "元旦/春运联动单位检查：养护（重点检查潮汐借道物资）", note: "钱大勋班组 · 元旦12月27日前/春运1月18日前" },
    { title: "元旦/春运联动单位检查：拯救（应急物资、装备、人员在岗）", note: "潘晓东班组 · 元旦12月27日前/春运1月18日前" },
    { title: "元旦/春运联动单位检查：服务区（加强消防安全排查）", note: "罗业友班组 · 元旦12月27日前/春运1月18日前" },
    { title: "元旦/春运联动单位检查：全线沙桶、水马、黄闪灯、路灯", note: "莫真科班组 · 元旦12月27日前/春运1月18日前" },
    { title: "全线排查：路面病害排查（坑槽、伸缩缝等）", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：标志牌（遮挡/反光差/字不清）、标线（脱落/实线连续）", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：隧道交通锥、路面重点路段交通锥补充与更换", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：编织网（行人易进入位置）与声屏障", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：隧道设施（喇叭、消防通道、盖板、消防设备、指引灯）", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：路面损坏设施修复情况", note: "元旦12月27日前/春运1月15日前" },
    { title: "全线排查：潮汐借道开口位护栏及设施情况", note: "K2659+550、K2673+120 · 12月27日/1月15日前" },
    { title: "辖区全线排查：构造物（桥涵、边坡、排水沟、中分带超高排水路段等）", note: "1月20日前" }
  ];

  let teamFilterMode = "auto"; // "auto"（有我的班组时默认筛选） | "mine" | "all"
  let radarView = "radar"; // "radar"（当前必盯） | "special" | "cycle" | "daily"
  let radarFilter = ""; // "" | "overdue" | "soon" | "special" | "cycle"
  const RADAR_SETTINGS_KEY = "luzheng_routine_radar_settings_v1";
  const RADAR_DEFAULT_SETTINGS = {
    monthlyRemindLeadDays: 5,
    weeklyRemindStartWeekday: 1,
    specialRemindLeadDays: 5
  };

  function loadRadarSettings() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(RADAR_SETTINGS_KEY);
      if (!raw) return Object.assign({}, RADAR_DEFAULT_SETTINGS);
      const p = JSON.parse(raw) || {};
      return {
        monthlyRemindLeadDays: Number.isFinite(Number(p.monthlyRemindLeadDays)) ? Math.max(0, Math.min(20, Math.floor(Number(p.monthlyRemindLeadDays)))) : 5,
        weeklyRemindStartWeekday: Number.isFinite(Number(p.weeklyRemindStartWeekday)) ? Math.max(1, Math.min(7, Math.floor(Number(p.weeklyRemindStartWeekday)))) : 1,
        specialRemindLeadDays: Number.isFinite(Number(p.specialRemindLeadDays)) ? Math.max(0, Math.min(30, Math.floor(Number(p.specialRemindLeadDays)))) : 5
      };
    } catch (_) {
      return Object.assign({}, RADAR_DEFAULT_SETTINGS);
    }
  }

  function saveRadarSettings(next) {
    const clean = {
      monthlyRemindLeadDays: Number.isFinite(Number(next && next.monthlyRemindLeadDays)) ? Math.max(0, Math.min(20, Math.floor(Number(next.monthlyRemindLeadDays)))) : 5,
      weeklyRemindStartWeekday: Number.isFinite(Number(next && next.weeklyRemindStartWeekday)) ? Math.max(1, Math.min(7, Math.floor(Number(next.weeklyRemindStartWeekday)))) : 1,
      specialRemindLeadDays: Number.isFinite(Number(next && next.specialRemindLeadDays)) ? Math.max(0, Math.min(30, Math.floor(Number(next.specialRemindLeadDays)))) : 5
    };
    try {
      global.localStorage && global.localStorage.setItem(RADAR_SETTINGS_KEY, JSON.stringify(clean));
    } catch (_) {}
    return clean;
  }

  function asDate(d) {
    if (d && typeof d.getTime === "function") return d;
    if (d != null) return new Date(d);
    return new Date();
  }

  function startOfDay(d) {
    const x = asDate(d);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate());
  }

  function dayDiff(targetDate, nowDate) {
    const a = startOfDay(targetDate).getTime();
    const b = startOfDay(nowDate).getTime();
    return Math.round((a - b) / 86400000);
  }

  function formatYmd(d) {
    const x = startOfDay(d);
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  }

  function parseYmd(str) {
    const m = String(str || "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function getIsoWeekKey(nowDate) {
    const d = startOfDay(nowDate);
    const day = d.getDay() || 7;
    d.setDate(d.getDate() + 4 - day);
    const yearStart = new Date(d.getFullYear(), 0, 1);
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getFullYear() + "-W" + String(weekNo).padStart(2, "0");
  }

  function getMonthKey(nowDate) {
    const d = startOfDay(nowDate);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }

  function getEffectiveCycle(item) {
    if (!item) return "daily";
    if (item.cycle === "special" || item.source || (Array.isArray(item.milestones) && item.milestones.length > 0)) {
      return "special";
    }
    const text = String(item.title || "") + " " + String(item.note || "");
    if (/元旦.*春运|春运.*前|联动单位检查|\d{1,2}月\d{1,2}日前/.test(text)) {
      return "special";
    }
    return item.cycle || "daily";
  }

  function parseMilestoneText(note, refDate) {
    const raw = String(note || "");
    const parts = raw.split(/[\/／;；]+/);
    const ref = asDate(refDate);
    const refYear = ref.getFullYear();
    const refMonth = ref.getMonth() + 1;
    const out = [];
    let prevMonth = null;
    let prevYear = null;
    parts.forEach(function (part) {
      const m = part.match(/([^\d·\s]{0,6})\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
      if (!m) return;
      const prefix = String(m[1] || "").trim();
      const mon = Number(m[2]);
      const day = Number(m[3]);
      if (mon < 1 || mon > 12 || day < 1 || day > 31) return;
      let yr = refYear;
      if (prevYear !== null) {
        // 后续节点基于前一个节点的年份递增，防止 2027-01-01 误将「12月27日/1月18日」第二节点算成 2028-01-18（382天）
        if (prevMonth >= 10 && mon <= 3) {
          yr = prevYear + 1;
        } else if (mon < prevMonth && prevMonth - mon >= 6) {
          yr = prevYear + 1;
        } else {
          yr = prevYear;
        }
      } else if (refMonth >= 11 && mon <= 2) {
        yr = refYear + 1;
      } else if (refMonth <= 2 && mon >= 11) {
        yr = refYear - 1;
      }
      prevMonth = mon;
      prevYear = yr;
      const dueDate = yr + "-" + String(mon).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      const mmdd = String(mon).padStart(2, "0") + "-" + String(day).padStart(2, "0");
      out.push({
        id: "ms_" + mmdd.replace("-", ""),
        label: prefix ? (prefix + mmdd) : mmdd,
        dueDate: dueDate
      });
    });
    return out;
  }

  function getItemMilestones(item, refDate) {
    if (Array.isArray(item && item.milestones) && item.milestones.length > 0) {
      return item.milestones;
    }
    return parseMilestoneText(item && item.note, refDate);
  }

  function evaluateRadarItem(item, nowDate, settingsOverride) {
    const now = asDate(nowDate);
    const cfg = settingsOverride || loadRadarSettings();
    const effCycle = getEffectiveCycle(item);
    const msList = effCycle === "special" ? getItemMilestones(item, now) : [];
    const todayIso = formatYmd(now);
    const weekday = now.getDay() === 0 ? 7 : now.getDay();
    const wkKey = getIsoWeekKey(now);
    const moKey = getMonthKey(now);

    if (effCycle === "daily") {
      const pinned = Boolean(item.isPinnedReminder);
      if (item.completed) {
        return { effectiveCycle: "daily", inRadar: false, status: "done", urgencyRank: 9, badgeText: "今日已办", badgeTone: "success", countInNavBadge: false, milestones: [] };
      }
      if (pinned) {
        return { effectiveCycle: "daily", inRadar: true, status: "pinned", urgencyRank: 5, badgeText: "📌 易忘日常", badgeTone: "warning", countInNavBadge: false, milestones: [] };
      }
      return { effectiveCycle: "daily", inRadar: false, status: "silent", urgencyRank: 8, badgeText: "日常静默", badgeTone: "neutral", countInNavBadge: false, milestones: [] };
    }

    if (effCycle === "weekly") {
      const doneThisWeek = Boolean(item.completed && (!item.completedPeriodKey || item.completedPeriodKey === wkKey));
      if (doneThisWeek) {
        return { effectiveCycle: "weekly", inRadar: false, status: "done", urgencyRank: 9, badgeText: "本周已完成", badgeTone: "success", countInNavBadge: false, milestones: [] };
      }
      const inWindow = weekday >= (cfg.weeklyRemindStartWeekday || 1);
      if (!inWindow) {
        return { effectiveCycle: "weekly", inRadar: false, status: "silent", urgencyRank: 8, badgeText: "未到周提醒窗", badgeTone: "neutral", countInNavBadge: false, milestones: [] };
      }
      const isSoon = weekday === 7;
      return {
        effectiveCycle: "weekly",
        inRadar: true,
        status: isSoon ? "soon" : "cycle",
        urgencyRank: isSoon ? 2 : 4,
        badgeText: isSoon ? "周日截止" : "本周待办",
        badgeTone: isSoon ? "warning" : "primary",
        countInNavBadge: true,
        milestones: []
      };
    }

    if (effCycle === "monthly") {
      const doneThisMonth = Boolean(item.completed && (!item.completedPeriodKey || item.completedPeriodKey === moKey));
      if (doneThisMonth) {
        return { effectiveCycle: "monthly", inRadar: false, status: "done", urgencyRank: 9, badgeText: "本月已完成", badgeTone: "success", countInNavBadge: false, milestones: [] };
      }
      const targetDay = Number.isFinite(Number(item.dayOfMonth)) && Number(item.dayOfMonth) >= 1 ? Math.floor(Number(item.dayOfMonth)) : 25;
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const clampedDay = Math.min(targetDay, lastDay);
      const due = new Date(now.getFullYear(), now.getMonth(), clampedDay);
      const diff = dayDiff(due, now);
      const lead = Number.isFinite(Number(cfg.monthlyRemindLeadDays)) ? Number(cfg.monthlyRemindLeadDays) : 5;
      if (diff < 0) {
        return { effectiveCycle: "monthly", inRadar: true, status: "overdue", urgencyRank: 1, daysDelta: diff, badgeText: "已超期 " + Math.abs(diff) + " 天", badgeTone: "danger", countInNavBadge: true, milestones: [] };
      }
      if (diff <= lead) {
        return { effectiveCycle: "monthly", inRadar: true, status: diff === 0 ? "soon" : "cycle", urgencyRank: diff === 0 ? 2 : 4, daysDelta: diff, badgeText: diff === 0 ? "今日截止" : ("剩 " + diff + " 天"), badgeTone: diff <= 1 ? "warning" : "primary", countInNavBadge: true, milestones: [] };
      }
      return { effectiveCycle: "monthly", inRadar: false, status: "silent", urgencyRank: 8, daysDelta: diff, badgeText: "剩 " + diff + " 天", badgeTone: "neutral", countInNavBadge: false, milestones: [] };
    }

    // 专项 / 特别交办（支持多节点 milestones，永不自动按日重置）
    const activeMs = msList.filter(function (m) { return !m.completedAt; });
    const allDone = Boolean(item.completed || (msList.length > 0 && activeMs.length === 0));
    if (allDone) {
      return { effectiveCycle: "special", inRadar: false, status: "done", urgencyRank: 9, badgeText: "已办归档", badgeTone: "success", countInNavBadge: false, milestones: msList };
    }
    let minDiff = null;
    if (activeMs.length > 0) {
      activeMs.forEach(function (m) {
        const pd = parseYmd(m.dueDate);
        if (!pd) return;
        const dd = dayDiff(pd, now);
        if (minDiff === null || dd < minDiff) minDiff = dd;
      });
    } else if (item.dueDate) {
      const pd = parseYmd(item.dueDate);
      if (pd) minDiff = dayDiff(pd, now);
    }
    const leadS = Number.isFinite(Number(cfg.specialRemindLeadDays)) ? Number(cfg.specialRemindLeadDays) : 5;
    if (minDiff !== null && minDiff < 0) {
      return { effectiveCycle: "special", inRadar: true, status: "overdue", urgencyRank: 1, daysDelta: minDiff, badgeText: "已超期 " + Math.abs(minDiff) + " 天", badgeTone: "danger", countInNavBadge: true, milestones: msList };
    }
    if (minDiff !== null && minDiff <= leadS) {
      return { effectiveCycle: "special", inRadar: true, status: "soon", urgencyRank: 2, daysDelta: minDiff, badgeText: minDiff === 0 ? "今日截止" : ("剩 " + minDiff + " 天"), badgeTone: "warning", countInNavBadge: true, milestones: msList };
    }
    return { effectiveCycle: "special", inRadar: true, status: "special", urgencyRank: 3, daysDelta: minDiff, badgeText: minDiff !== null ? ("剩 " + minDiff + " 天") : (item.source || "特别交办"), badgeTone: "primary", countInNavBadge: true, milestones: msList };
  }

  function getRadarAlertSummary(nowDate) {
    const myTeam = getMyTeamName();
    const cfg = loadRadarSettings();
    let overdueCount = 0;
    let todayOrSpecialCount = 0;
    let badgeCount = 0;
    readRoutineItems().forEach(function (it) {
      if (!it) return;
      if (myTeam && !matchesMyTeamOrGeneral(it, myTeam)) return;
      const ev = evaluateRadarItem(it, nowDate, cfg);
      if (ev.countInNavBadge) badgeCount += 1;
      if (ev.status === "overdue") overdueCount += 1;
      else if (ev.effectiveCycle === "special" && ev.inRadar) todayOrSpecialCount += 1;
      else if (ev.daysDelta === 0 && ev.inRadar) todayOrSpecialCount += 1;
    });
    return { overdueCount: overdueCount, todayOrSpecialCount: todayOrSpecialCount, badgeCount: badgeCount, total: overdueCount + todayOrSpecialCount };
  }

  function getRadarBadgeCount(nowDate) {
    return getRadarAlertSummary(nowDate).badgeCount;
  }

  function openRadarSettingsModal() {
    const cfg = loadRadarSettings();
    const body = document.createElement("div");
    body.className = "section-stack";
    const mIn = document.createElement("input"); mIn.type = "text"; mIn.className = "form-control"; mIn.value = String(cfg.monthlyRemindLeadDays);
    const wIn = document.createElement("input"); wIn.type = "text"; wIn.className = "form-control"; wIn.value = String(cfg.weeklyRemindStartWeekday);
    const sIn = document.createElement("input"); sIn.type = "text"; sIn.className = "form-control"; sIn.value = String(cfg.specialRemindLeadDays);
    body.appendChild(App.UI.createFormGroup("每月任务提前提醒天数（默认 5 天，如 25 日任务从 20 日浮出）", mIn));
    body.appendChild(App.UI.createFormGroup("每周任务浮出起始星期（1=周一 … 7=周日）", wIn));
    body.appendChild(App.UI.createFormGroup("专项/交办临期提前天数（默认 5 天）", sIn));
    const saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存提醒设置";
    const closeM = App.UI.openModal({ title: "防遗忘雷达提醒设置", bodyEl: body, footerEl: saveBtn });
    saveBtn.addEventListener("click", function () {
      saveRadarSettings({
        monthlyRemindLeadDays: mIn.value,
        weeklyRemindStartWeekday: wIn.value,
        specialRemindLeadDays: sIn.value
      });
      closeM();
      App.UI.showToast("已保存雷达提醒规则", "success");
      App.renderCurrentTab();
    });
  }

  function openArchivedSpecialModal() {
    const routine = ensureRoutineStore();
    const archived = (routine.items || []).filter(function (it) {
      if (!it) return false;
      const ev = evaluateRadarItem(it, new Date());
      return ev.effectiveCycle === "special" && ev.status === "done";
    });
    const body = document.createElement("div");
    body.className = "section-stack";
    if (archived.length === 0) {
      body.appendChild(App.UI.createEmptyState("暂无已办归档的专项/交办", "勾选完成的特别交办或多节点专项将在此留存备查。"));
    } else {
      archived.forEach(function (it) {
        const c = document.createElement("div");
        c.className = "card";
        const t = document.createElement("strong"); t.textContent = it.title;
        const m = document.createElement("div"); m.className = "text-muted"; m.style.fontSize = "12px";
        m.textContent = [it.source || "专项", it.completedAt ? ("完成：" + it.completedAt) : "", it.note || ""].filter(Boolean).join(" · ");
        const restore = document.createElement("button");
        restore.type = "button"; restore.className = "btn btn-xs btn-outline"; restore.textContent = "恢复待办";
        restore.style.marginTop = "6px";
        restore.addEventListener("click", function () {
          it.completed = false;
          it.completedAt = "";
          if (isVmsRoutineTask(it)) setVmsCompletionMarker(it, false);
          if (Array.isArray(it.milestones)) it.milestones.forEach(function (ms) { delete ms.completedAt; });
          App.commitData();
          App.UI.showToast("已恢复为待办", "info");
          closeA();
          App.renderCurrentTab();
        });
        c.appendChild(t); c.appendChild(m); c.appendChild(restore);
        body.appendChild(c);
      });
    }
    const closeBtn = document.createElement("button");
    closeBtn.type = "button"; closeBtn.className = "btn btn-secondary"; closeBtn.textContent = "关闭";
    const closeA = App.UI.openModal({ title: "已办归档（" + archived.length + "）", bodyEl: body, footerEl: closeBtn });
    closeBtn.addEventListener("click", closeA);
  }

  function toggleMilestoneNode(item, msId) {
    const routine = ensureRoutineStore();
    const target = routine.items.find(function (x) { return x && x.id === item.id; });
    if (!target) return;
    if (!Array.isArray(target.milestones) || target.milestones.length === 0) {
      target.milestones = parseMilestoneText(target.note, new Date());
    }
    target.cycle = "special";
    const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
    target.milestones.forEach(function (m) {
      if (m.id === msId) {
        if (m.completedAt) delete m.completedAt;
        else m.completedAt = nowStr;
      }
    });
    const allDone = target.milestones.length > 0 && target.milestones.every(function (m) { return Boolean(m.completedAt); });
    target.completed = allDone;
    target.completedAt = allDone ? nowStr : "";
    if (isVmsRoutineTask(target)) setVmsCompletionMarker(target, allDone, getVmsToday(), "manual", vmsScope());
    App.commitData();
    App.renderCurrentTab();
  }

  function openCardMoreMenu(item, anchorBtn) {
    const body = document.createElement("div");
    body.className = "section-stack";
    const eff = getEffectiveCycle(item);
    const ops = [
      { label: "编辑条目", fn: function () { openRoutineItemModal(item); } },
      { label: item.isPinnedReminder ? "取消 📌 易忘提醒" : "钉选 📌 易忘提醒（仅在日常项生效）", fn: function () { item.isPinnedReminder = !item.isPinnedReminder; App.commitData(); App.renderCurrentTab(); } },
      { label: eff === "special" ? "取消特别交办（转为日常）" : "转入特别交办（永不重置）", fn: function () { item.cycle = eff === "special" ? "daily" : "special"; if (item.cycle === "special" && !item.source) item.source = "交办"; App.commitData(); App.renderCurrentTab(); } },
      { label: "删除条目", danger: true, fn: function () { confirmDeleteItem(item); } }
    ];
    let closeMenu = null;
    ops.forEach(function (op) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = op.danger ? "btn btn-danger-outline btn-block" : "btn btn-outline btn-block";
      b.textContent = op.label;
      b.addEventListener("click", function () {
        if (closeMenu) closeMenu();
        op.fn();
      });
      body.appendChild(b);
    });
    const cBtn = document.createElement("button");
    cBtn.type = "button"; cBtn.className = "btn btn-secondary"; cBtn.textContent = "取消";
    closeMenu = App.UI.openModal({ title: "更多操作 · " + (item.title || "").slice(0, 16), bodyEl: body, footerEl: cBtn });
    cBtn.addEventListener("click", closeMenu);
  }

  function openManageMenu() {
    const body = document.createElement("div");
    body.className = "section-stack";
    let closeM = null;
    [
      { label: "导入图片 / 文字", fn: openPasteSpecialTasksModal },
      { label: "导入默认清单（26条）", fn: importDefaultFieldWorkList },
      { label: "查看已办归档", fn: openArchivedSpecialModal },
      { label: "雷达提醒设置（提前天数/起始星期）", fn: openRadarSettingsModal }
    ].forEach(function (op) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn-outline btn-block"; b.textContent = op.label;
      b.addEventListener("click", function () { if (closeM) closeM(); op.fn(); });
      body.appendChild(b);
    });
    const cBtn = document.createElement("button");
    cBtn.type = "button"; cBtn.className = "btn btn-secondary"; cBtn.textContent = "关闭";
    closeM = App.UI.openModal({ title: "外业清单管理", bodyEl: body, footerEl: cBtn });
    cBtn.addEventListener("click", closeM);
  }

  /**
   * 读取「中队与路段自定义设置」中的「我的班组」。
   * @returns {string} 班组名称或空串
   */
  function getMyTeamName() {
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      const cfg = App.Storage.loadSquadSettings();
      return cfg && typeof cfg.myTeam === "string" ? cfg.myTeam.trim() : "";
    }
    return "";
  }

  /**
   * 判断一条固定/专项工作是否属于「我的班组 + 全线通用项」：
   * - 若未标注任何「XX班组」，视为全线通用项，保留；
   * - 若标注了班组，仅当包含当前「我的班组」时保留。
   * @param {{title?: string, note?: string}} item - 工作条目
   * @param {string} myTeam - 用户设置的班组名
   * @returns {boolean} 是否保留
   */
  function matchesMyTeamOrGeneral(item, myTeam) {
    const cleanMy = String(myTeam || "").trim();
    if (!cleanMy) {
      return true;
    }
    const text = [item && item.title, item && item.note].filter(Boolean).join(" ");
    const teamMatches = text.match(/[\u4e00-\u9fa5]{2,6}班组/g);
    if (!teamMatches || teamMatches.length === 0) {
      return true; // 无班组标签 -> 全线通用项，保留
    }
    const myCore = cleanMy.replace(/班组$/, "");
    return teamMatches.some(function (t) {
      return t === cleanMy || (myCore && t.indexOf(myCore) !== -1);
    });
  }

  function ensureBuiltinSpecialItems() {
    try {
      if (global.localStorage.getItem(BUILTIN_SPECIAL_FLAG) === "1") {
        return;
      }
      const routine = ensureRoutineStore();
      const now = Date.now();
      const originalCount = routine.items.length;
      let orderBase = originalCount + 1;
      let changed = false;
      BUILTIN_SPECIAL_ITEMS.forEach(function (it) {
        const exists = routine.items.some(function (ex) {
          return ex && ex.cycle === "special" && ex.title === it.title;
        });
        if (!exists) {
          routine.items.push({
            id: App.Utils.generateId("rt"),
            order: orderBase,
            cycle: "special",
            title: it.title,
            note: it.note,
            completed: false,
            completedAt: "",
            createdAt: now,
            updatedAt: now
          });
          orderBase += 1;
          changed = true;
        }
      });
      if (changed && App.Storage && App.Storage.saveData && !App.Storage.saveData(App.getData())) {
        routine.items.length = originalCount;
        return;
      }
      global.localStorage.setItem(BUILTIN_SPECIAL_FLAG, "1");
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 智能拆解粘贴的 Word/微信工作安排文本，提取编号条目、截止日期、责任班组与关键桩号。
   * @param {string} rawText - 粘贴文本
   * @returns {Array<{title: string, note: string}>} 拆解后的待办条目数组
   */
  function parseWorkScheduleText(rawText) {
    const lines = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean);
    if (lines.length === 0) {
      return [];
    }

    let currentDeadline = "";
    const deadlineRe = /(\d{1,2}月\d{1,2}日(?:前|止)?)/g;
    const teamRe = /([\u4e00-\u9fa5]{2,4}班组)/g;
    const stakeRe = /[kK]\d{3,5}(?:\+\d{1,4})?/g;
    const results = [];

    lines.forEach(function (line) {
      const dates = line.match(deadlineRe);
      if (dates && dates.length > 0) {
        currentDeadline = dates.join("/");
      }
      // 识别编号行或明显任务行；纯标题行只更新 currentDeadline 不单独拆为任务
      const isItem = /^\d+\s*[、\.．\)）]/.test(line);
      if (!isItem) {
        return;
      }
      const cleanTitle = line.replace(/^\d+\s*[、\.．\)）]\s*/, "").replace(/[。；;]+$/, "").trim();
      if (!cleanTitle) {
        return;
      }
      const teams = line.match(teamRe) || [];
      const stakes = line.match(stakeRe) || [];
      const noteParts = [];
      if (teams.length > 0) {
        noteParts.push(Array.from(new Set(teams)).join("、"));
      }
      if (stakes.length > 0) {
        noteParts.push(Array.from(new Set(stakes)).map(function (s) { return s.toUpperCase(); }).join("、"));
      }
      if (currentDeadline) {
        noteParts.push(currentDeadline);
      }
      results.push({
        title: cleanTitle,
        note: noteParts.join(" · ")
      });
    });

    // 若文本无编号行，则按换行整段兜底拆分
    if (results.length === 0) {
      lines.forEach(function (l) {
        if (l.length >= 4) {
          results.push({
            title: l.replace(/[。；;]+$/, ""),
            note: currentDeadline
          });
        }
      });
    }
    return results;
  }

  /**
   * 打开「导入图片 / 复制文字识别」弹窗，支持：
   * 1) 一键读取剪贴板文字或手动粘贴全文，自动拆解为「专项/临时」任务；
   * 2) 导入/拍照图片预览，若浏览器支持原生 TextDetector 则自动本地 OCR 提字并拆解。
   * @returns {void}
   */
  function openPasteSpecialTasksModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "可导入通知截图/拍照，或复制微信/Word 文字一键读取。系统会自动按编号拆分并提取截止日期、责任班组和桩号。";
    body.appendChild(tip);

    // 纯文本轻量化模式：仅保留文字粘贴/剪贴板读取，不再渲染图片上传入口
    const toolRow = document.createElement("div");
    const readClipBtn = document.createElement("button");
    readClipBtn.type = "button";
    readClipBtn.className = "btn btn-sm btn-outline btn-block";
    readClipBtn.textContent = "读取剪贴板文字";
    toolRow.appendChild(readClipBtn);
    body.appendChild(toolRow);

    // 保留空占位节点以兼容后续状态逻辑
    const imgInput = document.createElement("input");
    imgInput.type = "file";
    imgInput.hidden = true;
    const imgStatusBox = document.createElement("div");
    imgStatusBox.style.display = "none";

    const textarea = document.createElement("textarea");
    textarea.className = "form-control";
    textarea.rows = 6;
    textarea.placeholder = "在此粘贴工作安排文字，或点击上方「导入图片 / 读取剪贴板文字」自动填入...";
    body.appendChild(App.UI.createFormGroup("识别 / 粘贴原文", textarea, { required: true }));

    const myTeam = getMyTeamName();
    let filterOnlyMyTeam = Boolean(myTeam);

    const previewBox = document.createElement("div");
    previewBox.className = "section-stack";

    if (myTeam) {
      const teamCheckLabel = document.createElement("label");
      teamCheckLabel.className = "inline-check-row";
      const teamCb = document.createElement("input");
      teamCb.type = "checkbox";
      teamCb.className = "routine-checkbox";
      teamCb.style.marginTop = "0";
      teamCb.checked = true;
      teamCb.addEventListener("change", function () {
        filterOnlyMyTeam = teamCb.checked;
        renderPreview();
      });
      const teamTxt = document.createElement("span");
      teamTxt.textContent = "仅保留我的班组（" + myTeam + "）及全线通用项";
      teamCheckLabel.appendChild(teamCb);
      teamCheckLabel.appendChild(teamTxt);
      body.appendChild(teamCheckLabel);
    }

    body.appendChild(previewBox);

    function renderPreview() {
      previewBox.textContent = "";
      const rawItems = parseWorkScheduleText(textarea.value);
      if (rawItems.length === 0) return;
      const items = filterOnlyMyTeam && myTeam
        ? rawItems.filter(function (it) { return matchesMyTeamOrGeneral(it, myTeam); })
        : rawItems;
      const skippedCount = rawItems.length - items.length;
      const head = document.createElement("div");
      head.className = "text-muted";
      head.style.fontWeight = "600";
      head.textContent =
        "已识别 " +
        rawItems.length +
        " 条，将导入 " +
        items.length +
        " 条" +
        (skippedCount > 0 ? "（已自动过滤其他班组 " + skippedCount + " 条）" : "") +
        "：";
      previewBox.appendChild(head);
      items.slice(0, 8).forEach(function (it, idx) {
        const row = document.createElement("div");
        row.className = "card";
        row.style.padding = "8px 10px";
        row.textContent = idx + 1 + ". " + it.title + (it.note ? " [" + it.note + "]" : "");
        previewBox.appendChild(row);
      });
      if (items.length > 8) {
        const more = document.createElement("div");
        more.className = "text-muted";
        more.textContent = "…其余 " + (items.length - 8) + " 条将在导入时一并加入";
        previewBox.appendChild(more);
      }
    }

    textarea.addEventListener("input", renderPreview);
    textarea.addEventListener("paste", function () {
      global.setTimeout(renderPreview, 50);
    });

    readClipBtn.addEventListener("click", function () {
      if (!global.navigator || !global.navigator.clipboard || typeof global.navigator.clipboard.readText !== "function") {
        App.UI.showToast("当前环境不支持一键读取剪贴板，请长按输入框手动粘贴", "warning");
        textarea.focus();
        return;
      }
      global.navigator.clipboard
        .readText()
        .then(function (clipText) {
          const text = String(clipText || "").trim();
          if (!text) {
            App.UI.showToast("剪贴板暂无文字内容", "info");
            return;
          }
          textarea.value = text;
          renderPreview();
          App.UI.showToast("已读取剪贴板文字并完成识别", "success");
        })
        .catch(function () {
          App.UI.showToast("未授权读取剪贴板，请长按输入框手动粘贴", "warning");
          textarea.focus();
        });
    });

    imgInput.addEventListener("change", function () {
      const file = imgInput.files && imgInput.files[0];
      imgInput.value = "";
      if (!file) return;

      imgStatusBox.textContent = "";
      imgStatusBox.style.display = "";

      const previewImg = document.createElement("img");
      previewImg.alt = "已导入的通知图片";
      previewImg.style.maxWidth = "100%";
      previewImg.style.maxHeight = "200px";
      previewImg.style.objectFit = "contain";
      previewImg.style.borderRadius = "8px";
      previewImg.style.border = "1px solid var(--border-color, #cbd5e1)";
      const objectUrl = URL.createObjectURL(file);
      previewImg.src = objectUrl;
      imgStatusBox.appendChild(previewImg);

      const hint = document.createElement("div");
      hint.className = "text-muted";
      hint.style.fontSize = "12px";
      imgStatusBox.appendChild(hint);

      // 若浏览器原生支持 TextDetector（部分安卓 Chrome 支持），直接本地离线识别文字
      if (typeof global.TextDetector === "function" && typeof global.createImageBitmap === "function") {
        hint.textContent = "正在尝试本机离线识别图片文字…";
        global
          .createImageBitmap(file)
          .then(function (bitmap) {
            const detector = new global.TextDetector();
            return detector.detect(bitmap).then(function (blocks) {
              if (bitmap && typeof bitmap.close === "function") {
                bitmap.close();
              }
              return blocks || [];
            });
          })
          .then(function (blocks) {
            const lines = blocks
              .map(function (b) {
                return String((b && b.rawValue) || "").trim();
              })
              .filter(Boolean);
            if (lines.length > 0) {
              textarea.value = lines.join("\n");
              renderPreview();
              hint.textContent = "已识别 " + lines.length + " 行文字，请核对后点击「拆解并导入专项清单」。";
              App.UI.showToast("已自动识别图片文字", "success");
            } else {
              hint.textContent = "未检测到清晰文字；建议用微信/系统相册「提取文字」后点击上方「读取剪贴板文字」。";
            }
          })
          .catch(function () {
            hint.textContent = "当前环境未能自动识别图片文字；建议用微信/系统相册「提取文字」后点击「读取剪贴板文字」粘贴。";
          });
      } else {
        hint.textContent =
          "图片已加载（当前浏览器暂不支持内置离线 OCR）。建议在微信/系统相册长按图片「提取文字」，复制后点上方「读取剪贴板文字」一键拆解，也可对照图片直接补充。";
      }
    });

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-primary";
    importBtn.textContent = "拆解并导入专项清单";
    footer.appendChild(cancelBtn);
    footer.appendChild(importBtn);

    const close = App.UI.openModal({
      title: "导入图片 / 复制文字识别",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    importBtn.addEventListener("click", function () {
      const rawItems = parseWorkScheduleText(textarea.value);
      if (rawItems.length === 0) {
        App.UI.showToast("请先粘贴文字或识别图片内容", "warning");
        return;
      }
      const items = filterOnlyMyTeam && myTeam
        ? rawItems.filter(function (it) { return matchesMyTeamOrGeneral(it, myTeam); })
        : rawItems;
      const skippedCount = rawItems.length - items.length;
      if (items.length === 0) {
        App.UI.showToast("筛选后无匹配任务（可取消勾选「仅保留我的班组」后导入全部）", "warning");
        return;
      }
      const routine = ensureRoutineStore();
      const now = Date.now();
      let orderBase = routine.items.length + 1;
      items.forEach(function (it) {
        routine.items.push({
          id: App.Utils.generateId("rt"),
          order: orderBase,
          cycle: "special",
          title: it.title,
          note: it.note,
          completed: false,
          completedAt: "",
          createdAt: now,
          updatedAt: now
        });
        orderBase += 1;
      });
      activeCycle = "special";
      App.commitData();
      close();
      App.UI.showToast(
        "已拆解并导入 " +
          items.length +
          " 条专项/临时任务" +
          (skippedCount > 0 ? "（已过滤其他班组 " + skippedCount + " 条）" : ""),
        "success"
      );
    });
  }

  // 新增/编辑固定工作时的常用备注快捷词
  const QUICK_NOTES = ["排班表为准", "按分配", "通知为准", "分配为准"];

  // 26 条标准外业工作清单模板（仅在用户主动点击“一键导入外业工作清单”时写入，不强制写死）
  const DEFAULT_FIELD_WORK_TEMPLATE = [
    // 每日（11项）
    { order: 1, cycle: "daily", title: "出车前检查", note: "" },
    { order: 2, cycle: "daily", title: "巡查记录（含附表）", note: "" },
    { order: 3, cycle: "daily", title: "过站签到表", note: "" },
    { order: 4, cycle: "daily", title: "班长安全日志", note: "" },
    { order: 5, cycle: "daily", title: "施工现场检查表", note: "" },
    { order: 6, cycle: "daily", title: "车辆救援服务回访表", note: "" },
    { order: 7, cycle: "daily", title: "服务区适老化检查", note: "" },
    { order: 8, cycle: "daily", title: "服务区签到、路警签到", note: "" },
    { order: 9, cycle: "daily", title: "报修（跟进修复）", note: "" },
    { order: 10, cycle: "daily", title: "案件材料（违法案件、赔补偿、逃逸）", note: "" },
    { order: 11, cycle: "daily", title: "阳光路政系统各板块录入", note: "" },
    // 每周（4项）
    { order: 12, cycle: "weekly", title: "班组安全生产检查表（录系统）", note: "排班表为准" },
    { order: 13, cycle: "weekly", title: "班组安全会议、学习记录", note: "" },
    { order: 14, cycle: "weekly", title: "隧道交通锥检查", note: "按分配" },
    { order: 15, cycle: "weekly", title: "收费站现场入口拒超监督检查表", note: "排班表为准" },
    // 每月25日前（11项）
    { order: 16, cycle: "monthly", title: "构造物检查记录表", note: "" },
    { order: 17, cycle: "monthly", title: "建筑控制区检查登记表", note: "" },
    { order: 18, cycle: "monthly", title: "交通标志牌检查登记表", note: "" },
    { order: 19, cycle: "monthly", title: "桥下空间检查表", note: "" },
    { order: 20, cycle: "monthly", title: "燃气管道检查表", note: "" },
    { order: 21, cycle: "monthly", title: "路政养护联合巡查情况记录表", note: "排班表为准" },
    { order: 22, cycle: "monthly", title: "路政协助巡查告知表", note: "排班表为准" },
    { order: 23, cycle: "monthly", title: "服务区月度考核表", note: "排班表为准" },
    { order: 24, cycle: "monthly", title: "车辆救援服务单位考核表", note: "排班表为准" },
    { order: 25, cycle: "monthly", title: "联合治超专项行动货车检查汇总表", note: "通知为准" },
    { order: 26, cycle: "monthly", title: "车辆安全检查", note: "分配为准" }
  ];

  // 子 Tab 状态：checklist（外业工作清单）/ projects（建控区施工）/ focusAreas（重点关注区域）
  let activeSubTab = "checklist";
  // 当前选中的周期标签：daily / weekly / monthly
  let activeCycle = "daily";

  /**
   * 兜底并获取 routine 数据节点，确保 items 与 resetKeys 字段结构完整。
   * @returns {{items: Array<object>, resetKeys: {daily: string, weekly: string, monthly: string}}} routine 节点
   */
  function ensureRoutineStore() {
    const data = App.getData();
    if (!data.routine || typeof data.routine !== "object") {
      data.routine = {
        templates: [],
        months: {},
        items: [],
        resetKeys: { daily: "", weekly: "", monthly: "" }
      };
    }
    if (!Array.isArray(data.routine.items)) {
      data.routine.items = [];
    }
    if (!data.routine.resetKeys || typeof data.routine.resetKeys !== "object") {
      data.routine.resetKeys = { daily: "", weekly: "", monthly: "" };
    }
    return data.routine;
  }

  /**
   * 计算当前系统时间对应的三个周期重置标识。
   * @param {Date} [now=new Date()] - 基准时间
   * @returns {{daily: string, weekly: string, monthly: string}} 当前各周期标识
   */
  function getCurrentCycleKeys(now) {
    const d = now instanceof Date ? now : new Date();
    return {
      daily: App.Utils.formatDateOnly(d),
      weekly: App.Utils.getCurrentWeekKey(d),
      monthly: App.Utils.getCurrentMonthKey(d)
    };
  }

  /**
   * 检查并执行周期自动重置：
   * - 每日：日期变化时自动重置勾选状态
   * - 每周：跨自然周（周一）自动重置
   * - 每月25日前：跨自然月自动重置
   * @param {{silent?: boolean, now?: Date}} [options] - 可选配置（silent 为 true 时不弹 Toast）
   * @returns {string[]} 本次触发自动重置的周期键列表
   */
  function checkAndResetCycles(options) {
    if (App.Storage && typeof App.Storage.isMainDataProtected === "function" && App.Storage.isMainDataProtected()) return [];
    const opts = options || {};
    ensureBuiltinSpecialItems();
    const routine = ensureRoutineStore();
    const currentKeys = getCurrentCycleKeys(opts.now);
    const resetLabels = [];
    const resetCycleKeys = [];
    let dirty = false;

    CYCLES.forEach(function (cfg) {
      const key = cfg.key;
      if (key === "special") {
        // 专项/临时任务不随自然日/周/月自动重置
        return;
      }
      const lastKey = typeof routine.resetKeys[key] === "string" ? routine.resetKeys[key] : "";
      const nextKey = currentKeys[key];

      if (!lastKey) {
        // 首次记录当前周期标识，避免误清空同周期内刚勾选或刚恢复的条目
        routine.resetKeys[key] = nextKey;
        dirty = true;
        return;
      }

      if (lastKey !== nextKey) {
        let hadCompleted = false;
        routine.items.forEach(function (item) {
          if (item && item.cycle === key) {
            if (item.completed && item.vmsCompletion && item.vmsCompletion.date === getVmsToday(opts.now)) return;
            if (item.completed || item.completedAt) {
              hadCompleted = true;
            }
            if (item.completed && isVmsRoutineTask(item)) setVmsCompletionMarker(item, false);
            item.completed = false;
            item.completedAt = "";
          }
        });
        routine.resetKeys[key] = nextKey;
        dirty = true;
        if (hadCompleted) {
          resetCycleKeys.push(key);
          resetLabels.push(cfg.label);
        }
      }
    });

    if (dirty) {
      App.Storage.saveData(App.getData());
    }

    if (resetLabels.length > 0 && !opts.silent && App.UI && App.UI.showToast) {
      App.UI.showToast("已按新周期自动重置：" + resetLabels.join("、"), "info");
    }

    return resetCycleKeys;
  }

  /**
   * 按序号升序获取指定周期下的固定工作条目。
   * @param {string} cycleKey - 周期键（daily / weekly / monthly）
   * @returns {Array<object>} 排序后的条目列表
   */
  function getCycleItems(cycleKey) {
    return readRoutineItems()
      .filter(function (item) {
        return item && item.cycle === cycleKey;
      })
      .sort(function (a, b) {
        const oa = Number(a.order) || 0;
        const ob = Number(b.order) || 0;
        if (oa !== ob) {
          return oa - ob;
        }
        return String(a.id || "").localeCompare(String(b.id || ""));
      });
  }

  /**
   * 统计指定周期的完成进度。
   * @param {string} cycleKey - 周期键
   * @returns {{total: number, done: number, pending: number, percent: number}} 进度数据
   */
  function getCycleStats(cycleKey) {
    const list = getCycleItems(cycleKey);
    const total = list.length;
    const done = list.filter(function (item) {
      return Boolean(item.completed);
    }).length;
    const pending = total - done;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return {
      total: total,
      done: done,
      pending: pending,
      percent: percent
    };
  }

  /**
   * 判断每月25日前预警状态：当系统日期处于 20日~25日 且每月清单存在未完成项时触发。
   * @param {Date} [now=new Date()] - 当前日期
   * @returns {{active: boolean, dayOfMonth: number, daysLeft: number, pendingCount: number, totalCount: number}} 预警信息
   */
  function getMonthlyDeadlineWarning(now) {
    const d = now instanceof Date ? now : new Date();
    const dayOfMonth = d.getDate();
    const stats = getCycleStats("monthly");
    const active = dayOfMonth >= 20 && dayOfMonth <= 25 && stats.pending > 0;
    return {
      active: active,
      dayOfMonth: dayOfMonth,
      daysLeft: Math.max(0, 25 - dayOfMonth),
      pendingCount: stats.pending,
      totalCount: stats.total
    };
  }

  /**
   * 计算新增条目时的默认序号（在现有最大序号上 + 1）。
   * @returns {number} 推荐序号
   */
  function getNextOrderNumber() {
    const routine = ensureRoutineStore();
    let maxOrder = 0;
    routine.items.forEach(function (item) {
      const num = Number(item && item.order);
      if (Number.isFinite(num) && num > maxOrder) {
        maxOrder = num;
      }
    });
    return maxOrder + 1;
  }

  /**
   * 一键导入 26 条标准外业工作清单；已有条目自动按模板键与周期+名称去重，保护用户自定义改动。
   * @returns {void}
   */
  function importDefaultFieldWorkList() {
    const routine = ensureRoutineStore();
    const currentKeys = getCurrentCycleKeys();
    const existingPresetKeys = new Set();
    const existingTitleKeys = new Set();

    routine.items.forEach(function (item) {
      if (item.presetKey) {
        existingPresetKeys.add(item.presetKey);
      }
      existingTitleKeys.add(item.cycle + "::" + String(item.title || "").trim());
    });

    let addedCount = 0;
    DEFAULT_FIELD_WORK_TEMPLATE.forEach(function (tpl) {
      const presetKey = tpl.cycle + "_" + tpl.order;
      const titleKey = tpl.cycle + "::" + tpl.title;
      if (existingPresetKeys.has(presetKey) || existingTitleKeys.has(titleKey)) {
        return;
      }
      routine.items.push({
        id: App.Utils.generateId("rt"),
        order: tpl.order,
        title: tpl.title,
        cycle: tpl.cycle,
        note: tpl.note,
        completed: false,
        completedAt: "",
        presetKey: presetKey
      });
      addedCount += 1;
    });

    // 确保周期标识已初始化，后续跨日/跨周/跨月可准确自动重置
    CYCLES.forEach(function (cfg) {
      if (!routine.resetKeys[cfg.key]) {
        routine.resetKeys[cfg.key] = currentKeys[cfg.key];
      }
    });

    if (addedCount === 0) {
      App.UI.showToast("默认 26 项外业工作清单已全部存在，无需重复导入", "info");
      return;
    }

    App.commitData();
    App.UI.showToast("已导入 " + addedCount + " 项外业工作清单", "success");
  }

  /**
   * 切换单条清单项的勾选完成状态并记录完成时间。
   * @param {object} item - 清单条目对象
   * @returns {void}
   */
  function readRoutineItems() {
    const data = App.getData && App.getData();
    return data && data.routine && Array.isArray(data.routine.items) ? data.routine.items : [];
  }

  function isVmsRoutineTask(item) {
    if (!item) return false;
    const tag = String(item.taskTag || "").trim().toLowerCase();
    if (tag) return tag === "vms_check";
    return item.presetKey === "vms_check" || /情报板/.test(item.title || "");
  }

  function vmsScope() {
    const project = App.ProjectConfig;
    return project && project.getScopeFilter ? project.getScopeFilter() : {};
  }

  function vmsScopeKey(scope) {
    return JSON.stringify([scope.orgId || "", scope.projectId || "", scope.squadId || ""]);
  }

  function vmsTaskApplies(item, scope, team) {
    return isVmsRoutineTask(item) && ["orgId", "projectId", "squadId"].every(function (key) {
      return !item[key] || item[key] === scope[key];
    }) && matchesMyTeamOrGeneral(item, team);
  }

  function getVmsToday(now) {
    const date = now instanceof Date ? now : new Date();
    const route = App.PatrolRouteUI;
    return route && route.formatIsoWithOffset ? route.formatIsoWithOffset(date.getTime()).slice(0, 10) : App.Utils.formatDateOnly(date);
  }

  function hasManualVmsCompletion(date, item) {
    const scope = vmsScope();
    const key = vmsScopeKey(scope);
    const team = getMyTeamName();
    return (item ? [item] : readRoutineItems()).some(function (task) {
      if (!vmsTaskApplies(task, scope, team) || !task.completed) return false;
      const marker = task.vmsCompletion;
      return !marker || (marker.source === "manual" && marker.date === date && marker.scopeKey === key);
    });
  }

  function setVmsCompletionMarker(item, completed, date, source, scope) {
    if (completed) item.vmsCompletion = { source: source, date: date, scopeKey: vmsScopeKey(scope) };
    else delete item.vmsCompletion;
    item.updatedAt = Math.max(Date.now(), (Number(item.updatedAt) || 0) + 1);
  }

  function setRoutineCompletion(item, completed, now) {
    const cycle = getEffectiveCycle(item);
    item.completed = completed;
    item.completedAt = completed ? App.Utils.formatDateTime(now) : "";
    if (cycle === "weekly") item.completedPeriodKey = completed ? getIsoWeekKey(now) : "";
    else if (cycle === "monthly") item.completedPeriodKey = completed ? getMonthKey(now) : "";
    else if (cycle === "special") item.archivedAt = completed ? item.completedAt : "";
  }

  // 只由情报板写操作调用。当天且同作用域的自动勾选才能由撤销回退。
  function syncVmsCompletion(date, allDone) {
    if (date !== getVmsToday()) return true;
    const scope = vmsScope();
    const key = vmsScopeKey(scope);
    const team = getMyTeamName();
    const updates = readRoutineItems().filter(function (item) {
      if (!vmsTaskApplies(item, scope, team)) return false;
      const marker = item.vmsCompletion;
      const todayAuto = marker && marker.source === "auto" && marker.scopeKey === key && marker.date === date;
      const expiredDailyAuto = item.cycle === "daily" && marker && marker.source === "auto" &&
        marker.scopeKey === key && marker.date < date;
      return allDone ? !item.completed || expiredDailyAuto : item.completed && todayAuto;
    });
    if (!updates.length) return true;
    const routine = ensureRoutineStore();
    const now = new Date();
    const keys = getCurrentCycleKeys(now);
    const oldKeys = Object.assign({}, routine.resetKeys);
    const originals = updates.map(item => Object.assign({}, item));
    updates.forEach(function (item) {
      if (keys[item.cycle] && !routine.resetKeys[item.cycle]) routine.resetKeys[item.cycle] = keys[item.cycle];
      setRoutineCompletion(item, allDone, now);
      setVmsCompletionMarker(item, allDone, date, "auto", scope);
    });
    if (App.commitData({ skipRender: true })) return true;
    routine.resetKeys = oldKeys;
    updates.forEach(function (item, index) {
      Object.keys(item).forEach(keyName => { if (!Object.hasOwn(originals[index], keyName)) delete item[keyName]; });
      Object.assign(item, originals[index]);
    });
    return false;
  }

  function toggleItemCompleted(item) {
    if (!item) {
      return;
    }
    const routine = ensureRoutineStore();
    const currentKeys = getCurrentCycleKeys();
    if (!routine.resetKeys[item.cycle]) {
      routine.resetKeys[item.cycle] = currentKeys[item.cycle];
    }

    setRoutineCompletion(item, !item.completed, new Date());
    if (isVmsRoutineTask(item)) setVmsCompletionMarker(item, item.completed, getVmsToday(), "manual", vmsScope());
    App.commitData();
  }

  /**
   * 一键将当前周期下所有尚未勾选的条目全部标记为已完成（供交表/录完系统后批量销项）。
   * @param {string} cycleKey - 周期键（daily / weekly / monthly）
   * @returns {number} 本次新勾选完成的条数
   */
  function completeAllInCurrentCycle(cycleKey) {
    const cfg = CYCLES.find(function (c) {
      return c.key === cycleKey;
    });
    const routine = ensureRoutineStore();
    const currentKeys = getCurrentCycleKeys();
    if (!routine.resetKeys[cycleKey]) {
      routine.resetKeys[cycleKey] = currentKeys[cycleKey];
    }

    const cycleItems = routine.items.filter(function (x) {
      return x && x.cycle === cycleKey;
    });
    if (cycleItems.length === 0) {
      App.UI.showToast("当前“" + (cfg ? cfg.label : "") + "”分组暂无条目，请先导入或新增", "warning");
      return 0;
    }

    const now = new Date();
    const date = getVmsToday();
    const scope = vmsScope();
    let newlyCompleted = 0;
    cycleItems.forEach(function (item) {
      if (!item.completed) {
        setRoutineCompletion(item, true, now);
        if (isVmsRoutineTask(item)) setVmsCompletionMarker(item, true, date, "manual", scope);
        newlyCompleted += 1;
      }
    });

    if (newlyCompleted === 0) {
      App.UI.showToast("“" + (cfg ? cfg.label : "") + "”已全部完成，无需重复全选", "info");
      return 0;
    }

    App.commitData();
    App.UI.showToast("已全选完成“" + (cfg ? cfg.label : "") + "”共 " + newlyCompleted + " 项", "success");
    return newlyCompleted;
  }

  /**
   * 手动重置当前选中周期的勾选状态（带二次确认，便于特殊班次重走流程）。
   * @param {string} cycleKey - 当前周期键
   * @returns {void}
   */
  function confirmResetCurrentCycle(cycleKey) {
    const cfg = CYCLES.find(function (c) {
      return c.key === cycleKey;
    });
    const stats = getCycleStats(cycleKey);
    if (stats.done === 0) {
      App.UI.showToast("当前“" + (cfg ? cfg.label : "") + "”清单暂无已勾选项", "info");
      return;
    }

    App.UI.confirmDialog(
      "重置当前周期勾选",
      "将清除“" + (cfg ? cfg.label : "") + "”下已勾选的 " + stats.done + " 项完成状态与完成时间，是否继续？",
      { confirmText: "确认重置", danger: true }
    ).then(function (confirmed) {
      if (!confirmed) {
        return;
      }
      const routine = ensureRoutineStore();
      routine.items.forEach(function (item) {
        if (item && item.cycle === cycleKey) {
          if (item.completed && isVmsRoutineTask(item)) setVmsCompletionMarker(item, false);
          item.completed = false;
          item.completedAt = "";
        }
      });
      routine.resetKeys[cycleKey] = getCurrentCycleKeys()[cycleKey];
      App.commitData();
      App.UI.showToast("已重置“" + (cfg ? cfg.label : "") + "”勾选状态", "success");
    });
  }

  /**
   * 打开新增或编辑固定工作条目的模态弹窗（右下角 + 按钮与卡片编辑按钮共用）。
   * @param {object | null} editingItem - 传入已有条目进入编辑模式，传 null 进入新增模式
   * @returns {void}
   */
  function openRoutineItemModal(editingItem) {
    const isEdit = Boolean(editingItem);
    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 所属周期选择
    const cycleSelect = document.createElement("select");
    cycleSelect.className = "form-control";
    CYCLES.forEach(function (cfg) {
      const opt = document.createElement("option");
      opt.value = cfg.key;
      opt.textContent = cfg.label;
      cycleSelect.appendChild(opt);
    });
    cycleSelect.value = isEdit ? editingItem.cycle : activeCycle;

    // 2. 工作名称输入
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "例如：桥下空间检查表";
    titleInput.value = isEdit ? editingItem.title || "" : "";

    // 3. 备注输入与常用标签快捷点选
    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "选填（如：排班表为准、按分配、通知为准）";
    noteInput.value = isEdit ? editingItem.note || "" : "";

    const quickNoteBox = document.createElement("div");
    quickNoteBox.className = "quick-tags-box";
    QUICK_NOTES.forEach(function (tagText) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "quick-tag-btn";
      chip.textContent = tagText;
      chip.addEventListener("click", function () {
        noteInput.value = tagText;
      });
      quickNoteBox.appendChild(chip);
    });

    // 4. 排序序号输入
    const orderInput = document.createElement("input");
    orderInput.type = "number";
    orderInput.inputMode = "numeric";
    orderInput.min = "1";
    orderInput.step = "1";
    orderInput.className = "form-control";
    orderInput.value = String(isEdit ? editingItem.order || 1 : getNextOrderNumber());

    body.appendChild(App.UI.createFormGroup("所属周期", cycleSelect, { required: true }));
    body.appendChild(App.UI.createFormGroup("工作项名称", titleInput, { required: true }));

    const noteGroup = App.UI.createFormGroup("备注标签（选填）", noteInput);
    noteGroup.appendChild(quickNoteBox);
    body.appendChild(noteGroup);

    body.appendChild(App.UI.createFormGroup("序号（用于排序展示）", orderInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存新增";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑固定工作项" : "新增固定工作",
      bodyEl: body,
      footerEl: footer
    });

    function handleSave() {
      const title = titleInput.value.trim();
      if (!title) {
        App.UI.showToast("请输入工作项名称", "warning");
        titleInput.focus();
        return;
      }

      const cycle = cycleSelect.value || "daily";
      const note = noteInput.value.trim();
      const parsedOrder = parseInt(orderInput.value, 10);
      const order = Number.isFinite(parsedOrder) && parsedOrder > 0 ? parsedOrder : getNextOrderNumber();
      const routine = ensureRoutineStore();
      const currentKeys = getCurrentCycleKeys();

      if (isEdit) {
        editingItem.title = title;
        editingItem.cycle = cycle;
        editingItem.note = note;
        editingItem.order = order;
        if (isVmsRoutineTask(editingItem) || editingItem.vmsCompletion) {
          editingItem.updatedAt = Math.max(Date.now(), (Number(editingItem.updatedAt) || 0) + 1);
        }
      } else {
        routine.items.push({
          id: App.Utils.generateId("rt"),
          order: order,
          title: title,
          cycle: cycle,
          note: note,
          completed: false,
          completedAt: "",
          presetKey: ""
        });
      }

      if (!routine.resetKeys[cycle]) {
        routine.resetKeys[cycle] = currentKeys[cycle];
      }

      // 新增或改到新周期后自动切到对应周期标签，方便立刻看到结果
      activeCycle = cycle;
      App.commitData();
      close();
      App.UI.showToast(isEdit ? "已更新固定工作项" : "已新增固定工作项", "success");
    }

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", handleSave);
    titleInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleSave();
      }
    });

    if (!isEdit) {
      titleInput.focus();
    }
  }

  /**
   * 删除单条固定工作项（带二次确认）。
   * @param {object} item - 待删除的清单项
   * @returns {void}
   */
  function confirmDeleteItem(item) {
    if (!item) {
      return;
    }
    App.UI.confirmDialog(
      "删除固定工作项",
      "确认删除“" + item.title + "”吗？删除后可随时手动新增或重新一键导入缺失项。",
      { confirmText: "确认删除", danger: true }
    ).then(function (confirmed) {
      if (!confirmed) {
        return;
      }
      const routine = ensureRoutineStore();
      routine.items = routine.items.filter(function (x) {
        return x && x.id !== item.id;
      });
      App.commitData();
      App.UI.showToast("已删除该固定工作项", "info");
    });
  }

  /**
   * 根据当前周期生成顶部周期时间说明文案。
   * @param {string} cycleKey - 周期键
   * @returns {string} 中文日期与重置说明
   */
  function getCycleDateCaption(cycleKey) {
    const now = new Date();
    if (cycleKey === "daily") {
      return App.Utils.formatDateOnly(now) + " · 每日自动重置";
    }
    if (cycleKey === "weekly") {
      return "本周（" + App.Utils.getCurrentWeekKey(now) + " 起）· 周一自动重置";
    }
    return App.Utils.formatMonthLabel(App.Utils.getCurrentMonthKey(now)) + " · 25日前完成，跨月自动重置";
  }

  /**
   * 构建大号易点击的固定工作勾选卡片。
   * @param {object} item - 清单条目对象
   * @returns {HTMLDivElement} 卡片 DOM 节点
   */
  function buildRoutineCard(item) {
    const card = document.createElement("div");
    card.className = "routine-item routine-check-card" + (item.completed ? " is-done" : "");
    card.setAttribute("role", "checkbox");
    card.setAttribute("aria-checked", item.completed ? "true" : "false");
    card.tabIndex = 0;

    // 勾选指示框（大号高对比）
    const checkVisual = document.createElement("span");
    checkVisual.className = "routine-check-box" + (item.completed ? " is-checked" : "");
    checkVisual.setAttribute("aria-hidden", "true");
    checkVisual.textContent = item.completed ? "✓" : "";

    const body = document.createElement("div");
    body.className = "routine-body";

    const headRow = document.createElement("div");
    headRow.className = "routine-title-row";

    const orderTag = document.createElement("span");
    orderTag.className = "routine-order-num";
    orderTag.textContent = "#" + item.order;

    const titleEl = document.createElement("span");
    titleEl.className = "routine-title";
    titleEl.textContent = item.title;

    headRow.appendChild(orderTag);
    headRow.appendChild(titleEl);
    body.appendChild(headRow);

    // 月度外业表自动关联展示台账实时进度（仅做防漏参考，不自动打勾）
    let linkedProgressText = "";
    if (item && item.cycle === "monthly") {
      const data = App.getData ? App.getData() : null;
      const monthPrefix = App.Utils && App.Utils.getCurrentMonthKey ? App.Utils.getCurrentMonthKey(new Date()) : "";
      const titleStr = String(item.title || "");
      if (data && monthPrefix) {
        if (/桥下空间/.test(titleStr) && Array.isArray(data.underBridgeSites) && data.underBridgeSites.length > 0) {
          const doneUb = data.underBridgeSites.filter(function (s) {
            return s && (s.lastCheckedMonth === monthPrefix || String(s.lastCheckedAt || "").indexOf(monthPrefix) === 0);
          }).length;
          linkedProgressText = "本月台账已查 " + doneUb + "/" + data.underBridgeSites.length + " 座";
        } else if (/建筑控制区/.test(titleStr) && data.controlZone && Array.isArray(data.controlZone.records) && data.controlZone.records.length > 0) {
          const doneCz = data.controlZone.records.filter(function (r) {
            return r && String(r.lastReviewedAt || "").indexOf(monthPrefix) === 0;
          }).length;
          linkedProgressText = "本月已复查 " + doneCz + "/" + data.controlZone.records.length + " 处";
        } else if (/服务区/.test(titleStr) && Array.isArray(data.serviceAreaLogs)) {
          const saCnt = data.serviceAreaLogs.filter(function (l) {
            return l && String(l.shiftDate || "").indexOf(monthPrefix) === 0;
          }).length;
          if (saCnt > 0) linkedProgressText = "本月服务区记录 " + saCnt + " 次";
        }
      }
    }

    // 备注小标签、关联台账进度与完成时间徽章
    let completionBadge;
    if (item.note || linkedProgressText || (item.completed && item.completedAt)) {
      const metaRow = document.createElement("div");
      metaRow.className = "routine-tag-row";

      if (item.note) {
        const noteTag = document.createElement("span");
        noteTag.className = "routine-note-tag";
        noteTag.textContent = item.note;
        metaRow.appendChild(noteTag);
      }

      if (linkedProgressText) {
        metaRow.appendChild(App.UI.createBadge(linkedProgressText, "primary"));
      }

      if (item.completed && item.completedAt) {
        completionBadge = App.UI.createBadge("完成：" + item.completedAt, "success");
        metaRow.appendChild(completionBadge);
      }

      body.appendChild(metaRow);
    }

    const vms = App.Modules && App.Modules["vms-inspection"];
    if (vms && vms.appendRoutineActions && vmsTaskApplies(item, vmsScope(), getMyTeamName())) {
      vms.appendRoutineActions(body, item, getVmsToday(), function () {
        card.classList.toggle("is-done", item.completed);
        card.setAttribute("aria-checked", String(item.completed));
        checkVisual.classList.toggle("is-checked", item.completed);
        checkVisual.textContent = item.completed ? "✓" : "";
        if (completionBadge) {
          completionBadge.hidden = !item.completed;
          completionBadge.textContent = item.completed ? "完成：" + item.completedAt : "";
        }
      });
    }

    // 右侧紧凑 ⋯ 操作菜单（防误删，收纳编辑/钉选/转交办/删除）
    const actions = document.createElement("div");
    actions.className = "routine-item-actions";
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-sm btn-ghost-subtle routine-more-btn";
    moreBtn.textContent = "⋯";
    moreBtn.title = "更多操作";
    moreBtn.addEventListener("click", function (event) {
      event.stopPropagation();
      openCardMoreMenu(item, moreBtn);
    });
    actions.appendChild(moreBtn);

    // 防遗忘雷达状态色条 + 多节点专项胶囊
    const ev = evaluateRadarItem(item, new Date());
    if (ev.status === "overdue") card.classList.add("is-radar-overdue");
    else if (ev.status === "soon") card.classList.add("is-radar-soon");
    else if (ev.status === "special") card.classList.add("is-radar-special");
    else if (ev.status === "cycle" || ev.status === "pinned") card.classList.add("is-radar-cycle");

    const hasOverdueMilestone = Array.isArray(ev.milestones) && ev.milestones.some(function (ms) {
      if (ms.completedAt) return false;
      const pd = parseYmd(ms.dueDate);
      return pd !== null && dayDiff(pd, new Date()) < 0;
    });
    const showTopStatusBadge = Boolean(ev.badgeText && ev.status !== "silent" && !(hasOverdueMilestone && ev.status === "overdue"));
    const showSourceBadge = Boolean(item.source && ev.effectiveCycle === "special");
    if (showTopStatusBadge || showSourceBadge) {
      const bWrap = document.createElement("div");
      bWrap.className = "routine-tag-row";
      if (showTopStatusBadge) {
        bWrap.appendChild(App.UI.createBadge(ev.badgeText, ev.badgeTone || "neutral"));
      }
      if (showSourceBadge) {
        bWrap.appendChild(App.UI.createBadge(item.source, "neutral"));
      }
      body.appendChild(bWrap);
    }

    if (ev.milestones && ev.milestones.length > 0) {
      const msRow = document.createElement("div");
      msRow.className = "routine-ms-row";
      ev.milestones.forEach(function (ms) {
        const pd = parseYmd(ms.dueDate);
        const dd = pd ? dayDiff(pd, new Date()) : null;
        const done = Boolean(ms.completedAt);
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "routine-ms-pill" + (done ? " is-done" : (dd !== null && dd < 0 ? " is-overdue" : (dd !== null && dd <= 5 ? " is-soon" : "")));
        const suffix = done ? "已办" : (dd === null ? "" : (dd < 0 ? ("超期" + Math.abs(dd) + "天") : (dd === 0 ? "今日截止" : ("剩" + dd + "天"))));
        pill.textContent = (done ? "✓ " : "○ ") + ms.label + (suffix ? (" · " + suffix) : "");
        pill.addEventListener("click", function (e) {
          e.stopPropagation();
          toggleMilestoneNode(item, ms.id);
        });
        msRow.appendChild(pill);
      });
      body.appendChild(msRow);
    }

    card.appendChild(checkVisual);
    card.appendChild(body);
    card.appendChild(actions);

    card.addEventListener("click", function () {
      toggleItemCompleted(item);
    });
    card.addEventListener("keydown", function (event) {
      if (event.target === card && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        toggleItemCompleted(item);
      }
    });

    return card;
  }

  /**
   * 渲染「外业工作清单」核心区域（含 20~25日红牌提醒、三周期切换与进度、工具栏与勾选卡片列表）。
   * @param {HTMLElement} wrap - 页面容器
   * @returns {void}
   */
  function renderFieldChecklist(wrap) {
    const totalAll = readRoutineItems().length;
    const warning = getMonthlyDeadlineWarning();

    // 1. 每月 20日~25日 未完成红色高亮提醒条
    if (warning.active) {
      const alertBox = document.createElement("section");
      alertBox.className = "alert-banner routine-deadline-alert";
      alertBox.setAttribute("role", "alert");

      const alertHead = document.createElement("div");
      alertHead.className = "alert-banner-title";

      const titleSpan = document.createElement("span");
      titleSpan.textContent =
        warning.daysLeft === 0
          ? "紧急提醒：今日为本月25日截止日！"
          : "月度截止提醒：本月 " + warning.dayOfMonth + " 日（距25日仅剩 " + warning.daysLeft + " 天）";

      const countBadge = App.UI.createBadge("未完成 " + warning.pendingCount + " 项", "danger");
      alertHead.appendChild(titleSpan);
      alertHead.appendChild(countBadge);
      alertBox.appendChild(alertHead);

      const alertDesc = document.createElement("div");
      alertDesc.className = "routine-deadline-desc";
      alertDesc.textContent =
        "「每月25日前」外业清单尚有 " +
        warning.pendingCount +
        " / " +
        warning.totalCount +
        " 项未完成，请及时安排检查与系统录入。";
      alertBox.appendChild(alertDesc);

      if (activeCycle !== "monthly") {
        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.className = "btn btn-sm btn-danger";
        jumpBtn.style.marginTop = "8px";
        jumpBtn.textContent = "立即查看「每月25日前」清单";
        jumpBtn.addEventListener("click", function () {
          activeCycle = "monthly";
          App.renderCurrentTab();
        });
        alertBox.appendChild(jumpBtn);
      }

      wrap.appendChild(alertBox);
    }

    // 2. 顶部融合仪表盘主卡片（深蓝渐变：左侧当前周期大字进度 + 右侧三周期切换药丸 + 进度条 + 底部快捷操作）
    const activeCfg =
      CYCLES.find(function (c) {
        return c.key === activeCycle;
      }) || CYCLES[0];
    const currentItems = getCycleItems(activeCycle);
    const currentStats = getCycleStats(activeCycle);

    const heroCard = document.createElement("section");
    heroCard.className = "issue-hero-dashboard";
    heroCard.setAttribute("aria-label", "固定工作进度仪表盘");

    const heroTop = document.createElement("div");
    heroTop.className = "issue-hero-top";

    const mainStat = document.createElement("div");
    // 雷达仪表盘（移除 0/12 进度条与常驻全选/导入按钮，改为防遗忘雷达胶囊 + 记交办 + 管理）
    const radarNow = new Date();
    const radarCfg = loadRadarSettings();
    const allRoutineItems = readRoutineItems();
    const myTeamTop = getMyTeamName();
    const effTeamMode = myTeamTop ? (teamFilterMode === "auto" ? "mine" : teamFilterMode) : "all";
    const scopedItems = (myTeamTop && effTeamMode === "mine")
      ? allRoutineItems.filter(function (it) { return matchesMyTeamOrGeneral(it, myTeamTop); })
      : allRoutineItems;

    const evaluated = scopedItems.map(function (it) {
      return { item: it, ev: evaluateRadarItem(it, radarNow, radarCfg) };
    });
    const radarCnt = {
      overdue: evaluated.filter(function (x) { return x.ev.status === "overdue"; }).length,
      soon: evaluated.filter(function (x) { return x.ev.status === "soon"; }).length,
      special: evaluated.filter(function (x) { return x.ev.effectiveCycle === "special" && x.ev.inRadar; }).length,
      cycle: evaluated.filter(function (x) { return (x.ev.effectiveCycle === "weekly" || x.ev.effectiveCycle === "monthly") && x.ev.inRadar; }).length
    };

    const radarCard = document.createElement("div");
    radarCard.className = "routine-radar-bar routine-radar-compact";
    const pillRow = document.createElement("div");
    pillRow.className = "routine-radar-pills";
    [
      { key: "overdue", label: "超期", val: radarCnt.overdue, cls: "is-red" },
      { key: "soon", label: "临期", val: radarCnt.soon, cls: "is-orange" }
    ].forEach(function (p) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "routine-radar-pill " + p.cls + (radarFilter === p.key ? " is-active" : "") + (p.val === 0 ? " is-zero" : "");
      b.textContent = p.label + " " + p.val;
      b.addEventListener("click", function () {
        radarFilter = radarFilter === p.key ? "" : p.key;
        radarView = "radar";
        App.renderCurrentTab();
      });
      pillRow.appendChild(b);
    });
    radarCard.appendChild(pillRow);

    const radarOps = document.createElement("div");
    radarOps.className = "routine-radar-ops";
    const addSpBtn = document.createElement("button");
    addSpBtn.type = "button"; addSpBtn.className = "btn btn-sm btn-primary routine-compact-op-btn"; addSpBtn.textContent = "+ 记交办";
    addSpBtn.addEventListener("click", function () { openRoutineItemModal({ cycle: "special", source: "交办" }); });
    const mngBtn = document.createElement("button");
    mngBtn.type = "button"; mngBtn.className = "btn btn-sm btn-outline routine-compact-op-btn"; mngBtn.textContent = "管理 ▾";
    mngBtn.addEventListener("click", openManageMenu);
    radarOps.appendChild(addSpBtn);
    radarOps.appendChild(mngBtn);
    radarCard.appendChild(radarOps);
    wrap.appendChild(radarCard);

    // 单行 4 等分视角切换 Tab（默认落位「必盯」）
    const viewBar = document.createElement("div");
    viewBar.className = "routine-view-tabs-4";
    [
      { key: "radar", label: "必盯(" + evaluated.filter(function (x) { return x.ev.inRadar; }).length + ")" },
      { key: "special", label: "交办" },
      { key: "cycle", label: "周期" },
      { key: "daily", label: "参考" }
    ].forEach(function (v) {
      const vb = document.createElement("button");
      vb.type = "button";
      vb.className = "routine-view-tab-btn" + (radarView === v.key ? " is-active" : "");
      vb.textContent = v.label;
      vb.addEventListener("click", function () {
        radarView = v.key;
        radarFilter = "";
        App.renderCurrentTab();
      });
      viewBar.appendChild(vb);
    });
    wrap.appendChild(viewBar);

    // 紧凑双列轻量快捷入口条（应急/潮汐物资 + 隧道专项快查）
    const quickToolsRow = document.createElement("div");
    quickToolsRow.className = "routine-quick-grid";
    const eaBtn = document.createElement("button");
    eaBtn.type = "button"; eaBtn.className = "routine-quick-entry-btn";
    const eaList = (App.getData && Array.isArray(App.getData().emergencyAssets) && App.getData().emergencyAssets) || [];
    const eaMiss = eaList.filter(function (x) { return x && x.status === "缺损报补"; }).length;
    eaBtn.textContent = "应急/潮汐物资" + (eaMiss > 0 ? " (缺" + eaMiss + ")" : eaList.length > 0 ? " (" + eaList.length + ")" : "");
    eaBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["emergency-assets"]) App.Modules["emergency-assets"].openEmergencyAssetsModal();
    });
    const tcBtn = document.createElement("button");
    tcBtn.type = "button"; tcBtn.className = "routine-quick-entry-btn";
    tcBtn.textContent = "隧道专项快查 (15座)";
    tcBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["tunnel-check"]) App.Modules["tunnel-check"].openTunnelCheckModal();
    });
    quickToolsRow.appendChild(eaBtn);
    quickToolsRow.appendChild(tcBtn);
    wrap.appendChild(quickToolsRow);

    if (totalAll === 0) {
      wrap.appendChild(App.UI.createEmptyState("当前固定工作清单为空", "点击「管理 ▾ → 导入默认清单」或「+ 记交办」开始。", "+ 记交办", function () { openRoutineItemModal({ cycle: "special" }); }));
      return;
    }

    if (myTeamTop && allRoutineItems.length > 0) {
      const teamFilterRow = document.createElement("div");
      teamFilterRow.className = "routine-team-bar";
      [
        { key: "mine", label: "我的班组 + 通用" },
        { key: "all", label: "全部班组 (" + allRoutineItems.length + ")" }
      ].forEach(function (opt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "routine-team-btn" + (effTeamMode === opt.key ? " is-active" : "");
        b.textContent = opt.label;
        b.addEventListener("click", function () { teamFilterMode = opt.key; App.renderCurrentTab(); });
        teamFilterRow.appendChild(b);
      });
      wrap.appendChild(teamFilterRow);
    }

    let listToShow = evaluated.filter(function (x) {
      if (radarView === "radar") {
        if (!x.ev.inRadar) return false;
        if (radarFilter === "overdue") return x.ev.status === "overdue";
        if (radarFilter === "soon") return x.ev.status === "soon";
        if (radarFilter === "special") return x.ev.effectiveCycle === "special";
        if (radarFilter === "cycle") return x.ev.effectiveCycle === "weekly" || x.ev.effectiveCycle === "monthly";
        return true;
      }
      if (radarView === "special") return x.ev.effectiveCycle === "special" && x.ev.status !== "done";
      if (radarView === "cycle") return x.ev.effectiveCycle === "weekly" || x.ev.effectiveCycle === "monthly";
      return x.ev.effectiveCycle === "daily";
    });
    listToShow.sort(function (a, b) {
      if (a.ev.urgencyRank !== b.ev.urgencyRank) return a.ev.urgencyRank - b.ev.urgencyRank;
      return (Number(a.item.order) || 0) - (Number(b.item.order) || 0);
    });

    const listStack = document.createElement("div");
    listStack.className = "section-stack";
    if (listToShow.length === 0) {
      wrap.appendChild(App.UI.createEmptyState(radarView === "radar" ? "当前暂无必盯项" : "当前视角暂无任务", radarView === "radar" ? "例行每日工作已静默收纳在「日常参考」中。" : "可切换其他视角或点击「+ 记交办」新增。"));
      return;
    }
    listToShow.forEach(function (x) {
      listStack.appendChild(buildRoutineCard(x.item));
    });
    wrap.appendChild(listStack);
  }

  /**
   * 渲染固定工作主视图（含“外业清单 / 建控区 / 文件学习”三子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    // 底部导航已独立「文件通知」主 Tab，若旧状态停留在 study 自动回退至外业清单
    if (activeSubTab === "study") {
      activeSubTab = "checklist";
    }
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs sub-tabs-3";
    [
      { key: "checklist", label: "外业清单" },
      { key: "controlZone", label: "建控区" },
      { key: "underBridge", label: "桥下空间" }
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
    wrap.appendChild(subTabs);

    const czMod = App.Modules && App.Modules["control-zone"];
    if (activeSubTab === "controlZone") {
      if (czMod && typeof czMod.renderLedger === "function") {
        czMod.renderLedger(wrap);
      }
      container.appendChild(wrap);
      return;
    }

    const ubMod = App.Modules && App.Modules["under-bridge"];
    if (activeSubTab === "underBridge") {
      if (ubMod && typeof ubMod.render === "function") {
        ubMod.render(wrap);
      }
      container.appendChild(wrap);
      return;
    }

    renderFieldChecklist(wrap);
    container.appendChild(wrap);
  }

  /**
   * 根据当前子 Tab（外业清单 / 建控区 / 桥下空间）返回动态悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    const czMod = App.Modules && App.Modules["control-zone"];
    if (activeSubTab === "controlZone") {
      return {
        label: "新增建控区记录",
        action: function () {
          if (czMod && czMod.openRecordModal) {
            czMod.openRecordModal(null);
          }
        }
      };
    }
    const ubMod = App.Modules && App.Modules["under-bridge"];
    if (activeSubTab === "underBridge") {
      return {
        label: "新增桥下空间",
        action: function () {
          if (ubMod && ubMod.openSiteModal) {
            ubMod.openSiteModal(null);
          }
        }
      };
    }
    return {
      label: "新增固定工作",
      action: function () {
        openRoutineItemModal(null);
      }
    };
  }

  App.Modules = App.Modules || {};
  App.Modules.routine = {
    render: render,
    getFabConfig: getFabConfig,
    checkAndResetCycles: checkAndResetCycles,
    getMonthlyDeadlineWarning: getMonthlyDeadlineWarning,
    getRadarBadgeCount: getRadarBadgeCount,
    getRadarAlertSummary: getRadarAlertSummary,
    evaluateRadarItem: evaluateRadarItem,
    parseMilestoneText: parseMilestoneText,
    loadRadarSettings: loadRadarSettings,
    saveRadarSettings: saveRadarSettings,
    openRadarSettingsModal: openRadarSettingsModal,
    openRoutineItemModal: openRoutineItemModal,
    importDefaultFieldWorkList: importDefaultFieldWorkList,
    completeAllInCurrentCycle: completeAllInCurrentCycle,
    isVmsRoutineTask: isVmsRoutineTask,
    getVmsToday: getVmsToday,
    hasManualVmsCompletion: hasManualVmsCompletion,
    syncVmsCompletion: syncVmsCompletion,
    matchesMyTeamOrGeneral: matchesMyTeamOrGeneral,
    DEFAULT_FIELD_WORK_TEMPLATE: DEFAULT_FIELD_WORK_TEMPLATE,
    RADAR_DEFAULT_SETTINGS: RADAR_DEFAULT_SETTINGS
  };
})(window);
