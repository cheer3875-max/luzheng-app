(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  let statusFilter = "all"; // "all" | "unchecked" | "checked" | "hazard"
  let sortMode = "unchecked_first"; // "unchecked_first" | "stake_asc" | "stake_desc"
  let searchKeyword = "";

  /**
   * 兜底并获取桥下空间月度台账数组。
   * @returns {Array<object>} 桥下空间点位数组
   */
  function getSites() {
    const data = App.getData ? App.getData() : null;
    if (!data) return [];
    if (!Array.isArray(data.underBridgeSites)) {
      data.underBridgeSites = [];
    }
    return data.underBridgeSites;
  }

  /**
   * 获取当前自然月标识（YYYY-MM），跨月自动重置本月待查状态而不丢失历史巡查日期。
   * @returns {string} 当前月份字符串
   */
  function getCurrentMonthKey() {
    return App.Utils && typeof App.Utils.getCurrentMonthKey === "function"
      ? App.Utils.getCurrentMonthKey(new Date())
      : App.Utils.formatDateOnly(new Date()).slice(0, 7);
  }

  /**
   * 判断点位在本自然月是否已完成巡查。
   * @param {object} site - 桥下空间对象
   * @param {string} monthKey - 当前月份 YYYY-MM
   * @returns {boolean} 是否本月已查
   */
  function isCheckedThisMonth(site, monthKey) {
    if (!site) return false;
    if (site.lastCheckedMonth === monthKey) return true;
    return typeof site.lastCheckedAt === "string" && site.lastCheckedAt.slice(0, 7) === monthKey;
  }

  /**
   * 解析桩号主数值用于沿线排序。
   * @param {string} raw - 桩号字符串
   * @returns {number | null} 公里数值或 null
   */
  function parseStakeNum(raw) {
    return App.Utils && typeof App.Utils.parseExactStake === "function" ? App.Utils.parseExactStake(raw) : null;
  }

  /**
   * 联动当班统计「检查桥涵（次）」与「清理桥下杂物」，同班同点位防连点重复计数。
   * @param {object} site - 桥下空间对象
   * @param {number} checkDelta - 检查桥涵增量
   * @param {number} debrisDelta - 清理桥下杂物增量
   * @returns {{checkAdded: number, debrisAdded: number}} 实际联动增量
   */
  function syncBridgeStatsToShift(site, checkDelta, debrisDelta) {
    const sm = App.Modules && App.Modules["shift-stats"];
    if (!sm || typeof sm.getCurrentShiftContext !== "function" || typeof sm.adjustBridgeStats !== "function") {
      return { checkAdded: 0, debrisAdded: 0 };
    }
    const ctx = sm.getCurrentShiftContext();
    const token = ctx.date + "_" + ctx.shiftKey;
    if (!Array.isArray(site.countedShiftTokens)) {
      site.countedShiftTokens = [];
    }
    let chkAdd = 0;
    if (checkDelta > 0 && site.countedShiftTokens.indexOf(token) === -1) {
      site.countedShiftTokens.push(token);
      chkAdd = checkDelta;
    }
    const debAdd = debrisDelta > 0 ? debrisDelta : 0;
    if (chkAdd > 0 || debAdd > 0) {
      sm.adjustBridgeStats(ctx.date, ctx.shiftKey, chkAdd, debAdd);
    }
    return { checkAdded: chkAdd, debrisAdded: debAdd };
  }

  /**
   * 复用 contacts 模块公共选人弹窗（同时支持选协作联系人与村委负责人）。
   * @param {Function} onPick - 回调 ({name, phone})
   * @returns {void}
   */
  function openContactPicker(onPick) {
    if (App.Modules && App.Modules.contacts && typeof App.Modules.contacts.openContactPicker === "function") {
      App.Modules.contacts.openContactPicker(onPick);
    }
  }

  /**
   * 打开「新增 / 编辑桥下空间点位」弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原对象
   * @returns {void}
   */
  function openSiteModal(existing) {
    const isEdit = Boolean(existing);
    const form = document.createElement("div");

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：大旺特大桥桥下空间、马头塘大桥";
    nameInput.value = isEdit ? existing.name || "" : "";

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K2694+500";
    stakeInput.value = isEdit ? existing.stake || "" : "";

    const row1 = document.createElement("div");
    row1.className = "form-row-2";
    row1.appendChild(App.UI.createFormGroup("桥梁 / 桥下空间名称", nameInput, { required: true }));
    row1.appendChild(App.UI.createFormGroup("对应桩号", stakeInput, { required: true }));
    form.appendChild(row1);

    const accessInput = document.createElement("input");
    accessInput.type = "text";
    accessInput.className = "form-control";
    accessInput.placeholder = "选填，如：大旺出口下高速左转村道 300m 进入";
    accessInput.value = isEdit ? existing.accessNote || "" : "";
    form.appendChild(App.UI.createFormGroup("桥下进入路线说明（选填）", accessInput));

    const contactRow = document.createElement("div");
    contactRow.className = "form-row-2";
    const contactNameIn = document.createElement("input");
    contactNameIn.type = "text";
    contactNameIn.className = "form-control";
    contactNameIn.placeholder = "如：XX村委陈书记";
    contactNameIn.value = isEdit ? existing.contactName || "" : "";

    const contactPhoneIn = document.createElement("input");
    contactPhoneIn.type = "tel";
    contactPhoneIn.className = "form-control";
    contactPhoneIn.placeholder = "选填联系电话";
    contactPhoneIn.value = isEdit ? existing.contactPhone || "" : "";

    contactRow.appendChild(App.UI.createFormGroup("责任村委 / 联系人（选填）", contactNameIn));
    contactRow.appendChild(App.UI.createFormGroup("联系电话（选填）", contactPhoneIn));
    form.appendChild(contactRow);

    const pickContactBtn = document.createElement("button");
    pickContactBtn.type = "button";
    pickContactBtn.className = "btn btn-sm btn-outline";
    pickContactBtn.style.marginBottom = "10px";
    pickContactBtn.textContent = "从通讯录选择村委/联系人";
    pickContactBtn.addEventListener("click", function () {
      openContactPicker(function (picked) {
        contactNameIn.value = picked.name || contactNameIn.value;
        contactPhoneIn.value = picked.phone || contactPhoneIn.value;
      });
    });
    form.appendChild(pickContactBtn);

    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.rows = 2;
    noteInput.placeholder = "选填，如：历史上易堆放建筑垃圾、需留意桥墩周边围挡";
    noteInput.value = isEdit ? existing.note || "" : "";
    form.appendChild(App.UI.createFormGroup("重点关注提示 / 备注（选填）", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存桥下点位";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑桥下空间点位" : "新增桥下空间点位",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      const stake = stakeInput.value.trim().toUpperCase();
      if (!name) {
        App.UI.showToast("请填写桥梁或桥下空间名称", "warning");
        nameInput.focus();
        return;
      }
      if (!stake) {
        App.UI.showToast("请填写对应桩号", "warning");
        stakeInput.focus();
        return;
      }
      const now = Date.now();
      if (isEdit) {
        existing.name = name;
        existing.stake = stake;
        existing.accessNote = accessInput.value.trim();
        existing.contactName = contactNameIn.value.trim();
        existing.contactPhone = contactPhoneIn.value.trim();
        existing.note = noteInput.value.trim();
        existing.updatedAt = now;
      } else {
        getSites().unshift({
          id: App.Utils.generateId("ub"),
          name: name,
          stake: stake,
          accessNote: accessInput.value.trim(),
          contactName: contactNameIn.value.trim(),
          contactPhone: contactPhoneIn.value.trim(),
          note: noteInput.value.trim(),
          status: "正常",
          hazardDesc: "",
          lastCheckedMonth: "",
          lastCheckedAt: "",
          countedShiftTokens: [],
          imageIds: [],
          createdAt: now,
          updatedAt: now
        });
      }
      App.commitData();
      close();
      App.UI.showToast(isEdit ? "桥下空间点位已更新" : "已添加桥下空间点位", "success");
    });

    global.requestAnimationFrame(function () {
      if (!nameInput.value) nameInput.focus();
    });
  }

  /**
   * 现场一键打卡「本月无异常 ✓」并自动联动当班「检查桥涵 +1」。
   * @param {object} site - 桥下空间点位
   * @returns {void}
   */
  function markSiteNormal(site) {
    const today = App.Utils.formatDateOnly(new Date());
    const monthKey = getCurrentMonthKey();
    site.lastCheckedMonth = monthKey;
    site.lastCheckedAt = today;
    site.status = "正常";
    site.hazardDesc = "";
    site.updatedAt = Date.now();

    const syncRes = syncBridgeStatsToShift(site, 1, 0);
    App.commitData();
    App.UI.showToast(
      syncRes.checkAdded > 0
        ? "已打卡本月无异常，当班「检查桥涵」自动 +1 次"
        : "已更新本月无异常巡查日期（" + today + "）",
      "success"
    );
  }

  /**
   * 弹出「发现桥下隐患」登记框，默认勾选同步转入「事件跟踪」。
   * @param {object} site - 桥下空间点位
   * @returns {void}
   */
  function openHazardModal(site) {
    const form = document.createElement("div");

    const banner = document.createElement("div");
    banner.className = "card-note";
    banner.style.marginTop = "0";
    banner.style.marginBottom = "10px";
    banner.textContent = "点位：" + site.stake + " · " + site.name;
    form.appendChild(banner);

    const descIn = document.createElement("textarea");
    descIn.className = "form-control";
    descIn.rows = 3;
    descIn.placeholder = "填写发现的桥下隐患（如：堆放废旧模板易燃物、违建铁皮棚、社会车辆占道停放、桥墩防护受损）...";
    descIn.value = site.hazardDesc || "";

    const hazardTagBox = document.createElement("div");
    hazardTagBox.className = "quick-tags-box";
    function renderHazardTags() {
      hazardTagBox.textContent = "";
      const hTags = App.CustomDB && typeof App.CustomDB.getList === "function"
        ? App.CustomDB.getList("underBridgeHazards")
        : ["堆积易燃杂物", "隔离围网破损", "违建铁皮棚/种菜", "社会车辆违规停放", "排水边沟堵塞"];
      hTags.forEach(function (tg) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quick-tag-btn";
        b.textContent = "+ " + tg;
        b.addEventListener("click", function () {
          const cur = descIn.value.trim();
          descIn.value = cur ? (cur + "；" + tg) : tg;
          descIn.focus();
        });
        hazardTagBox.appendChild(b);
      });
    }
    renderHazardTags();

    const manageHazTagBtn = App.CustomDB && typeof App.CustomDB.openManagerModal === "function"
      ? (function () {
          const mb = document.createElement("button");
          mb.type = "button";
          mb.className = "btn btn-sm btn-ghost-subtle";
          mb.textContent = "管理标签";
          mb.addEventListener("click", function () {
            App.CustomDB.openManagerModal({ focusKey: "underBridgeHazards", onChanged: renderHazardTags });
          });
          return mb;
        })()
      : null;
    const descGroup = App.UI.createFormGroup("隐患描述", descIn, { required: true, rightEl: manageHazTagBtn });
    descGroup.appendChild(hazardTagBox);
    form.appendChild(descGroup);

    const toIssueRow = document.createElement("label");
    toIssueRow.className = "inline-check-row";
    toIssueRow.style.marginBottom = "10px";
    const toIssueCb = document.createElement("input");
    toIssueCb.type = "checkbox";
    toIssueCb.className = "routine-checkbox";
    toIssueCb.style.marginTop = "0";
    toIssueCb.checked = true;
    const toIssueTxt = document.createElement("span");
    toIssueTxt.textContent = "同步转入「事件跟踪」持续盯办（自动带出桩号与村委电话）";
    toIssueRow.appendChild(toIssueCb);
    toIssueRow.appendChild(toIssueTxt);
    form.appendChild(toIssueRow);

    const imagePicker = App.UI.createImagePicker({
      initialIds: Array.isArray(site.imageIds) ? site.imageIds.slice() : [],
      label: "现场照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-danger";
    saveBtn.textContent = "保存隐患记录";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: "登记桥下空间隐患",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) imagePicker.discardNewUploads();
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候", "warning");
        return;
      }
      const desc = descIn.value.trim();
      if (!desc) {
        App.UI.showToast("请填写桥下隐患描述", "warning");
        descIn.focus();
        return;
      }
      const today = App.Utils.formatDateOnly(new Date());
      const monthKey = getCurrentMonthKey();
      const now = Date.now();
      site.status = "存在隐患";
      site.hazardDesc = desc;
      site.lastCheckedMonth = monthKey;
      site.lastCheckedAt = today;
      site.imageIds = imagePicker.getImageIds();
      site.updatedAt = now;

      const syncRes = syncBridgeStatsToShift(site, 1, 0);

      if (toIssueCb.checked) {
        const noteParts = ["来源：桥下空间巡查台账"];
        if (site.accessNote) noteParts.push("进入路线：" + site.accessNote);
        if (site.contactName) {
          noteParts.push("村委/联系人：" + site.contactName + (site.contactPhone ? " " + site.contactPhone : ""));
        }
        if (App.ActionBus && typeof App.ActionBus.createLinkedIssue === "function") {
          App.ActionBus.createLinkedIssue({
            description: "[桥下空间] " + site.stake + " " + site.name + "：" + desc,
            stake: site.stake || "",
            source: "现场巡查",
            status: "跟进中",
            note: noteParts.join("；"),
            eventTypes: ["桥下空间"],
            responsibleDept: "日常养护"
          });
        } else {
          const data = App.getData();
          data.issues.unshift({
            id: App.Utils.generateId("issue"),
            description: "[桥下空间] " + site.stake + " " + site.name + "：" + desc,
            stake: site.stake || "",
            source: "现场巡查",
            status: "跟进中",
            note: noteParts.join("；"),
            autoTags: ["桥下空间"],
            eventTypes: ["桥下空间"],
            remindAt: "",
            imageIds: [],
            progressLogs: [],
            closedAt: "",
            createdAt: now,
            updatedAt: now
          });
        }
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(
        "已登记桥下隐患" +
          (syncRes.checkAdded > 0 ? "（当班检查桥涵 +1）" : "") +
          (toIssueCb.checked ? "，已同步至事件跟踪" : ""),
        "warning"
      );
    });

    global.requestAnimationFrame(function () {
      descIn.focus();
    });
  }

  /**
   * 标记桥下隐患「已清理销号」，并联动当班「清理桥下杂物 +1」。
   * @param {object} site - 桥下空间点位
   * @returns {void}
   */
  function resolveSiteHazard(site) {
    App.UI.confirmDialog(
      "确认已清理销号",
      "确认「" + site.stake + " " + site.name + "」的桥下隐患已清理完成？\n确认后将恢复正常状态，并自动给当班统计「清理桥下杂物 +1」。",
      { confirmText: "确认销号并 +1" }
    ).then(function (ok) {
      if (!ok) return;
      const today = App.Utils.formatDateOnly(new Date());
      site.status = "正常";
      site.hazardDesc = "";
      site.lastCheckedMonth = getCurrentMonthKey();
      site.lastCheckedAt = today;
      site.updatedAt = Date.now();
      syncBridgeStatsToShift(site, 0, 1);
      App.commitData();
      App.UI.showToast("已销号，当班「清理桥下杂物」自动 +1", "success");
    });
  }

  /**
   * 生成本月桥下空间检查汇总文本（方便发群或填报《桥下空间检查表》）。
   * @returns {string} 规整纯文本
   */
  function buildMonthlySummaryText() {
    const monthKey = getCurrentMonthKey();
    const list = getSites().slice().sort(function (a, b) {
      const sa = parseStakeNum(a.stake);
      const sb = parseStakeNum(b.stake);
      if (sa !== null && sb !== null && sa !== sb) return sa - sb;
      return 0;
    });
    const checked = list.filter(function (s) { return isCheckedThisMonth(s, monthKey); });
    const hazards = list.filter(function (s) { return s.status === "存在隐患"; });
    const lines = [
      "【" + monthKey + " 桥下空间月度检查汇总】",
      "总计：" + list.length + " 座 ｜ 本月已查：" + checked.length + " 座 ｜ 未查：" + (list.length - checked.length) + " 座 ｜ 存在隐患：" + hazards.length + " 座"
    ];
    list.forEach(function (s, idx) {
      const done = isCheckedThisMonth(s, monthKey);
      const st = s.status === "存在隐患" ? "存在隐患：" + (s.hazardDesc || "待处置") : done ? "本月无异常" : "本月未查";
      lines.push(
        idx + 1 + ". " + s.stake + " " + s.name + " — " + st + (s.lastCheckedAt ? "（" + s.lastCheckedAt + "）" : "")
      );
    });
    return lines.join("\n");
  }

  /**
   * 导出本月桥下空间检查 CSV（含 UTF-8 BOM，Excel 直接打开不乱码）。
   * @returns {void}
   */
  function exportMonthlyCsv() {
    const monthKey = getCurrentMonthKey();
    const list = getSites();
    if (list.length === 0) {
      App.UI.showToast("暂无桥下空间点位可导出", "warning");
      return;
    }
    function esc(v) {
      const s = String(v === undefined || v === null ? "" : v);
      return '"' + s.replace(/"/g, '""') + '"';
    }
    const header = ["序号", "桩号", "桥梁/桥下空间名称", "本月巡查状态", "隐患情况", "最近巡查日期", "桥下进入路线", "责任村委/联系人", "联系电话", "备注"];
    const rows = [header.map(esc).join(",")];
    list.forEach(function (s, idx) {
      const done = isCheckedThisMonth(s, monthKey);
      const st = s.status === "存在隐患" ? "存在隐患" : done ? "本月已查(正常)" : "本月未查";
      rows.push(
        [
          idx + 1,
          s.stake || "",
          s.name || "",
          st,
          s.hazardDesc || "",
          s.lastCheckedAt || "",
          s.accessNote || "",
          s.contactName || "",
          s.contactPhone || "",
          s.note || ""
        ]
          .map(esc)
          .join(",")
      );
    });
    const csv = "\uFEFF" + rows.join("\r\n");
    App.Utils.triggerBlobDownload(csv, "桥下空间检查表_" + monthKey + ".csv", "text/csv;charset=utf-8");
    App.UI.showToast("已导出 " + monthKey + " 桥下空间检查表 CSV", "success");
  }

  /**
   * 渲染「桥下空间」月度巡查主视图（挂载于「固定工作」第 3 个子 Tab）。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function render(wrap) {
    const sites = getSites();
    const monthKey = getCurrentMonthKey();
    const totalCount = sites.length;
    const checkedCount = sites.filter(function (s) { return isCheckedThisMonth(s, monthKey); }).length;
    const uncheckedCount = totalCount - checkedCount;
    const hazardCount = sites.filter(function (s) { return s.status === "存在隐患"; }).length;

    // 1. 顶部深蓝月度进度融合仪表盘
    const heroCard = document.createElement("section");
    heroCard.className = "issue-hero-dashboard";
    heroCard.setAttribute("aria-label", "桥下空间月度巡查进度");

    const heroTop = document.createElement("div");
    heroTop.className = "issue-hero-top";

    const heroMain = document.createElement("button");
    heroMain.type = "button";
    heroMain.className = "issue-hero-main" + (statusFilter === "all" ? " is-active" : "");
    const mLbl = document.createElement("span");
    mLbl.className = "issue-hero-main-label";
    mLbl.textContent = monthKey.slice(5) + "月已查";
    const mNum = document.createElement("span");
    mNum.className = "issue-hero-main-num";
    mNum.textContent = checkedCount + "/" + totalCount;
    heroMain.appendChild(mLbl);
    heroMain.appendChild(mNum);
    heroMain.addEventListener("click", function () {
      statusFilter = "all";
      App.renderCurrentTab();
    });

    const heroPills = document.createElement("div");
    heroPills.className = "issue-hero-pills";
    [
      { key: "unchecked", label: "本月未查", val: uncheckedCount, cls: uncheckedCount > 0 ? " is-due" : "" },
      { key: "hazard", label: "存在隐患", val: hazardCount, cls: hazardCount > 0 ? " is-overdue" : "" },
      { key: "checked", label: "本月已查", val: checkedCount, cls: "" }
    ].forEach(function (p) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "issue-hero-pill" + p.cls + (statusFilter === p.key ? " is-active" : "");
      const l = document.createElement("span");
      l.className = "issue-hero-pill-label";
      l.textContent = p.label;
      const v = document.createElement("strong");
      v.className = "issue-hero-pill-num";
      v.textContent = String(p.val);
      btn.appendChild(l);
      btn.appendChild(v);
      btn.addEventListener("click", function () {
        statusFilter = statusFilter === p.key ? "all" : p.key;
        App.renderCurrentTab();
      });
      heroPills.appendChild(btn);
    });

    heroTop.appendChild(heroMain);
    heroTop.appendChild(heroPills);
    heroCard.appendChild(heroTop);

    const heroActions = document.createElement("div");
    heroActions.className = "issue-hero-actions";

    const copySumBtn = document.createElement("button");
    copySumBtn.type = "button";
    copySumBtn.className = "issue-hero-action-btn";
    copySumBtn.textContent = "复制本月汇总";
    copySumBtn.addEventListener("click", function () {
      if (sites.length === 0) {
        App.UI.showToast("暂无桥下空间点位可复制", "warning");
        return;
      }
      App.Utils.copyText(buildMonthlySummaryText()).then(function (ok) {
        App.UI.showToast(ok ? "已复制本月桥下空间检查汇总" : "复制失败", ok ? "success" : "error");
      });
    });

    const sep = document.createElement("span");
    sep.className = "issue-hero-divider";
    sep.setAttribute("aria-hidden", "true");

    const csvBtn = document.createElement("button");
    csvBtn.type = "button";
    csvBtn.className = "issue-hero-action-btn";
    csvBtn.textContent = "导出本月 CSV";
    csvBtn.addEventListener("click", exportMonthlyCsv);

    heroActions.appendChild(copySumBtn);
    heroActions.appendChild(sep);
    heroActions.appendChild(csvBtn);
    heroCard.appendChild(heroActions);
    wrap.appendChild(heroCard);

    // 2. 搜索与排序栏
    const filterCard = document.createElement("section");
    filterCard.className = "card issue-filter-card";

    const searchIn = document.createElement("input");
    searchIn.type = "search";
    searchIn.className = "form-control";
    searchIn.placeholder = "搜索桥名、桩号、进入路线或村委联系人...";
    searchIn.value = searchKeyword;
    filterCard.appendChild(searchIn);

    const sortRow = document.createElement("div");
    sortRow.className = "chip-scroll-x issue-filter-row";
    [
      { key: "unchecked_first", label: "未查优先" },
      { key: "stake_asc", label: "按桩号↑" },
      { key: "stake_desc", label: "按桩号↓" }
    ].forEach(function (s) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn" + (sortMode === s.key ? " is-active" : "");
      b.textContent = s.label;
      b.addEventListener("click", function () {
        sortMode = s.key;
        App.renderCurrentTab();
      });
      sortRow.appendChild(b);
    });
    filterCard.appendChild(sortRow);
    wrap.appendChild(filterCard);

    // 3. 列表容器
    const listWrap = document.createElement("div");
    listWrap.className = "section-stack";
    wrap.appendChild(listWrap);

    function renderList() {
      listWrap.textContent = "";
      const kw = searchKeyword.trim().toLowerCase();
      const filtered = sites
        .filter(function (s) {
          if (!s) return false;
          const done = isCheckedThisMonth(s, monthKey);
          if (statusFilter === "unchecked" && done) return false;
          if (statusFilter === "checked" && !done) return false;
          if (statusFilter === "hazard" && s.status !== "存在隐患") return false;
          if (kw) {
            const hay = [s.name, s.stake, s.accessNote, s.contactName, s.contactPhone, s.note, s.hazardDesc]
              .filter(Boolean)
              .join(" ")
              .toLowerCase();
            if (hay.indexOf(kw) === -1) return false;
          }
          return true;
        })
        .sort(function (a, b) {
          if (sortMode === "unchecked_first") {
            const aHaz = a.status === "存在隐患" ? 0 : 1;
            const bHaz = b.status === "存在隐患" ? 0 : 1;
            if (aHaz !== bHaz) return aHaz - bHaz;
            const aDone = isCheckedThisMonth(a, monthKey) ? 1 : 0;
            const bDone = isCheckedThisMonth(b, monthKey) ? 1 : 0;
            if (aDone !== bDone) return aDone - bDone;
          }
          const sa = parseStakeNum(a.stake);
          const sb = parseStakeNum(b.stake);
          if (sa !== null && sb !== null && sa !== sb) {
            return sortMode === "stake_desc" ? sb - sa : sa - sb;
          }
          return (b.updatedAt || 0) - (a.updatedAt || 0);
        });

      if (sites.length === 0) {
        listWrap.appendChild(
          App.UI.createEmptyState(
            "暂无桥下空间巡查底数",
            "点击右下角蓝色“+”添加本中队辖区重点桥梁/桥下空间（只需录入一次，此后每月一键打卡，自动联动当班「检查桥涵」）。",
            "新增第一个桥下点位",
            function () { openSiteModal(null); }
          )
        );
        return;
      }

      if (filtered.length === 0) {
        listWrap.appendChild(App.UI.createEmptyState("无匹配的桥下空间点位", "请切换筛选状态或清空搜索关键词。"));
        return;
      }

      filtered.forEach(function (site) {
        const done = isCheckedThisMonth(site, monthKey);
        const hasHazard = site.status === "存在隐患";

        const card = document.createElement("article");
        card.className = "card" + (hasHazard ? " patrol-rectify-card" : "");

        const head = document.createElement("div");
        head.className = "card-header";
        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.appendChild(App.UI.createBadge(site.stake || "未填桩号", "primary"));
        if (hasHazard) {
          badgeRow.appendChild(App.UI.createBadge("存在隐患", "danger"));
        } else if (done) {
          badgeRow.appendChild(App.UI.createBadge("本月已查", "success"));
        } else {
          badgeRow.appendChild(App.UI.createBadge("本月未查", "warning"));
        }
        head.appendChild(badgeRow);

        const timeEl = document.createElement("span");
        timeEl.className = "text-muted";
        timeEl.textContent = site.lastCheckedAt ? "最近：" + site.lastCheckedAt : "尚未巡查";
        head.appendChild(timeEl);
        card.appendChild(head);

        const titleEl = document.createElement("h3");
        titleEl.className = "card-title";
        titleEl.textContent = site.name || "未命名桥下空间";
        card.appendChild(titleEl);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        meta.style.marginTop = "4px";
        if (site.accessNote) {
          const sp = document.createElement("span");
          sp.textContent = "进入路线：" + site.accessNote;
          meta.appendChild(sp);
        }
        if (site.contactName) {
          const sp = document.createElement("span");
          sp.textContent = "村委/联系：" + site.contactName + (site.contactPhone ? " " + site.contactPhone : "");
          meta.appendChild(sp);
        }
        if (meta.childNodes.length > 0) {
          card.appendChild(meta);
        }

        if (hasHazard && site.hazardDesc) {
          const hazBox = document.createElement("div");
          hazBox.className = "patrol-rectify-box";
          hazBox.style.marginTop = "8px";
          hazBox.textContent = "⚠ 隐患情况：" + site.hazardDesc;
          card.appendChild(hazBox);
        }

        if (site.note) {
          const noteEl = document.createElement("p");
          noteEl.className = "card-note";
          noteEl.textContent = "提示：" + site.note;
          card.appendChild(noteEl);
        }

        const photoStrip = App.UI.createImageStrip({
          imageIds: site.imageIds,
          onDeleteImage: function (deletedId) {
            site.imageIds = (site.imageIds || []).filter(function (id) { return id !== deletedId; });
            site.updatedAt = Date.now();
            if (App.ImageStore) App.ImageStore.deleteImage(deletedId);
            App.commitData();
            App.UI.showToast("已删除该现场照片", "info");
          }
        });
        if (photoStrip) card.appendChild(photoStrip);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        if (hasHazard) {
          const resolveBtn = document.createElement("button");
          resolveBtn.type = "button";
          resolveBtn.className = "btn btn-sm btn-primary";
          resolveBtn.textContent = "已清理销号";
          resolveBtn.addEventListener("click", function () {
            resolveSiteHazard(site);
          });
          actions.appendChild(resolveBtn);
        } else {
          const okBtn = document.createElement("button");
          okBtn.type = "button";
          okBtn.className = "btn btn-sm btn-primary";
          okBtn.textContent = done ? "本月已查 ✓" : "本月无异常 ✓";
          okBtn.addEventListener("click", function () {
            markSiteNormal(site);
          });
          actions.appendChild(okBtn);
        }

        const hazBtn = document.createElement("button");
        hazBtn.type = "button";
        hazBtn.className = "btn btn-sm btn-danger-outline";
        hazBtn.textContent = hasHazard ? "更新隐患" : "发现隐患";
        hazBtn.addEventListener("click", function () {
          openHazardModal(site);
        });
        actions.appendChild(hazBtn);

        if (App.ActionBus && typeof App.ActionBus.openGroupSend === "function") {
          const sendBtn = document.createElement("button");
          sendBtn.type = "button";
          sendBtn.className = "btn btn-sm btn-outline";
          sendBtn.textContent = "发群";
          sendBtn.addEventListener("click", function () {
            App.ActionBus.openGroupSend({
              sendType: "bridge",
              stake: site.stake || ""
            });
          });
          actions.appendChild(sendBtn);
        }

        if (site.contactPhone) {
          const dialLink = document.createElement("a");
          dialLink.className = "btn btn-sm btn-secondary";
          dialLink.href = "tel:" + encodeURIComponent(site.contactPhone);
          dialLink.textContent = "拨打村委";
          actions.appendChild(dialLink);
        }

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openSiteModal(site);
        });
        actions.appendChild(editBtn);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除桥下点位", "确认删除「" + site.stake + " " + site.name + "」吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            if (App.ImageStore && Array.isArray(site.imageIds) && site.imageIds.length > 0) {
              App.ImageStore.deleteImages(site.imageIds);
            }
            App.getData().underBridgeSites = getSites().filter(function (x) { return x.id !== site.id; });
            App.commitData();
            App.UI.showToast("已删除桥下空间点位", "info");
          });
        });
        actions.appendChild(delBtn);

        card.appendChild(actions);
        listWrap.appendChild(card);
      });
    }

    searchIn.addEventListener("input", function () {
      searchKeyword = searchIn.value;
      renderList();
    });
    renderList();
  }

  App.Modules = App.Modules || {};
  App.Modules["under-bridge"] = {
    render: render,
    openSiteModal: openSiteModal,
    markSiteNormal: markSiteNormal,
    resolveSiteHazard: resolveSiteHazard,
    buildMonthlySummaryText: buildMonthlySummaryText
  };
})(window);
