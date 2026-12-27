(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 仅作为录入时的快捷分类参考词，不产生任何预制联系人数据
  const SUGGESTED_CATEGORIES = ["交警", "拯救", "养护", "服务区", "收费站", "监控中心", "内部"];

  // 联系人关键词自动打标签集中配置对象（方便后续随时增改）
  const CONTACT_TAG_RULES = [
    { tag: "电力/电塔", keywords: ["电塔", "供电", "电力", "电网", "电缆"] },
    { tag: "管线/燃气", keywords: ["燃气", "管道", "天然气", "油气"] },
    { tag: "村委/地方", keywords: ["村委", "镇", "街道", "书记", "村长"] },
    { tag: "施工/养护", keywords: ["施工", "养护", "项目部", "工程"] },
    { tag: "联动单位", keywords: ["交警", "执法", "消防", "应急", "监控"] },
    { tag: "救援", keywords: ["拯救", "救援", "拖车"] },
    { tag: "站区", keywords: ["服务区", "收费站"] }
  ];

  let selectedCategory = "全部";
  let selectedTag = "全部";
  let keyword = "";
  let activeSubTab = "units";

  /**
   * 清洗并去重标签数组，兼容历史无 tags 字段的旧联系人。
   * @param {unknown} rawTags - 原始标签值
   * @returns {string[]} 清洗后的标签数组
   */
  function normalizeContactTags(rawTags) {
    if (!Array.isArray(rawTags)) {
      return [];
    }
    const seen = new Set();
    const list = [];
    rawTags.forEach(function (t) {
      if (typeof t === "string") {
        const text = t.trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          list.push(text);
        }
      }
    });
    return list;
  }

  /**
   * 根据姓名/备注/单位文本自动匹配关键词标签并提取主桩号（如 K2684、K2612+500 -> K2612）。
   * 未匹配到任何规则时返回空数组，不强行塞默认标签。
   * @param {string} text - 待分析文本
   * @returns {string[]} 匹配到的建议标签数组
   */
  function extractContactAutoTags(text) {
    const content = String(text || "").trim();
    if (!content) {
      return [];
    }

    const tags = [];
    // 1. 关键词规则匹配
    CONTACT_TAG_RULES.forEach(function (rule) {
      const hit = rule.keywords.some(function (kw) {
        return content.indexOf(kw) !== -1;
      });
      if (hit && tags.indexOf(rule.tag) === -1) {
        tags.push(rule.tag);
      }
    });

    // 2. 主桩号提取（如 K2684、K2612+500 -> K2684、K2612）
    const stakeRegex = /[kK]\s*(\d+)(?:\s*\+\s*\d+)?/g;
    let m;
    while ((m = stakeRegex.exec(content)) !== null) {
      const mainStake = "K" + m[1];
      if (tags.indexOf(mainStake) === -1) {
        tags.push(mainStake);
      }
    }

    return tags;
  }

  /**
   * 拼装单条联系人的微信分享纯文本。
   * 例：【电力/电塔】陈应强 - 138xxxxxxxx（备注：K2684电塔负责人）
   * @param {object} item - 联系人对象
   * @returns {string} 规整纯文本
   */
  function formatContactCopyText(item) {
    if (!item || typeof item !== "object") {
      return "";
    }
    const prefix = item.category ? "【" + item.category + "】" : "";
    const base = prefix + (item.name || "") + " - " + (item.phone || "");
    const note = String(item.roleNote || "").trim();
    return note ? base + "（备注：" + note + "）" : base;
  }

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
      if (item && item.category) {
        set.add(item.category);
      }
    });
    return Array.from(set);
  }

  /**
   * 汇总当前所有联系人中已出现的标签集合，供顶部横向滑动标签筛选栏使用。
   * @param {object} data - 全局业务数据
   * @returns {string[]} 去重后的标签列表
   */
  function getAvailableTags(data) {
    const set = new Set();
    (data.contacts || []).forEach(function (item) {
      normalizeContactTags(item && item.tags).forEach(function (t) {
        set.add(t);
      });
    });
    return Array.from(set);
  }

  /**
   * 创建带 × 删除按钮的标签胶囊节点。
   * @param {string} tagText - 标签文本
   * @param {Function} onRemove - 点击删除回调
   * @returns {HTMLSpanElement} 胶囊节点
   */
  function createRemovableTagPill(tagText, onRemove) {
    const pill = document.createElement("span");
    pill.className = "contact-tag-pill";

    const label = document.createElement("span");
    label.textContent = tagText;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "contact-tag-del";
    delBtn.setAttribute("aria-label", "删除标签 " + tagText);
    delBtn.textContent = "×";
    delBtn.addEventListener("click", function (event) {
      event.stopPropagation();
      onRemove(tagText);
    });

    pill.appendChild(label);
    pill.appendChild(delBtn);
    return pill;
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
   * 打开新增/编辑联系人弹窗（支持自动识别打标签、手动删除不复生与自定义标签增补）。
   * @param {object | null} [existing=null] - 编辑时传入原联系人
   * @returns {void}
   */
  function openContactModal(existing) {
    const isEdit = Boolean(existing);
    const data = App.getData();
    const form = document.createElement("div");

    // 当前编辑中的标签与用户手动删除过的自动标签（防止编辑保存时重新加回）
    let currentTags = isEdit ? normalizeContactTags(existing.tags) : [];
    const suppressedSet = new Set(isEdit ? normalizeContactTags(existing.suppressedAutoTags) : []);

    const categoryInput = document.createElement("input");
    categoryInput.type = "text";
    categoryInput.className = "form-control";
    categoryInput.placeholder = "如：交警、拯救、养护、收费站或自定义单位";
    categoryInput.value = isEdit ? existing.category || "" : "";

    const catGroup = App.UI.createFormGroup("单位 / 分类", categoryInput, { required: true });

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
        syncAutoTagsFromInputs();
      });
      quickBox.appendChild(btn);
    });
    catGroup.appendChild(quickBox);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "姓名或值班室名称（如：K2684电塔负责人陈应强）";
    nameInput.value = isEdit ? existing.name || "" : "";

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.className = "form-control";
    phoneInput.placeholder = "手机号或值班电话";
    phoneInput.value = isEdit ? existing.phone || "" : "";

    const roleInput = document.createElement("textarea");
    roleInput.className = "form-control";
    roleInput.placeholder = "岗位职责、管辖路段或备注信息（自动提取桩号与业务标签）...";
    roleInput.value = isEdit ? existing.roleNote || "" : "";

    // 标签展示与自定义增补区
    const tagSection = document.createElement("div");
    tagSection.className = "form-group";

    const tagHeader = document.createElement("div");
    tagHeader.className = "form-label-row";
    const tagTitle = document.createElement("span");
    tagTitle.className = "form-label";
    tagTitle.textContent = "联系人标签（自动识别 · 可点 × 删除或手动增补）";
    tagHeader.appendChild(tagTitle);
    tagSection.appendChild(tagHeader);

    const tagPillsBox = document.createElement("div");
    tagPillsBox.className = "contact-tags-wrap";
    tagSection.appendChild(tagPillsBox);

    const customTagRow = document.createElement("div");
    customTagRow.className = "search-row";
    customTagRow.style.marginTop = "8px";

    const customTagInput = document.createElement("input");
    customTagInput.type = "text";
    customTagInput.className = "form-control";
    customTagInput.placeholder = "+ 自定义标签（回车或点击添加）";
    customTagInput.maxLength = 24;

    const addTagBtn = document.createElement("button");
    addTagBtn.type = "button";
    addTagBtn.className = "btn btn-sm btn-secondary";
    addTagBtn.textContent = "添加";

    customTagRow.appendChild(customTagInput);
    customTagRow.appendChild(addTagBtn);
    tagSection.appendChild(customTagRow);

    function renderTagPills() {
      tagPillsBox.textContent = "";
      if (currentTags.length === 0) {
        const emptyHint = document.createElement("span");
        emptyHint.className = "text-muted";
        emptyHint.textContent = "暂无标签（输入含电塔/燃气/村委/施工/K桩号等关键词将自动生成，也可下方手动添加）";
        tagPillsBox.appendChild(emptyHint);
        return;
      }
      currentTags.forEach(function (t) {
        tagPillsBox.appendChild(
          createRemovableTagPill(t, function (removedTag) {
            currentTags = currentTags.filter(function (x) {
              return x !== removedTag;
            });
            // 记录到已屏蔽自动标签集，确保后续输入或保存时不再自动加回
            suppressedSet.add(removedTag);
            renderTagPills();
          })
        );
      });
    }

    function syncAutoTagsFromInputs() {
      const combined = [categoryInput.value, nameInput.value, roleInput.value].filter(Boolean).join(" ");
      const autoList = extractContactAutoTags(combined);
      let changed = false;
      autoList.forEach(function (t) {
        if (!suppressedSet.has(t) && currentTags.indexOf(t) === -1) {
          currentTags.push(t);
          changed = true;
        }
      });
      if (changed) {
        renderTagPills();
      }
    }

    function handleAddCustomTag() {
      const val = customTagInput.value.trim();
      if (!val) {
        return;
      }
      suppressedSet.delete(val);
      if (currentTags.indexOf(val) === -1) {
        currentTags.push(val);
        renderTagPills();
      }
      customTagInput.value = "";
      customTagInput.focus();
    }

    addTagBtn.addEventListener("click", handleAddCustomTag);
    customTagInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAddCustomTag();
      }
    });

    categoryInput.addEventListener("input", syncAutoTagsFromInputs);
    nameInput.addEventListener("input", syncAutoTagsFromInputs);
    roleInput.addEventListener("input", syncAutoTagsFromInputs);

    form.appendChild(catGroup);
    form.appendChild(App.UI.createFormGroup("姓名", nameInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("电话", phoneInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("岗位 / 备注", roleInput));
    form.appendChild(tagSection);

    renderTagPills();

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
      const roleNote = roleInput.value.trim();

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

      // 保存前补跑一次自动标签识别，严格跳过用户已手动删掉的标签
      syncAutoTagsFromInputs();

      if (data.contactCategories.indexOf(category) === -1) {
        data.contactCategories.push(category);
      }

      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("ct"),
        category: category,
        name: name,
        phone: phone,
        roleNote: roleNote,
        tags: normalizeContactTags(currentTags),
        suppressedAutoTags: Array.from(suppressedSet),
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
   * 渲染辖区协作联系人主视图（含“协作单位 / 村委负责人”双子 Tab、标签横向筛选与一键复制）。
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

    // 1. 顶部操作、关键词秒搜、标签横向滑动筛选与分类筛选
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
    searchInput.placeholder = "关键词秒搜：姓名、单位/分类、标签、桩号或号码...";
    searchInput.value = keyword;
    searchInput.style.marginBottom = "10px";
    topCard.appendChild(searchInput);

    // 顶部可横向滑动的标签筛选胶囊（全部 + 当前所有联系人中已出现的标签）
    const availableTags = getAvailableTags(data);
    if (selectedTag !== "全部" && availableTags.indexOf(selectedTag) === -1) {
      selectedTag = "全部";
    }
    if (availableTags.length > 0) {
      const tagLabel = document.createElement("div");
      tagLabel.className = "text-muted";
      tagLabel.style.marginBottom = "6px";
      tagLabel.textContent = "按标签筛选";
      topCard.appendChild(tagLabel);

      const tagChips = document.createElement("div");
      tagChips.className = "chip-scroll-x";
      tagChips.style.marginBottom = "10px";
      ["全部"].concat(availableTags).forEach(function (tg) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (selectedTag === tg ? " is-active" : "");
        btn.textContent = tg === "全部" ? "全部标签" : tg;
        btn.addEventListener("click", function () {
          selectedTag = tg;
          App.renderCurrentTab();
        });
        tagChips.appendChild(btn);
      });
      topCard.appendChild(tagChips);
    }

    const categories = getAvailableCategories(data);
    if (categories.length > 0) {
      const catLabel = document.createElement("div");
      catLabel.className = "text-muted";
      catLabel.style.marginBottom = "6px";
      catLabel.textContent = "按单位/分类筛选";
      topCard.appendChild(catLabel);

      const chips = document.createElement("div");
      chips.className = "chip-scroll-x";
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
        if (!c) {
          return false;
        }
        const matchCat = selectedCategory === "全部" || c.category === selectedCategory;
        if (!matchCat) {
          return false;
        }
        const cTags = normalizeContactTags(c.tags);
        if (selectedTag !== "全部" && cTags.indexOf(selectedTag) === -1) {
          return false;
        }
        if (!kw) {
          return true;
        }
        return [c.category, c.name, c.roleNote, c.phone, cTags.join(" ")]
          .join(" ")
          .toLowerCase()
          .indexOf(kw) !== -1;
      });

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            data.contacts.length === 0 ? "暂无协作联系人" : "未找到匹配的联系人",
            data.contacts.length === 0
              ? "录入交警、拯救、养护、电力、村委等辖区联动人员，支持一键拨号、复制发微信与自动打标。"
              : "请尝试调整标签、分类或搜索关键词。",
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

        // 展示可点击 × 直接删除的标签胶囊
        const itemTags = normalizeContactTags(item.tags);
        if (itemTags.length > 0) {
          const tagsRow = document.createElement("div");
          tagsRow.className = "contact-tags-wrap";
          tagsRow.style.marginBottom = "8px";
          itemTags.forEach(function (t) {
            tagsRow.appendChild(
              createRemovableTagPill(t, function (removedTag) {
                item.tags = normalizeContactTags(item.tags).filter(function (x) {
                  return x !== removedTag;
                });
                const sup = new Set(normalizeContactTags(item.suppressedAutoTags));
                sup.add(removedTag);
                item.suppressedAutoTags = Array.from(sup);
                item.updatedAt = Date.now();
                App.commitData();
                App.UI.showToast("已移除标签「" + removedTag + "」", "info");
              })
            );
          });
          card.appendChild(tagsRow);
        }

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

        // 醒目一键复制按钮（与拨号按钮并列，方便发微信）
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-secondary";
        copyBtn.textContent = "复制";
        copyBtn.addEventListener("click", function () {
          App.Utils.copyText(formatContactCopyText(item)).then(function (ok) {
            App.UI.showToast(ok ? "已复制，可直接发微信" : "复制失败，请检查浏览器权限", ok ? "success" : "error");
          });
        });
        actions.appendChild(copyBtn);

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

  /**
   * 公共「关联已有联系人」选择弹窗（统一汇总协作联系人与村委负责人，供建控区、桥下空间等模块复用）。
   * @param {Function} onSelect - 选中回调，参数为 {id, name, phone, sub}
   * @returns {void}
   */
  function openContactPicker(onSelect) {
    const data = App.getData ? App.getData() : {};
    const candidates = [];

    (data.contacts || []).forEach(function (c) {
      if (!c) return;
      candidates.push({
        id: c.id || "",
        name: c.name || "",
        phone: c.phone || "",
        sub: [c.category, c.roleNote, (c.tags || []).join(" / ")].filter(Boolean).join(" · "),
        search: [c.name, c.category, c.phone, c.roleNote, (c.tags || []).join(" ")].join(" ").toLowerCase()
      });
    });

    (data.controlZone && Array.isArray(data.controlZone.villages) ? data.controlZone.villages : []).forEach(function (v) {
      if (!v) return;
      candidates.push({
        id: v.id || "",
        name: (v.villageName ? v.villageName + " " : "") + (v.leaderName || ""),
        phone: v.phone || "",
        sub: [v.role || "村委负责人", v.stakeRange].filter(Boolean).join(" · "),
        search: [v.villageName, v.leaderName, v.role, v.stakeRange, v.phone].join(" ").toLowerCase()
      });
    });

    const body = document.createElement("div");
    body.className = "section-stack";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索姓名、村委、标签、桩号或电话...";
    body.appendChild(searchInput);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "关联已有联系人 / 村委",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);

    function renderCandidates() {
      listBox.textContent = "";
      const kw = searchInput.value.trim().toLowerCase();
      const matched = candidates.filter(function (item) {
        return !kw || item.search.indexOf(kw) !== -1;
      });
      if (matched.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            candidates.length === 0 ? "联系人与村委列表暂无记录" : "未找到匹配的联系人",
            "可直接关闭弹窗并在表单中手动填写联系人信息。"
          )
        );
        return;
      }
      matched.slice(0, 40).forEach(function (item) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-contact-pick-item";

        const top = document.createElement("div");
        top.className = "cz-contact-pick-name";
        top.textContent = item.name + (item.phone ? " · " + item.phone : "");
        btn.appendChild(top);

        if (item.sub) {
          const sub = document.createElement("div");
          sub.className = "text-muted";
          sub.textContent = item.sub;
          btn.appendChild(sub);
        }

        btn.addEventListener("click", function () {
          close();
          if (typeof onSelect === "function") {
            onSelect(item);
          }
        });
        listBox.appendChild(btn);
      });
    }

    searchInput.addEventListener("input", renderCandidates);
    renderCandidates();
  }

  App.Modules = App.Modules || {};
  App.Modules.contacts = {
    render: render,
    getFabConfig: getFabConfig,
    openContactPicker: openContactPicker,
    extractContactAutoTags: extractContactAutoTags,
    formatContactCopyText: formatContactCopyText,
    CONTACT_TAG_RULES: CONTACT_TAG_RULES
  };
})(window);
