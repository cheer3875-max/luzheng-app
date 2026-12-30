/**
 * 司机涉赔跟进（防漏回访与跨班接力）模块 — App.DriverClaimsUI
 * - 数据独立存放在 luzheng_custom_db_v1.driverClaims，随 payload.customDb 做 id + updatedAt + deleted 墓碑增量合并
 * - 不污染 issues / getSummaryStats() / 施工统计 / 实时看板 KPI
 * - 严禁存储身份证、银行卡、图片 Base64；任何对外复制/列表副信息默认脱敏手机号
 * - 全部用户文本使用 textContent 渲染，禁用原生 confirm/alert
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  var STATUS_DEFS = [
    { key: "pending_verify", label: "待核查" },
    { key: "waiting_driver", label: "待司机补材" },
    { key: "waiting_internal", label: "待养护/内部核查" },
    { key: "pending_reply", label: "待回复司机" },
    { key: "escalated", label: "升级督办" },
    { key: "closed", label: "已闭环" }
  ];
  var STATUS_MAP = {};
  STATUS_DEFS.forEach(function (s) { STATUS_MAP[s.key] = s.label; });

  var CHANNEL_DEFS = [
    { key: "wechat", label: "微信" },
    { key: "phone", label: "电话" },
    { key: "sms", label: "短信" },
    { key: "hotline_12328", label: "12328" },
    { key: "onsite", label: "现场" }
  ];
  var CHANNEL_MAP = {};
  CHANNEL_DEFS.forEach(function (c) { CHANNEL_MAP[c.key] = c.label; });

  var EVIDENCE_FLAGS = [
    "行车记录仪",
    "现场照片",
    "车损照",
    "监控调取",
    "养护核查",
    "定损单发票",
    "保险报备"
  ];

  var SOON_WINDOW_MS = 2 * 60 * 60 * 1000;
  var HIGH_RISK_WARN_MS = 4 * 60 * 60 * 1000;

  var activeFilter = "open"; // "urgent" | "open" | "high_risk" | "closed"
  var searchKeyword = "";
  var onTabMutatedCb = null;

  // ==================== 纯函数（供单测与跨模块复用） ====================

  /**
   * 手机号脱敏：如 13800131234 -> 138****1234；固话/短号安全掩码。
   */
  function maskPhone(phone) {
    var raw = String(phone || "").trim();
    if (!raw) return "";
    var digits = raw.replace(/\D/g, "");
    if (digits.length >= 11) {
      return digits.slice(0, 3) + "****" + digits.slice(-4);
    }
    if (digits.length >= 7) {
      return digits.slice(0, 3) + "****" + digits.slice(-2);
    }
    if (digits.length >= 4) {
      return digits.slice(0, 1) + "***" + digits.slice(-1);
    }
    return "***";
  }

  /**
   * 车牌脱敏（交班文本简洁安全显示）：如 粤A12388 -> 粤A**88。
   */
  function maskPlate(plate) {
    var s = String(plate || "").trim();
    if (!s) return "";
    if (s.length <= 3) return s;
    if (s.length <= 5) return s.slice(0, 2) + "**" + s.slice(-1);
    return s.slice(0, 2) + "**" + s.slice(-2);
  }

  /**
   * 生成带 +08:00 偏移的 ISO 时间戳（YYYY-MM-DDTHH:mm:00+08:00）。
   */
  function formatIsoWithOffset(ms) {
    var num = Number(ms);
    if (!isFinite(num) || num <= 0) num = Date.now();
    // 统一按东八区墙钟格式输出，避免不同环境时区漂移
    var bj = new Date(num + 8 * 3600 * 1000);
    var y = bj.getUTCFullYear();
    var m = String(bj.getUTCMonth() + 1).padStart(2, "0");
    var d = String(bj.getUTCDate()).padStart(2, "0");
    var hh = String(bj.getUTCHours()).padStart(2, "0");
    var mm = String(bj.getUTCMinutes()).padStart(2, "0");
    return y + "-" + m + "-" + d + "T" + hh + ":" + mm + ":00+08:00";
  }

  /**
   * 将任意 ISO / datetime-local 字符串解析为绝对毫秒时间戳。
   */
  function parseTimeMs(val) {
    if (!val && val !== 0) return 0;
    if (typeof val === "number") return isFinite(val) && val > 0 ? val : 0;
    var s = String(val).trim();
    if (!s) return 0;
    // 无时区后缀的 YYYY-MM-DDTHH:mm 默认视为 +08:00
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
      s = s + (s.length === 16 ? ":00" : "") + "+08:00";
    }
    var ms = Date.parse(s);
    return isFinite(ms) && ms > 0 ? ms : 0;
  }

  function toDateTimeLocalStr(val) {
    var ms = parseTimeMs(val);
    if (!ms) return "";
    return formatIsoWithOffset(ms).slice(0, 16);
  }

  function formatShortBJ(val) {
    var ms = parseTimeMs(val);
    if (!ms) return "";
    var bj = new Date(ms + 8 * 3600 * 1000);
    var m = String(bj.getUTCMonth() + 1).padStart(2, "0");
    var d = String(bj.getUTCDate()).padStart(2, "0");
    var hh = String(bj.getUTCHours()).padStart(2, "0");
    var mm = String(bj.getUTCMinutes()).padStart(2, "0");
    return m + "-" + d + " " + hh + ":" + mm;
  }

  function formatHHMMBJ(val) {
    var ms = parseTimeMs(val);
    if (!ms) return "";
    var bj = new Date(ms + 8 * 3600 * 1000);
    return String(bj.getUTCHours()).padStart(2, "0") + ":" + String(bj.getUTCMinutes()).padStart(2, "0");
  }

  function bjDayKey(ms) {
    var bj = new Date(ms + 8 * 3600 * 1000);
    return bj.getUTCFullYear() + "-" +
      String(bj.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(bj.getUTCDate()).padStart(2, "0");
  }

  /**
   * 计算紧急度："closed" | "overdue" | "soon" | "normal"
   */
  function classifyClaimUrgency(claim, nowMs) {
    if (!claim || claim.status === "closed") return "closed";
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var targetMs = parseTimeMs(claim.nextFollowupAt);
    if (!targetMs) return "overdue";
    var diff = targetMs - now;
    if (diff < 0) return "overdue";
    if (diff <= SOON_WINDOW_MS) return "soon";
    return "normal";
  }

  /**
   * 跨零点夜班安全的下次跟进提示文案（基于绝对时间戳差值）。
   */
  function formatNextFollowupHint(nextFollowupAt, nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var targetMs = parseTimeMs(nextFollowupAt);
    if (!targetMs) return "未设回访时间";
    var diffMs = targetMs - now;
    var hhmm = formatHHMMBJ(targetMs);
    var dayDiffLabel = "";
    var nowDay = bjDayKey(now);
    var targetDay = bjDayKey(targetMs);
    var tomorrowDay = bjDayKey(now + 24 * 3600 * 1000);
    if (targetDay === nowDay) dayDiffLabel = "今天 " + hhmm;
    else if (targetDay === tomorrowDay) dayDiffLabel = "明天 " + hhmm;
    else dayDiffLabel = formatShortBJ(targetMs);

    if (diffMs < 0) {
      var overMin = Math.round(Math.abs(diffMs) / 60000);
      if (overMin < 60) return "逾期 " + Math.max(1, overMin) + "m（" + dayDiffLabel + "）";
      var overH = (Math.abs(diffMs) / 3600000).toFixed(1).replace(/\.0$/, "");
      return "逾期 " + overH + "h（" + dayDiffLabel + "）";
    }
    if (diffMs <= SOON_WINDOW_MS) {
      var leftMin = Math.max(1, Math.round(diffMs / 60000));
      if (leftMin < 60) return "剩 " + leftMin + "m（" + dayDiffLabel + "）";
      var leftH = (diffMs / 3600000).toFixed(1).replace(/\.0$/, "");
      return "剩 " + leftH + "h（" + dayDiffLabel + "）";
    }
    var remH = (diffMs / 3600000).toFixed(1).replace(/\.0$/, "");
    return dayDiffLabel + "（剩 " + remH + "h）";
  }

  /**
   * 排序：高投诉+已逾期 置顶 → 普通已逾期 → 临期(≤2h) → 正常未闭环 → 已闭环；
   * 同档内按 nextFollowupAt 升序（最急在最前）。
   */
  function sortClaims(list, nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    function rank(c) {
      var u = classifyClaimUrgency(c, now);
      if (u === "closed") return 4;
      if (u === "overdue" && c.highRisk) return 0;
      if (u === "overdue") return 1;
      if (u === "soon") return 2;
      return 3;
    }
    return (Array.isArray(list) ? list.slice() : []).sort(function (a, b) {
      var ra = rank(a);
      var rb = rank(b);
      if (ra !== rb) return ra - rb;
      var ta = parseTimeMs(a.nextFollowupAt) || Number.MAX_SAFE_INTEGER;
      var tb = parseTimeMs(b.nextFollowupAt) || Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    });
  }

  /**
   * 保存前硬校验：非 closed 必须填写有效 nextFollowupAt；closed 允许为空。
   * 返回 { ok: boolean, error?: string, warn?: string }
   */
  function validateClaimDraft(draft, nowMs) {
    if (!draft || typeof draft !== "object") {
      return { ok: false, error: "表单数据异常" };
    }
    var status = String(draft.status || "pending_verify");
    var nextMs = parseTimeMs(draft.nextFollowupAt);
    if (status !== "closed" && !nextMs) {
      return { ok: false, error: "未闭环的涉赔记录必须填写「下次跟进时间」" };
    }
    var warn = "";
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    if (status !== "closed" && draft.highRisk && nextMs > now + HIGH_RISK_WARN_MS) {
      warn = "已勾选「高投诉倾向」，建议将回访时间缩短至 4 小时内";
    }
    return { ok: true, warn: warn };
  }

  /**
   * 计算本班结束前（按早08-16 / 中16-24 / 晚00-08 估算，取距今 >= 30min 的最近整点）。
   */
  function getShiftEndIso(nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var bj = new Date(now + 8 * 3600 * 1000);
    var y = bj.getUTCFullYear();
    var m = bj.getUTCMonth();
    var d = bj.getUTCDate();
    var h = bj.getUTCHours();
    var endH = h < 8 ? 8 : (h < 16 ? 16 : 24);
    var endUtcMs = Date.UTC(y, m, d, endH, 0, 0) - 8 * 3600 * 1000;
    if (endUtcMs - now < 30 * 60 * 1000) {
      endUtcMs += 8 * 3600 * 1000;
    }
    return formatIsoWithOffset(endUtcMs);
  }

  function getTomorrow09Iso(nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var bj = new Date(now + 8 * 3600 * 1000);
    var utcMs = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() + 1, 9, 0, 0) - 8 * 3600 * 1000;
    return formatIsoWithOffset(utcMs);
  }

  /**
   * 按状态生成标准对外回复话术（严禁包含完整手机号）。
   */
  function buildReplyTemplate(claim) {
    var c = claim || {};
    var incTxt = c.incidentAt ? formatShortBJ(c.incidentAt) : "此前";
    var locTxt = [c.direction || "", c.stake || ""].filter(Boolean).join("") || "事发路段";
    var plateTxt = c.plateNo ? ("（" + c.plateNo + "）") : "";
    var nextTxt = c.nextFollowupAt ? formatShortBJ(c.nextFollowupAt) : "核查完毕后第一时间";
    var obsTxt = c.obstacleType || "涉路事件";
    var base = "您好，关于您" + plateTxt + "在" + incTxt + "于" + locTxt + "涉及" + obsTxt + "的诉求，";
    if (c.status === "waiting_driver") {
      return base + "我队正在协助登记核查。请补充行车记录仪/现场及车损照片、定损单或发票等相关材料，收到后我们将第一时间推进处理，预计下次向您反馈时间：" + nextTxt + "。";
    }
    if (c.status === "waiting_internal") {
      return base + "目前我队已移交相关养护/监控部门核查巡查台账与现场情况，待核查结果反馈后即联系您说明，预计下次反馈时间：" + nextTxt + "。";
    }
    if (c.status === "pending_reply") {
      return base + "相关核查已有进展，值班人员将于" + nextTxt + "前与您电话沟通确认后续处理方案，请保持电话畅通。";
    }
    if (c.status === "escalated") {
      return base + "我队高度重视，已将该事项升级报送相关负责人督办协调，预计下次向您反馈时间：" + nextTxt + "。";
    }
    if (c.status === "closed") {
      return base + "相关核查与反馈工作已办结。如您后续还有疑问，可随时联系值班室核询。";
    }
    return base + "我队已受理登记并正在核查相关情况，预计于" + nextTxt + "前向您反馈进展，感谢您的理解与配合。";
  }

  /**
   * 生成交班待回访纯文本（强制脱敏，绝不包含完整手机号）。
   */
  function buildHandoverText(list, nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var open = sortClaims(
      (Array.isArray(list) ? list : []).filter(function (c) {
        return c && !c.deleted && c.status !== "closed";
      }),
      now
    );
    if (open.length === 0) return "";
    var lines = open.map(function (c, idx) {
      var loc = c.stake || "未填桩号";
      var pl = c.plateNo ? maskPlate(c.plateNo) : "未填车牌";
      var obs = c.obstacleType || "涉赔事件";
      var stLabel = STATUS_MAP[c.status] || "待核查";
      var risk = c.highRisk ? "｜高投诉" : "";
      var dueTxt = c.nextFollowupAt ? ("｜须 " + formatHHMMBJ(c.nextFollowupAt) + " 前回访") : "";
      if (c.nextFollowupAt && classifyClaimUrgency(c, now) === "overdue") {
        dueTxt = "｜已逾期(原定 " + formatShortBJ(c.nextFollowupAt) + ")";
      }
      var lastTxt = c.lastContactAt ? ("（已联系至" + formatShortBJ(c.lastContactAt) + "）") : "（尚未回访）";
      var blocker = c.currentBlocker ? ("｜卡点：" + c.currentBlocker) : "";
      return (idx + 1) + "）" + loc + " " + pl + " " + obs + "｜" + stLabel + risk + dueTxt + blocker + lastTxt;
    });
    return "【索赔待接力 " + open.length + "单】" + lines.join("；");
  }

  function loadAllClaimsRaw() {
    if (App.CustomDB && typeof App.CustomDB.getDriverClaims === "function") {
      return App.CustomDB.getDriverClaims().filter(function (c) { return c && !c.deleted; });
    }
    return [];
  }

  function getAlertSummary(nowMs) {
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var all = loadAllClaimsRaw();
    var openCount = 0;
    var overdueCount = 0;
    var soonCount = 0;
    all.forEach(function (c) {
      if (c.status === "closed") return;
      openCount += 1;
      var u = classifyClaimUrgency(c, now);
      if (u === "overdue") overdueCount += 1;
      else if (u === "soon") soonCount += 1;
    });
    return {
      openCount: openCount,
      overdueCount: overdueCount,
      soonCount: soonCount,
      urgentCount: overdueCount + soonCount
    };
  }

  function getCurrentSquadId() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.squadId) return String(cfg.squadId);
      }
    } catch (_) {}
    return "squad_3";
  }

  function getCurrentOperatorName() {
    try {
      if (typeof App.getCurrentShiftTeam === "function") return App.getCurrentShiftTeam();
      return String(global.localStorage.getItem("luzheng_last_crew_name_v1") || "当班人员").trim();
    } catch (_) {
      return "当班人员";
    }
  }

  function getDirectionOptions() {
    var opts = ["广州方向", "广西方向", "双向"];
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.directionMapping) {
          var dm = cfg.directionMapping;
          var next = [];
          if (dm.ascLabel) next.push(dm.ascLabel);
          if (dm.descLabel && next.indexOf(dm.descLabel) === -1) next.push(dm.descLabel);
          if (next.indexOf("双向") === -1) next.push("双向");
          if (next.length >= 2) return next;
        }
      }
    } catch (_) {}
    return opts;
  }

  function notifyMutated() {
    if (typeof onTabMutatedCb === "function") {
      onTabMutatedCb();
    } else if (typeof App.renderCurrentTab === "function") {
      App.renderCurrentTab();
    }
  }

  // ==================== 快捷时间选择器组件 ====================

  function createNextFollowupPicker(initialIso, onChange) {
    var box = document.createElement("div");
    box.className = "dc-time-picker";

    var input = document.createElement("input");
    input.type = "datetime-local";
    input.className = "form-control";
    input.value = toDateTimeLocalStr(initialIso);

    var warnEl = document.createElement("div");
    warnEl.className = "dc-warn-tip";
    warnEl.style.display = "none";

    var quickRow = document.createElement("div");
    quickRow.className = "dc-quick-time-row";
    var presets = [
      { label: "+2小时", fn: function () { return formatIsoWithOffset(Date.now() + 2 * 3600 * 1000); } },
      { label: "+4小时", fn: function () { return formatIsoWithOffset(Date.now() + 4 * 3600 * 1000); } },
      { label: "本班结束前", fn: function () { return getShiftEndIso(); } },
      { label: "明日09:00", fn: function () { return getTomorrow09Iso(); } },
      { label: "+24小时", fn: function () { return formatIsoWithOffset(Date.now() + 24 * 3600 * 1000); } },
      { label: "自定义", focus: true }
    ];
    presets.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn dc-quick-time-btn";
      b.textContent = p.label;
      b.addEventListener("click", function () {
        if (p.focus) {
          input.focus();
          return;
        }
        var iso = p.fn();
        input.value = toDateTimeLocalStr(iso);
        if (typeof onChange === "function") onChange(getIsoValue());
      });
      quickRow.appendChild(b);
    });

    function getIsoValue() {
      var ms = parseTimeMs(input.value);
      return ms ? formatIsoWithOffset(ms) : "";
    }

    input.addEventListener("input", function () {
      if (typeof onChange === "function") onChange(getIsoValue());
    });

    box.appendChild(input);
    box.appendChild(quickRow);
    box.appendChild(warnEl);
    return {
      el: box,
      input: input,
      warnEl: warnEl,
      getIsoValue: getIsoValue,
      setWarn: function (msg) {
        if (msg) {
          warnEl.textContent = msg;
          warnEl.style.display = "block";
        } else {
          warnEl.textContent = "";
          warnEl.style.display = "none";
        }
      }
    };
  }

  // ==================== 弹窗：新建 / 编辑 ====================

  function openClaimModal(existingClaim) {
    var isEdit = Boolean(existingClaim && existingClaim.id);
    var c = isEdit ? existingClaim : {};
    var form = document.createElement("div");
    form.className = "section-stack dc-form";

    var row1 = document.createElement("div");
    row1.className = "form-row-2";
    var plateIn = document.createElement("input");
    plateIn.type = "text";
    plateIn.className = "form-control";
    plateIn.placeholder = "如：粤A12388";
    plateIn.value = c.plateNo || "";

    var obsIn = document.createElement("input");
    obsIn.type = "text";
    obsIn.className = "form-control";
    obsIn.placeholder = "如：散落物 / 轮胎皮 / 坑槽";
    obsIn.value = c.obstacleType || "";

    row1.appendChild(App.UI.createFormGroup("涉事车牌", plateIn));
    row1.appendChild(App.UI.createFormGroup("涉赔原因 / 障碍物", obsIn));
    form.appendChild(row1);

    var row2 = document.createElement("div");
    row2.className = "form-row-2";
    var stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.placeholder = "如 2674650 → K2674+650";
    stakeIn.value = c.stake || "";
    if (App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
      App.RoadFeatures.bindStakeAutoFormat(stakeIn, { mode: "hybrid" });
    }

    var dirSel = document.createElement("select");
    dirSel.className = "form-control";
    var dirOpts = getDirectionOptions();
    if (c.direction && dirOpts.indexOf(c.direction) === -1) dirOpts.unshift(c.direction);
    dirOpts.forEach(function (d) {
      var o = document.createElement("option");
      o.value = d;
      o.textContent = d;
      dirSel.appendChild(o);
    });
    dirSel.value = c.direction || dirOpts[0] || "广州方向";

    row2.appendChild(App.UI.createFormGroup("事发桩号 / 位置", stakeIn));
    row2.appendChild(App.UI.createFormGroup("方向", dirSel));
    form.appendChild(row2);

    var row3 = document.createElement("div");
    row3.className = "form-row-2";
    var driverNameIn = document.createElement("input");
    driverNameIn.type = "text";
    driverNameIn.className = "form-control";
    driverNameIn.placeholder = "司机姓名 / 称呼";
    driverNameIn.value = c.driverName || "";

    var phoneIn = document.createElement("input");
    phoneIn.type = "tel";
    phoneIn.className = "form-control";
    phoneIn.placeholder = "联系电话（仅本机/私库同步）";
    phoneIn.value = c.driverPhone || "";

    row3.appendChild(App.UI.createFormGroup("司机姓名", driverNameIn));
    row3.appendChild(App.UI.createFormGroup("联系电话", phoneIn));
    form.appendChild(row3);

    var row4 = document.createElement("div");
    row4.className = "form-row-2";
    var incIn = document.createElement("input");
    incIn.type = "datetime-local";
    incIn.className = "form-control";
    incIn.value = toDateTimeLocalStr(c.incidentAt || formatIsoWithOffset(Date.now()));

    var amtIn = document.createElement("input");
    amtIn.type = "text";
    amtIn.inputMode = "decimal";
    amtIn.className = "form-control";
    amtIn.placeholder = "选填，如 1200";
    amtIn.value = c.claimedAmount || "";

    row4.appendChild(App.UI.createFormGroup("事发时间", incIn));
    row4.appendChild(App.UI.createFormGroup("主张金额（元，选填）", amtIn));
    form.appendChild(row4);

    var row5 = document.createElement("div");
    row5.className = "form-row-2";
    var statusSel = document.createElement("select");
    statusSel.className = "form-control";
    STATUS_DEFS.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.key;
      o.textContent = s.label;
      statusSel.appendChild(o);
    });
    statusSel.value = c.status || "pending_verify";

    var chSel = document.createElement("select");
    chSel.className = "form-control";
    CHANNEL_DEFS.forEach(function (ch) {
      var o = document.createElement("option");
      o.value = ch.key;
      o.textContent = ch.label;
      chSel.appendChild(o);
    });
    chSel.value = c.channel || "phone";

    row5.appendChild(App.UI.createFormGroup("当前状态", statusSel));
    row5.appendChild(App.UI.createFormGroup("对接渠道", chSel));
    form.appendChild(row5);

    var highRiskLabel = document.createElement("label");
    highRiskLabel.className = "inline-check-row dc-highrisk-row";
    var highRiskCb = document.createElement("input");
    highRiskCb.type = "checkbox";
    highRiskCb.className = "routine-checkbox";
    highRiskCb.style.marginTop = "0";
    highRiskCb.checked = Boolean(c.highRisk);
    var highRiskTxt = document.createElement("span");
    highRiskTxt.textContent = "高投诉倾向（优先置顶，建议 4 小时内回访）";
    highRiskLabel.appendChild(highRiskCb);
    highRiskLabel.appendChild(highRiskTxt);
    form.appendChild(highRiskLabel);

    var nextPicker = createNextFollowupPicker(
      c.nextFollowupAt || formatIsoWithOffset(Date.now() + 2 * 3600 * 1000),
      updateWarn
    );
    var nextGroup = App.UI.createFormGroup("下次跟进时间（未闭环必填）", nextPicker.el);
    form.appendChild(nextGroup);

    function updateWarn() {
      var res = validateClaimDraft({
        status: statusSel.value,
        highRisk: highRiskCb.checked,
        nextFollowupAt: nextPicker.getIsoValue()
      });
      nextPicker.setWarn(res.warn || "");
    }
    statusSel.addEventListener("change", updateWarn);
    highRiskCb.addEventListener("change", updateWarn);
    updateWarn();

    var blockerIn = document.createElement("input");
    blockerIn.type = "text";
    blockerIn.className = "form-control";
    blockerIn.placeholder = "一句话备注当前卡点（如：等养护反馈巡查记录）";
    blockerIn.value = c.currentBlocker || "";
    form.appendChild(App.UI.createFormGroup("当前卡点（选填）", blockerIn));

    // 材料布尔勾选（不存图片/身份证/银行卡）
    var evWrap = document.createElement("div");
    evWrap.className = "dc-evidence-grid";
    var selectedEv = {};
    (Array.isArray(c.evidenceFlags) ? c.evidenceFlags : []).forEach(function (f) { selectedEv[f] = true; });
    EVIDENCE_FLAGS.forEach(function (flag) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip-btn" + (selectedEv[flag] ? " is-active" : "");
      chip.textContent = flag;
      chip.addEventListener("click", function () {
        selectedEv[flag] = !selectedEv[flag];
        chip.classList.toggle("is-active", Boolean(selectedEv[flag]));
      });
      evWrap.appendChild(chip);
    });
    form.appendChild(App.UI.createFormGroup("材料状态（仅勾标签，不存证件/原图）", evWrap));

    var errEl = document.createElement("div");
    errEl.className = "dc-err-tip";
    errEl.style.display = "none";
    form.appendChild(errEl);

    var footer = document.createDocumentFragment();
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存涉赔跟进";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    var close = App.UI.openModal({
      title: isEdit ? "编辑司机涉赔跟进" : "新增司机涉赔跟进",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      errEl.style.display = "none";
      var rawStake = stakeIn.value.trim();
      if (App.RoadFeatures && typeof App.RoadFeatures.formatStakeInput === "function" && rawStake) {
        rawStake = App.RoadFeatures.formatStakeInput(rawStake, { mode: "hybrid", stage: "blur" });
      }
      var stakeM = null;
      if (App.RoadFeatures && typeof App.RoadFeatures.parseStakeToMeters === "function" && rawStake) {
        stakeM = App.RoadFeatures.parseStakeToMeters(rawStake);
      }
      var dirVal = dirSel.value;
      if (App.RoadFeatures && typeof App.RoadFeatures.normalizeRoadDirection === "function") {
        dirVal = App.RoadFeatures.normalizeRoadDirection(dirVal) || dirVal;
      }
      var nextIso = nextPicker.getIsoValue();
      var vRes = validateClaimDraft({
        status: statusSel.value,
        highRisk: highRiskCb.checked,
        nextFollowupAt: nextIso
      });
      if (!vRes.ok) {
        errEl.textContent = vRes.error;
        errEl.style.display = "block";
        nextPicker.input.focus();
        return;
      }
      var evList = EVIDENCE_FLAGS.filter(function (f) { return Boolean(selectedEv[f]); });
      var incMs = parseTimeMs(incIn.value);
      var payload = {
        id: isEdit ? c.id : ("dc_" + Date.now() + "_" + Math.floor(Math.random() * 10000)),
        squadId: c.squadId || getCurrentSquadId(),
        incidentAt: incMs ? formatIsoWithOffset(incMs) : "",
        stake: rawStake,
        stakeM: stakeM,
        direction: dirVal,
        obstacleType: obsIn.value.trim(),
        plateNo: plateIn.value.trim().toUpperCase(),
        driverName: driverNameIn.value.trim(),
        driverPhone: phoneIn.value.trim(),
        channel: chSel.value,
        claimedAmount: amtIn.value.trim(),
        evidenceFlags: evList,
        linkedIssueId: c.linkedIssueId || "",
        status: statusSel.value,
        highRisk: highRiskCb.checked,
        nextFollowupAt: statusSel.value === "closed" ? nextIso : nextIso,
        lastContactAt: c.lastContactAt || "",
        lastContactBy: c.lastContactBy || "",
        currentBlocker: blockerIn.value.trim(),
        logs: Array.isArray(c.logs) ? c.logs.slice() : [],
        updatedAt: Date.now(),
        deleted: false
      };
      if (App.CustomDB && typeof App.CustomDB.saveDriverClaim === "function") {
        App.CustomDB.saveDriverClaim(payload);
      }
      close();
      App.UI.showToast(isEdit ? "已更新涉赔跟进记录" : "已新建涉赔跟进记录", "success");
      notifyMutated();
    });
  }

  // ==================== 弹窗：+ 记跟进 ====================

  function openAddLogModal(claim) {
    var body = document.createElement("div");
    body.className = "section-stack dc-form";

    var headInfo = document.createElement("div");
    headInfo.className = "text-muted";
    headInfo.style.fontSize = "12.5px";
    headInfo.textContent = [claim.plateNo || "未填车牌", claim.stake || "未填桩号", claim.obstacleType || ""].filter(Boolean).join(" · ");
    body.appendChild(headInfo);

    var summaryIn = document.createElement("textarea");
    summaryIn.className = "form-control";
    summaryIn.rows = 3;
    summaryIn.placeholder = "简要记录本次沟通内容/核查进展（纯文本）...";
    body.appendChild(App.UI.createFormGroup("沟通摘要", summaryIn, { required: true }));

    var row = document.createElement("div");
    row.className = "form-row-2";
    var chSel = document.createElement("select");
    chSel.className = "form-control";
    CHANNEL_DEFS.forEach(function (ch) {
      var o = document.createElement("option");
      o.value = ch.key;
      o.textContent = ch.label;
      chSel.appendChild(o);
    });
    chSel.value = claim.channel || "phone";

    var stSel = document.createElement("select");
    stSel.className = "form-control";
    STATUS_DEFS.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.key;
      o.textContent = s.label;
      stSel.appendChild(o);
    });
    stSel.value = claim.status || "pending_verify";
    row.appendChild(App.UI.createFormGroup("沟通渠道", chSel));
    row.appendChild(App.UI.createFormGroup("更新状态", stSel));
    body.appendChild(row);

    var blockerIn = document.createElement("input");
    blockerIn.type = "text";
    blockerIn.className = "form-control";
    blockerIn.placeholder = "更新当前卡点（选填）";
    blockerIn.value = claim.currentBlocker || "";
    body.appendChild(App.UI.createFormGroup("当前卡点（选填）", blockerIn));

    var nextPicker = createNextFollowupPicker(
      formatIsoWithOffset(Date.now() + 2 * 3600 * 1000),
      function () {
        var r = validateClaimDraft({ status: stSel.value, highRisk: claim.highRisk, nextFollowupAt: nextPicker.getIsoValue() });
        nextPicker.setWarn(r.warn || "");
      }
    );
    stSel.addEventListener("change", function () {
      var r = validateClaimDraft({ status: stSel.value, highRisk: claim.highRisk, nextFollowupAt: nextPicker.getIsoValue() });
      nextPicker.setWarn(r.warn || "");
    });
    body.appendChild(App.UI.createFormGroup("下次跟进时间（未闭环必填）", nextPicker.el));

    var errEl = document.createElement("div");
    errEl.className = "dc-err-tip";
    errEl.style.display = "none";
    body.appendChild(errEl);

    var footer = document.createDocumentFragment();
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存跟进记录";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    var close = App.UI.openModal({
      title: "登记跟进回访",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      errEl.style.display = "none";
      var summary = summaryIn.value.trim();
      if (!summary) {
        errEl.textContent = "请填写沟通摘要";
        errEl.style.display = "block";
        summaryIn.focus();
        return;
      }
      var nextIso = nextPicker.getIsoValue();
      var vRes = validateClaimDraft({
        status: stSel.value,
        highRisk: claim.highRisk,
        nextFollowupAt: nextIso
      });
      if (!vRes.ok) {
        errEl.textContent = vRes.error;
        errEl.style.display = "block";
        return;
      }
      var nowIso = formatIsoWithOffset(Date.now());
      var by = getCurrentOperatorName();
      var nextLogs = Array.isArray(claim.logs) ? claim.logs.slice() : [];
      nextLogs.unshift({
        at: nowIso,
        by: by,
        channel: chSel.value,
        summary: summary,
        nextAt: stSel.value === "closed" ? "" : nextIso
      });
      var updated = Object.assign({}, claim, {
        status: stSel.value,
        channel: chSel.value,
        currentBlocker: blockerIn.value.trim(),
        nextFollowupAt: stSel.value === "closed" ? "" : nextIso,
        lastContactAt: nowIso,
        lastContactBy: by,
        logs: nextLogs,
        updatedAt: Date.now()
      });
      if (App.CustomDB && typeof App.CustomDB.saveDriverClaim === "function") {
        App.CustomDB.saveDriverClaim(updated);
      }
      close();
      App.UI.showToast("已追加跟进记录", "success");
      notifyMutated();
    });
  }

  // ==================== 弹窗：复制话术 ====================

  function openReplyModal(claim) {
    var body = document.createElement("div");
    body.className = "section-stack";
    var ta = document.createElement("textarea");
    ta.className = "form-control";
    ta.rows = 5;
    ta.value = buildReplyTemplate(claim);
    body.appendChild(App.UI.createFormGroup("标准回复话术（可编辑后复制，已隐藏手机号）", ta));

    var footer = document.createDocumentFragment();
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "关闭";
    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "一键复制话术";
    footer.appendChild(cancelBtn);
    footer.appendChild(copyBtn);

    var close = App.UI.openModal({
      title: "回复司机话术",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(ta.value.trim()).then(function (ok) {
        App.UI.showToast(ok ? "已复制回复话术" : "复制失败", ok ? "success" : "warning");
        if (ok) close();
      });
    });
  }

  // ==================== 主视图渲染 ====================

  function render(container, opts) {
    if (opts && typeof opts.onMutated === "function") onTabMutatedCb = opts.onMutated;
    var wrap = document.createElement("div");
    wrap.className = "section-stack dc-root";

    var all = loadAllClaimsRaw();
    var now = Date.now();
    var summary = getAlertSummary(now);

    // 顶部操作卡片
    var topCard = document.createElement("section");
    topCard.className = "card dc-top-card";

    var topRow = document.createElement("div");
    topRow.className = "dc-top-row";
    var summaryText = document.createElement("div");
    summaryText.className = "dc-summary-line";
    summaryText.textContent = "未闭环 " + summary.openCount + " 单 · 逾期 " + summary.overdueCount + " · 临期 " + summary.soonCount;

    var topBtns = document.createElement("div");
    topBtns.className = "badge-row";

    var handoverBtn = document.createElement("button");
    handoverBtn.type = "button";
    handoverBtn.className = "btn btn-sm btn-outline";
    handoverBtn.textContent = "复制交班待回访";
    handoverBtn.addEventListener("click", function () {
      var text = buildHandoverText(all, Date.now());
      if (!text) {
        App.UI.showToast("当前无未闭环的司机涉赔单", "info");
        return;
      }
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制交班待回访清单（已脱敏手机号）" : "复制失败", ok ? "success" : "warning");
      });
    });

    var addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增涉赔";
    addBtn.addEventListener("click", function () {
      openClaimModal(null);
    });

    topBtns.appendChild(handoverBtn);
    topBtns.appendChild(addBtn);
    topRow.appendChild(summaryText);
    topRow.appendChild(topBtns);
    topCard.appendChild(topRow);

    // 筛选胶囊 + 搜索
    var filterBar = document.createElement("div");
    filterBar.className = "chip-scroll-x dc-filter-bar";
    var filters = [
      { key: "urgent", label: "待回访/逾期 (" + summary.urgentCount + ")" },
      { key: "open", label: "全部未闭环 (" + summary.openCount + ")" },
      {
        key: "high_risk",
        label: "高投诉倾向 (" + all.filter(function (c) { return c.status !== "closed" && c.highRisk; }).length + ")"
      },
      {
        key: "closed",
        label: "已闭环 (" + all.filter(function (c) { return c.status === "closed"; }).length + ")"
      }
    ];
    filters.forEach(function (f) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (activeFilter === f.key ? " is-active" : "");
      btn.textContent = f.label;
      btn.addEventListener("click", function () {
        activeFilter = f.key;
        notifyMutated();
      });
      filterBar.appendChild(btn);
    });
    topCard.appendChild(filterBar);

    var searchIn = document.createElement("input");
    searchIn.type = "search";
    searchIn.className = "form-control dc-search-input";
    searchIn.placeholder = "搜索桩号 / 车牌 / 原因 / 卡点...";
    searchIn.value = searchKeyword;
    searchIn.addEventListener("input", function () {
      searchKeyword = searchIn.value;
      renderListOnly();
    });
    topCard.appendChild(searchIn);

    wrap.appendChild(topCard);

    var listBox = document.createElement("div");
    listBox.className = "section-stack dc-list-box";
    wrap.appendChild(listBox);

    function renderListOnly() {
      listBox.textContent = "";
      var kw = String(searchKeyword || "").trim().toLowerCase();
      var nowCur = Date.now();
      var filtered = sortClaims(all, nowCur).filter(function (c) {
        var u = classifyClaimUrgency(c, nowCur);
        if (activeFilter === "urgent" && u !== "overdue" && u !== "soon") return false;
        if (activeFilter === "open" && u === "closed") return false;
        if (activeFilter === "high_risk" && (u === "closed" || !c.highRisk)) return false;
        if (activeFilter === "closed" && u !== "closed") return false;
        if (kw) {
          var hay = [c.stake, c.plateNo, c.obstacleType, c.driverName, c.currentBlocker, c.direction].join(" ").toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无匹配的涉赔跟进记录", "点右上角「+ 新增涉赔」登记司机诉求，三班倒自动接力防漏回访。")
        );
        return;
      }

      filtered.forEach(function (c) {
        var u = classifyClaimUrgency(c, nowCur);
        var card = document.createElement("article");
        card.className = "card dc-card is-" + u + (c.highRisk ? " is-highrisk" : "");

        var cHead = document.createElement("div");
        cHead.className = "dc-card-head";
        var badges = document.createElement("div");
        badges.className = "badge-row";

        var stBadge = App.UI.createBadge(STATUS_MAP[c.status] || "待核查", u === "closed" ? "success" : (u === "overdue" ? "danger" : (u === "soon" ? "warning" : "info")));
        badges.appendChild(stBadge);
        if (c.highRisk) {
          badges.appendChild(App.UI.createBadge("高投诉", "danger"));
        }
        if (c.channel && CHANNEL_MAP[c.channel]) {
          badges.appendChild(App.UI.createBadge(CHANNEL_MAP[c.channel], "neutral"));
        }
        cHead.appendChild(badges);

        var dueEl = document.createElement("span");
        dueEl.className = "dc-due-pill is-" + u;
        dueEl.textContent = u === "closed" ? "已办结" : formatNextFollowupHint(c.nextFollowupAt, nowCur);
        cHead.appendChild(dueEl);
        card.appendChild(cHead);

        var titleEl = document.createElement("div");
        titleEl.className = "dc-card-title";
        titleEl.textContent = [c.stake || "未填桩号", c.direction || "", c.plateNo || "未填车牌", c.obstacleType || ""].filter(Boolean).join(" · ");
        card.appendChild(titleEl);

        var metaEl = document.createElement("div");
        metaEl.className = "dc-card-meta";
        var metaParts = [];
        if (c.driverName) metaParts.push(c.driverName);
        if (c.driverPhone) metaParts.push(maskPhone(c.driverPhone));
        if (c.claimedAmount) metaParts.push("主张 " + c.claimedAmount + "元");
        if (c.incidentAt) metaParts.push("事发 " + formatShortBJ(c.incidentAt));
        metaEl.textContent = metaParts.join(" · ") || "暂无司机补充信息";
        card.appendChild(metaEl);

        if (c.currentBlocker) {
          var bl = document.createElement("div");
          bl.className = "dc-blocker";
          bl.textContent = "卡点：" + c.currentBlocker;
          card.appendChild(bl);
        }

        if (Array.isArray(c.evidenceFlags) && c.evidenceFlags.length > 0) {
          var evRow = document.createElement("div");
          evRow.className = "dc-ev-row";
          c.evidenceFlags.forEach(function (ef) {
            var sp = document.createElement("span");
            sp.className = "dc-ev-chip";
            sp.textContent = ef;
            evRow.appendChild(sp);
          });
          card.appendChild(evRow);
        }

        // 操作栏
        var ops = document.createElement("div");
        ops.className = "dc-card-ops";

        var logBtn = document.createElement("button");
        logBtn.type = "button";
        logBtn.className = "btn btn-sm btn-primary";
        logBtn.textContent = "+ 记跟进";
        logBtn.addEventListener("click", function () { openAddLogModal(c); });
        ops.appendChild(logBtn);

        var telDigits = String(c.driverPhone || "").replace(/\D/g, "");
        if (telDigits.length >= 7) {
          var callA = document.createElement("a");
          callA.className = "btn btn-sm btn-outline";
          callA.href = "tel:" + telDigits;
          callA.textContent = "拨号";
          ops.appendChild(callA);

          var copyPhoneBtn = document.createElement("button");
          copyPhoneBtn.type = "button";
          copyPhoneBtn.className = "btn btn-sm btn-outline";
          copyPhoneBtn.textContent = "复制号码";
          copyPhoneBtn.addEventListener("click", function () {
            App.Utils.copyText(telDigits).then(function (ok) {
              App.UI.showToast(ok ? "已复制司机号码" : "复制失败", ok ? "success" : "warning");
            });
          });
          ops.appendChild(copyPhoneBtn);
        }

        var replyBtn = document.createElement("button");
        replyBtn.type = "button";
        replyBtn.className = "btn btn-sm btn-outline";
        replyBtn.textContent = "复制话术";
        replyBtn.addEventListener("click", function () { openReplyModal(c); });
        ops.appendChild(replyBtn);

        var editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () { openClaimModal(c); });
        ops.appendChild(editBtn);

        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "删除涉赔跟进",
            "确认删除「" + (c.plateNo || c.stake || "该条") + "」的涉赔跟进记录？（将写入同步墓碑，防止多端复活）",
            { confirmText: "确认删除", danger: true }
          ).then(function (ok) {
            if (!ok) return;
            if (App.CustomDB && typeof App.CustomDB.deleteDriverClaim === "function") {
              App.CustomDB.deleteDriverClaim(c.id);
            }
            App.UI.showToast("已删除涉赔跟进记录", "info");
            notifyMutated();
          });
        });
        ops.appendChild(delBtn);

        card.appendChild(ops);

        // 跟进留痕折叠区
        if (Array.isArray(c.logs) && c.logs.length > 0) {
          var det = document.createElement("details");
          det.className = "dc-logs-details";
          var sum = document.createElement("summary");
          sum.textContent = "跟进记录 (" + c.logs.length + ") · 最近：" + formatShortBJ(c.logs[0].at) + " " + (c.logs[0].by || "");
          det.appendChild(sum);
          var ul = document.createElement("div");
          ul.className = "dc-logs-list";
          c.logs.forEach(function (lg) {
            var li = document.createElement("div");
            li.className = "dc-log-item";
            var lh = document.createElement("div");
            lh.className = "dc-log-head";
            lh.textContent = [formatShortBJ(lg.at), lg.by || "", CHANNEL_MAP[lg.channel] || ""].filter(Boolean).join(" · ");
            var lb = document.createElement("div");
            lb.className = "dc-log-body";
            lb.textContent = lg.summary;
            li.appendChild(lh);
            li.appendChild(lb);
            ul.appendChild(li);
          });
          det.appendChild(ul);
          card.appendChild(det);
        }

        listBox.appendChild(card);
      });
    }

    renderListOnly();
    container.appendChild(wrap);
  }

  function setFilter(nextFilter) {
    if (["urgent", "open", "high_risk", "closed"].indexOf(nextFilter) !== -1) {
      activeFilter = nextFilter;
    }
  }

  App.DriverClaimsUI = {
    STATUS_DEFS: STATUS_DEFS,
    CHANNEL_DEFS: CHANNEL_DEFS,
    EVIDENCE_FLAGS: EVIDENCE_FLAGS,
    maskPhone: maskPhone,
    maskPlate: maskPlate,
    formatIsoWithOffset: formatIsoWithOffset,
    parseTimeMs: parseTimeMs,
    classifyClaimUrgency: classifyClaimUrgency,
    formatNextFollowupHint: formatNextFollowupHint,
    sortClaims: sortClaims,
    validateClaimDraft: validateClaimDraft,
    buildReplyTemplate: buildReplyTemplate,
    buildHandoverText: buildHandoverText,
    getAlertSummary: getAlertSummary,
    setFilter: setFilter,
    openClaimModal: openClaimModal,
    render: render
  };
})(window);
