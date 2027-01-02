/**
 * 赔补偿案件时间链校验、勘验笔录双模板生成与汇总导出弹窗。
 * 拆出自 compensation.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _comp() { return (App.Modules && App.Modules.compensation) || {}; }
  function getTargetShiftContext() { return _comp().getTargetShiftContext ? _comp().getTargetShiftContext() : { date: "", shiftKey: "morning", shiftName: "早班" }; }
  function buildReportText(record) { return _comp().buildReportText ? _comp().buildReportText(record) : ""; }

  /**
   * 套用「中队与路段自定义设置」中的勘验笔录模板生成笔录文本。
   * @param {object} record - 计算记录或草稿快照
   * @returns {string}
   */
  function buildInspectionRecordText(record) {
    const r = record || {};
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : {};
    const defTpl =
      (App.Storage && App.Storage.DEFAULT_RECORD_TEMPLATES) || {
        onSite:
          "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆{车辆位置}，{伤亡车损}，经与当事人现场勘查，损坏路产如下：{损坏清单}。",
        offSite:
          "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆自行离开现场，{伤亡车损}，经现场勘查，损坏路产如下：{损坏清单}。",
        defaultDamageDesc: "现场无人员伤亡，车辆一般损坏"
      };
    const tpls = cfg.recordTemplates || defTpl;
    const isOffSite = r.vehicleSceneStatus === "offSite";
    const tpl = isOffSite ? (tpls.offSite || defTpl.offSite) : (tpls.onSite || defTpl.onSite);
    const damageList = _comp().buildDamageListText(r.items || []) || "（暂无损坏清单）";
    const damageDesc = String(r.damageDesc || "").trim() || tpls.defaultDamageDesc || defTpl.defaultDamageDesc;
    const ctxDate = getTargetShiftContext().date;
    const formattedIncTime = _comp().formatIncidentTimeCN(
      r.incidentDate || ctxDate,
      r.incidentTimeHHmm || "",
      r.incidentTime || ""
    );

    const map = {
      "{姓名}": String(r.partyName || "").trim() || "___",
      "{事发时间}": formattedIncTime || "___",
      "{车牌}": String(r.plateNo || "").trim() || "___",
      "{车型}": String(r.vehicleType || "").trim() || "",
      "{高速名称}": String(cfg.highwayName || "二广高速公路(G55)").trim(),
      "{方向}":
        App.Utils && typeof App.Utils.normalizeDirection === "function"
          ? App.Utils.normalizeDirection(String(r.direction || "").trim())
          : String(r.direction || "").trim(),
      "{桩号}": String(r.stake || "").trim() || "___",
      "{事故原因}": String(r.accidentCause || "").trim() || "___",
      "{车辆位置}": String(r.vehicleScenePos || "").trim() || "停在应急车道",
      "{伤亡车损}": damageDesc,
      "{损坏清单}": damageList
    };

    let text = tpl;
    Object.keys(map).forEach(function (ph) {
      text = text.split(ph).join(map[ph]);
    });
    return text;
  }

  /**
   * 格式化 Date 对象为 datetime-local 输入框值（YYYY-MM-DDTHH:mm）。
   * @param {Date} d - 时间对象
   * @returns {string}
   */
  function toDateTimeLocalVal(d) {
    const dt = d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
    return (
      dt.getFullYear() +
      "-" +
      String(dt.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(dt.getDate()).padStart(2, "0") +
      "T" +
      String(dt.getHours()).padStart(2, "0") +
      ":" +
      String(dt.getMinutes()).padStart(2, "0")
    );
  }

  /**
   * 格式化 datetime-local 字符串为中队规范中文时间（如：12月20日 09时50分）。
   * @param {string} val - YYYY-MM-DDTHH:mm
   * @returns {string}
   */
  function formatCnCaseTime(val) {
    const d = val ? new Date(val) : null;
    if (!d || isNaN(d.getTime())) return "未设置";
    return (
      (d.getMonth() + 1) +
      "月" +
      d.getDate() +
      "日 " +
      String(d.getHours()).padStart(2, "0") +
      "时" +
      String(d.getMinutes()).padStart(2, "0") +
      "分"
    );
  }

  /**
   * 校验赔补偿案件材料 5 个时间点是否严格符合中队规范：
   * 清单(案发时间) ≤ 勘验开始 < 勘验结束 < 勘验图绘图时间 < 询问笔录时间。
   * @param {{incident: string, inspectStart: string, inspectEnd: string, diagram: string, inquiry: string}} t
   * @returns {string[]} 冲突提示数组（空数组表示完全合规）
   */
  function validateCaseTimeline(t) {
    const errs = [];
    const ms = {
      incident: t.incident ? new Date(t.incident).getTime() : NaN,
      inspectStart: t.inspectStart ? new Date(t.inspectStart).getTime() : NaN,
      inspectEnd: t.inspectEnd ? new Date(t.inspectEnd).getTime() : NaN,
      diagram: t.diagram ? new Date(t.diagram).getTime() : NaN,
      inquiry: t.inquiry ? new Date(t.inquiry).getTime() : NaN
    };
    if (Object.keys(ms).some(function (k) { return !Number.isFinite(ms[k]); })) {
      return ["请完整填写所有 5 个时间节点"];
    }
    if (ms.inspectStart < ms.incident) {
      errs.push("勘验开始时间不能早于案发时间（清单时间）");
    }
    if (ms.inspectEnd <= ms.inspectStart) {
      errs.push("勘验结束时间必须晚于勘验开始时间");
    }
    if (ms.diagram <= ms.inspectEnd) {
      errs.push("勘验图绘图时间必须晚于勘验结束时间");
    }
    if (ms.inquiry <= ms.diagram) {
      errs.push("询问笔录时间必须晚于勘验图绘图时间（且晚于勘验结束时间）");
    }
    return errs;
  }

  /**
   * 打开「赔补偿案件材料时间轴推算防错器」弹窗。
   * 只需输入案发时间，自动推算合规的清单/勘验起止/勘验图/询问笔录时间，并实时防错校验。
   * @param {string} [prefillIncidentText] - 可选传入事发时间文本尝试解析
   * @returns {void}
   */
  function openCaseTimelineModal(prefillIncidentText) {
    let baseDate = new Date();
    if (prefillIncidentText) {
      const m = String(prefillIncidentText).match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})[日\sT]*(\d{1,2})[:：时](\d{1,2})/);
      if (m) {
        const parsed = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
        if (!isNaN(parsed.getTime())) baseDate = parsed;
      }
    }

    function addMinutes(d, mins) {
      return new Date(d.getTime() + mins * 60000);
    }

    const body = document.createElement("div");
    body.className = "section-stack";

    const ruleTip = document.createElement("div");
    ruleTip.className = "card-note";
    ruleTip.style.margin = "0";
    ruleTip.textContent = "规范顺序：清单（案发时间） ≤ 勘验起止时间 < 勘验图绘图时间 < 询问笔录时间。修改案发时间可一键重算全部节点。";
    body.appendChild(ruleTip);

    const incIn = document.createElement("input");
    incIn.type = "datetime-local";
    incIn.className = "form-control";

    const sIn = document.createElement("input");
    sIn.type = "datetime-local";
    sIn.className = "form-control";

    const eIn = document.createElement("input");
    eIn.type = "datetime-local";
    eIn.className = "form-control";

    const diagIn = document.createElement("input");
    diagIn.type = "datetime-local";
    diagIn.className = "form-control";

    const inqIn = document.createElement("input");
    inqIn.type = "datetime-local";
    inqIn.className = "form-control";

    function fillFromIncident(d) {
      incIn.value = toDateTimeLocalVal(d);
      sIn.value = toDateTimeLocalVal(addMinutes(d, 15));
      eIn.value = toDateTimeLocalVal(addMinutes(d, 25));
      diagIn.value = toDateTimeLocalVal(addMinutes(d, 30));
      inqIn.value = toDateTimeLocalVal(addMinutes(d, 35));
    }
    fillFromIncident(baseDate);

    body.appendChild(App.UI.createFormGroup("1. 案发时间（即《赔补偿清单》时间）", incIn));
    const inspRow = document.createElement("div");
    inspRow.className = "form-row-2";
    inspRow.appendChild(App.UI.createFormGroup("2. 勘验开始时间（+15分）", sIn));
    inspRow.appendChild(App.UI.createFormGroup("3. 勘验结束时间（+25分）", eIn));
    body.appendChild(inspRow);

    const afterRow = document.createElement("div");
    afterRow.className = "form-row-2";
    afterRow.appendChild(App.UI.createFormGroup("4. 勘验图绘图时间（+30分）", diagIn));
    afterRow.appendChild(App.UI.createFormGroup("5. 询问笔录时间（+35分）", inqIn));
    body.appendChild(afterRow);

    const statusBox = document.createElement("div");
    body.appendChild(statusBox);

    const previewPre = document.createElement("pre");
    previewPre.className = "card";
    previewPre.style.padding = "10px 12px";
    previewPre.style.margin = "0";
    previewPre.style.fontSize = "13px";
    previewPre.style.whiteSpace = "pre-wrap";
    previewPre.style.fontFamily = "inherit";
    body.appendChild(previewPre);

    function buildTimelineText() {
      const startCn = formatCnCaseTime(sIn.value);
      const endDate = eIn.value ? new Date(eIn.value) : null;
      const endHm =
        endDate && !isNaN(endDate.getTime())
          ? String(endDate.getHours()).padStart(2, "0") + "时" + String(endDate.getMinutes()).padStart(2, "0") + "分"
          : "未设置";
      return [
        "【赔补偿案件材料规范时间表】",
        "案发时间 / 清单：" + formatCnCaseTime(incIn.value),
        "勘验时间：" + startCn + " 至 " + endHm,
        "勘验图绘图时间：" + formatCnCaseTime(diagIn.value),
        "询问笔录时间：" + formatCnCaseTime(inqIn.value)
      ].join("\n");
    }

    function refreshValidation() {
      const errs = validateCaseTimeline({
        incident: incIn.value,
        inspectStart: sIn.value,
        inspectEnd: eIn.value,
        diagram: diagIn.value,
        inquiry: inqIn.value
      });
      statusBox.textContent = "";
      if (errs.length === 0) {
        statusBox.className = "backup-status-ok";
        statusBox.textContent = "✓ 时间顺序完全符合中队规范，不会因时间倒置退件。";
      } else {
        statusBox.className = "alert-banner";
        statusBox.textContent = "⛔ 时间冲突：" + errs.join("；");
      }
      previewPre.textContent = buildTimelineText();
    }

    incIn.addEventListener("change", function () {
      const d = incIn.value ? new Date(incIn.value) : null;
      if (d && !isNaN(d.getTime())) {
        fillFromIncident(d);
      }
      refreshValidation();
    });
    [sIn, eIn, diagIn, inqIn].forEach(function (el) {
      el.addEventListener("change", refreshValidation);
      el.addEventListener("input", refreshValidation);
    });
    refreshValidation();

    const footer = document.createDocumentFragment();
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制规范时间表";
    copyBtn.addEventListener("click", function () {
      const errs = validateCaseTimeline({
        incident: incIn.value,
        inspectStart: sIn.value,
        inspectEnd: eIn.value,
        diagram: diagIn.value,
        inquiry: inqIn.value
      });
      if (errs.length > 0) {
        App.UI.showToast("时间顺序存在冲突，请先按红字提示修正", "error");
        return;
      }
      App.Utils.copyText(buildTimelineText()).then(function (ok) {
        App.UI.showToast(ok ? "已复制案件材料规范时间表" : "复制失败", ok ? "success" : "error");
      });
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";
    footer.appendChild(copyBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "案件材料时间轴推算器",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  /**
   * 打开「全字段汇总导出与勘验笔录」预览弹窗。
   * 包含：系统录入汇总 / 路产赔补偿明细 / 勘验笔录预览（可微调后复制），支持单项复制与一键全部复制。
   * @param {object} record - 规范化后的记录对象
   * @returns {void}
   */
  function openSummaryExportModal(record) {
    const sysText = _comp().buildSystemEntryText(record);
    const detailText = buildReportText(record);
    const customInsp = record && record.customInspectResultText ? String(record.customInspectResultText).trim() : "";
    const inspText = customInsp || buildInspectionRecordText(record);

    const body = document.createElement("div");
    body.className = "section-stack";

    function createCopyBlock(titleText, contentText, editable) {
      const card = document.createElement("div");
      card.className = "card";
      card.style.padding = "10px 12px";

      const head = document.createElement("div");
      head.className = "card-header";
      head.style.marginBottom = "6px";
      const h = document.createElement("h3");
      h.className = "card-title";
      h.style.fontSize = "14px";
      h.textContent = titleText;
      const copyOneBtn = document.createElement("button");
      copyOneBtn.type = "button";
      copyOneBtn.className = "btn btn-sm btn-secondary";
      copyOneBtn.textContent = "复制";
      head.appendChild(h);
      head.appendChild(copyOneBtn);
      card.appendChild(head);

      const area = document.createElement("textarea");
      area.className = "form-control";
      area.rows = editable ? 5 : 4;
      area.readOnly = !editable;
      area.value = contentText;
      area.style.fontSize = "13px";
      card.appendChild(area);

      copyOneBtn.addEventListener("click", function () {
        App.Utils.copyText(area.value).then(function (ok) {
          App.UI.showToast(ok ? "已复制：" + titleText : "复制失败", ok ? "success" : "error");
        });
      });

      body.appendChild(card);
      return area;
    }

    const sysArea = createCopyBlock("1. 系统录入汇总", sysText, false);
    const detailArea = createCopyBlock("2. 路产赔补偿明细", detailText, false);
    const inspArea = createCopyBlock("3. 勘验笔录预览（可微调）", inspText, true);

    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.gap = "8px";
    footer.style.width = "100%";

    const copyAllBtn = document.createElement("button");
    copyAllBtn.type = "button";
    copyAllBtn.className = "btn btn-primary";
    copyAllBtn.style.flex = "1";
    copyAllBtn.textContent = "一键全部复制";
    copyAllBtn.addEventListener("click", function () {
      const merged = [
        sysArea.value,
        "",
        detailArea.value,
        "",
        "【勘验笔录】",
        inspArea.value
      ].join("\n");
      App.Utils.copyText(merged).then(function (ok) {
        App.UI.showToast(ok ? "已复制全部汇总与勘验笔录" : "复制失败", ok ? "success" : "error");
      });
    });

    const timelineBtn = document.createElement("button");
    timelineBtn.type = "button";
    timelineBtn.className = "btn btn-secondary";
    timelineBtn.textContent = "案件时间轴";
    timelineBtn.addEventListener("click", function () {
      openCaseTimelineModal(record && (record.incidentTime || record.accidentTime || ""));
    });

    const exportDocBtn = document.createElement("button");
    exportDocBtn.type = "button";
    exportDocBtn.className = "btn btn-outline";
    exportDocBtn.textContent = "导出 7 份文书 (.zip)";
    exportDocBtn.addEventListener("click", function () {
      const mod = App.Modules && App.Modules["case-doc-export-modal"];
      if (mod && typeof mod.openCaseDocExportModal === "function") {
        mod.openCaseDocExportModal(record);
      } else {
        App.UI.showToast("文书导出弹窗尚未加载", "error");
      }
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";

    footer.appendChild(timelineBtn);
    footer.appendChild(exportDocBtn);
    footer.appendChild(copyAllBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "汇总导出与勘验笔录",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["compensation-timeline"] = {
    buildInspectionRecordText: buildInspectionRecordText,
    toDateTimeLocalVal: toDateTimeLocalVal,
    formatCnCaseTime: formatCnCaseTime,
    validateCaseTimeline: validateCaseTimeline,
    openCaseTimelineModal: openCaseTimelineModal,
    openSummaryExportModal: openSummaryExportModal
  };
})(window);
