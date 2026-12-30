/**
 * 路段特征库管理界面（App.RoadFeaturesUI）。
 * - 第 2 步 UI：管理 custom-db.js 中的 roadFeatureZones（区间与观察点）与 roadTagDefs（标签字典）
 * - 复用「当班巡查」视觉变量、max-width: 760px 居中全屏弹窗与 .comp-mode-switch 分段栏
 * - 零百度地图 SDK、零业务统计污染、全容器级事件委托、严格 textContent 防 XSS
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var CONTEXT_OPTIONS = [
    { key: "accident", label: "事故" },
    { key: "brokenVehicle", label: "故障车" },
    { key: "obstacle", label: "障碍物" },
    { key: "disease", label: "病害" },
    { key: "construction", label: "施工" },
    { key: "weather", label: "天气" }
  ];
  var CONTEXT_LABEL_MAP = {};
  CONTEXT_OPTIONS.forEach(function (c) { CONTEXT_LABEL_MAP[c.key] = c.label; });

  var PRESET_COLORS = [
    "#EF4444", "#F97316", "#EAB308", "#22C55E",
    "#38BDF8", "#2563EB", "#818CF8", "#A78BFA", "#94A3B8"
  ];

  var SEVERITY_OPTIONS = [
    { key: "high", label: "高重点", color: "#EF4444" },
    { key: "medium", label: "中重点", color: "#F59E0B" },
    { key: "low", label: "低重点", color: "#38BDF8" }
  ];

  function _rf() { return App.RoadFeatures || null; }
  function _cdb() { return App.CustomDB || null; }

  function triggerSyncSoon() {
    if (App.Sync && typeof App.Sync.scheduleAutoPush === "function") {
      App.Sync.scheduleAutoPush();
    } else if (App.RealtimeSync && typeof App.RealtimeSync.schedulePush === "function") {
      App.RealtimeSync.schedulePush();
    }
  }

  function getCurrentSquadId() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.squadId) return String(cfg.squadId);
        if (cfg && /一中队/.test(cfg.squadName || "")) return "squad_1";
        if (cfg && /二中队/.test(cfg.squadName || "")) return "squad_2";
        if (cfg && /三中队/.test(cfg.squadName || "")) return "squad_3";
      }
    } catch (_) {}
    return "squad_3";
  }

  function getSquadStakeRangeMeters() {
    try {
      var rf = _rf();
      if (rf && App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.jurisdictionStart && cfg.jurisdictionEnd) {
          return rf.parseStakeRangeToMeters(cfg.jurisdictionStart, cfg.jurisdictionEnd);
        }
      }
    } catch (_) {}
    return { startM: 2658639, endM: 2706000 };
  }

  function getDirectionDisplay(dirKey) {
    var upLbl = "升序方向";
    var downLbl = "降序方向";
    if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
      upLbl = App.Utils.normalizeDirection("广州方向") || "广州方向";
      downLbl = App.Utils.normalizeDirection("广西方向") || "广西方向";
    }
    if (dirKey === "up") return upLbl;
    if (dirKey === "down") return downLbl;
    return "双向";
  }

  function formatMetersLength(startM, endM) {
    if (!Number.isFinite(startM) || !Number.isFinite(endM) || endM <= startM) return "";
    var diff = endM - startM;
    if (diff >= 1000) return (Math.round(diff / 100) / 10) + " km";
    return diff + " m";
  }

  function generateId(prefix) {
    return (prefix || "rf") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function readTagsAll() {
    var cdb = _cdb();
    var rf = _rf();
    var raw = cdb && typeof cdb.getRoadTagDefs === "function" ? cdb.getRoadTagDefs() : [];
    return rf ? rf.ensureBuiltinRoadTags(raw) : raw;
  }

  function saveTagsAll(list) {
    var cdb = _cdb();
    if (cdb && typeof cdb.saveRoadTagDefs === "function") {
      cdb.saveRoadTagDefs(list);
      triggerSyncSoon();
    }
  }

  function readZonesAll() {
    var cdb = _cdb();
    var rf = _rf();
    var raw = cdb && typeof cdb.getRoadFeatureZones === "function" ? cdb.getRoadFeatureZones() : [];
    return rf ? raw.map(rf.normalizeRoadZone).filter(Boolean) : raw;
  }

  function saveZonesAll(list) {
    var cdb = _cdb();
    if (cdb && typeof cdb.saveRoadFeatureZones === "function") {
      cdb.saveRoadFeatureZones(list);
      triggerSyncSoon();
    }
  }

  function countActiveZonesUsingTag(tagId) {
    return readZonesAll().filter(function (z) {
      return z && !z.deleted && Array.isArray(z.tagIds) && z.tagIds.indexOf(tagId) !== -1;
    }).length;
  }

  function showConfirm(title, message, danger, confirmText) {
    if (App.UI && typeof App.UI.confirmDialog === "function") {
      return App.UI.confirmDialog(title, message, {
        confirmText: confirmText || (danger ? "确认删除" : "确认"),
        danger: Boolean(danger)
      });
    }
    return Promise.resolve(false);
  }

  function showToast(msg, type) {
    if (App.UI && typeof App.UI.showToast === "function") {
      App.UI.showToast(msg, type || "info");
    }
  }

  /**
   * 新增 / 编辑标签弹窗（内置项写 userModified: true，严禁删除）。
   */
  function openTagEditorModal(existingTag, onSaved) {
    var isEdit = Boolean(existingTag);
    var isBuiltin = Boolean(isEdit && existingTag.isBuiltin);
    var form = document.createElement("div");
    form.className = "section-stack";
    form.style.gap = "10px";

    var nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "form-control";
    nameIn.placeholder = "如：连续弯道、桥面结冰";
    nameIn.value = isEdit ? (existingTag.name || "") : "";

    var groupIn = document.createElement("input");
    groupIn.type = "text";
    groupIn.className = "form-control";
    groupIn.placeholder = "如：线形 / 水文气象 / 地质 / 构造物";
    groupIn.value = isEdit ? (existingTag.group || "自定义") : "自定义";

    var row2 = document.createElement("div");
    row2.className = "form-row-2";
    var weightIn = document.createElement("input");
    weightIn.type = "number";
    weightIn.step = "0.1";
    weightIn.min = "0.5";
    weightIn.max = "3.0";
    weightIn.className = "form-control";
    weightIn.value = isEdit ? String(existingTag.heatWeight || 1.0) : "1.0";

    var sortIn = document.createElement("input");
    sortIn.type = "number";
    sortIn.step = "1";
    sortIn.className = "form-control";
    sortIn.value = isEdit ? String(existingTag.sortOrder || 100) : "100";
    row2.appendChild(App.UI.createFormGroup("热力权重 (0.5–3.0)", weightIn));
    row2.appendChild(App.UI.createFormGroup("排序序号", sortIn));

    // 颜色选择器 + 预设快捷色板
    var colorWrap = document.createElement("div");
    colorWrap.className = "rf-color-row";
    var colorPicker = document.createElement("input");
    colorPicker.type = "color";
    colorPicker.className = "rf-color-picker";
    var initColor = (isEdit && /^#[0-9a-fA-F]{6}$/.test(existingTag.color || "")) ? existingTag.color : "#38BDF8";
    colorPicker.value = initColor;
    var colorText = document.createElement("input");
    colorText.type = "text";
    colorText.className = "form-control";
    colorText.style.maxWidth = "120px";
    colorText.value = initColor.toUpperCase();
    colorPicker.addEventListener("input", function () { colorText.value = colorPicker.value.toUpperCase(); });
    colorText.addEventListener("input", function () {
      if (/^#[0-9a-fA-F]{6}$/.test(colorText.value.trim())) colorPicker.value = colorText.value.trim();
    });
    colorWrap.appendChild(colorPicker);
    colorWrap.appendChild(colorText);

    var palette = document.createElement("div");
    palette.className = "rf-palette";
    PRESET_COLORS.forEach(function (hex) {
      var sw = document.createElement("button");
      sw.type = "button";
      sw.className = "rf-swatch";
      sw.style.background = hex;
      sw.title = hex;
      sw.addEventListener("click", function () {
        colorPicker.value = hex;
        colorText.value = hex;
      });
      palette.appendChild(sw);
    });
    colorWrap.appendChild(palette);

    // contexts 多选胶囊
    var selectedCtx = new Set(isEdit && Array.isArray(existingTag.contexts) ? existingTag.contexts : []);
    var ctxWrap = document.createElement("div");
    ctxWrap.className = "rf-chip-group";
    CONTEXT_OPTIONS.forEach(function (c) {
      var cb = document.createElement("button");
      cb.type = "button";
      cb.className = "rf-select-pill" + (selectedCtx.has(c.key) ? " is-selected" : "");
      cb.textContent = c.label;
      cb.addEventListener("click", function () {
        if (selectedCtx.has(c.key)) {
          selectedCtx.delete(c.key);
          cb.classList.remove("is-selected");
        } else {
          selectedCtx.add(c.key);
          cb.classList.add("is-selected");
        }
      });
      ctxWrap.appendChild(cb);
    });

    var errEl = document.createElement("div");
    errEl.className = "rf-inline-error";
    errEl.hidden = true;

    form.appendChild(App.UI.createFormGroup("标签名称 *", nameIn));
    form.appendChild(App.UI.createFormGroup("分组", groupIn));
    form.appendChild(row2);
    form.appendChild(App.UI.createFormGroup("标签颜色 (#RRGGBB)", colorWrap));
    form.appendChild(App.UI.createFormGroup("适用环境", ctxWrap));
    form.appendChild(errEl);

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存标签";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    var closeModal = App.UI.openModal({
      title: isEdit ? ("编辑标签" + (isBuiltin ? "（内置）" : "")) : "新增自定义标签",
      bodyEl: form,
      footerEl: footer,
      closeOnBackdrop: false
    });
    cancelBtn.addEventListener("click", closeModal);

    saveBtn.addEventListener("click", function () {
      errEl.hidden = true;
      var nm = nameIn.value.trim();
      var hex = colorText.value.trim().toUpperCase();
      var hw = Number(weightIn.value);
      var sortVal = Math.round(Number(sortIn.value));
      if (!nm) {
        errEl.textContent = "请填写标签名称";
        errEl.hidden = false;
        return;
      }
      if (!/^#[0-9A-F]{6}$/.test(hex)) {
        errEl.textContent = "颜色格式须为合法的 #RRGGBB（如 #F97316）";
        errEl.hidden = false;
        return;
      }
      if (!Number.isFinite(hw) || hw < 0.5 || hw > 3.0) {
        errEl.textContent = "热力权重须在 0.5 ~ 3.0 之间";
        errEl.hidden = false;
        return;
      }
      var all = readTagsAll();
      var dup = all.some(function (t) {
        return t && !t.deleted && t.name === nm && (!isEdit || t.id !== existingTag.id);
      });
      if (dup) {
        errEl.textContent = "已存在同名标签「" + nm + "」";
        errEl.hidden = false;
        return;
      }
      var now = Date.now();
      if (isEdit) {
        all = all.map(function (t) {
          if (t.id !== existingTag.id) return t;
          return Object.assign({}, t, {
            name: nm,
            group: groupIn.value.trim() || "自定义",
            color: hex,
            heatWeight: Math.round(hw * 10) / 10,
            sortOrder: Number.isFinite(sortVal) ? sortVal : (t.sortOrder || 100),
            contexts: Array.from(selectedCtx),
            userModified: isBuiltin ? true : Boolean(t.userModified),
            updatedAt: now
          });
        });
      } else {
        all.push({
          id: generateId("tag"),
          builtinKey: "",
          name: nm,
          group: groupIn.value.trim() || "自定义",
          color: hex,
          heatWeight: Math.round(hw * 10) / 10,
          sortOrder: Number.isFinite(sortVal) ? sortVal : (all.length * 10 + 100),
          contexts: Array.from(selectedCtx),
          enabled: true,
          isBuiltin: false,
          userModified: false,
          updatedAt: now,
          deleted: false
        });
      }
      saveTagsAll(all);
      closeModal();
      showToast(isEdit ? "已保存标签修改" : "已新增标签「" + nm + "」", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  /**
   * 新增 / 编辑区间与观察点弹窗（统一单点与区间）。
   */
  function openZoneEditorModal(existingZone, isCopy, onSaved) {
    var rf = _rf();
    var isEdit = Boolean(existingZone && !isCopy);
    var src = existingZone || null;
    var shapeMode = (src && src.startM !== null && src.endM !== null && src.endM > src.startM) ? "range" : "point";

    var form = document.createElement("div");
    form.className = "section-stack";
    form.style.gap = "10px";

    // 形态切换：单点 / 区间
    var shapeSwitch = document.createElement("div");
    shapeSwitch.className = "comp-mode-switch";
    var endGroupWrap = document.createElement("div");
    var shapeBtns = {};
    function syncShapeUI() {
      Object.keys(shapeBtns).forEach(function (k) {
        shapeBtns[k].classList.toggle("is-active", k === shapeMode);
      });
      endGroupWrap.hidden = shapeMode === "point";
    }
    [{ k: "point", l: "单点桩号" }, { k: "range", l: "桩号区间" }].forEach(function (opt) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "comp-mode-btn" + (shapeMode === opt.k ? " is-active" : "");
      b.textContent = opt.l;
      b.addEventListener("click", function () {
        shapeMode = opt.k;
        syncShapeUI();
      });
      shapeBtns[opt.k] = b;
      shapeSwitch.appendChild(b);
    });
    form.appendChild(shapeSwitch);

    var rowMeta = document.createElement("div");
    rowMeta.className = "form-row-2";
    var squadSel = document.createElement("select");
    squadSel.className = "form-control";
    [{ v: "squad_1", l: "一中队" }, { v: "squad_2", l: "二中队" }, { v: "squad_3", l: "三中队" }].forEach(function (sq) {
      var op = document.createElement("option"); op.value = sq.v; op.textContent = sq.l; squadSel.appendChild(op);
    });
    squadSel.value = src ? (src.squadId || getCurrentSquadId()) : getCurrentSquadId();

    var kindSel = document.createElement("select");
    kindSel.className = "form-control";
    [{ v: "static_road", l: "固定路段特征" }, { v: "temp_watch", l: "临时观察点" }].forEach(function (k) {
      var op = document.createElement("option"); op.value = k.v; op.textContent = k.l; kindSel.appendChild(op);
    });
    kindSel.value = src ? (src.featureKind || "static_road") : "static_road";
    rowMeta.appendChild(App.UI.createFormGroup("所属中队", squadSel));
    rowMeta.appendChild(App.UI.createFormGroup("特征类型", kindSel));
    form.appendChild(rowMeta);

    var rowStake = document.createElement("div");
    rowStake.className = "form-row-2";
    var startIn = document.createElement("input");
    startIn.type = "text"; startIn.className = "form-control"; startIn.placeholder = "如 2674200 → K2674+200";
    startIn.value = src ? (src.stakeStart || "") : "";
    if (rf && typeof rf.bindStakeAutoFormat === "function") rf.bindStakeAutoFormat(startIn, { mode: "single" });
    var endIn = document.createElement("input");
    endIn.type = "text"; endIn.className = "form-control"; endIn.placeholder = "如 2675400 → K2675+400";
    endIn.value = src ? (src.stakeEnd || "") : "";
    if (rf && typeof rf.bindStakeAutoFormat === "function") rf.bindStakeAutoFormat(endIn, { mode: "single" });
    rowStake.appendChild(App.UI.createFormGroup("起点桩号 *", startIn));
    endGroupWrap.appendChild(App.UI.createFormGroup("终点桩号 *", endIn));
    rowStake.appendChild(endGroupWrap);
    form.appendChild(rowStake);
    syncShapeUI();

    var rowDirBuf = document.createElement("div");
    rowDirBuf.className = "form-row-2";
    var dirSel = document.createElement("select");
    dirSel.className = "form-control";
    [
      { v: "up", l: getDirectionDisplay("up") },
      { v: "down", l: getDirectionDisplay("down") },
      { v: "both", l: "双向" }
    ].forEach(function (d) {
      var op = document.createElement("option"); op.value = d.v; op.textContent = d.l; dirSel.appendChild(op);
    });
    dirSel.value = src ? (src.direction || "both") : "both";

    var bufIn = document.createElement("input");
    bufIn.type = "number"; bufIn.min = "0"; bufIn.max = "1000"; bufIn.step = "10";
    bufIn.className = "form-control";
    bufIn.value = src && Number.isFinite(Number(src.bufferM)) ? String(src.bufferM) : "100";
    rowDirBuf.appendChild(App.UI.createFormGroup("适用方向", dirSel));
    rowDirBuf.appendChild(App.UI.createFormGroup("缓冲距离 (0–1000m)", bufIn));
    form.appendChild(rowDirBuf);

    var sevSel = document.createElement("select");
    sevSel.className = "form-control";
    SEVERITY_OPTIONS.forEach(function (s) {
      var op = document.createElement("option"); op.value = s.key; op.textContent = s.label; sevSel.appendChild(op);
    });
    sevSel.value = src ? (src.severity || "medium") : "medium";

    var titleIn = document.createElement("input");
    titleIn.type = "text"; titleIn.className = "form-control";
    titleIn.placeholder = "如：连续下坡急弯段、洞口易积水处";
    titleIn.value = src ? (src.title || "") : "";
    form.appendChild(App.UI.createFormGroup("特征名称 *", titleIn));
    form.appendChild(App.UI.createFormGroup("重点等级", sevSel));

    // 标签多选（保留已挂接的停用标签供查看/取消，不可新选停用标签）
    var allTags = readTagsAll().filter(function (t) { return t && !t.deleted; });
    var selectedTagIds = new Set(src && Array.isArray(src.tagIds) ? src.tagIds : []);
    var tagWrap = document.createElement("div");
    tagWrap.className = "rf-chip-group";
    allTags.forEach(function (tag) {
      var isAttached = selectedTagIds.has(tag.id);
      if (!tag.enabled && !isAttached) return;
      var tb = document.createElement("button");
      tb.type = "button";
      tb.className = "rf-select-pill" + (isAttached ? " is-selected" : "") + (!tag.enabled ? " is-disabled-tag" : "");
      var dt = document.createElement("span");
      dt.className = "rf-tag-dot";
      dt.style.background = tag.color || "#38BDF8";
      tb.appendChild(dt);
      tb.appendChild(document.createTextNode(tag.name + (!tag.enabled ? " (已停用)" : "")));
      tb.addEventListener("click", function () {
        if (selectedTagIds.has(tag.id)) {
          selectedTagIds.delete(tag.id);
          tb.classList.remove("is-selected");
        } else if (tag.enabled) {
          selectedTagIds.add(tag.id);
          tb.classList.add("is-selected");
        }
      });
      tagWrap.appendChild(tb);
    });
    form.appendChild(App.UI.createFormGroup("关联特征标签（可多选）", tagWrap));

    var tipIn = document.createElement("textarea");
    tipIn.className = "form-control";
    tipIn.rows = 2;
    tipIn.placeholder = "选填：雨天/夜间巡查观察要点、排水沟检查提示…";
    tipIn.value = src ? (src.inspectTip || "") : "";
    form.appendChild(App.UI.createFormGroup("观察要点（选填）", tipIn));

    var errEl = document.createElement("div");
    errEl.className = "rf-inline-error";
    errEl.hidden = true;
    form.appendChild(errEl);

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = isEdit ? "保存修改" : "保存区间";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    var closeModal = App.UI.openModal({
      title: isEdit ? "编辑路段特征" : (isCopy ? "复制新建路段特征" : "新增路段特征区间"),
      bodyEl: form,
      footerEl: footer,
      closeOnBackdrop: false
    });
    cancelBtn.addEventListener("click", closeModal);

    saveBtn.addEventListener("click", function () {
      errEl.hidden = true;
      var sStartRaw = (rf && typeof rf.formatStakeInput === "function")
        ? rf.formatStakeInput(startIn.value, { mode: "single", stage: "blur" })
        : startIn.value.trim();
      var sEndRaw = shapeMode === "point"
        ? sStartRaw
        : ((rf && typeof rf.formatStakeInput === "function")
          ? rf.formatStakeInput(endIn.value, { mode: "single", stage: "blur" })
          : endIn.value.trim());
      if (sStartRaw) startIn.value = sStartRaw;
      if (shapeMode === "range" && sEndRaw) endIn.value = sEndRaw;
      var startM = rf ? rf.parseStakeToMeters(sStartRaw) : null;
      var endM = shapeMode === "point" ? startM : (rf ? rf.parseStakeToMeters(sEndRaw) : null);
      if (startM === null) {
        errEl.textContent = "起点桩号格式无效（示例：K2674+200）";
        errEl.hidden = false;
        return;
      }
      if (shapeMode === "range" && endM === null) {
        errEl.textContent = "终点桩号格式无效（示例：K2675+400）";
        errEl.hidden = false;
        return;
      }
      var swapped = false;
      if (startM > endM) {
        var tmpM = startM; startM = endM; endM = tmpM;
        var tmpS = sStartRaw; sStartRaw = sEndRaw; sEndRaw = tmpS;
        swapped = true;
      }
      var bufVal = Number(bufIn.value);
      if (!Number.isFinite(bufVal) || !Number.isInteger(bufVal) || bufVal < 0 || bufVal > 1000) {
        errEl.textContent = "缓冲距离须为 0 ~ 1000 之间的整数米";
        errEl.hidden = false;
        return;
      }
      var titleVal = titleIn.value.trim();
      if (!titleVal) {
        errEl.textContent = "请填写特征名称";
        errEl.hidden = false;
        return;
      }

      var normDir = rf ? rf.normalizeRoadDirection(dirSel.value) : dirSel.value;
      var allZones = readZonesAll();
      var now = Date.now();
      var newId = isEdit ? existingZone.id : generateId("zone");

      // 非阻断：重叠提示
      var overlapCount = allZones.filter(function (z) {
        if (!z || z.deleted || (isEdit && z.id === existingZone.id)) return false;
        if (z.startM === null || z.endM === null) return false;
        var dirHit = z.direction === "both" || normDir === "both" || z.direction === normDir;
        if (!dirHit) return false;
        return startM <= z.endM && endM >= z.startM;
      }).length;

      // 非阻断：超出辖区里程提醒
      var jr = getSquadStakeRangeMeters();
      var outOfRange = jr && (startM < jr.startM || endM > jr.endM);

      var record = {
        id: newId,
        squadId: squadSel.value || getCurrentSquadId(),
        featureKind: kindSel.value === "temp_watch" ? "temp_watch" : "static_road",
        direction: normDir,
        stakeStart: sStartRaw,
        stakeEnd: shapeMode === "point" ? sStartRaw : sEndRaw,
        startM: startM,
        endM: endM,
        bufferM: bufVal,
        title: titleVal,
        tagIds: Array.from(selectedTagIds),
        severity: sevSel.value || "medium",
        inspectTip: tipIn.value.trim(),
        enabled: isEdit ? Boolean(existingZone.enabled) : true,
        updatedAt: now,
        deleted: false
      };

      if (isEdit) {
        allZones = allZones.map(function (z) { return z.id === newId ? record : z; });
      } else {
        allZones.push(record);
      }
      saveZonesAll(allZones);
      closeModal();

      if (swapped) showToast("已自动按升序交换起止桩号", "info");
      if (outOfRange) showToast("提示：桩号超出当前中队配置里程范围（已照常保存）", "warning");
      else if (overlapCount > 0) showToast("与 " + overlapCount + " 条区间重叠（多特征叠加属正常，已保存）", "info");
      else showToast(isEdit ? "已保存路段特征修改" : "已新增路段特征", "success");

      if (typeof onSaved === "function") onSaved();
    });
  }

  /**
   * 打开「路段特征库」全屏管理视图（居中 max-width: 760px，对齐「当班巡查」视觉）。
   */
  function openManagerModal(opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    var activeTab = o.initialTab === "tags" ? "tags" : "zones";
    var filterKind = "all"; // all | static_road | temp_watch
    var filterDir = "all"; // all | up | down | both
    var filterTagId = "";
    var searchKw = "";

    var body = document.createElement("div");
    body.className = "section-stack rf-panel-root";

    var noteBar = document.createElement("p");
    noteBar.className = "text-muted rf-top-note";
    noteBar.textContent = "管理辖区固定路段特征与临时观察点；录入事件自动打标及卫星热力图将在后续步骤接入。";
    body.appendChild(noteBar);

    var segBar = document.createElement("div");
    segBar.className = "comp-mode-switch";
    var tabZonesBtn = document.createElement("button");
    tabZonesBtn.type = "button";
    tabZonesBtn.className = "comp-mode-btn";
    tabZonesBtn.setAttribute("data-action", "tab-zones");
    tabZonesBtn.textContent = "区间与观察点";
    var tabTagsBtn = document.createElement("button");
    tabTagsBtn.type = "button";
    tabTagsBtn.className = "comp-mode-btn";
    tabTagsBtn.setAttribute("data-action", "tab-tags");
    tabTagsBtn.textContent = "标签字典";
    segBar.appendChild(tabZonesBtn);
    segBar.appendChild(tabTagsBtn);
    body.appendChild(segBar);

    if (App.SatelliteMapUI && typeof App.SatelliteMapUI.openMapModal === "function") {
      var mapEntryBtn = document.createElement("button");
      mapEntryBtn.type = "button";
      mapEntryBtn.className = "btn btn-sm btn-secondary";
      mapEntryBtn.style.alignSelf = "flex-start";
      mapEntryBtn.textContent = "卫星热力图";
      mapEntryBtn.addEventListener("click", function () {
        App.SatelliteMapUI.openMapModal();
      });
      body.appendChild(mapEntryBtn);
    }

    var contentHost = document.createElement("div");
    contentHost.className = "section-stack";
    body.appendChild(contentHost);

    function renderZonesTab() {
      var tagsAll = readTagsAll();
      var tagMap = {};
      tagsAll.forEach(function (t) { if (t) tagMap[t.id] = t; });
      var zonesAll = readZonesAll().filter(function (z) { return z && !z.deleted; });

      var ctrl = document.createElement("div");
      ctrl.className = "card rf-ctrl-card";
      var topRow = document.createElement("div");
      topRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      var addZoneBtn = document.createElement("button");
      addZoneBtn.type = "button";
      addZoneBtn.className = "btn btn-sm btn-primary";
      addZoneBtn.setAttribute("data-action", "add-zone");
      addZoneBtn.textContent = "+ 新增路段特征区间";
      var searchIn = document.createElement("input");
      searchIn.type = "search";
      searchIn.className = "form-control rf-search-in";
      searchIn.placeholder = "搜名称 / 桩号 / 要点…";
      searchIn.value = searchKw;
      searchIn.addEventListener("input", function () {
        searchKw = searchIn.value.trim();
        renderZoneListOnly();
      });
      topRow.appendChild(addZoneBtn);
      topRow.appendChild(searchIn);
      ctrl.appendChild(topRow);

      var filterRow = document.createElement("div");
      filterRow.className = "rf-chip-group";
      [
        { k: "all", l: "全部类型" },
        { k: "static_road", l: "固定路段" },
        { k: "temp_watch", l: "临时观察" }
      ].forEach(function (f) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "rf-select-pill" + (filterKind === f.k ? " is-selected" : "");
        b.setAttribute("data-action", "filter-kind");
        b.setAttribute("data-val", f.k);
        b.textContent = f.l;
        filterRow.appendChild(b);
      });
      [
        { k: "all", l: "全部方向" },
        { k: "up", l: getDirectionDisplay("up") },
        { k: "down", l: getDirectionDisplay("down") },
        { k: "both", l: "双向" }
      ].forEach(function (d) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "rf-select-pill" + (filterDir === d.k ? " is-selected" : "");
        b.setAttribute("data-action", "filter-dir");
        b.setAttribute("data-val", d.k);
        b.textContent = d.l;
        filterRow.appendChild(b);
      });
      ctrl.appendChild(filterRow);

      // 标签筛选胶囊
      var activeTags = tagsAll.filter(function (t) { return t && !t.deleted && t.enabled; });
      if (activeTags.length > 0) {
        var tFilterRow = document.createElement("div");
        tFilterRow.className = "rf-chip-group";
        activeTags.forEach(function (tag) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "rf-select-pill" + (filterTagId === tag.id ? " is-selected" : "");
          b.setAttribute("data-action", "filter-tag");
          b.setAttribute("data-id", tag.id);
          var dot = document.createElement("span");
          dot.className = "rf-tag-dot";
          dot.style.background = tag.color || "#38BDF8";
          b.appendChild(dot);
          b.appendChild(document.createTextNode(tag.name));
          tFilterRow.appendChild(b);
        });
        ctrl.appendChild(tFilterRow);
      }
      contentHost.appendChild(ctrl);

      var listBox = document.createElement("div");
      listBox.className = "section-stack";
      contentHost.appendChild(listBox);

      function renderZoneListOnly() {
        listBox.textContent = "";
        var rfForSum = _rf();
        var allIssuesForSum = (App.getData && App.getData().issues) ? App.getData().issues : [];
        var filtered = zonesAll.filter(function (z) {
          if (filterKind !== "all" && z.featureKind !== filterKind) return false;
          if (filterDir !== "all" && z.direction !== filterDir) return false;
          if (filterTagId && (z.tagIds || []).indexOf(filterTagId) === -1) return false;
          if (searchKw) {
            var kw = searchKw.toLowerCase();
            var hay = [z.title, z.stakeStart, z.stakeEnd, z.inspectTip].join(" ").toLowerCase();
            if (hay.indexOf(kw) === -1) return false;
          }
          return true;
        }).sort(function (a, b) {
          var am = Number.isFinite(a.startM) ? a.startM : 1e12;
          var bm = Number.isFinite(b.startM) ? b.startM : 1e12;
          return am - bm;
        });

        if (filtered.length === 0) {
          var emp = document.createElement("div");
          emp.className = "card rf-empty-card";
          var et = document.createElement("div");
          et.className = "text-muted";
          et.textContent = zonesAll.length === 0 ? "暂未录入路段特征区间或观察点" : "当前筛选条件下无匹配区间";
          var eb = document.createElement("button");
          eb.type = "button";
          eb.className = "btn btn-sm btn-primary";
          eb.setAttribute("data-action", "add-zone");
          eb.textContent = "+ 新增路段特征区间";
          emp.appendChild(et);
          emp.appendChild(eb);
          listBox.appendChild(emp);
          return;
        }

        filtered.forEach(function (z) {
          var card = document.createElement("article");
          card.className = "card rf-item-card" + (!z.enabled ? " is-disabled" : "");

          var head = document.createElement("div");
          head.className = "card-header rf-item-head";
          var left = document.createElement("div");
          left.className = "rf-item-title-wrap";
          var isPoint = z.startM !== null && z.endM !== null && z.startM === z.endM;
          var stakeTxt = isPoint ? z.stakeStart : (z.stakeStart + " – " + z.stakeEnd);
          var pill = App.UI.createBadge(stakeTxt || "未填桩号", "primary");
          pill.classList.add("route-stake-pill");
          left.appendChild(pill);
          var lenStr = !isPoint ? formatMetersLength(z.startM, z.endM) : "";
          if (lenStr) {
            var ln = document.createElement("span");
            ln.className = "text-muted";
            ln.style.fontSize = "11.5px";
            ln.textContent = lenStr;
            left.appendChild(ln);
          }
          var tEl = document.createElement("h3");
          tEl.className = "card-title rf-item-title";
          tEl.textContent = z.title || "未命名区间";
          left.appendChild(tEl);
          head.appendChild(left);

          var rightBadges = document.createElement("div");
          rightBadges.className = "badge-row";
          if (!z.enabled) rightBadges.appendChild(App.UI.createBadge("已停用", "neutral"));
          rightBadges.appendChild(App.UI.createBadge(z.featureKind === "temp_watch" ? "临时观察" : "固定路段", z.featureKind === "temp_watch" ? "warning" : "neutral"));
          head.appendChild(rightBadges);
          card.appendChild(head);

          var meta = document.createElement("div");
          meta.className = "badge-row";
          meta.style.marginTop = "4px";
          meta.appendChild(App.UI.createBadge(getDirectionDisplay(z.direction), "neutral"));
          var sevLbl = z.severity === "high" ? "高重点" : (z.severity === "low" ? "低重点" : "中重点");
          meta.appendChild(App.UI.createBadge(sevLbl, z.severity === "high" ? "danger" : (z.severity === "low" ? "primary" : "warning")));
          meta.appendChild(App.UI.createBadge("缓冲 ±" + (z.bufferM || 0) + "m", "neutral"));
          (z.tagIds || []).forEach(function (tid) {
            var td = tagMap[tid];
            if (!td || td.deleted) return;
            var tp = document.createElement("span");
            tp.className = "rf-tag-badge" + (!td.enabled ? " is-disabled-tag" : "");
            var dt = document.createElement("span");
            dt.className = "rf-tag-dot";
            dt.style.background = td.color || "#38BDF8";
            tp.appendChild(dt);
            tp.appendChild(document.createTextNode(td.name + (!td.enabled ? "(停)" : "")));
            meta.appendChild(tp);
          });
          card.appendChild(meta);

          if (z.inspectTip) {
            var tip = document.createElement("p");
            tip.className = "card-note";
            tip.style.marginTop = "6px";
            tip.textContent = z.inspectTip;
            card.appendChild(tip);
          }

          // 双向联动：按区间起止桩号与方向实时汇总关联事件（兼容无 stakeM 历史旧事件）
          if (rfForSum && typeof rfForSum.buildZoneEventSummary === "function") {
            var evSum = rfForSum.buildZoneEventSummary(z, allIssuesForSum, tagsAll);
            var sumBar = document.createElement("button");
            sumBar.type = "button";
            sumBar.className = "rf-event-summary-bar" + (evSum.totalCount > 0 ? " has-events" : "");
            sumBar.setAttribute("data-action", "view-zone-events");
            sumBar.setAttribute("data-id", z.id);
            sumBar.title = "口径：按本区间起止桩号+方向实时匹配（可能与事件历史快照筛选数有差异）";
            sumBar.textContent = evSum.totalCount > 0
              ? ("关联事件 " + evSum.totalCount + " 条（未闭环 " + evSum.openCount + " · 逾期 " + evSum.overdueCount + "） ›")
              : "关联事件 0 条";
            card.appendChild(sumBar);
          }

          var ops = document.createElement("div");
          ops.className = "card-actions rf-item-ops";
          [
            { act: "toggle-zone", cls: "btn-outline", txt: z.enabled ? "停用" : "启用" },
            { act: "edit-zone", cls: "btn-outline", txt: "编辑" },
            { act: "copy-zone", cls: "btn-ghost-subtle", txt: "复制新建" },
            { act: "del-zone", cls: "btn-danger-outline", txt: "删除" }
          ].forEach(function (op) {
            var b = document.createElement("button");
            b.type = "button";
            b.className = "btn btn-sm " + op.cls;
            b.setAttribute("data-action", op.act);
            b.setAttribute("data-id", z.id);
            b.textContent = op.txt;
            ops.appendChild(b);
          });
          card.appendChild(ops);
          listBox.appendChild(card);
        });
      }
      renderZoneListOnly();
    }

    function renderTagsTab() {
      var tags = readTagsAll().filter(function (t) { return t && !t.deleted; }).sort(function (a, b) {
        return (a.sortOrder || 0) - (b.sortOrder || 0);
      });

      var ctrl = document.createElement("div");
      ctrl.className = "card rf-ctrl-card";
      var topRow = document.createElement("div");
      topRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      var addTagBtn = document.createElement("button");
      addTagBtn.type = "button";
      addTagBtn.className = "btn btn-sm btn-primary";
      addTagBtn.setAttribute("data-action", "add-tag");
      addTagBtn.textContent = "+ 新增自定义标签";
      var countTip = document.createElement("span");
      countTip.className = "text-muted";
      countTip.style.fontSize = "12px";
      countTip.textContent = "共 " + tags.length + " 个标签（内置标签仅支持编辑/停用/恢复默认）";
      topRow.appendChild(addTagBtn);
      topRow.appendChild(countTip);
      ctrl.appendChild(topRow);
      contentHost.appendChild(ctrl);

      tags.forEach(function (tag) {
        var card = document.createElement("article");
        card.className = "card rf-item-card" + (!tag.enabled ? " is-disabled" : "");
        var head = document.createElement("div");
        head.className = "card-header rf-item-head";
        var left = document.createElement("div");
        left.className = "rf-item-title-wrap";
        var dot = document.createElement("span");
        dot.className = "rf-tag-dot-lg";
        dot.style.background = tag.color || "#38BDF8";
        var nm = document.createElement("strong");
        nm.style.fontSize = "14px";
        nm.textContent = tag.name;
        var grp = document.createElement("span");
        grp.className = "text-muted";
        grp.style.fontSize = "12px";
        grp.textContent = tag.group + " · ×" + (tag.heatWeight || 1);
        left.appendChild(dot);
        left.appendChild(nm);
        left.appendChild(grp);
        head.appendChild(left);

        var rBadges = document.createElement("div");
        rBadges.className = "badge-row";
        if (tag.isBuiltin) rBadges.appendChild(App.UI.createBadge("内置", "primary"));
        if (!tag.enabled) rBadges.appendChild(App.UI.createBadge("已停用", "neutral"));
        if (tag.isBuiltin && tag.userModified) rBadges.appendChild(App.UI.createBadge("已修改", "warning"));
        head.appendChild(rBadges);
        card.appendChild(head);

        if (Array.isArray(tag.contexts) && tag.contexts.length > 0) {
          var ctxRow = document.createElement("div");
          ctxRow.className = "badge-row";
          ctxRow.style.marginTop = "4px";
          tag.contexts.forEach(function (ck) {
            ctxRow.appendChild(App.UI.createBadge(CONTEXT_LABEL_MAP[ck] || ck, "neutral"));
          });
          card.appendChild(ctxRow);
        }

        var ops = document.createElement("div");
        ops.className = "card-actions rf-item-ops";
        var btns = [
          { act: "toggle-tag", cls: "btn-outline", txt: tag.enabled ? "停用" : "启用" },
          { act: "edit-tag", cls: "btn-outline", txt: "编辑" }
        ];
        if (tag.isBuiltin) {
          btns.push({ act: "restore-tag", cls: "btn-ghost-subtle", txt: "恢复默认" });
        } else {
          btns.push({ act: "move-tag-up", cls: "btn-ghost-subtle", txt: "↑" });
          btns.push({ act: "move-tag-down", cls: "btn-ghost-subtle", txt: "↓" });
          btns.push({ act: "del-tag", cls: "btn-danger-outline", txt: "删除" });
        }
        btns.forEach(function (op) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "btn btn-sm " + op.cls;
          b.setAttribute("data-action", op.act);
          b.setAttribute("data-id", tag.id);
          b.textContent = op.txt;
          ops.appendChild(b);
        });
        card.appendChild(ops);
        contentHost.appendChild(card);
      });
    }

    function renderAll() {
      tabZonesBtn.classList.toggle("is-active", activeTab === "zones");
      tabTagsBtn.classList.toggle("is-active", activeTab === "tags");
      contentHost.textContent = "";
      if (activeTab === "tags") renderTagsTab();
      else renderZonesTab();
    }

    // 容器级统一事件委托
    body.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-action]") : null;
      if (!btn || !body.contains(btn)) return;
      var act = btn.getAttribute("data-action");
      var id = btn.getAttribute("data-id") || "";
      var val = btn.getAttribute("data-val") || "";

      if (act === "tab-zones") { activeTab = "zones"; renderAll(); return; }
      if (act === "tab-tags") { activeTab = "tags"; renderAll(); return; }
      if (act === "filter-kind") { filterKind = val || "all"; renderAll(); return; }
      if (act === "filter-dir") { filterDir = val || "all"; renderAll(); return; }
      if (act === "filter-tag") { filterTagId = filterTagId === id ? "" : id; renderAll(); return; }
      if (act === "add-zone") { openZoneEditorModal(null, false, renderAll); return; }
      if (act === "add-tag") { openTagEditorModal(null, renderAll); return; }

      if (act === "view-zone-events") {
        var zEv = readZonesAll().find(function (z) { return z.id === id; });
        var rfEv = _rf();
        if (!zEv || !rfEv || typeof rfEv.buildZoneEventSummary !== "function") return;
        var allIssuesNow = (App.getData && App.getData().issues) ? App.getData().issues : [];
        var sumRes = rfEv.buildZoneEventSummary(zEv, allIssuesNow, readTagsAll());
        var evBody = document.createElement("div");
        evBody.className = "section-stack";
        var noteTip = document.createElement("p");
        noteTip.className = "text-muted";
        noteTip.style.cssText = "margin:0;font-size:12px;";
        noteTip.textContent = "口径说明：按该区间当前桩号与方向实时匹配（未闭环 " + sumRes.openCount + " / 逾期 " + sumRes.overdueCount + " / 已闭环 " + sumRes.closedCount + "），可能与事件历史标签快照筛选结果不同。";
        evBody.appendChild(noteTip);
        if (sumRes.events.length === 0) {
          var empE = document.createElement("div");
          empE.className = "card-note";
          empE.style.cssText = "text-align:center;padding:16px;";
          empE.textContent = "当前区间内暂无匹配事件记录";
          evBody.appendChild(empE);
        } else {
          sumRes.events.forEach(function (evItem) {
            var ec = document.createElement("div");
            ec.className = "card";
            ec.style.cssText = "padding:10px 12px;gap:4px;";
            var et = document.createElement("div");
            et.style.cssText = "font-size:13.5px;font-weight:700;";
            et.textContent = String(evItem.description || evItem.title || "未命名事件");
            var em = document.createElement("div");
            em.className = "text-muted";
            em.style.fontSize = "12px";
            em.textContent = [evItem.stake || "", evItem.status || "", evItem.responsibleDept || ""].filter(Boolean).join(" · ");
            var eBtn = document.createElement("button");
            eBtn.type = "button";
            eBtn.className = "btn btn-sm btn-outline";
            eBtn.style.alignSelf = "flex-start";
            eBtn.textContent = "打开编辑/复查";
            eBtn.addEventListener("click", function () {
              if (App.Modules && App.Modules.issues && typeof App.Modules.issues.openIssueModal === "function") {
                App.Modules.issues.openIssueModal(evItem);
              }
            });
            ec.appendChild(et);
            ec.appendChild(em);
            ec.appendChild(eBtn);
            evBody.appendChild(ec);
          });
        }
        var evCloseBtn = document.createElement("button");
        evCloseBtn.type = "button";
        evCloseBtn.className = "btn btn-outline btn-block";
        evCloseBtn.textContent = "关闭";
        var closeEvModal = App.UI.openModal({
          title: zEv.title + " · 关联事件 (" + sumRes.totalCount + ")",
          bodyEl: evBody,
          footerEl: evCloseBtn
        });
        evCloseBtn.addEventListener("click", closeEvModal);
        return;
      }

      if (act === "edit-zone" || act === "copy-zone") {
        var zObj = readZonesAll().find(function (z) { return z.id === id; });
        if (zObj) openZoneEditorModal(zObj, act === "copy-zone", renderAll);
        return;
      }
      if (act === "toggle-zone") {
        var zList = readZonesAll().map(function (z) {
          return z.id === id ? Object.assign({}, z, { enabled: !z.enabled, updatedAt: Date.now() }) : z;
        });
        saveZonesAll(zList);
        renderAll();
        return;
      }
      if (act === "del-zone") {
        var zDel = readZonesAll().find(function (z) { return z.id === id; });
        if (!zDel) return;
        showConfirm("删除路段特征", "确认删除「" + zDel.title + "」？删除后将写入同步墓碑。", true, "确认删除").then(function (ok) {
          if (!ok) return;
          var next = readZonesAll().map(function (z) {
            return z.id === id ? Object.assign({}, z, { deleted: true, updatedAt: Date.now() }) : z;
          });
          saveZonesAll(next);
          showToast("已删除路段特征区间", "info");
          renderAll();
        });
        return;
      }

      if (act === "edit-tag") {
        var tObj = readTagsAll().find(function (t) { return t.id === id; });
        if (tObj) openTagEditorModal(tObj, renderAll);
        return;
      }
      if (act === "toggle-tag") {
        var tList = readTagsAll().map(function (t) {
          if (t.id !== id) return t;
          return Object.assign({}, t, {
            enabled: !t.enabled,
            userModified: t.isBuiltin ? true : Boolean(t.userModified),
            updatedAt: Date.now()
          });
        });
        saveTagsAll(tList);
        renderAll();
        return;
      }
      if (act === "restore-tag") {
        var rf = _rf();
        var restored = rf && typeof rf.restoreBuiltinTag === "function" ? rf.restoreBuiltinTag(id) : null;
        if (!restored) return;
        var rtList = readTagsAll().map(function (t) { return t.id === id ? restored : t; });
        saveTagsAll(rtList);
        showToast("已恢复内置标签默认设置", "success");
        renderAll();
        return;
      }
      if (act === "move-tag-up" || act === "move-tag-down") {
        var mList = readTagsAll().slice().sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
        var idx = mList.findIndex(function (t) { return t.id === id; });
        var swapIdx = act === "move-tag-up" ? idx - 1 : idx + 1;
        if (idx >= 0 && swapIdx >= 0 && swapIdx < mList.length) {
          var tmp = mList[idx].sortOrder;
          mList[idx] = Object.assign({}, mList[idx], { sortOrder: mList[swapIdx].sortOrder, updatedAt: Date.now() });
          mList[swapIdx] = Object.assign({}, mList[swapIdx], { sortOrder: tmp, updatedAt: Date.now() });
          saveTagsAll(mList);
          renderAll();
        }
        return;
      }
      if (act === "del-tag") {
        var tDel = readTagsAll().find(function (t) { return t.id === id; });
        if (!tDel || tDel.isBuiltin) return;
        var refCount = countActiveZonesUsingTag(id);
        var msg = refCount > 0
          ? ("当前有 " + refCount + " 个区间正在使用此标签，删除后对应区间将不再显示该标签。确认删除「" + tDel.name + "」？")
          : ("确认删除自定义标签「" + tDel.name + "」？");
        showConfirm("删除自定义标签", msg, true, "确认删除").then(function (ok) {
          if (!ok) return;
          var next = readTagsAll().map(function (t) {
            return t.id === id ? Object.assign({}, t, { deleted: true, updatedAt: Date.now() }) : t;
          });
          saveTagsAll(next);
          if (filterTagId === id) filterTagId = "";
          showToast("已删除自定义标签", "info");
          renderAll();
        });
      }
    });

    renderAll();

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline modal-return-btn";
    closeBtn.textContent = "返回设置";
    var close = App.UI.openModal({
      title: "路段特征库",
      subtitle: "弯道 · 下坡 · 积水与重点观察区间",
      bodyEl: body,
      footerEl: closeBtn,
      fullscreen: true
    });
    closeBtn.addEventListener("click", close);
  }

  App.RoadFeaturesUI = {
    openManagerModal: openManagerModal,
    openTagEditorModal: openTagEditorModal,
    openZoneEditorModal: openZoneEditorModal
  };
  App.Modules = App.Modules || {};
  App.Modules["road-features-ui"] = App.RoadFeaturesUI;
})(window);
