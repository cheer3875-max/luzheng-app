/**
 * 全线 15 座隧道「专项快查卡」。
 * 直接读取 stake-library.js 的精确隧道起止桩号与长度，
 * 默认展示本中队隧道（可切换全线 15 座），支持「全部正常 ✓」1 秒打卡或勾选异常项一键转事件报修。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const CHECK_ITEMS = [
    "照明设施",
    "消防通道",
    "应急喇叭/广播",
    "排水沟盖板",
    "消防器材",
    "洞口交通锥"
  ];
  function getTunnelCheckItems() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("tunnelCheckItems")
      : CHECK_ITEMS;
  }

  function getTunnelRecords() {
    const data = App.getData ? App.getData() : null;
    if (!data) return [];
    if (!Array.isArray(data.tunnelChecks)) data.tunnelChecks = [];
    return data.tunnelChecks;
  }

  function findLatestRecord(tunnelName, monthKey) {
    return getTunnelRecords().find(function (r) {
      return r && r.tunnelName === tunnelName && String(r.checkedAt || "").indexOf(monthKey) === 0;
    }) || null;
  }

  function buildCsv(tunnels, monthKey) {
    const rows = [["隧道名称", "桩号区间", "长度(m)", "本月状态", "异常项", "备注", "检查日期"]];
    tunnels.forEach(function (t) {
      const rec = findLatestRecord(t.name, monthKey);
      rows.push([
        t.name,
        t.stake + "～" + t.endStake,
        t.lengthM || "",
        rec ? (rec.abnormalItems && rec.abnormalItems.length > 0 ? "存在异常" : "正常") : "本月未查",
        rec && rec.abnormalItems ? rec.abnormalItems.join("、") : "",
        rec ? rec.note || "" : "",
        rec ? rec.checkedAt || "" : ""
      ]);
    });
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\r\n");
  }

  function openAbnormalModal(tunnel, onDone) {
    const selected = new Set();
    const body = document.createElement("div");
    body.className = "section-stack";

    const info = document.createElement("div");
    info.className = "text-muted";
    info.textContent = tunnel.stake + "～" + tunnel.endStake + "（长 " + (tunnel.lengthM || 0) + "m）";
    body.appendChild(info);

    const chipBox = document.createElement("div");
    chipBox.className = "badge-row";
    function renderChips() {
      chipBox.textContent = "";
      getTunnelCheckItems().forEach(function (name) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (selected.has(name) ? " is-active" : "");
        b.textContent = name;
        b.addEventListener("click", function () {
          if (selected.has(name)) selected.delete(name);
          else selected.add(name);
          renderChips();
        });
        chipBox.appendChild(b);
      });
    }
    renderChips();
    const manageCheckBtn = App.CustomDB && typeof App.CustomDB.openManagerModal === "function"
      ? (function () {
          const mb = document.createElement("button");
          mb.type = "button";
          mb.className = "btn btn-sm btn-ghost-subtle";
          mb.textContent = "管理检查项";
          mb.addEventListener("click", function () {
            App.CustomDB.openManagerModal({ focusKey: "tunnelCheckItems", onChanged: renderChips });
          });
          return mb;
        })()
      : null;
    body.appendChild(App.UI.createFormGroup("勾选存在异常的设施项", chipBox, { required: true, rightEl: manageCheckBtn }));

    const noteIn = document.createElement("textarea");
    noteIn.className = "form-control";
    noteIn.rows = 2;
    noteIn.placeholder = "具体异常说明（如：洞口缺失交通锥 3 个、消防门未关）";
    body.appendChild(App.UI.createFormGroup("具体说明", noteIn));

    const syncRow = document.createElement("label");
    syncRow.className = "inline-check-row";
    const syncCb = document.createElement("input");
    syncCb.type = "checkbox";
    syncCb.className = "routine-checkbox";
    syncCb.style.marginTop = "0";
    syncCb.checked = true;
    const syncTxt = document.createElement("span");
    syncTxt.textContent = "同步转入「事件跟踪」报修跟进";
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
    saveBtn.textContent = "保存异常记录";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: "登记隧道异常：" + tunnel.name,
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const items = Array.from(selected);
      const note = noteIn.value.trim();
      if (items.length === 0 && !note) {
        App.UI.showToast("请至少勾选 1 项异常或填写说明", "warning");
        return;
      }
      const list = getTunnelRecords();
      const today = App.Utils.formatDateOnly(new Date());
      const monthKey = today.slice(0, 7);
      const now = Date.now();
      const existIdx = list.findIndex(function (r) {
        return r && r.tunnelName === tunnel.name && String(r.checkedAt || "").indexOf(monthKey) === 0;
      });
      const rec = {
        id: existIdx !== -1 ? list[existIdx].id : App.Utils.generateId("tc"),
        tunnelName: tunnel.name,
        stake: tunnel.stake + "～" + tunnel.endStake,
        abnormalItems: items,
        note: note,
        checkedAt: today,
        updatedAt: now
      };
      if (existIdx !== -1) list[existIdx] = rec;
      else list.unshift(rec);

      if (syncCb.checked) {
        if (App.ActionBus && typeof App.ActionBus.createLinkedIssue === "function") {
          App.ActionBus.createLinkedIssue({
            description:
              "[隧道专项] " + tunnel.name + "（" + tunnel.stake + "）：" +
              items.join("、") + (note ? " - " + note : ""),
            stake: tunnel.stake,
            source: "现场巡查",
            status: "待处理",
            note: "来自隧道专项快查卡",
            eventTypes: ["路产设施"],
            responsibleDept: "机电维护",
            countAsDefectReport: true
          });
        } else {
          const data = App.getData();
          data.issues.unshift({
            id: App.Utils.generateId("issue"),
            description:
              "[隧道专项] " + tunnel.name + "（" + tunnel.stake + "）：" +
              items.join("、") + (note ? " - " + note : ""),
            stake: tunnel.stake,
            source: "现场巡查",
            status: "待处理",
            note: "来自隧道专项快查卡",
            autoTags: ["隧道"],
            eventTypes: ["隧道"],
            remindAt: "",
            imageIds: [],
            afterImageIds: [],
            progressLogs: [],
            closedAt: "",
            createdAt: now,
            updatedAt: now
          });
        }
      }
      App.commitData();
      close();
      if (typeof onDone === "function") onDone();
      App.UI.showToast(syncCb.checked ? "已记录隧道异常并转入事件跟踪" : "已记录隧道异常", "warning");
    });
  }

  /**
   * 打开「隧道专项快查卡」主弹窗。
   * @returns {void}
   */
  function openTunnelCheckModal() {
    const lib = App.Data && App.Data.StakeLibrary;
    const allTunnels = lib && typeof lib.getAllTunnels === "function" ? lib.getAllTunnels() : [];
    const squadName =
      App.Modules && App.Modules["squad-settings"] && App.Modules["squad-settings"].getConfig
        ? App.Modules["squad-settings"].getConfig().squadName
        : "";
    let scope = lib ? lib.detectSquadKey(squadName) : "all";
    const monthKey = App.Utils.getCurrentMonthKey(new Date());

    const body = document.createElement("div");
    body.className = "section-stack";

    const scopeRow = document.createElement("div");
    scopeRow.className = "chip-scroll-x";
    body.appendChild(scopeRow);

    const opRow = document.createElement("div");
    opRow.className = "badge-row";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-secondary";
    copyBtn.textContent = "复制本月排查汇总";
    const csvBtn = document.createElement("button");
    csvBtn.type = "button";
    csvBtn.className = "btn btn-sm btn-outline";
    csvBtn.textContent = "导出排查表 CSV";
    opRow.appendChild(copyBtn);
    opRow.appendChild(csvBtn);
    body.appendChild(opRow);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function getFilteredTunnels() {
      return scope === "all"
        ? allTunnels
        : allTunnels.filter(function (t) { return t.squadKey === scope; });
    }

    function render() {
      scopeRow.textContent = "";
      [
        { key: "squad1", lbl: "一中队 (4)" },
        { key: "squad2", lbl: "二中队 (6)" },
        { key: "squad3", lbl: "三中队 (5)" },
        { key: "all", lbl: "全线 (15)" }
      ].forEach(function (opt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (scope === opt.key ? " is-active" : "");
        b.textContent = opt.lbl;
        b.addEventListener("click", function () {
          scope = opt.key;
          render();
        });
        scopeRow.appendChild(b);
      });

      const list = getFilteredTunnels();
      listBox.textContent = "";
      if (list.length === 0) {
        listBox.appendChild(App.UI.createEmptyState("暂无隧道数据", "请确认已加载全线桩号库 stake-library.js。"));
        return;
      }

      list.forEach(function (t) {
        const rec = findLatestRecord(t.name, monthKey);
        const hasAbn = rec && Array.isArray(rec.abnormalItems) && rec.abnormalItems.length > 0;

        const card = document.createElement("div");
        card.className = "card" + (hasAbn ? " patrol-rectify-card" : "");
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const left = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = t.name;
        const badge = document.createElement("span");
        badge.className = "badge badge-primary";
        badge.style.marginLeft = "6px";
        badge.textContent = t.stake;
        left.appendChild(title);
        left.appendChild(badge);
        head.appendChild(left);
        head.appendChild(
          App.UI.createBadge(
            hasAbn ? "存在异常" : rec ? "本月已查" : "未查",
            hasAbn ? "danger" : rec ? "success" : "warning"
          )
        );
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "text-muted";
        meta.style.fontSize = "12px";
        meta.textContent =
          "区间：" + t.stake + "～" + t.endStake +
          "（" + (t.lengthM || 0) + "m）" +
          (rec ? " · 检查于 " + rec.checkedAt : "");
        card.appendChild(meta);

        if (hasAbn) {
          const abnBox = document.createElement("div");
          abnBox.className = "patrol-rectify-box";
          abnBox.style.marginTop = "6px";
          abnBox.textContent = "异常项：" + rec.abnormalItems.join("、") + (rec.note ? "（" + rec.note + "）" : "");
          card.appendChild(abnBox);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-primary";
        okBtn.textContent = "全部正常 ✓";
        okBtn.addEventListener("click", function () {
          const recs = getTunnelRecords();
          const today = App.Utils.formatDateOnly(new Date());
          const idx = recs.findIndex(function (r) {
            return r && r.tunnelName === t.name && String(r.checkedAt || "").indexOf(monthKey) === 0;
          });
          const nextRec = {
            id: idx !== -1 ? recs[idx].id : App.Utils.generateId("tc"),
            tunnelName: t.name,
            stake: t.stake + "～" + t.endStake,
            abnormalItems: [],
            note: "",
            checkedAt: today,
            updatedAt: Date.now()
          };
          if (idx !== -1) recs[idx] = nextRec;
          else recs.unshift(nextRec);
          App.commitData();
          render();
          App.UI.showToast(t.name + " 本月快查正常", "success");
        });

        const abnBtn = document.createElement("button");
        abnBtn.type = "button";
        abnBtn.className = "btn btn-sm btn-danger-outline";
        abnBtn.textContent = hasAbn ? "更新异常" : "登记异常";
        abnBtn.addEventListener("click", function () { openAbnormalModal(t, render); });

        ops.appendChild(okBtn);
        ops.appendChild(abnBtn);
        card.appendChild(ops);
        listBox.appendChild(card);
      });
    }

    copyBtn.addEventListener("click", function () {
      const list = getFilteredTunnels();
      let done = 0;
      const abnLines = [];
      list.forEach(function (t) {
        const rec = findLatestRecord(t.name, monthKey);
        if (rec) done += 1;
        if (rec && rec.abnormalItems && rec.abnormalItems.length > 0) {
          abnLines.push("• " + t.name + "（" + t.stake + "）：" + rec.abnormalItems.join("、") + (rec.note ? " - " + rec.note : ""));
        }
      });
      const lines = [
        "【" + monthKey + " 隧道专项快查汇总】",
        "已查：" + done + " / " + list.length + " 座（发现异常 " + abnLines.length + " 座）"
      ].concat(abnLines);
      App.Utils.copyText(lines.join("\n")).then(function (ok) {
        App.UI.showToast(ok ? "已复制隧道排查汇总" : "复制失败", ok ? "success" : "error");
      });
    });

    csvBtn.addEventListener("click", function () {
      const csv = buildCsv(getFilteredTunnels(), monthKey);
      App.Utils.triggerBlobDownload(csv, "隧道专项快查_" + monthKey + ".csv", "text/csv;charset=utf-8");
      App.UI.showToast("已导出隧道专项排查表 CSV", "success");
    });

    render();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "关闭";
    const close = App.UI.openModal({
      title: "全线隧道专项快查卡（" + monthKey + "）",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["tunnel-check"] = {
    CHECK_ITEMS: CHECK_ITEMS,
    openTunnelCheckModal: openTunnelCheckModal
  };
})(window);
