(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  let selectedMonth = App.Utils.getCurrentMonthKey();
  let activeSubTab = "monthly";

  /**
   * 计算相对偏移后的月份键“YYYY-MM”。
   * @param {string} monthKey - 当前月份键
   * @param {number} delta - 偏移月数（如 -1 或 +1）
   * @returns {string} 目标月份键
   */
  function shiftMonth(monthKey, delta) {
    const parts = String(monthKey || "").split("-");
    const year = Number(parts[0]) || new Date().getFullYear();
    const month = (Number(parts[1]) || 1) - 1;
    const target = new Date(year, month + delta, 1);
    return App.Utils.getCurrentMonthKey(target);
  }

  /**
   * 打开“每月固定工作模板”管理弹窗（支持自由增删，不预制数据）。
   * @returns {void}
   */
  function openTemplateManager() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "输入固定工作项名称（如：月度巡查台账报送）";

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "选填说明（如：每月25日前完成）";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加到月度模板";

    const addBox = document.createElement("div");
    addBox.className = "card";
    addBox.appendChild(App.UI.createFormGroup("固定任务名称", titleInput, { required: true }));
    addBox.appendChild(App.UI.createFormGroup("补充说明（选填）", noteInput));
    addBox.appendChild(addBtn);
    body.appendChild(addBox);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderTemplates() {
      listBox.textContent = "";
      const data = App.getData();
      const templates = data.routine.templates || [];
      if (templates.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无固定工作模板", "添加每月必做事项后，可在主页面一键生成当月清单。")
        );
        return;
      }

      templates.forEach(function (tpl) {
        const row = document.createElement("div");
        row.className = "routine-item";
        row.style.alignItems = "center";

        const info = document.createElement("div");
        info.className = "routine-body";
        const t = document.createElement("div");
        t.className = "routine-title";
        t.textContent = tpl.title;
        info.appendChild(t);
        if (tpl.note) {
          const n = document.createElement("div");
          n.className = "text-muted";
          n.textContent = tpl.note;
          info.appendChild(n);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          data.routine.templates = data.routine.templates.filter(function (x) {
            return x.id !== tpl.id;
          });
          App.commitData();
          renderTemplates();
          App.UI.showToast("已删除该模板项", "info");
        });

        row.appendChild(info);
        row.appendChild(delBtn);
        listBox.appendChild(row);
      });
    }

    function handleAddTemplate() {
      const title = titleInput.value.trim();
      if (!title) {
        App.UI.showToast("请输入固定任务名称", "warning");
        titleInput.focus();
        return;
      }
      const data = App.getData();
      data.routine.templates.push({
        id: App.Utils.generateId("tpl"),
        title: title,
        note: noteInput.value.trim(),
        createdAt: Date.now()
      });
      titleInput.value = "";
      noteInput.value = "";
      App.commitData();
      renderTemplates();
      App.UI.showToast("已新增月度固定模板", "success");
    }

    addBtn.addEventListener("click", handleAddTemplate);
    titleInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAddTemplate();
      }
    });

    renderTemplates();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "管理每月固定工作模板",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 从模板一键生成指定月份的待办清单；自动跳过当月已存在的同模板项防止重复。
   * @param {string} monthKey - 目标月份键“YYYY-MM”
   * @returns {void}
   */
  function generateMonthItems(monthKey) {
    const data = App.getData();
    const templates = data.routine.templates || [];
    if (templates.length === 0) {
      App.UI.showToast("请先在“管理模板”中添加每月固定工作项", "warning");
      openTemplateManager();
      return;
    }

    const existing = Array.isArray(data.routine.months[monthKey]) ? data.routine.months[monthKey] : [];
    const existingTplIds = new Set(
      existing
        .map(function (item) {
          return item.templateId;
        })
        .filter(Boolean)
    );

    let addedCount = 0;
    templates.forEach(function (tpl) {
      if (!existingTplIds.has(tpl.id)) {
        existing.push({
          id: App.Utils.generateId("rt"),
          templateId: tpl.id,
          title: tpl.title,
          note: tpl.note || "",
          completed: false,
          completedAt: ""
        });
        addedCount += 1;
      }
    });

    data.routine.months[monthKey] = existing;
    App.commitData();

    if (addedCount === 0) {
      App.UI.showToast(App.Utils.formatMonthLabel(monthKey) + "已包含全部模板任务，无需重复生成", "info");
    } else {
      App.UI.showToast("已为" + App.Utils.formatMonthLabel(monthKey) + "生成 " + addedCount + " 项待办", "success");
    }
  }

  /**
   * 渲染固定工作主视图（含“月度固定工作 / 建控区施工 / 重点关注区域”3 个子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs";
    [
      { key: "monthly", label: "月度固定工作" },
      { key: "projects", label: "建控区施工" },
      { key: "focusAreas", label: "重点关注区域" }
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
    wrap.appendChild(subTabs);

    const czMod = App.Modules && App.Modules["control-zone"];
    if (activeSubTab === "projects") {
      if (czMod && typeof czMod.renderProjects === "function") {
        czMod.renderProjects(wrap);
      }
      container.appendChild(wrap);
      return;
    }
    if (activeSubTab === "focusAreas") {
      if (czMod && typeof czMod.renderFocusAreas === "function") {
        czMod.renderFocusAreas(wrap);
      }
      container.appendChild(wrap);
      return;
    }

    const data = App.getData();
    const monthItems = Array.isArray(data.routine.months[selectedMonth]) ? data.routine.months[selectedMonth] : [];
    const total = monthItems.length;
    const doneCount = monthItems.filter(function (x) {
      return x.completed;
    }).length;
    const percent = total > 0 ? Math.round((doneCount / total) * 100) : 0;

    // 1. 顶部月份切换与完成进度卡片
    const headerCard = document.createElement("section");
    headerCard.className = "card";

    const monthNav = document.createElement("div");
    monthNav.className = "card-header";

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn btn-sm btn-outline";
    prevBtn.textContent = "上月";
    prevBtn.addEventListener("click", function () {
      selectedMonth = shiftMonth(selectedMonth, -1);
      App.renderCurrentTab();
    });

    const monthTitle = document.createElement("h2");
    monthTitle.className = "card-title";
    monthTitle.style.textAlign = "center";
    monthTitle.textContent = App.Utils.formatMonthLabel(selectedMonth) + " 固定工作";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn btn-sm btn-outline";
    nextBtn.textContent = "下月";
    nextBtn.addEventListener("click", function () {
      selectedMonth = shiftMonth(selectedMonth, 1);
      App.renderCurrentTab();
    });

    monthNav.appendChild(prevBtn);
    monthNav.appendChild(monthTitle);
    monthNav.appendChild(nextBtn);
    headerCard.appendChild(monthNav);

    const progressHead = document.createElement("div");
    progressHead.className = "progress-header";
    const progressText = document.createElement("strong");
    progressText.style.color = "var(--primary)";
    progressText.textContent = "已完成 " + doneCount + " / " + total;
    const percentText = document.createElement("span");
    percentText.className = "text-muted";
    percentText.textContent = percent + "%";
    progressHead.appendChild(progressText);
    progressHead.appendChild(percentText);
    headerCard.appendChild(progressHead);

    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("div");
    fill.className = "progress-fill";
    fill.style.width = percent + "%";
    track.appendChild(fill);
    headerCard.appendChild(track);

    const btnRow = document.createElement("div");
    btnRow.className = "form-row-2";
    btnRow.style.marginTop = "14px";

    const tplBtn = document.createElement("button");
    tplBtn.type = "button";
    tplBtn.className = "btn btn-outline btn-block";
    tplBtn.textContent = "管理模板（" + (data.routine.templates || []).length + "）";
    tplBtn.addEventListener("click", openTemplateManager);

    const genBtn = document.createElement("button");
    genBtn.type = "button";
    genBtn.className = "btn btn-primary btn-block";
    genBtn.textContent = "从模板生成本月清单";
    genBtn.addEventListener("click", function () {
      generateMonthItems(selectedMonth);
    });

    btnRow.appendChild(tplBtn);
    btnRow.appendChild(genBtn);
    headerCard.appendChild(btnRow);
    wrap.appendChild(headerCard);

    // 2. 当月固定任务清单
    if (monthItems.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          App.Utils.formatMonthLabel(selectedMonth) + "暂无固定工作清单",
          (data.routine.templates || []).length === 0
            ? "先点击“管理模板”自定义您的每月固定任务，再一键生成当月清单。"
            : "点击上方“从模板生成本月清单”，将模板任务快速同步至本月。",
          (data.routine.templates || []).length === 0 ? "去设置月度模板" : "一键生成本月清单",
          function () {
            if ((data.routine.templates || []).length === 0) {
              openTemplateManager();
            } else {
              generateMonthItems(selectedMonth);
            }
          }
        )
      );
    } else {
      monthItems.forEach(function (item) {
        const row = document.createElement("div");
        row.className = "routine-item" + (item.completed ? " is-done" : "");

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "routine-checkbox";
        cb.checked = Boolean(item.completed);
        cb.setAttribute("aria-label", item.title);
        cb.addEventListener("change", function () {
          item.completed = cb.checked;
          item.completedAt = cb.checked ? App.Utils.formatDateOnly(new Date()) : "";
          App.commitData();
        });

        const body = document.createElement("div");
        body.className = "routine-body";

        const titleEl = document.createElement("div");
        titleEl.className = "routine-title";
        titleEl.textContent = item.title;
        body.appendChild(titleEl);

        if (item.note) {
          const noteEl = document.createElement("div");
          noteEl.className = "text-muted";
          noteEl.textContent = item.note;
          body.appendChild(noteEl);
        }

        if (item.completed && item.completedAt) {
          const doneMeta = document.createElement("div");
          doneMeta.style.marginTop = "4px";
          doneMeta.appendChild(App.UI.createBadge("完成日期：" + item.completedAt, "success"));
          body.appendChild(doneMeta);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "移除";
        delBtn.addEventListener("click", function () {
          data.routine.months[selectedMonth] = monthItems.filter(function (x) {
            return x.id !== item.id;
          });
          App.commitData();
          App.UI.showToast("已移除该月度任务", "info");
        });

        row.appendChild(cb);
        row.appendChild(body);
        row.appendChild(delBtn);
        wrap.appendChild(row);
      });
    }

    container.appendChild(wrap);
  }

  /**
   * 根据当前子 Tab（月度固定工作 / 建控区施工 / 重点关注区域）返回动态悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    const czMod = App.Modules && App.Modules["control-zone"];
    if (activeSubTab === "projects") {
      return {
        label: "新增施工项目",
        action: function () {
          if (czMod && czMod.openProjectModal) {
            czMod.openProjectModal(null);
          }
        }
      };
    }
    if (activeSubTab === "focusAreas") {
      return {
        label: "新增重点关注区域",
        action: function () {
          if (czMod && czMod.openFocusAreaModal) {
            czMod.openFocusAreaModal(null);
          }
        }
      };
    }
    return {
      label: "新增固定工作",
      action: openTemplateManager
    };
  }

  App.Modules = App.Modules || {};
  App.Modules.routine = {
    render: render,
    getFabConfig: getFabConfig
  };
})(window);
