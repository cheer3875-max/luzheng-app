/**
 * 每周固定日工作提醒管理模块（按星期一至星期日配置并在当班页提醒）。
 * 拆出自 shift-stats.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const WEEKDAY_ITEMS = [
    { key: "1", short: "周一", full: "星期一" },
    { key: "2", short: "周二", full: "星期二" },
    { key: "3", short: "周三", full: "星期三" },
    { key: "4", short: "周四", full: "星期四" },
    { key: "5", short: "周五", full: "星期五" },
    { key: "6", short: "周六", full: "星期六" },
    { key: "0", short: "周日", full: "星期日" }
  ];
  const DEFAULT_WEEKDAY_EXAMPLES = {
    "1": ["检查情报板"],
    "3": ["服务区专项检查"],
    "4": ["检查情报板"]
  };

  const SHIFT_PREFIX_OPTIONS = [
    { key: "all", label: "全部班次", prefix: "" },
    { key: "morning", label: "早班", prefix: "[早班] " },
    { key: "middle", label: "中班", prefix: "[中班] " },
    { key: "night", label: "晚班", prefix: "[晚班] " }
  ];

  function parseReminderItem(raw) {
    const str = String(raw || "").trim();
    const m = str.match(/^\[(早班|中班|晚班)\]\s*(.*)$/);
    if (m) {
      const sk = m[1] === "早班" ? "morning" : m[1] === "中班" ? "middle" : "night";
      return { shiftKey: sk, shiftLabel: m[1], text: m[2].trim() };
    }
    return { shiftKey: "all", shiftLabel: "全部班次", text: str };
  }

  function formatReminderItem(text, shiftKey) {
    const clean = String(text || "").trim().replace(/^\[(早班|中班|晚班)\]\s*/, "");
    const opt = SHIFT_PREFIX_OPTIONS.find(function (o) { return o.key === shiftKey; });
    return (opt ? opt.prefix : "") + clean;
  }

  /**
   * 根据日期字符串与当前班次读取用户自定义的固定日工作提醒；若当天本班无提醒返回 null。
   * @param {string} dateStr - 日期字符串“YYYY-MM-DD”
   * @param {string} [shiftKey] - 班次键（morning / middle / night），不传则返回全部
   * @returns {{dayKey: string, weekdayLabel: string, title: string, items: string[]} | null} 当天固定日提醒信息
   */
  function getWeekdayFixedReminder(dateStr, shiftKey) {
    const info = App.Utils.getWeekdayInfo(dateStr);
    const dayKey = String(info.day);
    const map = App.getWeekdayReminders ? App.getWeekdayReminders() : {};
    const rawItems = Array.isArray(map[dayKey])
      ? map[dayKey].filter(function (x) {
          return typeof x === "string" && x.trim();
        })
      : [];
    const items = rawItems
      .map(parseReminderItem)
      .filter(function (p) {
        if (!p.text) return false;
        if (!shiftKey || p.shiftKey === "all") return true;
        return p.shiftKey === shiftKey;
      })
      .map(function (p) {
        return p.text;
      });
    if (items.length === 0) {
      return null;
    }
    return {
      dayKey: dayKey,
      weekdayLabel: info.label,
      title: "固定日提醒（" + info.label + "）",
      items: items
    };
  }

  /**
   * 打开「固定日工作提醒」配置弹窗（支持星期一至星期日新增、编辑、删除及可选一键填入默认示例）。
   * @param {string} [initialDayKey] - 默认选中的星期键（"0"~"6"）
   * @returns {void}
   */
  function openWeekdayReminderModal(initialDayKey) {
    let selectedDay =
      typeof initialDayKey === "string" && ["0", "1", "2", "3", "4", "5", "6"].indexOf(initialDayKey) !== -1
        ? initialDayKey
        : String(App.Utils.getWeekdayInfo((App.Modules && App.Modules["shift-stats"] && App.Modules["shift-stats"].getCurrentShiftContext ? App.Modules["shift-stats"].getCurrentShiftContext().date : new Date())).day);

    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 顶部 7 天星期切换标签
    const tabsGrid = document.createElement("div");
    tabsGrid.className = "weekday-tabs-grid";
    body.appendChild(tabsGrid);

    // 2. 新增与可选一键填入默认示例区
    const addCard = document.createElement("div");
    addCard.className = "card";

    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入该固定日提醒内容（如：检查情报板、服务区专项检查）";
    addInput.maxLength = 100;

    const addShiftSelect = document.createElement("select");
    addShiftSelect.className = "form-control";
    addShiftSelect.style.marginTop = "8px";
    SHIFT_PREFIX_OPTIONS.forEach(function (opt) {
      const o = document.createElement("option");
      o.value = opt.key;
      o.textContent = "适用班次：" + opt.label;
      addShiftSelect.appendChild(o);
    });

    const addBtnRow = document.createElement("div");
    addBtnRow.className = "form-row-2";
    addBtnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加提醒";

    const fillExampleBtn = document.createElement("button");
    fillExampleBtn.type = "button";
    fillExampleBtn.className = "btn btn-secondary btn-block";
    fillExampleBtn.textContent = "一键填入默认示例";

    addBtnRow.appendChild(addBtn);
    addBtnRow.appendChild(fillExampleBtn);

    const addGroupLabel = document.createElement("div");
    addGroupLabel.className = "form-label";
    addGroupLabel.style.marginBottom = "6px";
    addCard.appendChild(addGroupLabel);
    addCard.appendChild(addInput);
    addCard.appendChild(addShiftSelect);
    addCard.appendChild(addBtnRow);
    body.appendChild(addCard);

    // 3. 当前选中星期的提醒列表
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function cloneMap() {
      const cur = App.getWeekdayReminders ? App.getWeekdayReminders() : {};
      const next = {};
      WEEKDAY_ITEMS.forEach(function (w) {
        next[w.key] = Array.isArray(cur[w.key]) ? cur[w.key].slice() : [];
      });
      return next;
    }

    function getDayMeta(dayKey) {
      return (
        WEEKDAY_ITEMS.find(function (w) {
          return w.key === dayKey;
        }) || WEEKDAY_ITEMS[0]
      );
    }

    function renderModalContent() {
      const map = cloneMap();
      const meta = getDayMeta(selectedDay);
      addGroupLabel.textContent = "新增「" + meta.full + "」固定日提醒";

      // 渲染 7 天标签
      tabsGrid.textContent = "";
      WEEKDAY_ITEMS.forEach(function (w) {
        const count = (map[w.key] || []).length;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "weekday-tab-btn" + (selectedDay === w.key ? " is-active" : "");
        btn.textContent = count > 0 ? w.short + "(" + count + ")" : w.short;
        btn.addEventListener("click", function () {
          selectedDay = w.key;
          renderModalContent();
        });
        tabsGrid.appendChild(btn);
      });

      // 渲染当天列表
      listBox.textContent = "";
      const items = map[selectedDay] || [];
      if (items.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            meta.full + "暂无固定日提醒",
            "可在上方自由添加本中队固定工作项，或点击「一键填入默认示例」（周一/四情报板、周三服务区专项检查）。"
          )
        );
        return;
      }

      items.forEach(function (rawText, idx) {
        const parsed = parseReminderItem(rawText);
        const row = document.createElement("div");
        row.className = "card";
        row.style.padding = "10px 12px";

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = parsed.text;
        editInput.maxLength = 100;

        const editShiftSelect = document.createElement("select");
        editShiftSelect.className = "form-control";
        editShiftSelect.style.marginTop = "6px";
        SHIFT_PREFIX_OPTIONS.forEach(function (opt) {
          const o = document.createElement("option");
          o.value = opt.key;
          o.textContent = "适用班次：" + opt.label;
          editShiftSelect.appendChild(o);
        });
        editShiftSelect.value = parsed.shiftKey;

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn btn-sm btn-secondary";
        saveBtn.textContent = "保存修改";
        saveBtn.addEventListener("click", function () {
          const val = editInput.value.trim();
          if (!val) {
            App.UI.showToast("提醒内容不能为空，如需移除请点删除", "warning");
            editInput.focus();
            return;
          }
          const copy = cloneMap();
          copy[selectedDay][idx] = formatReminderItem(val, editShiftSelect.value);
          App.setWeekdayReminders(copy);
          renderModalContent();
          App.renderCurrentTab();
          App.UI.showToast("已保存固定日提醒", "success");
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const copy = cloneMap();
          copy[selectedDay].splice(idx, 1);
          App.setWeekdayReminders(copy);
          renderModalContent();
          App.renderCurrentTab();
          App.UI.showToast("已删除该条固定日提醒", "info");
        });

        ops.appendChild(saveBtn);
        ops.appendChild(delBtn);
        row.appendChild(editInput);
        row.appendChild(editShiftSelect);
        row.appendChild(ops);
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
      const formatted = formatReminderItem(val, addShiftSelect.value);
      const copy = cloneMap();
      if (copy[selectedDay].indexOf(formatted) !== -1) {
        App.UI.showToast("该提醒已存在", "warning");
        return;
      }
      copy[selectedDay].push(formatted);
      App.setWeekdayReminders(copy);
      addInput.value = "";
      addInput.focus();
      renderModalContent();
      App.renderCurrentTab();
      App.UI.showToast("已添加固定日提醒", "success");
    }

    addBtn.addEventListener("click", handleAdd);
    addInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    fillExampleBtn.addEventListener("click", function () {
      const copy = cloneMap();
      let added = 0;
      Object.keys(DEFAULT_WEEKDAY_EXAMPLES).forEach(function (dayKey) {
        DEFAULT_WEEKDAY_EXAMPLES[dayKey].forEach(function (txt) {
          if (copy[dayKey].indexOf(txt) === -1) {
            copy[dayKey].push(txt);
            added += 1;
          }
        });
      });
      if (added === 0) {
        App.UI.showToast("默认示例均已在配置中", "info");
        return;
      }
      App.setWeekdayReminders(copy);
      renderModalContent();
      App.renderCurrentTab();
      App.UI.showToast("已填入 " + added + " 条默认示例（周一/四情报板、周三服务区），可自由修改", "success");
    });

    renderModalContent();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "固定日工作提醒设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-weekday-reminders"] = {
    getWeekdayFixedReminder: getWeekdayFixedReminder,
    openWeekdayReminderModal: openWeekdayReminderModal
  };
})(window);
