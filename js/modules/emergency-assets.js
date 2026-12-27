/**
 * 应急物资 / 潮汐借道物资点位盘点台账（春运、节假日、台风前快速盘点）。
 * 一次录入存放点位与标准数量，节前点「齐全」或「缺损报补」（可一键转事件报修），
 * 支持复制排查汇总与导出 CSV。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const QUICK_ASSET_NAMES = [
    "交通锥",
    "水马",
    "沙桶",
    "黄闪灯",
    "防汛沙袋",
    "潮汐借道物资",
    "应急标志牌",
    "路灯/照明"
  ];

  function getAssets() {
    const data = App.getData ? App.getData() : null;
    if (!data) return [];
    if (!Array.isArray(data.emergencyAssets)) data.emergencyAssets = [];
    return data.emergencyAssets;
  }

  /**
   * 导出 CSV 文本（UTF-8 BOM，Excel / WPS 直接打开）。
   * @param {Array<object>} list - 应急物资记录
   * @returns {string}
   */
  function buildCsv(list) {
    const rows = [["存放点位", "桩号", "物资名称", "标准数量", "实盘数量", "状态", "缺损/备注", "最近盘点日期"]];
    list.forEach(function (it) {
      rows.push([
        it.location || "",
        it.stake || "",
        it.assetName || "",
        it.stdQty || "",
        it.actualQty || "",
        it.status || "齐全",
        it.note || "",
        it.lastCheckedAt || ""
      ]);
    });
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\r\n");
  }

  /**
   * 生成可发群的盘点汇总文本。
   * @param {Array<object>} list - 物资列表
   * @returns {string}
   */
  function buildSummaryText(list) {
    const okCount = list.filter(function (x) { return x.status !== "缺损报补"; }).length;
    const missList = list.filter(function (x) { return x.status === "缺损报补"; });
    const lines = [
      "【应急 / 潮汐物资盘点汇总】",
      "盘点点位：" + list.length + " 项（齐全 " + okCount + " 项 · 缺损待补 " + missList.length + " 项）"
    ];
    if (missList.length > 0) {
      lines.push("需补充/维修明细：");
      missList.forEach(function (m, i) {
        lines.push(
          (i + 1) + ". " + (m.stake ? m.stake + " " : "") + m.location + " · " + m.assetName +
          (m.note ? "（" + m.note + "）" : "")
        );
      });
    }
    return lines.join("\n");
  }

  /**
   * 打开「新增 / 编辑应急物资点位」弹窗。
   * @param {object | null} existing - 编辑对象
   * @param {Function} onDone - 完成回调
   */
  function openAssetEditModal(existing, onDone) {
    const isEdit = Boolean(existing);
    const body = document.createElement("div");
    body.className = "section-stack";

    const locIn = document.createElement("input");
    locIn.type = "text";
    locIn.className = "form-control";
    locIn.placeholder = "如：四会西收费站、龙甫服务区、K2673+120潮汐开口";
    locIn.value = isEdit ? existing.location || "" : "";

    const stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.placeholder = "选填，如：K2673+120";
    stakeIn.value = isEdit ? existing.stake || "" : "";

    const r1 = document.createElement("div");
    r1.className = "form-row-2";
    r1.appendChild(App.UI.createFormGroup("存放点位 / 站点", locIn, { required: true }));
    r1.appendChild(App.UI.createFormGroup("对应桩号", stakeIn));
    body.appendChild(r1);

    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "form-control";
    nameIn.placeholder = "如：交通锥、水马、潮汐借道物资";
    nameIn.value = isEdit ? existing.assetName || "" : "";

    const quickRow = document.createElement("div");
    quickRow.className = "chip-scroll-x";
    quickRow.style.marginBottom = "6px";
    QUICK_ASSET_NAMES.forEach(function (nm) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = nm;
      b.addEventListener("click", function () {
        nameIn.value = nm;
      });
      quickRow.appendChild(b);
    });
    body.appendChild(quickRow);
    body.appendChild(App.UI.createFormGroup("物资名称", nameIn, { required: true }));

    const stdIn = document.createElement("input");
    stdIn.type = "text";
    stdIn.className = "form-control";
    stdIn.placeholder = "如：50 个 / 10 组";
    stdIn.value = isEdit ? existing.stdQty || "" : "";

    const actIn = document.createElement("input");
    actIn.type = "text";
    actIn.className = "form-control";
    actIn.placeholder = "选填，如：46 个";
    actIn.value = isEdit ? existing.actualQty || "" : "";

    const r2 = document.createElement("div");
    r2.className = "form-row-2";
    r2.appendChild(App.UI.createFormGroup("标准配备数量", stdIn));
    r2.appendChild(App.UI.createFormGroup("实盘数量", actIn));
    body.appendChild(r2);

    const noteIn = document.createElement("input");
    noteIn.type = "text";
    noteIn.className = "form-control";
    noteIn.placeholder = "选填，如：责任班组钱大勋、破损 4 个需补";
    noteIn.value = isEdit ? existing.note || "" : "";
    body.appendChild(App.UI.createFormGroup("缺损情况 / 责任备注", noteIn));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "添加物资点";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑应急物资点位" : "新增应急 / 潮汐物资点位",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const loc = locIn.value.trim();
      const assetName = nameIn.value.trim();
      if (!loc || !assetName) {
        App.UI.showToast("请填写存放点位和物资名称", "warning");
        return;
      }
      const list = getAssets();
      const now = Date.now();
      const stake = stakeIn.value.trim();
      if (isEdit) {
        existing.location = loc;
        existing.stake = stake;
        existing.assetName = assetName;
        existing.stdQty = stdIn.value.trim();
        existing.actualQty = actIn.value.trim();
        existing.note = noteIn.value.trim();
        existing.updatedAt = now;
      } else {
        list.unshift({
          id: App.Utils.generateId("ea"),
          location: loc,
          stake: stake,
          assetName: assetName,
          stdQty: stdIn.value.trim(),
          actualQty: actIn.value.trim(),
          status: "齐全",
          note: noteIn.value.trim(),
          lastCheckedAt: App.Utils.formatDateOnly(new Date()),
          createdAt: now,
          updatedAt: now
        });
      }
      App.commitData();
      close();
      if (typeof onDone === "function") onDone();
      App.UI.showToast(isEdit ? "已保存物资修改" : "已添加物资盘点点位", "success");
    });
  }

  /**
   * 标记某项物资为「缺损报补」，可选同步转入「事件跟踪」。
   * @param {object} item - 物资记录
   * @param {Function} onDone - 刷新回调
   */
  function openShortageModal(item, onDone) {
    const body = document.createElement("div");
    body.className = "section-stack";
    const noteIn = document.createElement("textarea");
    noteIn.className = "form-control";
    noteIn.rows = 3;
    noteIn.placeholder = "填写缺损数量或损坏情况（如：缺少交通锥 6 个、黄闪灯 2 盏不亮）";
    noteIn.value = item.note || "";
    body.appendChild(App.UI.createFormGroup("缺损 / 待补说明", noteIn, { required: true }));

    const syncRow = document.createElement("label");
    syncRow.className = "inline-check-row";
    const syncCb = document.createElement("input");
    syncCb.type = "checkbox";
    syncCb.className = "routine-checkbox";
    syncCb.style.marginTop = "0";
    syncCb.checked = true;
    const syncTxt = document.createElement("span");
    syncTxt.textContent = "同步转入「事件跟踪」报补跟进";
    syncRow.appendChild(syncCb);
    syncRow.appendChild(syncTxt);
    body.appendChild(syncRow);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-danger";
    saveBtn.textContent = "标记缺损报补";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: "登记物资缺损：" + item.assetName,
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const desc = noteIn.value.trim();
      if (!desc) {
        App.UI.showToast("请填写缺损情况说明", "warning");
        return;
      }
      const now = Date.now();
      item.status = "缺损报补";
      item.note = desc;
      item.lastCheckedAt = App.Utils.formatDateOnly(new Date());
      item.updatedAt = now;

      if (syncCb.checked) {
        const data = App.getData();
        data.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: "[应急物资] " + (item.stake ? item.stake + " " : "") + item.location + " " + item.assetName + "：" + desc,
          stake: item.stake || "",
          source: "现场巡查",
          status: "待处理",
          note: "来自应急/潮汐物资盘点台账",
          autoTags: ["应急物资"],
          eventTypes: ["应急物资"],
          remindAt: "",
          imageIds: [],
          afterImageIds: [],
          progressLogs: [],
          closedAt: "",
          createdAt: now,
          updatedAt: now
        });
      }
      App.commitData();
      close();
      if (typeof onDone === "function") onDone();
      App.UI.showToast(syncCb.checked ? "已标记缺损并转入事件跟踪" : "已标记缺损报补", "warning");
    });
  }

  /**
   * 打开「应急 / 潮汐物资盘点台账」主弹窗。
   * @returns {void}
   */
  function openEmergencyAssetsModal() {
    let filterStatus = "全部";
    const body = document.createElement("div");
    body.className = "section-stack";

    const topBar = document.createElement("div");
    topBar.className = "badge-row";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 新增物资点";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-secondary";
    copyBtn.textContent = "复制汇总";

    const csvBtn = document.createElement("button");
    csvBtn.type = "button";
    csvBtn.className = "btn btn-sm btn-outline";
    csvBtn.textContent = "导出 CSV";

    topBar.appendChild(addBtn);
    topBar.appendChild(copyBtn);
    topBar.appendChild(csvBtn);
    body.appendChild(topBar);

    const filterRow = document.createElement("div");
    filterRow.className = "badge-row";
    body.appendChild(filterRow);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderList() {
      const list = getAssets();
      const missCount = list.filter(function (x) { return x.status === "缺损报补"; }).length;

      filterRow.textContent = "";
      [
        { key: "全部", lbl: "全部 (" + list.length + ")" },
        { key: "齐全", lbl: "齐全 (" + (list.length - missCount) + ")" },
        { key: "缺损报补", lbl: "缺损报补 (" + missCount + ")" }
      ].forEach(function (f) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (filterStatus === f.key ? " is-active" : "");
        b.textContent = f.lbl;
        b.addEventListener("click", function () {
          filterStatus = f.key;
          renderList();
        });
        filterRow.appendChild(b);
      });

      listBox.textContent = "";
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            "暂无应急 / 潮汐物资点位",
            "春运、节假日、台风前将各站点沙桶、水马、交通锥、黄闪灯与潮汐借道物资录一次，以后每次盘点只需 1 秒打卡。",
            "添加第一个点位",
            function () { openAssetEditModal(null, renderList); }
          )
        );
        return;
      }

      const visible = list.filter(function (x) {
        return filterStatus === "全部" || (x.status || "齐全") === filterStatus;
      });
      visible.forEach(function (item) {
        const isMiss = item.status === "缺损报补";
        const card = document.createElement("div");
        card.className = "card" + (isMiss ? " patrol-rectify-card" : "");
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const left = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.assetName + " · " + item.location;
        left.appendChild(title);
        if (item.stake) {
          const sp = document.createElement("span");
          sp.className = "badge badge-primary";
          sp.style.marginLeft = "6px";
          sp.textContent = item.stake;
          left.appendChild(sp);
        }
        head.appendChild(left);
        head.appendChild(App.UI.createBadge(isMiss ? "缺损报补" : "齐全", isMiss ? "danger" : "success"));
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "text-muted";
        meta.style.fontSize = "12px";
        meta.textContent = [
          item.stdQty ? "标准：" + item.stdQty : "",
          item.actualQty ? "实盘：" + item.actualQty : "",
          item.lastCheckedAt ? "盘点：" + item.lastCheckedAt : ""
        ].filter(Boolean).join(" ｜ ");
        if (meta.textContent) card.appendChild(meta);

        if (item.note) {
          const noteEl = document.createElement("div");
          noteEl.className = isMiss ? "patrol-rectify-box" : "text-muted";
          noteEl.style.marginTop = "6px";
          noteEl.textContent = item.note;
          card.appendChild(noteEl);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-primary";
        okBtn.textContent = "齐全 ✓";
        okBtn.addEventListener("click", function () {
          item.status = "齐全";
          item.lastCheckedAt = App.Utils.formatDateOnly(new Date());
          item.updatedAt = Date.now();
          App.commitData();
          renderList();
          App.UI.showToast("已确认物资齐全", "success");
        });

        const missBtn = document.createElement("button");
        missBtn.type = "button";
        missBtn.className = "btn btn-sm btn-danger-outline";
        missBtn.textContent = "缺损报补";
        missBtn.addEventListener("click", function () { openShortageModal(item, renderList); });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () { openAssetEditModal(item, renderList); });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-ghost-subtle";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const data = App.getData();
          data.emergencyAssets = getAssets().filter(function (x) { return x.id !== item.id; });
          App.commitData();
          renderList();
          App.UI.showToast("已删除该物资点位", "info");
        });

        ops.appendChild(okBtn);
        ops.appendChild(missBtn);
        ops.appendChild(editBtn);
        ops.appendChild(delBtn);
        card.appendChild(ops);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () { openAssetEditModal(null, renderList); });
    copyBtn.addEventListener("click", function () {
      const list = getAssets();
      if (list.length === 0) {
        App.UI.showToast("暂无物资数据可复制", "info");
        return;
      }
      App.Utils.copyText(buildSummaryText(list)).then(function (ok) {
        App.UI.showToast(ok ? "已复制应急物资盘点汇总" : "复制失败", ok ? "success" : "error");
      });
    });
    csvBtn.addEventListener("click", function () {
      const list = getAssets();
      if (list.length === 0) {
        App.UI.showToast("暂无物资数据可导出", "info");
        return;
      }
      App.Utils.triggerBlobDownload(buildCsv(list), "应急物资盘点_" + App.Utils.formatDateOnly(new Date()) + ".csv", "text/csv;charset=utf-8");
      App.UI.showToast("已导出 CSV 表格", "success");
    });

    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "关闭";
    const close = App.UI.openModal({
      title: "应急 / 潮汐物资盘点台账",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["emergency-assets"] = {
    openEmergencyAssetsModal: openEmergencyAssetsModal,
    buildSummaryText: buildSummaryText,
    buildCsv: buildCsv
  };
})(window);
