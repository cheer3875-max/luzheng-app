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
  let activeSubTab = "shift";
  let showNewsIdeas = false;
  let includeOpenIssuesOnCopy = true;

  /**
   * 创建精简后的 4 项当班数据统计初始结构（全 0）。
   * 1. facilityDefects：发现报送道路、交安设施缺陷（处）
   * 2. constructionChecked / constructionCorrected：检查施工点（个）及选填纠正违规（次）
   * 3. roadObstacles：处理路面障碍物（处）
   * 4. compensationAmount / compensationCases：处理路产损害赔偿（元 / 宗，由赔补偿模块自动联动）
   * @returns {object} 初始化后的统计字段对象
   */
  function createEmptyDailySummary() {
    return {
      facilityDefects: 0,
      constructionChecked: 0,
      constructionCorrected: 0,
      roadObstacles: 0,
      compensationAmount: 0,
      compensationCases: 0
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
   * 从新旧当班记录或草稿中规范化精简 4 项统计，确保历史数据向后兼容不报错。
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
   * 供「赔补偿计算」模块在保存/编辑/删除记录后调用，实时同步对应班次的路产损害赔偿（元/宗）。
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
          log.dailySummary.compensationAmount = totals.amount;
          log.dailySummary.compensationCases = totals.cases;
          log.updatedAt = Date.now();
        }
      });
    }

    // 若当前草稿恰好为该日期与班次，同步刷新草稿暂存
    const cur = ensureDraft();
    if (cur.date === dateStr && cur.shiftKey === shiftKey) {
      cur.dailySummary = normalizeDailySummary(cur);
      cur.dailySummary.compensationAmount = totals.amount;
      cur.dailySummary.compensationCases = totals.cases;
      persistDraft();
    }

    return { amount: totals.amount, cases: totals.cases };
  }

  /**
   * 获取当前「当班情况」对应的日期与班次上下文，供赔补偿保存时自动绑定。
   * @returns {{date: string, shiftKey: string}} 当班上下文
   */
  function getCurrentShiftContext() {
    const cur = ensureDraft();
    return {
      date: cur.date || App.Utils.formatDateOnly(new Date()),
      shiftKey: cur.shiftKey || inferDefaultShiftKey()
    };
  }

  /**
   * 根据日期字符串获取固定日专属提醒（周一/周四：检查情报板；周三：服务区专项检查）。
   * @param {string} dateStr - 日期字符串“YYYY-MM-DD”
   * @returns {{weekdayLabel: string, title: string, content: string} | null} 固定日提醒信息
   */
  function getWeekdayFixedReminder(dateStr) {
    const info = App.Utils.getWeekdayInfo(dateStr);
    if (info.day === 1 || info.day === 4) {
      return {
        weekdayLabel: info.label,
        title: "固定日提醒（" + info.label + "）",
        content: "检查情报板"
      };
    }
    if (info.day === 3) {
      return {
        weekdayLabel: info.label,
        title: "固定日提醒（" + info.label + "）",
        content: "服务区专项检查"
      };
    }
    return null;
  }

  /**
   * 实时将当前草稿写入 localStorage 独立暂存键（luzheng_shift_draft），防止刷新或切换丢失。
   * @returns {void}
   */
  function persistDraft() {
    if (!draft || !App.Storage || typeof App.Storage.saveShiftDraft !== "function") {
      return;
    }
    App.Storage.saveShiftDraft(draft);
  }

  /**
   * 创建单条空白车辆里程记录。
   * @param {string} [name=""] - 预填车辆名称/车牌号
   * @returns {{id: string, name: string, startKm: string, endKm: string, directKm?: string}} 车辆对象
   */
  function createVehicleEntry(name) {
    return {
      id: App.Utils.generateId("veh"),
      name: String(name || "").trim(),
      startKm: "",
      endKm: "",
      directKm: ""
    };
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
            "添加车牌号或车辆简称后，在「当班情况」即可直接下拉选择并自动带入上一班交班公里数。"
          )
        );
        return;
      }

      list.forEach(function (veh, idx) {
        const row = document.createElement("div");
        row.className = "card";
        row.style.padding = "10px 12px";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = veh.name || "";
        editInput.maxLength = 30;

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
          copy[idx] = { id: veh.id, name: nextName };
          App.setVehicles(copy);
          renderVehicleList();
          notifyChange();
          App.UI.showToast("已更新车辆名称", "success");
        });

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

        rowOps.appendChild(saveBtn);
        rowOps.appendChild(delBtn);
        row.appendChild(editInput);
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
        name: name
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
   * 从新旧结构记录中统一提取当班车辆列表（向后兼容旧版 baseStartKm/baseEndKm）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, name: string, startKm: string, endKm: string, directKm?: string}>} 当班车辆列表
   */
  function normalizeVehicles(rec) {
    if (!rec || typeof rec !== "object") {
      return [];
    }

    if (Array.isArray(rec.vehicles)) {
      return rec.vehicles
        .filter(function (v) {
          return Boolean(v) && typeof v === "object";
        })
        .map(function (v) {
          return {
            id: typeof v.id === "string" && v.id ? v.id : App.Utils.generateId("veh"),
            name: typeof v.name === "string" ? v.name.trim() : "",
            startKm: v.startKm !== undefined && v.startKm !== null ? String(v.startKm).trim() : "",
            endKm: v.endKm !== undefined && v.endKm !== null ? String(v.endKm).trim() : "",
            directKm: v.directKm !== undefined && v.directKm !== null ? String(v.directKm).trim() : ""
          };
        });
    }

    const result = [];
    const baseStart = rec.baseStartKm !== undefined && rec.baseStartKm !== null ? String(rec.baseStartKm).trim() : String(rec.mainStartKm || "").trim();
    const baseEnd = rec.baseEndKm !== undefined && rec.baseEndKm !== null ? String(rec.baseEndKm).trim() : String(rec.mainEndKm || "").trim();
    if (baseStart || baseEnd) {
      result.push({
        id: App.Utils.generateId("veh"),
        name: "主巡查车",
        startKm: baseStart,
        endKm: baseEnd,
        directKm: ""
      });
    }
    return result;
  }

  /**
   * 从新旧结构记录中统一提取机动班车辆列表（向后兼容旧版 mobileKmList）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, name: string, startKm: string, endKm: string, directKm?: string}>} 机动班车辆列表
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
      const range = calcRangeDistance(v.startKm, v.endKm);
      let distance = range.distance;
      if (!range.hasRange && v.directKm) {
        const direct = parseOptionalNumber(v.directKm);
        if (direct !== null) {
          distance = App.Utils.roundMoney(direct);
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
   * 汇总所有当班车辆与机动班车辆的行驶里程（本班总行驶里程 = 当班车辆里程 + 机动班车辆里程）。
   * @param {object} rec - 草稿或历史记录
   * @returns {{entries: Array<object>, mobileEntries: Array<object>, dutyTotal: number, mobileTotal: number, hasNegative: boolean, total: number}} 汇总结果
   */
  function calculateMileageSummary(rec) {
    const dutyGroup = calcVehicleGroupMileage(normalizeVehicles(rec));
    const mobileGroup = calcVehicleGroupMileage(normalizeMobileVehicles(rec));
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
        return v && (String(v.name || "").trim() !== "" || String(v.startKm || "").trim() !== "" || String(v.endKm || "").trim() !== "");
      })
    ) {
      return true;
    }
    if (
      Array.isArray(d.mobileVehicles) &&
      d.mobileVehicles.some(function (v) {
        return v && (String(v.name || "").trim() !== "" || String(v.startKm || "").trim() !== "" || String(v.endKm || "").trim() !== "");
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
    return ds.facilityDefects > 0 || ds.constructionChecked > 0 || ds.constructionCorrected > 0 || ds.roadObstacles > 0;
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
   * 按当前小时推测默认班次。
   * @returns {"morning"|"middle"|"night"} 推荐班次键
   */
  function inferDefaultShiftKey() {
    const hour = new Date().getHours();
    if (hour >= 8 && hour < 16) {
      return "morning";
    }
    if (hour >= 16) {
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
        return {
          id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("obs"),
          plate: String(item.plate || "").trim().toUpperCase(),
          time: String(item.time || "").trim(),
          stake: String(item.stake || "").trim(),
          obstacle: String(item.obstacle || "").trim(),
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
  function createDraft(preferredShift) {
    return {
      editingId: null,
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: preferredShift || inferDefaultShiftKey(),
      vehicles: [createVehicleEntry("")],
      mobilePeople: 0,
      mobileVehicles: [],
      dailySummary: createEmptyDailySummary(),
      obstacleHits: [],
      handoverNote: ""
    };
  }

  /**
   * 规范化从 localStorage 恢复的草稿对象，兼容旧版草稿格式。
   * @param {object} raw - 原始草稿
   * @returns {object} 规范化后的草稿
   */
  function hydrateDraft(raw) {
    const base = createDraft();
    if (!raw || typeof raw !== "object") {
      return base;
    }
    const vehicles = normalizeVehicles(raw);
    const mobileVehicles = normalizeMobileVehicles(raw);
    return {
      editingId: typeof raw.editingId === "string" && raw.editingId ? raw.editingId : null,
      date: typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : base.date,
      shiftKey: SHIFT_MAP[raw.shiftKey] ? raw.shiftKey : base.shiftKey,
      vehicles: vehicles.length > 0 ? vehicles : [createVehicleEntry("")],
      mobilePeople: sanitizeCount(raw.mobilePeople, false),
      mobileVehicles: mobileVehicles,
      dailySummary: normalizeDailySummary(raw),
      obstacleHits: normalizeObstacleHits(raw.obstacleHits),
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
    if (!Array.isArray(draft.vehicles) || draft.vehicles.length === 0) {
      draft.vehicles = [createVehicleEntry("")];
    }
    if (!Array.isArray(draft.mobileVehicles)) {
      draft.mobileVehicles = [];
    }
    if (!draft.dailySummary || typeof draft.dailySummary !== "object") {
      draft.dailySummary = normalizeDailySummary(draft);
    }
    return draft;
  }

  /**
   * 生成规整的交接班纯文本报告，包含当班各车辆明细、机动班人数及各机动班车辆里程、合计总里程与精简 4 项统计。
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
      "日期：" + dateStr + (weekday ? "（" + weekday + "）" : ""),
      "班次：" + shiftMeta.name + "（" + shiftMeta.timeRange + "）"
    ];

    function formatVehicleReportLine(prefix, entry, idx) {
      const v = entry.vehicle;
      const label = v.name || prefix + (idx + 1);
      if (entry.hasRange) {
        return (
          prefix +
          "[" +
          label +
          "]：" +
          formatKm(entry.distance) +
          " 公里（接班 " +
          v.startKm +
          " → 交班 " +
          v.endKm +
          "）"
        );
      }
      if (v.directKm) {
        return prefix + "[" + label + "]：" + formatKm(entry.distance) + " 公里";
      }
      if (v.startKm || v.endKm || v.name) {
        return prefix + "[" + label + "]：接班 " + (v.startKm || "未填") + " → 交班 " + (v.endKm || "未填");
      }
      return "";
    }

    let hasDutyLine = false;
    mileage.entries.forEach(function (entry, idx) {
      const line = formatVehicleReportLine("当班车辆", entry, idx);
      if (line) {
        lines.push(line);
        hasDutyLine = true;
      }
    });
    if (!hasDutyLine) {
      lines.push("当班车辆：0 公里");
    }

    lines.push("机动班人数：" + people + " 人");
    mileage.mobileEntries.forEach(function (entry, idx) {
      const line = formatVehicleReportLine("机动班车辆", entry, idx);
      if (line) {
        lines.push(line);
      }
    });

    if (mileage.mobileEntries.length > 0 || mileage.mobileTotal > 0) {
      lines.push(
        "总行驶里程：" +
          formatKm(mileage.total) +
          " 公里（当班 " +
          formatKm(mileage.dutyTotal) +
          " + 机动班 " +
          formatKm(mileage.mobileTotal) +
          "）"
      );
    } else {
      lines.push("总行驶里程：" + formatKm(mileage.total) + " 公里");
    }

    lines.push("—— 当班数据统计 ——");
    lines.push("发现报送道路、交安设施缺陷：" + ds.facilityDefects + " 处");
    lines.push(
      "检查施工点：" +
        ds.constructionChecked +
        " 个" +
        (ds.constructionCorrected > 0 ? "（纠正违规 " + ds.constructionCorrected + " 次）" : "")
    );
    lines.push("处理路面障碍物：" + ds.roadObstacles + " 处");
    lines.push("处理路产损害赔偿：" + App.Utils.formatMoney(linkedComp.amount) + " 元 / " + linkedComp.cases + " 宗");
    lines.push(formatObstacleSummary(rec.obstacleHits));
    lines.push("交接班备注：" + (rec.handoverNote && String(rec.handoverNote).trim() ? String(rec.handoverNote).trim() : "无"));

    return lines.join("\n");
  }

  /**
   * 打开“车辆撞障碍物记录”精简录入/编辑弹窗，保存后同步实时暂存草稿。
   * @param {object} targetDraft - 当前当班草稿
   * @param {object | null} [existingHit=null] - 编辑时传入原记录
   * @param {number} [editIndex=-1] - 编辑索引
   * @returns {void}
   */
  function openObstacleHitModal(targetDraft, existingHit, editIndex) {
    const isEdit = Boolean(existingHit) && typeof editIndex === "number" && editIndex >= 0;
    const form = document.createElement("div");

    const plateInput = document.createElement("input");
    plateInput.type = "text";
    plateInput.className = "form-control";
    plateInput.placeholder = "如：粤H12345";
    plateInput.value = isEdit ? existingHit.plate || "" : "";

    const timeInput = document.createElement("input");
    timeInput.type = "time";
    timeInput.className = "form-control";
    timeInput.value = isEdit ? existingHit.time || getCurrentTimeHHmm() : getCurrentTimeHHmm();

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "选填，如：K2668+200";
    stakeInput.value = isEdit ? existingHit.stake || "" : "";

    const obstacleInput = document.createElement("input");
    obstacleInput.type = "text";
    obstacleInput.className = "form-control";
    obstacleInput.placeholder = "如：路面铁块、轮胎皮、木板等";
    obstacleInput.value = isEdit ? existingHit.obstacle || "" : "";

    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "选填：车辆受损或现场清理情况...";
    noteInput.value = isEdit ? existingHit.note || "" : "";

    const rowTop = document.createElement("div");
    rowTop.className = "form-row-2";
    rowTop.appendChild(App.UI.createFormGroup("车牌号", plateInput, { required: true }));
    rowTop.appendChild(App.UI.createFormGroup("发生时间", timeInput));

    form.appendChild(rowTop);
    form.appendChild(App.UI.createFormGroup("桩号 / 位置（选填）", stakeInput));
    form.appendChild(App.UI.createFormGroup("障碍物名称", obstacleInput));
    form.appendChild(App.UI.createFormGroup("备注（选填）", noteInput));

    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingHit.imageIds : [],
      label: "现场照片（异物 / 受损部位，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "添加到本班";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑撞障碍物记录" : "添加车辆撞障碍物记录",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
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

      const hit = {
        id: isEdit ? existingHit.id : App.Utils.generateId("obs"),
        plate: plate,
        time: timeInput.value || getCurrentTimeHHmm(),
        stake: stakeInput.value.trim(),
        obstacle: obstacleInput.value.trim(),
        note: noteInput.value.trim(),
        imageIds: imagePicker.getImageIds()
      };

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
      close();
      App.renderCurrentTab();
      App.UI.showToast(isEdit ? "已更新撞障碍物记录" : "已添加撞障碍物记录", "success");
    });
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

  /**
   * 创建单数值统计卡片（支持 - / 直接输入 / +，实时暂存草稿）。
   * @param {{label: string, unit: string, value: number, onChange: Function}} cfg - 配置
   * @returns {HTMLDivElement} 卡片节点
   */
  function createStatSingleCell(cfg) {
    const cell = document.createElement("div");
    cell.className = "gd-stat-cell";

    const head = document.createElement("div");
    head.className = "gd-stat-head";
    const label = document.createElement("span");
    label.className = "gd-stat-label";
    label.textContent = cfg.label;
    const unit = document.createElement("span");
    unit.className = "gd-stat-unit";
    unit.textContent = cfg.unit;
    head.appendChild(label);
    head.appendChild(unit);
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
    subTabs.className = "sub-tabs sub-tabs-2";
    [
      { key: "shift", label: "班次与交接" },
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

    const dataForCount = App.getData();
    const ideaCount = Array.isArray(dataForCount.newsIdeas) ? dataForCount.newsIdeas.length : 0;
    const ideaEntryBtn = document.createElement("button");
    ideaEntryBtn.type = "button";
    ideaEntryBtn.className = "idea-entry-bar";
    const ideaLeft = document.createElement("div");
    ideaLeft.className = "idea-entry-left";
    const ideaTitle = document.createElement("span");
    ideaTitle.className = "idea-entry-title";
    ideaTitle.textContent = "通讯稿灵感（" + ideaCount + "）";
    const ideaSub = document.createElement("span");
    ideaSub.className = "idea-entry-sub";
    ideaSub.textContent = "随手记五要素 · 一键复制成稿素材";
    ideaLeft.appendChild(ideaTitle);
    ideaLeft.appendChild(ideaSub);
    const ideaGo = document.createElement("span");
    ideaGo.className = "idea-entry-go";
    ideaGo.textContent = "进入 ›";
    ideaEntryBtn.appendChild(ideaLeft);
    ideaEntryBtn.appendChild(ideaGo);
    ideaEntryBtn.addEventListener("click", openNewsIdeasView);
    outerWrap.appendChild(ideaEntryBtn);

    if (activeSubTab === "compensation") {
      if (App.Modules && App.Modules.compensation) {
        App.Modules.compensation.render(outerWrap);
      }
      container.appendChild(outerWrap);
      return;
    }

    const data = App.getData();
    const current = ensureDraft();
    const activeShift = SHIFT_MAP[current.shiftKey] || SHIFTS[0];
    const remindersObj = App.getShiftReminders();
    const activeReminders = remindersObj[current.shiftKey] || [];
    const weekdayInfo = App.Utils.getWeekdayInfo(current.date);
    const fixedDayReminder = getWeekdayFixedReminder(current.date);
    const linkedComp = getLinkedCompensationTotals(current.date, current.shiftKey, current.dailySummary);
    const wrap = outerWrap;

    // ==================== 0. 星期一/四（检查情报板）与星期三（服务区专项检查）专属提醒卡片 ====================
    if (fixedDayReminder) {
      const fixedAlert = document.createElement("section");
      fixedAlert.className = "alert-banner is-warning shift-fixed-day-alert";
      fixedAlert.setAttribute("role", "status");

      const fixedHead = document.createElement("div");
      fixedHead.className = "alert-banner-title";
      const fixedTitleSpan = document.createElement("span");
      fixedTitleSpan.textContent = fixedDayReminder.title;
      fixedHead.appendChild(fixedTitleSpan);
      fixedHead.appendChild(App.UI.createBadge("固定日必查", "warning"));
      fixedAlert.appendChild(fixedHead);

      const fixedBody = document.createElement("div");
      fixedBody.className = "shift-fixed-day-content";
      fixedBody.textContent = "今日重点：" + fixedDayReminder.content;
      fixedAlert.appendChild(fixedBody);

      wrap.appendChild(fixedAlert);
    }

    // ==================== 1. 三班次大号切换区与日期（自动显示星期几） ====================
    const shiftCard = document.createElement("section");
    shiftCard.className = "card";

    const shiftHead = document.createElement("div");
    shiftHead.className = "card-header";
    const shiftTitleWrap = document.createElement("div");
    const shiftTitle = document.createElement("h2");
    shiftTitle.className = "card-title";
    shiftTitle.textContent = current.editingId ? "编辑当班情况记录" : "选择当班班次";
    shiftTitleWrap.appendChild(shiftTitle);

    if (hasDraftContent(current)) {
      const draftTagRow = document.createElement("div");
      draftTagRow.style.marginTop = "4px";
      draftTagRow.appendChild(App.UI.createBadge("草稿已实时暂存 · 防刷新丢失", "primary"));
      shiftTitleWrap.appendChild(draftTagRow);
    }
    shiftHead.appendChild(shiftTitleWrap);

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
      headOps.className = "badge-row";

      if (hasDraftContent(current)) {
        const clearDraftBtn = document.createElement("button");
        clearDraftBtn.type = "button";
        clearDraftBtn.className = "btn btn-sm btn-outline";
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
      shiftHead.appendChild(headOps);
    }
    shiftCard.appendChild(shiftHead);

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
        if (current.shiftKey !== shift.key) {
          current.shiftKey = shift.key;
          persistDraft();
          App.renderCurrentTab();
        }
      });
      shiftGrid.appendChild(btn);
    });
    shiftCard.appendChild(shiftGrid);

    const dateRow = document.createElement("div");
    dateRow.className = "shift-date-row";

    const dateInput = document.createElement("input");
    dateInput.id = "shift-date-input";
    dateInput.type = "date";
    dateInput.className = "form-control";
    dateInput.value = current.date;
    dateInput.addEventListener("change", function () {
      current.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      persistDraft();
      App.renderCurrentTab();
    });

    const weekdayPill = App.UI.createBadge(current.date + "（" + weekdayInfo.label + "）", "primary");
    weekdayPill.classList.add("shift-weekday-pill");

    dateRow.appendChild(dateInput);
    dateRow.appendChild(weekdayPill);

    const dateGroup = App.UI.createFormGroup("当班日期", dateRow);
    dateGroup.style.marginTop = "12px";
    dateGroup.style.marginBottom = "0";
    shiftCard.appendChild(dateGroup);
    wrap.appendChild(shiftCard);

    // ==================== 2. 当班工作侧重点提醒卡片（中班内置“施工计划审核”重点提示） ====================
    const reminderCard = document.createElement("section");
    reminderCard.className = "card shift-reminder-card";

    const remHead = document.createElement("div");
    remHead.className = "card-header";
    const remTitle = document.createElement("h2");
    remTitle.className = "card-title";
    remTitle.textContent = activeShift.name + "工作侧重点提醒（" + activeShift.timeRange + "）";
    const editRemBtn = document.createElement("button");
    editRemBtn.type = "button";
    editRemBtn.className = "btn btn-sm btn-secondary";
    editRemBtn.textContent = "编辑提醒";
    editRemBtn.addEventListener("click", function () {
      openReminderEditor(current.shiftKey);
    });
    remHead.appendChild(remTitle);
    remHead.appendChild(editRemBtn);
    reminderCard.appendChild(remHead);

    if (current.shiftKey === "middle") {
      const auditBox = document.createElement("div");
      auditBox.className = "shift-audit-box";
      const auditTitle = document.createElement("div");
      auditTitle.className = "shift-audit-title";
      auditTitle.textContent = "重点核查 · " + MIDDLE_SHIFT_AUDIT_REMINDER.title;
      const auditDesc = document.createElement("div");
      auditDesc.className = "shift-audit-desc";
      auditDesc.textContent = MIDDLE_SHIFT_AUDIT_REMINDER.detail;
      auditBox.appendChild(auditTitle);
      auditBox.appendChild(auditDesc);
      reminderCard.appendChild(auditBox);
    }

    if (activeReminders.length === 0) {
      const emptyHint = document.createElement("p");
      emptyHint.className = "text-muted";
      emptyHint.style.margin = current.shiftKey === "middle" ? "10px 0 10px" : "0 0 10px";
      emptyHint.textContent =
        "暂未设置自定义" + activeShift.name + "提醒。可点击右上角“编辑提醒”自由添加，或先一键填入常用建议模板再按需修改。";
      reminderCard.appendChild(emptyHint);

      const quickSugBtn = document.createElement("button");
      quickSugBtn.type = "button";
      quickSugBtn.className = "btn btn-sm btn-primary";
      quickSugBtn.textContent = "一键填入" + activeShift.name + "常用建议模板";
      quickSugBtn.addEventListener("click", function () {
        const cur = App.getShiftReminders();
        const next = {
          morning: cur.morning.slice(),
          middle: cur.middle.slice(),
          night: cur.night.slice()
        };
        next[current.shiftKey] = activeShift.suggestions.slice();
        App.setShiftReminders(next);
        App.renderCurrentTab();
        App.UI.showToast("已填入" + activeShift.name + "常用建议，可随时编辑修改", "success");
      });
      reminderCard.appendChild(quickSugBtn);
    } else {
      const ul = document.createElement("ul");
      ul.className = "shift-reminder-list";
      if (current.shiftKey === "middle") {
        ul.style.marginTop = "10px";
      }
      activeReminders.forEach(function (item) {
        const li = document.createElement("li");
        li.textContent = item;
        ul.appendChild(li);
      });
      reminderCard.appendChild(ul);
    }
    wrap.appendChild(reminderCard);

    // ==================== 3. 当班车辆与机动班车辆公里数（下拉选择 + 自动带入上一班交班公里数 + 实时暂存） ====================
    const managedVehicles = App.getVehicles ? App.getVehicles() : [];
    const kmCard = document.createElement("section");
    kmCard.className = "card";

    const kmHead = document.createElement("div");
    kmHead.className = "card-header";
    const kmTitle = document.createElement("h2");
    kmTitle.className = "card-title";
    kmTitle.textContent = "车辆公里数记录";

    const kmHeadBtns = document.createElement("div");
    kmHeadBtns.className = "badge-row";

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
    addVehicleBtn.textContent = "+ 新增车辆里程";
    addVehicleBtn.addEventListener("click", function () {
      current.vehicles.push(createVehicleEntry(""));
      persistDraft();
      App.renderCurrentTab();
    });

    kmHeadBtns.appendChild(vehSettingBtn);
    kmHeadBtns.appendChild(addVehicleBtn);
    kmHead.appendChild(kmTitle);
    kmHead.appendChild(kmHeadBtns);
    kmCard.appendChild(kmHead);

    const totalSub = document.createElement("div");
    totalSub.className = "text-muted";
    const totalVal = document.createElement("span");
    totalVal.className = "total-bar-value";

    function refreshTotalMileageDisplay() {
      const summary = calculateMileageSummary(current);
      totalSub.textContent =
        "当班车辆 " +
        formatKm(summary.dutyTotal) +
        " + 机动班 " +
        formatKm(summary.mobileTotal) +
        " 公里";
      totalVal.textContent = formatKm(summary.total) + " km";
    }

    /**
     * 构建单条车辆公里数卡片（供当班车辆与机动班车辆复用）。
     * @param {object} veh - 车辆里程对象
     * @param {number} idx - 索引
     * @param {{prefix: string, allowDelete: boolean, isMobile: boolean, onRemove: Function}} opts - 配置
     * @returns {HTMLDivElement} 车辆卡片节点
     */
    function buildVehicleKmCard(veh, idx, opts) {
      const vCard = document.createElement("div");
      vCard.className = "vehicle-km-card" + (opts.isMobile ? " is-mobile" : "");

      const vHead = document.createElement("div");
      vHead.className = "line-item-head";
      const vTitle = document.createElement("span");
      vTitle.textContent = opts.prefix + " #" + (idx + 1);
      vHead.appendChild(vTitle);

      if (opts.allowDelete) {
        const delVehBtn = document.createElement("button");
        delVehBtn.type = "button";
        delVehBtn.className = "btn btn-sm btn-danger-outline";
        delVehBtn.textContent = "移除";
        delVehBtn.addEventListener("click", opts.onRemove);
        vHead.appendChild(delVehBtn);
      }
      vCard.appendChild(vHead);

      // 车辆下拉选择 + 若空表附快捷按钮直达车辆设置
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
          opt.textContent = mv.name;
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

      const kmRow = document.createElement("div");
      kmRow.className = "form-row-2";

      const startInput = document.createElement("input");
      startInput.type = "number";
      startInput.inputMode = "decimal";
      startInput.min = "0";
      startInput.step = "0.1";
      startInput.className = "form-control";
      startInput.placeholder = "接班公里数";
      startInput.value = veh.startKm || "";

      const endInput = document.createElement("input");
      endInput.type = "number";
      endInput.inputMode = "decimal";
      endInput.min = "0";
      endInput.step = "0.1";
      endInput.className = "form-control";
      endInput.placeholder = "交班公里数";
      endInput.value = veh.endKm || "";

      kmRow.appendChild(App.UI.createFormGroup("接班公里数", startInput));
      kmRow.appendChild(App.UI.createFormGroup("交班公里数", endInput));
      vCard.appendChild(kmRow);

      const resultBox = document.createElement("div");
      resultBox.className = "km-highlight-box";

      function refreshThisVehicle() {
        const range = calcRangeDistance(veh.startKm, veh.endKm);
        if (range.isNegative) {
          resultBox.className = "km-highlight-box is-error";
          resultBox.textContent = "里程异常：交班公里数不能小于接班公里数";
        } else {
          resultBox.className = "km-highlight-box";
          const dist = range.hasRange ? range.distance : parseOptionalNumber(veh.directKm) || 0;
          resultBox.textContent = "本车行驶里程：" + formatKm(dist) + " 公里";
        }
        refreshTotalMileageDisplay();
      }

      vehSelect.addEventListener("change", function () {
        const nextName = vehSelect.value;
        veh.name = nextName;
        // 选定车辆后，若接班公里数尚未手填，自动带入该车辆上一班的交班公里数
        if (nextName && (!veh.startKm || veh._autoStartKm)) {
          const lastEndKm = findLastEndKmForVehicle(nextName, current.editingId);
          if (lastEndKm) {
            veh.startKm = lastEndKm;
            veh._autoStartKm = true;
            startInput.value = lastEndKm;
            App.UI.showToast("已自动带入「" + nextName + "」上一班交班公里数：" + lastEndKm, "info");
          }
        }
        persistDraft();
        refreshThisVehicle();
      });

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

      refreshThisVehicle();
      vCard.appendChild(resultBox);
      return vCard;
    }

    const vehiclesListBox = document.createElement("div");
    vehiclesListBox.className = "section-stack";
    current.vehicles.forEach(function (veh, idx) {
      vehiclesListBox.appendChild(
        buildVehicleKmCard(veh, idx, {
          prefix: "当班车辆",
          allowDelete: current.vehicles.length > 1,
          isMobile: false,
          onRemove: function () {
            current.vehicles.splice(idx, 1);
            persistDraft();
            App.renderCurrentTab();
          }
        })
      );
    });
    kmCard.appendChild(vehiclesListBox);

    // ==================== 3.2 机动班区块（人数 + 1台或多台机动班车辆里程） ====================
    const mobileDivider = document.createElement("div");
    mobileDivider.className = "divider";
    kmCard.appendChild(mobileDivider);

    const mobileHead = document.createElement("div");
    mobileHead.className = "form-label-row";
    mobileHead.style.marginBottom = "10px";
    const mobileTitle = document.createElement("strong");
    mobileTitle.style.color = "var(--primary-dark)";
    mobileTitle.textContent = "机动班（人数与出车里程）";

    const addMobileVehBtn = document.createElement("button");
    addMobileVehBtn.type = "button";
    addMobileVehBtn.className = "btn btn-sm btn-secondary";
    addMobileVehBtn.textContent = "+ 新增机动班车辆";
    addMobileVehBtn.addEventListener("click", function () {
      current.mobileVehicles.push(createVehicleEntry(""));
      persistDraft();
      App.renderCurrentTab();
    });

    mobileHead.appendChild(mobileTitle);
    mobileHead.appendChild(addMobileVehBtn);
    kmCard.appendChild(mobileHead);

    const mobilePeopleRow = createCounterRow("机动班人数（人）", current.mobilePeople, function (val) {
      current.mobilePeople = val;
      persistDraft();
    });
    mobilePeopleRow.style.marginBottom = current.mobileVehicles.length > 0 ? "10px" : "0";
    kmCard.appendChild(mobilePeopleRow);

    if (current.mobileVehicles.length > 0) {
      const mobileListBox = document.createElement("div");
      mobileListBox.className = "section-stack";
      current.mobileVehicles.forEach(function (mVeh, idx) {
        mobileListBox.appendChild(
          buildVehicleKmCard(mVeh, idx, {
            prefix: "机动班车辆",
            allowDelete: true,
            isMobile: true,
            onRemove: function () {
              current.mobileVehicles.splice(idx, 1);
              persistDraft();
              App.renderCurrentTab();
            }
          })
        );
      });
      kmCard.appendChild(mobileListBox);
    }

    // 底部本班总行驶里程汇总（当班车辆里程 + 机动班车辆里程）
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    totalBar.style.marginBottom = "0";
    const totalLeft = document.createElement("div");
    const totalLabel = document.createElement("div");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "本班总行驶里程";
    totalLeft.appendChild(totalLabel);
    totalLeft.appendChild(totalSub);
    totalBar.appendChild(totalLeft);
    totalBar.appendChild(totalVal);
    kmCard.appendChild(totalBar);
    refreshTotalMileageDisplay();
    wrap.appendChild(kmCard);

    // ==================== 4. 精简 4 项当班数据统计（含路产赔偿只读自动联动） ====================
    const counterCard = document.createElement("section");
    counterCard.className = "card";

    const counterHead = document.createElement("div");
    counterHead.className = "card-header";
    const counterTitle = document.createElement("h2");
    counterTitle.className = "card-title";
    counterTitle.textContent = "当班数据统计（4项核心）";
    counterHead.appendChild(counterTitle);
    counterCard.appendChild(counterHead);

    const statStack = document.createElement("div");
    statStack.className = "gd-summary-grid";

    // 1. 发现报送道路、交安设施缺陷（处）
    statStack.appendChild(
      createStatSingleCell({
        label: "发现报送道路、交安设施缺陷",
        unit: "处",
        value: current.dailySummary.facilityDefects,
        onChange: function (val) {
          current.dailySummary.facilityDefects = val;
          persistDraft();
        }
      })
    );

    // 2. 处理路面障碍物（处）
    statStack.appendChild(
      createStatSingleCell({
        label: "处理路面障碍物",
        unit: "处",
        value: current.dailySummary.roadObstacles,
        onChange: function (val) {
          current.dailySummary.roadObstacles = val;
          persistDraft();
        }
      })
    );

    // 3. 检查施工点（个，附带选填纠正违规次）
    const constrCell = document.createElement("div");
    constrCell.className = "gd-stat-cell is-pair";
    const constrHead = document.createElement("div");
    constrHead.className = "gd-stat-head";
    const constrLabel = document.createElement("span");
    constrLabel.className = "gd-stat-label";
    constrLabel.textContent = "检查施工点（附选填纠正违规）";
    const constrUnit = document.createElement("span");
    constrUnit.className = "gd-stat-unit";
    constrUnit.textContent = "个 / 次";
    constrHead.appendChild(constrLabel);
    constrHead.appendChild(constrUnit);
    constrCell.appendChild(constrHead);

    const constrPair = document.createElement("div");
    constrPair.className = "gd-pair-inputs";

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

    const slashEl = document.createElement("span");
    slashEl.className = "gd-pair-slash";
    slashEl.textContent = "/";

    constrPair.appendChild(
      buildIntStepper("检查施工点（个）", current.dailySummary.constructionChecked, function (val) {
        current.dailySummary.constructionChecked = val;
        persistDraft();
      })
    );
    constrPair.appendChild(slashEl);
    constrPair.appendChild(
      buildIntStepper("纠正违规（次·选填）", current.dailySummary.constructionCorrected, function (val) {
        current.dailySummary.constructionCorrected = val;
        persistDraft();
      })
    );
    constrCell.appendChild(constrPair);
    statStack.appendChild(constrCell);

    // 4. 处理路产损害赔偿（元 / 宗，只读自动联动显示）
    const compAutoCell = document.createElement("div");
    compAutoCell.className = "gd-stat-cell is-pair shift-comp-readonly";

    const compHead = document.createElement("div");
    compHead.className = "gd-stat-head";
    const compLabel = document.createElement("span");
    compLabel.className = "gd-stat-label";
    compLabel.textContent = "处理路产损害赔偿（自动联动）";
    const compGoBtn = document.createElement("button");
    compGoBtn.type = "button";
    compGoBtn.className = "btn btn-sm btn-secondary";
    compGoBtn.textContent = "去赔补偿计算 ›";
    compGoBtn.addEventListener("click", function () {
      activeSubTab = "compensation";
      App.renderCurrentTab();
      global.scrollTo(0, 0);
    });
    compHead.appendChild(compLabel);
    compHead.appendChild(compGoBtn);
    compAutoCell.appendChild(compHead);

    const compValsRow = document.createElement("div");
    compValsRow.className = "shift-comp-values";

    const amountValEl = document.createElement("div");
    amountValEl.className = "shift-comp-metric";
    amountValEl.innerHTML =
      '<span class="shift-comp-num">¥ ' +
      App.Utils.formatMoney(linkedComp.amount) +
      '</span><span class="shift-comp-unit">元</span>';

    const casesValEl = document.createElement("div");
    casesValEl.className = "shift-comp-metric";
    casesValEl.innerHTML =
      '<span class="shift-comp-num">' + linkedComp.cases + '</span><span class="shift-comp-unit">宗</span>';

    compValsRow.appendChild(amountValEl);
    compValsRow.appendChild(casesValEl);
    compAutoCell.appendChild(compValsRow);

    const compTip = document.createElement("div");
    compTip.className = "text-muted";
    compTip.textContent = "只读汇总：在「赔补偿计算」保存或删除本班算价记录时自动同步增减。";
    compAutoCell.appendChild(compTip);

    statStack.appendChild(compAutoCell);
    counterCard.appendChild(statStack);

    // 4.2 车辆撞障碍物记录
    const obsSection = document.createElement("div");
    obsSection.style.margin = "14px 0";

    const currentHits = normalizeObstacleHits(current.obstacleHits);
    current.obstacleHits = currentHits;

    const obsHead = document.createElement("div");
    obsHead.className = "form-label-row";
    obsHead.style.marginBottom = "8px";

    const obsLabel = document.createElement("span");
    obsLabel.className = "form-label";
    obsLabel.textContent = "车辆撞障碍物记录（" + currentHits.length + " 起）";

    const addObsBtn = document.createElement("button");
    addObsBtn.type = "button";
    addObsBtn.className = "btn btn-sm btn-secondary";
    addObsBtn.textContent = "+ 添加记录";
    addObsBtn.addEventListener("click", function () {
      openObstacleHitModal(current, null, -1);
    });

    obsHead.appendChild(obsLabel);
    obsHead.appendChild(addObsBtn);
    obsSection.appendChild(obsHead);

    if (currentHits.length === 0) {
      const obsEmpty = document.createElement("p");
      obsEmpty.className = "text-muted";
      obsEmpty.style.margin = "0";
      obsEmpty.textContent = "本班暂无撞障碍物记录；如有发生，点击右侧“+ 添加记录”登记。";
      obsSection.appendChild(obsEmpty);
    } else {
      const obsList = document.createElement("div");
      obsList.className = "section-stack";
      currentHits.forEach(function (hit, idx) {
        const itemEl = document.createElement("div");
        itemEl.className = "obstacle-item";

        const headRow = document.createElement("div");
        headRow.className = "obstacle-item-head";

        const titleEl = document.createElement("span");
        titleEl.className = "obstacle-item-title";
        titleEl.textContent = hit.plate + (hit.time ? " · " + hit.time : "");

        const btnGroup = document.createElement("div");
        btnGroup.className = "badge-row";

        const ideaBtn = document.createElement("button");
        ideaBtn.type = "button";
        ideaBtn.className = "btn btn-sm btn-secondary";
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
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openObstacleHitModal(current, hit, idx);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          if (App.ImageStore && Array.isArray(hit.imageIds) && hit.imageIds.length > 0) {
            App.ImageStore.deleteImages(hit.imageIds);
          }
          current.obstacleHits.splice(idx, 1);
          persistDraft();
          App.renderCurrentTab();
        });

        btnGroup.appendChild(ideaBtn);
        btnGroup.appendChild(editBtn);
        btnGroup.appendChild(delBtn);
        headRow.appendChild(titleEl);
        headRow.appendChild(btnGroup);
        itemEl.appendChild(headRow);

        const metaParts = [
          hit.stake ? "桩号/位置：" + hit.stake : "",
          hit.obstacle ? "障碍物：" + hit.obstacle : "",
          hit.note ? "备注：" + hit.note : ""
        ].filter(Boolean);
        if (metaParts.length > 0) {
          const metaEl = document.createElement("div");
          metaEl.className = "obstacle-item-meta";
          metaEl.textContent = metaParts.join(" ｜ ");
          itemEl.appendChild(metaEl);
        }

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
    counterCard.appendChild(obsSection);

    const handoverInput = document.createElement("textarea");
    handoverInput.id = "shift-handover-note";
    handoverInput.className = "form-control";
    handoverInput.placeholder = "记录需下一班重点跟进的隐患、未闭环施工或特殊情况...";
    handoverInput.value = current.handoverNote;
    handoverInput.addEventListener("input", function () {
      current.handoverNote = handoverInput.value;
      persistDraft();
    });
    counterCard.appendChild(App.UI.createFormGroup("交接班备注", handoverInput));

    const attachRow = document.createElement("label");
    attachRow.className = "inline-check-row";
    attachRow.style.marginBottom = "12px";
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

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary btn-block";
    copyBtn.textContent = "一键复制交接班报告";
    copyBtn.addEventListener("click", function () {
      if (!validateBeforeAction()) {
        return;
      }
      let reportText = buildHandoverReport(current);
      if (includeOpenIssuesOnCopy && App.Modules && App.Modules.issues && App.Modules.issues.buildOpenIssuesReport) {
        const openIssuesText = App.Modules.issues.buildOpenIssuesReport(data.issues);
        if (openIssuesText) {
          reportText += "\n\n" + openIssuesText;
        }
      }
      App.Utils.copyText(reportText).then(function (ok) {
        App.UI.showToast(ok ? "已复制交接班报告" : "复制失败，请检查浏览器权限", ok ? "success" : "error");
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
      const cleanedVehicles = normalizeVehicles(current).filter(function (v) {
        return v.name || v.startKm || v.endKm || v.directKm;
      });
      const cleanedMobileVehicles = normalizeMobileVehicles(current).filter(function (v) {
        return v.name || v.startKm || v.endKm || v.directKm;
      });
      const mileageSummary = calculateMileageSummary({
        vehicles: cleanedVehicles,
        mobileVehicles: cleanedMobileVehicles
      });
      const ds = normalizeDailySummary(current);
      const compTotals = getLinkedCompensationTotals(
        current.date || App.Utils.formatDateOnly(new Date()),
        current.shiftKey,
        ds
      );
      ds.compensationAmount = compTotals.amount;
      ds.compensationCases = compTotals.cases;
      const now = Date.now();

      const record = {
        id: current.editingId || App.Utils.generateId("shift"),
        date: current.date || App.Utils.formatDateOnly(new Date()),
        shiftKey: current.shiftKey,
        vehicles: cleanedVehicles,
        mobileVehicles: cleanedMobileVehicles,
        totalDistance: mileageSummary.total,
        mobilePeople: sanitizeCount(current.mobilePeople, false),
        dailySummary: ds,
        // 向后保留兼容字段
        constructionChecks: ds.constructionChecked,
        repairCount: ds.facilityDefects,
        obstacleHits: normalizeObstacleHits(current.obstacleHits),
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

      if (App.Storage && App.Storage.clearShiftDraft) {
        App.Storage.clearShiftDraft();
      }
      draft = createDraft(current.shiftKey);
      App.commitData();
      App.UI.showToast(wasEditing ? "当班情况已更新" : "本班记录已保存", "success");
    });

    actionRow.appendChild(copyBtn);
    actionRow.appendChild(saveBtn);
    counterCard.appendChild(actionRow);
    wrap.appendChild(counterCard);

    // ==================== 5. 历史当班情况台账（按日期倒序） ====================
    const sortedLogs = getSortedLogs(data.shiftLogs);
    const historyHeadCard = document.createElement("section");
    historyHeadCard.className = "card";
    const historyTitle = document.createElement("h2");
    historyTitle.className = "card-title";
    historyTitle.textContent = "历史当班情况台账（" + sortedLogs.length + "）";
    historyHeadCard.appendChild(historyTitle);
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
          const normVehs = normalizeVehicles(rec);
          const normMobileVehs = normalizeMobileVehicles(rec);
          draft = {
            editingId: rec.id,
            date: rec.date || App.Utils.formatDateOnly(new Date()),
            shiftKey: rec.shiftKey || "morning",
            vehicles: normVehs.length > 0 ? normVehs : [createVehicleEntry("")],
            mobilePeople: sanitizeCount(rec.mobilePeople, false),
            mobileVehicles: normMobileVehs,
            dailySummary: normalizeDailySummary(rec),
            obstacleHits: normalizeObstacleHits(rec.obstacleHits),
            handoverNote: rec.handoverNote || ""
          };
          persistDraft();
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

  App.Modules = App.Modules || {};
  App.Modules["shift-stats"] = {
    render: render,
    buildHandoverReport: buildHandoverReport,
    formatObstacleSummary: formatObstacleSummary,
    normalizeVehicles: normalizeVehicles,
    normalizeMobileVehicles: normalizeMobileVehicles,
    calculateMileageSummary: calculateMileageSummary,
    findLastEndKmForVehicle: findLastEndKmForVehicle,
    openVehicleManagerModal: openVehicleManagerModal,
    createEmptyDailySummary: createEmptyDailySummary,
    normalizeDailySummary: normalizeDailySummary,
    getCurrentShiftContext: getCurrentShiftContext,
    getLinkedCompensationTotals: getLinkedCompensationTotals,
    syncCompensationToShiftLogs: syncCompensationToShiftLogs,
    getWeekdayFixedReminder: getWeekdayFixedReminder,
    getFabConfig: getFabConfig,
    openNewsIdeasView: openNewsIdeasView,
    closeNewsIdeasView: closeNewsIdeasView
  };
})(window);
