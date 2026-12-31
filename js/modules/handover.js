/**
 * 当班移交事项通用模块（App.Handover）
 * - 通用内核 + 配置驱动：严禁硬编码班次名、接收方、方向名、桩号边界、中队编号或真实案号/车牌号。
 * - 支持自定义类别与模板（LWW + 软删除墓碑）、施工/案件引用关联、跨班次待办闭环（pending -> received -> done）。
 * - 安全约束：纯占位符白名单替换（禁用 eval/new Function）、剥离 HTML/XSS、不自动覆盖「交接班备注」。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var ITEMS_KEY = "luzheng_handover_items_v1";
  var TEMPLATES_KEY = "luzheng_handover_templates_v1";

  var ALLOWED_PLACEHOLDERS = [
    "接收对象", "施工摘要", "方向", "桩号", "案号", "事项标题", "份数", "时间", "补充说明", "当前班组"
  ];

  var DEFAULT_TEMPLATES = [
    {
      id: "unwithdrawn_construction",
      categoryId: "unwithdrawn_construction",
      categoryLabel: "未撤场施工",
      color: "#f59e0b",
      defaultTargetId: "next_shift",
      template: "移交{接收对象}跟进{施工摘要}路面占道施工撤场情况。",
      enabled: true,
      isBuiltin: true,
      sortOrder: 10
    },
    {
      id: "compensation_case",
      categoryId: "compensation_case",
      categoryLabel: "赔补偿案件",
      color: "#3b82f6",
      defaultTargetId: "internal_office",
      template: "移交{接收对象}{案号}赔（补）偿案件材料{份数}份。",
      enabled: true,
      isBuiltin: true,
      sortOrder: 20
    },
    {
      id: "violation_case",
      categoryId: "violation_case",
      categoryLabel: "违法案件",
      color: "#ef4444",
      defaultTargetId: "internal_office",
      template: "移交{接收对象}{案号}{事项标题}违法案件材料{份数}份{补充说明}。",
      enabled: true,
      isBuiltin: true,
      sortOrder: 30
    },
    {
      id: "other",
      categoryId: "other",
      categoryLabel: "其他",
      color: "#06b6d4",
      defaultTargetId: "next_shift",
      template: "移交{接收对象}跟进{事项标题}{补充说明}。",
      enabled: true,
      isBuiltin: true,
      sortOrder: 40
    }
  ];

  function sanitizeText(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]*>/g, "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .trim();
  }

  function formatIsoWithOffset(ms, offsetStr) {
    var tz = String(offsetStr || "+08:00");
    var m = tz.match(/^([+-])(\d{2}):(\d{2})$/);
    var offsetMin = m ? ((m[1] === "-" ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10))) : 480;
    var d = new Date((typeof ms === "number" && isFinite(ms) ? ms : Date.now()) + offsetMin * 60000);
    return d.getUTCFullYear() + "-" +
      String(d.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(d.getUTCDate()).padStart(2, "0") + "T" +
      String(d.getUTCHours()).padStart(2, "0") + ":" +
      String(d.getUTCMinutes()).padStart(2, "0") + ":" +
      String(d.getUTCSeconds()).padStart(2, "0") + tz;
  }

  function getContext(overrideConfig, overrideSquadId) {
    if (App.ProjectConfig && typeof App.ProjectConfig.getActiveProjectContext === "function") {
      return App.ProjectConfig.getActiveProjectContext(overrideConfig, overrideSquadId);
    }
    var cfg = overrideConfig || {
      orgId: "org_default", projectId: "proj_default", timezoneOffset: "+08:00",
      shiftSchedule: [{ id: "morning", label: "早班" }, { id: "middle", label: "中班" }, { id: "night", label: "夜班" }],
      handoverTargets: [{ id: "next_shift", label: "下一班（自动映射）", type: "shift" }, { id: "internal_office", label: "内业", type: "office" }],
      stakeFormat: { ascendingDir: { code: "up", label: "上行", aliases: ["上行"] }, descendingDir: { code: "down", label: "下行", aliases: ["下行"] } }
    };
    return {
      orgId: cfg.orgId || "org_default",
      projectId: cfg.projectId || "proj_default",
      timezoneOffset: cfg.timezoneOffset || "+08:00",
      activeSquadId: overrideSquadId || "default_squad",
      activeSquad: { squadId: overrideSquadId || "default_squad", squadCode: "", squadName: "" },
      config: cfg
    };
  }

  function resolveNextShift(currentShiftId, projectConfig) {
    var cfg = projectConfig || getContext().config;
    var sched = Array.isArray(cfg.shiftSchedule) && cfg.shiftSchedule.length > 0
      ? cfg.shiftSchedule
      : [{ id: "morning", label: "早班" }, { id: "middle", label: "中班" }, { id: "night", label: "夜班" }];
    var idx = sched.findIndex(function (s) { return s && (s.id === currentShiftId || s.label === currentShiftId); });
    if (idx < 0) return sched[0];
    return sched[(idx + 1) % sched.length];
  }

  function resolveTargetOptions(currentShiftId, projectConfig) {
    var cfg = projectConfig || getContext().config;
    var nextShift = resolveNextShift(currentShiftId, cfg);
    var targets = Array.isArray(cfg.handoverTargets) && cfg.handoverTargets.length > 0
      ? cfg.handoverTargets
      : [{ id: "next_shift", label: "下一班（自动映射）", type: "shift" }, { id: "internal_office", label: "内业", type: "office" }];
    return targets.map(function (t) {
      if (t.type === "shift" || t.id === "next_shift") {
        return { id: t.id, label: nextShift ? nextShift.label : "下一班", displayLabel: (nextShift ? nextShift.label : "下一班") + "（下一班）", type: "shift", shiftId: nextShift ? nextShift.id : "" };
      }
      return { id: t.id, label: t.label, displayLabel: t.label, type: t.type || "office", shiftId: "" };
    });
  }

  function formatCaseNoWithSuffix(rawCaseNo, options) {
    var s = sanitizeText(rawCaseNo);
    if (!s) return "";
    if (options && options.appendSuffix === false) return s;
    return s.endsWith("号") ? s : (s + "号");
  }

  function buildCasePrefix(projectConfig, squadConfig, yearNum) {
    var sq = squadConfig || getContext(projectConfig).activeSquad || {};
    var fmt = (sq.caseNumberFormat && sq.caseNumberFormat.defaultPrefixPattern) || "";
    if (!fmt) return "";
    var yr = String(yearNum || new Date().getFullYear());
    return String(fmt)
      .replace(/\{year\}/g, yr)
      .replace(/\{squadCode\}/g, String(sq.squadCode || sq.squadId || ""));
  }

  function normalizeDirLabelFromConfig(rawDir, projectConfig) {
    var s = sanitizeText(rawDir);
    if (!s) return "";
    var sf = (projectConfig && projectConfig.stakeFormat) || {};
    var asc = sf.ascendingDir;
    var desc = sf.descendingDir;
    var sl = s.toLowerCase();
    if (asc && ((asc.code && sl === String(asc.code).toLowerCase()) || (asc.aliases || []).some(function (a) { return sl.indexOf(String(a).toLowerCase()) !== -1; }))) {
      return asc.label;
    }
    if (desc && ((desc.code && sl === String(desc.code).toLowerCase()) || (desc.aliases || []).some(function (a) { return sl.indexOf(String(a).toLowerCase()) !== -1; }))) {
      return desc.label;
    }
    return s;
  }

  function formatConstructionsSummary(selectedSites, projectConfig) {
    var arr = Array.isArray(selectedSites) ? selectedSites : [];
    var parts = [];
    arr.forEach(function (cs) {
      if (!cs) return;
      var dirLbl = normalizeDirLabelFromConfig(cs.direction || cs.directionCode || "", projectConfig);
      var stake = sanitizeText(cs.stake || "");
      var fallback = sanitizeText(cs.title || cs.content || "");
      var seg = stake ? (dirLbl + stake) : (dirLbl + fallback);
      if (seg) parts.push(seg);
    });
    return parts.join("，");
  }

  /**
   * 纯白名单占位符模板渲染（绝不使用 eval / new Function，防 XSS 与原型污染）。
   */
  function renderHandoverTemplate(templateStr, vars, projectConfig) {
    var tpl = sanitizeText(templateStr || "");
    var v = (vars && typeof vars === "object") ? vars : {};
    var caseFormatted = formatCaseNoWithSuffix(v["案号"] !== undefined ? v["案号"] : v.caseNo);
    var noteClean = sanitizeText(v["补充说明"] !== undefined ? v["补充说明"] : v.note);
    var copiesRaw = v["份数"] !== undefined ? v["份数"] : v.copies;
    var copiesStr = (copiesRaw !== undefined && copiesRaw !== null && String(copiesRaw) !== "") ? String(Math.max(1, parseInt(copiesRaw, 10) || 1)) : "";
    var map = Object.create(null);
    map["接收对象"] = sanitizeText(v["接收对象"] !== undefined ? v["接收对象"] : v.targetLabel);
    map["施工摘要"] = sanitizeText(v["施工摘要"] !== undefined ? v["施工摘要"] : v.constructionSummary);
    map["方向"] = normalizeDirLabelFromConfig(v["方向"] !== undefined ? v["方向"] : v.direction, projectConfig);
    map["桩号"] = sanitizeText(v["桩号"] !== undefined ? v["桩号"] : v.stake);
    map["案号"] = caseFormatted;
    map["事项标题"] = sanitizeText(v["事项标题"] !== undefined ? v["事项标题"] : v.title);
    map["份数"] = copiesStr;
    map["时间"] = sanitizeText(v["时间"] !== undefined ? v["时间"] : v.time);
    map["补充说明"] = noteClean ? ("（" + noteClean + "）") : "";
    map["当前班组"] = sanitizeText(v["当前班组"] !== undefined ? v["当前班组"] : v.crewName);

    var rendered = tpl.replace(/\{([^{}]+)\}/g, function (_, rawKey) {
      var key = String(rawKey || "").trim();
      if (ALLOWED_PLACEHOLDERS.indexOf(key) === -1) return "";
      return map[key] !== undefined ? map[key] : "";
    });
    // 清理未填字段留下的空括号/多余双标点
    return sanitizeText(rendered.replace(/（）|\(\)/g, "").replace(/[，,]{2,}/g, "，").replace(/。{2,}/g, "。"));
  }

  // ==================== 持久化：模板库与移交项（LWW + 软删墓碑） ====================

  function readJsonArray(key) {
    try {
      var raw = global.localStorage && global.localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  function writeJsonArray(key, arr) {
    try {
      if (!global.localStorage) return false;
      global.localStorage.setItem(key, JSON.stringify(arr || []));
      return true;
    } catch (_) { return false; }
  }

  function loadTemplates(options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var saved = readJsonArray(TEMPLATES_KEY).filter(function (t) {
      return t && (!t.projectId || t.projectId === ctx.projectId);
    });
    var byId = {};
    DEFAULT_TEMPLATES.forEach(function (def) {
      byId[def.id] = Object.assign({}, def, { orgId: ctx.orgId, projectId: ctx.projectId, deletedAt: null });
    });
    saved.forEach(function (t) {
      if (!t || !t.id) return;
      byId[t.id] = Object.assign({}, byId[t.id] || {}, t);
    });
    var includeDisabled = Boolean(options && options.includeDisabled);
    var includeDeleted = Boolean(options && options.includeDeleted);
    return Object.keys(byId).map(function (k) { return byId[k]; }).filter(function (t) {
      if (!includeDeleted && t.deletedAt) return false;
      if (!includeDisabled && t.enabled === false) return false;
      return true;
    }).sort(function (a, b) { return (Number(a.sortOrder) || 99) - (Number(b.sortOrder) || 99); });
  }

  function saveTemplate(tplObj, options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = readJsonArray(TEMPLATES_KEY);
    var nowIso = formatIsoWithOffset(Date.now(), ctx.timezoneOffset);
    var id = (tplObj && tplObj.id) ? String(tplObj.id) : ("htpl_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000));
    var record = {
      id: id,
      orgId: ctx.orgId,
      projectId: ctx.projectId,
      categoryId: sanitizeText((tplObj && tplObj.categoryId) || id),
      categoryLabel: sanitizeText((tplObj && tplObj.categoryLabel) || "自定义移交"),
      color: sanitizeText((tplObj && tplObj.color) || "#06b6d4"),
      defaultTargetId: sanitizeText((tplObj && tplObj.defaultTargetId) || "next_shift"),
      template: sanitizeText((tplObj && tplObj.template) || "移交{接收对象}跟进{事项标题}{补充说明}。"),
      enabled: tplObj && tplObj.enabled === false ? false : true,
      isBuiltin: Boolean(tplObj && tplObj.isBuiltin),
      sortOrder: Number(tplObj && tplObj.sortOrder) || 50,
      updatedAt: nowIso,
      deletedAt: (tplObj && tplObj.deletedAt) || null
    };
    var idx = all.findIndex(function (x) { return x && x.id === id && (!x.projectId || x.projectId === ctx.projectId); });
    if (idx >= 0) all[idx] = record; else all.push(record);
    writeJsonArray(TEMPLATES_KEY, all);
    return record;
  }

  function deleteTemplate(tplId, options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = readJsonArray(TEMPLATES_KEY);
    var nowIso = formatIsoWithOffset(Date.now(), ctx.timezoneOffset);
    var idx = all.findIndex(function (x) { return x && x.id === tplId && (!x.projectId || x.projectId === ctx.projectId); });
    if (idx >= 0) {
      all[idx].deletedAt = nowIso;
      all[idx].updatedAt = nowIso;
      writeJsonArray(TEMPLATES_KEY, all);
    }
  }

  function restoreDefaultTemplates(options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = readJsonArray(TEMPLATES_KEY).filter(function (x) {
      return x && !x.isBuiltin && (!x.projectId || x.projectId === ctx.projectId);
    });
    writeJsonArray(TEMPLATES_KEY, all);
    return loadTemplates({ projectConfig: ctx.config, squadId: ctx.activeSquadId, includeDisabled: true });
  }

  function loadAllItems() {
    return readJsonArray(ITEMS_KEY);
  }

  function saveHandoverItem(itemObj, options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = loadAllItems();
    var nowIso = formatIsoWithOffset(Date.now(), ctx.timezoneOffset);
    var id = (itemObj && itemObj.id) ? String(itemObj.id) : ("hov_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000));
    var existing = all.find(function (x) { return x && x.id === id; });
    var record = {
      id: id,
      orgId: String((itemObj && itemObj.orgId) || ctx.orgId),
      projectId: String((itemObj && itemObj.projectId) || ctx.projectId),
      squadId: String((itemObj && itemObj.squadId) || ctx.activeSquadId),
      shiftId: String((itemObj && itemObj.shiftId) || ""),
      shiftDate: String((itemObj && itemObj.shiftDate) || nowIso.slice(0, 10)),
      targetId: String((itemObj && itemObj.targetId) || "next_shift"),
      targetLabel: sanitizeText((itemObj && itemObj.targetLabel) || ""),
      targetShiftId: String((itemObj && itemObj.targetShiftId) || ""),
      categoryId: String((itemObj && itemObj.categoryId) || "other"),
      categoryLabel: sanitizeText((itemObj && itemObj.categoryLabel) || "其他"),
      templateId: String((itemObj && itemObj.templateId) || ""),
      refItems: Array.isArray(itemObj && itemObj.refItems) ? itemObj.refItems.map(function (r) {
        return { sourceType: String(r.sourceType || ""), sourceId: String(r.sourceId || ""), summaryText: sanitizeText(r.summaryText || "") };
      }) : [],
      caseNo: sanitizeText((itemObj && itemObj.caseNo) || ""),
      copies: Math.max(1, parseInt((itemObj && itemObj.copies) || 1, 10) || 1),
      title: sanitizeText((itemObj && itemObj.title) || ""),
      note: sanitizeText((itemObj && itemObj.note) || ""),
      renderedText: sanitizeText((itemObj && itemObj.renderedText) || ""),
      status: (itemObj && (itemObj.status === "received" || itemObj.status === "done")) ? itemObj.status : "pending",
      createdAt: (existing && existing.createdAt) || (itemObj && itemObj.createdAt) || nowIso,
      updatedAt: nowIso,
      deletedAt: (itemObj && itemObj.deletedAt) || null
    };
    var idx = all.findIndex(function (x) { return x && x.id === id; });
    if (idx >= 0) all[idx] = record; else all.unshift(record);
    return writeJsonArray(ITEMS_KEY, all) ? record : null;
  }

  function softDeleteHandoverItem(id, options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = loadAllItems();
    var idx = all.findIndex(function (x) { return x && x.id === id; });
    if (idx >= 0) {
      var nowIso = formatIsoWithOffset(Date.now(), ctx.timezoneOffset);
      all[idx].deletedAt = nowIso;
      all[idx].updatedAt = nowIso;
      writeJsonArray(ITEMS_KEY, all);
    }
  }

  function transitionHandoverStatus(id, nextStatus, options) {
    if (nextStatus !== "pending" && nextStatus !== "received" && nextStatus !== "done") return null;
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    var all = loadAllItems();
    var idx = all.findIndex(function (x) { return x && x.id === id && !x.deletedAt; });
    if (idx < 0) return null;
    var nowIso = formatIsoWithOffset(Date.now(), ctx.timezoneOffset);
    all[idx].status = nextStatus;
    all[idx].updatedAt = nowIso;
    writeJsonArray(ITEMS_KEY, all);
    return all[idx];
  }

  function listShiftHandovers(shiftDate, shiftId, options) {
    var ctx = getContext(options && options.projectConfig, options && options.squadId);
    return loadAllItems().filter(function (it) {
      if (!it || it.deletedAt) return false;
      if (it.orgId && it.orgId !== ctx.orgId) return false;
      if (it.projectId && it.projectId !== ctx.projectId) return false;
      if (it.squadId && it.squadId !== ctx.activeSquadId) return false;
      if (shiftDate && it.shiftDate && it.shiftDate !== shiftDate) return false;
      if (shiftId && it.shiftId && it.shiftId !== shiftId) return false;
      return true;
    });
  }

  function getPendingIncomingHandovers(activeCtx) {
    var ctx = getContext(activeCtx && activeCtx.projectConfig, activeCtx && activeCtx.squadId);
    var curShiftId = String((activeCtx && activeCtx.shiftId) || "");
    var curShiftDate = String((activeCtx && activeCtx.shiftDate) || "");
    return loadAllItems().filter(function (it) {
      if (!it || it.deletedAt || it.status === "done") return false;
      if (it.orgId && it.orgId !== ctx.orgId) return false;
      if (it.projectId && it.projectId !== ctx.projectId) return false;
      if (it.squadId && it.squadId !== ctx.activeSquadId) return false;
      // 排除本班刚刚自己创建的移交项
      if (curShiftDate && curShiftId && it.shiftDate === curShiftDate && it.shiftId === curShiftId) return false;
      if (it.targetId === "next_shift" && (!it.targetShiftId || !curShiftId || it.targetShiftId === curShiftId)) return true;
      if (it.targetShiftId && curShiftId && it.targetShiftId === curShiftId) return true;
      if (it.targetId === "internal_office" && activeCtx && activeCtx.includeOffice) return true;
      return false;
    });
  }

  function appendHandoverSummaryToNote(textareaEl, items) {
    var list = (Array.isArray(items) ? items : []).map(function (it) { return sanitizeText(it && it.renderedText); }).filter(Boolean);
    if (!textareaEl || list.length === 0) return { added: 0, skipped: 0 };
    var existingLines = String(textareaEl.value || "").split(/\r?\n/).map(function (s) { return s.trim(); });
    var toAdd = [];
    var skipped = 0;
    list.forEach(function (line) {
      if (existingLines.indexOf(line) !== -1 || toAdd.indexOf(line) !== -1) skipped += 1;
      else toAdd.push(line);
    });
    if (toAdd.length > 0) {
      var curVal = String(textareaEl.value || "").trimEnd();
      textareaEl.value = (curVal ? (curVal + "\n") : "") + toAdd.join("\n");
      if (typeof textareaEl.dispatchEvent === "function" && typeof Event === "function") {
        textareaEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    return { added: toAdd.length, skipped: skipped };
  }

  // ==================== UI 弹窗与卡片 ====================

  function openTemplateManagerModal(opts) {
    if (!App.UI || typeof App.UI.openModal !== "function") return;
    var o = opts || {};
    var body = document.createElement("div");
    body.className = "section-stack";
    var closeRef = null;

    function draw() {
      body.textContent = "";
      var tpls = loadTemplates({ includeDisabled: true });
      tpls.forEach(function (t) {
        var card = document.createElement("div");
        card.style.cssText = "padding:8px 10px;border:1px solid var(--border);border-radius:8px;display:flex;flex-direction:column;gap:6px;";
        var head = document.createElement("div");
        head.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;";
        var nm = document.createElement("strong"); nm.style.fontSize = "13px"; nm.textContent = t.categoryLabel + (t.enabled === false ? "（已停用）" : "");
        var ops = document.createElement("div"); ops.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
        var toggleB = document.createElement("button"); toggleB.type = "button"; toggleB.className = "btn btn-sm btn-outline"; toggleB.textContent = t.enabled === false ? "启用" : "停用";
        toggleB.addEventListener("click", function () { saveTemplate(Object.assign({}, t, { enabled: t.enabled === false })); draw(); if (o.onChanged) o.onChanged(); });
        var delB = document.createElement("button"); delB.type = "button"; delB.className = "btn btn-sm btn-danger-outline"; delB.textContent = "删除";
        delB.addEventListener("click", function () {
          App.UI.confirmDialog("删除移交模板", "确认删除「" + t.categoryLabel + "」模板吗？", { confirmText: "确认删除", danger: true }).then(function (ok) {
            if (!ok) return;
            deleteTemplate(t.id); draw(); if (o.onChanged) o.onChanged();
          });
        });
        ops.appendChild(toggleB); ops.appendChild(delB);
        head.appendChild(nm); head.appendChild(ops);
        var ta = document.createElement("textarea"); ta.className = "form-control"; ta.rows = 2; ta.style.fontSize = "14px"; ta.value = t.template;
        ta.addEventListener("change", function () { saveTemplate(Object.assign({}, t, { template: ta.value })); if (o.onChanged) o.onChanged(); });
        card.appendChild(head); card.appendChild(ta);
        body.appendChild(card);
      });

      var addBox = document.createElement("div");
      addBox.style.cssText = "padding:8px 10px;border:1px dashed var(--border);border-radius:8px;display:flex;flex-direction:column;gap:6px;";
      var catIn = document.createElement("input"); catIn.type = "text"; catIn.className = "form-control"; catIn.style.fontSize = "16px"; catIn.placeholder = "新类别名称（如：隐患排查）";
      var tplIn = document.createElement("textarea"); tplIn.className = "form-control"; tplIn.rows = 2; tplIn.style.fontSize = "16px"; tplIn.placeholder = "移交{接收对象}跟进{事项标题}{补充说明}。";
      var chipRow = document.createElement("div"); chipRow.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;";
      ALLOWED_PLACEHOLDERS.forEach(function (ph) {
        var cb = document.createElement("button"); cb.type = "button"; cb.className = "btn btn-sm btn-ghost-subtle"; cb.textContent = "{" + ph + "}";
        cb.addEventListener("click", function () { tplIn.value += "{" + ph + "}"; tplIn.focus(); });
        chipRow.appendChild(cb);
      });
      var addRow = document.createElement("div"); addRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
      var addBtn = document.createElement("button"); addBtn.type = "button"; addBtn.className = "btn btn-sm btn-primary"; addBtn.textContent = "新增类别模板";
      addBtn.addEventListener("click", function () {
        if (!catIn.value.trim()) { App.UI.showToast("请填写类别名称", "warning"); return; }
        saveTemplate({ categoryLabel: catIn.value.trim(), template: tplIn.value.trim() || "移交{接收对象}跟进{事项标题}{补充说明}。", enabled: true, isBuiltin: false });
        catIn.value = ""; tplIn.value = ""; draw(); if (o.onChanged) o.onChanged();
      });
      var resetBtn = document.createElement("button"); resetBtn.type = "button"; resetBtn.className = "btn btn-sm btn-outline"; resetBtn.textContent = "恢复默认模板";
      resetBtn.addEventListener("click", function () {
        App.UI.confirmDialog("恢复默认模板", "将恢复 4 套内置移交模板（保留您新增的自定义类别），确定吗？", { confirmText: "确认恢复" }).then(function (ok) {
          if (!ok) return;
          restoreDefaultTemplates(); draw(); if (o.onChanged) o.onChanged();
        });
      });
      addRow.appendChild(addBtn); addRow.appendChild(resetBtn);
      addBox.appendChild(catIn); addBox.appendChild(chipRow); addBox.appendChild(tplIn); addBox.appendChild(addRow);
      body.appendChild(addBox);
    }
    draw();
    closeRef = App.UI.openModal({ title: "自定义移交类别与模板", bodyEl: body });
    return closeRef;
  }

  function openHandoverModal(tplOrItem, opts) {
    if (!App.UI || typeof App.UI.openModal !== "function") return;
    var o = opts || {};
    var ctx = getContext(o.projectConfig, o.squadId);
    var shiftId = String(o.shiftId || "");
    var shiftDate = String(o.shiftDate || formatIsoWithOffset(Date.now(), ctx.timezoneOffset).slice(0, 10));
    var templates = loadTemplates({ projectConfig: ctx.config, squadId: ctx.activeSquadId });
    var isEdit = Boolean(tplOrItem && tplOrItem.renderedText !== undefined && tplOrItem.id);
    var initTpl = isEdit
      ? (templates.find(function (t) { return t.id === tplOrItem.templateId || t.categoryId === tplOrItem.categoryId; }) || templates[0])
      : (tplOrItem || templates[0]);

    var targets = resolveTargetOptions(shiftId, ctx.config);
    var curTargetId = isEdit ? tplOrItem.targetId : ((initTpl && initTpl.defaultTargetId) || targets[0].id);
    var body = document.createElement("div"); body.className = "section-stack";
    var curTpl = initTpl;
    var selectedRefIds = new Set(isEdit && Array.isArray(tplOrItem.refItems) ? tplOrItem.refItems.map(function (r) { return r.sourceId; }) : []);

    var targetSel = document.createElement("select"); targetSel.className = "form-control"; targetSel.style.fontSize = "16px";
    targets.forEach(function (tg) {
      var op = document.createElement("option"); op.value = tg.id; op.textContent = tg.displayLabel;
      if (tg.id === curTargetId) op.selected = true;
      targetSel.appendChild(op);
    });
    body.appendChild(App.UI.createFormGroup("接收对象", targetSel));

    var tplSel = document.createElement("select"); tplSel.className = "form-control"; tplSel.style.fontSize = "16px";
    templates.forEach(function (tp) {
      var op = document.createElement("option"); op.value = tp.id; op.textContent = tp.categoryLabel;
      if (curTpl && tp.id === curTpl.id) op.selected = true;
      tplSel.appendChild(op);
    });
    body.appendChild(App.UI.createFormGroup("移交类别", tplSel));

    var consBox = document.createElement("div"); consBox.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:140px;overflow-y:auto;";
    var consWrap = App.UI.createFormGroup("勾选未撤场施工", consBox);
    body.appendChild(consWrap);

    var caseIn = document.createElement("input"); caseIn.type = "text"; caseIn.className = "form-control"; caseIn.style.fontSize = "16px";
    caseIn.value = isEdit ? (tplOrItem.caseNo || "") : buildCasePrefix(ctx.config, ctx.activeSquad);
    caseIn.placeholder = "输入案号（自动补「号」）";
    var caseWrap = App.UI.createFormGroup("案号", caseIn);
    body.appendChild(caseWrap);

    var copiesRow = document.createElement("div"); copiesRow.style.cssText = "display:flex;align-items:center;gap:8px;";
    var cMinus = document.createElement("button"); cMinus.type = "button"; cMinus.className = "btn btn-outline"; cMinus.style.minWidth = "44px"; cMinus.style.minHeight = "44px"; cMinus.textContent = "−";
    var cIn = document.createElement("input"); cIn.type = "text"; cIn.inputMode = "numeric"; cIn.className = "form-control"; cIn.style.cssText = "width:76px;text-align:center;font-size:16px;";
    cIn.value = String(isEdit ? (tplOrItem.copies || 1) : 1);
    var cPlus = document.createElement("button"); cPlus.type = "button"; cPlus.className = "btn btn-outline"; cPlus.style.minWidth = "44px"; cPlus.style.minHeight = "44px"; cPlus.textContent = "+";
    copiesRow.appendChild(cMinus); copiesRow.appendChild(cIn); copiesRow.appendChild(cPlus);
    if (App.NumericInputs && typeof App.NumericInputs.bindCounterField === "function") {
      App.NumericInputs.bindCounterField(cIn, cMinus, cPlus, { onChange: updatePreview });
    }
    var copiesWrap = App.UI.createFormGroup("材料份数", copiesRow);
    body.appendChild(copiesWrap);

    var titleIn = document.createElement("input"); titleIn.type = "text"; titleIn.className = "form-control"; titleIn.style.fontSize = "16px";
    titleIn.value = isEdit ? (tplOrItem.title || "") : ""; titleIn.placeholder = "事项标题 / 简要说明";
    var titleWrap = App.UI.createFormGroup("事项标题", titleIn);
    body.appendChild(titleWrap);

    var noteIn = document.createElement("input"); noteIn.type = "text"; noteIn.className = "form-control"; noteIn.style.fontSize = "16px";
    noteIn.value = isEdit ? (tplOrItem.note || "") : ""; noteIn.placeholder = "选填补充说明";
    body.appendChild(App.UI.createFormGroup("补充说明（选填）", noteIn));

    var previewTa = document.createElement("textarea"); previewTa.className = "form-control"; previewTa.rows = 3; previewTa.style.fontSize = "16px";
    if (isEdit && tplOrItem.renderedText) previewTa.value = tplOrItem.renderedText;
    body.appendChild(App.UI.createFormGroup("移交文案预览（可微调）", previewTa));

    var scope = { orgId: ctx.orgId, projectId: ctx.projectId, squadId: ctx.activeSquadId };
    var project = App.ProjectConfig;
    var data = App.getData && App.getData();
    var sites = data && Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var allSites = sites.filter(function (cs) {
      return cs && !cs.deleted && !cs.deletedAt && !cs.archived && !cs.archivedAt &&
        cs.exitStatus !== "已撤场" && cs.status !== "已结束" &&
        (!project || project.matchesScope(cs, scope));
    });
    // 编辑旧移交时，已有的他队引用不能通过旧预览原文再次保存。
    var crossScopeRefsRemoved = sites.some(function (cs) {
      return cs && selectedRefIds.has(cs.id) && project && !project.matchesScope(cs, scope);
    });
    function drawConsList() {
      consBox.textContent = "";
      if (allSites.length === 0) {
        var e = document.createElement("div"); e.className = "text-muted"; e.style.fontSize = "12px"; e.textContent = "当前无未撤场施工"; consBox.appendChild(e); return;
      }
      allSites.forEach(function (cs) {
        var lbl = document.createElement("label"); lbl.style.cssText = "display:flex;gap:8px;align-items:center;font-size:12.5px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;";
        var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = selectedRefIds.has(cs.id);
        cb.addEventListener("change", function () {
          if (cb.checked) selectedRefIds.add(cs.id); else selectedRefIds.delete(cs.id);
          updatePreview();
        });
        var sp = document.createElement("span"); sp.textContent = [cs.direction, cs.stake, cs.title].filter(Boolean).join(" · ");
        lbl.appendChild(cb); lbl.appendChild(sp); consBox.appendChild(lbl);
      });
    }

    function syncFieldsVis() {
      var cid = curTpl ? curTpl.categoryId : "";
      consWrap.style.display = cid === "unwithdrawn_construction" ? "" : "none";
      var isCase = cid === "compensation_case" || cid === "violation_case";
      caseWrap.style.display = isCase ? "" : "none";
      copiesWrap.style.display = isCase ? "" : "none";
      titleWrap.style.display = cid === "unwithdrawn_construction" ? "none" : "";
    }

    function updatePreview() {
      var tg = targets.find(function (x) { return x.id === targetSel.value; }) || targets[0];
      var pickedSites = allSites.filter(function (cs) { return selectedRefIds.has(cs.id); });
      var cSummary = formatConstructionsSummary(pickedSites, ctx.config);
      previewTa.value = renderHandoverTemplate(curTpl ? curTpl.template : "", {
        targetLabel: tg.label,
        constructionSummary: cSummary,
        caseNo: caseIn.value,
        copies: Math.max(1, parseInt(cIn.value, 10) || 1),
        title: titleIn.value,
        note: noteIn.value,
        crewName: o.crewName || ""
      }, ctx.config);
    }

    targetSel.addEventListener("change", updatePreview);
    tplSel.addEventListener("change", function () {
      curTpl = templates.find(function (x) { return x.id === tplSel.value; }) || templates[0];
      if (curTpl && curTpl.defaultTargetId) targetSel.value = curTpl.defaultTargetId;
      syncFieldsVis(); updatePreview();
    });
    caseIn.addEventListener("input", updatePreview);
    cIn.addEventListener("input", updatePreview);
    titleIn.addEventListener("input", updatePreview);
    noteIn.addEventListener("input", updatePreview);
    drawConsList();
    syncFieldsVis();
    if (!isEdit || crossScopeRefsRemoved) updatePreview();

    var footer = document.createElement("div"); footer.style.cssText = "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;width:100%;";
    var saveBtn = document.createElement("button"); saveBtn.type = "button"; saveBtn.className = "btn btn-outline"; saveBtn.textContent = "保存移交项";
    var saveCopyBtn = document.createElement("button"); saveCopyBtn.type = "button"; saveCopyBtn.className = "btn btn-primary"; saveCopyBtn.textContent = "保存并复制";
    footer.appendChild(saveBtn); footer.appendChild(saveCopyBtn);

    var close = App.UI.openModal({ title: isEdit ? "编辑移交事项" : ("新增移交 · " + (curTpl ? curTpl.categoryLabel : "")), bodyEl: body, footerEl: footer });
    function doSave(andCopy) {
      var tg = targets.find(function (x) { return x.id === targetSel.value; }) || targets[0];
      var pickedSites = allSites.filter(function (cs) { return selectedRefIds.has(cs.id); });
      var rec = saveHandoverItem({
        id: isEdit ? tplOrItem.id : undefined,
        shiftId: shiftId,
        shiftDate: shiftDate,
        targetId: tg.id,
        targetLabel: tg.label,
        targetShiftId: tg.shiftId || "",
        categoryId: curTpl ? curTpl.categoryId : "other",
        categoryLabel: curTpl ? curTpl.categoryLabel : "其他",
        templateId: curTpl ? curTpl.id : "",
        refItems: pickedSites.map(function (cs) { return { sourceType: "construction", sourceId: cs.id, summaryText: [cs.direction, cs.stake].filter(Boolean).join("") }; }),
        caseNo: caseIn.value,
        copies: Math.max(1, parseInt(cIn.value, 10) || 1),
        title: titleIn.value,
        note: noteIn.value,
        renderedText: previewTa.value.trim()
      }, { projectConfig: ctx.config, squadId: ctx.activeSquadId });
      if (!rec) {
        App.UI.showToast("保存移交项失败，请检查本地存储后重试", "error");
        return;
      }
      close();
      if (andCopy && App.Utils && typeof App.Utils.copyText === "function") {
        App.Utils.copyText(rec.renderedText).then(function (ok) {
          App.UI.showToast(ok ? "已保存并复制移交文案" : "已保存移交项", "success");
        });
      } else {
        App.UI.showToast("已保存移交项", "success");
      }
      if (typeof o.onSaved === "function") o.onSaved(rec);
    }
    saveBtn.addEventListener("click", function () { doSave(false); });
    saveCopyBtn.addEventListener("click", function () { doSave(true); });
  }

  function renderHandoverCard(container, opts) {
    if (!container) return;
    var o = opts || {};
    var shiftId = String(o.shiftId || "");
    var shiftDate = String(o.shiftDate || "");
    var card = document.createElement("div");
    card.className = "pr-handover-card";

    function draw() {
      card.textContent = "";
      var items = listShiftHandovers(shiftDate, shiftId, o);
      var incoming = getPendingIncomingHandovers({ shiftId: shiftId, shiftDate: shiftDate, projectConfig: o.projectConfig, squadId: o.squadId });
      var tpls = loadTemplates(o);

      // 接班待办条
      if (incoming.length > 0) {
        var incBox = document.createElement("div"); incBox.className = "pr-handover-incoming";
        var ih = document.createElement("div"); ih.style.cssText = "font-size:12px;font-weight:600;"; ih.textContent = "上一班移交待办（" + incoming.length + "）";
        incBox.appendChild(ih);
        incoming.forEach(function (inc) {
          var row = document.createElement("div"); row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;";
          var txt = document.createElement("span"); txt.style.flex = "1 1 160px"; txt.textContent = inc.renderedText;
          var bOps = document.createElement("div"); bOps.style.cssText = "display:flex;gap:4px;";
          if (inc.status === "pending") {
            var rcvB = document.createElement("button"); rcvB.type = "button"; rcvB.className = "btn btn-sm btn-outline"; rcvB.textContent = "接手";
            rcvB.addEventListener("click", function () { transitionHandoverStatus(inc.id, "received", o); draw(); });
            bOps.appendChild(rcvB);
          }
          var dnB = document.createElement("button"); dnB.type = "button"; dnB.className = "btn btn-sm btn-primary"; dnB.textContent = "办结";
          dnB.addEventListener("click", function () { transitionHandoverStatus(inc.id, "done", o); draw(); });
          bOps.appendChild(dnB);
          row.appendChild(txt); row.appendChild(bOps); incBox.appendChild(row);
        });
        card.appendChild(incBox);
      }

      var head = document.createElement("div"); head.className = "pr-handover-head";
      var title = document.createElement("strong"); title.textContent = "移交事项 (" + items.length + ")";
      var hOps = document.createElement("div"); hOps.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      var mgrBtn = document.createElement("button"); mgrBtn.type = "button"; mgrBtn.className = "btn btn-sm btn-ghost-subtle"; mgrBtn.textContent = "管理模板";
      mgrBtn.addEventListener("click", function () { openTemplateManagerModal({ onChanged: draw }); });
      var copyAllBtn = document.createElement("button"); copyAllBtn.type = "button"; copyAllBtn.className = "btn btn-sm btn-outline"; copyAllBtn.textContent = "复制全部";
      copyAllBtn.addEventListener("click", function () {
        if (items.length === 0) { App.UI.showToast("暂无移交事项", "info"); return; }
        App.Utils.copyText(items.map(function (x) { return x.renderedText; }).join("\n")).then(function (ok) {
          App.UI.showToast(ok ? "已复制全部移交事项" : "复制失败", ok ? "success" : "warning");
        });
      });
      hOps.appendChild(mgrBtn); hOps.appendChild(copyAllBtn);
      head.appendChild(title); head.appendChild(hOps);
      card.appendChild(head);

      var chipRow = document.createElement("div"); chipRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      tpls.forEach(function (tp) {
        var b = document.createElement("button"); b.type = "button"; b.className = "btn btn-sm btn-outline"; b.textContent = "+ " + tp.categoryLabel;
        b.addEventListener("click", function () {
          openHandoverModal(tp, { shiftId: shiftId, shiftDate: shiftDate, crewName: o.crewName, projectConfig: o.projectConfig, squadId: o.squadId, onSaved: draw });
        });
        chipRow.appendChild(b);
      });
      card.appendChild(chipRow);

      items.forEach(function (it) {
        var row = document.createElement("div"); row.className = "pr-handover-item";
        var top = document.createElement("div"); top.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;";
        var badges = document.createElement("div"); badges.className = "badge-row";
        if (App.UI && App.UI.createBadge) {
          badges.appendChild(App.UI.createBadge(it.targetLabel || "下一班", "primary"));
          badges.appendChild(App.UI.createBadge(it.categoryLabel || "移交", "info"));
        }
        var ops = document.createElement("div"); ops.style.cssText = "display:flex;gap:4px;";
        var cpB = document.createElement("button"); cpB.type = "button"; cpB.className = "btn btn-sm btn-ghost-subtle"; cpB.textContent = "复制";
        cpB.addEventListener("click", function () {
          App.Utils.copyText(it.renderedText).then(function (ok) { App.UI.showToast(ok ? "已复制" : "复制失败", ok ? "success" : "warning"); });
        });
        var edB = document.createElement("button"); edB.type = "button"; edB.className = "btn btn-sm btn-ghost-subtle"; edB.textContent = "编辑";
        edB.addEventListener("click", function () {
          openHandoverModal(it, { shiftId: shiftId, shiftDate: shiftDate, crewName: o.crewName, projectConfig: o.projectConfig, squadId: o.squadId, onSaved: draw });
        });
        var dlB = document.createElement("button"); dlB.type = "button"; dlB.className = "btn btn-sm btn-ghost-subtle"; dlB.textContent = "删除";
        dlB.addEventListener("click", function () {
          App.UI.confirmDialog("删除移交事项", "确认删除该条移交事项吗？", { confirmText: "确认删除", danger: true }).then(function (ok) {
            if (!ok) return;
            softDeleteHandoverItem(it.id, o); draw();
          });
        });
        ops.appendChild(cpB); ops.appendChild(edB); ops.appendChild(dlB);
        top.appendChild(badges); top.appendChild(ops);
        var txt = document.createElement("div"); txt.style.cssText = "font-size:12.5px;line-height:1.45;word-break:break-word;"; txt.textContent = it.renderedText;
        row.appendChild(top); row.appendChild(txt);
        card.appendChild(row);
      });
    }
    draw();
    container.appendChild(card);
    return { refresh: draw };
  }

  App.Handover = {
    ALLOWED_PLACEHOLDERS: ALLOWED_PLACEHOLDERS,
    DEFAULT_TEMPLATES: DEFAULT_TEMPLATES,
    resolveNextShift: resolveNextShift,
    resolveTargetOptions: resolveTargetOptions,
    formatCaseNoWithSuffix: formatCaseNoWithSuffix,
    buildCasePrefix: buildCasePrefix,
    formatConstructionsSummary: formatConstructionsSummary,
    renderHandoverTemplate: renderHandoverTemplate,
    loadTemplates: loadTemplates,
    saveTemplate: saveTemplate,
    deleteTemplate: deleteTemplate,
    restoreDefaultTemplates: restoreDefaultTemplates,
    saveHandoverItem: saveHandoverItem,
    softDeleteHandoverItem: softDeleteHandoverItem,
    transitionHandoverStatus: transitionHandoverStatus,
    listShiftHandovers: listShiftHandovers,
    getPendingIncomingHandovers: getPendingIncomingHandovers,
    appendHandoverSummaryToNote: appendHandoverSummaryToNote,
    openTemplateManagerModal: openTemplateManagerModal,
    openHandoverModal: openHandoverModal,
    renderHandoverCard: renderHandoverCard
  };
})(window);
