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

  // 快捷标签管理已独立拆至 js/modules/compensation-tags.js
  function _ctg() { return (App.Modules && App.Modules["compensation-tags"]) || {}; }
  function loadCompQuickTags() { return _ctg().loadCompQuickTags ? _ctg().loadCompQuickTags.apply(null, arguments) : []; }
  function saveCompQuickTags() { return _ctg().saveCompQuickTags ? _ctg().saveCompQuickTags.apply(null, arguments) : undefined; }
  function openCompQuickTagsModal() { return _ctg().openCompQuickTagsModal ? _ctg().openCompQuickTagsModal.apply(null, arguments) : undefined; }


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
      customInspectResultText: "",
      inspectTemplateId: "",
      inspectResultDirty: false,
      items: []
    };
  }

  // ==================== 精确十进制计算引擎（BigInt，零浮点误差，严禁进位） ====================

  function parseDecimalParts(val) {
    var s = String(val === null || val === undefined ? "" : val).trim();
    if (!s) return { neg: false, digits: "0", scale: 0 };
    var neg = s[0] === "-";
    if (neg || s[0] === "+") s = s.slice(1);
    // 兼容科学计数法
    if (/[eE]/.test(s)) {
      var n = Number(val);
      if (!Number.isFinite(n)) return { neg: false, digits: "0", scale: 0 };
      s = n.toFixed(12).replace(/\.?0+$/, "");
      if (s[0] === "-") { neg = true; s = s.slice(1); }
    }
    var clean = s.replace(/[^\d.]/g, "");
    if (!clean || clean === ".") return { neg: false, digits: "0", scale: 0 };
    var dotIdx = clean.indexOf(".");
    if (dotIdx === -1) {
      return { neg: neg, digits: clean.replace(/^0+/, "") || "0", scale: 0 };
    }
    var intPart = clean.slice(0, dotIdx);
    var fracPart = clean.slice(dotIdx + 1).replace(/\./g, "").replace(/0+$/, "");
    var digits = (intPart + fracPart).replace(/^0+/, "") || "0";
    return { neg: neg && digits !== "0", digits: digits, scale: fracPart.length };
  }

  function decimalStrFromBigInt(bi, scale) {
    var neg = bi < 0n;
    var absStr = (neg ? -bi : bi).toString();
    if (scale <= 0) return (neg ? "-" : "") + absStr;
    if (absStr.length <= scale) {
      absStr = "0".repeat(scale - absStr.length + 1) + absStr;
    }
    var intPart = absStr.slice(0, absStr.length - scale);
    var fracPart = absStr.slice(absStr.length - scale).replace(/0+$/, "");
    return (neg ? "-" : "") + (fracPart ? (intPart + "." + fracPart) : intPart);
  }

  /**
   * 精确十进制乘法（BigInt 整数移位，消除 0.1*0.2 等 IEEE 754 浮点误差，不进位）。
   */
  function exactMul(a, b) {
    if (typeof BigInt !== "function") {
      return Number((Number(a) * Number(b)).toPrecision(12));
    }
    var pa = parseDecimalParts(a);
    var pb = parseDecimalParts(b);
    if (pa.digits === "0" || pb.digits === "0") return 0;
    var prod = BigInt(pa.digits) * BigInt(pb.digits);
    if (pa.neg !== pb.neg) prod = -prod;
    var resStr = decimalStrFromBigInt(prod, pa.scale + pb.scale);
    return Number(resStr);
  }

  /**
   * 精确十进制求和（BigInt 对齐最大小数位整数累加，不进位）。
   */
  function exactAdd(nums) {
    var list = Array.isArray(nums) ? nums : [];
    if (list.length === 0) return 0;
    if (typeof BigInt !== "function") {
      return Number(list.reduce(function (s, x) { return s + (Number(x) || 0); }, 0).toPrecision(12));
    }
    var parts = list.map(parseDecimalParts);
    var maxScale = parts.reduce(function (m, p) { return Math.max(m, p.scale); }, 0);
    var sum = 0n;
    parts.forEach(function (p) {
      var scaled = BigInt(p.digits + "0".repeat(maxScale - p.scale));
      sum += p.neg ? -scaled : scaled;
    });
    return Number(decimalStrFromBigInt(sum, maxScale));
  }

  /**
   * 精确小数格式化（最多 maxDecimals 位，默认 6 位；去除末尾无效 0，严禁四舍五入进位）。
   */
  function formatExactDecimal(val, maxDecimals) {
    var maxD = Number.isInteger(maxDecimals) && maxDecimals >= 0 ? maxDecimals : 6;
    var p = parseDecimalParts(val);
    if (p.digits === "0") return "0";
    var raw = decimalStrFromBigInt(p.neg ? -BigInt(p.digits) : BigInt(p.digits), p.scale);
    var dotIdx = raw.indexOf(".");
    if (dotIdx === -1) return raw;
    var intPart = raw.slice(0, dotIdx);
    var fracPart = raw.slice(dotIdx + 1).slice(0, maxD).replace(/0+$/, "");
    return fracPart ? (intPart + "." + fracPart) : intPart;
  }

  var DIMENSION_MUL_KEY = "luzheng_dimension_multiply_symbol_v1";
  var DIMENSION_MUL_ALLOWED = ["×", "X", "x", "*"];

  function getDimensionMultiplySymbol(squadCfg) {
    try {
      var saved = localStorage.getItem(DIMENSION_MUL_KEY);
      if (saved && DIMENSION_MUL_ALLOWED.indexOf(saved) !== -1) return saved;
    } catch (_) {}
    var cfgSym = squadCfg && squadCfg.dimensionMultiplySymbol;
    if (cfgSym && DIMENSION_MUL_ALLOWED.indexOf(cfgSym) !== -1) return cfgSym;
    return "×";
  }

  /**
   * 全链路统一赔补偿单项导出格式化（支持可配置尺寸乘号，绝不省略单位与长宽高，严禁进位）。
   */
  function formatCompensationItemExport(item, options) {
    var it = item || {};
    var opts = options || {};
    var mulSym = (opts.dimensionMultiplySymbol && DIMENSION_MUL_ALLOWED.indexOf(opts.dimensionMultiplySymbol) !== -1)
      ? opts.dimensionMultiplySymbol
      : getDimensionMultiplySymbol();
    var name = String(it.name || "未命名项目").trim();
    var L = Number(it.length) > 0 ? Number(it.length) : 0;
    var W = Number(it.width) > 0 ? Number(it.width) : 0;
    var H = Number(it.height) > 0 ? Number(it.height) : 0;
    var dimParts = [];
    if (L > 0) dimParts.push("长" + formatExactDecimal(L) + "米");
    if (W > 0) dimParts.push("宽" + formatExactDecimal(W) + "米");
    if (H > 0) dimParts.push("高" + formatExactDecimal(H) + "米");

    var geomSuffix = "";
    var defaultUnit = String(it.unit || "").trim();
    if (dimParts.length === 3) {
      var vol = exactMul(exactMul(L, W), H);
      geomSuffix = "，体积" + formatExactDecimal(vol) + "m³";
      if (!defaultUnit) defaultUnit = "m³";
    } else if (dimParts.length === 2) {
      var d1 = L > 0 ? L : W;
      var d2 = L > 0 ? (W > 0 ? W : H) : H;
      var area = exactMul(d1, d2);
      geomSuffix = "，面积" + formatExactDecimal(area) + "㎡";
      if (!defaultUnit) defaultUnit = "㎡";
    } else if (!defaultUnit) {
      defaultUnit = it.pricingType === "area" ? "㎡" : (it.pricingType === "volume" ? "m³" : "项");
    }

    var dimStr = dimParts.length > 0 ? ("（" + dimParts.join(mulSym) + geomSuffix + "）") : "";
    if (opts.damageListOnly) {
      return dimParts.length >= 2
        ? (name + dimStr)
        : (name + dimStr + formatExactDecimal(it.quantity !== undefined ? it.quantity : 0) + defaultUnit);
    }

    var qtyVal = it.quantity !== undefined && it.quantity !== "" ? Number(it.quantity) : 0;
    var priceVal = Number(it.unitPrice) || 0;
    var subVal = it.subtotal !== undefined && it.subtotal !== ""
      ? Number(it.subtotal)
      : exactMul(priceVal, qtyVal);
    if (opts.includePrice === false) {
      return name + dimStr + " " + formatExactDecimal(qtyVal) + defaultUnit;
    }
    return name + dimStr + " " + formatExactDecimal(qtyVal) + defaultUnit +
      " \u00D7 ¥" + formatExactDecimal(priceVal) +
      " = ¥" + formatExactDecimal(subVal);
  }

  /**
   * 格式化 {损坏清单}（强制使用标准乘号 ×，不省略单位与长宽高，不进位）。
   * @param {Array<object>} items - 规范化明细数组
   * @returns {string}
   */
  function buildDamageListText(items) {
    return (items || [])
      .filter(function (it) {
        return it && String(it.name || "").trim();
      })
      .map(function (it) {
        return formatCompensationItemExport(it, { damageListOnly: true });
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

  // 案件时间链校验、勘验笔录双模板与汇总导出已独立拆至 js/modules/compensation-timeline.js
  function _ct() { return (App.Modules && App.Modules["compensation-timeline"]) || {}; }
  function buildInspectionRecordText() { return _ct().buildInspectionRecordText ? _ct().buildInspectionRecordText.apply(null, arguments) : undefined; }
  function toDateTimeLocalVal() { return _ct().toDateTimeLocalVal ? _ct().toDateTimeLocalVal.apply(null, arguments) : undefined; }
  function formatCnCaseTime() { return _ct().formatCnCaseTime ? _ct().formatCnCaseTime.apply(null, arguments) : undefined; }
  function validateCaseTimeline() { return _ct().validateCaseTimeline ? _ct().validateCaseTimeline.apply(null, arguments) : undefined; }
  function openCaseTimelineModal() { return _ct().openCaseTimelineModal ? _ct().openCaseTimelineModal.apply(null, arguments) : undefined; }
  function openSummaryExportModal() { return _ct().openSummaryExportModal ? _ct().openSummaryExportModal.apply(null, arguments) : undefined; }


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
    return formatExactDecimal(Math.max(0, Number(num) || 0), 6);
  }

  function formatAreaFormula(length, width, area) {
    return formatDimension(length) + "m \u00D7 " + formatDimension(width) + "m = " + formatExactDecimal(area, 6) + "㎡";
  }

  function formatVolumeFormula(length, width, height, volume) {
    return (
      formatDimension(length) +
      "m \u00D7 " +
      formatDimension(width) +
      "m \u00D7 " +
      formatDimension(height) +
      "m = " +
      formatExactDecimal(volume, 6) +
      "m³"
    );
  }

  /**
   * 计算全部明细行的精确小计与总赔偿金额（BigInt 十进制精确算量，严禁进位）。
   * @param {Array<object>} items - 明细行数组
   * @returns {{normalizedItems: Array<object>, total: number}} 规范化明细与总计
   */
  function calculateTotals(items) {
    const subtotals = [];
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
        qty = exactMul(length, width);
      } else if (pricingType === "volume") {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        height = Math.max(0, Number(row.height) || 0);
        qty = exactMul(exactMul(length, width), height);
      } else {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        height = Math.max(0, Number(row.height) || 0);
        qty = Math.max(0, Number(row.quantity) || 0);
      }

      const subtotal = exactMul(price, qty);
      subtotals.push(subtotal);
      return {
        name: String(row.name || "").trim(),
        unit: pricingType === "area" ? "㎡" : pricingType === "volume" ? "m³" : (String(row.unit || "").trim() || "项"),
        pricingType: pricingType,
        length: length,
        width: width,
        height: height,
        unitPrice: price,
        quantity: qty,
        subtotal: subtotal
      };
    });
    return { normalizedItems: normalizedItems, total: exactAdd(subtotals) };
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
      lines.push(formatCompensationItemExport(item, { includePrice: true }));
    });
    lines.push("");
    const adjVal = Number(record.adjustAmount) || 0;
    if (adjVal !== 0) {
      const rawTot = record.rawTotal !== undefined ? Number(record.rawTotal) : exactAdd([record.totalAmount, -adjVal]);
      const adjSign = adjVal > 0 ? "+" : "-";
      lines.push("原明细合计：¥" + formatExactDecimal(rawTot, 6));
      lines.push("金额微调：" + adjSign + "¥" + formatExactDecimal(Math.abs(adjVal), 6) + (record.adjustNote ? ("（" + String(record.adjustNote).trim() + "）") : ""));
    }
    lines.push("合计赔偿金额：¥" + formatExactDecimal(record.totalAmount, 6));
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
    if (typeof App.runSilentCasePiiPurge === "function") {
      App.runSilentCasePiiPurge();
    }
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
    const totalAdjustHintEl = document.createElement("span");
    totalAdjustHintEl.className = "comp-adjust-hint";

    function computeAdjustedTotal(rawTotal) {
      const adj = Number(draft.adjustAmount) || 0;
      const finalVal = exactAdd([rawTotal, adj]);
      return finalVal < 0 ? 0 : finalVal;
    }

    let refreshStickyBar = null;
    function updateTotalDisplay() {
      const calc = calculateTotals(draft.items);
      const adj = Number(draft.adjustAmount) || 0;
      const finalTotal = computeAdjustedTotal(calc.total);
      totalValueEl.textContent = "¥ " + formatExactDecimal(finalTotal, 6);
      if (adj !== 0) {
        totalAdjustHintEl.textContent = "原 ¥" + formatExactDecimal(calc.total, 6) + " · 微调 " + (adj > 0 ? "+" : "-") + "¥" + formatExactDecimal(Math.abs(adj), 6);
        totalAdjustHintEl.hidden = false;
      } else {
        totalAdjustHintEl.textContent = "";
        totalAdjustHintEl.hidden = true;
      }
      if (typeof refreshStickyBar === "function") {
        refreshStickyBar();
      }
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
    plateInput.placeholder = "车牌号（选填，如粤A00001）";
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

    const plateGroupEl = App.UI.createFormGroup("车牌号", plateInput);
    plateGroupEl.setAttribute("data-sensitive-accident", "true");
    caseRow1.appendChild(plateGroupEl);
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
    const noteGroupEl = App.UI.createFormGroup("案件备注（选填）", noteInput);
    caseRow2.appendChild(noteGroupEl);
    caseInfoBox.appendChild(caseRow2);

    // 可折叠：当事人与证件管理（对齐业务系统字段 + 本地 IndexedDB 证件存档 + 可选本地 OCR）
    const partyDetails = document.createElement("details");
    partyDetails.className = "issue-collapse-filter";
    partyDetails.setAttribute("data-sensitive-accident", "true");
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
          kwInput.placeholder = "关键词搜省/市/区县或邮编（如：510000）";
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
      idFileInput.hidden = true;

      const idUploadBtn = document.createElement("button");
      idUploadBtn.type = "button";
      idUploadBtn.className = "btn btn-sm btn-outline";
      idUploadBtn.style.display = "none";
      idUploadBtn.textContent = "已停用图片上传";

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
        if (App.PiiGuard?.blockSensitiveWrite({ idDocIds: files })) return;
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
      licFileInput.hidden = true;

      const licUploadBtn = document.createElement("button");
      licUploadBtn.type = "button";
      licUploadBtn.className = "btn btn-sm btn-outline";
      licUploadBtn.style.display = "none";
      licUploadBtn.textContent = "已停用图片上传";

      licFileInput.addEventListener("change", function () {
        const files = Array.from(licFileInput.files || []);
        licFileInput.value = "";
        if (!files.length || !App.ImageStore) {
          return;
        }
        if (App.PiiGuard?.blockSensitiveWrite({ idDocIds: files })) return;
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
      if (typeof applySelectedInspectTpl === "function" && !draft.inspectResultDirty) {
        applySelectedInspectTpl(false);
      }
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
    const causeList = App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("accidentCauses")
      : ACCIDENT_CAUSES;
    causeList.forEach(function (c) {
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

    // 勘验情况及结果（内置 2 套模板 + 自定义模板管理 + 手改保护）
    const INSPECT_TPL_KEY = "luzheng_inspect_templates_v1";
    const BUILTIN_INSPECT_TPLS = [
      {
        id: "builtin_onsite",
        name: "车辆在现场（默认）",
        content: "当事人{当事人}于{事发时间}驾驶{车牌}{车型}行至{地点}，{事故原因}导致损坏公路路产，{现场位置}。经现场勘查，损坏路产如下：{路产明细}，路产损失费共计{总金额}元。"
      },
      {
        id: "builtin_offsite",
        name: "车辆不在现场（默认）",
        content: "当事人{当事人}于{事发时间}驾驶{车牌}{车型}行至{地点}，{事故原因}导致损坏公路路产，车辆已驶离现场。经核查，损坏路产如下：{路产明细}，路产损失费共计{总金额}元。"
      }
    ];
    function loadInspectTpls() {
      try {
        const raw = localStorage.getItem(INSPECT_TPL_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }
    function saveInspectTpls(list) {
      try {
        localStorage.setItem(INSPECT_TPL_KEY, JSON.stringify(list));
      } catch (_) {}
    }
    function renderInspectDraft(tplContent) {
      const calc = calculateTotals(draft.items);
      const totalExact = formatExactDecimal(computeAdjustedTotal(calc.total), 6);
      const damageList = buildDamageListText(draft.items);
      const loc = [draft.direction || "", draft.stake || ""].filter(Boolean).join("");
      const timeStr = formatIncidentTimeCN(
        draft.incidentDate || getTargetShiftContext().date,
        draft.incidentTimeHHmm,
        draft.incidentTime
      );
      return String(tplContent || "")
        .replace(/\{事发时间\}/g, timeStr || "___")
        .replace(/\{当事人\}/g, String(draft.partyName || "").trim() || "___")
        .replace(/\{车牌\}/g, String(draft.plateNo || "").trim() || "___")
        .replace(/\{车型\}/g, String(draft.vehicleType || "").trim())
        .replace(/\{地点\}/g, loc || "___")
        .replace(/\{事故原因\}/g, String(draft.accidentCause || "").trim() || "因驾驶不当撞向防护栏")
        .replace(/\{现场位置\}/g, String(draft.vehicleScenePos || "").trim() || "停在应急车道")
        .replace(/\{路产明细\}/g, damageList || "无")
        .replace(/\{总金额\}/g, totalExact);
    }

    const inspectBox = document.createElement("div");
    inspectBox.className = "section-stack";
    inspectBox.style.cssText = "margin-top:8px;padding-top:8px;border-top:1px solid var(--border);gap:6px;";
    const inspectHead = document.createElement("div");
    inspectHead.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
    const inspectSel = document.createElement("select");
    inspectSel.className = "form-control";
    inspectSel.style.flex = "1";
    const regenBtn = document.createElement("button");
    regenBtn.type = "button";
    regenBtn.className = "btn btn-sm btn-secondary";
    regenBtn.textContent = "重新生成初稿";
    const manageTplBtn = document.createElement("button");
    manageTplBtn.type = "button";
    manageTplBtn.className = "btn btn-sm btn-outline";
    manageTplBtn.textContent = "管理模板";
    const inspectTa = document.createElement("textarea");
    inspectTa.className = "form-control";
    inspectTa.rows = 3;
    inspectTa.placeholder = "可自由编辑勘验情况及结果；手动修改后不会自动覆盖。";

    function getAllInspectTpls() {
      return BUILTIN_INSPECT_TPLS.concat(loadInspectTpls());
    }
    function refreshInspectSel() {
      const all = getAllInspectTpls();
      inspectSel.innerHTML = "";
      all.forEach(function (t) {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.name;
        inspectSel.appendChild(opt);
      });
      const wanted = draft.inspectTemplateId || (draft.vehicleSceneStatus === "offSite" ? "builtin_offsite" : "builtin_onsite");
      if (all.some(function (t) { return t.id === wanted; })) {
        inspectSel.value = wanted;
      }
      draft.inspectTemplateId = inspectSel.value;
    }
    function applySelectedInspectTpl(force) {
      if (!force && draft.inspectResultDirty) return;
      const all = getAllInspectTpls();
      const tpl = all.find(function (t) { return t.id === inspectSel.value; }) || BUILTIN_INSPECT_TPLS[0];
      const text = renderInspectDraft(tpl.content);
      inspectTa.value = text;
      draft.customInspectResultText = text;
      if (force) draft.inspectResultDirty = false;
    }

    refreshInspectSel();
    if (draft.customInspectResultText) {
      inspectTa.value = draft.customInspectResultText;
    } else {
      applySelectedInspectTpl(false);
    }

    inspectSel.addEventListener("change", function () {
      draft.inspectTemplateId = inspectSel.value;
      if (!draft.inspectResultDirty) applySelectedInspectTpl(false);
    });
    inspectTa.addEventListener("input", function () {
      draft.customInspectResultText = inspectTa.value;
      draft.inspectResultDirty = true;
    });
    regenBtn.addEventListener("click", function () {
      applySelectedInspectTpl(true);
      App.UI.showToast("已按所选模板重新生成初稿", "success");
    });
    manageTplBtn.addEventListener("click", function () {
      const mBody = document.createElement("div");
      mBody.className = "section-stack";
      const mulRow = document.createElement("div");
      mulRow.style.cssText = "display:flex;align-items:center;gap:8px;";
      const mulLabel = document.createElement("label");
      mulLabel.style.cssText = "font-size:13px;font-weight:600;white-space:nowrap;";
      mulLabel.textContent = "尺寸乘号格式";
      const mulSel = document.createElement("select");
      mulSel.className = "form-control";
      mulSel.style.cssText = "flex:1;";
      [
        { value: "×", label: "×（默认）" },
        { value: "X", label: "X" },
        { value: "x", label: "x" },
        { value: "*", label: "*" }
      ].forEach(function (optItem) {
        const opt = document.createElement("option");
        opt.value = optItem.value;
        opt.textContent = optItem.label;
        mulSel.appendChild(opt);
      });
      mulSel.value = getDimensionMultiplySymbol();
      mulSel.addEventListener("change", function () {
        try {
          localStorage.setItem(DIMENSION_MUL_KEY, mulSel.value);
        } catch (_) {}
        if (!draft.inspectResultDirty) {
          applySelectedInspectTpl(false);
        }
        App.UI.showToast("尺寸乘号格式已更新为 " + mulSel.value, "success");
      });
      mulRow.appendChild(mulLabel);
      mulRow.appendChild(mulSel);
      mBody.appendChild(mulRow);
      const listWrap = document.createElement("div");
      listWrap.className = "section-stack";
      const nameIn = document.createElement("input");
      nameIn.type = "text";
      nameIn.className = "form-control";
      nameIn.placeholder = "自定义模板名称";
      const contentIn = document.createElement("textarea");
      contentIn.className = "form-control";
      contentIn.rows = 3;
      contentIn.placeholder = "支持占位符：{事发时间} {当事人} {车牌} {车型} {地点} {事故原因} {现场位置} {路产明细} {总金额}";
      const addTplBtn = document.createElement("button");
      addTplBtn.type = "button";
      addTplBtn.className = "btn btn-sm btn-primary";
      addTplBtn.textContent = "保存为自定义模板";
      let editingId = "";

      function drawCustomList() {
        listWrap.innerHTML = "";
        const custom = loadInspectTpls();
        if (!custom.length) {
          const empty = document.createElement("div");
          empty.className = "text-muted";
          empty.style.fontSize = "12px";
          empty.textContent = "暂无自定义模板";
          listWrap.appendChild(empty);
          return;
        }
        custom.forEach(function (tpl) {
          const row = document.createElement("div");
          row.className = "card";
          row.style.cssText = "padding:8px 10px;display:flex;flex-direction:column;gap:4px;";
          const title = document.createElement("strong");
          title.textContent = tpl.name;
          const preview = document.createElement("div");
          preview.className = "text-muted";
          preview.style.fontSize = "12px";
          preview.textContent = tpl.content;
          const ops = document.createElement("div");
          ops.style.cssText = "display:flex;gap:6px;";
          const editB = document.createElement("button");
          editB.type = "button";
          editB.className = "btn btn-sm btn-outline";
          editB.textContent = "编辑";
          editB.addEventListener("click", function () {
            editingId = tpl.id;
            nameIn.value = tpl.name;
            contentIn.value = tpl.content;
            addTplBtn.textContent = "更新模板";
          });
          const delB = document.createElement("button");
          delB.type = "button";
          delB.className = "btn btn-sm btn-danger-outline";
          delB.textContent = "删除";
          delB.addEventListener("click", function () {
            saveInspectTpls(loadInspectTpls().filter(function (x) { return x.id !== tpl.id; }));
            drawCustomList();
            refreshInspectSel();
          });
          ops.appendChild(editB);
          ops.appendChild(delB);
          row.appendChild(title);
          row.appendChild(preview);
          row.appendChild(ops);
          listWrap.appendChild(row);
        });
      }
      addTplBtn.addEventListener("click", function () {
        const nm = nameIn.value.trim();
        const ct = contentIn.value.trim();
        if (!nm || !ct) {
          App.UI.showToast("请填写模板名称和内容", "warning");
          return;
        }
        const custom = loadInspectTpls();
        if (editingId) {
          const hit = custom.find(function (x) { return x.id === editingId; });
          if (hit) { hit.name = nm; hit.content = ct; }
          editingId = "";
          addTplBtn.textContent = "保存为自定义模板";
        } else {
          custom.push({ id: "custom_" + Date.now().toString(36), name: nm, content: ct });
        }
        saveInspectTpls(custom);
        nameIn.value = "";
        contentIn.value = "";
        drawCustomList();
        refreshInspectSel();
        App.UI.showToast("模板已保存", "success");
      });
      drawCustomList();
      mBody.appendChild(listWrap);
      mBody.appendChild(App.UI.createFormGroup("模板名称", nameIn));
      mBody.appendChild(App.UI.createFormGroup("模板内容", contentIn));
      mBody.appendChild(addTplBtn);
      App.UI.openModal({ title: "管理勘验笔录模板", bodyEl: mBody });
    });

    inspectHead.appendChild(inspectSel);
    inspectHead.appendChild(regenBtn);
    inspectHead.appendChild(manageTplBtn);
    inspectBox.appendChild(App.UI.createFormGroup("勘验情况及结果（初稿生成 / 手改保护）", inspectHead));
    inspectBox.appendChild(inspectTa);
    partyStack.appendChild(inspectBox);

    partyDetails.appendChild(partyStack);
    caseInfoBox.appendChild(partyDetails);
    calcCard.appendChild(caseInfoBox);

    // 总赔偿金额高亮区
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    const totalLabelWrap = document.createElement("div");
    totalLabelWrap.style.cssText = "display:flex;flex-direction:column;gap:2px;";
    const totalLabel = document.createElement("span");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "总赔偿金额";
    totalLabelWrap.appendChild(totalLabel);
    totalLabelWrap.appendChild(totalAdjustHintEl);
    totalBar.appendChild(totalLabelWrap);
    totalBar.appendChild(totalValueEl);
    updateTotalDisplay();
    calcCard.appendChild(totalBar);

    // 金额微调区（可选，支持快捷步进/去零/自定义精确正负小数与微调说明，严禁篡改原明细且不进位）
    const adjDet = document.createElement("details");
    adjDet.className = "comp-adjust-box";
    if (Number(draft.adjustAmount) || draft.adjustNote) {
      adjDet.open = true;
    }
    const adjSum = document.createElement("summary");
    adjSum.className = "comp-adjust-summary";
    adjSum.textContent = "金额微调（可选 · 步进 / 去零 / 协商核减）";
    adjDet.appendChild(adjSum);

    const adjBody = document.createElement("div");
    adjBody.className = "comp-adjust-body";

    const finalInputRow = document.createElement("div");
    finalInputRow.className = "comp-adjust-input-row";
    const finalTotalInput = document.createElement("input");
    finalTotalInput.type = "text";
    finalTotalInput.setAttribute("inputmode", "decimal");
    finalTotalInput.className = "form-control";
    finalTotalInput.style.flex = "1";
    finalTotalInput.placeholder = "直接输入最终金额（如 1200 或 850.5）";

    function syncFinalFromAdjust() {
      const rawT = calculateTotals(draft.items).total;
      const adj = Number(draft.adjustAmount) || 0;
      if (adj === 0 && draft.items.length === 0) {
        finalTotalInput.value = "";
        return;
      }
      finalTotalInput.value = formatExactDecimal(exactAdd([rawT, adj]), 6);
    }

    if (Number(draft.adjustAmount)) {
      syncFinalFromAdjust();
    }

    finalTotalInput.addEventListener("input", function () {
      const raw = finalTotalInput.value.replace(/[^\d.]/g, "");
      if (!raw || raw === ".") {
        draft.adjustAmount = 0;
        adjInput.value = "";
        updateTotalDisplay();
        return;
      }
      const dotIdx = raw.indexOf(".");
      const safeStr = dotIdx === -1 ? raw : raw.slice(0, dotIdx + 1) + raw.slice(dotIdx + 1).replace(/\./g, "");
      if (/^\d+\.$/.test(safeStr)) {
        // 保留用户输入小数点的中间态，不强制回写 value
        return;
      }
      const targetVal = Number(safeStr);
      if (!Number.isFinite(targetVal)) return;
      const rawT = calculateTotals(draft.items).total;
      const diff = exactAdd([targetVal, -rawT]);
      draft.adjustAmount = diff;
      adjInput.value = diff === 0 ? "" : formatExactDecimal(diff, 6);
      updateTotalDisplay();
    });
    finalInputRow.appendChild(finalTotalInput);
    adjBody.appendChild(finalInputRow);

    const adjInputRow = document.createElement("div");
    adjInputRow.className = "comp-adjust-input-row";
    const adjInput = document.createElement("input");
    adjInput.type = "text";
    adjInput.setAttribute("inputmode", "decimal");
    adjInput.className = "form-control";
    adjInput.style.flex = "1";
    adjInput.placeholder = "微调差额（如 -50 或 +20.5）";
    adjInput.value = Number(draft.adjustAmount) ? String(draft.adjustAmount) : "";
    adjInput.addEventListener("input", function () {
      const cleaned = adjInput.value.replace(/[^\d.+\-]/g, "");
      const num = parseFloat(cleaned);
      draft.adjustAmount = Number.isFinite(num) ? num : 0;
      syncFinalFromAdjust();
      updateTotalDisplay();
    });

    const adjNoteInput = document.createElement("input");
    adjNoteInput.type = "text";
    adjNoteInput.className = "form-control";
    adjNoteInput.style.flex = "1.2";
    adjNoteInput.placeholder = "微调说明（选填，如协商减免/去零头）";
    adjNoteInput.value = String(draft.adjustNote || "");
    adjNoteInput.addEventListener("input", function () {
      draft.adjustNote = adjNoteInput.value;
    });
    adjInputRow.appendChild(adjInput);
    adjInputRow.appendChild(adjNoteInput);
    adjBody.appendChild(adjInputRow);

    const adjBtnRow = document.createElement("div");
    adjBtnRow.className = "comp-adjust-chips";
    [
      { label: "-100", delta: -100 },
      { label: "-10", delta: -10 },
      { label: "-1", delta: -1 },
      { label: "+1", delta: 1 },
      { label: "+10", delta: 10 },
      { label: "+100", delta: 100 }
    ].forEach(function (step) {
      const sb = document.createElement("button");
      sb.type = "button";
      sb.className = "comp-adjust-chip";
      sb.textContent = step.label;
      sb.addEventListener("click", function () {
        draft.adjustAmount = exactAdd([Number(draft.adjustAmount) || 0, step.delta]);
        adjInput.value = draft.adjustAmount === 0 ? "" : formatExactDecimal(draft.adjustAmount, 6);
        syncFinalFromAdjust();
        updateTotalDisplay();
      });
      adjBtnRow.appendChild(sb);
    });

    const dropFracBtn = document.createElement("button");
    dropFracBtn.type = "button";
    dropFracBtn.className = "comp-adjust-chip is-accent";
    dropFracBtn.textContent = "去零(抹角分)";
    dropFracBtn.addEventListener("click", function () {
      const rawT = calculateTotals(draft.items).total;
      const floored = Math.floor(rawT);
      const diff = exactAdd([floored, -rawT]);
      draft.adjustAmount = diff;
      adjInput.value = diff === 0 ? "" : formatExactDecimal(diff, 6);
      if (!draft.adjustNote && diff !== 0) {
        draft.adjustNote = "抹去零头";
        adjNoteInput.value = draft.adjustNote;
      }
      syncFinalFromAdjust();
      updateTotalDisplay();
    });
    adjBtnRow.appendChild(dropFracBtn);

    const resetAdjBtn = document.createElement("button");
    resetAdjBtn.type = "button";
    resetAdjBtn.className = "comp-adjust-chip is-reset";
    resetAdjBtn.textContent = "重置微调";
    resetAdjBtn.addEventListener("click", function () {
      draft.adjustAmount = 0;
      draft.adjustNote = "";
      adjInput.value = "";
      finalTotalInput.value = "";
      adjNoteInput.value = "";
      updateTotalDisplay();
    });
    adjBtnRow.appendChild(resetAdjBtn);
    adjBody.appendChild(adjBtnRow);

    adjDet.appendChild(adjBody);
    calcCard.appendChild(adjDet);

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
        customInspectResultText: String(inspectTa ? inspectTa.value : (draft.customInspectResultText || "")).trim(),
        items: validItems,
        rawTotal: calc.total,
        adjustAmount: Number(draft.adjustAmount) || 0,
        adjustNote: String(draft.adjustNote || "").trim(),
        totalAmount: computeAdjustedTotal(calc.total)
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
        customInspectResultText: String(inspectTa ? inspectTa.value : (draft.customInspectResultText || "")).trim(),
        items: validItems,
        rawTotal: calc.total,
        adjustAmount: Number(draft.adjustAmount) || 0,
        adjustNote: String(draft.adjustNote || "").trim(),
        totalAmount: computeAdjustedTotal(calc.total),
        createdAt: now,
        updatedAt: now
      };
      if (App.PiiGuard?.blockSensitiveWrite([record, wasEditing ? data.compensations.find(c => c.id === draft.editingId) : null])) return;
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

      refreshStickyBar = function () {
        const count = draft.items.length;
        stickyBar.hidden = count === 0;
        if (count > 0) {
          const calcNow = calculateTotals(draft.items);
          const finalNow = computeAdjustedTotal(calcNow.total);
          stickyText.textContent = "已选 " + count + " 项 · 合计 ¥" + formatExactDecimal(finalNow, 6);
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
                const area = exactMul(len, wid);
                const sub = exactMul(p, area);
                subLine.textContent =
                  "小计：¥" + formatExactDecimal(sub, 6) +
                  "（" + formatAreaFormula(len, wid, area) + "）";
              } else if (draftRow.pricingType === "volume") {
                const len = Math.max(0, Number(draftRow.length) || 0);
                const wid = Math.max(0, Number(draftRow.width) || 0);
                const hei = Math.max(0, Number(draftRow.height) || 0);
                const vol = exactMul(exactMul(len, wid), hei);
                const sub = exactMul(p, vol);
                subLine.textContent =
                  "小计：¥" + formatExactDecimal(sub, 6) +
                  "（" + formatVolumeFormula(len, wid, hei, vol) + "）";
              } else {
                const q = Math.max(0, Number(draftRow.quantity) || 0);
                const sub = exactMul(p, q);
                subLine.textContent = "小计：¥" + formatExactDecimal(sub, 6);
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
            if (rec.id && App.Sync && typeof App.Sync.recordTombstone === "function") {
              App.Sync.recordTombstone(rec.id);
            }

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
      isInsurance: Boolean(rec.isInsurance),
      insuranceSettled: Boolean(rec.insuranceSettled),
      claimStatus: rec.claimStatus === "已赔付结案" ? "已赔付结案" : "待索赔",
      adjustAmount: Number(rec.adjustAmount) || 0,
      adjustNote: String(rec.adjustNote || ""),
      vehicleSceneStatus: rec.vehicleSceneStatus === "offSite" ? "offSite" : "onSite",
      incidentDate: rec.incidentDate || "",
      incidentTimeHHmm: rec.incidentTimeHHmm || "",
      incidentTime: rec.incidentTime || "",
      vehicleType: rec.vehicleType || "",
      accidentCause: rec.accidentCause || "",
      selectedLanes: Array.isArray(rec.selectedLanes) ? rec.selectedLanes.slice() : [],
      vehicleScenePos: rec.vehicleScenePos || "",
      damageDesc: rec.damageDesc || "",
      customInspectResultText: rec.customInspectResultText || "",
      inspectTemplateId: "",
      inspectResultDirty: Boolean(rec.customInspectResultText),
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

  // 历史记录弹窗已独立拆至 js/modules/compensation-saved-records.js
  function _csr() { return (App.Modules && App.Modules["compensation-saved-records"]) || {}; }
  function openSavedRecordsModal() { return _csr().openSavedRecordsModal ? _csr().openSavedRecordsModal.apply(null, arguments) : undefined; }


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

  function applyExternalPrefill(prefill) {
    if (!prefill || typeof prefill !== "object") return;
    if (prefill.stake) draft.stake = String(prefill.stake).trim();
    if (prefill.direction) draft.direction = String(prefill.direction).trim();
    if (prefill.plate) draft.plate = String(prefill.plate).trim().toUpperCase();
  }

  App.Modules = App.Modules || {};
  App.Modules.compensation = {
    exactMul: exactMul,
    exactAdd: exactAdd,
    formatExactDecimal: formatExactDecimal,
    formatCompensationItemExport: formatCompensationItemExport,
    applyExternalPrefill: applyExternalPrefill,
    openSummaryExportModal: openSummaryExportModal,
    loadRecordIntoDraft: loadRecordIntoDraft,
    buildDamageListText: buildDamageListText,
    formatIncidentTimeCN: formatIncidentTimeCN,
    buildSystemEntryText: buildSystemEntryText,
    render: render,
    calculateTotals: calculateTotals,
    detectPricingType: detectPricingType,
    buildReportText: buildReportText,
    createDocThumbGrid: createDocThumbGrid,
    getTargetShiftContext: getTargetShiftContext,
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
