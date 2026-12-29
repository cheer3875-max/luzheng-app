/**
 * WPS 18/19 列施工报备表粘贴导入预览与批量入库弹窗。
 * 拆出自 patrol-checks.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _pc() { return (App.Modules && App.Modules["patrol-checks"]) || {}; }

  /**
   * 打开专属「粘贴 WPS 内容」批量识别导入弹窗：
   * 兼容 WPS 表格（Tab \t 分隔多行）与 WPS 文档（空格/标点分隔），移除文件上传入口，
   * 支持解析预览勾选/微调后一键入库，缺失字段标橙色提示不阻断导入。
   * @returns {void}
   */
  function openPasteConstructionModal(prefillText) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.style.fontSize = "13px";
    tip.textContent = "直接从 WPS 表格（选中多行复制）或 WPS 文档中复制粘贴到此处，自动按行/制表符识别（自动跳过表头行）。";
    body.appendChild(tip);

    const textarea = document.createElement("textarea");
    textarea.className = "form-control";
    textarea.rows = 5;
    textarea.placeholder = "直接粘贴 WPS 表格多行或 WPS 文档报备文字…\n示例：K2659+600-K2659+050\t北行\t2026/12/26 7:00-17:30\t中交瑞通路桥养护科技有限公司\t刘耀芳 13925117332\t抢修慢车道桥面伸缩缝";
    body.appendChild(App.UI.createFormGroup("粘贴 WPS 报备内容", textarea, { required: true }));

    const previewBox = document.createElement("div");
    previewBox.className = "section-stack";
    previewBox.hidden = true;
    body.appendChild(previewBox);

    let lastEntries = [];

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const parseBtn = document.createElement("button");
    parseBtn.type = "button";
    parseBtn.className = "btn btn-secondary";
    parseBtn.textContent = "识别预览";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认导入（0 条）";
    confirmBtn.hidden = true;

    function refreshConfirmBtnCount() {
      const count = lastEntries.filter(function (e) { return e.checked; }).length;
      confirmBtn.textContent = "确认导入（" + count + " 条）";
      confirmBtn.disabled = count === 0;
    }

    function renderPreview() {
      previewBox.textContent = "";
      const raw = textarea.value.trim();
      if (!raw) {
        lastEntries = [];
        previewBox.hidden = true;
        confirmBtn.hidden = true;
        return;
      }
      lastEntries = _pc().parseConstructionPlanText(raw).map(function (p) {
        // 不占道/移动作业不做中队桩号强拦截，默认勾选允许导入备查
        const inScope = p.isNonLane ? true : _pc().isStakeInJurisdiction(p.stake);
        return { checked: inScope, inScope: inScope, isNonLane: Boolean(p.isNonLane), data: p };
      });
      if (lastEntries.length === 0) {
        previewBox.hidden = false;
        confirmBtn.hidden = true;
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = "未能识别出有效施工点，请检查粘贴内容。";
        previewBox.appendChild(empty);
        return;
      }
      previewBox.hidden = false;
      confirmBtn.hidden = false;
      refreshConfirmBtnCount();

      const inCount = lastEntries.filter(function (e) { return e.inScope; }).length;
      const outCount = lastEntries.length - inCount;
      const head = document.createElement("div");
      head.style.fontWeight = "700";
      head.style.fontSize = "13px";
      head.textContent =
        "共识别 " + lastEntries.length + " 条，本中队辖区 " + inCount + " 条（已默认勾选），非本中队 " + outCount + " 条（已跳过）";
      previewBox.appendChild(head);

      lastEntries.forEach(function (entry, idx) {
        const p = entry.data;
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "8px 10px";
        card.style.display = "flex";
        card.style.flexDirection = "column";
        card.style.gap = "6px";
        if (!entry.inScope) {
          card.style.opacity = "0.68";
        }

        const topRow = document.createElement("div");
        topRow.style.display = "flex";
        topRow.style.alignItems = "center";
        topRow.style.gap = "6px";
        topRow.style.flexWrap = "wrap";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = entry.checked;
        cb.addEventListener("change", function () {
          entry.checked = cb.checked;
          refreshConfirmBtnCount();
        });

        const dirSel = document.createElement("select");
        dirSel.className = "form-control";
        dirSel.style.width = "92px";
        dirSel.style.padding = "4px 6px";
        dirSel.style.height = "30px";
        dirSel.style.fontSize = "12px";
        ["广州方向", "广西方向", "双向"].forEach(function (d) {
          const o = document.createElement("option");
          o.value = d;
          o.textContent = d;
          dirSel.appendChild(o);
        });
        dirSel.value = p.direction || "广州方向";
        dirSel.addEventListener("change", function () {
          p.direction = dirSel.value;
        });

        const stakeIn = document.createElement("input");
        stakeIn.type = "text";
        stakeIn.className = "form-control";
        stakeIn.placeholder = "桩号（未识别）";
        stakeIn.value = p.stake || "";
        stakeIn.style.flex = "1";
        stakeIn.style.height = "30px";
        stakeIn.style.fontSize = "12px";
        stakeIn.style.padding = "4px 6px";
        if (!p.stake) stakeIn.style.borderColor = "#EA580C";
        stakeIn.addEventListener("input", function () {
          p.stake = stakeIn.value.trim();
        });

        const numTag = document.createElement("span");
        numTag.className = "text-muted";
        numTag.style.fontSize = "12px";
        numTag.style.fontWeight = "700";
        numTag.textContent = "#" + (idx + 1);

        topRow.appendChild(cb);
        topRow.appendChild(numTag);
        if (entry.isNonLane) {
          topRow.appendChild(App.UI.createBadge("不占道·备查", "neutral"));
        } else if (!entry.inScope) {
          topRow.appendChild(App.UI.createBadge("非本中队辖区", "warning"));
        }
        topRow.appendChild(dirSel);
        topRow.appendChild(stakeIn);
        card.appendChild(topRow);

        const titleIn = document.createElement("input");
        titleIn.type = "text";
        titleIn.className = "form-control";
        titleIn.placeholder = "施工内容（未识别，可手动补全）";
        titleIn.value = p.title || "";
        titleIn.style.height = "30px";
        titleIn.style.fontSize = "12px";
        titleIn.style.padding = "4px 6px";
        if (!p.title) titleIn.style.borderColor = "#EA580C";
        titleIn.addEventListener("input", function () {
          p.title = titleIn.value.trim();
        });
        card.appendChild(titleIn);

        const subRow = document.createElement("div");
        subRow.className = "form-row-2";
        const schedIn = document.createElement("input");
        schedIn.type = "text";
        schedIn.className = "form-control";
        schedIn.placeholder = "施工时段（选填）";
        schedIn.value = p.schedule || "";
        schedIn.style.height = "30px";
        schedIn.style.fontSize = "12px";
        schedIn.style.padding = "4px 6px";
        schedIn.addEventListener("input", function () {
          p.schedule = schedIn.value.trim();
        });

        const contrIn = document.createElement("input");
        contrIn.type = "text";
        contrIn.className = "form-control";
        contrIn.placeholder = "施工单位/安全员/电话";
        contrIn.value = p.contractor || "";
        contrIn.style.height = "30px";
        contrIn.style.fontSize = "12px";
        contrIn.style.padding = "4px 6px";
        contrIn.addEventListener("input", function () {
          p.contractor = contrIn.value.trim();
        });
        subRow.appendChild(schedIn);
        subRow.appendChild(contrIn);
        card.appendChild(subRow);

        const missing = [];
        if (!p.stake) missing.push("桩号");
        if (!p.schedule) missing.push("时段");
        if (!p.phone) missing.push("安全员电话");
        if (missing.length > 0) {
          const warn = document.createElement("div");
          warn.style.fontSize = "11px";
          warn.style.color = "#C2410C";
          warn.textContent = "待补全：" + missing.join("、") + "（可先导入后再编辑）";
          card.appendChild(warn);
        }

        previewBox.appendChild(card);
      });
    }

    textarea.addEventListener("paste", function () {
      global.setTimeout(renderPreview, 50);
    });

    footer.appendChild(cancelBtn);
    footer.appendChild(parseBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "粘贴 WPS 施工报备计划",
      bodyEl: body,
      footerEl: footer
    });
    if (typeof prefillText === "string" && prefillText.trim()) {
      textarea.value = prefillText;
      renderPreview();
    }

    cancelBtn.addEventListener("click", close);
    parseBtn.addEventListener("click", function () {
      if (!textarea.value.trim()) {
        App.UI.showToast("请先粘贴 WPS 表格或文档内容", "warning");
        textarea.focus();
        return;
      }
      renderPreview();
    });
    confirmBtn.addEventListener("click", function () {
      const selected = lastEntries.filter(function (e) { return e.checked; }).map(function (e) { return e.data; });
      if (selected.length === 0) {
        App.UI.showToast("请至少勾选 1 条施工点", "warning");
        return;
      }
      const sites = (_pc().getConstructionSites ? _pc().getConstructionSites() : []);
      const now = Date.now();
      selected.forEach(function (p) {
        sites.unshift({
          id: App.Utils.generateId("csite"),
          stake: p.stake || "",
          direction: p.direction || "广州方向",
          title: p.title || "涉路施工作业",
          schedule: p.schedule || "",
          lanes: p.lanes || "",
          company: p.company || "",
          siteLead: p.siteLead || "",
          safetyOfficer: p.safetyOfficer || "",
          phone: p.phone || "",
          workers: p.workers || "",
          vehicles: p.vehicles || "",
          remark: p.remark || "",
          reporter: p.reporter || "",
          isNonLane: Boolean(p.isNonLane),
          jobCategory: p.isNonLane ? "nonLane" : "laneOccupied",
          contractor: p.contractor || "",
          status: p.isNonLane ? "备查" : "未进场",
          entryStatus: "未进场",
          exitStatus: "未撤场",
          lastCheckedAt: "",
          lastCheckShiftDate: "",
          lastCheckShiftKey: "",
          lastCheckResult: "",
          countedShiftTokens: [],
          countedExitShiftTokens: [],
          rectifyLogs: [],
          createdAt: now,
          updatedAt: now
        });
      });
      App.commitData();
      close();
      App.UI.showToast("已批量导入 " + selected.length + " 处施工点", "success");
    });

    global.requestAnimationFrame(function () {
      textarea.focus();
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["patrol-paste-modal"] = {
    openPasteConstructionModal: openPasteConstructionModal
  };
})(window);
