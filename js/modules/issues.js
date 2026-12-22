(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const SOURCES = ["现场巡查", "会议要求", "监控转办"];
  const STATUSES = ["待处理", "跟进中", "已销号"];

  // 默认聚焦“未销号”，避免历史已销号记录与当前在办事项混排
  let filterStatus = "未销号";
  let filterSource = "全部";
  let filterTag = "全部";
  let searchKeyword = "";
  let highlightedIssueId = null;

  /**
   * 问题描述自动分类标签规则（覆盖方向、节点、高频路政业务类型）。
   * 命中多个维度时同时打标，均未命中时兜底归入“其他事项”。
   */
  const AUTO_TAG_RULES = [
    { label: "广西方向", pattern: /广西方向|往广西|贺州方向|怀集方向|下行/ },
    { label: "广州方向", pattern: /广州方向|往广州|三水方向|肇庆方向|上行/ },
    { label: "双向", pattern: /双向|双幅/ },
    { label: "收费站", pattern: /收费站|站口|入口|出口|广场|治超|拒超|广宁站|怀集站|四会站|宾亨站|古水站/ },
    { label: "服务区", pattern: /服务区|停车区|加油站/ },
    { label: "隧道", pattern: /隧道/ },
    { label: "桥梁", pattern: /大桥|高架桥|桥梁|立交|匝道|互通/ },
    { label: "撞障碍物", pattern: /撞障碍物|障碍物|散落物|轮胎皮|铁块|木板|抛洒物|滴漏/ },
    { label: "逃逸", pattern: /逃逸|肇事逃逸|逃费|冲卡/ },
    { label: "事故/清障", pattern: /事故|追尾|碰撞|侧翻|起火|自燃|清障|拖车|故障车|坏车/ },
    { label: "路产受损", pattern: /护栏|波形梁|防眩板|立柱|标牌|隔离栅|赔补偿|路产|撞坏|受损/ },
    { label: "路面病害", pattern: /坑槽|裂缝|沉降|积水|塌方|滑坡|边坡|泥石流/ },
    { label: "涉路施工", pattern: /施工|占道|封路|改道|养护作业|建控区|违建/ },
    { label: "行人/动物", pattern: /行人|非机动车|摩托车|牛|狗|动物|上高速/ },
    { label: "设施报修", pattern: /报修|照明|路灯|反光|监控|情报板|机电/ }
  ];

  /**
   * 根据问题文本自动提取分类标签（方向 + 节点 + 业务类型）。
   * @param {string} text - 问题描述及备注文本
   * @returns {string[]} 去重后的分类标签数组（至少 1 个）
   */
  function extractAutoTags(text) {
    const content = String(text || "").trim();
    if (!content) {
      return [];
    }
    const tags = [];
    AUTO_TAG_RULES.forEach(function (rule) {
      if (rule.pattern.test(content) && tags.indexOf(rule.label) === -1) {
        tags.push(rule.label);
      }
    });
    return tags.length > 0 ? tags : ["其他事项"];
  }

  /**
   * 获取单条问题的分类标签（兼容历史未保存 autoTags 的旧记录，自动即时推导）。
   * @param {object} item - 问题对象
   * @returns {string[]} 分类标签数组
   */
  function getIssueAutoTags(item) {
    if (!item || typeof item !== "object") {
      return [];
    }
    if (Array.isArray(item.autoTags) && item.autoTags.length > 0) {
      return item.autoTags;
    }
    const combined = [item.description, item.stake, item.note].filter(Boolean).join(" ");
    return extractAutoTags(combined);
  }

  /**
   * 获取自动分类标签的展示语义色。
   * @param {string} tag - 标签名
   * @returns {"primary"|"warning"|"neutral"} 徽章颜色
   */
  function getAutoTagTone(tag) {
    if (tag === "广西方向" || tag === "广州方向" || tag === "双向") {
      return "primary";
    }
    if (tag === "逃逸" || tag === "撞障碍物" || tag === "事故/清障" || tag === "路产受损") {
      return "warning";
    }
    return "neutral";
  }

  /**
   * 计算“当班结束前”推荐提醒时间（按三班制取交班前 30 分钟；不足 30 分钟则取交班整点）。
   * 早班 08:00-16:00 -> 15:30；中班 16:00-24:00 -> 23:30；晚班 00:00-08:00 -> 07:30。
   * @param {Date} [nowDate=new Date()] - 参考时间
   * @returns {Date} 目标提醒时间
   */
  function getShiftEndReminderDate(nowDate) {
    const now = nowDate instanceof Date ? new Date(nowDate.getTime()) : new Date();
    const hour = now.getHours();
    const shiftEnd = new Date(now.getTime());
    shiftEnd.setMinutes(0, 0, 0);

    if (hour >= 8 && hour < 16) {
      shiftEnd.setHours(16, 0, 0, 0);
    } else if (hour >= 16) {
      shiftEnd.setDate(shiftEnd.getDate() + 1);
      shiftEnd.setHours(0, 0, 0, 0);
    } else {
      shiftEnd.setHours(8, 0, 0, 0);
    }

    const before30 = new Date(shiftEnd.getTime() - 30 * 60 * 1000);
    return before30.getTime() > now.getTime() ? before30 : shiftEnd;
  }

  /**
   * 规范化单条问题的跟进进展时间线数组，兼容旧版无 progressLogs 的记录。
   * @param {unknown} rawLogs - 原始进展列表
   * @returns {Array<{id: string, time: string, text: string}>} 规范化后的进展时间线
   */
  function normalizeProgressLogs(rawLogs) {
    if (!Array.isArray(rawLogs)) {
      return [];
    }
    return rawLogs
      .filter(function (entry) {
        return Boolean(entry) && typeof entry === "object" && typeof entry.text === "string" && entry.text.trim();
      })
      .map(function (entry) {
        return {
          id: typeof entry.id === "string" && entry.id ? entry.id : App.Utils.generateId("prg"),
          time: String(entry.time || "").trim(),
          text: entry.text.trim()
        };
      });
  }

  /**
   * 获取当前简短时间戳“MM-DD HH:mm”，用于进展时间线展示。
   * @param {Date} [date=new Date()] - 日期对象
   * @returns {string} 月-日 时:分
   */
  function getShortTimestamp(date) {
    const d = date || new Date();
    const pad = function (n) {
      return String(n).padStart(2, "0");
    };
    return pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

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
   * 统计问题概览栏所需的实时数量（未销号 / 待处理 / 跟进中 / 已逾期 / 今日到期 / 已销号）。
   * @param {Array<object>} issues - 全部问题列表
   * @param {number} [nowTs=Date.now()] - 参考时间戳
   * @returns {{open: number, pending: number, inProgress: number, overdue: number, dueToday: number, closed: number}} 统计计数
   */
  function computeStats(issues, nowTs) {
    const now = typeof nowTs === "number" ? nowTs : Date.now();
    const stats = { open: 0, pending: 0, inProgress: 0, overdue: 0, dueToday: 0, closed: 0 };
    (issues || []).forEach(function (item) {
      if (!item) {
        return;
      }
      if (item.status === "已销号") {
        stats.closed += 1;
        return;
      }
      stats.open += 1;
      if (item.status === "待处理") {
        stats.pending += 1;
      } else if (item.status === "跟进中") {
        stats.inProgress += 1;
      }
      if (item.remindAt) {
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
   * 按状态（含“未销号”“已逾期”“今日到期”）、来源分类和关键词过滤问题列表。
   * @param {Array<object>} issues - 全部问题列表
   * @param {{status?: string, source?: string, keyword?: string, nowTs?: number}} [opts] - 筛选条件
   * @returns {Array<object>} 匹配的问题数组
   */
  function filterIssues(issues, opts) {
    const options = opts || {};
    const status = options.status || "全部";
    const source = options.source || "全部";
    const tag = options.tag || "全部";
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
      if (status === "未销号") {
        matchStatus = item.status !== "已销号";
      } else if (status === "已逾期") {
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

      const itemTags = getIssueAutoTags(item);
      if (tag !== "全部" && itemTags.indexOf(tag) === -1) {
        return false;
      }

      if (terms.length > 0) {
        const progressText = normalizeProgressLogs(item.progressLogs)
          .map(function (p) {
            return p.text;
          })
          .join(" ");
        const haystack = [item.description, item.stake, item.note, progressText, itemTags.join(" ")]
          .join(" ")
          .toLowerCase();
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
   * 将单条问题格式化为规整的一行文本（既便于微信群阅读，也可被交班导入器精准解析）。
   * @param {object} item - 问题对象
   * @param {number} [index] - 可选序号（从 1 开始）
   * @returns {string} 规整文本行
   */
  function formatIssueReportLine(item, index) {
    const prefix = typeof index === "number" ? index + ". " : "";
    const statusTag = "[" + (item.status || "待处理") + "]";
    const sourceTag = "[" + (item.source || "现场巡查") + "]";
    const stakePart = item.stake ? "桩号：" + item.stake + " ｜ " : "";
    const extras = [];
    if (item.note && String(item.note).trim()) {
      extras.push("备注：" + String(item.note).trim().replace(/\r?\n/g, " "));
    }
    const logs = normalizeProgressLogs(item.progressLogs);
    if (logs.length > 0) {
      const logStr = logs
        .map(function (entry) {
          return (entry.time ? entry.time + " " : "") + entry.text.replace(/\r?\n/g, " ");
        })
        .join("；");
      extras.push("进展：" + logStr);
    }
    const extraSuffix = extras.length > 0 ? "（" + extras.join(" ｜ ") + "）" : "";
    return prefix + statusTag + sourceTag + " " + stakePart + (item.description || "") + extraSuffix;
  }

  /**
   * 生成单条问题的可复制分享文本。
   * @param {object} item - 问题对象
   * @returns {string} 分享文本
   */
  function buildSingleIssueText(item) {
    return "【路政问题】\n" + formatIssueReportLine(item);
  }

  /**
   * 生成全部未销号问题的汇总清单文本（供发群汇报或粘贴导入给下一班）。
   * @param {Array<object>} issues - 全部问题数组
   * @returns {string} 未销号汇总文本；无未销号时返回空字符串
   */
  function buildOpenIssuesReport(issues) {
    const openList = filterIssues(issues, { status: "未销号" });
    if (openList.length === 0) {
      return "";
    }
    const lines = ["【未销号问题清单（共 " + openList.length + " 项）】"];
    openList.forEach(function (item, idx) {
      lines.push(formatIssueReportLine(item, idx + 1));
    });
    return lines.join("\n");
  }

  /**
   * 获取问题状态对应的徽章语义色。
   * @param {string} status - 问题状态
   * @returns {"danger"|"warning"|"primary"|"success"|"neutral"} 颜色类别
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
   * 打开单条问题的“写进展”轻量弹窗，追加带时间戳的跟进记录。
   * @param {object} item - 目标问题对象
   * @returns {void}
   */
  function openProgressModal(item) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const summary = document.createElement("p");
    summary.className = "card-note";
    summary.style.marginTop = "0";
    summary.textContent = (item.stake ? "[" + item.stake + "] " : "") + item.description;
    body.appendChild(summary);

    const progressInput = document.createElement("textarea");
    progressInput.className = "form-control";
    progressInput.placeholder = "输入本次跟进情况（如：已下发整改通知、已联系养护到场围蔽）...";
    body.appendChild(App.UI.createFormGroup("新增进展记录", progressInput, { required: true }));

    let autoFollowCheck = null;
    if (item.status === "待处理") {
      const checkRow = document.createElement("label");
      checkRow.className = "inline-check-row";
      autoFollowCheck = document.createElement("input");
      autoFollowCheck.type = "checkbox";
      autoFollowCheck.className = "routine-checkbox";
      autoFollowCheck.style.marginTop = "0";
      autoFollowCheck.checked = true;
      const checkText = document.createElement("span");
      checkText.textContent = "同时将状态转为“跟进中”";
      checkRow.appendChild(autoFollowCheck);
      checkRow.appendChild(checkText);
      body.appendChild(checkRow);
    }

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存进展";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: "记录跟进进展",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const text = progressInput.value.trim();
      if (!text) {
        App.UI.showToast("请输入进展内容", "warning");
        progressInput.focus();
        return;
      }
      const logs = normalizeProgressLogs(item.progressLogs);
      logs.push({
        id: App.Utils.generateId("prg"),
        time: getShortTimestamp(new Date()),
        text: text
      });
      item.progressLogs = logs;
      if (autoFollowCheck && autoFollowCheck.checked) {
        item.status = "跟进中";
      }
      item.updatedAt = Date.now();
      App.commitData();
      close();
      App.UI.showToast("已追加跟进进展", "success");
    });

    global.requestAnimationFrame(function () {
      progressInput.focus();
    });
  }

  /**
   * 打开“提醒快捷顺延”弹窗，无需进入完整编辑表单即可推迟提醒时间。
   * @param {object} item - 目标问题对象
   * @returns {void}
   */
  function openPostponeModal(item) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "当前提醒：" + (item.remindAt ? App.Utils.formatDateTime(item.remindAt) : "未设置");
    body.appendChild(tip);

    const quickRow = document.createElement("div");
    quickRow.className = "form-row-2";

    const plus2hBtn = document.createElement("button");
    plus2hBtn.type = "button";
    plus2hBtn.className = "btn btn-primary btn-block";
    plus2hBtn.textContent = "顺延 +2小时";

    const shiftEndBtn = document.createElement("button");
    shiftEndBtn.type = "button";
    shiftEndBtn.className = "btn btn-secondary btn-block";
    shiftEndBtn.textContent = "当班结束前";

    quickRow.appendChild(plus2hBtn);
    quickRow.appendChild(shiftEndBtn);
    body.appendChild(quickRow);

    const tomorrowBtn = document.createElement("button");
    tomorrowBtn.type = "button";
    tomorrowBtn.className = "btn btn-outline btn-block";
    tomorrowBtn.textContent = "顺延至明天此时";
    body.appendChild(tomorrowBtn);

    const customInput = document.createElement("input");
    customInput.type = "datetime-local";
    customInput.className = "form-control";
    customInput.value = item.remindAt ? App.Utils.toDateTimeLocalValue(item.remindAt) : "";
    body.appendChild(App.UI.createFormGroup("或指定新提醒时间", customInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const applyCustomBtn = document.createElement("button");
    applyCustomBtn.type = "button";
    applyCustomBtn.className = "btn btn-primary";
    applyCustomBtn.textContent = "保存指定时间";
    footer.appendChild(cancelBtn);
    footer.appendChild(applyCustomBtn);

    const close = App.UI.openModal({
      title: "快捷顺延提醒",
      bodyEl: body,
      footerEl: footer
    });

    function applyNewTime(isoStr, toastMsg) {
      item.remindAt = isoStr;
      item.updatedAt = Date.now();
      App.commitData();
      close();
      App.UI.showToast(toastMsg, "success");
    }

    plus2hBtn.addEventListener("click", function () {
      const base = Math.max(Date.now(), item.remindAt ? new Date(item.remindAt).getTime() || 0 : 0);
      applyNewTime(new Date(base + 2 * 60 * 60 * 1000).toISOString(), "提醒已顺延 2 小时");
    });

    shiftEndBtn.addEventListener("click", function () {
      const target = getShiftEndReminderDate();
      applyNewTime(target.toISOString(), "已设为当班结束前提醒");
    });

    tomorrowBtn.addEventListener("click", function () {
      applyNewTime(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), "提醒已顺延至明天此时");
    });

    cancelBtn.addEventListener("click", close);
    applyCustomBtn.addEventListener("click", function () {
      const iso = App.Utils.toSafeIsoString(customInput.value);
      if (!iso) {
        App.UI.showToast("请选择有效的提醒时间", "warning");
        return;
      }
      applyNewTime(iso, "已更新提醒时间");
    });
  }

  /**
   * 打开问题极速录入/编辑弹窗（可由任意页面的右下角悬浮 + 按钮唤起）。
   * @param {object | null} [existingIssue=null] - 编辑模式时传入原问题对象
   * @returns {void}
   */
  function openIssueModal(existingIssue) {
    const isEdit = Boolean(existingIssue);
    const form = document.createElement("div");

    // 1. 问题描述 + 自定义快捷标签栏 + 实时自动分类标签预览
    const descInput = document.createElement("textarea");
    descInput.id = "issue-desc-input";
    descInput.className = "form-control";
    descInput.placeholder = "直接输入一条完整描述（如：广西方向K2689+500逃逸 / 收费站入口拒超），系统自动生成分类标签...";
    descInput.value = isEdit ? existingIssue.description || "" : "";

    const manageTagBtn = document.createElement("button");
    manageTagBtn.type = "button";
    manageTagBtn.className = "btn btn-sm btn-secondary";
    manageTagBtn.textContent = "管理标签";

    const descGroup = App.UI.createFormGroup("问题描述", descInput, {
      required: true,
      rightEl: manageTagBtn
    });

    const autoTagPreview = document.createElement("div");
    autoTagPreview.className = "auto-tag-preview";
    descGroup.appendChild(autoTagPreview);

    const quickTagBox = document.createElement("div");
    quickTagBox.className = "quick-tags-box";
    descGroup.appendChild(quickTagBox);
    form.appendChild(descGroup);

    function renderAutoTagPreview() {
      autoTagPreview.textContent = "";
      const previewTags = extractAutoTags(descInput.value + " " + (noteInput ? noteInput.value : ""));
      const label = document.createElement("span");
      label.className = "auto-tag-preview-label";
      label.textContent = "自动分类：";
      autoTagPreview.appendChild(label);
      if (previewTags.length === 0) {
        const emptyHint = document.createElement("span");
        emptyHint.className = "text-muted";
        emptyHint.textContent = "输入描述后自动识别（如广西方向、收费站、撞障碍物等）";
        autoTagPreview.appendChild(emptyHint);
        return;
      }
      previewTags.forEach(function (t) {
        autoTagPreview.appendChild(App.UI.createBadge(t, getAutoTagTone(t)));
      });
    }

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
          renderAutoTagPreview();
        });
        quickTagBox.appendChild(btn);
      });
    }

    manageTagBtn.addEventListener("click", function () {
      openQuickTagManager(renderQuickTags);
    });
    renderQuickTags();

    // 2. 来源分类 + 状态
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
        label: "当班结束前",
        getDate: function () {
          return getShiftEndReminderDate();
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
              // 忽略移动端浏览器限制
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
    var noteInput = document.createElement("textarea");
    noteInput.id = "issue-note-input";
    noteInput.className = "form-control";
    noteInput.placeholder = "补充现场处置情况、对接人或后续跟进要点...";
    noteInput.value = isEdit ? existingIssue.note || "" : "";
    form.appendChild(App.UI.createFormGroup("备注", noteInput));

    descInput.addEventListener("input", renderAutoTagPreview);
    noteInput.addEventListener("input", renderAutoTagPreview);
    renderAutoTagPreview();

    // 6. 现场照片（仅保存 imageIds 至 localStorage，图片本体存入 IndexedDB）
    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingIssue.imageIds : [],
      label: "现场照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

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

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑问题事项" : "快速录入问题",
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
      const description = descInput.value.trim();
      if (!description) {
        App.UI.showToast("请填写问题描述", "warning");
        descInput.focus();
        return;
      }

      const remindVal = App.Utils.toSafeIsoString(remindInput.value);
      const nextStatus = statusSelect.value;
      const now = Date.now();
      const data = App.getData();
      const nextImageIds = imagePicker.getImageIds();
      const noteText = noteInput.value.trim();
      const autoTags = extractAutoTags(description + " " + noteText);

      if (isEdit) {
        data.issues = data.issues.map(function (item) {
          if (item.id === existingIssue.id) {
            const nextClosedAt =
              nextStatus === "已销号" ? item.closedAt || now : "";
            return {
              id: item.id,
              description: description,
              stake: item.stake || "",
              source: sourceSelect.value,
              status: nextStatus,
              note: noteText,
              autoTags: autoTags,
              remindAt: remindVal,
              imageIds: nextImageIds,
              progressLogs: normalizeProgressLogs(item.progressLogs),
              closedAt: nextClosedAt,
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
          stake: "",
          source: sourceSelect.value,
          status: nextStatus,
          note: noteText,
          autoTags: autoTags,
          remindAt: remindVal,
          imageIds: nextImageIds,
          progressLogs: [],
          closedAt: nextStatus === "已销号" ? now : "",
          createdAt: now,
          updatedAt: now
        });
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(isEdit ? "问题已更新" : "问题已录入", "success");
    });
  }

  /**
   * 定位并短暂高亮指定问题卡片（供顶部逾期预警横幅点击跳转使用）。
   * @param {string} issueId - 问题 ID
   * @returns {void}
   */
  function focusIssueCard(issueId) {
    if (!issueId) {
      return;
    }
    filterStatus = "未销号";
    filterSource = "全部";
    searchKeyword = "";
    highlightedIssueId = issueId;
    App.renderCurrentTab();

    global.requestAnimationFrame(function () {
      const el = document.querySelector('[data-issue-id="' + issueId + '"]');
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      global.setTimeout(function () {
        highlightedIssueId = null;
        if (el) {
          el.classList.remove("is-flash");
        }
      }, 1800);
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

    // 1. 顶部置顶强提醒横幅（已逾期 / 即将到期，支持点击直达对应卡片）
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
      const hintSpan = document.createElement("span");
      hintSpan.style.fontSize = "12px";
      hintSpan.style.fontWeight = "500";
      hintSpan.textContent = "点击直达";
      title.appendChild(titleText);
      title.appendChild(hintSpan);
      banner.appendChild(title);

      const listDiv = document.createElement("div");
      listDiv.className = "alert-banner-links";
      urgent.overdue.concat(urgent.soon).slice(0, 5).forEach(function (entry) {
        const itemBtn = document.createElement("button");
        itemBtn.type = "button";
        itemBtn.className = "alert-banner-item-btn";
        const prefix = entry.item.stake ? "[" + entry.item.stake + "] " : "";
        itemBtn.textContent = "• " + prefix + entry.item.description + "（" + entry.meta.label + "）";
        itemBtn.addEventListener("click", function () {
          focusIssueCard(entry.item.id);
        });
        listDiv.appendChild(itemBtn);
      });
      banner.appendChild(listDiv);
      wrap.appendChild(banner);
    }

    // 2. 紧凑 4 格数据概览栏（未销号 / 待处理 / 已逾期 / 今日到期，点击即筛选）
    const stats = computeStats(data.issues);
    const statsBar = document.createElement("section");
    statsBar.className = "issue-stats-bar";
    statsBar.setAttribute("aria-label", "问题数据概览");

    [
      { key: "未销号", label: "未销号", count: stats.open, cls: "is-pending" },
      { key: "待处理", label: "待处理", count: stats.pending, cls: "is-today" },
      { key: "已逾期", label: "已逾期", count: stats.overdue, cls: "is-overdue" },
      { key: "今日到期", label: "今日到期", count: stats.dueToday, cls: "is-closed" }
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
        // 再次点击当前已激活格恢复默认“未销号”视图
        filterStatus = filterStatus === stat.key ? "未销号" : stat.key;
        App.renderCurrentTab();
      });
      statsBar.appendChild(cardBtn);
    });
    wrap.appendChild(statsBar);

    // 3. 中队交接快捷栏：复制未销号汇总 + 粘贴导入交班
    const syncBar = document.createElement("div");
    syncBar.className = "form-row-2";

    const copySummaryBtn = document.createElement("button");
    copySummaryBtn.type = "button";
    copySummaryBtn.className = "btn btn-sm btn-secondary btn-block";
    copySummaryBtn.textContent = "复制未销号汇总（" + stats.open + "）";
    copySummaryBtn.addEventListener("click", function () {
      const text = buildOpenIssuesReport(data.issues);
      if (!text) {
        App.UI.showToast("当前没有未销号问题", "info");
        return;
      }
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制未销号问题汇总，可发群或交接" : "复制失败", ok ? "success" : "error");
      });
    });

    const pasteImportBtn = document.createElement("button");
    pasteImportBtn.type = "button";
    pasteImportBtn.className = "btn btn-sm btn-primary btn-block";
    pasteImportBtn.textContent = "粘贴导入交班";
    pasteImportBtn.addEventListener("click", function () {
      if (App.HandoverSync && typeof App.HandoverSync.openImportModal === "function") {
        App.HandoverSync.openImportModal();
      }
    });

    syncBar.appendChild(copySummaryBtn);
    syncBar.appendChild(pasteImportBtn);
    wrap.appendChild(syncBar);

    // 4. 搜索与单行横向滑动筛选卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索问题描述、桩号/位置、备注或进展...";
    searchInput.value = searchKeyword;
    searchInput.style.marginBottom = "10px";
    filterCard.appendChild(searchInput);

    const statusLabel = document.createElement("div");
    statusLabel.className = "text-muted";
    statusLabel.style.marginBottom = "6px";
    statusLabel.textContent = "按状态筛选（跟进中 " + stats.inProgress + " · 已销号 " + stats.closed + "）";
    filterCard.appendChild(statusLabel);

    const statusChips = document.createElement("div");
    statusChips.className = "chip-scroll-x";
    const statusOptions = ["未销号", "已逾期", "待处理", "跟进中", "已销号", "全部"];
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

    // 4.3 按自动分类标签筛选（动态汇总当前问题中出现的标签）
    const tagSet = new Set();
    (data.issues || []).forEach(function (it) {
      getIssueAutoTags(it).forEach(function (t) {
        tagSet.add(t);
      });
    });
    const availableTags = Array.from(tagSet);
    if (filterTag !== "全部" && availableTags.indexOf(filterTag) === -1) {
      filterTag = "全部";
    }
    if (availableTags.length > 0) {
      const tagLabel = document.createElement("div");
      tagLabel.className = "text-muted";
      tagLabel.style.margin = "10px 0 6px";
      tagLabel.textContent = "按分类标签筛选";
      filterCard.appendChild(tagLabel);

      const tagChips = document.createElement("div");
      tagChips.className = "chip-scroll-x";
      ["全部"].concat(availableTags).forEach(function (tg) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (filterTag === tg ? " is-active" : "");
        btn.textContent = tg === "全部" ? "全部标签" : tg;
        btn.addEventListener("click", function () {
          filterTag = tg;
          App.renderCurrentTab();
        });
        tagChips.appendChild(btn);
      });
      filterCard.appendChild(tagChips);
    }

    wrap.appendChild(filterCard);

    // 5. 问题列表容器（局部重绘，保持搜索框输入焦点）
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderIssueList() {
      listBox.textContent = "";
      const filtered = filterIssues(data.issues, {
        status: filterStatus,
        source: filterSource,
        tag: filterTag,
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
          return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
        });

      if (filtered.length === 0) {
        const hasAny = data.issues.length > 0;
        listBox.appendChild(
          App.UI.createEmptyState(
            !hasAny ? "暂无问题跟踪记录" : filterStatus === "未销号" ? "当前已全部销号" : "当前筛选条件下暂无记录",
            !hasAny
              ? "点击右下角蓝色“+”快速录入，或点上方“粘贴导入交班”一键接收上一班问题。"
              : filterStatus === "未销号"
                ? "所有记录均已销号，可点击“已销号”或“全部”查看历史台账。"
                : "可清除搜索关键词或切换上方状态/来源筛选条件。",
            !hasAny ? "快速录入问题" : "",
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
   * 构建单条问题卡片（含进展时间线、销号时间留痕、顺延提醒与一键复制）。
   * @param {object} item - 问题对象
   * @returns {HTMLElement} 卡片节点
   */
  function createIssueCard(item) {
    const card = document.createElement("article");
    card.className = "card" + (highlightedIssueId === item.id ? " is-flash" : "");
    card.setAttribute("data-issue-id", item.id);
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

    const itemTags = getIssueAutoTags(item);
    if (itemTags.length > 0) {
      const tagRow = document.createElement("div");
      tagRow.className = "badge-row";
      tagRow.style.marginTop = "6px";
      itemTags.forEach(function (tg) {
        tagRow.appendChild(App.UI.createBadge(tg, getAutoTagTone(tg)));
      });
      card.appendChild(tagRow);
    }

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

    if (item.remindAt && item.status !== "已销号") {
      const remindEl = document.createElement("span");
      remindEl.textContent = "提醒：" + App.Utils.formatDateTime(item.remindAt);
      metaRow.appendChild(remindEl);
    }

    if (item.status === "已销号" && item.closedAt) {
      const closedEl = document.createElement("span");
      closedEl.style.color = "var(--success)";
      closedEl.style.fontWeight = "600";
      closedEl.textContent = "销号：" + App.Utils.formatDateTime(item.closedAt);
      metaRow.appendChild(closedEl);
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

    // 跟进进展时间线展示
    const logs = normalizeProgressLogs(item.progressLogs);
    if (logs.length > 0) {
      const timeline = document.createElement("div");
      timeline.className = "progress-timeline";
      const tlTitle = document.createElement("div");
      tlTitle.className = "progress-timeline-title";
      tlTitle.textContent = "跟进进展（" + logs.length + "）";
      timeline.appendChild(tlTitle);

      logs.forEach(function (entry) {
        const line = document.createElement("div");
        line.className = "progress-timeline-item";
        if (entry.time) {
          const tSpan = document.createElement("span");
          tSpan.className = "progress-timeline-time";
          tSpan.textContent = entry.time;
          line.appendChild(tSpan);
        }
        const txtSpan = document.createElement("span");
        txtSpan.textContent = entry.text;
        line.appendChild(txtSpan);
        timeline.appendChild(line);
      });
      card.appendChild(timeline);
    }

    const photoStrip = App.UI.createImageStrip({
      imageIds: item.imageIds,
      onDeleteImage: function (deletedId) {
        item.imageIds = (item.imageIds || []).filter(function (id) {
          return id !== deletedId;
        });
        item.updatedAt = Date.now();
        if (App.ImageStore) {
          App.ImageStore.deleteImage(deletedId);
        }
        App.commitData();
        App.UI.showToast("已删除该现场照片", "info");
      }
    });
    if (photoStrip) {
      card.appendChild(photoStrip);
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";

    if (item.status !== "已销号") {
      const progressBtn = document.createElement("button");
      progressBtn.type = "button";
      progressBtn.className = "btn btn-sm btn-secondary";
      progressBtn.textContent = "写进展";
      progressBtn.addEventListener("click", function () {
        openProgressModal(item);
      });
      actions.appendChild(progressBtn);
    }

    if (item.status === "待处理") {
      const followBtn = document.createElement("button");
      followBtn.type = "button";
      followBtn.className = "btn btn-sm btn-outline";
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
        const now = Date.now();
        item.status = "已销号";
        item.closedAt = now;
        item.updatedAt = now;
        App.commitData();
        App.UI.showToast("已一键销号并记录办结时间", "success");
      });
      actions.appendChild(doneBtn);
    } else {
      const reopenBtn = document.createElement("button");
      reopenBtn.type = "button";
      reopenBtn.className = "btn btn-sm btn-outline";
      reopenBtn.textContent = "恢复跟进";
      reopenBtn.addEventListener("click", function () {
        item.status = "跟进中";
        item.closedAt = "";
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已恢复为跟进中", "info");
      });
      actions.appendChild(reopenBtn);
    }

    if (item.remindAt && item.status !== "已销号") {
      const postponeBtn = document.createElement("button");
      postponeBtn.type = "button";
      postponeBtn.className = "btn btn-sm btn-outline";
      postponeBtn.textContent = "顺延";
      postponeBtn.addEventListener("click", function () {
        openPostponeModal(item);
      });
      actions.appendChild(postponeBtn);
    }

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-outline";
    copyBtn.textContent = "复制";
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(buildSingleIssueText(item)).then(function (ok) {
        App.UI.showToast(ok ? "已复制该条问题文本" : "复制失败", ok ? "success" : "error");
      });
    });
    actions.appendChild(copyBtn);

    if (item.remindAt) {
      const icsBtn = document.createElement("button");
      icsBtn.type = "button";
      icsBtn.className = "btn btn-sm btn-outline";
      icsBtn.textContent = "日历(.ics)";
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
        if (App.ImageStore && Array.isArray(item.imageIds) && item.imageIds.length > 0) {
          App.ImageStore.deleteImages(item.imageIds);
        }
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
    filterIssues: filterIssues,
    extractAutoTags: extractAutoTags,
    getIssueAutoTags: getIssueAutoTags,
    getShiftEndReminderDate: getShiftEndReminderDate,
    normalizeProgressLogs: normalizeProgressLogs,
    formatIssueReportLine: formatIssueReportLine,
    buildSingleIssueText: buildSingleIssueText,
    buildOpenIssuesReport: buildOpenIssuesReport
  };
})(window);
