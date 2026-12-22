(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 三班次定义及建议模板（仅在用户主动点击“一键填入建议模板”时写入，绝不自动预制假数据）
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

  const COUNTER_FIELDS = [
    { key: "constructionChecks", label: "施工检查次数", unit: "次" },
    { key: "clearanceCount", label: "清障次数", unit: "次" },
    { key: "serviceAreaChecks", label: "服务区巡查次数", unit: "次" }
  ];

  /** @type {object | null} */
  let draft = null;
  let activeSubTab = "shift";
  let includeOpenIssuesOnCopy = true;

  /**
   * 同步刷新新建草稿的接班公里数（在粘贴导入上一班交接记录后调用）。
   * 若用户已在编辑旧记录或已手动输入接班公里数，则不覆盖用户输入。
   * @returns {void}
   */
  function syncDraftFromLatest() {
    if (!draft || draft.editingId) {
      return;
    }
    const lastEnd = getLastMainEndKm();
    if (lastEnd && (!draft.mainStartKm || draft.autoFilledStartKm)) {
      draft.mainStartKm = lastEnd;
      draft.autoFilledStartKm = true;
    }
  }

  /**
   * 格式化公里数，保留合理小数精度并去掉无意义的 .00 尾数，避免二进制浮点误差。
   * @param {number} value - 公里数值
   * @returns {string} 易读公里数文本
   */
  function formatKm(value) {
    const rounded = App.Utils.roundMoney(value);
    if (Number.isInteger(rounded)) {
      return String(rounded);
    }
    return String(rounded);
  }

  /**
   * 解析非负数字输入，空白或非法值返回 null 以便区分“未填写”与“0”。
   * @param {string|number} raw - 原始输入
   * @returns {number | null} 有效数字或 null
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
   * 计算起止公里数差值；遇到交班小于接班时标记异常并将有效里程归零防止负数错误。
   * @param {string|number} startRaw - 接班公里数
   * @param {string|number} endRaw - 交班公里数
   * @returns {{distance: number, isNegative: boolean, hasRange: boolean}} 里程计算结果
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
   * 计算机动班本班行驶里程（兼容“起止表盘自动算”与“直接填行驶里程”两种模式）。
   * @param {object} targetDraft - 当前表单数据
   * @returns {{distance: number, isNegative: boolean}} 机动班里程结果
   */
  function calcMobileDistance(targetDraft) {
    if (targetDraft.mobileKmMode === "direct") {
      const directVal = parseOptionalNumber(targetDraft.mobileDirectKm);
      return {
        distance: directVal !== null ? App.Utils.roundMoney(directVal) : 0,
        isNegative: false
      };
    }
    const range = calcRangeDistance(targetDraft.mobileStartKm, targetDraft.mobileEndKm);
    return {
      distance: range.distance,
      isNegative: range.isNegative
    };
  }

  /**
   * 按日期与创建时间倒序排列上班统计历史记录。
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
   * 查找最新一条记录的主巡查车“交班公里数”，用于新建记录时自动预填“接班公里数”。
   * @returns {string} 上一班交班公里数（无记录则返回空字符串）
   */
  function getLastMainEndKm() {
    const data = typeof App.getData === "function" ? App.getData() : null;
    if (!data || !Array.isArray(data.shiftLogs) || data.shiftLogs.length === 0) {
      return "";
    }
    const sorted = getSortedLogs(data.shiftLogs);
    for (let i = 0; i < sorted.length; i += 1) {
      const endVal = parseOptionalNumber(sorted[i].mainEndKm);
      if (endVal !== null) {
        return formatKm(endVal);
      }
    }
    return "";
  }

  /**
   * 按当前小时推测默认班次，减少外业人员手动切换成本。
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
   * @returns {Array<{id: string, plate: string, time: string, stake: string, obstacle: string, note: string}>} 规范化数组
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
          note: String(item.note || "").trim()
        };
      })
      .filter(function (item) {
        return item.plate !== "";
      });
  }

  /**
   * 将当班撞障碍物记录格式化为单行汇总文案（如：撞障碍物：1起（粤HXXXXX，14:20，K26XX，路面铁块））。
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
   * 创建新的上班统计表单草稿，并自动带入上一条记录的交班公里数。
   * @param {string} [preferredShift] - 保持的班次键
   * @returns {object} 表单草稿对象
   */
  function createDraft(preferredShift) {
    const lastEnd = getLastMainEndKm();
    return {
      editingId: null,
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: preferredShift || inferDefaultShiftKey(),
      mainStartKm: lastEnd,
      mainEndKm: "",
      autoFilledStartKm: Boolean(lastEnd),
      mobilePeople: "0",
      mobileKmMode: "range",
      mobileStartKm: "",
      mobileEndKm: "",
      mobileDirectKm: "",
      mobileNote: "",
      constructionChecks: 0,
      clearanceCount: 0,
      serviceAreaChecks: 0,
      obstacleHits: [],
      handoverNote: ""
    };
  }

  /**
   * 延迟初始化草稿，确保在 App.getData() 加载后自动读取上一条交班公里数。
   * @returns {object} 当前草稿
   */
  function ensureDraft() {
    if (!draft) {
      draft = createDraft();
    }
    return draft;
  }

  /**
   * 生成规整的交接班纯文本报告，供一键复制发群汇报。
   * @param {object} rec - 统计记录（草稿或已保存历史记录）
   * @returns {string} 规整纯文本
   */
  function buildHandoverReport(rec) {
    const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
    const mainCalc = calcRangeDistance(rec.mainStartKm, rec.mainEndKm);
    const mobileCalc = calcMobileDistance(rec);
    const totalKm = App.Utils.roundMoney(mainCalc.distance + mobileCalc.distance);

    let mainKmLine = "主巡查车里程：" + formatKm(mainCalc.distance) + " 公里";
    if (mainCalc.hasRange) {
      mainKmLine += "（接班 " + rec.mainStartKm + " → 交班 " + rec.mainEndKm + "）";
    }

    let mobileKmLine = "机动班里程：" + formatKm(mobileCalc.distance) + " 公里";
    if (rec.mobileKmMode !== "direct") {
      const mRange = calcRangeDistance(rec.mobileStartKm, rec.mobileEndKm);
      if (mRange.hasRange) {
        mobileKmLine += "（接班 " + rec.mobileStartKm + " → 交班 " + rec.mobileEndKm + "）";
      }
    }

    const people = Math.max(0, Math.floor(Number(rec.mobilePeople) || 0));
    const lines = [
      "【路政上班统计与交接班报告】",
      "日期：" + (rec.date || App.Utils.formatDateOnly(new Date())),
      "班次：" + shiftMeta.name + "（" + shiftMeta.timeRange + "）",
      mainKmLine,
      "机动班人数：" + people + " 人",
      mobileKmLine
    ];

    if (rec.mobileNote && String(rec.mobileNote).trim()) {
      lines.push("机动班备注：" + String(rec.mobileNote).trim());
    }

    lines.push("本班总行驶里程：" + formatKm(totalKm) + " 公里");
    lines.push("施工检查：" + (Number(rec.constructionChecks) || 0) + " 次");
    lines.push("清障次数：" + (Number(rec.clearanceCount) || 0) + " 次");
    lines.push("服务区巡查：" + (Number(rec.serviceAreaChecks) || 0) + " 次");
    lines.push(formatObstacleSummary(rec.obstacleHits));
    lines.push("交接班备注：" + (rec.handoverNote && String(rec.handoverNote).trim() ? String(rec.handoverNote).trim() : "无"));

    return lines.join("\n");
  }

  /**
   * 打开“车辆撞障碍物记录”精简录入/编辑弹窗（不做预设选项，方便现场手填）。
   * @param {object} targetDraft - 当前上班统计草稿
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

    const close = App.UI.openModal({
      title: isEdit ? "编辑撞障碍物记录" : "添加车辆撞障碍物记录",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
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
        note: noteInput.value.trim()
      };

      if (!Array.isArray(targetDraft.obstacleHits)) {
        targetDraft.obstacleHits = [];
      }
      if (isEdit) {
        targetDraft.obstacleHits[editIndex] = hit;
      } else {
        targetDraft.obstacleHits.push(hit);
      }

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

    // 新增条目输入区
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

    // 已有提醒编辑/删除列表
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
            shiftMeta.name + "暂无工作侧重点提醒",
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
   * 渲染「上班统计」主视图（含“班次与交接 / 赔补偿计算”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const outerWrap = document.createElement("div");
    outerWrap.className = "section-stack";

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

    const wrap = outerWrap;

    // ==================== 1. 三班次大号切换区 ====================
    const shiftCard = document.createElement("section");
    shiftCard.className = "card";

    const shiftHead = document.createElement("div");
    shiftHead.className = "card-header";
    const shiftTitle = document.createElement("h2");
    shiftTitle.className = "card-title";
    shiftTitle.textContent = current.editingId ? "编辑上班统计记录" : "选择当班班次";
    shiftHead.appendChild(shiftTitle);

    if (current.editingId) {
      const cancelEditBtn = document.createElement("button");
      cancelEditBtn.type = "button";
      cancelEditBtn.className = "btn btn-sm btn-outline";
      cancelEditBtn.textContent = "取消编辑";
      cancelEditBtn.addEventListener("click", function () {
        draft = createDraft(current.shiftKey);
        App.renderCurrentTab();
      });
      shiftHead.appendChild(cancelEditBtn);
    } else {
      const pasteShiftBtn = document.createElement("button");
      pasteShiftBtn.type = "button";
      pasteShiftBtn.className = "btn btn-sm btn-secondary";
      pasteShiftBtn.textContent = "粘贴导入交班";
      pasteShiftBtn.addEventListener("click", function () {
        if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
          App.HandoverSync.openImportModal();
        }
      });
      shiftHead.appendChild(pasteShiftBtn);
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
          App.renderCurrentTab();
        }
      });
      shiftGrid.appendChild(btn);
    });
    shiftCard.appendChild(shiftGrid);

    // 当班日期选择
    const dateInput = document.createElement("input");
    dateInput.id = "shift-date-input";
    dateInput.type = "date";
    dateInput.className = "form-control";
    dateInput.value = current.date;
    dateInput.addEventListener("change", function () {
      current.date = dateInput.value || App.Utils.formatDateOnly(new Date());
    });
    const dateGroup = App.UI.createFormGroup("当班日期", dateInput);
    dateGroup.style.marginTop = "12px";
    dateGroup.style.marginBottom = "0";
    shiftCard.appendChild(dateGroup);
    wrap.appendChild(shiftCard);

    // ==================== 2. 当班工作侧重点提醒卡片 ====================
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

    if (activeReminders.length === 0) {
      const emptyHint = document.createElement("p");
      emptyHint.className = "text-muted";
      emptyHint.style.margin = "0 0 10px";
      emptyHint.textContent =
        "暂未设置" + activeShift.name + "提醒。可点击右上角“编辑提醒”自由添加，或先一键填入常用建议模板再按需修改。";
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
      activeReminders.forEach(function (item) {
        const li = document.createElement("li");
        li.textContent = item;
        ul.appendChild(li);
      });
      reminderCard.appendChild(ul);
    }
    wrap.appendChild(reminderCard);

    // ==================== 3. 车辆公里数与机动班统计 ====================
    const kmCard = document.createElement("section");
    kmCard.className = "card";

    const kmTitle = document.createElement("h2");
    kmTitle.className = "card-title";
    kmTitle.style.marginBottom = "12px";
    kmTitle.textContent = "车辆公里数与机动班统计";
    kmCard.appendChild(kmTitle);

    // 3.1 主巡查车
    const mainSubTitle = document.createElement("div");
    mainSubTitle.className = "form-label-row";
    mainSubTitle.style.marginBottom = "8px";
    const mainLabel = document.createElement("strong");
    mainLabel.style.color = "var(--primary-dark)";
    mainLabel.textContent = "主巡查车";
    mainSubTitle.appendChild(mainLabel);
    if (current.autoFilledStartKm && !current.editingId) {
      mainSubTitle.appendChild(App.UI.createBadge("已自动预填上次交班里程", "primary"));
    }
    kmCard.appendChild(mainSubTitle);

    const mainRow = document.createElement("div");
    mainRow.className = "form-row-2";

    const mainStartInput = document.createElement("input");
    mainStartInput.type = "number";
    mainStartInput.inputMode = "decimal";
    mainStartInput.min = "0";
    mainStartInput.step = "0.1";
    mainStartInput.className = "form-control";
    mainStartInput.placeholder = "接班公里数";
    mainStartInput.value = current.mainStartKm;

    const mainEndInput = document.createElement("input");
    mainEndInput.type = "number";
    mainEndInput.inputMode = "decimal";
    mainEndInput.min = "0";
    mainEndInput.step = "0.1";
    mainEndInput.className = "form-control";
    mainEndInput.placeholder = "交班公里数";
    mainEndInput.value = current.mainEndKm;

    mainRow.appendChild(App.UI.createFormGroup("接班公里数", mainStartInput));
    mainRow.appendChild(App.UI.createFormGroup("交班公里数", mainEndInput));
    kmCard.appendChild(mainRow);

    const mainKmResultEl = document.createElement("div");
    mainKmResultEl.className = "km-highlight-box";
    kmCard.appendChild(mainKmResultEl);

    // 分割线
    const divider = document.createElement("div");
    divider.className = "divider";
    kmCard.appendChild(divider);

    // 3.2 机动班
    const mobileHead = document.createElement("div");
    mobileHead.className = "form-label-row";
    mobileHead.style.marginBottom = "10px";
    const mobileLabel = document.createElement("strong");
    mobileLabel.style.color = "var(--primary-dark)";
    mobileLabel.textContent = "机动班";

    const modeSwitch = document.createElement("div");
    modeSwitch.className = "badge-row";
    [
      { key: "range", label: "按起止公里算" },
      { key: "direct", label: "直接填里程" }
    ].forEach(function (mode) {
      const mBtn = document.createElement("button");
      mBtn.type = "button";
      mBtn.className = "chip-btn" + (current.mobileKmMode === mode.key ? " is-active" : "");
      mBtn.style.minHeight = "32px";
      mBtn.style.padding = "0 10px";
      mBtn.textContent = mode.label;
      mBtn.addEventListener("click", function () {
        if (current.mobileKmMode !== mode.key) {
          current.mobileKmMode = mode.key;
          App.renderCurrentTab();
        }
      });
      modeSwitch.appendChild(mBtn);
    });
    mobileHead.appendChild(mobileLabel);
    mobileHead.appendChild(modeSwitch);
    kmCard.appendChild(mobileHead);

    const mobilePeopleInput = document.createElement("input");
    mobilePeopleInput.type = "number";
    mobilePeopleInput.inputMode = "numeric";
    mobilePeopleInput.min = "0";
    mobilePeopleInput.step = "1";
    mobilePeopleInput.className = "form-control";
    mobilePeopleInput.placeholder = "0";
    mobilePeopleInput.value = current.mobilePeople;
    mobilePeopleInput.addEventListener("input", function () {
      current.mobilePeople = mobilePeopleInput.value;
    });
    kmCard.appendChild(App.UI.createFormGroup("机动班人数（人）", mobilePeopleInput));

    let mobileStartInput = null;
    let mobileEndInput = null;
    let mobileDirectInput = null;

    if (current.mobileKmMode === "direct") {
      mobileDirectInput = document.createElement("input");
      mobileDirectInput.type = "number";
      mobileDirectInput.inputMode = "decimal";
      mobileDirectInput.min = "0";
      mobileDirectInput.step = "0.1";
      mobileDirectInput.className = "form-control";
      mobileDirectInput.placeholder = "直接输入机动班本班行驶里程（公里）";
      mobileDirectInput.value = current.mobileDirectKm;
      kmCard.appendChild(App.UI.createFormGroup("机动班行驶里程（公里）", mobileDirectInput));
    } else {
      const mobileRow = document.createElement("div");
      mobileRow.className = "form-row-2";

      mobileStartInput = document.createElement("input");
      mobileStartInput.type = "number";
      mobileStartInput.inputMode = "decimal";
      mobileStartInput.min = "0";
      mobileStartInput.step = "0.1";
      mobileStartInput.className = "form-control";
      mobileStartInput.placeholder = "机动班接班公里数";
      mobileStartInput.value = current.mobileStartKm;

      mobileEndInput = document.createElement("input");
      mobileEndInput.type = "number";
      mobileEndInput.inputMode = "decimal";
      mobileEndInput.min = "0";
      mobileEndInput.step = "0.1";
      mobileEndInput.className = "form-control";
      mobileEndInput.placeholder = "机动班交班公里数";
      mobileEndInput.value = current.mobileEndKm;

      mobileRow.appendChild(App.UI.createFormGroup("机动班接班公里数", mobileStartInput));
      mobileRow.appendChild(App.UI.createFormGroup("机动班交班公里数", mobileEndInput));
      kmCard.appendChild(mobileRow);
    }

    const mobileKmResultEl = document.createElement("div");
    mobileKmResultEl.className = "km-highlight-box";
    kmCard.appendChild(mobileKmResultEl);

    const mobileNoteInput = document.createElement("input");
    mobileNoteInput.type = "text";
    mobileNoteInput.className = "form-control";
    mobileNoteInput.placeholder = "选填：机动班执勤路段或任务说明";
    mobileNoteInput.value = current.mobileNote;
    mobileNoteInput.addEventListener("input", function () {
      current.mobileNote = mobileNoteInput.value;
    });
    const mNoteGroup = App.UI.createFormGroup("机动班备注", mobileNoteInput);
    mNoteGroup.style.marginTop = "12px";
    kmCard.appendChild(mNoteGroup);

    // 3.3 总行驶里程汇总区
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    totalBar.style.marginBottom = "0";
    const totalLeft = document.createElement("div");
    const totalLabel = document.createElement("div");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "本班总行驶里程";
    const totalSub = document.createElement("div");
    totalSub.className = "text-muted";
    totalLeft.appendChild(totalLabel);
    totalLeft.appendChild(totalSub);

    const totalVal = document.createElement("span");
    totalVal.className = "total-bar-value";
    totalBar.appendChild(totalLeft);
    totalBar.appendChild(totalVal);
    kmCard.appendChild(totalBar);

    function refreshMileageDisplays() {
      const mainRes = calcRangeDistance(current.mainStartKm, current.mainEndKm);
      const mobileRes = calcMobileDistance(current);
      const sumKm = App.Utils.roundMoney(mainRes.distance + mobileRes.distance);

      if (mainRes.isNegative) {
        mainKmResultEl.className = "km-highlight-box is-error";
        mainKmResultEl.textContent = "主班里程异常：交班公里数不能小于接班公里数，请核对表盘读数";
      } else {
        mainKmResultEl.className = "km-highlight-box";
        mainKmResultEl.textContent = "主巡查车本班行驶里程：" + formatKm(mainRes.distance) + " 公里";
      }

      if (mobileRes.isNegative) {
        mobileKmResultEl.className = "km-highlight-box is-error";
        mobileKmResultEl.textContent = "机动班里程异常：交班公里数不能小于接班公里数，请核对";
      } else {
        mobileKmResultEl.className = "km-highlight-box";
        mobileKmResultEl.textContent = "机动班行驶里程：" + formatKm(mobileRes.distance) + " 公里";
      }

      totalSub.textContent = "主班 " + formatKm(mainRes.distance) + " + 机动班 " + formatKm(mobileRes.distance) + " 公里";
      totalVal.textContent = formatKm(sumKm) + " km";
    }

    mainStartInput.addEventListener("input", function () {
      current.mainStartKm = mainStartInput.value;
      current.autoFilledStartKm = false;
      refreshMileageDisplays();
    });
    mainEndInput.addEventListener("input", function () {
      current.mainEndKm = mainEndInput.value;
      refreshMileageDisplays();
    });
    if (mobileStartInput && mobileEndInput) {
      mobileStartInput.addEventListener("input", function () {
        current.mobileStartKm = mobileStartInput.value;
        refreshMileageDisplays();
      });
      mobileEndInput.addEventListener("input", function () {
        current.mobileEndKm = mobileEndInput.value;
        refreshMileageDisplays();
      });
    }
    if (mobileDirectInput) {
      mobileDirectInput.addEventListener("input", function () {
        current.mobileDirectKm = mobileDirectInput.value;
        refreshMileageDisplays();
      });
    }

    refreshMileageDisplays();
    wrap.appendChild(kmCard);

    // ==================== 4. 当班核心次数统计与交接班备注 ====================
    const counterCard = document.createElement("section");
    counterCard.className = "card";

    const counterTitle = document.createElement("h2");
    counterTitle.className = "card-title";
    counterTitle.style.marginBottom = "12px";
    counterTitle.textContent = "当班核心次数统计";
    counterCard.appendChild(counterTitle);

    const counterList = document.createElement("div");
    counterList.className = "section-stack";
    counterList.style.marginBottom = "14px";

    COUNTER_FIELDS.forEach(function (field) {
      const row = document.createElement("div");
      row.className = "counter-row";

      const labelEl = document.createElement("span");
      labelEl.className = "counter-label";
      labelEl.textContent = field.label;

      const stepper = document.createElement("div");
      stepper.className = "counter-stepper";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "counter-step-btn";
      minusBtn.setAttribute("aria-label", field.label + "减1");
      minusBtn.textContent = "−";

      const numInput = document.createElement("input");
      numInput.type = "number";
      numInput.inputMode = "numeric";
      numInput.min = "0";
      numInput.step = "1";
      numInput.className = "counter-value-input";
      numInput.setAttribute("aria-label", field.label);
      numInput.value = String(Math.max(0, Math.floor(Number(current[field.key]) || 0)));

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "counter-step-btn is-plus";
      plusBtn.setAttribute("aria-label", field.label + "加1");
      plusBtn.textContent = "+";

      function applyValue(nextVal) {
        const safe = Math.max(0, Math.floor(Number(nextVal) || 0));
        current[field.key] = safe;
        numInput.value = String(safe);
      }

      minusBtn.addEventListener("click", function () {
        applyValue((Number(current[field.key]) || 0) - 1);
      });

      plusBtn.addEventListener("click", function () {
        applyValue((Number(current[field.key]) || 0) + 1);
      });

      numInput.addEventListener("input", function () {
        if (numInput.value === "") {
          current[field.key] = 0;
          return;
        }
        const parsed = Math.max(0, Math.floor(Number(numInput.value) || 0));
        current[field.key] = parsed;
      });
      numInput.addEventListener("blur", function () {
        applyValue(current[field.key]);
      });

      stepper.appendChild(minusBtn);
      stepper.appendChild(numInput);
      stepper.appendChild(plusBtn);
      row.appendChild(labelEl);
      row.appendChild(stepper);
      counterList.appendChild(row);
    });
    counterCard.appendChild(counterList);

    // 4.2 车辆撞障碍物记录（同一班次支持 0 条或多条，自动汇总至交接班报告）
    const obsSection = document.createElement("div");
    obsSection.style.marginBottom = "14px";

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
          current.obstacleHits.splice(idx, 1);
          App.renderCurrentTab();
        });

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

        obsList.appendChild(itemEl);
      });
      obsSection.appendChild(obsList);
    }
    counterCard.appendChild(obsSection);

    const handoverInput = document.createElement("textarea");
    handoverInput.id = "shift-handover-note";
    handoverInput.className = "form-control";
    handoverInput.placeholder = "记录需下一班重点跟进的隐患、未销号施工或特殊情况...";
    handoverInput.value = current.handoverNote;
    handoverInput.addEventListener("input", function () {
      current.handoverNote = handoverInput.value;
    });
    counterCard.appendChild(App.UI.createFormGroup("交接班备注", handoverInput));

    // 一键复制交接班报告时可选择同时附带未销号问题清单，方便下一班一键粘贴导入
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
    attachText.textContent = "复制交接班报告时附带「未销号问题清单」（供下一班粘贴导入）";
    attachRow.appendChild(attachCb);
    attachRow.appendChild(attachText);
    counterCard.appendChild(attachRow);

    // 操作按钮：一键复制交接班报告 + 保存记录
    const actionRow = document.createElement("div");
    actionRow.className = "form-row-2";

    function validateBeforeAction() {
      const mainRes = calcRangeDistance(current.mainStartKm, current.mainEndKm);
      const mobileRes = calcMobileDistance(current);
      if (mainRes.isNegative) {
        App.UI.showToast("主巡查车交班公里数小于接班公里数，请先修正", "warning");
        return false;
      }
      if (mobileRes.isNegative) {
        App.UI.showToast("机动班交班公里数小于接班公里数，请先修正", "warning");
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
    saveBtn.textContent = current.editingId ? "保存修改" : "保存本班统计";
    saveBtn.addEventListener("click", function () {
      if (!validateBeforeAction()) {
        return;
      }
      const mainRes = calcRangeDistance(current.mainStartKm, current.mainEndKm);
      const mobileRes = calcMobileDistance(current);
      const totalKm = App.Utils.roundMoney(mainRes.distance + mobileRes.distance);
      const now = Date.now();

      const record = {
        id: current.editingId || App.Utils.generateId("shift"),
        date: current.date || App.Utils.formatDateOnly(new Date()),
        shiftKey: current.shiftKey,
        mainStartKm: String(current.mainStartKm || "").trim(),
        mainEndKm: String(current.mainEndKm || "").trim(),
        mainDistance: mainRes.distance,
        mobilePeople: Math.max(0, Math.floor(Number(current.mobilePeople) || 0)),
        mobileKmMode: current.mobileKmMode,
        mobileStartKm: String(current.mobileStartKm || "").trim(),
        mobileEndKm: String(current.mobileEndKm || "").trim(),
        mobileDirectKm: String(current.mobileDirectKm || "").trim(),
        mobileDistance: mobileRes.distance,
        mobileNote: String(current.mobileNote || "").trim(),
        totalDistance: totalKm,
        constructionChecks: Math.max(0, Math.floor(Number(current.constructionChecks) || 0)),
        clearanceCount: Math.max(0, Math.floor(Number(current.clearanceCount) || 0)),
        serviceAreaChecks: Math.max(0, Math.floor(Number(current.serviceAreaChecks) || 0)),
        obstacleHits: normalizeObstacleHits(current.obstacleHits),
        handoverNote: String(current.handoverNote || "").trim(),
        createdAt: now,
        updatedAt: now
      };

      if (!Array.isArray(data.shiftLogs)) {
        data.shiftLogs = [];
      }

      if (current.editingId) {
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

      // 保存后重建下一班草稿，自动把刚保存的交班公里数作为下一次的接班公里数
      draft = createDraft(current.shiftKey);
      App.commitData();
      App.UI.showToast(current.editingId ? "上班统计已更新" : "本班统计已保存", "success");
    });

    actionRow.appendChild(copyBtn);
    actionRow.appendChild(saveBtn);
    counterCard.appendChild(actionRow);
    wrap.appendChild(counterCard);

    // ==================== 5. 历史上班统计台账（按日期倒序） ====================
    const sortedLogs = getSortedLogs(data.shiftLogs);
    const historyHeadCard = document.createElement("section");
    historyHeadCard.className = "card";
    const historyTitle = document.createElement("h2");
    historyTitle.className = "card-title";
    historyTitle.textContent = "历史上班统计台账（" + sortedLogs.length + "）";
    historyHeadCard.appendChild(historyTitle);
    wrap.appendChild(historyHeadCard);

    if (sortedLogs.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          "暂无上班统计历史记录",
          "在上方填写当班公里数、巡查次数与交接班备注后点击保存，即可长期留存并自动衔接下一班接班里程。"
        )
      );
    } else {
      sortedLogs.forEach(function (rec) {
        const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
        const mainRes = calcRangeDistance(rec.mainStartKm, rec.mainEndKm);
        const mobileRes = calcMobileDistance(rec);
        const totalKm = App.Utils.roundMoney(mainRes.distance + mobileRes.distance);

        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";

        const titleWrap = document.createElement("div");
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = (rec.date || "未填日期") + " · " + shiftMeta.name;
        const subTime = document.createElement("div");
        subTime.className = "text-muted";
        subTime.textContent = shiftMeta.timeRange;
        titleWrap.appendChild(h3);
        titleWrap.appendChild(subTime);

        head.appendChild(titleWrap);
        head.appendChild(App.UI.createBadge("总计 " + formatKm(totalKm) + " km", "primary"));
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const m1 = document.createElement("span");
        m1.textContent =
          "主班：" +
          formatKm(mainRes.distance) +
          " km" +
          (mainRes.hasRange ? "（" + rec.mainStartKm + "→" + rec.mainEndKm + "）" : "");
        const m2 = document.createElement("span");
        m2.textContent =
          "机动班：" +
          (Number(rec.mobilePeople) || 0) +
          "人 / " +
          formatKm(mobileRes.distance) +
          " km";
        meta.appendChild(m1);
        meta.appendChild(m2);
        card.appendChild(meta);

        const recHits = normalizeObstacleHits(rec.obstacleHits);
        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.style.marginTop = "8px";
        badgeRow.appendChild(App.UI.createBadge("施工检查 " + (Number(rec.constructionChecks) || 0) + "次", "neutral"));
        badgeRow.appendChild(App.UI.createBadge("清障 " + (Number(rec.clearanceCount) || 0) + "次", "neutral"));
        badgeRow.appendChild(App.UI.createBadge("服务区巡查 " + (Number(rec.serviceAreaChecks) || 0) + "次", "neutral"));
        if (recHits.length > 0) {
          badgeRow.appendChild(App.UI.createBadge("撞障碍物 " + recHits.length + "起", "warning"));
        }
        card.appendChild(badgeRow);

        if (recHits.length > 0) {
          const obsSummary = document.createElement("p");
          obsSummary.className = "card-note";
          obsSummary.textContent = formatObstacleSummary(recHits);
          card.appendChild(obsSummary);
        }

        if (rec.mobileNote) {
          const mn = document.createElement("p");
          mn.className = "card-note";
          mn.textContent = "机动班备注：" + rec.mobileNote;
          card.appendChild(mn);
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
          draft = {
            editingId: rec.id,
            date: rec.date || App.Utils.formatDateOnly(new Date()),
            shiftKey: rec.shiftKey || "morning",
            mainStartKm: rec.mainStartKm !== undefined ? String(rec.mainStartKm) : "",
            mainEndKm: rec.mainEndKm !== undefined ? String(rec.mainEndKm) : "",
            autoFilledStartKm: false,
            mobilePeople: String(Number(rec.mobilePeople) || 0),
            mobileKmMode: rec.mobileKmMode === "direct" ? "direct" : "range",
            mobileStartKm: rec.mobileStartKm !== undefined ? String(rec.mobileStartKm) : "",
            mobileEndKm: rec.mobileEndKm !== undefined ? String(rec.mobileEndKm) : "",
            mobileDirectKm: rec.mobileDirectKm !== undefined ? String(rec.mobileDirectKm) : "",
            mobileNote: rec.mobileNote || "",
            constructionChecks: Number(rec.constructionChecks) || 0,
            clearanceCount: Number(rec.clearanceCount) || 0,
            serviceAreaChecks: Number(rec.serviceAreaChecks) || 0,
            obstacleHits: normalizeObstacleHits(rec.obstacleHits),
            handoverNote: rec.handoverNote || ""
          };
          App.renderCurrentTab();
          global.scrollTo(0, 0);
        });

        const delItemBtn = document.createElement("button");
        delItemBtn.type = "button";
        delItemBtn.className = "btn btn-sm btn-danger-outline";
        delItemBtn.textContent = "删除";
        delItemBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除 " + rec.date + " " + shiftMeta.name + " 的上班统计记录吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            data.shiftLogs = (data.shiftLogs || []).filter(function (x) {
              return x.id !== rec.id;
            });
            if (draft && draft.editingId === rec.id) {
              draft = createDraft(current.shiftKey);
            }
            App.commitData();
            App.UI.showToast("已删除上班统计记录", "info");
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
    syncDraftFromLatest: syncDraftFromLatest
  };
})(window);
