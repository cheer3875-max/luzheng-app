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

  // 当班核心次数统计：施工检查次数、清障次数、报修处数
  const COUNTER_FIELDS = [
    { key: "constructionChecks", label: "施工检查次数", unit: "次" },
    { key: "clearanceCount", label: "清障次数", unit: "次" },
    { key: "repairCount", label: "报修处数", unit: "处" }
  ];

  /** @type {object | null} */
  let draft = null;
  let activeSubTab = "shift";
  let showNewsIdeas = false;
  let includeOpenIssuesOnCopy = true;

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
   * 退出“通讯稿灵感”子视图返回上班统计。
   * @returns {void}
   */
  function closeNewsIdeasView() {
    showNewsIdeas = false;
    App.renderCurrentTab();
    global.scrollTo(0, 0);
  }

  /**
   * 打开“新建上班统计”快捷弹窗，选择日期与班次后初始化空白表单（不跳转其他页面）。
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
    tip.textContent = "确认后将新建一份空白上班统计草稿，并定位到填写区顶部。";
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
      title: "新建上班统计",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      draft = createDraft(shiftSelect.value);
      draft.date = dateInput.value || App.Utils.formatDateOnly(new Date());
      activeSubTab = "shift";
      showNewsIdeas = false;
      close();
      App.renderCurrentTab();
      global.scrollTo(0, 0);
      App.UI.showToast("已新建空白上班统计", "success");
    });
  }

  /**
   * 返回当前上班统计视图下右下角悬浮 + 按钮的标签与点击行为。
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
      label: "新建上班统计",
      action: openNewShiftModal
    };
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
   * 计算基础车辆起止公里数差值；交班小于接班时标记异常并归零防负数。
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
   * 从新旧结构记录中统一提取基础车辆起止公里数与机动班直接公里数列表，保证历史数据完全兼容。
   * @param {object} rec - 上班统计记录或草稿
   * @returns {{baseStartKm: string, baseEndKm: string, mobileKmList: Array<{id: string, km: string}>}} 规范化公里数结构
   */
  function normalizeMileageFields(rec) {
    if (!rec || typeof rec !== "object") {
      return { baseStartKm: "", baseEndKm: "", mobileKmList: [] };
    }

    // 1. 新结构（baseStartKm/baseEndKm + mobileKmList）
    if (
      rec.baseStartKm !== undefined ||
      rec.baseEndKm !== undefined ||
      Array.isArray(rec.mobileKmList)
    ) {
      const list = Array.isArray(rec.mobileKmList)
        ? rec.mobileKmList
            .filter(function (item) {
              return Boolean(item) && typeof item === "object";
            })
            .map(function (item) {
              return {
                id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("mkm"),
                km: item.km !== undefined && item.km !== null ? String(item.km).trim() : ""
              };
            })
        : [];
      return {
        baseStartKm: rec.baseStartKm !== undefined && rec.baseStartKm !== null ? String(rec.baseStartKm).trim() : "",
        baseEndKm: rec.baseEndKm !== undefined && rec.baseEndKm !== null ? String(rec.baseEndKm).trim() : "",
        mobileKmList: list
      };
    }

    // 2. 兼容上一版 kmEntries 结构（第 1 段视作基础起止，其余段换算为机动班直接公里数）
    if (Array.isArray(rec.kmEntries) && rec.kmEntries.length > 0) {
      const first = rec.kmEntries[0] || {};
      const mobileList = [];
      for (let i = 1; i < rec.kmEntries.length; i += 1) {
        const seg = rec.kmEntries[i] || {};
        const dist = calcRangeDistance(seg.startKm, seg.endKm).distance;
        if (dist > 0) {
          mobileList.push({ id: App.Utils.generateId("mkm"), km: formatKm(dist) });
        }
      }
      return {
        baseStartKm: first.startKm !== undefined && first.startKm !== null ? String(first.startKm).trim() : "",
        baseEndKm: first.endKm !== undefined && first.endKm !== null ? String(first.endKm).trim() : "",
        mobileKmList: mobileList
      };
    }

    // 3. 兼容更早版本（mainStartKm/mainEndKm + mobileDistance/mobileDirectKm）
    const legacyMobile = [];
    const oldMobileDist = parseOptionalNumber(rec.mobileDistance || rec.mobileDirectKm);
    if (oldMobileDist !== null && oldMobileDist > 0) {
      legacyMobile.push({ id: App.Utils.generateId("mkm"), km: formatKm(oldMobileDist) });
    } else if (rec.mobileStartKm || rec.mobileEndKm) {
      const d = calcRangeDistance(rec.mobileStartKm, rec.mobileEndKm).distance;
      if (d > 0) {
        legacyMobile.push({ id: App.Utils.generateId("mkm"), km: formatKm(d) });
      }
    }
    return {
      baseStartKm: String(rec.mainStartKm || "").trim(),
      baseEndKm: String(rec.mainEndKm || "").trim(),
      mobileKmList: legacyMobile
    };
  }

  /**
   * 汇总基础车辆里程与全部机动班直接公里数。
   * @param {object} rec - 草稿或历史记录
   * @returns {{base: {distance: number, isNegative: boolean, hasRange: boolean}, mobileTotal: number, mobileValues: number[], total: number}} 汇总结果
   */
  function calculateMileageSummary(rec) {
    const fields = normalizeMileageFields(rec);
    const base = calcRangeDistance(fields.baseStartKm, fields.baseEndKm);
    let mobileTotal = 0;
    const mobileValues = fields.mobileKmList.map(function (item) {
      const val = parseOptionalNumber(item.km);
      const safe = val !== null ? App.Utils.roundMoney(val) : 0;
      mobileTotal = App.Utils.roundMoney(mobileTotal + safe);
      return safe;
    });
    return {
      base: base,
      mobileTotal: mobileTotal,
      mobileValues: mobileValues,
      total: App.Utils.roundMoney(base.distance + mobileTotal)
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
   * 创建全新的上班统计表单草稿。
   * 不同班次可能驾驶不同车辆，因此基础接/交班公里数保持空白不自动预填。
   * @param {string} [preferredShift] - 保持的班次键
   * @returns {object} 表单草稿对象
   */
  function createDraft(preferredShift) {
    return {
      editingId: null,
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: preferredShift || inferDefaultShiftKey(),
      baseStartKm: "",
      baseEndKm: "",
      mobilePeople: 0,
      mobileKmList: [],
      constructionChecks: 0,
      clearanceCount: 0,
      repairCount: 0,
      obstacleHits: [],
      handoverNote: ""
    };
  }

  /**
   * 获取当前编辑中的表单草稿。
   * @returns {object} 当前草稿
   */
  function ensureDraft() {
    if (!draft) {
      draft = createDraft();
    }
    if (!Array.isArray(draft.mobileKmList)) {
      draft.mobileKmList = [];
    }
    return draft;
  }

  /**
   * 生成规整的交接班纯文本报告，汇总所有最新字段供一键复制发群与下班粘贴导入。
   * @param {object} rec - 统计记录（草稿或已保存历史记录）
   * @returns {string} 规整纯文本
   */
  function buildHandoverReport(rec) {
    const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
    const fields = normalizeMileageFields(rec);
    const summary = calculateMileageSummary(fields);
    const people = Math.max(0, Math.floor(Number(rec.mobilePeople) || 0));

    const lines = [
      "【路政上班统计与交接班报告】",
      "日期：" + (rec.date || App.Utils.formatDateOnly(new Date())),
      "班次：" + shiftMeta.name + "（" + shiftMeta.timeRange + "）"
    ];

    if (summary.base.hasRange) {
      lines.push(
        "车辆公里数：" +
          formatKm(summary.base.distance) +
          " 公里（接班 " +
          fields.baseStartKm +
          " → 交班 " +
          fields.baseEndKm +
          "）"
      );
    } else if (fields.baseStartKm || fields.baseEndKm) {
      lines.push("车辆公里数：接班 " + (fields.baseStartKm || "未填") + " → 交班 " + (fields.baseEndKm || "未填"));
    } else {
      lines.push("车辆公里数：0 公里");
    }

    lines.push("机动班人数：" + people + " 人");

    const nonZeroMobile = summary.mobileValues
      .map(function (val, idx) {
        return { idx: idx + 1, val: val };
      })
      .filter(function (x) {
        return x.val > 0;
      });

    if (nonZeroMobile.length > 0) {
      const mobileDetail = nonZeroMobile
        .map(function (x) {
          return "机动班" + x.idx + "：" + formatKm(x.val) + " 公里";
        })
        .join("；");
      lines.push("机动班公里数：" + formatKm(summary.mobileTotal) + " 公里（" + mobileDetail + "）");
    } else if (fields.mobileKmList.length > 0) {
      lines.push("机动班公里数：0 公里");
    }

    lines.push("总行驶里程：" + formatKm(summary.total) + " 公里");
    lines.push("施工检查：" + (Number(rec.constructionChecks) || 0) + " 次");
    lines.push("清障次数：" + (Number(rec.clearanceCount) || 0) + " 次");
    lines.push("报修处数：" + (Number(rec.repairCount) || 0) + " 处");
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
   * 创建通用单手大按钮计数行（- / 数字输入 / +），供机动班人数与三项核心次数复用。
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
    let currentVal = Math.max(0, Math.floor(Number(initialValue) || 0));
    numInput.value = String(currentVal);

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "counter-step-btn is-plus";
    plusBtn.setAttribute("aria-label", labelText + "加1");
    plusBtn.textContent = "+";

    function applyValue(nextVal) {
      currentVal = Math.max(0, Math.floor(Number(nextVal) || 0));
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
      currentVal = Math.max(0, Math.floor(Number(numInput.value) || 0));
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
   * 渲染「上班统计」主视图（含“班次与交接 / 赔补偿计算”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const outerWrap = document.createElement("div");
    outerWrap.className = "section-stack";

    // 若当前处于“通讯稿灵感”子视图，独立渲染灵感模块并提供返回按钮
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

    // 顶部醒目「通讯稿灵感」快捷入口条（不新增底部 Tab）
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

    // ==================== 3. 车辆公里数记录与机动班 ====================
    const kmCard = document.createElement("section");
    kmCard.className = "card";

    const kmTitle = document.createElement("h2");
    kmTitle.className = "card-title";
    kmTitle.style.marginBottom = "12px";
    kmTitle.textContent = "车辆公里数记录";
    kmCard.appendChild(kmTitle);

    // 3.1 基础车辆起止公里数（不预填上一班，避免换车误填）
    const baseRow = document.createElement("div");
    baseRow.className = "form-row-2";

    const baseStartInput = document.createElement("input");
    baseStartInput.type = "number";
    baseStartInput.inputMode = "decimal";
    baseStartInput.min = "0";
    baseStartInput.step = "0.1";
    baseStartInput.className = "form-control";
    baseStartInput.placeholder = "接班公里数";
    baseStartInput.value = current.baseStartKm;

    const baseEndInput = document.createElement("input");
    baseEndInput.type = "number";
    baseEndInput.inputMode = "decimal";
    baseEndInput.min = "0";
    baseEndInput.step = "0.1";
    baseEndInput.className = "form-control";
    baseEndInput.placeholder = "交班公里数";
    baseEndInput.value = current.baseEndKm;

    baseRow.appendChild(App.UI.createFormGroup("接班公里数", baseStartInput));
    baseRow.appendChild(App.UI.createFormGroup("交班公里数", baseEndInput));
    kmCard.appendChild(baseRow);

    const baseKmResultEl = document.createElement("div");
    baseKmResultEl.className = "km-highlight-box";
    kmCard.appendChild(baseKmResultEl);

    // 3.2 机动班区块（机动班人数 + 直接填公里数，如 30 公里、20 公里）
    const divider = document.createElement("div");
    divider.className = "divider";
    kmCard.appendChild(divider);

    const mobileHead = document.createElement("div");
    mobileHead.className = "form-label-row";
    mobileHead.style.marginBottom = "10px";
    const mobileTitle = document.createElement("strong");
    mobileTitle.style.color = "var(--primary-dark)";
    mobileTitle.textContent = "机动班";

    const addMobileKmBtn = document.createElement("button");
    addMobileKmBtn.type = "button";
    addMobileKmBtn.className = "btn btn-sm btn-secondary";
    addMobileKmBtn.textContent = "+ 新增机动班公里数";
    addMobileKmBtn.addEventListener("click", function () {
      current.mobileKmList.push({
        id: App.Utils.generateId("mkm"),
        km: ""
      });
      App.renderCurrentTab();
    });

    mobileHead.appendChild(mobileTitle);
    mobileHead.appendChild(addMobileKmBtn);
    kmCard.appendChild(mobileHead);

    const mobilePeopleRow = createCounterRow("机动班人数（人）", current.mobilePeople, function (val) {
      current.mobilePeople = val;
    });
    mobilePeopleRow.style.marginBottom = current.mobileKmList.length > 0 ? "10px" : "0";
    kmCard.appendChild(mobilePeopleRow);

    const totalSub = document.createElement("div");
    totalSub.className = "text-muted";
    const totalVal = document.createElement("span");
    totalVal.className = "total-bar-value";

    function refreshMileageDisplays() {
      const summary = calculateMileageSummary(current);
      if (summary.base.isNegative) {
        baseKmResultEl.className = "km-highlight-box is-error";
        baseKmResultEl.textContent = "里程异常：交班公里数不能小于接班公里数，请核对";
      } else {
        baseKmResultEl.className = "km-highlight-box";
        baseKmResultEl.textContent = "本班车辆行驶里程：" + formatKm(summary.base.distance) + " 公里";
      }

      totalSub.textContent =
        "车辆 " + formatKm(summary.base.distance) + " + 机动班 " + formatKm(summary.mobileTotal) + " 公里";
      totalVal.textContent = formatKm(summary.total) + " km";
    }

    if (current.mobileKmList.length > 0) {
      const mobileListBox = document.createElement("div");
      mobileListBox.className = "section-stack";
      current.mobileKmList.forEach(function (item, idx) {
        const row = document.createElement("div");
        row.className = "mobile-km-row";

        const label = document.createElement("span");
        label.className = "mobile-km-label";
        label.textContent = "机动班 " + (idx + 1);

        const input = document.createElement("input");
        input.type = "number";
        input.inputMode = "decimal";
        input.min = "0";
        input.step = "0.1";
        input.className = "form-control mobile-km-input";
        input.placeholder = "行驶公里数（如 30）";
        input.value = item.km;
        input.addEventListener("input", function () {
          item.km = input.value;
          refreshMileageDisplays();
        });

        const unit = document.createElement("span");
        unit.className = "text-muted";
        unit.style.flexShrink = "0";
        unit.textContent = "km";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          current.mobileKmList.splice(idx, 1);
          App.renderCurrentTab();
        });

        row.appendChild(label);
        row.appendChild(input);
        row.appendChild(unit);
        row.appendChild(delBtn);
        mobileListBox.appendChild(row);
      });
      kmCard.appendChild(mobileListBox);
    }

    baseStartInput.addEventListener("input", function () {
      current.baseStartKm = baseStartInput.value;
      refreshMileageDisplays();
    });
    baseEndInput.addEventListener("input", function () {
      current.baseEndKm = baseEndInput.value;
      refreshMileageDisplays();
    });

    // 3.3 底部总行驶里程汇总区
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    totalBar.style.marginBottom = "0";
    const totalLeft = document.createElement("div");
    const totalLabel = document.createElement("div");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "总行驶里程";
    totalLeft.appendChild(totalLabel);
    totalLeft.appendChild(totalSub);
    totalBar.appendChild(totalLeft);
    totalBar.appendChild(totalVal);
    kmCard.appendChild(totalBar);

    refreshMileageDisplays();
    wrap.appendChild(kmCard);

    // ==================== 4. 当班核心次数统计、撞障碍物与交接备注 ====================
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
      const row = createCounterRow(field.label, current[field.key], function (val) {
        current[field.key] = val;
      });
      counterList.appendChild(row);
    });
    counterCard.appendChild(counterList);

    // 4.2 车辆撞障碍物记录（同一班次支持 0 条或多条）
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

        // 与通讯稿灵感联动：一键带入时间、桩号、车牌与障碍物名称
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
    handoverInput.placeholder = "记录需下一班重点跟进的隐患、未销号施工或特殊情况...";
    handoverInput.value = current.handoverNote;
    handoverInput.addEventListener("input", function () {
      current.handoverNote = handoverInput.value;
    });
    counterCard.appendChild(App.UI.createFormGroup("交接班备注", handoverInput));

    // 一键复制交接班报告时可附带未销号问题清单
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

    const actionRow = document.createElement("div");
    actionRow.className = "form-row-2";

    function validateBeforeAction() {
      const summary = calculateMileageSummary(current);
      if (summary.base.isNegative) {
        App.UI.showToast("交班公里数不能小于接班公里数，请先修正", "warning");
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
      const fields = normalizeMileageFields(current);
      const summary = calculateMileageSummary(fields);
      const now = Date.now();

      const record = {
        id: current.editingId || App.Utils.generateId("shift"),
        date: current.date || App.Utils.formatDateOnly(new Date()),
        shiftKey: current.shiftKey,
        baseStartKm: fields.baseStartKm,
        baseEndKm: fields.baseEndKm,
        mobileKmList: fields.mobileKmList.filter(function (x) {
          return x.km !== "";
        }),
        totalDistance: summary.total,
        mobilePeople: Math.max(0, Math.floor(Number(current.mobilePeople) || 0)),
        constructionChecks: Math.max(0, Math.floor(Number(current.constructionChecks) || 0)),
        clearanceCount: Math.max(0, Math.floor(Number(current.clearanceCount) || 0)),
        repairCount: Math.max(0, Math.floor(Number(current.repairCount) || 0)),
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

      // 重置为空白草稿（不预填上一班公里数）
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
          "在上方录入车辆公里数、机动班人数/公里数与巡查报修次数后点击保存，即可长期留存。"
        )
      );
    } else {
      sortedLogs.forEach(function (rec) {
        const shiftMeta = SHIFT_MAP[rec.shiftKey] || SHIFTS[0];
        const fields = normalizeMileageFields(rec);
        const summary = calculateMileageSummary(fields);
        const recHits = normalizeObstacleHits(rec.obstacleHits);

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
        head.appendChild(App.UI.createBadge("总计 " + formatKm(summary.total) + " km", "primary"));
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const baseSpan = document.createElement("span");
        baseSpan.textContent =
          "车辆：" +
          formatKm(summary.base.distance) +
          " km" +
          (summary.base.hasRange ? "（" + fields.baseStartKm + "→" + fields.baseEndKm + "）" : "");
        meta.appendChild(baseSpan);

        const peopleSpan = document.createElement("span");
        peopleSpan.textContent = "机动班：" + (Number(rec.mobilePeople) || 0) + "人";
        if (summary.mobileTotal > 0) {
          const detailStr = summary.mobileValues
            .filter(function (v) {
              return v > 0;
            })
            .map(function (v) {
              return formatKm(v);
            })
            .join("+");
          peopleSpan.textContent += " / " + formatKm(summary.mobileTotal) + " km（" + detailStr + "）";
        }
        meta.appendChild(peopleSpan);
        card.appendChild(meta);

        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.style.marginTop = "8px";
        badgeRow.appendChild(App.UI.createBadge("施工检查 " + (Number(rec.constructionChecks) || 0) + "次", "neutral"));
        badgeRow.appendChild(App.UI.createBadge("清障 " + (Number(rec.clearanceCount) || 0) + "次", "neutral"));
        badgeRow.appendChild(App.UI.createBadge("报修 " + (Number(rec.repairCount) || 0) + "处", "neutral"));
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
          draft = {
            editingId: rec.id,
            date: rec.date || App.Utils.formatDateOnly(new Date()),
            shiftKey: rec.shiftKey || "morning",
            baseStartKm: fields.baseStartKm,
            baseEndKm: fields.baseEndKm,
            mobilePeople: Number(rec.mobilePeople) || 0,
            mobileKmList: fields.mobileKmList.map(function (x) {
              return { id: x.id, km: x.km };
            }),
            constructionChecks: Number(rec.constructionChecks) || 0,
            clearanceCount: Number(rec.clearanceCount) || 0,
            repairCount: Number(rec.repairCount) || 0,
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
    normalizeMileageFields: normalizeMileageFields,
    calculateMileageSummary: calculateMileageSummary,
    getFabConfig: getFabConfig,
    openNewsIdeasView: openNewsIdeasView,
    closeNewsIdeasView: closeNewsIdeasView
  };
})(window);
