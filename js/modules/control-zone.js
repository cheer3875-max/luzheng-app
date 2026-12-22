(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const PERMIT_STATUSES = ["已许可", "待核查", "无证违规"];
  const CONTROL_STATUSES = ["常规关注", "重点盯防", "已整改"];
  const SIDE_OPTIONS = ["左侧", "右侧", "双侧"];

  let activeSubTab = "projects";
  let projectStatusFilter = "全部";
  let villageSearch = "";

  /**
   * 获取许可状态对应的语义颜色，突出“无证违规”与“待核查”。
   * @param {string} status - 许可状态
   * @returns {"success"|"warning"|"danger"|"neutral"} 徽章颜色
   */
  function getPermitTone(status) {
    if (status === "无证违规") {
      return "danger";
    }
    if (status === "待核查") {
      return "warning";
    }
    if (status === "已许可") {
      return "success";
    }
    return "neutral";
  }

  /**
   * 获取重点区域管控状态对应的语义颜色。
   * @param {string} status - 管控状态
   * @returns {"danger"|"primary"|"success"|"neutral"} 徽章颜色
   */
  function getControlTone(status) {
    if (status === "重点盯防") {
      return "danger";
    }
    if (status === "常规关注") {
      return "primary";
    }
    if (status === "已整改") {
      return "success";
    }
    return "neutral";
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

  // ==================== 子 Tab 1：施工项目 ====================

  /**
   * 打开施工项目新增/编辑弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原记录
   * @returns {void}
   */
  function openProjectModal(existing) {
    const isEdit = Boolean(existing);
    const form = document.createElement("div");

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：某燃气管道穿路施工";
    nameInput.value = isEdit ? existing.name || "" : "";

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K102+400 左侧建控区";
    stakeInput.value = isEdit ? existing.stake || "" : "";

    const rowContact = document.createElement("div");
    rowContact.className = "form-row-2";
    const contactInput = document.createElement("input");
    contactInput.type = "text";
    contactInput.className = "form-control";
    contactInput.placeholder = "施工负责人姓名";
    contactInput.value = isEdit ? existing.contactName || "" : "";

    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.className = "form-control";
    phoneInput.placeholder = "联系电话";
    phoneInput.value = isEdit ? existing.phone || "" : "";
    rowContact.appendChild(App.UI.createFormGroup("施工联系人", contactInput));
    rowContact.appendChild(App.UI.createFormGroup("联系电话", phoneInput));

    const rowPermit = document.createElement("div");
    rowPermit.className = "form-row-2";
    const permitSelect = document.createElement("select");
    permitSelect.className = "form-control";
    PERMIT_STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      permitSelect.appendChild(opt);
    });
    permitSelect.value = isEdit && existing.permitStatus ? existing.permitStatus : "待核查";

    const permitNoInput = document.createElement("input");
    permitNoInput.type = "text";
    permitNoInput.className = "form-control";
    permitNoInput.placeholder = "选填，如：路许字〔2026〕08号";
    permitNoInput.value = isEdit ? existing.permitNo || "" : "";
    rowPermit.appendChild(App.UI.createFormGroup("许可状态", permitSelect));
    rowPermit.appendChild(App.UI.createFormGroup("许可文号（选填）", permitNoInput));

    const rowDates = document.createElement("div");
    rowDates.className = "form-row-2";
    const startInput = document.createElement("input");
    startInput.type = "date";
    startInput.className = "form-control";
    startInput.value = isEdit ? existing.startDate || "" : "";

    const endInput = document.createElement("input");
    endInput.type = "date";
    endInput.className = "form-control";
    endInput.value = isEdit ? existing.endDate || "" : "";
    rowDates.appendChild(App.UI.createFormGroup("施工开始时间", startInput));
    rowDates.appendChild(App.UI.createFormGroup("施工结束时间", endInput));

    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "现场核查情况、安全围蔽或整改要求...";
    noteInput.value = isEdit ? existing.note || "" : "";

    form.appendChild(App.UI.createFormGroup("项目名称", nameInput, { required: true }));
    form.appendChild(App.UI.createFormGroup("桩号 / 位置", stakeInput));
    form.appendChild(rowContact);
    form.appendChild(rowPermit);
    form.appendChild(rowDates);
    form.appendChild(App.UI.createFormGroup("备注", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "新增施工项目";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑施工项目" : "新增施工项目",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      if (!name) {
        App.UI.showToast("请填写项目名称", "warning");
        nameInput.focus();
        return;
      }
      const data = App.getData();
      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("proj"),
        name: name,
        stake: stakeInput.value.trim(),
        contactName: contactInput.value.trim(),
        phone: phoneInput.value.trim(),
        permitStatus: permitSelect.value,
        permitNo: permitNoInput.value.trim(),
        startDate: startInput.value,
        endDate: endInput.value,
        note: noteInput.value.trim(),
        updatedAt: Date.now()
      };

      if (isEdit) {
        data.controlZone.projects = data.controlZone.projects.map(function (p) {
          return p.id === existing.id ? record : p;
        });
      } else {
        data.controlZone.projects.unshift(record);
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "施工项目已更新" : "施工项目已新增", "success");
    });
  }

  /**
   * 渲染“施工项目”子视图。
   * @param {HTMLElement} wrap - 容器节点
   * @returns {void}
   */
  function renderProjects(wrap) {
    const data = App.getData();
    const topCard = document.createElement("section");
    topCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "建控区施工项目（" + data.controlZone.projects.length + "）";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增项目";
    addBtn.addEventListener("click", function () {
      openProjectModal(null);
    });
    headRow.appendChild(title);
    headRow.appendChild(addBtn);
    topCard.appendChild(headRow);

    const chips = document.createElement("div");
    chips.className = "chip-scroll";
    ["全部"].concat(PERMIT_STATUSES).forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (projectStatusFilter === st ? " is-active" : "");
      btn.textContent = st;
      btn.addEventListener("click", function () {
        projectStatusFilter = st;
        App.renderCurrentTab();
      });
      chips.appendChild(btn);
    });
    topCard.appendChild(chips);
    wrap.appendChild(topCard);

    const list = data.controlZone.projects.filter(function (p) {
      return projectStatusFilter === "全部" || p.permitStatus === projectStatusFilter;
    });

    if (list.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          data.controlZone.projects.length === 0 ? "暂无建控区施工项目" : "当前许可状态下暂无项目",
          "点击“新增项目”登记建筑控制区内的涉路施工信息与许可状态。",
          "新增施工项目",
          function () {
            openProjectModal(null);
          }
        )
      );
      return;
    }

    list.forEach(function (item) {
      const card = document.createElement("article");
      card.className = "card";
      if (item.permitStatus === "无证违规") {
        card.style.borderLeftWidth = "4px";
        card.style.borderLeftColor = "var(--danger)";
      }

      const head = document.createElement("div");
      head.className = "card-header";
      const h3 = document.createElement("h3");
      h3.className = "card-title";
      h3.textContent = item.name;
      head.appendChild(h3);
      head.appendChild(App.UI.createBadge(item.permitStatus || "待核查", getPermitTone(item.permitStatus)));
      card.appendChild(head);

      const meta = document.createElement("div");
      meta.className = "card-meta";
      if (item.stake) {
        const s = document.createElement("span");
        s.textContent = "桩号/位置：" + item.stake;
        meta.appendChild(s);
      }
      if (item.permitNo) {
        const pno = document.createElement("span");
        pno.textContent = "许可文号：" + item.permitNo;
        meta.appendChild(pno);
      }
      if (item.contactName) {
        const c = document.createElement("span");
        c.textContent = "联系人：" + item.contactName;
        meta.appendChild(c);
      }
      if (item.startDate || item.endDate) {
        const d = document.createElement("span");
        d.textContent = "工期：" + (item.startDate || "未定") + " 至 " + (item.endDate || "未定");
        meta.appendChild(d);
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
        openProjectModal(item);
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("确认删除", "确定要删除施工项目“" + item.name + "”吗？", {
          confirmText: "删除",
          danger: true
        }).then(function (ok) {
          if (!ok) {
            return;
          }
          data.controlZone.projects = data.controlZone.projects.filter(function (x) {
            return x.id !== item.id;
          });
          App.commitData();
          App.UI.showToast("已删除施工项目", "info");
        });
      });
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);

      wrap.appendChild(card);
    });
  }

  // ==================== 子 Tab 2：村委负责人 ====================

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
   * 渲染“村委负责人”子视图。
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

  // ==================== 子 Tab 3：重点关注区域 ====================

  /**
   * 打开重点关注区域新增/编辑弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原记录
   * @returns {void}
   */
  function openFocusAreaModal(existing) {
    const isEdit = Boolean(existing);
    const data = App.getData();
    const form = document.createElement("div");

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：K130+200 - K131+000 某工业园段";
    nameInput.value = isEdit ? existing.name || "" : "";

    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const sideSelect = document.createElement("select");
    sideSelect.className = "form-control";
    SIDE_OPTIONS.forEach(function (s) {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      sideSelect.appendChild(opt);
    });
    sideSelect.value = isEdit && existing.side ? existing.side : SIDE_OPTIONS[0];

    const statusSelect = document.createElement("select");
    statusSelect.className = "form-control";
    CONTROL_STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit && existing.controlStatus ? existing.controlStatus : "重点盯防";

    row2.appendChild(App.UI.createFormGroup("侧别", sideSelect));
    row2.appendChild(App.UI.createFormGroup("管控状态", statusSelect));

    const riskInput = document.createElement("input");
    riskInput.type = "text";
    riskInput.className = "form-control";
    riskInput.placeholder = "自定义风险类型（如：违建抢建、非公路标志、堆放杂物）";
    riskInput.value = isEdit ? existing.riskType || "" : "";

    const riskGroup = App.UI.createFormGroup("风险类型", riskInput);
    if ((data.riskTypes || []).length > 0) {
      const tagRow = document.createElement("div");
      tagRow.className = "quick-tags-box";
      data.riskTypes.forEach(function (rt) {
        const tagBtn = document.createElement("button");
        tagBtn.type = "button";
        tagBtn.className = "quick-tag-btn";
        tagBtn.textContent = rt;
        tagBtn.addEventListener("click", function () {
          riskInput.value = rt;
        });
        tagRow.appendChild(tagBtn);
      });
      riskGroup.appendChild(tagRow);
    }

    const checklistInput = document.createElement("textarea");
    checklistInput.className = "form-control";
    checklistInput.placeholder = "每次巡查需重点核查的建筑红线、围挡或施工迹象...";
    checklistInput.value = isEdit ? existing.checklist || "" : "";

    const checkedInput = document.createElement("input");
    checkedInput.type = "datetime-local";
    checkedInput.className = "form-control";
    checkedInput.value =
      isEdit && existing.lastCheckedAt
        ? App.Utils.toDateTimeLocalValue(existing.lastCheckedAt)
        : App.Utils.toDateTimeLocalValue(new Date());

    const nowBtn = document.createElement("button");
    nowBtn.type = "button";
    nowBtn.className = "btn btn-sm btn-secondary";
    nowBtn.textContent = "设为当前时间";
    nowBtn.addEventListener("click", function () {
      checkedInput.value = App.Utils.toDateTimeLocalValue(new Date());
    });

    form.appendChild(App.UI.createFormGroup("区域名称 / 桩号范围", nameInput, { required: true }));
    form.appendChild(row2);
    form.appendChild(riskGroup);
    form.appendChild(App.UI.createFormGroup("核查要点", checklistInput));
    form.appendChild(App.UI.createFormGroup("最近核查时间", checkedInput, { rightEl: nowBtn }));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "新增关注区域";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑重点关注区域" : "新增重点关注区域",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      if (!name) {
        App.UI.showToast("请填写区域名称或桩号范围", "warning");
        nameInput.focus();
        return;
      }

      const riskType = riskInput.value.trim();
      // 记住用户手动输入过的风险类型，便于后续点选复用（初始为空）
      if (riskType && data.riskTypes.indexOf(riskType) === -1) {
        data.riskTypes.push(riskType);
      }

      const record = {
        id: isEdit ? existing.id : App.Utils.generateId("area"),
        name: name,
        side: sideSelect.value,
        riskType: riskType,
        checklist: checklistInput.value.trim(),
        controlStatus: statusSelect.value,
        lastCheckedAt: App.Utils.toSafeIsoString(checkedInput.value),
        updatedAt: Date.now()
      };

      if (isEdit) {
        data.controlZone.focusAreas = data.controlZone.focusAreas.map(function (a) {
          return a.id === existing.id ? record : a;
        });
      } else {
        data.controlZone.focusAreas.unshift(record);
      }

      App.commitData();
      close();
      App.UI.showToast(isEdit ? "重点区域已更新" : "重点区域已新增", "success");
    });
  }

  /**
   * 渲染“重点关注区域”子视图。
   * @param {HTMLElement} wrap - 容器节点
   * @returns {void}
   */
  function renderFocusAreas(wrap) {
    const data = App.getData();
    const topCard = document.createElement("section");
    topCard.className = "card";

    const headRow = document.createElement("div");
    headRow.className = "card-header";
    headRow.style.marginBottom = "0";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "重点关注区域（" + data.controlZone.focusAreas.length + "）";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增点位";
    addBtn.addEventListener("click", function () {
      openFocusAreaModal(null);
    });
    headRow.appendChild(title);
    headRow.appendChild(addBtn);
    topCard.appendChild(headRow);
    wrap.appendChild(topCard);

    if (data.controlZone.focusAreas.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          "暂无重点关注区域",
          "标记建控区高风险盯防点位、核查要点及最近核查时间，方便循环巡查打卡。",
          "新增关注区域",
          function () {
            openFocusAreaModal(null);
          }
        )
      );
      return;
    }

    data.controlZone.focusAreas.forEach(function (item) {
      const card = document.createElement("article");
      card.className = "card";
      if (item.controlStatus === "重点盯防") {
        card.style.borderLeftWidth = "4px";
        card.style.borderLeftColor = "var(--danger)";
      }

      const head = document.createElement("div");
      head.className = "card-header";
      const h3 = document.createElement("h3");
      h3.className = "card-title";
      h3.textContent = item.name;

      const badges = document.createElement("div");
      badges.className = "badge-row";
      badges.appendChild(App.UI.createBadge(item.controlStatus || "常规关注", getControlTone(item.controlStatus)));
      if (item.side) {
        badges.appendChild(App.UI.createBadge(item.side, "neutral"));
      }
      head.appendChild(h3);
      head.appendChild(badges);
      card.appendChild(head);

      const meta = document.createElement("div");
      meta.className = "card-meta";
      if (item.riskType) {
        const r = document.createElement("span");
        r.textContent = "风险类型：" + item.riskType;
        meta.appendChild(r);
      }
      const c = document.createElement("span");
      c.textContent = "最近核查：" + (item.lastCheckedAt ? App.Utils.formatDateTime(item.lastCheckedAt) : "未记录");
      meta.appendChild(c);
      card.appendChild(meta);

      if (item.checklist) {
        const note = document.createElement("p");
        note.className = "card-note";
        note.textContent = "核查要点：" + item.checklist;
        card.appendChild(note);
      }

      const actions = document.createElement("div");
      actions.className = "card-actions";

      const checkNowBtn = document.createElement("button");
      checkNowBtn.type = "button";
      checkNowBtn.className = "btn btn-sm btn-secondary";
      checkNowBtn.textContent = "打卡已核查";
      checkNowBtn.addEventListener("click", function () {
        item.lastCheckedAt = new Date().toISOString();
        item.updatedAt = Date.now();
        App.commitData();
        App.UI.showToast("已更新最近核查时间", "success");
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-outline";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", function () {
        openFocusAreaModal(item);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("确认删除", "确定要删除重点关注区域“" + item.name + "”吗？", {
          confirmText: "删除",
          danger: true
        }).then(function (ok) {
          if (!ok) {
            return;
          }
          data.controlZone.focusAreas = data.controlZone.focusAreas.filter(function (x) {
            return x.id !== item.id;
          });
          App.commitData();
          App.UI.showToast("已删除重点关注区域", "info");
        });
      });

      actions.appendChild(checkNowBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);

      wrap.appendChild(card);
    });
  }

  /**
   * 渲染建筑控制区主视图（包含 3 个子 Tab 切换）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs";
    [
      { key: "projects", label: "施工项目" },
      { key: "villages", label: "村委负责人" },
      { key: "focusAreas", label: "重点关注区域" }
    ].forEach(function (tab) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sub-tab-btn" + (activeSubTab === tab.key ? " is-active" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", function () {
        activeSubTab = tab.key;
        App.renderCurrentTab();
      });
      subTabs.appendChild(btn);
    });
    wrap.appendChild(subTabs);

    if (activeSubTab === "projects") {
      renderProjects(wrap);
    } else if (activeSubTab === "villages") {
      renderVillages(wrap);
    } else {
      renderFocusAreas(wrap);
    }

    container.appendChild(wrap);
  }

  App.Modules = App.Modules || {};
  App.Modules["control-zone"] = {
    render: render,
    renderProjects: renderProjects,
    renderVillages: renderVillages,
    renderFocusAreas: renderFocusAreas,
    openProjectModal: openProjectModal,
    openVillageModal: openVillageModal,
    openFocusAreaModal: openFocusAreaModal
  };
})(window);
