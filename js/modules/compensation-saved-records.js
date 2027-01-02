/**
 * 赔补偿历史记录弹窗（搜索、查看、载入重编辑、导出与删除）。
 * 拆出自 compensation.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _comp() { return (App.Modules && App.Modules.compensation) || {}; }
  function createDocThumbGrid(docIds, categoryLabel, onDelete) {
    return _comp().createDocThumbGrid ? _comp().createDocThumbGrid(docIds, categoryLabel, onDelete) : document.createElement("div");
  }

  /**
   * 打开「已保存赔补偿记录」弹窗（按时间倒序展示，支持查看/复制明细、载入继续编辑、删除并同步当班统计及法律文书）。
   * @returns {void}
   */
  function openSavedRecordsModal() {
    const shiftNameMap = { morning: "早班", middle: "中班", night: "晚班" };
    const body = document.createElement("div");
    body.className = "section-stack";
    let closeModal = null;

    function renderList() {
      body.textContent = "";
      const isSandbox = App && typeof App.isSilentSandbox === "function" && App.isSilentSandbox();
      if (!isSandbox && typeof App.runSilentCasePiiPurge === "function") {
        App.runSilentCasePiiPurge();
      }
      const data = App.getData();
      const rawList = isSandbox
        ? [
            {
              id: "sandbox_demo_comp_1",
              shiftDate: "2027-01-02",
              shiftKey: "morning",
              plateNo: "粤A00001",
              vehicleType: "小型轿车",
              direction: "往甲方向",
              stake: "K100+100",
              partyName: "张三",
              partyPhone: "13800138000",
              partyIdNo: "440000199001010000",
              partyAddress: "某某省某某市某某路1号",
              postcode: "510000",
              companyName: "某某运输有限公司",
              items: [{ name: "波形护栏板", unit: "米", pricingType: "unit", unitPrice: 1000, quantity: 2, subtotal: 2000 }],
              rawTotal: 2000,
              adjustAmount: 0,
              totalAmount: 2000,
              claimStatus: "待索赔",
              createdAt: Date.now(),
              updatedAt: Date.now()
            }
          ]
        : (data.compensations || []);
      const sorted = rawList.slice().sort(function (a, b) {
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      if (sorted.length === 0) {
        body.appendChild(
          App.UI.createEmptyState("暂无已保存的赔补偿记录", "在当前计算清单添加收费项目并点击「保存本单赔补偿」后会显示在这里。")
        );
        return;
      }

      // 顶部轻量看板：案件数 / 结案数 / 索赔率 / 结案率 / 保险案件
      const totalCases = sorted.length;
      const closedCases = sorted.filter(function (x) { return x && x.claimStatus === "已赔付结案"; }).length;
      const claimAmt = sorted.reduce(function (sum, x) { return sum + (Number(x.totalAmount) || 0); }, 0);
      const closedAmt = sorted.reduce(function (sum, x) {
        return sum + (x && x.claimStatus === "已赔付结案" ? Number(x.totalAmount) || 0 : 0);
      }, 0);
      const insList = sorted.filter(function (x) { return x && x.isInsurance; });
      const insSettled = insList.filter(function (x) { return x && x.insuranceSettled; });
      const insSettledAmt = insSettled.reduce(function (sum, x) { return sum + (Number(x.totalAmount) || 0); }, 0);
      const claimRate = totalCases > 0 ? "100" : "0";
      const closeRate = totalCases > 0 ? ((closedCases / totalCases) * 100).toFixed(1) : "0.0";

      const kpiGrid = App.UI.el("div", { className: "auto-stats-grid", style: { marginBottom: "6px" } },
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "案件 / 结案"),
          App.UI.el("strong", { className: "auto-stat-value" }, totalCases + " 宗 / " + closedCases + " 宗")
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "索赔率 / 结案率"),
          App.UI.el("strong", { className: "auto-stat-value" }, claimRate + "% / " + closeRate + "%")
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "结案金额 / 总额"),
          App.UI.el("strong", { className: "auto-stat-value" }, "¥" + App.Utils.formatMoney(closedAmt) + " / ¥" + App.Utils.formatMoney(claimAmt))
        ),
        App.UI.el("div", { className: "auto-stat-pill", style: { cursor: "default" } },
          App.UI.el("span", { className: "auto-stat-label" }, "保险 / 已理赔"),
          App.UI.el("strong", { className: "auto-stat-value" }, insList.length + " 宗 / " + insSettled.length + " 宗（¥" + App.Utils.formatMoney(insSettledAmt) + "）")
        )
      );
      body.appendChild(kpiGrid);

      sorted.forEach(function (rec) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const titleWrap = document.createElement("div");
        titleWrap.style.minWidth = "0";
        const title = document.createElement("div");
        title.style.fontWeight = "700";
        title.style.fontSize = "14px";
        title.textContent =
          (rec.plateNo ? rec.plateNo + " · " : "") +
          (rec.stake ? (rec.direction || "") + rec.stake : App.Utils.formatDateTime(rec.createdAt) || "算价记录");
        titleWrap.appendChild(title);

        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.fontSize = "12px";
        const metaParts = [App.Utils.formatDateTime(rec.createdAt) || ""];
        metaParts.push(((rec.items || []).length) + " 项");
        if (rec.shiftDate) {
          metaParts.push(rec.shiftDate + (rec.shiftKey ? " " + (shiftNameMap[rec.shiftKey] || "") : ""));
        }
        sub.textContent = metaParts.filter(Boolean).join(" · ");
        titleWrap.appendChild(sub);

        head.appendChild(titleWrap);
        const badgeWrap = App.UI.el("div", { className: "badge-row" });
        const isClosed = rec.claimStatus === "已赔付结案";
        badgeWrap.appendChild(App.UI.createBadge(isClosed ? "已结案" : "待索赔", isClosed ? "success" : "warning"));
        if (rec.isInsurance) {
          badgeWrap.appendChild(App.UI.createBadge(rec.insuranceSettled ? "保险已理赔" : "保险理赔中", rec.insuranceSettled ? "success" : "primary"));
        }
        badgeWrap.appendChild(App.UI.createBadge("¥ " + App.Utils.formatMoney(rec.totalAmount), "primary"));
        head.appendChild(badgeWrap);
        card.appendChild(head);

        if (rec.partyName || rec.partyPhone) {
          const pInfo = document.createElement("div");
          pInfo.className = "text-muted";
          pInfo.style.fontSize = "12px";
          pInfo.style.marginBottom = "4px";
          pInfo.textContent =
            "当事人：" +
            [rec.partyName, rec.partyGender, rec.partyAge ? rec.partyAge + "岁" : "", rec.partyPhone]
              .filter(Boolean)
              .join(" · ");
          card.appendChild(pInfo);
        }

        const recIdDocs = Array.isArray(rec.idDocIds) ? rec.idDocIds : [];
        const recLicDocs = Array.isArray(rec.licenseDocIds) ? rec.licenseDocIds : [];
        if (recIdDocs.length > 0 || recLicDocs.length > 0) {
          const docsWrap = document.createElement("div");
          docsWrap.style.marginBottom = "6px";
          if (recIdDocs.length > 0) {
            docsWrap.appendChild(createDocThumbGrid(recIdDocs, "身份证照片"));
          }
          if (recLicDocs.length > 0) {
            docsWrap.appendChild(createDocThumbGrid(recLicDocs, "驾驶证/行驶证照片"));
          }
          card.appendChild(docsWrap);
        }

        if (rec.note) {
          const noteEl = document.createElement("div");
          noteEl.className = "text-muted";
          noteEl.style.fontSize = "12px";
          noteEl.style.marginBottom = "6px";
          noteEl.textContent = "备注：" + rec.note;
          card.appendChild(noteEl);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.paddingTop = "6px";

        const toggleCloseBtn = App.UI.el("button", {
          type: "button",
          className: rec.claimStatus === "已赔付结案" ? "btn btn-sm btn-outline" : "btn btn-sm btn-primary",
          onclick: function () {
            rec.claimStatus = rec.claimStatus === "已赔付结案" ? "待索赔" : "已赔付结案";
            rec.updatedAt = Date.now();
            if (rec.claimStatus === "已赔付结案" && typeof App.runSilentCasePiiPurge === "function") {
              App.runSilentCasePiiPurge();
            }
            App.commitData();
            renderList();
            App.UI.showToast(rec.claimStatus === "已赔付结案" ? "已标记为已赔付结案" : "已恢复为待索赔", "success");
          }
        }, rec.claimStatus === "已赔付结案" ? "撤回结案" : "标记结案");
        ops.appendChild(toggleCloseBtn);

        if (rec.isInsurance) {
          const toggleInsBtn = App.UI.el("button", {
            type: "button",
            className: rec.insuranceSettled ? "btn btn-sm btn-outline" : "btn btn-sm btn-secondary",
            onclick: function () {
              rec.insuranceSettled = !rec.insuranceSettled;
              rec.updatedAt = Date.now();
              App.commitData();
              renderList();
              App.UI.showToast(rec.insuranceSettled ? "已标记为保险已理赔" : "已改为保险理赔中", "success");
            }
          }, rec.insuranceSettled ? "取消已理赔" : "标记已理赔");
          ops.appendChild(toggleInsBtn);
        }

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-secondary";
        copyBtn.textContent = "复制汇总与笔录";
        copyBtn.addEventListener("click", function () {
          _comp().openSummaryExportModal(rec);
        });

        const exportDocBtn = document.createElement("button");
        exportDocBtn.type = "button";
        exportDocBtn.className = "btn btn-sm btn-outline";
        if (rec.piiPurgedAt) {
          exportDocBtn.textContent = "已消隐不可导";
          exportDocBtn.disabled = true;
        } else {
          exportDocBtn.textContent = "导出文书 (.zip)";
          exportDocBtn.addEventListener("click", function () {
            const mod = App.Modules && App.Modules["case-doc-export-modal"];
            if (mod && typeof mod.openCaseDocExportModal === "function") {
              mod.openCaseDocExportModal(rec);
            } else {
              App.UI.showToast("文书导出弹窗尚未加载", "error");
            }
          });
        }

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "载入继续编辑";
        editBtn.addEventListener("click", function () {
          if (typeof closeModal === "function") {
            closeModal();
          }
          _comp().loadRecordIntoDraft(rec);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "确认删除",
            "确定要删除这条赔补偿记录吗？删除后将同步扣减本班路产赔偿统计及法律文书计数。",
            { confirmText: "删除", danger: true }
          ).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const curData = App.getData();
            const removedDate = rec.shiftDate || "";
            const removedShiftKey = rec.shiftKey || "";
            curData.compensations = (curData.compensations || []).filter(function (c) {
              return c.id !== rec.id;
            });
            if (rec.id && App.Sync && typeof App.Sync.recordTombstone === "function") {
              App.Sync.recordTombstone(rec.id);
            }
            if (App.ImageStore && typeof App.ImageStore.deleteCaseDocImagesByCase === "function") {
              App.ImageStore.deleteCaseDocImagesByCase(rec.id).catch(function () {});
            }
            const shiftMod = App.Modules && App.Modules["shift-stats"];
            if (removedDate && removedShiftKey && shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
              shiftMod.syncCompensationToShiftLogs(removedDate, removedShiftKey);
            }
            App.commitData();
            renderList();
            App.UI.showToast(
              removedDate ? "已删除记录，并同步扣减本班赔偿及法律文书" : "已删除记录",
              "info"
            );
          });
        });

        ops.appendChild(copyBtn);
        ops.appendChild(exportDocBtn);
        ops.appendChild(editBtn);
        ops.appendChild(delBtn);
        card.appendChild(ops);
        body.appendChild(card);
      });
    }

    renderList();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";
    closeModal = App.UI.openModal({
      title: "已保存赔补偿记录",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", closeModal);
  }

  App.Modules = App.Modules || {};
  App.Modules["compensation-saved-records"] = {
    openSavedRecordsModal: openSavedRecordsModal
  };
})(window);
