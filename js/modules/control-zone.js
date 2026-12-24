(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 建控区 4 大全类型隐患分类配置（与路面日常动态施工作业区分，聚焦红线外/桥下常态化台账）
  const CZ_CATEGORIES = [
    { key: "建构筑物/施工", hint: "房屋、铁皮棚、围墙、红线外动土、桥下空间等（路面日常占道施工请在「当班情况 → 施工与服务区」登记）" },
    { key: "广告/堆放/其他", hint: "非公路标志、横幅、砂石杂物堆放、焚烧隐患等" },
    { key: "管线/公用设施", hint: "电塔、燃气管道、通信光缆等" },
    { key: "重点区域/界桩", hint: "隔离栅易破损点、界桩缺失、村委对接重点段等" }
  ];

  const DIRECTIONS = ["上行", "下行", "两侧"];
  const CZ_STATUSES = ["正常监控", "待核查", "跟进整改", "已闭环", "已移交执法"];

  let activeCategory = "全部";
  let statusFilter = "全部";
  let sortMode = "updated"; // "updated" | "stake_asc" | "stake_desc"
  let searchKeyword = "";
  let villageSearch = "";

  /**
   * 兜底获取建控区动态巡查台账数组。
   * @returns {Array<object>} 台账记录数组
   */
  function getRecords() {
    const data = App.getData();
    if (!data.controlZone || typeof data.controlZone !== "object") {
      data.controlZone = { records: [], projects: [], villages: [], focusAreas: [] };
    }
    if (!Array.isArray(data.controlZone.records)) {
      data.controlZone.records = [];
    }
    return data.controlZone.records;
  }

  /**
   * 获取建控区记录状态对应的语义徽章颜色。
   * @param {string} status - 当前状态
   * @returns {"danger"|"warning"|"primary"|"success"|"neutral"} 颜色语义
   */
  function getStatusTone(status) {
    if (status === "跟进整改" || status === "已移交执法") {
      return "danger";
    }
    if (status === "待核查") {
      return "warning";
    }
    if (status === "正常监控") {
      return "primary";
    }
    if (status === "已闭环") {
      return "success";
    }
    return "neutral";
  }

  /**
   * 解析桩号/区间文本中的主桩号数值（如 K2684 -> 2684，K2610-K2612 -> 2610，K2612+500 -> 2612.5）。
   * 优先复用事件跟踪模块的 parseStakeValue，确保全站桩号解析一致。
   * @param {object | string} itemOrText - 记录对象或桩号文本
   * @returns {number | null} 桩号公里数值，无法解析返回 null
   */
  function parseStakeValue(itemOrText) {
    if (App.Modules && App.Modules.issues && typeof App.Modules.issues.parseStakeValue === "function") {
      if (typeof itemOrText === "string") {
        return App.Modules.issues.parseStakeValue(itemOrText);
      }
      if (itemOrText && typeof itemOrText === "object") {
        return App.Modules.issues.parseStakeValue({
          stake: itemOrText.stake,
          description: itemOrText.title,
          note: itemOrText.note
        });
      }
    }
    const raw =
      typeof itemOrText === "string"
        ? itemOrText
        : itemOrText && typeof itemOrText === "object"
          ? [itemOrText.stake, itemOrText.title].filter(Boolean).join(" ")
          : "";
    const kMatch = String(raw || "").match(/[kK]\s*(\d+(?:\.\d+)?)\s*(?:\+\s*(\d{1,4}))?/);
    if (kMatch) {
      const km = Number(kMatch[1]);
      const m = kMatch[2] ? Number(kMatch[2]) : 0;
      if (Number.isFinite(km)) {
        return km + (Number.isFinite(m) ? m / 1000 : 0);
      }
    }
    return null;
  }

  /**
   * 按指定排序模式对建控区记录排序（按更新时间 / 按桩号升序 / 按桩号降序）。
   * @param {Array<object>} list - 待排序数组
   * @param {"updated"|"stake_asc"|"stake_desc"} [mode="updated"] - 排序模式
   * @returns {Array<object>} 排序后的新数组
   */
  function sortRecords(list, mode) {
    const m = mode || "updated";
    return (list || []).slice().sort(function (a, b) {
      if (m === "stake_asc" || m === "stake_desc") {
        const sa = parseStakeValue(a);
        const sb = parseStakeValue(b);
        const aHas = sa !== null;
        const bHas = sb !== null;
        if (aHas && !bHas) {
          return -1;
        }
        if (!aHas && bHas) {
          return 1;
        }
        if (aHas && bHas && sa !== sb) {
          return m === "stake_asc" ? sa - sb : sb - sa;
        }
      }
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    });
  }

  /**
   * 创建可直接拨号的 tel: 链接按钮。
   * @param {string} phone - 原始电话号码
   * @param {string} [prefixLabel] - 按钮前缀说明
   * @returns {HTMLAnchorElement} 拨号按钮
   */
  function createCallLink(phone, prefixLabel) {
    const clean = App.Utils.sanitizePhone(phone);
    const a = document.createElement("a");
    a.className = "btn btn-sm btn-call";
    a.textContent = (prefixLabel ? prefixLabel + " " : "拨打 ") + phone;
    if (clean) {
      a.href = "tel:" + clean;
    } else {
      a.href = "javascript:void(0)";
      a.addEventListener("click", function (event) {
        event.preventDefault();
        App.UI.showToast("该号码不含有效数字，无法直接拨号", "warning");
      });
    }
    return a;
  }

  /**
   * 打开「关联已有联系人」二级选择弹窗（同时汇总协作联系人与村委负责人）。
   * @param {Function} onSelect - 选中回调，参数为 {id, name, phone, label}
   * @returns {void}
   */
  function openContactPickerModal(onSelect) {
    const data = App.getData();
    const candidates = [];

    (data.contacts || []).forEach(function (c) {
      if (!c) {
        return;
      }
      candidates.push({
        id: c.id || "",
        name: c.name || "",
        phone: c.phone || "",
        sub: [c.category, c.roleNote].filter(Boolean).join(" · "),
        search: [c.name, c.category, c.phone, c.roleNote, (c.tags || []).join(" ")].join(" ").toLowerCase()
      });
    });

    (data.controlZone && data.controlZone.villages ? data.controlZone.villages : []).forEach(function (v) {
      if (!v) {
        return;
      }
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
    searchInput.placeholder = "搜索联系人姓名、单位、桩号或电话...";
    body.appendChild(searchInput);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "关联已有联系人",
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
            candidates.length === 0 ? "联系人模块暂无记录" : "未找到匹配的联系人",
            "可直接关闭弹窗并在表单中手动填写权属/联系人信息。"
          )
        );
        return;
      }

      matched.forEach(function (item) {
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
          onSelect(item);
          close();
        });
        listBox.appendChild(btn);
      });
    }

    searchInput.addEventListener("input", renderCandidates);
    renderCandidates();
  }

  // ==================== 统一建控区动态巡查台账表单与视图 ====================

  /**
   * 打开统一精简的「新增/编辑建控区记录」弹窗；新增时默认选中当前子分类。
   * @param {object | null} [existing=null] - 编辑时传入原记录，新增传 null
   * @returns {void}
   */
  function openRecordModal(existing) {
    const isEdit = Boolean(existing);
    const defaultCategory = isEdit
      ? existing.category || CZ_CATEGORIES[0].key
      : activeCategory !== "全部"
        ? activeCategory
        : CZ_CATEGORIES[0].key;

    const form = document.createElement("div");

    // 1. 所属分类（4选1）
    const categorySelect = document.createElement("select");
    categorySelect.className = "form-control";
    CZ_CATEGORIES.forEach(function (cat) {
      const opt = document.createElement("option");
      opt.value = cat.key;
      opt.textContent = cat.key + "（" + cat.hint + "）";
      categorySelect.appendChild(opt);
    });
    categorySelect.value = defaultCategory;

    // 2. 桩号/区间（必填）
    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "例如：K2684 或 K2610-K2612";
    stakeInput.value = isEdit ? existing.stake || "" : "";

    // 3. 方向/侧别（单选标签：上行 / 下行 / 两侧）
    let selectedDirection = isEdit && DIRECTIONS.indexOf(existing.direction) !== -1 ? existing.direction : "上行";
    const dirBox = document.createElement("div");
    dirBox.className = "cz-dir-switch";
    function renderDirButtons() {
      dirBox.textContent = "";
      DIRECTIONS.forEach(function (dir) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-dir-btn" + (selectedDirection === dir ? " is-active" : "");
        btn.textContent = dir;
        btn.addEventListener("click", function () {
          selectedDirection = dir;
          renderDirButtons();
        });
        dirBox.appendChild(btn);
      });
    }
    renderDirButtons();

    // 4. 具体名称/类型
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "如：K2684电塔、铁皮棚、编织网破损、非公路标志";
    titleInput.value = isEdit ? existing.title || "" : "";

    // 5. 距隔离栅距离（约，单位 m）+ 当前状态
    const rowDistStatus = document.createElement("div");
    rowDistStatus.className = "form-row-2";

    const distInput = document.createElement("input");
    distInput.type = "text";
    distInput.className = "form-control";
    distInput.placeholder = "选填，如 15 或 约20";
    distInput.value = isEdit ? existing.distanceMeters || "" : "";

    const statusSelect = document.createElement("select");
    statusSelect.className = "form-control";
    CZ_STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit && CZ_STATUSES.indexOf(existing.status) !== -1 ? existing.status : "正常监控";

    rowDistStatus.appendChild(App.UI.createFormGroup("距隔离栅距离（约 / m）", distInput));
    rowDistStatus.appendChild(App.UI.createFormGroup("当前状态", statusSelect));

    // 6. 权属/联系人（手动填写或一键关联联系人模块已有记录）
    let linkedContactId = isEdit ? existing.contactId || "" : "";
    const contactRow = document.createElement("div");
    contactRow.className = "form-row-2";

    const contactNameInput = document.createElement("input");
    contactNameInput.type = "text";
    contactNameInput.className = "form-control";
    contactNameInput.placeholder = "权属单位或联系人姓名";
    contactNameInput.value = isEdit ? existing.contactName || "" : "";
    contactNameInput.addEventListener("input", function () {
      linkedContactId = "";
    });

    const contactPhoneInput = document.createElement("input");
    contactPhoneInput.type = "tel";
    contactPhoneInput.className = "form-control";
    contactPhoneInput.placeholder = "联系电话（选填）";
    contactPhoneInput.value = isEdit ? existing.contactPhone || "" : "";

    contactRow.appendChild(contactNameInput);
    contactRow.appendChild(contactPhoneInput);

    const pickContactBtn = document.createElement("button");
    pickContactBtn.type = "button";
    pickContactBtn.className = "btn btn-sm btn-secondary";
    pickContactBtn.textContent = "关联已有联系人";
    pickContactBtn.addEventListener("click", function () {
      openContactPickerModal(function (picked) {
        linkedContactId = picked.id || "";
        contactNameInput.value = picked.name || "";
        contactPhoneInput.value = picked.phone || "";
        App.UI.showToast("已关联联系人：" + picked.name, "success");
      });
    });

    // 7. 备注 & 现场照片（接入现有 IndexedDB 图片存储）
    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "现场情况、隐患变化、沟通记录或复查要点...";
    noteInput.value = isEdit ? existing.note || "" : "";

    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existing.imageIds : [],
      label: "现场照片（选填，最多 6 张）"
    });

    form.appendChild(App.UI.createFormGroup("所属分类", categorySelect, { required: true }));
    form.appendChild(App.UI.createFormGroup("桩号 / 区间", stakeInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("方向 / 侧别", dirBox));
    form.appendChild(App.UI.createFormGroup("具体名称 / 类型", titleInput));
    form.appendChild(rowDistStatus);
    form.appendChild(App.UI.createFormGroup("权属 / 联系人（选填）", contactRow, { rightEl: pickContactBtn }));
    form.appendChild(App.UI.createFormGroup("备注", noteInput));
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存记录";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑建控区记录" : "新增建控区记录",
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
      const stake = stakeInput.value.trim();
      if (!stake) {
        App.UI.showToast("请填写桩号或区间（如 K2684）", "warning");
        stakeInput.focus();
        return;
      }

      const now = Date.now();
      const today = App.Utils.formatDateOnly(new Date());
      const records = getRecords();
      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("cz"),
        category: categorySelect.value || CZ_CATEGORIES[0].key,
        stake: stake,
        direction: selectedDirection,
        title: titleInput.value.trim(),
        distanceMeters: distInput.value.trim(),
        contactId: linkedContactId,
        contactName: contactNameInput.value.trim(),
        contactPhone: contactPhoneInput.value.trim(),
        status: statusSelect.value || "正常监控",
        note: noteInput.value.trim(),
        imageIds: imagePicker.getImageIds(),
        lastReviewedAt: isEdit ? existing.lastReviewedAt || today : today,
        createdAt: isEdit ? existing.createdAt || now : now,
        updatedAt: now
      };

      const data = App.getData();
      if (isEdit) {
        data.controlZone.records = records.map(function (r) {
          return r.id === existing.id ? record : r;
        });
      } else {
        data.controlZone.records.unshift(record);
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(isEdit ? "建控区记录已更新" : "建控区记录已新增", "success");
    });

    if (!isEdit) {
      global.requestAnimationFrame(function () {
        stakeInput.focus();
      });
    }
  }

  /**
   * 渲染建控区全类型动态巡查台账主视图（嵌入于「固定工作」Tab 下的「建控区台账」子 Tab）。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function renderLedger(wrap) {
    const records = getRecords();
    const today = App.Utils.formatDateOnly(new Date());

    // 1. 顶部 4 大子分类标签卡片（全部 + 4 类，实时显示条数）
    const catCard = document.createElement("section");
    catCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "建控区动态巡查台账（" + records.length + "）";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增记录";
    addBtn.addEventListener("click", function () {
      openRecordModal(null);
    });
    headRow.appendChild(title);
    headRow.appendChild(addBtn);
    catCard.appendChild(headRow);

    const catGrid = document.createElement("div");
    catGrid.className = "cz-cat-grid";

    const allCats = [{ key: "全部", hint: "全部建控区动态台账" }].concat(CZ_CATEGORIES);
    allCats.forEach(function (cat) {
      const count =
        cat.key === "全部"
          ? records.length
          : records.filter(function (r) {
              return r && r.category === cat.key;
            }).length;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "cz-cat-btn" +
        (cat.key === "全部" ? " is-all" : "") +
        (activeCategory === cat.key ? " is-active" : "");
      btn.textContent = cat.key + "（" + count + "）";
      btn.addEventListener("click", function () {
        if (activeCategory !== cat.key) {
          activeCategory = cat.key;
          App.renderCurrentTab();
        }
      });
      catGrid.appendChild(btn);
    });
    catCard.appendChild(catGrid);

    // 若选中具体子分类，显示该分类包含范围小提示
    if (activeCategory !== "全部") {
      const matchedCat = CZ_CATEGORIES.find(function (c) {
        return c.key === activeCategory;
      });
      if (matchedCat) {
        const hintEl = document.createElement("div");
        hintEl.className = "text-muted";
        hintEl.style.marginTop = "8px";
        hintEl.textContent = "范围：" + matchedCat.hint;
        catCard.appendChild(hintEl);
      }
    }
    wrap.appendChild(catCard);

    // 2. 搜索、按桩号排序与状态筛选卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索桩号/区间、名称/类型、权属/联系人或备注...";
    searchInput.value = searchKeyword;
    searchInput.style.marginBottom = "10px";
    filterCard.appendChild(searchInput);

    const sortLabel = document.createElement("div");
    sortLabel.className = "text-muted";
    sortLabel.style.marginBottom = "6px";
    sortLabel.textContent = "排序方式（按桩号排序方便沿线逐点复查）";
    filterCard.appendChild(sortLabel);

    const sortChips = document.createElement("div");
    sortChips.className = "chip-scroll-x";
    sortChips.style.marginBottom = "10px";
    [
      { key: "updated", label: "按更新时间" },
      { key: "stake_asc", label: "按桩号升序 ↑" },
      { key: "stake_desc", label: "按桩号降序 ↓" }
    ].forEach(function (opt) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (sortMode === opt.key ? " is-active" : "");
      btn.textContent = opt.label;
      btn.addEventListener("click", function () {
        if (sortMode !== opt.key) {
          sortMode = opt.key;
          App.renderCurrentTab();
        }
      });
      sortChips.appendChild(btn);
    });
    filterCard.appendChild(sortChips);

    const statusLabel = document.createElement("div");
    statusLabel.className = "text-muted";
    statusLabel.style.marginBottom = "6px";
    statusLabel.textContent = "按状态筛选";
    filterCard.appendChild(statusLabel);

    const statusChips = document.createElement("div");
    statusChips.className = "chip-scroll-x";
    ["全部"].concat(CZ_STATUSES).forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (statusFilter === st ? " is-active" : "");
      btn.textContent = st;
      btn.addEventListener("click", function () {
        statusFilter = st;
        App.renderCurrentTab();
      });
      statusChips.appendChild(btn);
    });
    filterCard.appendChild(statusChips);
    wrap.appendChild(filterCard);

    // 3. 动态巡查台账列表区
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const kw = searchKeyword.trim().toLowerCase();
      const filtered = sortRecords(
        records.filter(function (item) {
          if (!item) {
            return false;
          }
          if (activeCategory !== "全部" && item.category !== activeCategory) {
            return false;
          }
          if (statusFilter !== "全部" && item.status !== statusFilter) {
            return false;
          }
          if (!kw) {
            return true;
          }
          return [
            item.category,
            item.stake,
            item.direction,
            item.title,
            item.contactName,
            item.contactPhone,
            item.note
          ]
            .join(" ")
            .toLowerCase()
            .indexOf(kw) !== -1;
        }),
        sortMode
      );

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            records.length === 0 ? "暂无建控区巡查记录" : "当前筛选条件下暂无记录",
            records.length === 0
              ? "点击右下角“+”登记建构筑物/施工、广告/堆放、管线/公用设施或重点区域/界桩隐患点位。"
              : "可切换上方分类、状态或清空搜索关键词。",
            records.length === 0 ? "新增建控区记录" : "",
            function () {
              openRecordModal(null);
            }
          )
        );
        return;
      }

      const fragment = document.createDocumentFragment();
      filtered.forEach(function (item) {
        const card = document.createElement("article");
        card.className = "card";
        if (item.status === "跟进整改" || item.status === "已移交执法") {
          card.style.borderLeftWidth = "4px";
          card.style.borderLeftColor = "var(--danger)";
        } else if (item.status === "待核查") {
          card.style.borderLeftWidth = "4px";
          card.style.borderLeftColor = "var(--warning)";
        }

        const head = document.createElement("div");
        head.className = "card-header";
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = item.stake + (item.title ? " · " + item.title : "");

        const badges = document.createElement("div");
        badges.className = "badge-row";
        badges.appendChild(App.UI.createBadge(item.status || "正常监控", getStatusTone(item.status)));
        head.appendChild(h3);
        head.appendChild(badges);
        card.appendChild(head);

        const subBadges = document.createElement("div");
        subBadges.className = "badge-row";
        subBadges.style.marginBottom = "6px";
        subBadges.appendChild(App.UI.createBadge(item.category, "primary"));
        if (item.direction) {
          subBadges.appendChild(App.UI.createBadge(item.direction, "neutral"));
        }
        if (item.lastReviewedAt === today) {
          subBadges.appendChild(App.UI.createBadge("今日已复查", "success"));
        }
        card.appendChild(subBadges);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        if (item.distanceMeters) {
          const dSpan = document.createElement("span");
          const suffix = /m|米/i.test(item.distanceMeters) ? "" : " m";
          dSpan.textContent = "距隔离栅约：" + item.distanceMeters + suffix;
          meta.appendChild(dSpan);
        }
        if (item.contactName) {
          const cSpan = document.createElement("span");
          cSpan.textContent = "权属/联系人：" + item.contactName;
          meta.appendChild(cSpan);
        }
        const revSpan = document.createElement("span");
        revSpan.textContent = "最近巡查：" + (item.lastReviewedAt || "未记录");
        meta.appendChild(revSpan);
        card.appendChild(meta);

        if (item.note) {
          const note = document.createElement("p");
          note.className = "card-note";
          note.textContent = "备注：" + item.note;
          card.appendChild(note);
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

        // 快捷「已复查」按钮：一键更新最近巡查日期为今天，无需点开编辑弹窗
        const reviewedBtn = document.createElement("button");
        reviewedBtn.type = "button";
        reviewedBtn.className = "btn btn-sm btn-primary";
        reviewedBtn.textContent = item.lastReviewedAt === today ? "今日已复查 ✓" : "已复查";
        reviewedBtn.addEventListener("click", function () {
          item.lastReviewedAt = App.Utils.formatDateOnly(new Date());
          item.updatedAt = Date.now();
          App.commitData();
          App.UI.showToast("已更新最近巡查日期为今天（" + item.lastReviewedAt + "）", "success");
        });
        actions.appendChild(reviewedBtn);

        // 一键转为「事件跟踪」记录持续盯办（打开预填好的事件弹窗，确认即可入账）
        const toIssueBtn = document.createElement("button");
        toIssueBtn.type = "button";
        toIssueBtn.className = "btn btn-sm btn-secondary";
        toIssueBtn.textContent = "转事件跟踪";
        toIssueBtn.addEventListener("click", function () {
          if (!App.Modules || !App.Modules.issues || typeof App.Modules.issues.openIssueModal !== "function") {
            App.UI.showToast("事件跟踪模块暂不可用", "error");
            return;
          }
          const descParts = [
            item.stake || "",
            item.direction && item.direction !== "两侧" ? item.direction : item.direction ? "两侧" : "",
            item.title || item.category || "建控区隐患"
          ].filter(Boolean);
          if (item.distanceMeters) {
            const suf = /m|米/i.test(item.distanceMeters) ? "" : "m";
            descParts.push("（距隔离栅约" + item.distanceMeters + suf + "）");
          }
          const noteParts = ["来源：建控区台账（" + (item.category || "建控区") + "）"];
          if (item.contactName) {
            noteParts.push("权属/联系人：" + item.contactName + (item.contactPhone ? " " + item.contactPhone : ""));
          }
          if (item.note) {
            noteParts.push(item.note);
          }
          const preTypes = [];
          if (item.category === "建构筑物/施工") {
            preTypes.push("涉路施工");
          } else if (item.category === "重点区域/界桩") {
            preTypes.push("路产设施");
          }
          App.Modules.issues.openIssueModal(null, {
            description: descParts.join(" "),
            stake: item.stake || "",
            source: "现场巡查",
            note: noteParts.join("；"),
            eventTypes: preTypes
          });
        });
        actions.appendChild(toIssueBtn);

        if (item.contactPhone) {
          actions.appendChild(createCallLink(item.contactPhone, "拨打"));
        }

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openRecordModal(item);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除建控区记录“" + item.stake + (item.title ? " " + item.title : "") + "”吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) {
              return;
            }
            const data = App.getData();
            data.controlZone.records = getRecords().filter(function (x) {
              return x.id !== item.id;
            });
            if (App.ImageStore && Array.isArray(item.imageIds) && item.imageIds.length > 0) {
              App.ImageStore.deleteImages(item.imageIds);
            }
            App.commitData();
            App.UI.showToast("已删除建控区记录", "info");
          });
        });

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);

        fragment.appendChild(card);
      });
      listBox.appendChild(fragment);
    }

    searchInput.addEventListener("input", function () {
      searchKeyword = searchInput.value;
      renderList();
    });
    renderList();
  }

  // ==================== 保留：村委负责人（供「联系人」模块子 Tab 复用） ====================

  /**
   * 打开村委负责人新增/编辑弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原记录
   * @returns {void}
   */
  function openVillageModal(existing) {
    const isEdit = Boolean(existing);
    const form = document.createElement("div");

    const villageInput = document.createElement("input");
    villageInput.type = "text";
    villageInput.className = "form-control";
    villageInput.placeholder = "如：XX镇XX村委会";
    villageInput.value = isEdit ? existing.villageName || "" : "";

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K110+000 - K115+500";
    stakeInput.value = isEdit ? existing.stakeRange || "" : "";

    const rowLeader = document.createElement("div");
    rowLeader.className = "form-row-2";
    const leaderInput = document.createElement("input");
    leaderInput.type = "text";
    leaderInput.className = "form-control";
    leaderInput.placeholder = "姓名";
    leaderInput.value = isEdit ? existing.leaderName || "" : "";

    const roleInput = document.createElement("input");
    roleInput.type = "text";
    roleInput.className = "form-control";
    roleInput.placeholder = "如：村书记 / 治保主任";
    roleInput.value = isEdit ? existing.role || "" : "";
    rowLeader.appendChild(App.UI.createFormGroup("负责人姓名", leaderInput, { required: true }));
    rowLeader.appendChild(App.UI.createFormGroup("职务", roleInput));

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.className = "form-control";
    phoneInput.placeholder = "手机或座机号码";
    phoneInput.value = isEdit ? existing.phone || "" : "";

    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "属地协同说明、常办事项等...";
    noteInput.value = isEdit ? existing.note || "" : "";

    form.appendChild(App.UI.createFormGroup("镇 / 村委会名称", villageInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("对应桩号区间", stakeInput));
    form.appendChild(rowLeader);
    form.appendChild(App.UI.createFormGroup("联系电话", phoneInput));
    form.appendChild(App.UI.createFormGroup("备注", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "新增负责人";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑村委负责人" : "新增村委负责人",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const villageName = villageInput.value.trim();
      const leaderName = leaderInput.value.trim();
      if (!villageName) {
        App.UI.showToast("请填写镇/村委会名称", "warning");
        villageInput.focus();
        return;
      }
      if (!leaderName) {
        App.UI.showToast("请填写负责人姓名", "warning");
        leaderInput.focus();
        return;
      }
      const data = App.getData();
      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("vil"),
        villageName: villageName,
        stakeRange: stakeInput.value.trim(),
        leaderName: leaderName,
        role: roleInput.value.trim(),
        phone: phoneInput.value.trim(),
        note: noteInput.value.trim(),
        updatedAt: Date.now()
      };

      if (isEdit) {
        data.controlZone.villages = data.controlZone.villages.map(function (v) {
          return v.id === existing.id ? record : v;
        });
      } else {
        data.controlZone.villages.unshift(record);
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "村委负责人已更新" : "村委负责人已新增", "success");
    });
  }

  /**
   * 渲染“村委负责人”子视图（供「联系人」模块调用）。
   * @param {HTMLElement} wrap - 容器节点
   * @returns {void}
   */
  function renderVillages(wrap) {
    const data = App.getData();
    const topCard = document.createElement("section");
    topCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "沿线村委负责人（" + data.controlZone.villages.length + "）";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增联系人";
    addBtn.addEventListener("click", function () {
      openVillageModal(null);
    });
    headRow.appendChild(title);
    headRow.appendChild(addBtn);
    topCard.appendChild(headRow);

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索镇/村委会、桩号区间、姓名或电话...";
    searchInput.value = villageSearch;
    topCard.appendChild(searchInput);
    wrap.appendChild(topCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const kw = villageSearch.trim().toLowerCase();
      const list = data.controlZone.villages.filter(function (v) {
        if (!kw) {
          return true;
        }
        return [v.villageName, v.stakeRange, v.leaderName, v.role, v.phone, v.note]
          .join(" ")
          .toLowerCase()
          .indexOf(kw) !== -1;
      });

      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            data.controlZone.villages.length === 0 ? "暂无村委负责人记录" : "未找到匹配的村委负责人",
            data.controlZone.villages.length === 0
              ? "登记沿线镇、村委协同联系人与桩号区间，遇涉路违建可一键拨号联动。"
              : "可尝试更换搜索关键词。",
            data.controlZone.villages.length === 0 ? "新增村委负责人" : "",
            function () {
              openVillageModal(null);
            }
          )
        );
        return;
      }

      list.forEach(function (item) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = item.villageName;
        head.appendChild(h3);
        if (item.role) {
          head.appendChild(App.UI.createBadge(item.role, "primary"));
        }
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const leaderEl = document.createElement("span");
        leaderEl.textContent = "负责人：" + item.leaderName;
        meta.appendChild(leaderEl);
        if (item.stakeRange) {
          const stakeEl = document.createElement("span");
          stakeEl.textContent = "对应桩号：" + item.stakeRange;
          meta.appendChild(stakeEl);
        }
        card.appendChild(meta);

        if (item.note) {
          const note = document.createElement("p");
          note.className = "card-note";
          note.textContent = "备注：" + item.note;
          card.appendChild(note);
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";
        if (item.phone) {
          actions.appendChild(createCallLink(item.phone, "拨打"));
        }
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openVillageModal(item);
        });
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除“" + item.villageName + " - " + item.leaderName + "”吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) {
              return;
            }
            data.controlZone.villages = data.controlZone.villages.filter(function (x) {
              return x.id !== item.id;
            });
            App.commitData();
            App.UI.showToast("已删除村委负责人", "info");
          });
        });
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);

        listBox.appendChild(card);
      });
    }

    searchInput.addEventListener("input", function () {
      villageSearch = searchInput.value;
      renderList();
    });
    renderList();
  }

  /**
   * 兼容独立渲染入口。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";
    renderLedger(wrap);
    container.appendChild(wrap);
  }

  App.Modules = App.Modules || {};
  App.Modules["control-zone"] = {
    render: render,
    renderLedger: renderLedger,
    renderProjects: renderLedger,
    renderFocusAreas: renderLedger,
    renderVillages: renderVillages,
    openRecordModal: openRecordModal,
    openProjectModal: openRecordModal,
    openFocusAreaModal: openRecordModal,
    openVillageModal: openVillageModal,
    parseStakeValue: parseStakeValue,
    sortRecords: sortRecords,
    CZ_CATEGORIES: CZ_CATEGORIES,
    CZ_STATUSES: CZ_STATUSES
  };
})(window);
