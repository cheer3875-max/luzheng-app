/**
 * 全局跨板块动作总线（App.ActionBus）。
 * 统一打通各模块同效按钮：
 * 1) 统一发群与「最近发群历史」留痕（监控发群 / 施工检查发群 / 服务区打卡发群 / 事件报修发群 / 桥下与建控区发群）
 * 2) 统一转入「事件跟踪」与报修联动（自动补齐归属班组、责任部门、3天修复时限、当班设施缺陷计数）
 * 3) 全能粘贴智能分流器（交接班报告 / 未闭环清单 / 监控群流水清洗 / WPS 施工计划表 / 机动班巡查汇报互跳识别）
 * 4) 统一跳转入口（路产赔补偿、智能数据分析、自定义数据库、实时同步中心）
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var SEND_HISTORY_KEY = "luzheng_monitor_send_history_v1";

  function nowHHMM() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function loadGroupSendHistory() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(SEND_HISTORY_KEY) : null;
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  /**
   * 写入统一「最近发群历史」（跨板块共享，自动防 5 秒内完全相同文本连点重复）。
   * @param {object} entry
   */
  function recordGroupSend(entry) {
    if (!entry || !entry.text) return;
    var cleanText = String(entry.text).trim();
    if (!cleanText) return;
    var list = loadGroupSendHistory();
    var now = Date.now();
    if (list.length > 0 && list[0] && list[0].text === cleanText && now - (Number(list[0].ts) || 0) < 5000) {
      return;
    }
    list.unshift({
      id: "msh_" + now + "_" + Math.floor(Math.random() * 1000),
      ts: now,
      sentAt: entry.sentAt || nowHHMM(),
      sendType: entry.sendType || "general",
      label: entry.label || "发群消息",
      text: cleanText,
      direction: entry.direction || "",
      stake: entry.stake || "",
      position: entry.position || "",
      plate: entry.plate || "",
      vehicleType: entry.vehicleType || "",
      rescuePlate: entry.rescuePlate || ""
    });
    if (list.length > 25) list = list.slice(0, 25);
    try {
      if (global.localStorage) {
        global.localStorage.setItem(SEND_HISTORY_KEY, JSON.stringify(list));
      }
    } catch (_) {}
  }

  /**
   * 统一复制发群话术并自动记入「最近发群历史」。
   * @param {{text: string, label?: string, sendType?: string, stake?: string, direction?: string, successMsg?: string, failMsg?: string}} opts
   * @returns {Promise<boolean>}
   */
  function copyGroupMessage(opts) {
    var options = opts || {};
    var txt = String(options.text || "").trim();
    if (!txt) {
      if (App.UI && App.UI.showToast) App.UI.showToast("发群内容不能为空", "warning");
      return Promise.resolve(false);
    }
    return App.Utils.copyText(txt).then(function (ok) {
      if (ok) {
        recordGroupSend({
          sendType: options.sendType || "general",
          label: options.label || "发群消息",
          text: txt,
          stake: options.stake || "",
          direction: options.direction || ""
        });
      }
      if (App.UI && App.UI.showToast) {
        App.UI.showToast(
          ok ? (options.successMsg || "已复制发群消息（已记入发群历史）") : (options.failMsg || "复制失败，请长按手动复制"),
          ok ? "success" : "warning"
        );
      }
      return Boolean(ok);
    });
  }

  /**
   * 从任意业务卡片一键唤起「监控群快发」弹窗并自动预填桩号、方向、类型。
   * @param {{stake?: string, direction?: string, sendType?: string, mode?: string}} [prefill]
   */
  function openGroupSend(prefill) {
    var qr = App.Modules && App.Modules["quick-report"];
    if (!qr || typeof qr.openQuickReportModal !== "function") {
      if (App.UI && App.UI.showToast) App.UI.showToast("监控快发模块暂未就绪", "warning");
      return;
    }
    var pre = Object.assign({ mode: "monitor" }, prefill || {});
    qr.openQuickReportModal(pre);
  }

  /**
   * 统一创建关联「事件跟踪」记录（供隧道快查、桥下空间、服务区整改等后台直转共用）。
   * 自动补齐归属班组、责任部门、3天修复截止提醒与当班设施缺陷联动。
   * @param {object} opts
   * @returns {object | null} 创建的事件对象
   */
  function createLinkedIssue(opts) {
    var options = opts || {};
    var data = App.getData ? App.getData() : null;
    if (!data) return null;
    if (!Array.isArray(data.issues)) data.issues = [];

    var desc = String(options.description || "").trim();
    if (!desc) return null;

    var now = Date.now();
    var issMod = App.Modules && App.Modules.issues;
    var shiftMod = App.Modules && App.Modules["shift-stats"];

    var shiftTeam = options.shiftTeam || (typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "");
    var eventTypes = Array.isArray(options.eventTypes) ? options.eventTypes.slice() : [];
    var autoTags = issMod && typeof issMod.extractAutoTags === "function"
      ? issMod.extractAutoTags(desc + " " + String(options.note || ""))
      : eventTypes.slice();

    var isDefect = Boolean(options.countAsDefectReport);
    var remindAt = options.remindAt || "";
    if (!remindAt && (isDefect || eventTypes.indexOf("路面病害") !== -1 || eventTypes.indexOf("路产设施") !== -1)) {
      var d3 = new Date(now + 3 * 24 * 60 * 60 * 1000);
      if (App.Utils && typeof App.Utils.toDateTimeLocalValue === "function") {
        remindAt = App.Utils.toDateTimeLocalValue(d3);
      }
    }

    var reportedShiftDate = "";
    var reportedShiftKey = "";
    if (isDefect && shiftMod && typeof shiftMod.getCurrentShiftContext === "function" && typeof shiftMod.adjustFacilityDefects === "function") {
      var ctx = shiftMod.getCurrentShiftContext();
      reportedShiftDate = ctx.date || "";
      reportedShiftKey = ctx.shiftKey || "";
      if (reportedShiftDate && reportedShiftKey) {
        shiftMod.adjustFacilityDefects(reportedShiftDate, reportedShiftKey, 1);
      }
    }

    var record = {
      id: App.Utils.generateId("issue"),
      description: desc,
      stake: String(options.stake || "").trim(),
      source: String(options.source || "现场巡查").trim(),
      status: options.status || "待处理",
      note: String(options.note || "").trim(),
      autoTags: autoTags,
      eventTypes: eventTypes,
      responsibleDept: String(options.responsibleDept || (isDefect ? "日常养护" : "")).trim(),
      shiftTeam: shiftTeam,
      remindAt: remindAt,
      imageIds: Array.isArray(options.imageIds) ? options.imageIds.slice() : [],
      afterImageIds: [],
      progressLogs: [],
      countAsDefectReport: isDefect,
      reportedShiftDate: reportedShiftDate,
      reportedShiftKey: reportedShiftKey,
      closedAt: "",
      createdAt: now,
      updatedAt: now
    };
    data.issues.unshift(record);
    return record;
  }

  /**
   * 统一唤起预填好的「新增事件跟踪」弹窗。
   * @param {object} prefill
   */
  function openIssuePrefill(prefill) {
    var issMod = App.Modules && App.Modules.issues;
    if (!issMod || typeof issMod.openIssueModal !== "function") {
      if (App.UI && App.UI.showToast) App.UI.showToast("事件跟踪模块暂不可用", "warning");
      return;
    }
    issMod.openIssueModal(null, prefill || {});
  }

  /**
   * 智能判断一段粘贴文本属于哪类业务数据，实现全站各「粘贴」按钮智能互跳。
   * @param {string} rawText
   * @returns {{kind: "handover"|"wps_construction"|"mobile_patrol"|"monitor_stats"|"unknown", label: string}}
   */
  function detectPasteIntent(rawText) {
    var text = String(rawText || "").trim();
    if (!text) return { kind: "unknown", label: "" };

    // 1. WPS 施工报备计划（含制表符多列 + 桩号或日期时段）
    var tabCount = (text.match(/\t/g) || []).length;
    if (tabCount >= 4 && /[kK]\d{3,4}\+\d{1,3}/.test(text) && /\d{1,2}:\d{2}/.test(text)) {
      return { kind: "wps_construction", label: "WPS 施工报备计划表" };
    }

    // 2. 交接班报告或带 [状态] 标签的事件/施工交接清单
    if (
      /^(?:早班|中班|晚班|当班)数据[:：]?(?:\s|$)/m.test(text) ||
      /路政(?:上班统计|当班情况)与交接班报告/.test(text) ||
      /^\s*(?:\d+[\.、]\s*)?\[(待处理|跟进中|已闭环|已销号|在施|施工待整改)\]/.test(text) ||
      /^\d{4}-\d{1,2}-\d{1,2}\s+(?:早班|中班|晚班)(?:\s|，|,|$)/m.test(text)
    ) {
      return { kind: "handover", label: "交接班报告 / 未闭环事件清单" };
    }

    // 3. 机动班巡查汇报话术
    if (/机动班/.test(text) && /(?:巡查里程|行驶|里程)\s*\d+(?:\.\d+)?\s*(?:公里|km)/i.test(text)) {
      return { kind: "mobile_patrol", label: "机动班巡查里程汇报" };
    }

    // 4. 微信监控群处警/巡查清障/检查桥涵流水
    if (
      /巡查至.*?(?:发现并清理|清理|劝离|检查|施工现场)/.test(text) ||
      /中心已通知(?:交警|路政|粤运拯救)/.test(text) ||
      /(?:广州方向|广西方向).*?(?:障碍物|故障|事故|追尾|侧翻|违停|行人)/.test(text)
    ) {
      return { kind: "monitor_stats", label: "监控群巡查 / 清障处警流水" };
    }

    return { kind: "unknown", label: "" };
  }

  /**
   * 将跨类型粘贴文本一键路由至对应专业解析弹窗。
   * @param {"handover"|"wps_construction"|"mobile_patrol"|"monitor_stats"} kind
   * @param {string} rawText
   * @param {Function} [closeCurrent]
   */
  function routePasteToTarget(kind, rawText, closeCurrent) {
    if (typeof closeCurrent === "function") closeCurrent();
    var sm = App.Modules && App.Modules["shift-stats"];
    if (kind === "wps_construction") {
      var ppm = App.Modules && App.Modules["patrol-paste-modal"];
      if (ppm && typeof ppm.openPasteConstructionModal === "function") {
        ppm.openPasteConstructionModal(rawText);
        return;
      }
    }
    if (kind === "mobile_patrol") {
      if (sm && typeof sm.openAddMobileEntryModal === "function") {
        sm.openAddMobileEntryModal(rawText);
        return;
      }
    }
    if (kind === "monitor_stats") {
      if (sm && typeof sm.openObstacleClearModal === "function") {
        sm.openObstacleClearModal(null, "input", rawText);
        return;
      }
    }
    if (kind === "handover") {
      if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
        App.HandoverSync.openImportModal(rawText);
      }
    }
  }

  function openCompensation(prefill) {
    var compMod = App.Modules && App.Modules.compensation;
    if (prefill && compMod && typeof compMod.applyExternalPrefill === "function") {
      compMod.applyExternalPrefill(prefill);
    }
    var sm = App.Modules && App.Modules["shift-stats"];
    if (sm && typeof sm.openCompensationTab === "function") {
      sm.openCompensationTab(prefill);
    }
  }

  function openAnalytics(opts) {
    var wh = App.Modules && App.Modules["work-highlights"];
    if (wh && typeof wh.openHighlightsModal === "function") {
      wh.openHighlightsModal(opts);
    }
  }

  function openCustomDb(opts) {
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      App.CustomDB.openManagerModal(opts);
    }
  }

  function openSyncCenter(opts) {
    if (App.Sync && typeof App.Sync.openSyncModal === "function") {
      App.Sync.openSyncModal(opts);
    }
  }

  App.ActionBus = {
    SEND_HISTORY_KEY: SEND_HISTORY_KEY,
    loadGroupSendHistory: loadGroupSendHistory,
    recordGroupSend: recordGroupSend,
    copyGroupMessage: copyGroupMessage,
    openGroupSend: openGroupSend,
    createLinkedIssue: createLinkedIssue,
    openIssuePrefill: openIssuePrefill,
    detectPasteIntent: detectPasteIntent,
    routePasteToTarget: routePasteToTarget,
    openCompensation: openCompensation,
    openAnalytics: openAnalytics,
    openCustomDb: openCustomDb,
    openSyncCenter: openSyncCenter
  };
})(window);
