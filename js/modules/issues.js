(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const SOURCES = ["现场巡查", "会议要求", "监控转办"];
  const STATUSES = ["待处理", "跟进中", "已销号"];

  let filterStatus = "全部";
  let filterSource = "全部";
  let searchKeyword = "";

  /**
   * 判断问题是否为“今日到期”（未销号、尚未逾期且提醒日期为今天）。
   * @param {object} item - 问题记录
   * @param {number} [nowTs=Date.now()] - 参考时间戳
   * @returns {boolean} 是否今日到期
   */
  function isDueToday(item, nowTs) {
    if (!item || !item.remindAt || item.status === "已销号") {
      return false;
    }
    const target = new Date(item.remindAt);
    const targetTs = target.getTime();
    if (Number.isNaN(targetTs)) {
      return false;
    }
    const now = typeof nowTs === "number" ? nowTs : Date.now();
    if (targetTs < now) {
      return false;
    }
    const today = new Date(now);
    return (
      target.getFullYear() === today.getFullYear() &&
      target.getMonth() === today.getMonth() &&
      target.getDate() === today.getDate()
    );
  }

  /**
   * 统计问题概览栏所需的 4 项实时数量（待处理 / 已逾期 / 今日到期 / 已销号）。
   * @param {Array<object>} issues - 全部问题列表
   * @param {number} [nowTs=Date.now()] - 参考时间戳
   * @returns {{pending: number, overdue: number, dueToday: number, closed: number}} 统计计数
   */
  function computeStats(issues, nowTs) {
    const now = typeof nowTs === "number" ? nowTs : Date.now();
    const stats = { pending: 0, overdue: 0, dueToday: 0, closed: 0 };
    (issues || []).forEach(function (item) {
      if (!item) {
        return;
      }
      if (item.status === "待处理") {
        stats.pending += 1;
      } else if (item.status === "已销号") {
        stats.closed += 1;
      }
      if (item.status !== "已销号" && item.remindAt) {
        const targetTs = new Date(item.remindAt).getTime();
        if (!Number.isNaN(targetTs)) {
          if (targetTs < now) {
            stats.overdue += 1;
          } else if (isDueToday(item, now)) {
            stats.dueToday += 1;
          }
        }
      }
    });
    return stats;
  }

  /**
   * 按状态（含“已逾期”“今日到期”）、来源分类和关键词过滤问题列表。
   * @param {Array<object>} issues - 全部问题列表
   * @param {{status?: string, source?: string, keyword?: string, nowTs?: number}} [opts] - 筛选条件
   * @returns {Array<object>} 匹配的问题数组
   */
  function filterIssues(issues, opts) {
    const options = opts || {};
    const status = options.status || "全部";
    const source = options.source || "全部";
    const now = typeof options.nowTs === "number" ? options.nowTs : Date.now();
    const terms = String(options.keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return (issues || []).filter(function (item) {
      if (!item) {
        return false;
      }
      let matchStatus = true;
      if (status === "已逾期") {
        const ts = item.remindAt ? new Date(item.remindAt).getTime() : NaN;
        matchStatus = item.status !== "已销号" && !Number.isNaN(ts) && ts < now;
      } else if (status === "今日到期") {
        matchStatus = isDueToday(item, now);
      } else if (status !== "全部") {
        matchStatus = item.status === status;
      }
      if (!matchStatus) {
        return false;
      }

      if (source !== "全部" && item.source !== source) {
        return false;
      }

      if (terms.length > 0) {
        const haystack = [item.description, item.stake, item.note].join(" ").toLowerCase();
        return terms.every(function (kw) {
          return haystack.indexOf(kw) !== -1;
        });
      }
      return true;
    });
  }

  /**
   * 统计未销号且已逾期或即将到期的问题，用于顶部横幅与底部导航角标。
   * @param {Array<object>} issues - 全部问题列表
   * @returns {{overdue: Array<object>, soon: Array<object>}} 逾期与即将到期分组
   */
  function getUrgentIssues(issues) {
    const overdue = [];
    const soon = [];
    (issues || []).forEach(function (item) {
      const meta = App.Utils.getReminderMeta(item.remindAt, item.status);
      if (meta.state === "overdue") {
        overdue.push({ item: item, meta: meta });
      } else if (meta.state === "soon") {
        soon.push({ item: item, meta: meta });
      }
    });
    return { overdue: overdue, soon: soon };
  }

  /**
   * 获取问题状态对应的徽章语义色。
   * @param {string} status - 问题状态
   * @returns {"danger"|"warning"|"success"|"neutral"} 颜色类别
   */
  function getStatusTone(status) {
    if (status === "待处理") {
      return "warning";
    }
    if (status === "跟进中") {
      return "primary";
    }
    if (status === "已销号") {
      return "success";
    }
    return "neutral";
  }

  /**
   * 打开自定义快捷标签管理弹窗，独立读写 localStorage。
   * @param {Function} onChanged - 标签增删后刷新父弹窗快捷标签区的回调
   * @returns {void}
   */
  function openQuickTagManager(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addRow = document.createElement("div");
    addRow.className = "search-row";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.placeholder = "输入常用巡查标签（如：护栏受损、边坡滑塌）";
    input.maxLength = 30;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary";
    addBtn.textContent = "新增";

    addRow.appendChild(input);
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderTagList() {
      listBox.textContent = "";
      const tags = App.getQuickTags();
      if (tags.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无自定义快捷标签", "新增常用问题描述词，录入时一键点击追加。")
        );
        return;
      }

      tags.forEach(function (tag) {
        const row = document.createElement("div");
        row.className = "routine-item";
        row.style.alignItems = "center";
        row.style.justifyContent = "space-between";

        const label = document.createElement("span");
        label.style.fontWeight = "600";
        label.textContent = tag;

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = App.getQuickTags().filter(function (t) {
            return t !== tag;
          });
          App.setQuickTags(next);
          renderTagList();
          if (onChanged) {
            onChanged();
          }
          App.UI.showToast("已删除标签", "info");
        });

        row.appendChild(label);
        row.appendChild(delBtn);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const text = input.value.trim();
      if (!text) {
        App.UI.showToast("请输入标签名称", "warning");
        input.focus();
        return;
      }
      const tags = App.getQuickTags();
      if (tags.indexOf(text) !== -1) {
        App.UI.showToast("该标签已存在", "warning");
        return;
      }
      App.setQuickTags(tags.concat([text]));
      input.value = "";
      input.focus();
      renderTagList();
      if (onChanged) {
        onChanged();
      }
      App.UI.showToast("已新增快捷标签", "success");
    }

    addBtn.addEventListener("click", handleAdd);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    renderTagList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "管理自定义快捷标签",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 打开问题极速录入/编辑弹窗（可由任意页面的右下角悬浮 + 按钮唤起）。
   * @param {object | null} [existingIssue=null] - 编辑模式时传入原问题对象
   * @returns {void}
   */
  function openIssueModal(existingIssue) {
    const isEdit = Boolean(existingIssue);
    const form = document.createElement("div");

    // 1. 问题描述 + 自定义快捷标签栏
    const descInput = document.createElement("textarea");
    descInput.id = "issue-desc-input";
    descInput.className = "form-control";
    descInput.placeholder = "请输入具体问题描述，也可点击下方自定义标签快速追加...";
    descInput.value = isEdit ? existingIssue.description || "" : "";

    const manageTagBtn = document.createElement("button");
    manageTagBtn.type = "button";
    manageTagBtn.className = "btn btn-sm btn-secondary";
    manageTagBtn.textContent = "管理标签";

    const descGroup = App.UI.createFormGroup("问题描述", descInput, {
      required: true,
      rightEl: manageTagBtn
    });

    const quickTagBox = document.createElement("div");
    quickTagBox.className = "quick-tags-box";
    descGroup.appendChild(quickTagBox);
    form.appendChild(descGroup);

    function renderQuickTags() {
      quickTagBox.textContent = "";
      const tags = App.getQuickTags();
      if (tags.length === 0) {
        const hint = document.createElement("span");
        hint.className = "text-muted";
        hint.textContent = "暂无快捷标签，点击右侧“管理标签”可自定义常用词。";
        quickTagBox.appendChild(hint);
        return;
      }
      tags.forEach(function (tag) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-tag-btn";
        btn.textContent = "+ " + tag;
        btn.addEventListener("click", function () {
          const current = descInput.value;
          const sep = current && !/[\s，。；、]$/.test(current) ? " " : "";
          descInput.value = current + sep + tag;
          descInput.focus();
        });
        quickTagBox.appendChild(btn);
      });
    }

    manageTagBtn.addEventListener("click", function () {
      openQuickTagManager(renderQuickTags);
    });
    renderQuickTags();

    // 2. 桩号/位置
    const stakeInput = document.createElement("input");
    stakeInput.id = "issue-stake-input";
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K125+300 上行 / 某收费站出口";
    stakeInput.value = isEdit ? existingIssue.stake || "" : "";
    form.appendChild(App.UI.createFormGroup("桩号 / 位置", stakeInput));

    // 3. 来源分类 + 状态
    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const sourceSelect = document.createElement("select");
    sourceSelect.id = "issue-source-select";
    sourceSelect.className = "form-control";
    SOURCES.forEach(function (src) {
      const opt = document.createElement("option");
      opt.value = src;
      opt.textContent = src;
      sourceSelect.appendChild(opt);
    });
    sourceSelect.value = isEdit && existingIssue.source ? existingIssue.source : SOURCES[0];

    const statusSelect = document.createElement("select");
    statusSelect.id = "issue-status-select";
    statusSelect.className = "form-control";
    STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit && existingIssue.status ? existingIssue.status : STATUSES[0];

    row2.appendChild(App.UI.createFormGroup("来源分类", sourceSelect));
    row2.appendChild(App.UI.createFormGroup("处理状态", statusSelect));
    form.appendChild(row2);

    // 4. 提醒时间预设与自定义时间
    const remindInput = document.createElement("input");
    remindInput.id = "issue-remind-input";
    remindInput.type = "datetime-local";
    remindInput.className = "form-control";
    remindInput.value = isEdit && existingIssue.remindAt ? App.Utils.toDateTimeLocalValue(existingIssue.remindAt) : "";

    const clearRemindBtn = document.createElement("button");
    clearRemindBtn.type = "button";
    clearRemindBtn.className = "btn btn-sm btn-outline";
    clearRemindBtn.textContent = "清除提醒";
    clearRemindBtn.addEventListener("click", function () {
      remindInput.value = "";
    });

    const remindGroup = App.UI.createFormGroup("提醒时间（选填）", remindInput, {
      rightEl: clearRemindBtn
    });

    const presetRow = document.createElement("div");
    presetRow.className = "preset-row";

    const presets = [
      {
        label: "2小时后",
        getDate: function () {
          return new Date(Date.now() + 2 * 60 * 60 * 1000);
        }
      },
      {
        label: "今天18点",
        getDate: function () {
          const now = new Date();
          const target = new Date();
          target.setHours(18, 0, 0, 0);
          // 若当前已过今日 18:00，自动顺延至明日 18:00，避免录入即逾期
          if (target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
            App.UI.showToast("当前已过18点，已自动设为明天18点", "info");
          }
          return target;
        }
      },
      {
        label: "明天此时",
        getDate: function () {
          return new Date(Date.now() + 24 * 60 * 60 * 1000);
        }
      },
      {
        label: "自定义时间",
        custom: true
      }
    ];

    presets.forEach(function (preset) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-secondary";
      btn.textContent = preset.label;
      btn.addEventListener("click", function () {
        if (preset.custom) {
          remindInput.focus();
          if (typeof remindInput.showPicker === "function") {
            try {
              remindInput.showPicker();
            } catch (_) {
              // 部分移动端浏览器限制非直接交互触发 showPicker，静默回退到聚焦即可
            }
          }
          return;
        }
        remindInput.value = App.Utils.toDateTimeLocalValue(preset.getDate());
      });
      presetRow.appendChild(btn);
    });

    remindGroup.insertBefore(presetRow, remindInput);
    form.appendChild(remindGroup);

    // 5. 备注
    const noteInput = document.createElement("textarea");
    noteInput.id = "issue-note-input";
    noteInput.className = "form-control";
    noteInput.placeholder = "补充现场处置情况、对接人或后续跟进要点...";
    noteInput.value = isEdit ? existingIssue.note || "" : "";
    form.appendChild(App.UI.createFormGroup("备注", noteInput));

    // 底部按钮
    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "立即录入";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑问题事项" : "快速录入问题",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const description = descInput.value.trim();
      if (!description) {
        App.UI.showToast("请填写问题描述", "warning");
        descInput.focus();
        return;
      }

      const remindVal = App.Utils.toSafeIsoString(remindInput.value);
      const now = Date.now();
      const data = App.getData();

      if (isEdit) {
        data.issues = data.issues.map(function (item) {
          if (item.id === existingIssue.id) {
            return {
              id: item.id,
              description: description,
              stake: stakeInput.value.trim(),
              source: sourceSelect.value,
              status: statusSelect.value,
              note: noteInput.value.trim(),
              remindAt: remindVal,
              createdAt: item.createdAt,
              updatedAt: now
            };
          }
          return item;
        });
      } else {
        data.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: description,
          stake: stakeInput.value.trim(),
          source: sourceSelect.value,
          status: statusSelect.value,
          note: noteInput.value.trim(),
          remindAt: remindVal,
          createdAt: now,
          updatedAt: now
        });
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "问题已更新" : "问题已录入", "success");
    });
  }

  /**
   * 渲染问题跟踪主视图。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const data = App.getData();
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    // 1. 顶部置顶强提醒横幅（已逾期 / 即将到期）
    const urgent = getUrgentIssues(data.issues);
    if (urgent.overdue.length > 0 || urgent.soon.length > 0) {
      const banner = document.createElement("section");
      banner.className = "alert-banner" + (urgent.overdue.length === 0 ? " is-warning" : "");

      const title = document.createElement("div");
      title.className = "alert-banner-title";
      const titleText = document.createElement("span");
      titleText.textContent =
        urgent.overdue.length > 0
          ? "预警：有 " + urgent.overdue.length + " 项已逾期" + (urgent.soon.length > 0 ? "，" + urgent.soon.length + " 项即将到期" : "")
          : "提醒：有 " + urgent.soon.length + " 项即将在24小时内到期";
      title.appendChild(titleText);
      banner.appendChild(title);

      const ul = document.createElement("ul");
      ul.className = "alert-banner-list";
      urgent.overdue.concat(urgent.soon).slice(0, 5).forEach(function (entry) {
        const li = document.createElement("li");
        const prefix = entry.item.stake ? "[" + entry.item.stake + "] " : "";
        li.textContent = prefix + entry.item.description + "（" + entry.meta.label + "）";
        ul.appendChild(li);
      });
      banner.appendChild(ul);
      wrap.appendChild(banner);
    }

    // 2. 紧凑数据概览栏（待处理 / 已逾期 / 今日到期 / 已销号，点击即筛选）
    const stats = computeStats(data.issues);
    const statsBar = document.createElement("section");
    statsBar.className = "issue-stats-bar";
    statsBar.setAttribute("aria-label", "问题数据概览");

    [
      { key: "待处理", label: "待处理", count: stats.pending, cls: "is-pending" },
      { key: "已逾期", label: "已逾期", count: stats.overdue, cls: "is-overdue" },
      { key: "今日到期", label: "今日到期", count: stats.dueToday, cls: "is-today" },
      { key: "已销号", label: "已销号", count: stats.closed, cls: "is-closed" }
    ].forEach(function (stat) {
      const cardBtn = document.createElement("button");
      cardBtn.type = "button";
      cardBtn.className =
        "issue-stat-card " + stat.cls + (filterStatus === stat.key ? " is-active" : "");

      const numEl = document.createElement("span");
      numEl.className = "issue-stat-num";
      numEl.textContent = String(stat.count);

      const labelEl = document.createElement("span");
      labelEl.className = "issue-stat-label";
      labelEl.textContent = stat.label;

      cardBtn.appendChild(numEl);
      cardBtn.appendChild(labelEl);
      cardBtn.addEventListener("click", function () {
        // 再次点击当前选中的统计项可恢复“全部”视图
        filterStatus = filterStatus === stat.key ? "全部" : stat.key;
        App.renderCurrentTab();
      });
      statsBar.appendChild(cardBtn);
    });
    wrap.appendChild(statsBar);

    // 3. 搜索与单行横向滑动筛选卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索问题描述、桩号/位置或备注...";
    searchInput.value = searchKeyword;
    searchInput.style.marginBottom = "10px";
    filterCard.appendChild(searchInput);

    const statusLabel = document.createElement("div");
    statusLabel.className = "text-muted";
    statusLabel.style.marginBottom = "6px";
    statusLabel.textContent = "按状态筛选";
    filterCard.appendChild(statusLabel);

    const statusChips = document.createElement("div");
    statusChips.className = "chip-scroll-x";
    const statusOptions = ["全部", "已逾期"].concat(STATUSES);
    if (filterStatus === "今日到期") {
      statusOptions.splice(2, 0, "今日到期");
    }
    statusOptions.forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      let extraCls = "";
      if (st === "已逾期") {
        extraCls = " chip-btn-danger";
      } else if (st === "今日到期") {
        extraCls = " chip-btn-warning";
      }
      btn.className = "chip-btn" + extraCls + (filterStatus === st ? " is-active" : "");
      btn.textContent = st;
      btn.addEventListener("click", function () {
        filterStatus = st;
        App.renderCurrentTab();
      });
      statusChips.appendChild(btn);
    });
    filterCard.appendChild(statusChips);

    const sourceLabel = document.createElement("div");
    sourceLabel.className = "text-muted";
    sourceLabel.style.margin = "10px 0 6px";
    sourceLabel.textContent = "按来源筛选";
    filterCard.appendChild(sourceLabel);

    const sourceChips = document.createElement("div");
    sourceChips.className = "chip-scroll-x";
    ["全部"].concat(SOURCES).forEach(function (src) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (filterSource === src ? " is-active" : "");
      btn.textContent = src === "全部" ? "全部来源" : src;
      btn.addEventListener("click", function () {
        filterSource = src;
        App.renderCurrentTab();
      });
      sourceChips.appendChild(btn);
    });
    filterCard.appendChild(sourceChips);
    wrap.appendChild(filterCard);

    // 4. 问题列表容器（仅局部重绘，保证关键词连续输入时不丢失焦点）
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderIssueList() {
      listBox.textContent = "";
      const filtered = filterIssues(data.issues, {
        status: filterStatus,
        source: filterSource,
        keyword: searchKeyword
      })
        .slice()
        .sort(function (a, b) {
          const weight = { overdue: 0, soon: 1, normal: 2, none: 3 };
          const ma = App.Utils.getReminderMeta(a.remindAt, a.status);
          const mb = App.Utils.getReminderMeta(b.remindAt, b.status);
          if (weight[ma.state] !== weight[mb.state]) {
            return weight[ma.state] - weight[mb.state];
          }
          return (b.createdAt || 0) - (a.createdAt || 0);
        });

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            data.issues.length === 0 ? "暂无问题跟踪记录" : "当前筛选条件下暂无记录",
            data.issues.length === 0
              ? "点击右下角蓝色“+”按钮，随时快速录入现场巡查、会议或监控转办问题。"
              : "可清除搜索关键词或切换上方状态/来源筛选条件。",
            data.issues.length === 0 ? "快速录入问题" : "",
            function () {
              openIssueModal(null);
            }
          )
        );
        return;
      }

      const fragment = document.createDocumentFragment();
      filtered.forEach(function (item) {
        fragment.appendChild(createIssueCard(item));
      });
      listBox.appendChild(fragment);
    }

    searchInput.addEventListener("input", function () {
      searchKeyword = searchInput.value;
      renderIssueList();
    });

    renderIssueList();
    container.appendChild(wrap);
  }

  /**
   * 构建单条问题卡片。
   * @param {object} item - 问题对象
   * @returns {HTMLElement} 卡片节点
   */
  function createIssueCard(item) {
    const card = document.createElement("article");
    card.className = "card";
    const meta = App.Utils.getReminderMeta(item.remindAt, item.status);

    if (meta.state === "overdue") {
      card.style.borderColor = "var(--danger-border)";
      card.style.borderLeftWidth = "4px";
      card.style.borderLeftColor = "var(--danger)";
    } else if (meta.state === "soon") {
      card.style.borderColor = "var(--warning-border)";
      card.style.borderLeftWidth = "4px";
      card.style.borderLeftColor = "var(--warning)";
    }

    const head = document.createElement("div");
    head.className = "card-header";

    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = item.description;

    const badges = document.createElement("div");
    badges.className = "badge-row";
    badges.appendChild(App.UI.createBadge(item.status || "待处理", getStatusTone(item.status)));
    badges.appendChild(App.UI.createBadge(item.source || "现场巡查", "neutral"));

    head.appendChild(title);
    head.appendChild(badges);
    card.appendChild(head);

    const metaRow = document.createElement("div");
    metaRow.className = "card-meta";

    if (item.stake) {
      const stakeEl = document.createElement("span");
      stakeEl.textContent = "桩号/位置：" + item.stake;
      metaRow.appendChild(stakeEl);
    }

    const createdEl = document.createElement("span");
    createdEl.textContent = "录入：" + App.Utils.formatDateTime(item.createdAt);
    metaRow.appendChild(createdEl);

    if (item.remindAt) {
      const remindEl = document.createElement("span");
      remindEl.textContent = "提醒：" + App.Utils.formatDateTime(item.remindAt);
      metaRow.appendChild(remindEl);
    }
    card.appendChild(metaRow);

    if (meta.state !== "none") {
      const countdownWrap = document.createElement("div");
      countdownWrap.style.marginTop = "8px";
      const tone = meta.state === "overdue" ? "danger" : meta.state === "soon" ? "warning" : "primary";
      countdownWrap.appendChild(App.UI.createBadge(meta.label, tone));
      card.appendChild(countdownWrap);
    }

    if (item.note) {
      const note = document.createElement("p");
      note.className = "card-note";
      note.textContent = "备注：" + item.note;
      card.appendChild(note);
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";

    if (item.status === "待处理") {
      const followBtn = document.createElement("button");
      followBtn.type = "button";
      followBtn.className = "btn btn-sm btn-secondary";
      followBtn.textContent = "转跟进";
      followBtn.addEventListener("click", function () {
        item.status = "跟进中";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已转为跟进中", "info");
      });
      actions.appendChild(followBtn);
    }

    if (item.status !== "已销号") {
      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "btn btn-sm btn-primary";
      doneBtn.textContent = "一键销号";
      doneBtn.addEventListener("click", function () {
        item.status = "已销号";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已一键销号", "success");
      });
      actions.appendChild(doneBtn);
    } else {
      const reopenBtn = document.createElement("button");
      reopenBtn.type = "button";
      reopenBtn.className = "btn btn-sm btn-outline";
      reopenBtn.textContent = "恢复跟进";
      reopenBtn.addEventListener("click", function () {
        item.status = "跟进中";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已恢复为跟进中", "info");
      });
      actions.appendChild(reopenBtn);
    }

    if (item.remindAt) {
      const icsBtn = document.createElement("button");
      icsBtn.type = "button";
      icsBtn.className = "btn btn-sm btn-secondary";
      icsBtn.textContent = "导出日历提醒 (.ics)";
      icsBtn.addEventListener("click", function () {
        const ok = App.Utils.downloadIssueIcs(item);
        App.UI.showToast(ok ? "已生成日历提醒文件 (.ics)" : "提醒时间无效，无法导出", ok ? "success" : "error");
      });
      actions.appendChild(icsBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-outline";
    editBtn.textContent = "编辑";
    editBtn.addEventListener("click", function () {
      openIssueModal(item);
    });
    actions.appendChild(editBtn);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-sm btn-danger-outline";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", function () {
      App.UI.confirmDialog("确认删除", "确定要删除这条问题记录吗？删除后无法恢复。", {
        confirmText: "删除",
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const data = App.getData();
        data.issues = data.issues.filter(function (x) {
          return x.id !== item.id;
        });
        App.commitData();
        App.UI.showToast("已删除问题记录", "info");
      });
    });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    return card;
  }

  App.Modules = App.Modules || {};
  App.Modules.issues = {
    render: render,
    openIssueModal: openIssueModal,
    getUrgentIssues: getUrgentIssues,
    computeStats: computeStats,
    filterIssues: filterIssues
  };
})(window);
