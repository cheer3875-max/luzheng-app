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
  let companyDirectoryCache = null;
  let companyDirectoryLoading = false;
  let companyDirectoryError = "";
  let companyKeyword = "";
  let companyOthersExpanded = false;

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

    const suggestedCats = App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("contactCategories")
      : SUGGESTED_CATEGORIES;
    const quickCats = Array.from(new Set((data.contactCategories || []).concat(suggestedCats)));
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

  const COMPANY_LOCAL_KEY = "luzheng_company_contacts_local_v1";

  /**
   * 从本机 localStorage 读取已导入的公司通讯录（零敏感数据随代码/GitHub 发布）。
   * @param {Function} onDone - 加载完成回调
   */
  function ensureCompanyDirectory(onDone) {
    if (companyDirectoryCache) {
      if (typeof onDone === "function") onDone();
      return;
    }
    try {
      const raw = global.localStorage.getItem(COMPANY_LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          companyDirectoryCache = parsed;
        }
      }
    } catch (_) {}
    if (!companyDirectoryCache) {
      companyDirectoryCache = { luzheng: [], others: [] };
    }
    companyDirectoryLoading = false;
    companyDirectoryError = "";
    if (typeof onDone === "function") onDone();
  }

  const TEAM_GROUPS_KEY = "luzheng_squad_team_groups_v1";

  // 三中队默认班组分组（辖区起止桩号：K2658+639-K2706+872，按一班至四班排序）
  const DEFAULT_TEAM_GROUPS = [
    {
      id: "tg_3_qd",
      squad: "路政三中队",
      name: "钱大勋班组",
      leader: "钱大勋",
      members: ["钱大勋", "杨佳琪", "何兴杰"],
      stakeRange: "K2695-K2706+872 · 马头塘隧道"
    },
    {
      id: "tg_3_px",
      squad: "路政三中队",
      name: "潘晓东班组",
      leader: "潘晓东",
      members: ["潘晓东", "郑锦乾", "邓世铭"],
      stakeRange: "K2682+000-K2695+000 · 下布隧道"
    },
    {
      id: "tg_3_ly",
      squad: "路政三中队",
      name: "罗业友班组",
      leader: "罗业友",
      members: ["罗业友", "曾盛山", "温家诚"],
      stakeRange: "K2672+000-K2682+000 · 大崛岭1号隧道"
    },
    {
      id: "tg_3_lz",
      squad: "路政三中队",
      name: "罗志锋班组",
      leader: "罗志锋",
      members: ["罗志锋", "莫真科", "张博文"],
      stakeRange: "K2658+639-K2672+000 · 大崛岭2号隧道、英兴隧道"
    }
  ];

  function loadTeamGroups() {
    try {
      const raw = global.localStorage.getItem(TEAM_GROUPS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // 兼容旧缓存：若默认班组缺少责任路段，自动补齐最新默认路段
          const defMap = {};
          DEFAULT_TEAM_GROUPS.forEach(function (d) { defMap[d.id] = d; });
          return parsed.map(function (g) {
            if (g && g.id && defMap[g.id] && !String(g.stakeRange || "").trim()) {
              return Object.assign({}, g, { stakeRange: defMap[g.id].stakeRange });
            }
            return g;
          });
        }
      }
    } catch (_) {}
    return DEFAULT_TEAM_GROUPS.map(function (g) {
      return Object.assign({}, g, { members: g.members.slice() });
    });
  }

  function saveTeamGroups(list) {
    try {
      global.localStorage.setItem(TEAM_GROUPS_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function hasCustomTeamGroups() {
    try {
      return Boolean(global.localStorage.getItem(TEAM_GROUPS_KEY));
    } catch (_) {
      return false;
    }
  }

  /**
   * 弹出新增 / 编辑中队班组弹窗。
   * @param {object|null} group - 现有班组，null 为新增
   * @param {Function} onSaved - 保存/删除后回调
   */
  function openTeamGroupModal(group, onSaved) {
    const isEdit = Boolean(group);
    const form = document.createElement("div");
    form.className = "section-stack";

    const squadSelect = document.createElement("select");
    squadSelect.className = "form-control";
    ["路政一中队", "路政二中队", "路政三中队", "路政大队"].forEach(function (sq) {
      const opt = document.createElement("option");
      opt.value = sq;
      opt.textContent = sq;
      squadSelect.appendChild(opt);
    });
    squadSelect.value = isEdit && group.squad ? group.squad : "路政三中队";
    form.appendChild(App.UI.createFormGroup("所属中队", squadSelect));

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：潘晓东班组";
    nameInput.value = isEdit ? String(group.name || "") : "";
    form.appendChild(App.UI.createFormGroup("班组名称 *", nameInput));

    const leaderInput = document.createElement("input");
    leaderInput.type = "text";
    leaderInput.className = "form-control";
    leaderInput.placeholder = "如：潘晓东";
    leaderInput.value = isEdit ? String(group.leader || "") : "";
    form.appendChild(App.UI.createFormGroup("负责人（选填）", leaderInput));

    const membersInput = document.createElement("input");
    membersInput.type = "text";
    membersInput.className = "form-control";
    membersInput.placeholder = "用顿号/逗号/空格分隔，如：潘晓东、郑锦乾、邓世铭";
    membersInput.value = isEdit && Array.isArray(group.members) ? group.members.join("、") : "";
    form.appendChild(App.UI.createFormGroup("班组成员 *", membersInput));

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K2682+000-K2695+000 · 下布隧道";
    stakeInput.value = isEdit ? String(group.stakeRange || "") : "";
    form.appendChild(App.UI.createFormGroup("责任路段 / 隧道（选填）", stakeInput));

    const footer = document.createElement("div");
    footer.className = "modal-footer-row";
    if (isEdit) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-outline";
      delBtn.textContent = "删除班组";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("删除班组", "确定删除「" + group.name + "」吗？", {
          confirmText: "删除",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          const next = loadTeamGroups().filter(function (x) { return x.id !== group.id; });
          saveTeamGroups(next);
          close();
          App.UI.showToast("已删除班组", "info");
          if (typeof onSaved === "function") onSaved();
        });
      });
      footer.appendChild(delBtn);
    }

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存" : "新增班组";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑中队班组" : "新增中队班组",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const gName = nameInput.value.trim();
      const rawMembers = membersInput.value
        .split(/[、,，\s]+/)
        .map(function (s) { return s.trim(); })
        .filter(Boolean);
      if (!gName) {
        App.UI.showToast("请填写班组名称", "warning");
        nameInput.focus();
        return;
      }
      if (rawMembers.length === 0) {
        App.UI.showToast("请至少填写一位班组成员", "warning");
        membersInput.focus();
        return;
      }
      const list = loadTeamGroups();
      const payload = {
        id: isEdit ? group.id : "tg_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        squad: squadSelect.value,
        name: gName,
        leader: leaderInput.value.trim() || rawMembers[0],
        members: rawMembers,
        stakeRange: stakeInput.value.trim()
      };
      if (isEdit) {
        const idx = list.findIndex(function (x) { return x.id === group.id; });
        if (idx !== -1) {
          list[idx] = payload;
        } else {
          list.push(payload);
        }
      } else {
        list.push(payload);
      }
      saveTeamGroups(list);
      close();
      App.UI.showToast(isEdit ? "已更新班组" : "已新增班组", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  /**
   * 渲染「中队班组分组」区块（三中队默认预置，支持自定义编辑与一键拨号/复制）。
   */
  function renderTeamGroupsSection(contentBox, merged, kw, onChanged) {
    const allGroups = loadTeamGroups();
    const phoneMap = {};
    (merged.luzheng || []).concat(merged.others || []).forEach(function (g) {
      (g.members || []).forEach(function (m) {
        if (m && m.name && m.phone && !phoneMap[m.name]) {
          phoneMap[m.name] = m.phone;
        }
      });
    });

    const filtered = !kw
      ? allGroups
      : allGroups.filter(function (g) {
          return (
            String(g.name || "").toLowerCase().indexOf(kw) !== -1 ||
            String(g.squad || "").toLowerCase().indexOf(kw) !== -1 ||
            String(g.leader || "").toLowerCase().indexOf(kw) !== -1 ||
            String(g.stakeRange || "").toLowerCase().indexOf(kw) !== -1 ||
            String(g.task || "").toLowerCase().indexOf(kw) !== -1 ||
            (g.members || []).some(function (n) {
              return String(n).toLowerCase().indexOf(kw) !== -1;
            })
          );
        });

    if (kw && filtered.length === 0) {
      return;
    }

    const head = document.createElement("div");
    head.className = "company-section-head";
    const title = document.createElement("h3");
    title.className = "company-section-title";
    title.textContent = "中队班组分组（" + filtered.length + "个班组）";
    head.appendChild(title);

    const headActions = document.createElement("div");
    headActions.className = "badge-row";
    const dutyLocked = Boolean(
      App.Storage &&
      typeof App.Storage.loadSquadSettings === "function" &&
      (App.Storage.loadSquadSettings() || {}).dutyPhoneMode
    );
    if (dutyLocked) {
      const lockBadge = document.createElement("span");
      lockBadge.className = "badge badge-warning";
      lockBadge.textContent = "值班模式已锁定";
      headActions.appendChild(lockBadge);
    } else {
      if (hasCustomTeamGroups()) {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "btn btn-sm btn-outline";
        resetBtn.textContent = "恢复默认";
        resetBtn.addEventListener("click", function () {
          App.UI.confirmDialog("恢复默认班组", "确定恢复为三中队默认 4 个班组吗？", {
            confirmText: "恢复默认",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            try { global.localStorage.removeItem(TEAM_GROUPS_KEY); } catch (_) {}
            App.UI.showToast("已恢复默认班组", "success");
            if (typeof onChanged === "function") onChanged();
          });
        });
        headActions.appendChild(resetBtn);
      }
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn btn-sm btn-secondary";
      addBtn.textContent = "+ 新增班组";
      addBtn.addEventListener("click", function () {
        openTeamGroupModal(null, onChanged);
      });
      headActions.appendChild(addBtn);
    }
    head.appendChild(headActions);
    contentBox.appendChild(head);

    if (filtered.length === 0) {
      contentBox.appendChild(App.UI.createEmptyState("暂无班组分组", "点击右上角「+ 新增班组」添加。"));
      return;
    }

    filtered.forEach(function (g) {
      const card = document.createElement("section");
      card.className = "card team-group-card";

      const top = document.createElement("div");
      top.className = "team-group-top";
      const left = document.createElement("div");
      left.className = "team-group-title-wrap";
      const gTitle = document.createElement("strong");
      gTitle.className = "team-group-name";
      gTitle.textContent = g.name;
      left.appendChild(gTitle);
      if (g.squad) {
        const sqBadge = document.createElement("span");
        sqBadge.className = "badge badge-neutral";
        sqBadge.textContent = g.squad;
        left.appendChild(sqBadge);
      }
      top.appendChild(left);

      const actWrap = document.createElement("div");
      actWrap.className = "company-member-actions";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-sm btn-secondary";
      copyBtn.textContent = "复制";
      copyBtn.addEventListener("click", function () {
        const memberLines = (g.members || []).map(function (n) {
          const p = phoneMap[n] || "";
          const roleNote = n === g.leader ? "（负责人）" : "";
          return n + roleNote + (p ? " " + p : "");
        }).join("、");
        const parts = ["【" + (g.squad ? g.squad + " · " : "") + g.name + "】", "成员：" + memberLines];
        if (g.stakeRange) parts.push("责任路段：" + g.stakeRange);
        App.Utils.copyText(parts.join("\n")).then(function (ok) {
          App.UI.showToast(ok ? "已复制班组信息" : "复制失败", ok ? "success" : "error");
        });
      });
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-outline";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", function () {
        openTeamGroupModal(g, onChanged);
      });
      actWrap.appendChild(copyBtn);
      if (!dutyLocked) {
        actWrap.appendChild(editBtn);
      }
      top.appendChild(actWrap);
      card.appendChild(top);

      if (g.stakeRange) {
        const meta = document.createElement("div");
        meta.className = "team-group-meta";
        const sEl = document.createElement("div");
        sEl.textContent = "路段：" + g.stakeRange;
        meta.appendChild(sEl);
        card.appendChild(meta);
      }

      const chipRow = document.createElement("div");
      chipRow.className = "team-member-chip-row";
      (g.members || []).forEach(function (memberName) {
        const p = phoneMap[memberName] || "";
        const cleanPhone = App.Utils.sanitizePhone(p);
        const isLeader = g.leader && memberName === g.leader;
        const chip = document.createElement(cleanPhone ? "a" : "span");
        chip.className = "team-member-chip" + (isLeader ? " is-leader" : "");
        chip.textContent = memberName + (isLeader ? "（组长）" : "") + (p ? " · " + p : "");
        if (cleanPhone) {
          chip.href = "tel:" + cleanPhone;
        }
        chipRow.appendChild(chip);
      });
      card.appendChild(chipRow);

      contentBox.appendChild(card);
    });
  }

  const COMPANY_OVERRIDES_KEY = "luzheng_company_contacts_overrides_v1";

  /**
   * 读取公司通讯录本地修改记录（仅存增删改差异，不污染原始 545 人静态库）。
   * @returns {{edits: Object, deleted: Object, added: Array<object>}}
   */
  function loadCompanyOverrides() {
    try {
      const raw = global.localStorage.getItem(COMPANY_OVERRIDES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            edits: parsed.edits && typeof parsed.edits === "object" ? parsed.edits : {},
            deleted: parsed.deleted && typeof parsed.deleted === "object" ? parsed.deleted : {},
            added: Array.isArray(parsed.added) ? parsed.added : []
          };
        }
      }
    } catch (_) {}
    return { edits: {}, deleted: {}, added: [] };
  }

  function saveCompanyOverrides(ov) {
    try {
      global.localStorage.setItem(COMPANY_OVERRIDES_KEY, JSON.stringify(ov));
    } catch (_) {}
  }

  function hasCompanyOverrides(ov) {
    return (
      Object.keys(ov.edits).length > 0 ||
      Object.keys(ov.deleted).length > 0 ||
      ov.added.length > 0
    );
  }

  function getMergedCompanyGroups(baseData) {
    const ov = loadCompanyOverrides();
    const isLuzhengDept = function (dept) {
      return /^路政(大队|一中队|二中队|三中队)$/.test(String(dept || "").trim());
    };
    const cloneMap = {};
    const lzOrder = [];
    const otOrder = [];

    const ensureDept = function (dept, preferLz) {
      if (!cloneMap[dept]) {
        cloneMap[dept] = [];
        if (preferLz || isLuzhengDept(dept)) {
          lzOrder.push(dept);
        } else {
          otOrder.push(dept);
        }
      }
      return cloneMap[dept];
    };

    const ingestBase = function (groups, preferLz) {
      (Array.isArray(groups) ? groups : []).forEach(function (g) {
        ensureDept(g.dept, preferLz);
        (Array.isArray(g.members) ? g.members : []).forEach(function (m) {
          const origKey = g.dept + "||" + (m[0] || "");
          if (ov.deleted[origKey]) {
            return;
          }
          const edited = ov.edits[origKey];
          if (edited) {
            const targetDept = edited.dept || g.dept;
            ensureDept(targetDept, isLuzhengDept(targetDept));
            cloneMap[targetDept].push({
              name: edited.name,
              role: edited.role,
              phone: edited.phone,
              dept: targetDept,
              origKey: origKey,
              isModified: true,
              isAdded: false
            });
          } else {
            cloneMap[g.dept].push({
              name: m[0] || "",
              role: m[1] || "",
              phone: m[2] || "",
              dept: g.dept,
              origKey: origKey,
              isModified: false,
              isAdded: false
            });
          }
        });
      });
    };

    ingestBase(baseData && baseData.luzheng, true);
    ingestBase(baseData && baseData.others, false);

    ov.added.forEach(function (item) {
      if (!item || !item.name) return;
      const d = item.dept || "路政大队";
      ensureDept(d, isLuzhengDept(d));
      cloneMap[d].push({
        id: item.id,
        name: item.name,
        role: item.role || "",
        phone: item.phone || "",
        dept: d,
        origKey: "",
        isModified: false,
        isAdded: true
      });
    });

    return {
      luzheng: lzOrder.map(function (d) { return { dept: d, members: cloneMap[d] }; }).filter(function (g) { return g.members.length > 0; }),
      others: otOrder.map(function (d) { return { dept: d, members: cloneMap[d] }; }).filter(function (g) { return g.members.length > 0; }),
      allDepts: lzOrder.concat(otOrder),
      overrides: ov
    };
  }

  /**
   * 弹出新增 / 修改公司通讯录人员对话框。
   * @param {object|null} member - 现有人员对象，null 为新增
   * @param {Array<string>} deptOptions - 现有部门列表
   * @param {Function} onSaved - 保存/删除后重绘回调
   */
  function openCompanyMemberModal(member, deptOptions, onSaved) {
    const isEdit = Boolean(member);
    const form = document.createElement("div");
    form.className = "section-stack";

    const deptInput = document.createElement("select");
    deptInput.className = "form-control";
    (deptOptions || []).forEach(function (d) {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      deptInput.appendChild(opt);
    });
    const customDeptOpt = document.createElement("option");
    customDeptOpt.value = "__custom__";
    customDeptOpt.textContent = "＋ 其他/自定义部门...";
    deptInput.appendChild(customDeptOpt);
    deptInput.value = isEdit && deptOptions.indexOf(member.dept) !== -1 ? member.dept : (deptOptions[0] || "路政大队");

    const customDeptInput = document.createElement("input");
    customDeptInput.type = "text";
    customDeptInput.className = "form-control";
    customDeptInput.placeholder = "输入自定义部门名称";
    customDeptInput.style.marginTop = "6px";
    customDeptInput.style.display = "none";
    deptInput.addEventListener("change", function () {
      customDeptInput.style.display = deptInput.value === "__custom__" ? "block" : "none";
    });
    const deptGroup = App.UI.createFormGroup("所属部门", deptInput);
    deptGroup.appendChild(customDeptInput);
    form.appendChild(deptGroup);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：张三";
    nameInput.value = isEdit ? member.name : "";
    form.appendChild(App.UI.createFormGroup("姓名 *", nameInput));

    const roleInput = document.createElement("input");
    roleInput.type = "text";
    roleInput.className = "form-control";
    roleInput.placeholder = "如：路政员 / 副中队长 / 养护管理员";
    roleInput.value = isEdit ? member.role : "";
    form.appendChild(App.UI.createFormGroup("职务 / 岗位", roleInput));

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.className = "form-control";
    phoneInput.placeholder = "如：13800138000";
    phoneInput.value = isEdit ? member.phone : "";
    form.appendChild(App.UI.createFormGroup("联系电话 *", phoneInput));

    const footer = document.createElement("div");
    footer.className = "modal-footer-row";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "确认新增";
    if (isEdit) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-outline";
      delBtn.textContent = "移除";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("确认移除", "确定从通讯录移除“" + member.name + "”吗？（可随时恢复默认）", {
          confirmText: "移除",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          const ov = loadCompanyOverrides();
          if (member.isAdded) {
            ov.added = ov.added.filter(function (x) { return x.id !== member.id; });
          } else if (member.origKey) {
            ov.deleted[member.origKey] = true;
            delete ov.edits[member.origKey];
          }
          saveCompanyOverrides(ov);
          close();
          App.UI.showToast("已移除“" + member.name + "”", "info");
          if (typeof onSaved === "function") onSaved();
        });
      });
      footer.appendChild(delBtn);
    }
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "修改通讯录人员" : "新增通讯录人员",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const deptVal = deptInput.value === "__custom__" ? customDeptInput.value.trim() : deptInput.value;
      const nameVal = nameInput.value.trim();
      const roleVal = roleInput.value.trim();
      const phoneVal = phoneInput.value.trim();
      if (!deptVal) {
        App.UI.showToast("请填写或选择所属部门", "warning");
        return;
      }
      if (!nameVal) {
        App.UI.showToast("请填写姓名", "warning");
        nameInput.focus();
        return;
      }
      if (!phoneVal) {
        App.UI.showToast("请填写联系电话", "warning");
        phoneInput.focus();
        return;
      }
      const ov = loadCompanyOverrides();
      if (isEdit) {
        if (member.isAdded) {
          ov.added = ov.added.map(function (x) {
            return x.id === member.id ? { id: x.id, dept: deptVal, name: nameVal, role: roleVal, phone: phoneVal } : x;
          });
        } else if (member.origKey) {
          ov.edits[member.origKey] = { dept: deptVal, name: nameVal, role: roleVal, phone: phoneVal };
        }
      } else {
        ov.added.push({
          id: "cc_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          dept: deptVal,
          name: nameVal,
          role: roleVal,
          phone: phoneVal
        });
      }
      saveCompanyOverrides(ov);
      close();
      App.UI.showToast(isEdit ? "已保存修改" : "已新增人员", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  /**
   * 渲染单条公司通讯录成员行（姓名、职务、一键拨号、一键复制、修改）。
   * @param {string} dept - 部门名称
   * @param {object} member - 人员对象
   * @param {Array<string>} deptOptions - 部门列表
   * @param {Function} onChanged - 修改后重绘回调
   * @returns {HTMLElement}
   */
  function createCompanyMemberRow(dept, member, deptOptions, onChanged) {
    const name = member.name || "";
    const role = member.role || "";
    const phone = member.phone || "";

    const row = document.createElement("div");
    row.className = "company-member-row";

    const main = document.createElement("div");
    main.className = "company-member-main";

    const nameEl = document.createElement("span");
    nameEl.className = "company-member-name";
    nameEl.textContent = name;
    main.appendChild(nameEl);

    if (role) {
      const roleEl = document.createElement("span");
      roleEl.className = "company-member-role";
      roleEl.textContent = role;
      main.appendChild(roleEl);
    }

    if (member.isModified || member.isAdded) {
      const tag = document.createElement("span");
      tag.className = "badge badge-warning";
      tag.style.marginLeft = "6px";
      tag.style.fontSize = "10px";
      tag.textContent = member.isAdded ? "新增" : "已改";
      main.appendChild(tag);
    }

    const phoneEl = document.createElement("div");
    phoneEl.className = "company-member-phone";
    phoneEl.textContent = phone || "暂无号码";
    main.appendChild(phoneEl);

    row.appendChild(main);

    const actions = document.createElement("div");
    actions.className = "company-member-actions";

    const cleanPhone = App.Utils.sanitizePhone(phone);
    const callBtn = document.createElement("a");
    callBtn.className = "btn btn-sm btn-call";
    callBtn.textContent = "拨打";
    if (cleanPhone) {
      callBtn.href = "tel:" + cleanPhone;
    } else {
      callBtn.href = "javascript:void(0)";
      callBtn.addEventListener("click", function (ev) {
        ev.preventDefault();
        App.UI.showToast("暂无有效号码", "warning");
      });
    }
    actions.appendChild(callBtn);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-secondary";
    copyBtn.textContent = "复制";
    copyBtn.addEventListener("click", function () {
      const copyText = "【" + dept + "】" + name + (role ? "（" + role + "）" : "") + " - " + phone;
      App.Utils.copyText(copyText).then(function (ok) {
        App.UI.showToast(ok ? "已复制，可直接发微信" : "复制失败", ok ? "success" : "error");
      });
    });
    actions.appendChild(copyBtn);

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-outline";
    editBtn.textContent = "修改";
    editBtn.addEventListener("click", function () {
      openCompanyMemberModal(member, deptOptions, onChanged);
    });
    actions.appendChild(editBtn);

    row.appendChild(actions);
    return row;
  }

  /**
   * 渲染「公司通讯录」子视图：路政大队单独置顶展开，其他部门默认收起。
   * @param {HTMLElement} wrap - 挂载容器
   */
  function renderCompanyDirectory(wrap) {
    const topCard = document.createElement("section");
    topCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "公司通讯录";
    headRow.appendChild(title);

    const headBtns = document.createElement("div");
    headBtns.className = "badge-row";

    const importFileInput = document.createElement("input");
    importFileInput.type = "file";
    importFileInput.accept = "application/json,.json";
    importFileInput.style.display = "none";
    const importDirBtn = document.createElement("button");
    importDirBtn.type = "button";
    importDirBtn.className = "btn btn-sm btn-secondary";
    importDirBtn.textContent = "导入通讯录";
    importDirBtn.addEventListener("click", function () {
      importFileInput.value = "";
      importFileInput.click();
    });
    importFileInput.addEventListener("change", function () {
      const file = importFileInput.files && importFileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          if (!parsed || (!Array.isArray(parsed.luzheng) && !Array.isArray(parsed.others))) {
            App.UI.showToast("文件格式不正确，请选择导出的通讯录 JSON 包", "error");
            return;
          }
          const clean = {
            title: String(parsed.title || "公司通讯录"),
            updatedAt: String(parsed.updatedAt || ""),
            luzheng: Array.isArray(parsed.luzheng) ? parsed.luzheng : [],
            others: Array.isArray(parsed.others) ? parsed.others : []
          };
          global.localStorage.setItem(COMPANY_LOCAL_KEY, JSON.stringify(clean));
          companyDirectoryCache = clean;
          const cnt = clean.luzheng.concat(clean.others).reduce(function (s, g) {
            return s + (Array.isArray(g.members) ? g.members.length : 0);
          }, 0);
          App.UI.showToast("已导入 " + cnt + " 人（仅存本机）", "success");
          drawContent();
        } catch (err) {
          App.UI.showToast("解析失败：" + ((err && err.message) || "JSON 格式错误"), "error");
        }
      };
      reader.readAsText(file, "utf-8");
    });

    const addMemberBtn = document.createElement("button");
    addMemberBtn.type = "button";
    addMemberBtn.className = "btn btn-sm btn-primary";
    addMemberBtn.textContent = "+ 新增";
    const resetOvBtn = document.createElement("button");
    resetOvBtn.type = "button";
    resetOvBtn.className = "btn btn-sm btn-outline";
    resetOvBtn.textContent = "恢复默认";
    resetOvBtn.style.display = "none";
    headBtns.appendChild(importFileInput);
    headBtns.appendChild(importDirBtn);
    headBtns.appendChild(resetOvBtn);
    headBtns.appendChild(addMemberBtn);
    headRow.appendChild(headBtns);
    topCard.appendChild(headRow);

    let currentDeptOptions = ["路政大队", "路政一中队", "路政二中队", "路政三中队"];
    addMemberBtn.addEventListener("click", function () {
      openCompanyMemberModal(null, currentDeptOptions, drawContent);
    });
    resetOvBtn.addEventListener("click", function () {
      App.UI.confirmDialog("恢复默认通讯录", "确定清空所有本地新增、修改和移除记录，恢复至原始花名册吗？", {
        confirmText: "恢复默认",
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        try { global.localStorage.removeItem(COMPANY_OVERRIDES_KEY); } catch (_) {}
        App.UI.showToast("已恢复默认通讯录", "success");
        drawContent();
      });
    });

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索姓名、部门、职务或手机号...";
    searchInput.value = companyKeyword;
    topCard.appendChild(searchInput);

    const tip = document.createElement("p");
    tip.className = "card-note";
    tip.style.marginTop = "6px";
    tip.style.marginBottom = "0";
    tip.textContent = "已按需脱敏（仅保留姓名/职务/电话），路政大队置顶展开，其余部门默认收起。";
    topCard.appendChild(tip);

    wrap.appendChild(topCard);

    const contentBox = document.createElement("div");
    contentBox.className = "section-stack";
    wrap.appendChild(contentBox);

    function drawContent() {
      contentBox.textContent = "";

      if (companyDirectoryLoading) {
        contentBox.appendChild(App.UI.createEmptyState("正在加载公司通讯录...", "首次加载后自动缓存，离线亦可查看。"));
        return;
      }
      if (companyDirectoryError) {
        const errCard = App.UI.createEmptyState("加载公司通讯录失败", companyDirectoryError);
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "btn btn-sm btn-primary";
        retryBtn.style.marginTop = "10px";
        retryBtn.textContent = "重试";
        retryBtn.addEventListener("click", function () {
          ensureCompanyDirectory(drawContent);
          drawContent();
        });
        errCard.appendChild(retryBtn);
        contentBox.appendChild(errCard);
        return;
      }
      if (!companyDirectoryCache) {
        return;
      }

      const kw = companyKeyword.trim().toLowerCase();
      const merged = getMergedCompanyGroups(companyDirectoryCache);
      const lzGroups = merged.luzheng;
      const otherGroups = merged.others;
      currentDeptOptions = merged.allDepts;
      resetOvBtn.style.display = hasCompanyOverrides(merged.overrides) ? "inline-flex" : "none";

      const countMembers = function (groups) {
        return groups.reduce(function (sum, g) {
          return sum + (Array.isArray(g.members) ? g.members.length : 0);
        }, 0);
      };

      const filterGroup = function (g) {
        const members = Array.isArray(g.members) ? g.members : [];
        if (!kw) {
          return { dept: g.dept, members: members };
        }
        const deptHit = String(g.dept || "").toLowerCase().indexOf(kw) !== -1;
        if (deptHit) {
          return { dept: g.dept, members: members };
        }
        const matched = members.filter(function (m) {
          return (
            String(m.name || "").toLowerCase().indexOf(kw) !== -1 ||
            String(m.role || "").toLowerCase().indexOf(kw) !== -1 ||
            String(m.phone || "").toLowerCase().indexOf(kw) !== -1
          );
        });
        return { dept: g.dept, members: matched };
      };

      const lzFiltered = lzGroups.map(filterGroup).filter(function (g) {
        return g.members.length > 0;
      });
      const otFiltered = otherGroups.map(filterGroup).filter(function (g) {
        return g.members.length > 0;
      });

      const totalPeople = countMembers(lzGroups) + countMembers(otherGroups);
      title.textContent = "公司通讯录（" + totalPeople + "人）";

      if (lzFiltered.length === 0 && otFiltered.length === 0) {
        if (totalPeople === 0 && !kw) {
          contentBox.appendChild(
            App.UI.createEmptyState(
              "尚未导入本地公司通讯录",
              "为保护同事隐私，明文通讯录已从云端代码移除。请点击上方「导入通讯录」选择本地 JSON 文件，数据仅保存在本机浏览器中。"
            )
          );
        } else {
          contentBox.appendChild(App.UI.createEmptyState("未找到匹配联系人", "请尝试换一个姓名、部门或手机尾号。"));
        }
        return;
      }

      // 0. 中队班组人员分组（三中队默认预置，支持增删改与一键拨号/复制）
      renderTeamGroupsSection(contentBox, merged, kw, drawContent);

      // 1. 路政大队（单独置顶展开）
      if (lzFiltered.length > 0) {
        const lzHead = document.createElement("div");
        lzHead.className = "company-section-head";
        const lzTitle = document.createElement("h3");
        lzTitle.className = "company-section-title";
        lzTitle.textContent = "路政大队（" + countMembers(lzFiltered) + "人）";
        lzHead.appendChild(lzTitle);
        const lzBadge = document.createElement("span");
        lzBadge.className = "badge badge-primary";
        lzBadge.textContent = "置顶展开";
        lzHead.appendChild(lzBadge);
        contentBox.appendChild(lzHead);

        lzFiltered.forEach(function (group) {
          const card = document.createElement("section");
          card.className = "card company-lz-card";

          const gHead = document.createElement("div");
          gHead.className = "company-group-head";
          const gTitle = document.createElement("strong");
          gTitle.textContent = group.dept;
          const gCnt = document.createElement("span");
          gCnt.className = "text-muted";
          gCnt.textContent = group.members.length + "人";
          gHead.appendChild(gTitle);
          gHead.appendChild(gCnt);
          card.appendChild(gHead);

          const mList = document.createElement("div");
          mList.className = "company-member-list";
          group.members.forEach(function (m) {
            mList.appendChild(createCompanyMemberRow(group.dept, m, currentDeptOptions, drawContent));
          });
          card.appendChild(mList);
          contentBox.appendChild(card);
        });
      }

      // 2. 其他部门与收费站（默认收起）
      if (otFiltered.length > 0) {
        const otHead = document.createElement("div");
        otHead.className = "company-section-head";
        const otTitle = document.createElement("h3");
        otTitle.className = "company-section-title";
        otTitle.textContent = "其他部门与收费站（" + countMembers(otFiltered) + "人）";
        otHead.appendChild(otTitle);

        const toggleAllBtn = document.createElement("button");
        toggleAllBtn.type = "button";
        toggleAllBtn.className = "btn btn-sm btn-outline";
        toggleAllBtn.textContent = companyOthersExpanded ? "全部收起" : "全部展开";
        toggleAllBtn.addEventListener("click", function () {
          companyOthersExpanded = !companyOthersExpanded;
          drawContent();
        });
        otHead.appendChild(toggleAllBtn);
        contentBox.appendChild(otHead);

        otFiltered.forEach(function (group) {
          const details = document.createElement("details");
          details.className = "card company-dept-details";
          if (companyOthersExpanded || Boolean(kw)) {
            details.open = true;
          }

          const summary = document.createElement("summary");
          summary.className = "company-dept-summary";
          const sName = document.createElement("span");
          sName.className = "company-dept-name";
          sName.textContent = group.dept;
          const sCnt = document.createElement("span");
          sCnt.className = "company-dept-count";
          sCnt.textContent = group.members.length + "人";
          summary.appendChild(sName);
          summary.appendChild(sCnt);
          details.appendChild(summary);

          const mList = document.createElement("div");
          mList.className = "company-member-list";
          group.members.forEach(function (m) {
            mList.appendChild(createCompanyMemberRow(group.dept, m, currentDeptOptions, drawContent));
          });
          details.appendChild(mList);
          contentBox.appendChild(details);
        });
      }
    }

    searchInput.addEventListener("input", function () {
      companyKeyword = searchInput.value;
      drawContent();
    });

    if (companyDirectoryCache) {
      drawContent();
    } else {
      ensureCompanyDirectory(drawContent);
      drawContent();
    }
  }

  /**
   * 渲染辖区协作联系人主视图（含“协作单位 / 公司通讯录 / 村委负责人”三子 Tab、标签横向筛选与一键复制）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs sub-tabs-3";
    [
      { key: "units", label: "协作单位" },
      { key: "company", label: "公司通讯录" },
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

    if (activeSubTab === "company") {
      renderCompanyDirectory(wrap);
      container.appendChild(wrap);
      return;
    }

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
  // 机动班报备仅读取联系人号码，姓名存在歧义时由用户手动确认。
  function getCrewPhoneLookup(scope, squadLabel) {
    const candidates = new Map();
    const add = function (contact) {
      const name = String(contact && contact.name || "").trim();
      const phone = String(contact && contact.phone || "").trim();
      if (!name || !phone) return;
      if (!candidates.has(name)) candidates.set(name, new Set());
      candidates.get(name).add(phone);
    };
    const data = App.getData ? App.getData() : {};
    (Array.isArray(data.contacts) ? data.contacts : []).filter(function (item) {
      return item && ["orgId", "projectId", "squadId"].every(key => !item[key] || item[key] === scope[key]);
    }).forEach(add);
    const normalize = value => String(value || "").trim().replace(/^路政\s*/, "").replace(/\s+/g, "");
    const label = normalize(squadLabel);
    if (label) {
      ensureCompanyDirectory();
      const groups = getMergedCompanyGroups(companyDirectoryCache);
      groups.luzheng.concat(groups.others).filter(group => normalize(group.dept) === label)
        .forEach(group => group.members.forEach(add));
    }
    return new Map([...candidates].filter(([, phones]) => phones.size === 1)
      .map(([name, phones]) => [name, phones.values().next().value]));
  }

  App.Modules.contacts = {
    render: render,
    getCrewPhoneLookup: getCrewPhoneLookup,
    getFabConfig: getFabConfig,
    openContactPicker: openContactPicker,
    loadTeamGroups: loadTeamGroups,
    saveTeamGroups: saveTeamGroups,
    extractContactAutoTags: extractContactAutoTags,
    formatContactCopyText: formatContactCopyText,
    CONTACT_TAG_RULES: CONTACT_TAG_RULES
  };
})(window);
