/**
 * 事件跟踪辅助弹窗：快捷标签管理、跟进进展增改删、提醒改期。
 * 拆出自 issues.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _iss() { return (App.Modules && App.Modules.issues) || {}; }
  function normalizeProgressLogs(raw) { return _iss().normalizeProgressLogs ? _iss().normalizeProgressLogs(raw) : (Array.isArray(raw) ? raw : []); }
  function getShortTimestamp(d) { return _iss().getShortTimestamp ? _iss().getShortTimestamp(d) : ""; }
  function getShiftEndReminderDate(d) { return _iss().getShiftEndReminderDate ? _iss().getShiftEndReminderDate(d) : new Date(); }
  function getOffsetDaysDate(days, base) { return _iss().getOffsetDaysDate ? _iss().getOffsetDaysDate(days, base) : new Date(); }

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
          App.UI.createEmptyState("暂无自定义快捷标签", "新增常用事件描述词，录入时一键点击追加。")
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
          if (App.CustomDB && typeof App.CustomDB.setList === "function") {
            App.CustomDB.setList("issueQuickTags", next);
          } else {
            App.setQuickTags(next);
          }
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
      if (App.CustomDB && typeof App.CustomDB.setList === "function") {
        App.CustomDB.setList("issueQuickTags", tags.concat([text]));
      } else {
        App.setQuickTags(tags.concat([text]));
      }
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

    const footerWrap = document.createElement("div");
    footerWrap.style.cssText = "display:flex;justify-content:space-between;width:100%;gap:8px;";
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      const allDbBtn = document.createElement("button");
      allDbBtn.type = "button";
      allDbBtn.className = "btn btn-sm btn-secondary";
      allDbBtn.textContent = "全站自定义数据库 ›";
      allDbBtn.addEventListener("click", function () {
        close();
        App.CustomDB.openManagerModal({ focusKey: "issueQuickTags", onChanged: onChanged });
      });
      footerWrap.appendChild(allDbBtn);
    }
    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.style.marginLeft = "auto";
    footer.textContent = "完成";
    footerWrap.appendChild(footer);

    const close = App.UI.openModal({
      title: "管理自定义快捷标签",
      bodyEl: body,
      footerEl: footerWrap
    });
    footer.addEventListener("click", close);
  }

  /**
   * 打开单条事件的“写进展”轻量弹窗，追加带时间戳的跟进记录。
   * @param {object} item - 目标事件对象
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
      if (App.PiiGuard?.blockSensitiveWrite([item, text])) return;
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
   * 打开单条已有进展记录的编辑弹窗，支持随时修改时间与文字并保存。
   * @param {object} item - 所属事件对象
   * @param {object} targetEntry - 目标进展对象
   * @returns {void}
   */
  function openEditProgressModal(item, targetEntry) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const timeInput = document.createElement("input");
    timeInput.type = "text";
    timeInput.className = "form-control";
    timeInput.placeholder = "例如：12-23 14:30";
    timeInput.value = targetEntry.time || "";
    body.appendChild(App.UI.createFormGroup("记录时间", timeInput));

    const textInput = document.createElement("textarea");
    textInput.className = "form-control";
    textInput.placeholder = "修改该条跟进进展文字...";
    textInput.value = targetEntry.text || "";
    body.appendChild(App.UI.createFormGroup("进展内容", textInput, { required: true }));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存修改";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: "编辑跟进进展",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const nextText = textInput.value.trim();
      if (!nextText) {
        App.UI.showToast("进展内容不能为空", "warning");
        textInput.focus();
        return;
      }
      if (App.PiiGuard?.blockSensitiveWrite([item, nextText])) return;
      const logs = normalizeProgressLogs(item.progressLogs);
      item.progressLogs = logs.map(function (entry) {
        if (entry.id === targetEntry.id) {
          return {
            id: entry.id,
            time: timeInput.value.trim() || entry.time,
            text: nextText
          };
        }
        return entry;
      });
      item.updatedAt = Date.now();
      App.commitData();
      close();
      App.UI.showToast("已保存进展修改", "success");
    });

    global.requestAnimationFrame(function () {
      textInput.focus();
    });
  }

  /**
   * 删除单条跟进进展记录（带二次确认）。
   * @param {object} item - 所属事件对象
   * @param {object} targetEntry - 目标进展对象
   * @returns {void}
   */
  function confirmDeleteProgress(item, targetEntry) {
    App.UI.confirmDialog("删除进展记录", "确认删除这条跟进进展吗？删除后无法恢复。", {
      confirmText: "确认删除",
      danger: true
    }).then(function (confirmed) {
      if (!confirmed) {
        return;
      }
      const logs = normalizeProgressLogs(item.progressLogs);
      item.progressLogs = logs.filter(function (entry) {
        return entry.id !== targetEntry.id;
      });
      item.updatedAt = Date.now();
      App.commitData();
      App.UI.showToast("已删除该条进展", "info");
    });
  }

  /**
   * 打开“提醒快捷顺延”弹窗，无需进入完整编辑表单即可推迟提醒时间。
   * @param {object} item - 目标事件对象
   * @returns {void}
   */
  function openPostponeModal(item) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "当前截止/提醒：" + (item.remindAt ? App.Utils.formatDateTime(item.remindAt) : "未设置");
    body.appendChild(tip);

    const quickRow = document.createElement("div");
    quickRow.className = "form-row-2";

    const plus2hBtn = document.createElement("button");
    plus2hBtn.type = "button";
    plus2hBtn.className = "btn btn-primary btn-block";
    plus2hBtn.textContent = "推迟 +2小时";

    const shiftEndBtn = document.createElement("button");
    shiftEndBtn.type = "button";
    shiftEndBtn.className = "btn btn-secondary btn-block";
    shiftEndBtn.textContent = "当班结束前";

    quickRow.appendChild(plus2hBtn);
    quickRow.appendChild(shiftEndBtn);
    body.appendChild(quickRow);

    const plusRow2 = document.createElement("div");
    plusRow2.className = "form-row-2";

    const tomorrowBtn = document.createElement("button");
    tomorrowBtn.type = "button";
    tomorrowBtn.className = "btn btn-outline btn-block";
    tomorrowBtn.textContent = "改期至明天此时";

    const plus3dBtn = document.createElement("button");
    plus3dBtn.type = "button";
    plus3dBtn.className = "btn btn-outline btn-block";
    plus3dBtn.textContent = "推迟 +3天";

    plusRow2.appendChild(tomorrowBtn);
    plusRow2.appendChild(plus3dBtn);
    body.appendChild(plusRow2);

    const customInput = document.createElement("input");
    customInput.type = "datetime-local";
    customInput.className = "form-control";
    customInput.value = item.remindAt ? App.Utils.toDateTimeLocalValue(item.remindAt) : "";
    body.appendChild(App.UI.createFormGroup("或指定新截止时间", customInput));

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
      title: "改期提醒",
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

    plus3dBtn.addEventListener("click", function () {
      applyNewTime(getOffsetDaysDate(3).toISOString(), "提醒已顺延 3 天");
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

  App.Modules = App.Modules || {};
  App.Modules["issues-submodals"] = {
    openQuickTagManager: openQuickTagManager,
    openProgressModal: openProgressModal,
    openEditProgressModal: openEditProgressModal,
    confirmDeleteProgress: confirmDeleteProgress,
    openPostponeModal: openPostponeModal
  };
})(window);
