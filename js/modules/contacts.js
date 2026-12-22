(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 仅作为录入时的快捷分类参考词，不产生任何预制联系人数据
  const SUGGESTED_CATEGORIES = ["交警", "拯救", "养护", "服务区", "收费站", "监控中心", "内部"];

  let selectedCategory = "全部";
  let keyword = "";
  let activeSubTab = "units";

  /**
   * 汇总当前可用于筛选的分类列表（来自自定义分类与已录入联系人）。
   * @param {object} data - 全局业务数据
   * @returns {string[]} 去重后的分类列表
   */
  function getAvailableCategories(data) {
    const set = new Set();
    (data.contactCategories || []).forEach(function (c) {
      if (c) {
        set.add(c);
      }
    });
    (data.contacts || []).forEach(function (item) {
      if (item.category) {
        set.add(item.category);
      }
    });
    return Array.from(set);
  }

  /**
   * 打开自定义联系人分类管理弹窗。
   * @returns {void}
   */
  function openCategoryManager() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addRow = document.createElement("div");
    addRow.className = "search-row";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.placeholder = "输入自定义分类（如：交警、养护、地方应急）";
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

    function renderCats() {
      listBox.textContent = "";
      const cats = App.getData().contactCategories || [];
      if (cats.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无自定义分类", "可新增常用协作单位分类，便于快速筛选。")
        );
        return;
      }

      cats.forEach(function (cat) {
        const row = document.createElement("div");
        row.className = "routine-item";
        row.style.alignItems = "center";
        row.style.justifyContent = "space-between";
        const span = document.createElement("span");
        span.style.fontWeight = "600";
        span.textContent = cat;
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const data = App.getData();
          data.contactCategories = data.contactCategories.filter(function (x) {
            return x !== cat;
          });
          if (selectedCategory === cat) {
            selectedCategory = "全部";
          }
          App.commitData();
          renderCats();
          App.UI.showToast("已删除分类", "info");
        });
        row.appendChild(span);
        row.appendChild(delBtn);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const val = input.value.trim();
      if (!val) {
        App.UI.showToast("请输入分类名称", "warning");
        input.focus();
        return;
      }
      const data = App.getData();
      if (data.contactCategories.indexOf(val) !== -1) {
        App.UI.showToast("该分类已存在", "warning");
        return;
      }
      data.contactCategories.push(val);
      input.value = "";
      App.commitData();
      renderCats();
      App.UI.showToast("已新增分类", "success");
    }

    addBtn.addEventListener("click", handleAdd);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    renderCats();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "管理联系人分类",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 打开新增/编辑联系人弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原联系人
   * @returns {void}
   */
  function openContactModal(existing) {
    const isEdit = Boolean(existing);
    const data = App.getData();
    const form = document.createElement("div");

    const categoryInput = document.createElement("input");
    categoryInput.type = "text";
    categoryInput.className = "form-control";
    categoryInput.placeholder = "如：交警、拯救、养护、收费站或自定义单位";
    categoryInput.value = isEdit ? existing.category || "" : "";

    const catGroup = App.UI.createFormGroup("单位 / 分类", categoryInput, { required: true });

    // 提供常用分类点选与已自定义分类点选，加速手机录入
    const quickCats = Array.from(new Set((data.contactCategories || []).concat(SUGGESTED_CATEGORIES)));
    const quickBox = document.createElement("div");
    quickBox.className = "quick-tags-box";
    quickCats.forEach(function (cat) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quick-tag-btn";
      btn.textContent = cat;
      btn.addEventListener("click", function () {
        categoryInput.value = cat;
      });
      quickBox.appendChild(btn);
    });
    catGroup.appendChild(quickBox);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "姓名或值班室名称";
    nameInput.value = isEdit ? existing.name || "" : "";

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.className = "form-control";
    phoneInput.placeholder = "手机号或值班电话";
    phoneInput.value = isEdit ? existing.phone || "" : "";

    const roleInput = document.createElement("textarea");
    roleInput.className = "form-control";
    roleInput.placeholder = "岗位职责、管辖路段或备注信息...";
    roleInput.value = isEdit ? existing.roleNote || "" : "";

    form.appendChild(catGroup);
    form.appendChild(App.UI.createFormGroup("姓名", nameInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("电话", phoneInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("岗位 / 备注", roleInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存联系人";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑联系人" : "新增协作联系人",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const category = categoryInput.value.trim();
      const name = nameInput.value.trim();
      const phone = phoneInput.value.trim();

      if (!category) {
        App.UI.showToast("请填写单位或分类", "warning");
        categoryInput.focus();
        return;
      }
      if (!name) {
        App.UI.showToast("请填写联系人姓名", "warning");
        nameInput.focus();
        return;
      }
      if (!phone) {
        App.UI.showToast("请填写联系电话", "warning");
        phoneInput.focus();
        return;
      }

      if (data.contactCategories.indexOf(category) === -1) {
        data.contactCategories.push(category);
      }

      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("ct"),
        category: category,
        name: name,
        phone: phone,
        roleNote: roleInput.value.trim(),
        updatedAt: Date.now()
      };

      if (isEdit) {
        data.contacts = data.contacts.map(function (c) {
          return c.id === existing.id ? record : c;
        });
      } else {
        data.contacts.unshift(record);
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "联系人已更新" : "联系人已新增", "success");
    });
  }

  /**
   * 渲染辖区协作联系人主视图（含“协作单位 / 村委负责人”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs sub-tabs-2";
    [
      { key: "units", label: "协作单位" },
      { key: "villages", label: "村委负责人" }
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

    if (activeSubTab === "villages") {
      const czMod = App.Modules && App.Modules["control-zone"];
      if (czMod && typeof czMod.renderVillages === "function") {
        czMod.renderVillages(wrap);
      }
      container.appendChild(wrap);
      return;
    }

    const data = App.getData();

    // 1. 顶部操作、关键词秒搜与分类筛选
    const topCard = document.createElement("section");
    topCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "辖区协作联系人（" + data.contacts.length + "）";

    const headBtns = document.createElement("div");
    headBtns.className = "badge-row";
    const catBtn = document.createElement("button");
    catBtn.type = "button";
    catBtn.className = "btn btn-sm btn-outline";
    catBtn.textContent = "分类管理";
    catBtn.addEventListener("click", openCategoryManager);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增";
    addBtn.addEventListener("click", function () {
      openContactModal(null);
    });
    headBtns.appendChild(catBtn);
    headBtns.appendChild(addBtn);

    headRow.appendChild(title);
    headRow.appendChild(headBtns);
    topCard.appendChild(headRow);

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "关键词秒搜：姓名、单位/分类、岗位或号码...";
    searchInput.value = keyword;
    searchInput.style.marginBottom = "10px";
    topCard.appendChild(searchInput);

    const categories = getAvailableCategories(data);
    if (categories.length > 0) {
      const chips = document.createElement("div");
      chips.className = "chip-scroll";
      ["全部"].concat(categories).forEach(function (cat) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (selectedCategory === cat ? " is-active" : "");
        btn.textContent = cat;
        btn.addEventListener("click", function () {
          selectedCategory = cat;
          App.renderCurrentTab();
        });
        chips.appendChild(btn);
      });
      topCard.appendChild(chips);
    }

    wrap.appendChild(topCard);

    // 2. 联系人列表容器
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const kw = keyword.trim().toLowerCase();
      const filtered = data.contacts.filter(function (c) {
        const matchCat = selectedCategory === "全部" || c.category === selectedCategory;
        if (!matchCat) {
          return false;
        }
        if (!kw) {
          return true;
        }
        return [c.category, c.name, c.roleNote, c.phone].join(" ").toLowerCase().indexOf(kw) !== -1;
      });

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            data.contacts.length === 0 ? "暂无协作联系人" : "未找到匹配的联系人",
            data.contacts.length === 0
              ? "录入交警、拯救、养护、收费站等辖区联动人员，外业处置时点击号码一键拨号。"
              : "请尝试调整分类标签或搜索关键词。",
            data.contacts.length === 0 ? "新增联系人" : "",
            function () {
              openContactModal(null);
            }
          )
        );
        return;
      }

      filtered.forEach(function (item) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = item.name;
        head.appendChild(h3);
        head.appendChild(App.UI.createBadge(item.category, "primary"));
        card.appendChild(head);

        if (item.roleNote) {
          const note = document.createElement("p");
          note.className = "card-note";
          note.style.marginTop = "0";
          note.textContent = item.roleNote;
          card.appendChild(note);
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const cleanPhone = App.Utils.sanitizePhone(item.phone);
        const callBtn = document.createElement("a");
        callBtn.className = "btn btn-sm btn-call";
        callBtn.textContent = "拨打 " + item.phone;
        if (cleanPhone) {
          callBtn.href = "tel:" + cleanPhone;
        } else {
          callBtn.href = "javascript:void(0)";
          callBtn.addEventListener("click", function (event) {
            event.preventDefault();
            App.UI.showToast("该号码不含有效数字，无法直接拨号", "warning");
          });
        }
        actions.appendChild(callBtn);

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openContactModal(item);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除联系人“" + item.name + "”吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) {
              return;
            }
            data.contacts = data.contacts.filter(function (x) {
              return x.id !== item.id;
            });
            App.commitData();
            App.UI.showToast("已删除联系人", "info");
          });
        });

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);

        listBox.appendChild(card);
      });
    }

    searchInput.addEventListener("input", function () {
      keyword = searchInput.value;
      renderList();
    });
    renderList();

    container.appendChild(wrap);
  }

  /**
   * 根据当前子 Tab（协作单位 / 村委负责人）返回动态悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    const czMod = App.Modules && App.Modules["control-zone"];
    if (activeSubTab === "villages") {
      return {
        label: "新增村委负责人",
        action: function () {
          if (czMod && czMod.openVillageModal) {
            czMod.openVillageModal(null);
          }
        }
      };
    }
    return {
      label: "新增联系人",
      action: function () {
        openContactModal(null);
      }
    };
  }

  App.Modules = App.Modules || {};
  App.Modules.contacts = {
    render: render,
    getFabConfig: getFabConfig
  };
})(window);
