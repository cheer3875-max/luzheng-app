/**
 * 施工日常/专项分类与按中队可配置施工统计口径引擎（App.ConstructionStatRules）。
 * - 零硬编码：全部业务判断基于当前中队的 constructionStatRule 配置对象
 * - 纯函数派生重算：严禁盲目 count += 1；修改分类、切换规则或撤销撤场均可无漂移重算
 * - targetStatKey 默认映射至既有统计字段 dailySummary.constructionChecked（对应 23 项统计「检查施工点个」）
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  var DEFAULT_RULES_BY_SQUAD = Object.freeze({
    squad_3: Object.freeze({
      includeTypes: "special_only",
      triggerTiming: "on_withdraw",
      dedupMode: "per_site_per_shift",
      unclassifiedFallback: "daily",
      targetStatKey: "constructionChecked"
    }),
    squad_1: Object.freeze({
      includeTypes: "both",
      triggerTiming: "on_check_or_withdraw",
      dedupMode: "per_site_per_shift",
      unclassifiedFallback: "daily",
      targetStatKey: "constructionChecked"
    }),
    squad_2: Object.freeze({
      includeTypes: "both",
      triggerTiming: "on_check_or_withdraw",
      dedupMode: "per_site_per_shift",
      unclassifiedFallback: "daily",
      targetStatKey: "constructionChecked"
    })
  });

  function getDefaultRuleForSquad(squadNameOrId) {
    var s = String(squadNameOrId || "");
    if (s === "squad_3" || s.indexOf("三中队") !== -1) {
      return Object.assign({}, DEFAULT_RULES_BY_SQUAD.squad_3);
    }
    if (s === "squad_1" || s.indexOf("一中队") !== -1) {
      return Object.assign({}, DEFAULT_RULES_BY_SQUAD.squad_1);
    }
    if (s === "squad_2" || s.indexOf("二中队") !== -1) {
      return Object.assign({}, DEFAULT_RULES_BY_SQUAD.squad_2);
    }
    return Object.assign({}, DEFAULT_RULES_BY_SQUAD.squad_1);
  }

  function normalizeRule(raw, squadNameOrId) {
    var def = getDefaultRuleForSquad(squadNameOrId);
    var src = raw && typeof raw === "object" ? raw : {};
    var inc = src.includeTypes;
    var trig = src.triggerTiming;
    var dedup = src.dedupMode;
    var fb = src.unclassifiedFallback;
    return {
      includeTypes: (inc === "special_only" || inc === "daily_only" || inc === "both") ? inc : def.includeTypes,
      triggerTiming: (trig === "on_withdraw" || trig === "on_check" || trig === "on_check_or_withdraw") ? trig : def.triggerTiming,
      dedupMode: (dedup === "per_site_per_shift" || dedup === "per_action") ? dedup : def.dedupMode,
      unclassifiedFallback: (fb === "daily" || fb === "special") ? fb : def.unclassifiedFallback,
      targetStatKey: typeof src.targetStatKey === "string" && src.targetStatKey.trim()
        ? src.targetStatKey.trim()
        : "constructionChecked"
    };
  }

  /** 优先读取明确分类，兼容施工记录、动作流水及旧版中文值。 */
  function readConstructionWorkType(record) {
    var values = record && typeof record === "object" ? [record.workCategory, record.workType] : [record];
    for (var i = 0; i < values.length; i += 1) {
      var type = String(values[i] || "").trim().toLowerCase();
      if (type === "special" || type === "专项") return "special";
      if (type === "daily" || type === "日常") return "daily";
    }
    return "unclassified";
  }

  function resolveWorkType(rawType, rule) {
    var type = readConstructionWorkType(rawType);
    return type !== "unclassified" ? type : (rule && rule.unclassifiedFallback === "special" ? "special" : "daily");
  }

  function getWorkTypeLabel(rawType) {
    var t = readConstructionWorkType(rawType);
    if (t === "special") return "专项";
    if (t === "daily") return "日常";
    return "未分类";
  }

  function getActionLabel(act) {
    if (act === "withdraw") return "撤场";
    if (act === "enter") return "进场";
    if (act === "transfer") return "转场";
    return "检查";
  }

  /**
   * 纯函数：判断单条施工动作是否命中当前中队统计口径。
   * @param {{workType?: string, action?: string, revoked?: boolean}} actionObj
   * @param {object} rule
   * @returns {boolean}
   */
  function shouldCountAction(actionObj, rule) {
    if (!actionObj || actionObj.revoked) return false;
    var r = normalizeRule(rule);
    var wt = resolveWorkType(actionObj, r);
    var act = String(actionObj.action || "check");

    // 1. 类别过滤
    if (r.includeTypes === "special_only" && wt !== "special") return false;
    if (r.includeTypes === "daily_only" && wt !== "daily") return false;

    // 2. 触发时机过滤
    if (r.triggerTiming === "on_withdraw") {
      return act === "withdraw";
    }
    if (r.triggerTiming === "on_check") {
      return act === "check" || act === "enter";
    }
    // on_check_or_withdraw
    return act === "check" || act === "enter" || act === "withdraw";
  }

  /**
   * 纯函数：根据某班次全部有效施工动作日志派生重算统计值（杜绝重复计或撤销漂移）。
   * @param {Array<object>} shiftActions
   * @param {object} rule
   * @returns {{count: number, countedIds: string[]}}
   */
  function evaluateConstructionCount(shiftActions, rule) {
    var r = normalizeRule(rule);
    var list = Array.isArray(shiftActions) ? shiftActions : [];
    var seenKeys = {};
    var countedIds = [];
    var count = 0;

    list.forEach(function (item) {
      if (!shouldCountAction(item, r)) return;
      if (r.dedupMode === "per_site_per_shift") {
        var siteKey = String(item.siteId || item.id || "");
        var shiftKey = String(item.shiftId || "");
        var dedupKey = siteKey + "__" + shiftKey;
        if (siteKey && seenKeys[dedupKey]) return;
        if (siteKey) seenKeys[dedupKey] = true;
      }
      count += 1;
      if (item.id) countedIds.push(String(item.id));
    });

    return { count: count, countedIds: countedIds };
  }

  /**
   * 生成可读的一句话口径说明（供设置预览、归档快照 statRuleSummary 与实时看板透出）。
   */
  function formatRuleSummary(rule, squadName) {
    var r = normalizeRule(rule, squadName);
    var typeTxt = r.includeTypes === "special_only"
      ? "仅专项施工"
      : (r.includeTypes === "daily_only" ? "仅日常施工" : "日常+专项施工");
    var trigTxt = r.triggerTiming === "on_withdraw"
      ? "在「撤场」时"
      : (r.triggerTiming === "on_check" ? "在「检查/进场」时" : "在「检查/进场/撤场」时");
    var dedupTxt = r.dedupMode === "per_site_per_shift" ? "同点位当班去重" : "按动作累计";
    var tailTxt = r.includeTypes === "special_only" && r.triggerTiming === "on_withdraw"
      ? "，日常与未撤场记录照常留档但不计入。"
      : (r.triggerTiming === "on_withdraw" ? "，未撤场记录照常留档但不计入。" : "。");
    return (squadName ? squadName + " · " : "") + typeTxt + trigTxt + "计入统计（" + dedupTxt + "）" + tailTxt;
  }

  /**
   * 操作即时反馈 Toast 文案。
   */
  function getActionFeedbackText(actionObj, rule, counted) {
    var r = normalizeRule(rule);
    var actLbl = getActionLabel(actionObj && actionObj.action);
    var wt = resolveWorkType(actionObj, r);
    var wtLbl = wt === "special" ? "专项" : "日常";
    if (counted) {
      return "已记录" + actLbl + "，并计入本班统计（" + wtLbl + actLbl + " +1）";
    }
    if (r.includeTypes === "special_only" && wt !== "special") {
      return "已记录" + actLbl + "（当前口径：日常不计入统计）";
    }
    if (r.includeTypes === "daily_only" && wt !== "daily") {
      return "已记录" + actLbl + "（当前口径：专项不计入统计）";
    }
    if (r.triggerTiming === "on_withdraw" && actionObj.action !== "withdraw") {
      return "已记录" + actLbl + "（当前口径：需撤场后计入统计）";
    }
    if (r.triggerTiming === "on_check" && actionObj.action === "withdraw") {
      return "已记录" + actLbl + "（当前口径：撤场不额外计次）";
    }
    return "已记录" + actLbl + "（当前口径：本条不重复计入）";
  }

  function getActiveRule() {
    var cfg = (App.Storage && typeof App.Storage.loadSquadSettings === "function")
      ? App.Storage.loadSquadSettings()
      : {};
    var sqName = cfg && cfg.squadName ? String(cfg.squadName) : "";
    return normalizeRule(cfg && cfg.constructionStatRule, sqName);
  }

  App.ConstructionStatRules = {
    DEFAULT_RULES_BY_SQUAD: DEFAULT_RULES_BY_SQUAD,
    getDefaultRuleForSquad: getDefaultRuleForSquad,
    normalizeRule: normalizeRule,
    readConstructionWorkType: readConstructionWorkType,
    resolveWorkType: resolveWorkType,
    getWorkTypeLabel: getWorkTypeLabel,
    getActionLabel: getActionLabel,
    shouldCountAction: shouldCountAction,
    evaluateConstructionCount: evaluateConstructionCount,
    formatRuleSummary: formatRuleSummary,
    getActionFeedbackText: getActionFeedbackText,
    getActiveRule: getActiveRule
  };
  App.Modules = App.Modules || {};
  App.Modules["construction-stat-rules"] = App.ConstructionStatRules;
})(window);
