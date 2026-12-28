(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const PRICING_MODES = [
    { key: "unit", label: "按数量/长度/处" },
    { key: "area", label: "按平方米（㎡）" },
    { key: "volume", label: "按立方米（m³）" }
  ];

  /**
   * 根据项目名称与单位智能推断默认计价方式：
   * - 单位或名称命中立方米/土方/混凝土/砂石/砌体/沟槽 -> volume（m³）
   * - 单位或名称命中平方米/路面/标线/绿化/草皮/墙面 -> area（㎡）
   * - 名称命中护栏/栏杆/隔离栅/标志牌 -> unit（常规）
   * @param {string} name - 项目名称
   * @param {string} [unit=""] - 单位文本
   * @returns {"unit"|"area"|"volume"|null} 推断的计价方式，未命中返回 null
   */
  function detectPricingType(name, unit) {
    const u = String(unit || "").trim();
    const n = String(name || "").trim();

    if (/m³|m3|立方/i.test(u)) {
      return "volume";
    }
    if (/㎡|m²|m2|平方/i.test(u)) {
      return "area";
    }
    if (/土方|混凝土|砂石|砌体|沟槽|浆砌|碎石|回填|砼/.test(n)) {
      return "volume";
    }
    if (/路面|标线|绿化|草皮|墙面|清洗|油污|沥青|护坡/.test(n)) {
      return "area";
    }
    if (/护栏|栏杆|隔离栅|标志牌|立柱|防眩板|防撞垫|轮廓标/.test(n)) {
      return "unit";
    }
    return null;
  }

  const DEFAULT_QUICK_SEARCH_TAGS = [
    "单面波形钢板",
    "防阻块",
    "立柱",
    "Gr-SB-2E",
    "水马",
    "预制块砌体"
  ];

  function loadCompQuickTags() {
    if (App.Storage && typeof App.Storage.loadCompQuickTags === "function") {
      return App.Storage.loadCompQuickTags();
    }
    return DEFAULT_QUICK_SEARCH_TAGS.slice();
  }

  function saveCompQuickTags(tags) {
    if (App.Storage && typeof App.Storage.saveCompQuickTags === "function") {
      return App.Storage.saveCompQuickTags(tags);
    }
    return false;
  }

  function openCompQuickTagsModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addRow = document.createElement("div");
    addRow.style.display = "flex";
    addRow.style.gap = "8px";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.placeholder = "输入关键词（如：轮廓标、防眩板、端头、沥青）";
    input.maxLength = 24;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.style.flexShrink = "0";
    addBtn.textContent = "添加";

    addRow.appendChild(input);
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    const listBox = document.createElement("div");
    listBox.style.display = "flex";
    listBox.style.flexWrap = "wrap";
    listBox.style.gap = "8px";
    body.appendChild(listBox);

    function notify() {
      renderTags();
      if (typeof onChanged === "function") {
        onChanged();
      }
    }

    function renderTags() {
      listBox.textContent = "";
      const tags = loadCompQuickTags();
      if (tags.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = "当前暂无快捷标签，请在上方添加或点击「恢复默认标签」。";
        listBox.appendChild(empty);
        return;
      }
      tags.forEach(function (tag) {
        const pill = document.createElement("span");
        pill.className = "chip-btn";
        pill.style.display = "inline-flex";
        pill.style.alignItems = "center";
        pill.style.gap = "6px";
        pill.style.cursor = "default";
        const label = document.createElement("span");
        label.textContent = tag;
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "删除标签";
        del.style.border = "none";
        del.style.background = "transparent";
        del.style.color = "inherit";
        del.style.cursor = "pointer";
        del.style.fontSize = "14px";
        del.style.lineHeight = "1";
        del.style.padding = "0 2px";
        del.addEventListener("click", function () {
          const next = loadCompQuickTags().filter(function (t) { return t !== tag; });
          saveCompQuickTags(next);
          notify();
        });
        pill.appendChild(label);
        pill.appendChild(del);
        listBox.appendChild(pill);
      });
    }

    function handleAdd() {
      const val = input.value.trim();
      if (!val) {
        return;
      }
      const cur = loadCompQuickTags();
      if (cur.indexOf(val) !== -1) {
        App.UI.showToast("该标签已存在", "info");
        input.value = "";
        return;
      }
      cur.push(val);
      saveCompQuickTags(cur);
      input.value = "";
      notify();
      App.UI.showToast("已添加快捷标签：" + val, "success");
    }

    addBtn.addEventListener("click", handleAdd);
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        handleAdd();
      }
    });

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn btn-sm btn-outline";
    resetBtn.textContent = "恢复默认标签";
    resetBtn.addEventListener("click", function () {
      saveCompQuickTags(DEFAULT_QUICK_SEARCH_TAGS.slice());
      notify();
      App.UI.showToast("已恢复 6 个默认高频标签", "success");
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";

    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.justifyContent = "space-between";
    footer.style.width = "100%";
    footer.style.gap = "8px";
    footer.appendChild(resetBtn);
    footer.appendChild(closeBtn);

    renderTags();
    const close = App.UI.openModal({
      title: "自定义快捷标签",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  function getDefaultDirections() {
    if (App.Utils && typeof App.Utils.getDirectionMapping === "function") {
      const dm = App.Utils.getDirectionMapping();
      if (dm && dm.descLabel && dm.ascLabel) {
        return [dm.descLabel, dm.ascLabel];
      }
    }
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      const cfg = App.Storage.loadSquadSettings();
      if (cfg && cfg.directions) {
        const d1 = String(cfg.directions.down || "广西方向").trim();
        const d2 = String(cfg.directions.up || "广州方向").trim();
        return [d1, d2];
      }
    }
    return ["广西方向", "广州方向"];
  }

  const POSTCODE_HINTS = [
    { code: "526200", label: "广东肇庆·四会市" },
    { code: "526000", label: "广东肇庆·端州区" },
    { code: "526100", label: "广东肇庆·高要区" },
    { code: "526300", label: "广东肇庆·广宁县" },
    { code: "526400", label: "广东肇庆·怀集县" },
    { code: "528100", label: "广东佛山·三水区" },
    { code: "528000", label: "广东佛山·禅城区" },
    { code: "510000", label: "广东广州" },
    { code: "510800", label: "广东广州·花都区" },
    { code: "542800", label: "广西贺州" }
  ];

  function ensureDraftCaseId() {
    if (!draft.caseId) {
      draft.caseId = draft.editingId || App.Utils.generateId("comp");
    }
    return draft.caseId;
  }

  function openImageLightbox(imgUrl, titleText) {
    if (!imgUrl) {
      return;
    }
    const body = document.createElement("div");
    body.style.textAlign = "center";
    const img = document.createElement("img");
    img.src = imgUrl;
    img.alt = titleText || "证件照片";
    img.style.maxWidth = "100%";
    img.style.maxHeight = "72vh";
    img.style.borderRadius = "8px";
    img.style.objectFit = "contain";
    body.appendChild(img);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";
    const close = App.UI.openModal({
      title: titleText || "证件照片预览",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);
  }

  function createDocThumbGrid(docIds, categoryLabel, onDelete) {
    const grid = document.createElement("div");
    grid.style.display = "flex";
    grid.style.flexWrap = "wrap";
    grid.style.gap = "8px";
    grid.style.marginTop = "6px";

    (docIds || []).forEach(function (docId, idx) {
      const box = document.createElement("div");
      box.style.position = "relative";
      box.style.width = "76px";
      box.style.height = "76px";
      box.style.borderRadius = "8px";
      box.style.overflow = "hidden";
      box.style.border = "1px solid var(--border-color)";
      box.style.background = "var(--bg-subtle, rgba(148,163,184,0.12))";

      const img = document.createElement("img");
      img.alt = categoryLabel + (idx + 1);
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "cover";
      img.style.cursor = "pointer";
      box.appendChild(img);

      if (App.ImageStore && typeof App.ImageStore.getCaseDocUrl === "function") {
        App.ImageStore.getCaseDocUrl(docId).then(function (url) {
          if (url) {
            img.src = url;
            img.addEventListener("click", function () {
              openImageLightbox(url, categoryLabel + " #" + (idx + 1));
            });
          }
        });
      }

      if (typeof onDelete === "function") {
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "删除该照片";
        del.style.position = "absolute";
        del.style.top = "2px";
        del.style.right = "2px";
        del.style.width = "20px";
        del.style.height = "20px";
        del.style.border = "none";
        del.style.borderRadius = "50%";
        del.style.background = "rgba(15, 23, 42, 0.72)";
        del.style.color = "#FFFFFF";
        del.style.fontSize = "13px";
        del.style.lineHeight = "20px";
        del.style.padding = "0";
        del.style.cursor = "pointer";
        del.addEventListener("click", function (ev) {
          ev.stopPropagation();
          onDelete(docId);
        });
        box.appendChild(del);
      }

      grid.appendChild(box);
    });
    return grid;
  }

  const ACCIDENT_CAUSES = [
    "安全距离不足",
    "车辆爆胎",
    "超速行驶",
    "机械故障或失控",
    "疲劳或酒后驾驶",
    "驾驶不当",
    "超限或装载不当",
    "紧急避让",
    "行人",
    "其他"
  ];

  const LANE_OPTIONS = [
    "第一车道",
    "第二车道",
    "第三车道",
    "第四车道",
    "应急车道",
    "紧急停车带",
    "收费站车道"
  ];

  /**
   * 将日期 (YYYY-MM-DD) 与时间 (HH:mm) 拼成中文事发时间，如 2026年12月26日16时35分。
   * 兼容旧版直接存储完整中文文本的 incidentTime。
   * @param {string} dateStr - 日期字符串 YYYY-MM-DD
   * @param {string} hhmm - 时间字符串 HH:mm
   * @param {string} legacyText - 旧版文本
   * @returns {string}
   */
  function formatIncidentTimeCN(dateStr, hhmm, legacyText) {
    const t = String(hhmm || "").trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (m) {
      const d = String(dateStr || "").trim();
      const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
      const timePart = m[1].padStart(2, "0") + "时" + m[2] + "分";
      if (dm) {
        return dm[1] + "年" + dm[2] + "月" + dm[3] + "日" + timePart;
      }
      return timePart;
    }
    return String(legacyText || "").trim();
  }

  /**
   * 创建赔补偿计算草稿（含可选案件基础信息、当事人与证件管理字段）。
   * @returns {object} 草稿对象
   */
  function createDraft() {
    const dirs = getDefaultDirections();
    return {
      caseId: "",
      editingId: null,
      editingShiftDate: "",
      editingShiftKey: "",
      plateNo: "",
      direction: dirs[0] || "广西方向",
      stake: "",
      note: "",
      partyName: "",
      partyIdNo: "",
      partyGender: "",
      partyAge: "",
      partyAddress: "",
      partyPhone: "",
      ownerSameAsParty: false,
      ownerName: "",
      vehicleLocation: "",
      ownerAddress: "",
      postcode: "",
      idDocIds: [],
      licenseDocIds: [],
      vehicleSceneStatus: "onSite",
      incidentDate: "",
      incidentTimeHHmm: "",
      incidentTime: "",
      vehicleType: "",
      accidentCause: "",
      selectedLanes: [],
      vehicleScenePos: "",
      damageDesc: "",
      items: []
    };
  }

  /**
   * 格式化 {损坏清单}（例如：项目名(2.5m×1.2m)3.00㎡、项目名2根）。
   * @param {Array<object>} items - 规范化明细数组
   * @returns {string}
   */
  function buildDamageListText(items) {
    return (items || [])
      .filter(function (it) {
        return it && String(it.name || "").trim();
      })
      .map(function (it) {
        const name = String(it.name || "").trim();
        const unit = String(it.unit || "").trim();
        if (it.pricingType === "area") {
          return (
            name +
            "(" +
            formatDimension(it.length) +
            "m×" +
            formatDimension(it.width) +
            "m)" +
            App.Utils.formatMoney(it.quantity) +
            "㎡"
          );
        }
        if (it.pricingType === "volume") {
          return (
            name +
            "(" +
            formatDimension(it.length) +
            "m×" +
            formatDimension(it.width) +
            "m×" +
            formatDimension(it.height) +
            "m)" +
            App.Utils.formatMoney(it.quantity) +
            "m³"
          );
        }
        return name + String(it.quantity) + unit;
      })
      .join("、");
  }

  /**
   * 生成业务系统录入汇总纯文本（方便照着填业务系统）。
   * @param {object} record - 计算记录或草稿快照
   * @returns {string}
   */
  function buildSystemEntryText(record) {
    const r = record || {};
    const lines = ["【系统录入汇总】"];
    lines.push("姓名：" + (r.partyName || ""));
    lines.push("性别：" + (r.partyGender || ""));
    lines.push("年龄：" + (r.partyAge || ""));
    lines.push("身份证号：" + (r.partyIdNo || ""));
    lines.push("电话：" + (r.partyPhone || ""));
    lines.push("地址：" + (r.partyAddress || ""));
    lines.push("邮编：" + (r.postcode || ""));
    lines.push("车牌号码：" + (r.plateNo || ""));
    lines.push("车辆所有人（车主）：" + (r.ownerName || ""));
    lines.push("车辆所在地：" + (r.vehicleLocation || ""));
    lines.push("车主地址：" + (r.ownerAddress || ""));
    lines.push("方向与桩号：" + (r.direction || "") + (r.stake || ""));
    if (r.note) {
      lines.push("备注：" + r.note);
    }
    return lines.join("\n");
  }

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
    const damageList = buildDamageListText(r.items || []) || "（暂无损坏清单）";
    const damageDesc = String(r.damageDesc || "").trim() || tpls.defaultDamageDesc || defTpl.defaultDamageDesc;
    const ctxDate = getTargetShiftContext().date;
    const formattedIncTime = formatIncidentTimeCN(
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
    const sysText = buildSystemEntryText(record);
    const detailText = buildReportText(record);
    const inspText = buildInspectionRecordText(record);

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

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";

    footer.appendChild(timelineBtn);
    footer.appendChild(copyAllBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "汇总导出与勘验笔录",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  let draft = createDraft();
  let stdDocFilter = "all";
  let stdCategoryFilter = "全部";
  let stdKeyword = "";

  /**
   * 格式化长/宽/高数字（消除浮点尾数）。
   * @param {number} num - 数值
   * @returns {string} 易读数值串
   */
  function formatDimension(num) {
    return String(App.Utils.roundMoney(Math.max(0, Number(num) || 0)));
  }

  /**
   * 格式化面积计算公式（例如：2.5m × 1.2m = 3.00㎡）。
   * @param {number} length - 长（米）
   * @param {number} width - 宽（米）
   * @param {number} area - 面积（平方米）
   * @returns {string} 公式文案
   */
  function formatAreaFormula(length, width, area) {
    return formatDimension(length) + "m × " + formatDimension(width) + "m = " + App.Utils.formatMoney(area) + "㎡";
  }

  /**
   * 格式化体积计算公式（例如：2.0m × 1.0m × 0.5m = 1.00m³）。
   * @param {number} length - 长（米）
   * @param {number} width - 宽（米）
   * @param {number} height - 高/厚（米）
   * @param {number} volume - 体积（立方米）
   * @returns {string} 公式文案
   */
  function formatVolumeFormula(length, width, height, volume) {
    return (
      formatDimension(length) +
      "m × " +
      formatDimension(width) +
      "m × " +
      formatDimension(height) +
      "m = " +
      App.Utils.formatMoney(volume) +
      "m³"
    );
  }

  /**
   * 计算全部明细行的精确小计与总赔偿金额（支持常规数量、平方米长×宽、立方米长×宽×高）。
   * @param {Array<object>} items - 明细行数组
   * @returns {{normalizedItems: Array<object>, total: number}} 规范化明细与总计
   */
  function calculateTotals(items) {
    let total = 0;
    const normalizedItems = (items || []).map(function (row) {
      const price = Math.max(0, Number(row.unitPrice) || 0);
      const pricingType =
        row.pricingType === "area" ? "area" : row.pricingType === "volume" ? "volume" : "unit";
      let length = 0;
      let width = 0;
      let height = 0;
      let qty = 0;

      if (pricingType === "area") {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        qty = App.Utils.roundMoney(length * width);
      } else if (pricingType === "volume") {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        height = Math.max(0, Number(row.height) || 0);
        qty = App.Utils.roundMoney(length * width * height);
      } else {
        qty = Math.max(0, Number(row.quantity) || 0);
      }

      const subtotal = App.Utils.roundMoney(price * qty);
      total = App.Utils.roundMoney(total + subtotal);
      return {
        name: String(row.name || "").trim(),
        unit: pricingType === "area" ? "㎡" : pricingType === "volume" ? "m³" : String(row.unit || "").trim(),
        pricingType: pricingType,
        length: pricingType === "unit" ? 0 : App.Utils.roundMoney(length),
        width: pricingType === "unit" ? 0 : App.Utils.roundMoney(width),
        height: pricingType === "volume" ? App.Utils.roundMoney(height) : 0,
        unitPrice: App.Utils.roundMoney(price),
        quantity: qty,
        subtotal: subtotal
      };
    });
    return { normalizedItems: normalizedItems, total: total };
  }

  /**
   * 从官方标准条目添加一行到计算清单，自动按单位和项目名称匹配默认计价方式。
   * @param {object} stdItem - 标准库条目
   * @returns {void}
   */
  /**
   * 查找标准项目在当前计算清单 draft.items 中的索引（优先按 docId+stdCode 匹配，其次按名称+单位匹配）。
   * @param {object} stdItem - 标准库条目
   * @returns {number} 索引，未找到返回 -1
   */
  function findDraftItemIndexByStd(stdItem) {
    if (!stdItem) {
      return -1;
    }
    const items = draft.items || [];
    for (let i = 0; i < items.length; i += 1) {
      const row = items[i];
      if (!row) continue;
      if (row.stdCode && stdItem.code && row.stdCode === stdItem.code && row.docId === stdItem.docId) {
        return i;
      }
      if (row.name === stdItem.name && String(row.unit || "") === String(stdItem.unit || "")) {
        return i;
      }
    }
    return -1;
  }

  /**
   * 为标准收费项目生成唯一稳定 DOM 锚点键（用于添加/移出时锁定视口位置不跳动）。
   * @param {object} item - 标准库条目
   * @returns {string} 唯一键
   */
  function getStdCardKey(item) {
    if (!item) return "";
    return [item.docId || "", item.code || "", item.name || ""].join("::");
  }

  /**
   * 重渲染当前页并通过 getBoundingClientRect() 前后差值补偿滚动位置，确保当前卡片稳稳停在屏幕原位。
   * @param {string} cardKey - 目标卡片锚点键
   * @param {HTMLElement | null} cardEl - 重渲染前的卡片 DOM
   * @returns {void}
   */
  function rerenderPreservingCardAnchor(cardKey, cardEl) {
    const oldTop =
      cardEl && typeof cardEl.getBoundingClientRect === "function"
        ? cardEl.getBoundingClientRect().top
        : null;
    const oldScrollY =
      typeof global.scrollY === "number"
        ? global.scrollY
        : (global.document && global.document.documentElement && global.document.documentElement.scrollTop) || 0;

    App.renderCurrentTab();

    const restore = function () {
      if (!global.document || !cardKey) {
        return;
      }
      const escapedKey = cardKey.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const newCard = global.document.querySelector('[data-std-card-key="' + escapedKey + '"]');
      if (newCard && typeof newCard.getBoundingClientRect === "function" && oldTop !== null) {
        const delta = newCard.getBoundingClientRect().top - oldTop;
        if (Math.abs(delta) > 1 && typeof global.scrollBy === "function") {
          global.scrollBy(0, delta);
        }
        return;
      }
      if (typeof global.scrollTo === "function" && oldScrollY > 0) {
        global.scrollTo(0, oldScrollY);
      }
    };

    if (typeof global.requestAnimationFrame === "function") {
      global.requestAnimationFrame(restore);
    } else {
      restore();
    }
  }

  function addStandardItem(stdItem) {
    const detected = detectPricingType(stdItem.name, stdItem.unit) || "unit";
    draft.items.push({
      stdCode: stdItem.code || "",
      docId: stdItem.docId || "",
      name: stdItem.name,
      unit: stdItem.unit || "",
      pricingType: detected,
      modeLocked: false,
      unitPrice: stdItem.price !== null && stdItem.price !== undefined ? String(stdItem.price) : "",
      quantity: "1",
      length: "1",
      width: "1",
      height: "1"
    });
  }

  /**
   * 生成单条明细的公式化描述文案（供复制明细与历史记录复用）。
   * @param {object} item - 规范化明细行
   * @returns {string} 明细表达式
   */
  function formatLineDetail(item) {
    if (item.pricingType === "area") {
      return (
        "¥" +
        App.Utils.formatMoney(item.unitPrice) +
        " × (" +
        formatAreaFormula(item.length, item.width, item.quantity) +
        ") = ¥" +
        App.Utils.formatMoney(item.subtotal)
      );
    }
    if (item.pricingType === "volume") {
      return (
        "¥" +
        App.Utils.formatMoney(item.unitPrice) +
        " × (" +
        formatVolumeFormula(item.length, item.width, item.height, item.quantity) +
        ") = ¥" +
        App.Utils.formatMoney(item.subtotal)
      );
    }
    const unitSuffix = item.unit ? " " + item.unit : "";
    return (
      "¥" +
      App.Utils.formatMoney(item.unitPrice) +
      " × " +
      item.quantity +
      unitSuffix +
      " = ¥" +
      App.Utils.formatMoney(item.subtotal)
    );
  }

  /**
   * 生成可直接发给当事人/工作群的规整赔补偿明细文本。
   * @param {{items: Array<object>, totalAmount: number, plateNo?: string, direction?: string, stake?: string, note?: string}} record - 计算记录
   * @returns {string} 规整纯文本
   */
  function buildReportText(record) {
    const lines = ["【路产损害赔补偿明细】"];
    const plate = String(record.plateNo || "").trim();
    const locParts = [];
    if (record.stake) {
      locParts.push(String(record.direction || "").trim() + String(record.stake || "").trim());
    } else if (record.direction && plate) {
      // 未填桩号时不单独拼出无意义的方向
    }
    const metaParts = [];
    if (plate) {
      metaParts.push("车牌：" + plate);
    }
    if (locParts.length > 0) {
      metaParts.push("位置：" + locParts.join(""));
    }
    if (metaParts.length > 0) {
      lines.push(metaParts.join(" | "));
    }
    if (record.note && String(record.note).trim()) {
      lines.push("备注：" + String(record.note).trim());
    }
    lines.push("");
    (record.items || []).forEach(function (item) {
      const name = item.name || "未命名项目";
      const unit = item.unit || "";
      const qtyStr = String(item.quantity);
      const subStr = App.Utils.formatMoney(item.subtotal);
      lines.push(name + " × " + qtyStr + unit + " = ¥" + subStr);
    });
    lines.push("");
    lines.push("合计赔偿金额：¥" + App.Utils.formatMoney(record.totalAmount));
    return lines.join("\n");
  }

  /**
   * 记忆用户手动录入过的“项目名称 + 单价”，便于下次手动添加行时快速联想。
   * @param {Array<{name: string, unitPrice: number}>} validItems - 有效明细行
   * @returns {void}
   */
  function rememberPrices(validItems) {
    const data = App.getData();
    const map = new Map();
    (data.priceMemory || []).forEach(function (entry) {
      if (entry && entry.name) {
        map.set(entry.name, entry);
      }
    });
    const now = Date.now();
    validItems.forEach(function (item) {
      if (item.name && item.unitPrice > 0) {
        map.set(item.name, {
          name: item.name,
          unitPrice: item.unitPrice,
          updatedAt: now
        });
      }
    });
    data.priceMemory = Array.from(map.values()).sort(function (a, b) {
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }

  /**
   * 根据项目名称查找历史记忆单价。
   * @param {string} name - 项目名称
   * @returns {number | null} 匹配单价
   */
  function findRememberedPrice(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      return null;
    }
    const list = App.getData().priceMemory || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].name === trimmed) {
        return list[i].unitPrice;
      }
    }
    return null;
  }

  /**
   * 获取当前归属班次上下文（用于将赔补偿自动计入当班路产赔偿统计）。
   * @returns {{date: string, shiftKey: string}} 归属日期与班次键
   */
  function getTargetShiftContext() {
    const shiftMod = App.Modules && App.Modules["shift-stats"];
    if (shiftMod && typeof shiftMod.getCurrentShiftContext === "function") {
      return shiftMod.getCurrentShiftContext();
    }
    const hour = new Date().getHours();
    return {
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: hour >= 8 && hour < 16 ? "morning" : hour >= 16 ? "middle" : "night"
    };
  }

  /**
   * 渲染极简赔补偿计算视图（内置于“当班情况”子 Tab 中）：
   * 支持常规、平方米（㎡）、立方米（m³）三种计价方式与关键词自动切换，保存/删除自动联动当班路产赔偿。
   * @param {HTMLElement} container - 挂载容器
   * @returns {void}
   */
  function render(container) {
    const data = App.getData();
    const stdLib = App.CompensationStandards;
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const datalistId = "price-memory-datalist";
    const datalist = document.createElement("datalist");
    datalist.id = datalistId;
    (data.priceMemory || []).forEach(function (entry) {
      const opt = document.createElement("option");
      opt.value = entry.name;
      opt.label = "上次单价：" + App.Utils.formatMoney(entry.unitPrice) + " 元";
      datalist.appendChild(opt);
    });
    wrap.appendChild(datalist);

    // ==================== 1. 当前计算清单与总金额卡片 ====================
    const calcCard = document.createElement("section");
    calcCard.className = "card";

    const calcHead = document.createElement("div");
    calcHead.className = "card-header";
    const calcTitle = document.createElement("h2");
    calcTitle.className = "card-title";
    calcTitle.textContent = draft.editingId ? "编辑计算清单" : "当前计算清单（" + draft.items.length + " 项）";
    calcHead.appendChild(calcTitle);

    const headBtns = document.createElement("div");
    headBtns.className = "badge-row";

    const savedCount = (data.compensations || []).length;
    const savedListBtn = document.createElement("button");
    savedListBtn.type = "button";
    savedListBtn.className = "btn btn-sm btn-outline";
    savedListBtn.textContent = "已存记录（" + savedCount + "）";
    savedListBtn.addEventListener("click", function () {
      openSavedRecordsModal();
    });
    headBtns.appendChild(savedListBtn);

    const timelineQuickBtn = document.createElement("button");
    timelineQuickBtn.type = "button";
    timelineQuickBtn.className = "btn btn-sm btn-outline";
    timelineQuickBtn.textContent = "案件时间轴";
    timelineQuickBtn.addEventListener("click", function () {
      openCaseTimelineModal(draft && (draft.incidentTime || ""));
    });
    headBtns.appendChild(timelineQuickBtn);

    const manualAddBtn = document.createElement("button");
    manualAddBtn.type = "button";
    manualAddBtn.className = "btn btn-sm btn-secondary";
    manualAddBtn.textContent = "+ 手动添加行";
    manualAddBtn.addEventListener("click", function () {
      draft.items.push({
        name: "",
        unit: "",
        pricingType: "unit",
        modeLocked: false,
        unitPrice: "",
        quantity: "1",
        length: "1",
        width: "1",
        height: "1"
      });
      App.renderCurrentTab();
    });
    headBtns.appendChild(manualAddBtn);

    if (draft.items.length > 0 || draft.editingId) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-sm btn-outline";
      clearBtn.textContent = draft.editingId ? "取消编辑" : "清空";
      clearBtn.addEventListener("click", function () {
        draft = createDraft();
        App.renderCurrentTab();
      });
      headBtns.appendChild(clearBtn);
    }
    calcHead.appendChild(headBtns);
    calcCard.appendChild(calcHead);

    const totalValueEl = document.createElement("span");
    totalValueEl.className = "total-bar-value";

    function updateTotalDisplay() {
      const calc = calculateTotals(draft.items);
      totalValueEl.textContent = "¥ " + App.Utils.formatMoney(calc.total);
    }

    if (draft.items.length === 0) {
      const emptyTip = document.createElement("p");
      emptyTip.className = "text-muted";
      emptyTip.style.margin = "0 0 8px";
      emptyTip.textContent = "清单为空，请在下方搜索收费项目点击“+ 添加”，或点右上角手动添加项目行。";
      calcCard.appendChild(emptyTip);
    } else {
      draft.items.forEach(function (row, idx) {
        if (!row.pricingType) {
          row.pricingType = "unit";
        }
        const lineCard = document.createElement("div");
        lineCard.className = "line-item-card";
        lineCard.style.padding = "10px 12px";
        lineCard.style.display = "flex";
        lineCard.style.flexDirection = "column";
        lineCard.style.gap = "8px";

        const dynamicFieldsBox = document.createElement("div");
        const subtotalEl = document.createElement("span");
        subtotalEl.style.fontWeight = "700";
        subtotalEl.style.fontSize = "14px";
        subtotalEl.style.color = "var(--primary, #1D4ED8)";
        subtotalEl.style.whiteSpace = "nowrap";
        subtotalEl.style.flexShrink = "0";

        // 第 1 行：#序号 + 项目名称 + 计价方式下拉 + 移除按钮
        const row1 = document.createElement("div");
        row1.style.display = "flex";
        row1.style.alignItems = "center";
        row1.style.gap = "6px";

        const idxBadge = document.createElement("span");
        idxBadge.className = "text-muted";
        idxBadge.style.fontWeight = "700";
        idxBadge.style.fontSize = "12px";
        idxBadge.style.flexShrink = "0";
        idxBadge.textContent = "#" + (idx + 1);

        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.className = "form-control";
        nameInput.setAttribute("list", datalistId);
        nameInput.placeholder = "项目名称";
        nameInput.value = row.name;
        nameInput.style.flex = "1";
        nameInput.style.minWidth = "96px";
        nameInput.style.padding = "6px 8px";
        nameInput.style.height = "34px";
        nameInput.style.fontSize = "13px";

        const modeSelect = document.createElement("select");
        modeSelect.className = "form-control";
        modeSelect.style.width = "64px";
        modeSelect.style.flexShrink = "0";
        modeSelect.style.padding = "4px 4px";
        modeSelect.style.height = "34px";
        modeSelect.style.fontSize = "12px";
        [
          { key: "unit", label: "数量" },
          { key: "area", label: "㎡" },
          { key: "volume", label: "m³" }
        ].forEach(function (opt) {
          const o = document.createElement("option");
          o.value = opt.key;
          o.textContent = opt.label;
          modeSelect.appendChild(o);
        });
        modeSelect.value = row.pricingType;

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn btn-sm btn-danger-outline";
        removeBtn.textContent = "移除";
        removeBtn.style.flexShrink = "0";
        removeBtn.style.padding = "4px 8px";
        removeBtn.addEventListener("click", function () {
          draft.items.splice(idx, 1);
          App.renderCurrentTab();
        });

        row1.appendChild(idxBadge);
        row1.appendChild(nameInput);
        row1.appendChild(modeSelect);
        row1.appendChild(removeBtn);
        lineCard.appendChild(row1);

        function renderDynamicInputs() {
          dynamicFieldsBox.textContent = "";
          modeSelect.value = row.pricingType;
          const mode = row.pricingType;

          const row2 = document.createElement("div");
          row2.style.display = "flex";
          row2.style.alignItems = "center";
          row2.style.gap = "6px";
          row2.style.flexWrap = "nowrap";

          const priceInput = document.createElement("input");
          priceInput.type = "number";
          priceInput.inputMode = "decimal";
          priceInput.min = "0";
          priceInput.step = "0.01";
          priceInput.className = "form-control";
          priceInput.placeholder = mode === "area" ? "元/㎡" : mode === "volume" ? "元/m³" : "单价";
          priceInput.value = row.unitPrice;
          priceInput.style.flex = "1";
          priceInput.style.minWidth = "60px";
          priceInput.style.padding = "5px 6px";
          priceInput.style.height = "32px";
          priceInput.style.fontSize = "13px";

          let formulaEl = null;

          function refreshLineSubtotal() {
            const p = Math.max(0, Number(row.unitPrice) || 0);
            if (mode === "area") {
              const len = Math.max(0, Number(row.length) || 0);
              const wid = Math.max(0, Number(row.width) || 0);
              const area = App.Utils.roundMoney(len * wid);
              const sub = App.Utils.roundMoney(p * area);
              if (formulaEl) {
                formulaEl.textContent = formatAreaFormula(len, wid, area);
              }
              subtotalEl.textContent = "¥" + App.Utils.formatMoney(sub);
            } else if (mode === "volume") {
              const len = Math.max(0, Number(row.length) || 0);
              const wid = Math.max(0, Number(row.width) || 0);
              const hei = Math.max(0, Number(row.height) || 0);
              const vol = App.Utils.roundMoney(len * wid * hei);
              const sub = App.Utils.roundMoney(p * vol);
              if (formulaEl) {
                formulaEl.textContent = formatVolumeFormula(len, wid, hei, vol);
              }
              subtotalEl.textContent = "¥" + App.Utils.formatMoney(sub);
            } else {
              const q = Math.max(0, Number(row.quantity) || 0);
              const sub = App.Utils.roundMoney(p * q);
              subtotalEl.textContent = "¥" + App.Utils.formatMoney(sub);
            }
            updateTotalDisplay();
          }

          priceInput.addEventListener("input", function () {
            row.unitPrice = priceInput.value;
            refreshLineSubtotal();
          });

          function makeMiniNum(val, ph, onInput) {
            const inp = document.createElement("input");
            inp.type = "number";
            inp.inputMode = "decimal";
            inp.min = "0";
            inp.step = "any";
            inp.className = "form-control";
            inp.placeholder = ph;
            inp.value = val !== undefined ? val : "1";
            inp.style.flex = "1";
            inp.style.minWidth = "46px";
            inp.style.padding = "5px 6px";
            inp.style.height = "32px";
            inp.style.fontSize = "13px";
            inp.style.textAlign = "center";
            inp.addEventListener("input", function () {
              onInput(inp.value);
              refreshLineSubtotal();
            });
            return inp;
          }

          row2.appendChild(priceInput);

          if (mode === "area") {
            const sep = document.createElement("span");
            sep.className = "text-muted";
            sep.textContent = "×";
            row2.appendChild(makeMiniNum(row.length, "长", function (v) { row.length = v; }));
            row2.appendChild(sep);
            row2.appendChild(makeMiniNum(row.width, "宽", function (v) { row.width = v; }));
            row2.appendChild(subtotalEl);
            dynamicFieldsBox.appendChild(row2);
            formulaEl = document.createElement("div");
            formulaEl.className = "text-muted";
            formulaEl.style.fontSize = "11px";
            formulaEl.style.marginTop = "2px";
            dynamicFieldsBox.appendChild(formulaEl);
          } else if (mode === "volume") {
            const sep1 = document.createElement("span"); sep1.className = "text-muted"; sep1.textContent = "×";
            const sep2 = document.createElement("span"); sep2.className = "text-muted"; sep2.textContent = "×";
            row2.appendChild(makeMiniNum(row.length, "长", function (v) { row.length = v; }));
            row2.appendChild(sep1);
            row2.appendChild(makeMiniNum(row.width, "宽", function (v) { row.width = v; }));
            row2.appendChild(sep2);
            row2.appendChild(makeMiniNum(row.height, "高", function (v) { row.height = v; }));
            row2.appendChild(subtotalEl);
            dynamicFieldsBox.appendChild(row2);
            formulaEl = document.createElement("div");
            formulaEl.className = "text-muted";
            formulaEl.style.fontSize = "11px";
            formulaEl.style.marginTop = "2px";
            dynamicFieldsBox.appendChild(formulaEl);
          } else {
            const sep = document.createElement("span");
            sep.className = "text-muted";
            sep.textContent = "×";
            row2.appendChild(sep);
            row2.appendChild(makeMiniNum(row.quantity, row.unit || "数量", function (v) { row.quantity = v; }));
            row2.appendChild(subtotalEl);
            dynamicFieldsBox.appendChild(row2);
          }

          refreshLineSubtotal();
          return priceInput;
        }

        modeSelect.addEventListener("change", function () {
          row.modeLocked = true;
          row.pricingType = modeSelect.value;
          if (row.pricingType === "area" || row.pricingType === "volume") {
            if (row.length === undefined || row.length === "") row.length = "1";
            if (row.width === undefined || row.width === "") row.width = "1";
          }
          if (row.pricingType === "volume" && (row.height === undefined || row.height === "")) {
            row.height = "1";
          }
          renderDynamicInputs();
        });

        let currentPriceInput = null;
        nameInput.addEventListener("input", function () {
          row.name = nameInput.value;
          if (!row.modeLocked) {
            const guessed = detectPricingType(row.name, row.unit);
            if (guessed && guessed !== row.pricingType) {
              row.pricingType = guessed;
              currentPriceInput = renderDynamicInputs();
            }
          }
          const remembered = findRememberedPrice(row.name);
          if (remembered !== null && (row.unitPrice === "" || Number(row.unitPrice) === 0)) {
            row.unitPrice = String(remembered);
            if (currentPriceInput) {
              currentPriceInput.value = String(remembered);
              currentPriceInput.dispatchEvent(new Event("input"));
            }
          }
        });

        lineCard.appendChild(dynamicFieldsBox);
        currentPriceInput = renderDynamicInputs();
        calcCard.appendChild(lineCard);
      });
    }

    // 案件基础信息输入区（均为选填，不卡流程）
    const caseInfoBox = document.createElement("div");
    caseInfoBox.className = "section-stack";
    caseInfoBox.style.marginTop = "10px";
    caseInfoBox.style.marginBottom = "10px";
    caseInfoBox.style.padding = "10px";
    caseInfoBox.style.borderRadius = "10px";
    caseInfoBox.style.background = "var(--bg-subtle, rgba(29, 78, 216, 0.04))";
    caseInfoBox.style.border = "1px solid var(--border-color)";

    const caseRow1 = document.createElement("div");
    caseRow1.className = "form-row-2";

    const plateInput = document.createElement("input");
    plateInput.type = "text";
    plateInput.className = "form-control";
    plateInput.placeholder = "车牌号（选填，如粤EA12345）";
    plateInput.value = draft.plateNo || "";
    plateInput.addEventListener("input", function () {
      draft.plateNo = plateInput.value.trim();
    });

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "桩号（选填，如K2680+300）";
    stakeInput.value = draft.stake || "";
    stakeInput.addEventListener("input", function () {
      draft.stake = stakeInput.value.trim();
    });

    caseRow1.appendChild(App.UI.createFormGroup("车牌号", plateInput));
    caseRow1.appendChild(App.UI.createFormGroup("桩号", stakeInput));
    caseInfoBox.appendChild(caseRow1);

    const caseRow2 = document.createElement("div");
    caseRow2.className = "form-row-2";

    const dirSelect = document.createElement("select");
    dirSelect.className = "form-control";
    getDefaultDirections().forEach(function (d) {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      dirSelect.appendChild(opt);
    });
    if (draft.direction && Array.from(dirSelect.options).some(function (o) { return o.value === draft.direction; })) {
      dirSelect.value = draft.direction;
    } else {
      draft.direction = dirSelect.value;
    }
    dirSelect.addEventListener("change", function () {
      draft.direction = dirSelect.value;
    });

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "如当事人电话 / 保险公司信息";
    noteInput.value = draft.note || "";
    noteInput.addEventListener("input", function () {
      draft.note = noteInput.value;
    });

    caseRow2.appendChild(App.UI.createFormGroup("方向", dirSelect));
    caseRow2.appendChild(App.UI.createFormGroup("案件备注（选填）", noteInput));
    caseInfoBox.appendChild(caseRow2);

    // 可折叠：当事人与证件管理（对齐业务系统字段 + 本地 IndexedDB 证件存档 + 可选本地 OCR）
    const partyDetails = document.createElement("details");
    partyDetails.className = "issue-collapse-filter";
    partyDetails.style.marginTop = "6px";
    const hasPartyFilled = Boolean(
      draft.partyName ||
        draft.partyIdNo ||
        draft.partyPhone ||
        draft.ownerName ||
        (draft.idDocIds && draft.idDocIds.length) ||
        (draft.licenseDocIds && draft.licenseDocIds.length)
    );
    partyDetails.open = hasPartyFilled;

    const partySummary = document.createElement("summary");
    const docTotalCount = (draft.idDocIds ? draft.idDocIds.length : 0) + (draft.licenseDocIds ? draft.licenseDocIds.length : 0);
    partySummary.textContent =
      "当事人与证件管理（选填" + (docTotalCount > 0 ? " · 已存 " + docTotalCount + " 张证件照" : "") + "）";
    partyDetails.appendChild(partySummary);

    const partyStack = document.createElement("div");
    partyStack.className = "section-stack";
    partyStack.style.marginTop = "8px";

    // 邮编快捷提示 datalist
    const postcodeListId = "comp-postcode-datalist";
    const postcodeDatalist = document.createElement("datalist");
    postcodeDatalist.id = postcodeListId;
    POSTCODE_HINTS.forEach(function (ph) {
      const opt = document.createElement("option");
      opt.value = ph.code;
      opt.label = ph.label;
      postcodeDatalist.appendChild(opt);
    });
    partyStack.appendChild(postcodeDatalist);

    // 当事人信息标题
    const partySecTitle = document.createElement("div");
    partySecTitle.className = "text-muted";
    partySecTitle.style.fontWeight = "700";
    partySecTitle.style.fontSize = "12px";
    partySecTitle.textContent = "当事人信息";
    partyStack.appendChild(partySecTitle);

    const partyRow1 = document.createElement("div");
    partyRow1.className = "form-row-2";
    const partyNameInput = document.createElement("input");
    partyNameInput.type = "text";
    partyNameInput.className = "form-control";
    partyNameInput.placeholder = "当事人姓名";
    partyNameInput.value = draft.partyName || "";

    const partyPhoneInput = document.createElement("input");
    partyPhoneInput.type = "tel";
    partyPhoneInput.className = "form-control";
    partyPhoneInput.placeholder = "联系电话";
    partyPhoneInput.value = draft.partyPhone || "";
    partyPhoneInput.addEventListener("input", function () {
      draft.partyPhone = partyPhoneInput.value.trim();
    });
    partyRow1.appendChild(App.UI.createFormGroup("姓名", partyNameInput));
    partyRow1.appendChild(App.UI.createFormGroup("电话", partyPhoneInput));
    partyStack.appendChild(partyRow1);

    const partyIdInput = document.createElement("input");
    partyIdInput.type = "text";
    partyIdInput.className = "form-control";
    partyIdInput.maxLength = 18;
    partyIdInput.placeholder = "18位身份证号（输完自动推算性别与年龄）";
    partyIdInput.value = draft.partyIdNo || "";
    partyStack.appendChild(App.UI.createFormGroup("证件号码（身份证）", partyIdInput));

    const partyRow2 = document.createElement("div");
    partyRow2.className = "form-row-2";
    const partyGenderInput = document.createElement("select");
    partyGenderInput.className = "form-control";
    ["", "男", "女"].forEach(function (g) {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g || "请选择";
      partyGenderInput.appendChild(opt);
    });
    partyGenderInput.value = draft.partyGender || "";
    partyGenderInput.addEventListener("change", function () {
      draft.partyGender = partyGenderInput.value;
    });

    const partyAgeInput = document.createElement("input");
    partyAgeInput.type = "number";
    partyAgeInput.inputMode = "numeric";
    partyAgeInput.min = "0";
    partyAgeInput.max = "120";
    partyAgeInput.className = "form-control";
    partyAgeInput.placeholder = "自动推算或手填";
    partyAgeInput.value = draft.partyAge || "";
    partyAgeInput.addEventListener("input", function () {
      draft.partyAge = partyAgeInput.value.trim();
    });
    partyRow2.appendChild(App.UI.createFormGroup("性别", partyGenderInput));
    partyRow2.appendChild(App.UI.createFormGroup("年龄", partyAgeInput));
    partyStack.appendChild(partyRow2);

    const partyAddrInput = document.createElement("input");
    partyAddrInput.type = "text";
    partyAddrInput.className = "form-control";
    partyAddrInput.placeholder = "身份证住址 / 联系地址";
    partyAddrInput.value = draft.partyAddress || "";
    partyStack.appendChild(App.UI.createFormGroup("地址", partyAddrInput));

    partyIdInput.addEventListener("input", function () {
      draft.partyIdNo = partyIdInput.value.trim().toUpperCase();
      if (App.IdCardOcr && typeof App.IdCardOcr.parseIdCardInfo === "function") {
        const info = App.IdCardOcr.parseIdCardInfo(draft.partyIdNo);
        if (info.valid) {
          draft.partyGender = info.gender;
          draft.partyAge = String(info.age);
          partyGenderInput.value = info.gender;
          partyAgeInput.value = String(info.age);
        }
      }
    });

    // 车辆与邮编信息标题 + 同当事人勾选
    const vehHeadRow = document.createElement("div");
    vehHeadRow.style.display = "flex";
    vehHeadRow.style.alignItems = "center";
    vehHeadRow.style.justifyContent = "space-between";
    vehHeadRow.style.marginTop = "4px";
    const vehSecTitle = document.createElement("div");
    vehSecTitle.className = "text-muted";
    vehSecTitle.style.fontWeight = "700";
    vehSecTitle.style.fontSize = "12px";
    vehSecTitle.textContent = "车辆与邮编信息";
    const sameLabel = document.createElement("label");
    sameLabel.className = "inline-check-row";
    sameLabel.style.margin = "0";
    sameLabel.style.fontSize = "12px";
    const sameCb = document.createElement("input");
    sameCb.type = "checkbox";
    sameCb.checked = Boolean(draft.ownerSameAsParty);
    const sameSpan = document.createElement("span");
    sameSpan.textContent = "同当事人";
    sameLabel.appendChild(sameCb);
    sameLabel.appendChild(sameSpan);
    vehHeadRow.appendChild(vehSecTitle);
    vehHeadRow.appendChild(sameLabel);
    partyStack.appendChild(vehHeadRow);

    const vehRow1 = document.createElement("div");
    vehRow1.className = "form-row-2";
    const ownerNameInput = document.createElement("input");
    ownerNameInput.type = "text";
    ownerNameInput.className = "form-control";
    ownerNameInput.placeholder = "车辆所有人（车主）";
    ownerNameInput.value = draft.ownerName || "";
    ownerNameInput.addEventListener("input", function () {
      draft.ownerName = ownerNameInput.value.trim();
      if (sameCb.checked) {
        draft.ownerSameAsParty = false;
        sameCb.checked = false;
      }
    });

    const vehLocInput = document.createElement("input");
    vehLocInput.type = "text";
    vehLocInput.className = "form-control";
    vehLocInput.placeholder = "如：广东肇庆 / 四会";
    vehLocInput.value = draft.vehicleLocation || "";
    vehLocInput.addEventListener("input", function () {
      draft.vehicleLocation = vehLocInput.value.trim();
    });
    vehRow1.appendChild(App.UI.createFormGroup("车辆所有人（车主）", ownerNameInput));
    vehRow1.appendChild(App.UI.createFormGroup("车辆所在地", vehLocInput));
    partyStack.appendChild(vehRow1);

    const vehRow2 = document.createElement("div");
    vehRow2.className = "form-row-2";
    const ownerAddrInput = document.createElement("input");
    ownerAddrInput.type = "text";
    ownerAddrInput.className = "form-control";
    ownerAddrInput.placeholder = "车主地址";
    ownerAddrInput.value = draft.ownerAddress || "";
    ownerAddrInput.addEventListener("input", function () {
      draft.ownerAddress = ownerAddrInput.value.trim();
      if (sameCb.checked) {
        draft.ownerSameAsParty = false;
        sameCb.checked = false;
      }
    });

    const postcodeRow = document.createElement("div");
    postcodeRow.style.display = "flex";
    postcodeRow.style.gap = "6px";
    postcodeRow.style.alignItems = "center";

    const postcodeInput = document.createElement("input");
    postcodeInput.type = "text";
    postcodeInput.inputMode = "numeric";
    postcodeInput.maxLength = 6;
    postcodeInput.className = "form-control";
    postcodeInput.setAttribute("list", postcodeListId);
    postcodeInput.placeholder = "6位邮编（自动匹配）";
    postcodeInput.value = draft.postcode || "";

    const lookupBtn = document.createElement("button");
    lookupBtn.type = "button";
    lookupBtn.className = "btn btn-sm btn-outline";
    lookupBtn.style.flexShrink = "0";
    lookupBtn.textContent = "查邮编";

    postcodeRow.appendChild(postcodeInput);
    postcodeRow.appendChild(lookupBtn);

    const postcodeHintEl = document.createElement("div");
    postcodeHintEl.className = "text-muted";
    postcodeHintEl.style.fontSize = "12px";
    postcodeHintEl.style.marginTop = "4px";
    postcodeHintEl.style.display = "flex";
    postcodeHintEl.style.flexWrap = "wrap";
    postcodeHintEl.style.alignItems = "center";
    postcodeHintEl.style.gap = "6px";
    postcodeHintEl.hidden = true;

    let postcodeManuallyEdited = Boolean(draft.postcodeManuallyEdited);
    let postcodeDebounceTimer = 0;

    let latestPostcodeMismatch = null;

    function resetPostcodeHintStyle() {
      postcodeHintEl.style.padding = "";
      postcodeHintEl.style.borderRadius = "";
      postcodeHintEl.style.background = "";
      postcodeHintEl.style.border = "";
      postcodeHintEl.style.color = "";
    }

    function showPostcodeHint(match, autoFilled, mismatchInfo) {
      postcodeHintEl.textContent = "";
      resetPostcodeHintStyle();
      latestPostcodeMismatch = mismatchInfo && mismatchInfo.mismatch ? mismatchInfo : null;

      if (mismatchInfo && mismatchInfo.mismatch) {
        postcodeHintEl.hidden = false;
        postcodeHintEl.style.padding = "6px 10px";
        postcodeHintEl.style.borderRadius = "8px";
        postcodeHintEl.style.background = "rgba(234, 88, 12, 0.12)";
        postcodeHintEl.style.border = "1px solid rgba(234, 88, 12, 0.45)";
        postcodeHintEl.style.color = "#C2410C";

        const msg = document.createElement("span");
        msg.style.fontWeight = "600";
        msg.textContent = mismatchInfo.message;
        postcodeHintEl.appendChild(msg);

        if (mismatchInfo.expected && mismatchInfo.expected.postcode) {
          const fixBtn = document.createElement("button");
          fixBtn.type = "button";
          fixBtn.className = "btn btn-sm btn-primary";
          fixBtn.textContent = "改为 " + mismatchInfo.expected.postcode;
          fixBtn.addEventListener("click", function () {
            draft.postcode = mismatchInfo.expected.postcode;
            postcodeInput.value = mismatchInfo.expected.postcode;
            postcodeManuallyEdited = false;
            draft.postcodeManuallyEdited = false;
            showPostcodeHint(mismatchInfo.expected, true, null);
          });
          postcodeHintEl.appendChild(fixBtn);
        } else {
          const clearBtn = document.createElement("button");
          clearBtn.type = "button";
          clearBtn.className = "btn btn-sm btn-outline";
          clearBtn.textContent = "清空重填";
          clearBtn.addEventListener("click", function () {
            draft.postcode = "";
            postcodeInput.value = "";
            postcodeManuallyEdited = false;
            draft.postcodeManuallyEdited = false;
            showPostcodeHint(null, false, null);
          });
          postcodeHintEl.appendChild(clearBtn);
        }
        return;
      }

      if (!match) {
        postcodeHintEl.hidden = true;
        return;
      }
      postcodeHintEl.hidden = false;
      const msg = document.createElement("span");
      if (autoFilled) {
        msg.textContent = "已匹配：" + match.label + " · " + match.postcode + "，如需精确到镇可手动修改";
        postcodeHintEl.appendChild(msg);
      } else {
        msg.textContent = "匹配参考：" + match.label + " · " + match.postcode;
        const applyBtn = document.createElement("button");
        applyBtn.type = "button";
        applyBtn.className = "btn btn-sm btn-secondary";
        applyBtn.textContent = "使用匹配邮编 " + match.postcode;
        applyBtn.addEventListener("click", function () {
          draft.postcode = match.postcode;
          postcodeInput.value = match.postcode;
          postcodeManuallyEdited = false;
          draft.postcodeManuallyEdited = false;
          showPostcodeHint(match, true, null);
        });
        postcodeHintEl.appendChild(msg);
        postcodeHintEl.appendChild(applyBtn);
      }
    }

    function runAddressPostcodeMatch(addrText, warnToastOnBlur) {
      if (!App.PostcodeLookup || typeof App.PostcodeLookup.ensureLoaded !== "function") {
        return;
      }
      const clean = String(addrText || "").trim();
      if (clean.length < 2) {
        // 地址被清空时同步清除旧的已匹配提示，避免误导
        showPostcodeHint(null, false, null);
        return;
      }
      App.PostcodeLookup.ensureLoaded()
        .then(function () {
          const match = App.PostcodeLookup.matchAddress(clean);
          const curVal = String(postcodeInput.value || "").trim();
          if (!match) {
            showPostcodeHint(null, false, null);
            return;
          }
          if (!curVal || !postcodeManuallyEdited) {
            draft.postcode = match.postcode;
            postcodeInput.value = match.postcode;
            showPostcodeHint(match, true, null);
            return;
          }
          if (typeof App.PostcodeLookup.checkMismatch === "function") {
            const check = App.PostcodeLookup.checkMismatch(clean, curVal);
            if (check.mismatch) {
              showPostcodeHint(match, false, check);
              if (warnToastOnBlur) {
                App.UI.showToast("车主地址与邮编不一致，请核对后再保存", "warning");
              }
              return;
            }
          }
          showPostcodeHint(match, true, null);
        })
        .catch(function () {});
    }

    function schedulePostcodeMatch(addrText) {
      // 地址变更时立即清除旧提示，防止防抖期间误导
      showPostcodeHint(null, false, null);
      if (postcodeDebounceTimer) {
        global.clearTimeout(postcodeDebounceTimer);
      }
      postcodeDebounceTimer = global.setTimeout(function () {
        postcodeDebounceTimer = 0;
        runAddressPostcodeMatch(addrText, false);
      }, 300);
    }

    postcodeInput.addEventListener("input", function () {
      const val = postcodeInput.value.trim();
      draft.postcode = val;
      postcodeManuallyEdited = Boolean(val);
      draft.postcodeManuallyEdited = postcodeManuallyEdited;
      if (val.length === 6) {
        schedulePostcodeMatch(ownerAddrInput.value || partyAddrInput.value);
      } else {
        showPostcodeHint(null, false, null);
      }
    });

    postcodeInput.addEventListener("blur", function () {
      runAddressPostcodeMatch(ownerAddrInput.value || partyAddrInput.value, true);
    });

    ownerAddrInput.addEventListener("input", function () {
      schedulePostcodeMatch(ownerAddrInput.value || partyAddrInput.value);
    });
    ownerAddrInput.addEventListener("blur", function () {
      runAddressPostcodeMatch(ownerAddrInput.value || partyAddrInput.value, true);
    });

    function openPostcodeLookupModal() {
      if (!App.PostcodeLookup || typeof App.PostcodeLookup.ensureLoaded !== "function") {
        App.UI.showToast("邮编查询模块未就绪", "error");
        return;
      }
      App.PostcodeLookup.ensureLoaded()
        .then(function () {
          const mBody = document.createElement("div");
          mBody.className = "section-stack";

          const kwInput = document.createElement("input");
          kwInput.type = "search";
          kwInput.className = "form-control";
          kwInput.placeholder = "关键词搜省/市/区县或邮编（如：四会、高明、526200）";
          mBody.appendChild(kwInput);

          const selRow = document.createElement("div");
          selRow.className = "form-row-3";
          const provSel = document.createElement("select");
          provSel.className = "form-control";
          const citySel = document.createElement("select");
          citySel.className = "form-control";
          const distSel = document.createElement("select");
          distSel.className = "form-control";

          function fillOptions(sel, items, placeholder) {
            sel.textContent = "";
            const first = document.createElement("option");
            first.value = "";
            first.textContent = placeholder;
            sel.appendChild(first);
            items.forEach(function (v) {
              const o = document.createElement("option");
              o.value = v;
              o.textContent = v;
              sel.appendChild(o);
            });
          }

          fillOptions(provSel, App.PostcodeLookup.getProvinces(), "选择省份");
          fillOptions(citySel, [], "选择城市");
          fillOptions(distSel, [], "选择区/县");

          const pickedBar = document.createElement("div");
          pickedBar.style.display = "flex";
          pickedBar.style.justifyContent = "space-between";
          pickedBar.style.alignItems = "center";
          pickedBar.style.gap = "8px";

          const pickedTxt = document.createElement("span");
          pickedTxt.className = "text-muted";
          pickedTxt.style.fontSize = "13px";
          pickedTxt.textContent = "请选择省 / 市 / 区县或点击下方搜索结果";

          const usePickedBtn = document.createElement("button");
          usePickedBtn.type = "button";
          usePickedBtn.className = "btn btn-sm btn-primary";
          usePickedBtn.textContent = "填入邮编";
          usePickedBtn.disabled = true;

          let closeModal = null;
          function applySelected(code, label) {
            draft.postcode = code;
            postcodeInput.value = code;
            postcodeManuallyEdited = false;
            draft.postcodeManuallyEdited = false;
            showPostcodeHint({ label: label, postcode: code }, true);
            if (typeof closeModal === "function") {
              closeModal();
            }
            App.UI.showToast("已填入邮编：" + code, "success");
          }

          provSel.addEventListener("change", function () {
            fillOptions(citySel, App.PostcodeLookup.getCities(provSel.value), "选择城市");
            fillOptions(distSel, [], "选择区/县");
            usePickedBtn.disabled = true;
            pickedTxt.textContent = provSel.value ? "请选择城市" : "请选择省 / 市 / 区县";
          });
          citySel.addEventListener("change", function () {
            fillOptions(distSel, App.PostcodeLookup.getDistricts(provSel.value, citySel.value), "选择区/县");
            usePickedBtn.disabled = true;
            pickedTxt.textContent = citySel.value ? "请选择区/县" : "请选择城市";
          });
          distSel.addEventListener("change", function () {
            const code = App.PostcodeLookup.getPostcode(provSel.value, citySel.value, distSel.value);
            if (code) {
              pickedTxt.textContent = provSel.value + citySel.value + distSel.value + " · " + code;
              usePickedBtn.disabled = false;
              usePickedBtn.onclick = function () {
                applySelected(code, provSel.value + citySel.value + distSel.value);
              };
            } else {
              usePickedBtn.disabled = true;
            }
          });

          selRow.appendChild(provSel);
          selRow.appendChild(citySel);
          selRow.appendChild(distSel);
          mBody.appendChild(selRow);
          pickedBar.appendChild(pickedTxt);
          pickedBar.appendChild(usePickedBtn);
          mBody.appendChild(pickedBar);

          const resBox = document.createElement("div");
          resBox.className = "section-stack";
          resBox.style.maxHeight = "240px";
          resBox.style.overflowY = "auto";
          mBody.appendChild(resBox);

          function renderSearch() {
            resBox.textContent = "";
            const rows = App.PostcodeLookup.search(kwInput.value);
            if (rows.length === 0) {
              const empty = document.createElement("div");
              empty.className = "text-muted";
              empty.style.fontSize = "13px";
              empty.textContent = "未找到匹配的地区/邮编";
              resBox.appendChild(empty);
              return;
            }
            rows.forEach(function (r) {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "btn btn-sm btn-outline btn-block";
              btn.style.justifyContent = "space-between";
              btn.textContent = r.province + r.city + (r.district !== r.city ? r.district : "") + "  —  " + r.postcode;
              btn.addEventListener("click", function () {
                applySelected(r.postcode, r.province + r.city + (r.district !== r.city ? r.district : ""));
              });
              resBox.appendChild(btn);
            });
          }

          kwInput.addEventListener("input", renderSearch);
          renderSearch();

          const closeBtn = document.createElement("button");
          closeBtn.type = "button";
          closeBtn.className = "btn btn-secondary";
          closeBtn.textContent = "关闭";
          closeModal = App.UI.openModal({
            title: "查询邮政编码（离线）",
            bodyEl: mBody,
            footerEl: closeBtn
          });
          closeBtn.addEventListener("click", closeModal);
        })
        .catch(function (err) {
          App.UI.showToast((err && err.message) || "加载邮编数据失败", "error");
        });
    }

    lookupBtn.addEventListener("click", openPostcodeLookupModal);

    partyDetails.addEventListener("toggle", function () {
      if (partyDetails.open && App.PostcodeLookup && typeof App.PostcodeLookup.ensureLoaded === "function") {
        App.PostcodeLookup.ensureLoaded().catch(function () {});
      }
    });

    const postcodeGroup = App.UI.createFormGroup("邮编（邮政编码）", postcodeRow);
    postcodeGroup.appendChild(postcodeHintEl);

    vehRow2.appendChild(App.UI.createFormGroup("车主地址", ownerAddrInput));
    vehRow2.appendChild(postcodeGroup);
    partyStack.appendChild(vehRow2);

    function syncOwnerFromParty() {
      draft.ownerName = draft.partyName || "";
      draft.ownerAddress = draft.partyAddress || "";
      ownerNameInput.value = draft.ownerName;
      ownerAddrInput.value = draft.ownerAddress;
    }
    sameCb.addEventListener("change", function () {
      draft.ownerSameAsParty = sameCb.checked;
      if (sameCb.checked) {
        syncOwnerFromParty();
      }
    });
    partyNameInput.addEventListener("input", function () {
      draft.partyName = partyNameInput.value.trim();
      if (sameCb.checked) {
        syncOwnerFromParty();
      }
    });
    partyAddrInput.addEventListener("input", function () {
      draft.partyAddress = partyAddrInput.value.trim();
      if (sameCb.checked) {
        syncOwnerFromParty();
      }
      schedulePostcodeMatch(partyAddrInput.value);
    });
    partyAddrInput.addEventListener("blur", function () {
      runAddressPostcodeMatch(partyAddrInput.value, true);
    });

    // 证件拍照 / 上传与分类存档（IndexedDB，绝不上传服务器）
    const docSecTitle = document.createElement("div");
    docSecTitle.className = "text-muted";
    docSecTitle.style.fontWeight = "700";
    docSecTitle.style.fontSize = "12px";
    docSecTitle.style.marginTop = "4px";
    docSecTitle.textContent = "证件拍照 / 上传（本地 IndexedDB 离线存档，绝不上传服务器）";
    partyStack.appendChild(docSecTitle);

    const idDocsWrap = document.createElement("div");
    const licDocsWrap = document.createElement("div");

    function renderDocUploads() {
      idDocsWrap.textContent = "";
      licDocsWrap.textContent = "";

      const idIds = draft.idDocIds || [];
      const licIds = draft.licenseDocIds || [];
      const totalDocs = idIds.length + licIds.length;
      partySummary.textContent =
        "当事人与证件管理（选填" + (totalDocs > 0 ? " · 已存 " + totalDocs + " 张证件照" : "") + "）";

      // 1. 身份证照片上传位
      const idRow = document.createElement("div");
      idRow.style.display = "flex";
      idRow.style.flexWrap = "wrap";
      idRow.style.alignItems = "center";
      idRow.style.gap = "8px";

      const idFileInput = document.createElement("input");
      idFileInput.type = "file";
      idFileInput.accept = "image/*";
      idFileInput.setAttribute("capture", "environment");
      idFileInput.multiple = true;
      idFileInput.hidden = true;

      const idUploadBtn = document.createElement("button");
      idUploadBtn.type = "button";
      idUploadBtn.className = "btn btn-sm btn-outline";
      idUploadBtn.textContent = "拍照/上传 身份证照片（" + idIds.length + "）";
      idUploadBtn.addEventListener("click", function () {
        idFileInput.click();
      });

      const ocrBtn = document.createElement("button");
      ocrBtn.type = "button";
      ocrBtn.className = "btn btn-sm btn-secondary";
      ocrBtn.textContent = "本地识别填表 (OCR)";
      ocrBtn.disabled = idIds.length === 0;
      if (idIds.length === 0) {
        ocrBtn.style.opacity = "0.55";
      }

      const ocrStatus = document.createElement("div");
      ocrStatus.className = "text-muted";
      ocrStatus.style.fontSize = "12px";
      ocrStatus.style.marginTop = "4px";
      ocrStatus.hidden = true;

      ocrBtn.addEventListener("click", function () {
        if (!idIds.length) {
          App.UI.showToast("请先上传身份证照片", "warning");
          return;
        }
        if (!App.ImageStore || !App.IdCardOcr) {
          App.UI.showToast("本地 OCR 模块未就绪", "error");
          return;
        }
        ocrBtn.disabled = true;
        ocrStatus.hidden = false;
        ocrStatus.textContent = "正在读取身份证照片…";
        App.ImageStore.getCaseDocBlob(idIds[0])
          .then(function (blob) {
            if (!blob) {
              throw new Error("未找到本地身份证照片文件");
            }
            return App.IdCardOcr.recognizeIdCard(blob, function (progressText) {
              ocrStatus.textContent = progressText;
            });
          })
          .then(function (res) {
            const f = res.fields || {};
            let hitCount = 0;
            if (f.idNo) {
              draft.partyIdNo = f.idNo;
              partyIdInput.value = f.idNo;
              hitCount += 1;
            }
            if (f.gender) {
              draft.partyGender = f.gender;
              partyGenderInput.value = f.gender;
            }
            if (f.age !== null && f.age !== undefined) {
              draft.partyAge = String(f.age);
              partyAgeInput.value = String(f.age);
            }
            if (f.name) {
              draft.partyName = f.name;
              partyNameInput.value = f.name;
              hitCount += 1;
            }
            if (f.address) {
              draft.partyAddress = f.address;
              partyAddrInput.value = f.address;
              hitCount += 1;
            }
            if (sameCb.checked) {
              syncOwnerFromParty();
            }
            ocrStatus.textContent =
              (hitCount > 0 ? "已尝试回填 " + hitCount + " 项。" : "未能自动识别出字段。") +
              "本地 OCR 可能存在反光/错字误差，请务必对照照片核对。";
            App.UI.showToast("识别完成，请对照原图核对", "info");
          })
          .catch(function (err) {
            ocrStatus.textContent = (err && err.message) || "本地 OCR 识别失败";
            App.UI.showToast("OCR 识别失败", "error");
          })
          .finally(function () {
            ocrBtn.disabled = false;
          });
      });

      idFileInput.addEventListener("change", function () {
        const files = Array.from(idFileInput.files || []);
        idFileInput.value = "";
        if (!files.length || !App.ImageStore) {
          return;
        }
        const cid = ensureDraftCaseId();
        Promise.all(
          files.map(function (file) {
            return App.ImageStore.saveCaseDocImage(cid, "id_card", file);
          })
        )
          .then(function (saved) {
            draft.idDocIds = (draft.idDocIds || []).concat(
              saved.map(function (s) { return s.id; })
            );
            renderDocUploads();
            App.UI.showToast("已保存 " + saved.length + " 张身份证照片", "success");
          })
          .catch(function (err) {
            App.UI.showToast((err && err.message) || "保存身份证照片失败", "error");
          });
      });

      idRow.appendChild(idFileInput);
      idRow.appendChild(idUploadBtn);
      idRow.appendChild(ocrBtn);
      idDocsWrap.appendChild(idRow);
      idDocsWrap.appendChild(ocrStatus);
      if (idIds.length > 0) {
        idDocsWrap.appendChild(
          createDocThumbGrid(idIds, "身份证照片", function (docId) {
            draft.idDocIds = (draft.idDocIds || []).filter(function (x) { return x !== docId; });
            if (App.ImageStore) {
              App.ImageStore.deleteCaseDocImage(docId).catch(function () {});
            }
            renderDocUploads();
          })
        );
      }

      // 2. 驾驶证 / 行驶证照片上传位
      const licRow = document.createElement("div");
      licRow.style.marginTop = "8px";
      const licFileInput = document.createElement("input");
      licFileInput.type = "file";
      licFileInput.accept = "image/*";
      licFileInput.setAttribute("capture", "environment");
      licFileInput.multiple = true;
      licFileInput.hidden = true;

      const licUploadBtn = document.createElement("button");
      licUploadBtn.type = "button";
      licUploadBtn.className = "btn btn-sm btn-outline";
      licUploadBtn.textContent = "拍照/上传 驾驶证 / 行驶证照片（" + licIds.length + "）";
      licUploadBtn.addEventListener("click", function () {
        licFileInput.click();
      });

      licFileInput.addEventListener("change", function () {
        const files = Array.from(licFileInput.files || []);
        licFileInput.value = "";
        if (!files.length || !App.ImageStore) {
          return;
        }
        const cid = ensureDraftCaseId();
        Promise.all(
          files.map(function (file) {
            return App.ImageStore.saveCaseDocImage(cid, "license", file);
          })
        )
          .then(function (saved) {
            draft.licenseDocIds = (draft.licenseDocIds || []).concat(
              saved.map(function (s) { return s.id; })
            );
            renderDocUploads();
            App.UI.showToast("已保存 " + saved.length + " 张驾驶证/行驶证照片", "success");
          })
          .catch(function (err) {
            App.UI.showToast((err && err.message) || "保存证件照失败", "error");
          });
      });

      licRow.appendChild(licFileInput);
      licRow.appendChild(licUploadBtn);
      licDocsWrap.appendChild(licRow);
      if (licIds.length > 0) {
        licDocsWrap.appendChild(
          createDocThumbGrid(licIds, "驾驶证/行驶证照片", function (docId) {
            draft.licenseDocIds = (draft.licenseDocIds || []).filter(function (x) { return x !== docId; });
            if (App.ImageStore) {
              App.ImageStore.deleteCaseDocImage(docId).catch(function () {});
            }
            renderDocUploads();
          })
        );
      }
    }

    renderDocUploads();
    partyStack.appendChild(idDocsWrap);
    partyStack.appendChild(licDocsWrap);

    // 勘验笔录补充项（选填，用于一键套用车辆在现场/不在现场笔录模板）
    const inspSecTitle = document.createElement("div");
    inspSecTitle.className = "text-muted";
    inspSecTitle.style.fontWeight = "700";
    inspSecTitle.style.fontSize = "12px";
    inspSecTitle.style.marginTop = "6px";
    inspSecTitle.textContent = "勘验笔录补充项（选填）";
    partyStack.appendChild(inspSecTitle);

    const sceneRow = document.createElement("div");
    sceneRow.style.display = "flex";
    sceneRow.style.gap = "8px";
    sceneRow.style.flexWrap = "wrap";

    const scenePosWrap = document.createElement("div");
    function buildSceneBtn(key, label) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (draft.vehicleSceneStatus === key ? " is-active" : "");
      btn.textContent = label;
      btn.addEventListener("click", function () {
        draft.vehicleSceneStatus = key;
        sceneOnBtn.classList.toggle("is-active", key === "onSite");
        sceneOffBtn.classList.toggle("is-active", key === "offSite");
        scenePosWrap.hidden = key === "offSite";
      });
      return btn;
    }
    const sceneOnBtn = buildSceneBtn("onSite", "车辆在现场");
    const sceneOffBtn = buildSceneBtn("offSite", "不在现场（自行离开）");
    sceneRow.appendChild(sceneOnBtn);
    sceneRow.appendChild(sceneOffBtn);
    partyStack.appendChild(App.UI.createFormGroup("车辆状态", sceneRow));

    const inspRow1 = document.createElement("div");
    inspRow1.className = "form-row-2";

    const timeCtrlWrap = document.createElement("div");
    timeCtrlWrap.style.display = "flex";
    timeCtrlWrap.style.gap = "6px";
    timeCtrlWrap.style.alignItems = "center";

    const incTimeInput = document.createElement("input");
    incTimeInput.type = "time";
    incTimeInput.className = "form-control";
    incTimeInput.style.flex = "1";
    incTimeInput.value = draft.incidentTimeHHmm || "";

    const incDateInput = document.createElement("input");
    incDateInput.type = "date";
    incDateInput.className = "form-control";
    incDateInput.style.marginTop = "6px";
    incDateInput.value = draft.incidentDate || getTargetShiftContext().date;
    incDateInput.hidden = !draft.incidentDate;

    const crossDayBtn = document.createElement("button");
    crossDayBtn.type = "button";
    crossDayBtn.className = "btn btn-sm btn-outline";
    crossDayBtn.style.flexShrink = "0";
    crossDayBtn.textContent = "跨天";
    crossDayBtn.addEventListener("click", function () {
      incDateInput.hidden = !incDateInput.hidden;
      if (!incDateInput.hidden && !draft.incidentDate) {
        draft.incidentDate = incDateInput.value || getTargetShiftContext().date;
      }
    });

    function syncIncidentTime() {
      draft.incidentTimeHHmm = incTimeInput.value;
      draft.incidentTime = formatIncidentTimeCN(
        draft.incidentDate || getTargetShiftContext().date,
        draft.incidentTimeHHmm,
        ""
      );
    }
    incTimeInput.addEventListener("input", syncIncidentTime);
    incTimeInput.addEventListener("change", syncIncidentTime);
    incDateInput.addEventListener("change", function () {
      draft.incidentDate = incDateInput.value;
      syncIncidentTime();
    });

    timeCtrlWrap.appendChild(incTimeInput);
    timeCtrlWrap.appendChild(crossDayBtn);
    const incTimeGroup = App.UI.createFormGroup("事发时间（时:分）", timeCtrlWrap);
    incTimeGroup.appendChild(incDateInput);

    const vehTypeInput = document.createElement("input");
    vehTypeInput.type = "text";
    vehTypeInput.className = "form-control";
    vehTypeInput.placeholder = "如：轻型封闭式货车";
    vehTypeInput.value = draft.vehicleType || "";
    vehTypeInput.addEventListener("input", function () {
      draft.vehicleType = vehTypeInput.value;
    });
    inspRow1.appendChild(incTimeGroup);
    inspRow1.appendChild(App.UI.createFormGroup("车型", vehTypeInput));
    partyStack.appendChild(inspRow1);

    const vehTypeChips = document.createElement("div");
    vehTypeChips.className = "chip-scroll";
    ["轻型封闭式货车", "重型半挂牵引车", "小型轿车", "小型普通客车", "重型厢式货车"].forEach(function (vt) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = vt;
      b.addEventListener("click", function () {
        draft.vehicleType = vt;
        vehTypeInput.value = vt;
      });
      vehTypeChips.appendChild(b);
    });
    partyStack.appendChild(vehTypeChips);

    // 事故原因：标准业务系统下拉 + 手动补充输入框
    const causeSelect = document.createElement("select");
    causeSelect.className = "form-control";
    causeSelect.style.marginBottom = "6px";
    const emptyCauseOpt = document.createElement("option");
    emptyCauseOpt.value = "";
    emptyCauseOpt.textContent = "快速选择标准事故原因（选填）";
    causeSelect.appendChild(emptyCauseOpt);
    ACCIDENT_CAUSES.forEach(function (c) {
      const o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      causeSelect.appendChild(o);
    });

    const causeInput = document.createElement("input");
    causeInput.type = "text";
    causeInput.className = "form-control";
    causeInput.placeholder = "可继续补充细节，如：撞向左侧防护栏";
    causeInput.value = draft.accidentCause || "";
    causeSelect.addEventListener("change", function () {
      if (!causeSelect.value) return;
      draft.accidentCause = causeSelect.value;
      causeInput.value = causeSelect.value;
      causeInput.focus();
    });
    causeInput.addEventListener("input", function () {
      draft.accidentCause = causeInput.value;
    });
    const causeGroup = App.UI.createFormGroup("事故原因", causeSelect);
    causeGroup.appendChild(causeInput);
    partyStack.appendChild(causeGroup);

    // 现场位置 / 第几车道：多选胶囊 + 可微调输入框
    if (!Array.isArray(draft.selectedLanes)) {
      draft.selectedLanes = [];
    }
    const laneChips = document.createElement("div");
    laneChips.className = "chip-scroll";
    laneChips.style.marginBottom = "6px";
    const scenePosInput = document.createElement("input");
    scenePosInput.type = "text";
    scenePosInput.className = "form-control";
    scenePosInput.placeholder = "如：侧翻在第一车道、第二车道之间";
    scenePosInput.value = draft.vehicleScenePos || "";
    scenePosInput.addEventListener("input", function () {
      draft.vehicleScenePos = scenePosInput.value;
    });

    function renderLaneChips() {
      laneChips.textContent = "";
      LANE_OPTIONS.forEach(function (lane) {
        const active = draft.selectedLanes.indexOf(lane) !== -1;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (active ? " is-active" : "");
        b.textContent = lane;
        b.addEventListener("click", function () {
          const i = draft.selectedLanes.indexOf(lane);
          if (i === -1) {
            draft.selectedLanes.push(lane);
          } else {
            draft.selectedLanes.splice(i, 1);
          }
          // 保持车道顺序
          draft.selectedLanes.sort(function (a, c) {
            return LANE_OPTIONS.indexOf(a) - LANE_OPTIONS.indexOf(c);
          });
          if (draft.selectedLanes.length === 1) {
            draft.vehicleScenePos = "停在" + draft.selectedLanes[0];
          } else if (draft.selectedLanes.length === 2) {
            draft.vehicleScenePos = draft.selectedLanes.join("、") + "之间";
          } else if (draft.selectedLanes.length > 2) {
            draft.vehicleScenePos = draft.selectedLanes.join("、");
          } else {
            draft.vehicleScenePos = "";
          }
          scenePosInput.value = draft.vehicleScenePos;
          renderLaneChips();
        });
        laneChips.appendChild(b);
      });
    }
    renderLaneChips();

    const posGroup = App.UI.createFormGroup("现场位置 / 占用车道（可多选）", laneChips);
    posGroup.appendChild(scenePosInput);
    scenePosWrap.appendChild(posGroup);
    scenePosWrap.hidden = draft.vehicleSceneStatus === "offSite";
    partyStack.appendChild(scenePosWrap);

    partyDetails.appendChild(partyStack);
    caseInfoBox.appendChild(partyDetails);
    calcCard.appendChild(caseInfoBox);

    // 总赔偿金额高亮区
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    const totalLabel = document.createElement("span");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "总赔偿金额";
    totalBar.appendChild(totalLabel);
    totalBar.appendChild(totalValueEl);
    updateTotalDisplay();
    calcCard.appendChild(totalBar);

    const actionRow = document.createElement("div");
    actionRow.className = "form-row-2";
    const isEmptyList = draft.items.length === 0;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary btn-block";
    copyBtn.textContent = "复制 / 导出汇总";
    copyBtn.disabled = isEmptyList;
    if (isEmptyList) {
      copyBtn.style.opacity = "0.55";
    }
    copyBtn.addEventListener("click", function () {
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name || x.unitPrice > 0;
      });
      if (validItems.length === 0) {
        App.UI.showToast("请先添加至少一项收费项目", "warning");
        return;
      }
      openSummaryExportModal({
        plateNo: draft.plateNo,
        direction: draft.direction,
        stake: draft.stake,
        note: draft.note,
        partyName: draft.partyName,
        partyIdNo: draft.partyIdNo,
        partyGender: draft.partyGender,
        partyAge: draft.partyAge,
        partyAddress: draft.partyAddress,
        partyPhone: draft.partyPhone,
        ownerName: draft.ownerName,
        vehicleLocation: draft.vehicleLocation,
        ownerAddress: draft.ownerAddress,
        postcode: draft.postcode,
        vehicleSceneStatus: draft.vehicleSceneStatus,
        incidentDate: draft.incidentDate,
        incidentTimeHHmm: draft.incidentTimeHHmm,
        incidentTime: formatIncidentTimeCN(draft.incidentDate || getTargetShiftContext().date, draft.incidentTimeHHmm, draft.incidentTime),
        vehicleType: draft.vehicleType,
        accidentCause: draft.accidentCause,
        selectedLanes: draft.selectedLanes,
        vehicleScenePos: draft.vehicleScenePos,
        damageDesc: draft.damageDesc,
        items: validItems,
        totalAmount: calc.total
      });
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.textContent = draft.editingId ? "保存修改" : "保存本单赔补偿";
    saveBtn.disabled = isEmptyList;
    if (isEmptyList) {
      saveBtn.style.opacity = "0.55";
    }

    const insCheckRow = App.UI.el(
      "label",
      { className: "inline-check-row", style: { marginBottom: "8px" } },
      App.UI.el("input", {
        type: "checkbox",
        className: "routine-checkbox",
        style: { marginTop: "0" },
        checked: Boolean(draft.isInsurance),
        onchange: function (e) {
          draft.isInsurance = Boolean(e.target.checked);
        }
      }),
      App.UI.el("span", {}, "转保险理赔（自动联动新系统「保险案件宗数」）")
    );
    function doSaveRecord() {
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name !== "";
      });
      if (validItems.length === 0) {
        App.UI.showToast("请先添加至少一项带名称的收费项目", "warning");
        return;
      }
      const now = Date.now();
      const ctx = getTargetShiftContext();
      const shiftDate = draft.editingId && draft.editingShiftDate ? draft.editingShiftDate : ctx.date;
      const shiftKey = draft.editingId && draft.editingShiftKey ? draft.editingShiftKey : ctx.shiftKey;
      const wasEditing = Boolean(draft.editingId);

      const record = {
        id: draft.editingId || draft.caseId || App.Utils.generateId("comp"),
        shiftDate: shiftDate,
        shiftKey: shiftKey,
        plateNo: String(draft.plateNo || "").trim(),
        direction: String(draft.direction || "").trim(),
        stake: String(draft.stake || "").trim(),
        note: String(draft.note || "").trim(),
        partyName: String(draft.partyName || "").trim(),
        partyIdNo: String(draft.partyIdNo || "").trim(),
        partyGender: String(draft.partyGender || "").trim(),
        partyAge: String(draft.partyAge || "").trim(),
        partyAddress: String(draft.partyAddress || "").trim(),
        partyPhone: String(draft.partyPhone || "").trim(),
        ownerSameAsParty: Boolean(draft.ownerSameAsParty),
        ownerName: String(draft.ownerName || "").trim(),
        vehicleLocation: String(draft.vehicleLocation || "").trim(),
        ownerAddress: String(draft.ownerAddress || "").trim(),
        postcode: String(draft.postcode || "").trim(),
        idDocIds: Array.isArray(draft.idDocIds) ? draft.idDocIds.slice() : [],
        licenseDocIds: Array.isArray(draft.licenseDocIds) ? draft.licenseDocIds.slice() : [],
        isInsurance: Boolean(draft.isInsurance),
        insuranceSettled: Boolean(draft.insuranceSettled),
        claimStatus: draft.claimStatus === "已赔付结案" ? "已赔付结案" : "待索赔",
        vehicleSceneStatus: draft.vehicleSceneStatus === "offSite" ? "offSite" : "onSite",
        incidentDate: String(draft.incidentDate || "").trim(),
        incidentTimeHHmm: String(draft.incidentTimeHHmm || "").trim(),
        incidentTime: formatIncidentTimeCN(draft.incidentDate || shiftDate, draft.incidentTimeHHmm, draft.incidentTime),
        vehicleType: String(draft.vehicleType || "").trim(),
        accidentCause: String(draft.accidentCause || "").trim(),
        selectedLanes: Array.isArray(draft.selectedLanes) ? draft.selectedLanes.slice() : [],
        vehicleScenePos: String(draft.vehicleScenePos || "").trim(),
        damageDesc: String(draft.damageDesc || "").trim(),
        items: validItems,
        totalAmount: calc.total,
        createdAt: now,
        updatedAt: now
      };
      if (wasEditing) {
        data.compensations = data.compensations.map(function (c) {
          if (c.id === draft.editingId) {
            record.createdAt = c.createdAt || now;
            return record;
          }
          return c;
        });
      } else {
        data.compensations.unshift(record);
      }

      // 实时强联动更新对应当班情况的「处理路产损害赔偿（元 / 宗）」与「法律文书（份）+1」
      const shiftMod = App.Modules && App.Modules["shift-stats"];
      if (shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
        shiftMod.syncCompensationToShiftLogs(shiftDate, shiftKey);
      }

      rememberPrices(validItems);
      draft = createDraft();
      App.commitData();
      App.UI.showToast(
        wasEditing
          ? "已保存修改，当班路产赔偿及法律文书已同步"
          : "已保存，已自动计入本班赔补偿统计及法律文书 +1",
        "success"
      );
    }

    saveBtn.addEventListener("click", function () {
      const checkAddr = String(draft.ownerAddress || draft.partyAddress || "").trim();
      const checkCode = String(draft.postcode || "").trim();
      if (
        checkAddr &&
        checkCode &&
        App.PostcodeLookup &&
        typeof App.PostcodeLookup.checkMismatch === "function"
      ) {
        const res = App.PostcodeLookup.checkMismatch(checkAddr, checkCode);
        if (res.mismatch) {
          App.UI.confirmDialog(
            "地址与邮编不一致",
            res.message + "\n\n请确认是否返回修改或仍然保存？",
            { confirmText: "仍然保存", cancelText: "返回修改", danger: false }
          ).then(function (ok) {
            if (ok) {
              doSaveRecord();
            }
          });
          return;
        }
      }
      doSaveRecord();
    });

    actionRow.appendChild(copyBtn);
    actionRow.appendChild(saveBtn);
    calcCard.appendChild(insCheckRow);
    calcCard.appendChild(actionRow);

    const linkHint = document.createElement("div");
    linkHint.className = "text-muted";
    linkHint.style.fontSize = "12px";
    linkHint.style.marginTop = "6px";
    linkHint.style.textAlign = "right";
    linkHint.textContent = "保存后自动计入本班赔补偿统计及法律文书 +1";
    calcCard.appendChild(linkHint);
    wrap.appendChild(calcCard);

    // ==================== 2. 收费项目速查并一键添加 ====================
    if (stdLib && Array.isArray(stdLib.items)) {
      // 底部固定悬浮合计条（避开手机端底部导航栏，单行尺寸由 CSS .comp-sticky-bar 严格控制）
      const stickyBar = document.createElement("div");
      stickyBar.className = "comp-sticky-bar";
      const stickyText = document.createElement("span");
      stickyText.style.fontWeight = "700";
      stickyText.style.whiteSpace = "nowrap";
      stickyText.style.overflow = "hidden";
      stickyText.style.textOverflow = "ellipsis";
      const topBtn = document.createElement("button");
      topBtn.type = "button";
      topBtn.className = "btn btn-sm btn-primary";
      topBtn.style.flexShrink = "0";
      topBtn.textContent = "回到清单 / 保存 ↑";
      topBtn.addEventListener("click", function () {
        if (typeof global.scrollTo === "function") {
          global.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
      stickyBar.appendChild(stickyText);
      stickyBar.appendChild(topBtn);

      function refreshStickyBar() {
        const count = draft.items.length;
        stickyBar.hidden = count === 0;
        if (count > 0) {
          const calcNow = calculateTotals(draft.items);
          stickyText.textContent = "已选 " + count + " 项 · 合计 ¥" + App.Utils.formatMoney(calcNow.total);
        }
      }
      refreshStickyBar();
      wrap.appendChild(stickyBar);

      const filterCard = document.createElement("section");
      filterCard.className = "card";

      const stdTitle = document.createElement("h2");
      stdTitle.className = "card-title";
      stdTitle.style.marginBottom = "10px";
      stdTitle.textContent = "查找收费项目（按原表名称呈现）";
      filterCard.appendChild(stdTitle);

      const searchInput = document.createElement("input");
      searchInput.type = "search";
      searchInput.className = "form-control";
      searchInput.placeholder = "输入关键词秒搜（空格多词，如：波形 立柱 / 沥青 / 防撞垫）";
      searchInput.value = stdKeyword;
      searchInput.style.marginBottom = "8px";
      filterCard.appendChild(searchInput);

      // 高频快捷搜索胶囊（支持自定义增删与恢复默认）
      const quickChipRow = document.createElement("div");
      quickChipRow.className = "chip-scroll";
      quickChipRow.style.marginBottom = "10px";
      let quickBtns = [];

      function refreshQuickChips() {
        const cur = stdKeyword.trim();
        quickBtns.forEach(function (entry) {
          entry.btn.classList.toggle("is-active", cur === entry.tag);
        });
      }

      function renderQuickChipRow() {
        quickChipRow.textContent = "";
        quickBtns = [];
        loadCompQuickTags().forEach(function (tag) {
          const qBtn = document.createElement("button");
          qBtn.type = "button";
          qBtn.className = "chip-btn";
          qBtn.textContent = tag;
          qBtn.addEventListener("click", function () {
            const nextVal = stdKeyword.trim() === tag ? "" : tag;
            stdKeyword = nextVal;
            searchInput.value = nextVal;
            refreshQuickChips();
            renderMatchedList();
          });
          quickBtns.push({ tag: tag, btn: qBtn });
          quickChipRow.appendChild(qBtn);
        });

        const manageBtn = document.createElement("button");
        manageBtn.type = "button";
        manageBtn.className = "chip-btn";
        manageBtn.style.borderStyle = "dashed";
        manageBtn.textContent = "+ 自定义";
        manageBtn.addEventListener("click", function () {
          openCompQuickTagsModal(renderQuickChipRow);
        });
        quickChipRow.appendChild(manageBtn);
        refreshQuickChips();
      }
      renderQuickChipRow();
      filterCard.appendChild(quickChipRow);

      const docChips = document.createElement("div");
      docChips.className = "chip-scroll";
      docChips.style.marginBottom = "10px";
      [
        { id: "all", label: "全部两份文件" },
        { id: "gd2020", label: "2020指导标准（352号）" },
        { id: "gd1998", label: "1998标准及1999增补" }
      ].forEach(function (opt) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (stdDocFilter === opt.id ? " is-active" : "");
        btn.textContent = opt.label;
        btn.addEventListener("click", function () {
          stdDocFilter = opt.id;
          stdCategoryFilter = "全部";
          App.renderCurrentTab();
        });
        docChips.appendChild(btn);
      });
      filterCard.appendChild(docChips);

      const categories = stdLib.getCategories(stdDocFilter);
      const catSelect = document.createElement("select");
      catSelect.className = "form-control";
      const allOpt = document.createElement("option");
      allOpt.value = "全部";
      allOpt.textContent = "全部工程大类（" + categories.length + " 类）";
      catSelect.appendChild(allOpt);
      categories.forEach(function (cat) {
        const opt = document.createElement("option");
        opt.value = cat;
        opt.textContent = cat;
        catSelect.appendChild(opt);
      });
      catSelect.value = categories.indexOf(stdCategoryFilter) !== -1 ? stdCategoryFilter : "全部";
      catSelect.addEventListener("change", function () {
        stdCategoryFilter = catSelect.value;
        renderMatchedList();
      });
      filterCard.appendChild(catSelect);

      const rulesDetails = document.createElement("details");
      rulesDetails.className = "std-rules-details";
      const rulesSummary = document.createElement("summary");
      rulesSummary.textContent = "查看两份文件通用计赔说明（点击展开）";
      rulesDetails.appendChild(rulesSummary);

      stdLib.documents.forEach(function (doc) {
        if (stdDocFilter !== "all" && doc.id !== stdDocFilter) {
          return;
        }
        const docTitle = document.createElement("div");
        docTitle.style.marginTop = "8px";
        docTitle.style.fontWeight = "700";
        docTitle.style.color = "var(--text-main)";
        docTitle.textContent = doc.docNo + " · " + doc.title;
        rulesDetails.appendChild(docTitle);

        const ul = document.createElement("ul");
        doc.generalNotes.forEach(function (line) {
          const li = document.createElement("li");
          li.textContent = line;
          ul.appendChild(li);
        });
        rulesDetails.appendChild(ul);
      });
      filterCard.appendChild(rulesDetails);
      wrap.appendChild(filterCard);

      const countBar = document.createElement("div");
      countBar.className = "text-muted";
      countBar.style.padding = "0 4px";
      wrap.appendChild(countBar);

      const stdListBox = document.createElement("div");
      stdListBox.className = "section-stack";
      wrap.appendChild(stdListBox);

      function renderMatchedList() {
        stdListBox.textContent = "";
        const terms = stdKeyword
          .trim()
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);

        let matched = stdLib.items.filter(function (item) {
          if (stdDocFilter !== "all" && item.docId !== stdDocFilter) {
            return false;
          }
          if (stdCategoryFilter !== "全部" && item.category !== stdCategoryFilter) {
            return false;
          }
          if (terms.length === 0) {
            return true;
          }
          return terms.every(function (kw) {
            return item.searchIndex.indexOf(kw) !== -1;
          });
        });

        let fallbackHint = "";
        if (matched.length === 0 && stdKeyword.trim().toLowerCase() === "gr-sb-2e") {
          matched = stdLib.items.filter(function (item) {
            if (stdDocFilter !== "all" && item.docId !== stdDocFilter) {
              return false;
            }
            if (stdCategoryFilter !== "全部" && item.category !== stdCategoryFilter) {
              return false;
            }
            return item.searchIndex.indexOf("波形板") !== -1;
          });
          if (matched.length > 0) {
            fallbackHint = "（当前筛选范围无 Gr-SB-2E 直匹配，已自动匹配“波形板”）";
          }
        }

        countBar.textContent = "共匹配 " + matched.length + " 条收费项目" + fallbackHint;

        if (matched.length === 0) {
          stdListBox.appendChild(
            App.UI.createEmptyState("未找到匹配的收费项目", "可缩短关键词或切换至“全部两份文件”查询。")
          );
          return;
        }

        const fragment = document.createDocumentFragment();
        matched.forEach(function (item) {
          const cardKey = getStdCardKey(item);
          const card = document.createElement("article");
          card.className = "card";
          card.setAttribute("data-std-card-key", cardKey);

          const head = document.createElement("div");
          head.className = "card-header";

          const titleWrap = document.createElement("div");
          titleWrap.style.minWidth = "0";
          const h3 = document.createElement("h3");
          h3.className = "card-title";
          h3.textContent = item.name;
          titleWrap.appendChild(h3);

          const badgeRow = document.createElement("div");
          badgeRow.className = "badge-row";
          badgeRow.style.marginTop = "6px";
          badgeRow.appendChild(
            App.UI.createBadge(item.docShortName, item.docId === "gd2020" ? "primary" : "neutral")
          );
          badgeRow.appendChild(App.UI.createBadge("序号 " + item.code, "neutral"));
          if (item.group) {
            badgeRow.appendChild(App.UI.createBadge(item.group, "neutral"));
          }
          titleWrap.appendChild(badgeRow);
          head.appendChild(titleWrap);

          if (item.price !== null) {
            const priceEl = document.createElement("div");
            priceEl.className = "std-price";
            priceEl.textContent = "¥" + item.price;
            if (item.unit) {
              const unitSpan = document.createElement("span");
              unitSpan.className = "std-price-unit";
              unitSpan.textContent = "/" + item.unit;
              priceEl.appendChild(unitSpan);
            }
            head.appendChild(priceEl);
          } else {
            head.appendChild(App.UI.createBadge(item.priceText || "按实计算", "warning"));
          }
          card.appendChild(head);

          const meta = document.createElement("div");
          meta.className = "card-meta";
          const catSpan = document.createElement("span");
          catSpan.textContent = "大类：" + item.category;
          meta.appendChild(catSpan);
          if (item.spec) {
            const specSpan = document.createElement("span");
            specSpan.textContent = "规格/内容：" + item.spec;
            meta.appendChild(specSpan);
          }
          card.appendChild(meta);

          if (item.note) {
            const noteEl = document.createElement("p");
            noteEl.className = "card-note";
            noteEl.textContent = "备注：" + item.note;
            card.appendChild(noteEl);
          }

          const actions = document.createElement("div");
          actions.className = "card-actions";
          actions.style.display = "flex";
          actions.style.alignItems = "center";
          actions.style.justifyContent = "space-between";
          actions.style.gap = "8px";
          actions.style.flexWrap = "wrap";

          const existingIdx = findDraftItemIndexByStd(item);
          if (existingIdx === -1) {
            const addBtn = document.createElement("button");
            addBtn.type = "button";
            addBtn.className = "btn btn-sm btn-primary";
            addBtn.textContent = item.price !== null ? "+ 添加到计算清单" : "+ 添加（手填单价）";
            addBtn.addEventListener("click", function () {
              addStandardItem(item);
              rerenderPreservingCardAnchor(cardKey, card);
              App.UI.showToast("已添加：" + item.name, "success");
            });
            actions.appendChild(addBtn);
            card.appendChild(actions);
          } else {
            const draftRow = draft.items[existingIdx];
            if (!draftRow.pricingType) {
              draftRow.pricingType = "unit";
            }
            const addedBadge = App.UI.createBadge("已加入清单", "success");
            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "btn btn-sm btn-danger-outline";
            removeBtn.textContent = "移出";
            removeBtn.addEventListener("click", function () {
              draft.items.splice(existingIdx, 1);
              rerenderPreservingCardAnchor(cardKey, card);
            });
            actions.appendChild(addedBadge);
            actions.appendChild(removeBtn);
            card.appendChild(actions);

            // 原地展开轻量计价编辑区（与顶部「当前计算清单」共用同一份 draftRow，实时双向同步）
            const editorPanel = document.createElement("div");
            editorPanel.style.marginTop = "8px";
            editorPanel.style.padding = "10px";
            editorPanel.style.borderRadius = "10px";
            editorPanel.style.background = "var(--bg-subtle, rgba(29, 78, 216, 0.05))";
            editorPanel.style.border = "1px solid var(--border-color)";

            const modeSwitch = document.createElement("div");
            modeSwitch.className = "comp-mode-switch comp-mode-switch-3";
            const modeBtns = {};
            const fieldsWrap = document.createElement("div");
            const subLine = document.createElement("div");
            subLine.className = "line-subtotal";
            subLine.style.marginTop = "6px";

            function refreshEditorSubtotal() {
              const p = Math.max(0, Number(draftRow.unitPrice) || 0);
              if (draftRow.pricingType === "area") {
                const len = Math.max(0, Number(draftRow.length) || 0);
                const wid = Math.max(0, Number(draftRow.width) || 0);
                const area = App.Utils.roundMoney(len * wid);
                subLine.textContent =
                  "小计：¥" + App.Utils.formatMoney(App.Utils.roundMoney(p * area)) +
                  "（" + formatAreaFormula(len, wid, area) + "）";
              } else if (draftRow.pricingType === "volume") {
                const len = Math.max(0, Number(draftRow.length) || 0);
                const wid = Math.max(0, Number(draftRow.width) || 0);
                const hei = Math.max(0, Number(draftRow.height) || 0);
                const vol = App.Utils.roundMoney(len * wid * hei);
                subLine.textContent =
                  "小计：¥" + App.Utils.formatMoney(App.Utils.roundMoney(p * vol)) +
                  "（" + formatVolumeFormula(len, wid, hei, vol) + "）";
              } else {
                const q = Math.max(0, Number(draftRow.quantity) || 0);
                subLine.textContent = "小计：¥" + App.Utils.formatMoney(App.Utils.roundMoney(p * q));
              }
              updateTotalDisplay();
              refreshStickyBar();
            }

            function renderEditorFields() {
              fieldsWrap.textContent = "";
              PRICING_MODES.forEach(function (m) {
                if (modeBtns[m.key]) {
                  modeBtns[m.key].classList.toggle("is-active", draftRow.pricingType === m.key);
                }
              });

              const pInput = document.createElement("input");
              pInput.type = "number";
              pInput.inputMode = "decimal";
              pInput.min = "0";
              pInput.step = "0.01";
              pInput.className = "form-control";
              pInput.value = draftRow.unitPrice !== undefined ? String(draftRow.unitPrice) : "";
              pInput.placeholder =
                draftRow.pricingType === "area" ? "单价（元/㎡）" : draftRow.pricingType === "volume" ? "单价（元/m³）" : "单价（元）";
              pInput.addEventListener("input", function () {
                draftRow.unitPrice = pInput.value;
                refreshEditorSubtotal();
              });

              if (draftRow.pricingType === "area") {
                fieldsWrap.appendChild(App.UI.createFormGroup("单价（元/㎡）", pInput));
                const r = document.createElement("div");
                r.className = "form-row-2";
                const lIn = document.createElement("input");
                lIn.type = "number"; lIn.inputMode = "decimal"; lIn.min = "0"; lIn.step = "any"; lIn.className = "form-control";
                lIn.value = draftRow.length !== undefined ? String(draftRow.length) : "1";
                lIn.addEventListener("input", function () { draftRow.length = lIn.value; refreshEditorSubtotal(); });
                const wIn = document.createElement("input");
                wIn.type = "number"; wIn.inputMode = "decimal"; wIn.min = "0"; wIn.step = "any"; wIn.className = "form-control";
                wIn.value = draftRow.width !== undefined ? String(draftRow.width) : "1";
                wIn.addEventListener("input", function () { draftRow.width = wIn.value; refreshEditorSubtotal(); });
                r.appendChild(App.UI.createFormGroup("长（m）", lIn));
                r.appendChild(App.UI.createFormGroup("宽（m）", wIn));
                fieldsWrap.appendChild(r);
              } else if (draftRow.pricingType === "volume") {
                fieldsWrap.appendChild(App.UI.createFormGroup("单价（元/m³）", pInput));
                const r = document.createElement("div");
                r.className = "form-row-3";
                const lIn = document.createElement("input");
                lIn.type = "number"; lIn.inputMode = "decimal"; lIn.min = "0"; lIn.step = "any"; lIn.className = "form-control";
                lIn.value = draftRow.length !== undefined ? String(draftRow.length) : "1";
                lIn.addEventListener("input", function () { draftRow.length = lIn.value; refreshEditorSubtotal(); });
                const wIn = document.createElement("input");
                wIn.type = "number"; wIn.inputMode = "decimal"; wIn.min = "0"; wIn.step = "any"; wIn.className = "form-control";
                wIn.value = draftRow.width !== undefined ? String(draftRow.width) : "1";
                wIn.addEventListener("input", function () { draftRow.width = wIn.value; refreshEditorSubtotal(); });
                const hIn = document.createElement("input");
                hIn.type = "number"; hIn.inputMode = "decimal"; hIn.min = "0"; hIn.step = "any"; hIn.className = "form-control";
                hIn.value = draftRow.height !== undefined ? String(draftRow.height) : "1";
                hIn.addEventListener("input", function () { draftRow.height = hIn.value; refreshEditorSubtotal(); });
                r.appendChild(App.UI.createFormGroup("长（m）", lIn));
                r.appendChild(App.UI.createFormGroup("宽（m）", wIn));
                r.appendChild(App.UI.createFormGroup("高/厚（m）", hIn));
                fieldsWrap.appendChild(r);
              } else {
                const r = document.createElement("div");
                r.className = "form-row-2";
                const qtyWrap = document.createElement("div");
                qtyWrap.style.display = "flex";
                qtyWrap.style.alignItems = "center";
                qtyWrap.style.gap = "6px";
                const mBtn = document.createElement("button");
                mBtn.type = "button"; mBtn.className = "btn btn-sm btn-outline"; mBtn.textContent = "-"; mBtn.style.minWidth = "34px";
                const qIn = document.createElement("input");
                qIn.type = "number"; qIn.inputMode = "decimal"; qIn.min = "0"; qIn.step = "any"; qIn.className = "form-control";
                qIn.style.textAlign = "center";
                qIn.value = draftRow.quantity !== undefined ? String(draftRow.quantity) : "1";
                const pBtn = document.createElement("button");
                pBtn.type = "button"; pBtn.className = "btn btn-sm btn-primary"; pBtn.textContent = "+"; pBtn.style.minWidth = "34px";
                mBtn.addEventListener("click", function () {
                  const next = Math.max(0, App.Utils.roundMoney((Number(draftRow.quantity) || 0) - 1));
                  if (next <= 0) { draft.items.splice(existingIdx, 1); rerenderPreservingCardAnchor(cardKey, card); return; }
                  draftRow.quantity = String(next); qIn.value = draftRow.quantity; refreshEditorSubtotal();
                });
                pBtn.addEventListener("click", function () {
                  const next = App.Utils.roundMoney((Number(draftRow.quantity) || 0) + 1);
                  draftRow.quantity = String(next); qIn.value = draftRow.quantity; refreshEditorSubtotal();
                });
                qIn.addEventListener("input", function () {
                  const raw = qIn.value.trim();
                  if (raw === "") { draftRow.quantity = "0"; refreshEditorSubtotal(); return; }
                  const n = Number(raw);
                  if (!Number.isFinite(n) || n <= 0) { draft.items.splice(existingIdx, 1); rerenderPreservingCardAnchor(cardKey, card); return; }
                  draftRow.quantity = raw; refreshEditorSubtotal();
                });
                qtyWrap.appendChild(mBtn); qtyWrap.appendChild(qIn); qtyWrap.appendChild(pBtn);
                r.appendChild(App.UI.createFormGroup("单价（元）", pInput));
                r.appendChild(App.UI.createFormGroup("数量" + (draftRow.unit ? "（" + draftRow.unit + "）" : ""), qtyWrap));
                fieldsWrap.appendChild(r);
              }
              refreshEditorSubtotal();
            }

            PRICING_MODES.forEach(function (opt) {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "comp-mode-btn" + (draftRow.pricingType === opt.key ? " is-active" : "");
              btn.textContent = opt.label;
              btn.addEventListener("click", function () {
                draftRow.modeLocked = true;
                if (draftRow.pricingType !== opt.key) {
                  draftRow.pricingType = opt.key;
                  if (opt.key === "area" || opt.key === "volume") {
                    if (draftRow.length === undefined || draftRow.length === "") draftRow.length = "1";
                    if (draftRow.width === undefined || draftRow.width === "") draftRow.width = "1";
                  }
                  if (opt.key === "volume" && (draftRow.height === undefined || draftRow.height === "")) {
                    draftRow.height = "1";
                  }
                  renderEditorFields();
                }
              });
              modeBtns[opt.key] = btn;
              modeSwitch.appendChild(btn);
            });

            editorPanel.appendChild(modeSwitch);
            editorPanel.appendChild(fieldsWrap);
            editorPanel.appendChild(subLine);
            renderEditorFields();
            card.appendChild(editorPanel);
          }

          fragment.appendChild(card);
        });
        stdListBox.appendChild(fragment);
      }

      searchInput.addEventListener("input", function () {
        stdKeyword = searchInput.value;
        refreshQuickChips();
        renderMatchedList();
      });
      renderMatchedList();
    }

    // ==================== 3. 历史算价记录 ====================
    const shiftNameMap = { morning: "早班", middle: "中班", night: "晚班" };
    if ((data.compensations || []).length > 0) {
      const histHeadCard = document.createElement("section");
      histHeadCard.className = "card";
      const histTitle = document.createElement("h2");
      histTitle.className = "card-title";
      histTitle.textContent = "历史算价记录（" + data.compensations.length + "）";
      histHeadCard.appendChild(histTitle);
      wrap.appendChild(histHeadCard);

      data.compensations.forEach(function (rec) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const titleWrap = document.createElement("div");
        const title = document.createElement("h3");
        title.className = "card-title";
        title.textContent = App.Utils.formatDateTime(rec.createdAt) || "算价记录";
        titleWrap.appendChild(title);
        if (rec.shiftDate) {
          const linkTag = document.createElement("div");
          linkTag.className = "text-muted";
          linkTag.textContent =
            "已计入当班：" + rec.shiftDate + (rec.shiftKey ? " " + (shiftNameMap[rec.shiftKey] || "") : "");
          titleWrap.appendChild(linkTag);
        }
        head.appendChild(titleWrap);
        const badgeWrap = App.UI.el("div", { className: "badge-row" });
        const isClosed = rec.claimStatus === "已赔付结案";
        badgeWrap.appendChild(App.UI.createBadge(isClosed ? "已结案" : "待索赔", isClosed ? "success" : "warning"));
        if (rec.isInsurance) {
          badgeWrap.appendChild(App.UI.createBadge(rec.insuranceSettled ? "保险已理赔" : "保险理赔中", rec.insuranceSettled ? "success" : "primary"));
        }
        badgeWrap.appendChild(App.UI.createBadge("¥ " + App.Utils.formatMoney(rec.totalAmount), "primary"));
        head.appendChild(badgeWrap);
        card.appendChild(head);

        const detailBox = document.createElement("div");
        detailBox.className = "card-note";
        detailBox.style.marginTop = "0";
        detailBox.textContent = (rec.items || [])
          .map(function (it, i) {
            return i + 1 + ". " + it.name + "（" + formatLineDetail(it) + "）";
          })
          .join("\n");
        card.appendChild(detailBox);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const copyRecBtn = document.createElement("button");
        copyRecBtn.type = "button";
        copyRecBtn.className = "btn btn-sm btn-secondary";
        copyRecBtn.textContent = "复制明细";
        copyRecBtn.addEventListener("click", function () {
          App.Utils.copyText(buildReportText(rec)).then(function (ok) {
            App.UI.showToast(ok ? "已复制明细文本" : "复制失败", ok ? "success" : "error");
          });
        });

        const editRecBtn = document.createElement("button");
        editRecBtn.type = "button";
        editRecBtn.className = "btn btn-sm btn-outline";
        editRecBtn.textContent = "载入编辑";
        editRecBtn.addEventListener("click", function () {
          loadRecordIntoDraft(rec);
        });

        const delRecBtn = document.createElement("button");
        delRecBtn.type = "button";
        delRecBtn.className = "btn btn-sm btn-danger-outline";
        delRecBtn.textContent = "删除";
        delRecBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "确认删除",
            "确定要删除这条算价记录吗？若已计入当班路产赔偿，将同步扣减对应的宗数和金额。",
            {
              confirmText: "删除",
              danger: true
            }
          ).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const removedDate = rec.shiftDate || "";
            const removedShiftKey = rec.shiftKey || "";
            data.compensations = data.compensations.filter(function (c) {
              return c.id !== rec.id;
            });

            // 删除赔补偿记录后同步扣减当班路产赔偿宗数与金额，并级联清理证件照
            if (App.ImageStore && typeof App.ImageStore.deleteCaseDocImagesByCase === "function") {
              App.ImageStore.deleteCaseDocImagesByCase(rec.id).catch(function () {});
            }
            const shiftMod = App.Modules && App.Modules["shift-stats"];
            if (removedDate && removedShiftKey && shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
              shiftMod.syncCompensationToShiftLogs(removedDate, removedShiftKey);
            }

            App.commitData();
            App.UI.showToast(
              removedDate ? "已删除算价记录，已同步扣减当班路产赔偿" : "已删除算价记录",
              "info"
            );
          });
        });

        actions.appendChild(copyRecBtn);
        actions.appendChild(editRecBtn);
        actions.appendChild(delRecBtn);
        card.appendChild(actions);
        wrap.appendChild(card);
      });
    }

    container.appendChild(wrap);
  }

  /**
   * 将一条已保存赔补偿记录载入当前计算草稿，便于继续编辑。
   * @param {object} rec - 已保存记录
   * @returns {void}
   */
  function loadRecordIntoDraft(rec) {
    const dirs = getDefaultDirections();
    draft = {
      caseId: rec.id,
      editingId: rec.id,
      editingShiftDate: rec.shiftDate || "",
      editingShiftKey: rec.shiftKey || "",
      plateNo: rec.plateNo || "",
      direction: rec.direction || dirs[0] || "广西方向",
      stake: rec.stake || "",
      note: rec.note || "",
      partyName: rec.partyName || "",
      partyIdNo: rec.partyIdNo || "",
      partyGender: rec.partyGender || "",
      partyAge: rec.partyAge || "",
      partyAddress: rec.partyAddress || "",
      partyPhone: rec.partyPhone || "",
      ownerSameAsParty: Boolean(rec.ownerSameAsParty),
      ownerName: rec.ownerName || "",
      vehicleLocation: rec.vehicleLocation || "",
      ownerAddress: rec.ownerAddress || "",
      postcode: rec.postcode || "",
      idDocIds: Array.isArray(rec.idDocIds) ? rec.idDocIds.slice() : [],
      licenseDocIds: Array.isArray(rec.licenseDocIds) ? rec.licenseDocIds.slice() : [],
      vehicleSceneStatus: rec.vehicleSceneStatus === "offSite" ? "offSite" : "onSite",
      incidentDate: rec.incidentDate || "",
      incidentTimeHHmm: rec.incidentTimeHHmm || "",
      incidentTime: rec.incidentTime || "",
      vehicleType: rec.vehicleType || "",
      accidentCause: rec.accidentCause || "",
      selectedLanes: Array.isArray(rec.selectedLanes) ? rec.selectedLanes.slice() : [],
      vehicleScenePos: rec.vehicleScenePos || "",
      damageDesc: rec.damageDesc || "",
      items: (rec.items || []).map(function (it) {
        const mode =
          it.pricingType === "area" ? "area" : it.pricingType === "volume" ? "volume" : "unit";
        return {
          name: it.name || "",
          unit: it.unit || "",
          pricingType: mode,
          modeLocked: true,
          unitPrice: String(it.unitPrice),
          quantity: String(it.quantity),
          length: mode === "unit" ? "1" : String(it.length || 0),
          width: mode === "unit" ? "1" : String(it.width || 0),
          height: mode === "volume" ? String(it.height || 0) : "1"
        };
      })
    };
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 打开「已保存赔补偿记录」弹窗（按时间倒序展示，支持查看/复制明细、载入继续编辑、删除并同步当班统计及法律文书）。
   * @returns {void}
   */
  function openSavedRecordsModal() {
    const shiftNameMap = { morning: "早班", middle: "中班", night: "晚班" };
    const body = document.createElement("div");
    body.className = "section-stack";
    let closeModal = null;

    function renderList() {
      body.textContent = "";
      const data = App.getData();
      const sorted = (data.compensations || []).slice().sort(function (a, b) {
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      if (sorted.length === 0) {
        body.appendChild(
          App.UI.createEmptyState("暂无已保存的赔补偿记录", "在当前计算清单添加收费项目并点击「保存本单赔补偿」后会显示在这里。")
        );
        return;
      }

      // 顶部轻量看板：案件数 / 结案数 / 索赔率 / 结案率 / 保险案件
      const totalCases = sorted.length;
      const closedCases = sorted.filter(function (x) { return x && x.claimStatus === "已赔付结案"; }).length;
      const claimAmt = sorted.reduce(function (sum, x) { return sum + (Number(x.totalAmount) || 0); }, 0);
      const closedAmt = sorted.reduce(function (sum, x) {
        return sum + (x && x.claimStatus === "已赔付结案" ? Number(x.totalAmount) || 0 : 0);
      }, 0);
      const insList = sorted.filter(function (x) { return x && x.isInsurance; });
      const insSettled = insList.filter(function (x) { return x && x.insuranceSettled; });
      const insSettledAmt = insSettled.reduce(function (sum, x) { return sum + (Number(x.totalAmount) || 0); }, 0);
      const claimRate = totalCases > 0 ? "100" : "0";
      const closeRate = totalCases > 0 ? ((closedCases / totalCases) * 100).toFixed(1) : "0.0";

      const kpiGrid = App.UI.el("div", { className: "auto-stats-grid", style: { marginBottom: "6px" } },
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "案件 / 结案"),
          App.UI.el("strong", { className: "auto-stat-value" }, totalCases + " 宗 / " + closedCases + " 宗")
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "索赔率 / 结案率"),
          App.UI.el("strong", { className: "auto-stat-value" }, claimRate + "% / " + closeRate + "%")
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "结案金额 / 总额"),
          App.UI.el("strong", { className: "auto-stat-value" }, "¥" + App.Utils.formatMoney(closedAmt) + " / ¥" + App.Utils.formatMoney(claimAmt))
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "保险 / 已理赔"),
          App.UI.el("strong", { className: "auto-stat-value" }, insList.length + " 宗 / " + insSettled.length + " 宗（¥" + App.Utils.formatMoney(insSettledAmt) + "）")
        )
      );
      body.appendChild(kpiGrid);

      sorted.forEach(function (rec) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const titleWrap = document.createElement("div");
        titleWrap.style.minWidth = "0";
        const title = document.createElement("div");
        title.style.fontWeight = "700";
        title.style.fontSize = "14px";
        title.textContent =
          (rec.plateNo ? rec.plateNo + " · " : "") +
          (rec.stake ? (rec.direction || "") + rec.stake : App.Utils.formatDateTime(rec.createdAt) || "算价记录");
        titleWrap.appendChild(title);

        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.fontSize = "12px";
        const metaParts = [App.Utils.formatDateTime(rec.createdAt) || ""];
        metaParts.push(((rec.items || []).length) + " 项");
        if (rec.shiftDate) {
          metaParts.push(rec.shiftDate + (rec.shiftKey ? " " + (shiftNameMap[rec.shiftKey] || "") : ""));
        }
        sub.textContent = metaParts.filter(Boolean).join(" · ");
        titleWrap.appendChild(sub);

        head.appendChild(titleWrap);
        const badgeWrap = App.UI.el("div", { className: "badge-row" });
        const isClosed = rec.claimStatus === "已赔付结案";
        badgeWrap.appendChild(App.UI.createBadge(isClosed ? "已结案" : "待索赔", isClosed ? "success" : "warning"));
        if (rec.isInsurance) {
          badgeWrap.appendChild(App.UI.createBadge(rec.insuranceSettled ? "保险已理赔" : "保险理赔中", rec.insuranceSettled ? "success" : "primary"));
        }
        badgeWrap.appendChild(App.UI.createBadge("¥ " + App.Utils.formatMoney(rec.totalAmount), "primary"));
        head.appendChild(badgeWrap);
        card.appendChild(head);

        if (rec.partyName || rec.partyPhone) {
          const pInfo = document.createElement("div");
          pInfo.className = "text-muted";
          pInfo.style.fontSize = "12px";
          pInfo.style.marginBottom = "4px";
          pInfo.textContent =
            "当事人：" +
            [rec.partyName, rec.partyGender, rec.partyAge ? rec.partyAge + "岁" : "", rec.partyPhone]
              .filter(Boolean)
              .join(" · ");
          card.appendChild(pInfo);
        }

        const recIdDocs = Array.isArray(rec.idDocIds) ? rec.idDocIds : [];
        const recLicDocs = Array.isArray(rec.licenseDocIds) ? rec.licenseDocIds : [];
        if (recIdDocs.length > 0 || recLicDocs.length > 0) {
          const docsWrap = document.createElement("div");
          docsWrap.style.marginBottom = "6px";
          if (recIdDocs.length > 0) {
            docsWrap.appendChild(createDocThumbGrid(recIdDocs, "身份证照片"));
          }
          if (recLicDocs.length > 0) {
            docsWrap.appendChild(createDocThumbGrid(recLicDocs, "驾驶证/行驶证照片"));
          }
          card.appendChild(docsWrap);
        }

        if (rec.note) {
          const noteEl = document.createElement("div");
          noteEl.className = "text-muted";
          noteEl.style.fontSize = "12px";
          noteEl.style.marginBottom = "6px";
          noteEl.textContent = "备注：" + rec.note;
          card.appendChild(noteEl);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.paddingTop = "6px";

        const toggleCloseBtn = App.UI.el("button", {
          type: "button",
          className: rec.claimStatus === "已赔付结案" ? "btn btn-sm btn-outline" : "btn btn-sm btn-primary",
          onclick: function () {
            rec.claimStatus = rec.claimStatus === "已赔付结案" ? "待索赔" : "已赔付结案";
            rec.updatedAt = Date.now();
            App.commitData();
            renderList();
            App.UI.showToast(rec.claimStatus === "已赔付结案" ? "已标记为已赔付结案" : "已恢复为待索赔", "success");
          }
        }, rec.claimStatus === "已赔付结案" ? "撤回结案" : "标记结案");
        ops.appendChild(toggleCloseBtn);

        if (rec.isInsurance) {
          const toggleInsBtn = App.UI.el("button", {
            type: "button",
            className: rec.insuranceSettled ? "btn btn-sm btn-outline" : "btn btn-sm btn-secondary",
            onclick: function () {
              rec.insuranceSettled = !rec.insuranceSettled;
              rec.updatedAt = Date.now();
              App.commitData();
              renderList();
              App.UI.showToast(rec.insuranceSettled ? "已标记为保险已理赔" : "已改为保险理赔中", "success");
            }
          }, rec.insuranceSettled ? "取消已理赔" : "标记已理赔");
          ops.appendChild(toggleInsBtn);
        }

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-secondary";
        copyBtn.textContent = "复制汇总与笔录";
        copyBtn.addEventListener("click", function () {
          openSummaryExportModal(rec);
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "载入继续编辑";
        editBtn.addEventListener("click", function () {
          if (typeof closeModal === "function") {
            closeModal();
          }
          loadRecordIntoDraft(rec);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "确认删除",
            "确定要删除这条赔补偿记录吗？删除后将同步扣减本班路产赔偿统计及法律文书计数。",
            { confirmText: "删除", danger: true }
          ).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const curData = App.getData();
            const removedDate = rec.shiftDate || "";
            const removedShiftKey = rec.shiftKey || "";
            curData.compensations = (curData.compensations || []).filter(function (c) {
              return c.id !== rec.id;
            });
            if (App.ImageStore && typeof App.ImageStore.deleteCaseDocImagesByCase === "function") {
              App.ImageStore.deleteCaseDocImagesByCase(rec.id).catch(function () {});
            }
            const shiftMod = App.Modules && App.Modules["shift-stats"];
            if (removedDate && removedShiftKey && shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
              shiftMod.syncCompensationToShiftLogs(removedDate, removedShiftKey);
            }
            App.commitData();
            renderList();
            App.UI.showToast(
              removedDate ? "已删除记录，并同步扣减本班赔偿及法律文书" : "已删除记录",
              "info"
            );
          });
        });

        ops.appendChild(copyBtn);
        ops.appendChild(editBtn);
        ops.appendChild(delBtn);
        card.appendChild(ops);
        body.appendChild(card);
      });
    }

    renderList();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";
    closeModal = App.UI.openModal({
      title: "已保存赔补偿记录",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", closeModal);
  }

  /**
   * 供右下角悬浮 + 按钮调用：新增一条空白赔补偿项目行并滚动到顶部。
   * @returns {void}
   */
  function addEmptyItem() {
    draft.items.push({
      name: "",
      unit: "",
      pricingType: "unit",
      modeLocked: false,
      unitPrice: "",
      quantity: "1",
      length: "1",
      width: "1",
      height: "1"
    });
    App.renderCurrentTab();
    global.scrollTo(0, 0);
    App.UI.showToast("已新增项目行", "info");
  }

  App.Modules = App.Modules || {};
  App.Modules.compensation = {
    render: render,
    calculateTotals: calculateTotals,
    detectPricingType: detectPricingType,
    buildReportText: buildReportText,
    formatAreaFormula: formatAreaFormula,
    formatVolumeFormula: formatVolumeFormula,
    addEmptyItem: addEmptyItem,
    openSavedRecordsModal: openSavedRecordsModal,
    buildDamageListText: buildDamageListText,
    buildSystemEntryText: buildSystemEntryText,
    buildInspectionRecordText: buildInspectionRecordText,
    formatIncidentTimeCN: formatIncidentTimeCN,
    openSummaryExportModal: openSummaryExportModal
  };
})(window);
