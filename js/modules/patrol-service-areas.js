/**
 * 服务区配置管理、常态达标打卡与隐患整改通知模块。
 * 拆出自 patrol-checks.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  let saFilter = "all"; // "all" | "pending"（待整改） | "shift"（本班记录）
  function _pc() { return (App.Modules && App.Modules["patrol-checks"]) || {}; }
  function getServiceAreaLogs() { return _pc().getServiceAreaLogs ? _pc().getServiceAreaLogs() : []; }
  function getShiftCtx() { return _pc().getShiftCtx ? _pc().getShiftCtx() : { date: "", shiftKey: "morning", shiftName: "早班" }; }
  function shortNow(d) { return _pc().shortNow ? _pc().shortNow(d) : ""; }

  function toDateTimeLocalStr(val) {
    if (!val && val !== 0) return "";
    let d = null;
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      d = new Date(val);
    } else if (typeof val === "string") {
      const s = val.trim();
      const iso = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
      if (iso) return iso[1] + "T" + iso[2];
      const parsed = Date.parse(s.replace(/\//g, "-"));
      if (Number.isFinite(parsed) && parsed > 0) d = new Date(parsed);
    }
    if (!d || Number.isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + "T" +
      String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0");
  }

  function resolveLogFoundAtLocal(log) {
    if (!log) return "";
    if (log.foundAt) {
      const v = toDateTimeLocalStr(log.foundAt);
      if (v) return v;
    }
    if (log.createdAt) {
      const v = toDateTimeLocalStr(Number(log.createdAt) || log.createdAt);
      if (v) return v;
    }
    if (log.shiftDate && log.checkedAt) {
      const tm = String(log.checkedAt).match(/(\d{1,2}:\d{2})/);
      if (tm) return log.shiftDate + "T" + tm[1].padStart(5, "0");
    }
    return log.shiftDate ? (log.shiftDate + "T00:00") : "";
  }

  function formatDisplayDateTime(localOrTs) {
    const loc = toDateTimeLocalStr(localOrTs);
    return loc ? loc.replace("T", " ") : "";
  }

  function localStrToMs(localStr) {
    if (!localStr) return 0;
    const ms = Date.parse(String(localStr).replace("T", " ").replace(/-/g, "/"));
    return Number.isFinite(ms) ? ms : 0;
  }

  function formatCompactServiceAreaName(rawName) {
    const cleaned = String(rawName || "")
      .replace(/服务区|停车区/g, "")
      .replace(/[（(]\s*([^）)]+?)\s*[）)]/g, " · $1")
      .replace(/(南区|北区|东区|西区|上行|下行)$/g, function (m, g1, offset, full) {
        if (offset === 0) return m;
        const prev = full.slice(0, offset);
        if (/[·\s]$/.test(prev)) return m;
        return " · " + g1;
      })
      .replace(/\s*·\s*/g, " · ")
      .replace(/^\s*·\s*|\s*·\s*$/g, "")
      .trim();
    return cleaned || String(rawName || "").trim();
  }

  /**
   * 打开「常用服务区/停车区设置」弹窗（独立存入 luzheng_service_areas，适配各中队）。
   * @returns {void}
   */
  function openServiceAreaManagerModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：广宁服务区、怀集服务区、古水停车区";

    const row2 = document.createElement("div");
    row2.className = "form-row-2";
    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "选填，如 2645000 → K2645+000";
    if (App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
      App.RoadFeatures.bindStakeAutoFormat(stakeInput, { mode: "single" });
    }

    const dirSelect = document.createElement("select");
    dirSelect.className = "form-control";
    ["双向", "广州方向", "广西方向"].forEach(function (d) {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      dirSelect.appendChild(opt);
    });

    row2.appendChild(App.UI.createFormGroup("对应桩号（选填）", stakeInput));
    row2.appendChild(App.UI.createFormGroup("方向", dirSelect));

    const splitLabel = document.createElement("label");
    splitLabel.className = "inline-check-row";
    splitLabel.style.margin = "2px 0 10px";
    const splitCb = document.createElement("input");
    splitCb.type = "checkbox";
    splitCb.className = "routine-checkbox";
    splitCb.style.marginTop = "0";
    splitCb.checked = true;
    const splitTxt = document.createElement("span");
    splitTxt.textContent = "自动生成南区、北区（如：龙甫服务区 → 南区 / 北区，自动防重）";
    splitLabel.appendChild(splitCb);
    splitLabel.appendChild(splitTxt);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加常用服务区";

    addCard.appendChild(App.UI.createFormGroup("服务区 / 停车区名称", nameInput));
    addCard.appendChild(row2);
    addCard.appendChild(splitLabel);
    addCard.appendChild(addBtn);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const list = App.getServiceAreas ? App.getServiceAreas().slice() : [];
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂未配置常用服务区", "添加本中队辖区服务区后，进场检查只需点一下按钮即可完成记录。")
        );
        return;
      }

      list.forEach(function (sa, idx) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = sa.name;
        const meta = document.createElement("div");
        meta.className = "text-muted";
        meta.textContent = [sa.stake || "", sa.direction || "双向"].filter(Boolean).join(" · ");
        info.appendChild(title);
        info.appendChild(meta);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = App.getServiceAreas().filter(function (_, i) {
            return i !== idx;
          });
          App.setServiceAreas(next);
          renderList();
          App.renderCurrentTab();
          App.UI.showToast("已移除该服务区", "info");
        });

        head.appendChild(info);
        head.appendChild(delBtn);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      if (!name) {
        App.UI.showToast("请输入服务区或停车区名称", "warning");
        nameInput.focus();
        return;
      }
      const list = App.getServiceAreas ? App.getServiceAreas().slice() : [];
      const stakeVal = stakeInput.value.trim();
      const shouldSplit = splitCb.checked && !/[南北东西]区/.test(name);

      if (shouldSplit) {
        const candidates = [
          { name: name + "（南区）", direction: "广州方向" },
          { name: name + "（北区）", direction: "广西方向" }
        ];
        let added = 0;
        candidates.forEach(function (c) {
          if (!list.some(function (x) { return x.name === c.name; })) {
            list.push({
              id: App.Utils.generateId("sa"),
              name: c.name,
              stake: stakeVal,
              direction: c.direction
            });
            added += 1;
          }
        });
        if (added === 0) {
          App.UI.showToast(name + " 的南区、北区均已在列表中", "warning");
          return;
        }
        App.setServiceAreas(list);
        nameInput.value = "";
        stakeInput.value = "";
        renderList();
        App.renderCurrentTab();
        App.UI.showToast("已自动添加 " + name + "（南区 / 北区）", "success");
        return;
      }

      if (list.some(function (x) { return x.name === name; })) {
        App.UI.showToast("该服务区已在列表中", "warning");
        return;
      }
      list.push({
        id: App.Utils.generateId("sa"),
        name: name,
        stake: stakeVal,
        direction: dirSelect.value
      });
      App.setServiceAreas(list);
      nameInput.value = "";
      stakeInput.value = "";
      renderList();
      App.renderCurrentTab();
      App.UI.showToast("已添加常用服务区：" + name, "success");
    });

    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "常用服务区 / 停车区设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  function nowHHMM(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function extractHHMM(val) {
    if (!val) return "";
    const m = String(val).match(/(\d{1,2}:\d{2})/);
    if (!m) return "";
    const parts = m[1].split(":");
    return String(parts[0]).padStart(2, "0") + ":" + parts[1];
  }

  function formatServiceAreaTimeRange(log) {
    if (!log) return "";
    const arr = extractHHMM(log.arrivedAt);
    const dep = extractHHMM(log.departedAt);
    if (log.inProgress && arr) {
      return "到达 " + arr;
    }
    if (arr && dep) {
      return arr === dep ? arr : (arr + "–" + dep);
    }
    if (dep) return dep;
    if (arr) return arr;
    return extractHHMM(log.checkedAt);
  }

  function getLatestShiftAreaLog(areaName, ctx, logs) {
    const list = Array.isArray(logs) ? logs : getServiceAreaLogs();
    const sameShift = list.filter(function (l) {
      return l && l.areaName === areaName && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
    });
    if (sameShift.length === 0) return null;
    const inProg = sameShift.find(function (l) { return Boolean(l.inProgress); });
    return inProg || sameShift[0];
  }

  function markServiceAreaArrival(area) {
    const ctx = getShiftCtx();
    const logs = getServiceAreaLogs();
    const now = Date.now();
    const timeStr = shortNow();
    const hhmm = nowHHMM(new Date(now));

    const inProg = logs.find(function (l) {
      return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey && l.inProgress;
    });
    if (inProg) {
      inProg.arrivedAt = hhmm;
      inProg.arrivedAtMs = now;
      inProg.checkedAt = timeStr;
      inProg.updatedAt = now;
    } else {
      logs.unshift({
        id: App.Utils.generateId("salog"),
        areaName: area.name,
        stake: area.stake || "",
        direction: area.direction || "双向",
        shiftDate: ctx.date,
        shiftKey: ctx.shiftKey,
        checkedAt: timeStr,
        arrivedAt: hhmm,
        arrivedAtMs: now,
        departedAt: "",
        departedAtMs: 0,
        inProgress: true,
        hasIssue: false,
        problem: "",
        rectifyDemand: "",
        rectifyStatus: "检查中",
        linkedIssueId: "",
        imageIds: [],
        createdAt: now,
        updatedAt: now
      });
    }

    App.commitData();
    App.UI.showToast("已记录到达「" + area.name + "」" + hhmm + "，再次点击发群", "info");
  }

  function cancelServiceAreaArrival(log) {
    if (!log) return;
    const targetIdStr = String(log.id || "");
    const d = App.getData();
    d.serviceAreaLogs = getServiceAreaLogs().filter(function (x) {
      return String((x && x.id) || "") !== targetIdStr;
    });
    if (targetIdStr && App.Sync && typeof App.Sync.recordTombstone === "function") {
      App.Sync.recordTombstone(targetIdStr);
    }
    App.commitData();
    App.UI.showToast("已撤销到达记录", "info");
  }

  /**
   * 服务区一键记录「巡查正常」（不自动勾选 26 项外业清单）。
   * 若本班已有该服务区的“检查中”记录则自动补全结束时间形成检查时间段；
   * 若本班已有“正常”记录则更新时间，避免同班重复堆叠空记录。
   * @param {{name: string, stake?: string, direction?: string}} area - 服务区配置
   * @returns {void}
   */
  function markServiceAreaNormal(area) {
    const ctx = getShiftCtx();
    const logs = getServiceAreaLogs();
    const now = Date.now();
    const timeStr = shortNow();
    const hhmm = nowHHMM(new Date(now));

    const inProg = logs.find(function (l) {
      return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey && l.inProgress;
    });
    const existingSameShift = inProg || logs.find(function (l) {
      return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey && !l.hasIssue;
    });

    if (existingSameShift) {
      existingSameShift.checkedAt = timeStr;
      existingSameShift.departedAt = hhmm;
      existingSameShift.departedAtMs = now;
      existingSameShift.inProgress = false;
      existingSameShift.rectifyStatus = "正常";
      if (!existingSameShift.arrivedAt) {
        existingSameShift.arrivedAt = hhmm;
        existingSameShift.arrivedAtMs = now;
      }
      existingSameShift.updatedAt = now;
    } else {
      logs.unshift({
        id: App.Utils.generateId("salog"),
        areaName: area.name,
        stake: area.stake || "",
        direction: area.direction || "双向",
        shiftDate: ctx.date,
        shiftKey: ctx.shiftKey,
        checkedAt: timeStr,
        arrivedAt: hhmm,
        arrivedAtMs: now,
        departedAt: hhmm,
        departedAtMs: now,
        inProgress: false,
        hasIssue: false,
        problem: "",
        rectifyDemand: "",
        rectifyStatus: "正常",
        linkedIssueId: "",
        imageIds: [],
        createdAt: now,
        updatedAt: now
      });
    }

    App.commitData();
    App.UI.showToast("已记录「" + area.name + "」本班巡查正常", "success");
  }

  /**
   * 打开服务区「发现问题整改」精简弹窗（去掉胶囊点检，只保留问题与整改功能，支持同步转事件跟踪）。
   * @param {{name?: string, stake?: string, direction?: string} | null} presetArea - 预选服务区
   * @param {object | null} [existingLog=null] - 编辑已有记录
   * @returns {void}
   */
  function openServiceAreaRectifyModal(presetArea, existingLog) {
    const isEdit = Boolean(existingLog);
    const form = document.createElement("div");
    const managedAreas = App.getServiceAreas ? App.getServiceAreas() : [];

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "输入或点选下方常用服务区名称";
    nameInput.value = isEdit ? existingLog.areaName || "" : (presetArea && presetArea.name) || "";
    const nameGroup = App.UI.createFormGroup("服务区 / 停车区", nameInput, { required: true });

    if (!isEdit && managedAreas.length > 0) {
      const quickBar = document.createElement("div");
      quickBar.className = "quick-tags-box";
      managedAreas.forEach(function (sa) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-tag-btn";
        chip.textContent = sa.name;
        chip.addEventListener("click", function () {
          nameInput.value = sa.name;
        });
        quickBar.appendChild(chip);
      });
      nameGroup.appendChild(quickBar);
    }
    form.appendChild(nameGroup);

    const problemInput = document.createElement("textarea");
    problemInput.className = "form-control";
    problemInput.rows = 3;
    problemInput.placeholder = "填写发现的问题（如：无障碍卫生间扶手松动、后场区隔离栅破损、危化品车违停、消防通道被占）...";
    problemInput.value = isEdit ? existingLog.problem || "" : "";
    form.appendChild(App.UI.createFormGroup("存在问题", problemInput, { required: true }));

    const demandInput = document.createElement("input");
    demandInput.type = "text";
    demandInput.className = "form-control";
    demandInput.placeholder = "选填，如：已通知服务区经理限期整改 / 现场已劝离";
    demandInput.value = isEdit ? existingLog.rectifyDemand || "" : "";
    form.appendChild(App.UI.createFormGroup("整改要求 / 现场处置（选填）", demandInput));

    const statusSelect = document.createElement("select");
    statusSelect.className = "form-control";
    [
      { value: "待整改", label: "待整改（需后续复查闭环）" },
      { value: "已整改", label: "已整改（现场已立整立改）" }
    ].forEach(function (optCfg) {
      const opt = document.createElement("option");
      opt.value = optCfg.value;
      opt.textContent = optCfg.label;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = isEdit && existingLog.rectifyStatus === "已整改" ? "已整改" : "待整改";
    form.appendChild(App.UI.createFormGroup("当前整改状态", statusSelect));

    // 发现时间 + 闭环时间（支持手动修改/补录；待整改时闭环时间置空禁用）
    const timeRow = document.createElement("div");
    timeRow.className = "form-row-2";
    const foundInput = document.createElement("input");
    foundInput.type = "datetime-local";
    foundInput.className = "form-control";
    foundInput.value = isEdit ? (resolveLogFoundAtLocal(existingLog) || toDateTimeLocalStr(Date.now())) : toDateTimeLocalStr(Date.now());

    const closedInput = document.createElement("input");
    closedInput.type = "datetime-local";
    closedInput.className = "form-control";
    closedInput.value = (isEdit && existingLog.rectifyStatus === "已整改" && existingLog.closedAt)
      ? toDateTimeLocalStr(existingLog.closedAt)
      : "";
    closedInput.disabled = statusSelect.value !== "已整改";

    const timeErrEl = document.createElement("div");
    timeErrEl.style.cssText = "display:none;color:var(--danger,#EF4444);font-size:12px;margin:-4px 0 6px;";
    timeErrEl.textContent = "闭环时间不能早于发现时间";

    timeRow.appendChild(App.UI.createFormGroup("发现时间", foundInput));
    timeRow.appendChild(App.UI.createFormGroup("闭环时间", closedInput));
    form.appendChild(timeRow);
    form.appendChild(timeErrEl);

    let toIssueCb = null;
    let noticeCb = null;
    if (!isEdit) {
      const noticeRow = document.createElement("label");
      noticeRow.className = "inline-check-row";
      noticeRow.style.marginBottom = "8px";
      noticeCb = document.createElement("input");
      noticeCb.type = "checkbox";
      noticeCb.className = "routine-checkbox";
      noticeCb.style.marginTop = "0";
      noticeCb.checked = false;
      const noticeTxt = document.createElement("span");
      noticeTxt.textContent = "开具服务区整改通知书（保存后联动当班统计 +1 份）";
      noticeRow.appendChild(noticeCb);
      noticeRow.appendChild(noticeTxt);
      form.appendChild(noticeRow);

      const toIssueRow = document.createElement("label");
      toIssueRow.className = "inline-check-row";
      toIssueRow.style.marginBottom = "12px";
      toIssueCb = document.createElement("input");
      toIssueCb.type = "checkbox";
      toIssueCb.className = "routine-checkbox";
      toIssueCb.style.marginTop = "0";
      toIssueCb.checked = false;
      const toIssueTxt = document.createElement("span");
      toIssueTxt.textContent = "同步转入「事件跟踪」持续盯办（选填）";
      toIssueRow.appendChild(toIssueCb);
      toIssueRow.appendChild(toIssueTxt);
      form.appendChild(toIssueRow);
    }

    statusSelect.addEventListener("change", function () {
      timeErrEl.style.display = "none";
      if (statusSelect.value === "已整改") {
        closedInput.disabled = false;
        if (!closedInput.value) closedInput.value = toDateTimeLocalStr(Date.now());
        if (toIssueCb) toIssueCb.checked = false;
      } else {
        closedInput.value = "";
        closedInput.disabled = true;
        App.UI.showToast("已切回待整改，闭环时间已清空", "info");
      }
    });
    foundInput.addEventListener("input", function () { timeErrEl.style.display = "none"; });
    closedInput.addEventListener("input", function () { timeErrEl.style.display = "none"; });

    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingLog.imageIds : [],
      label: "现场问题照片（选填，最多 6 张）"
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
    saveBtn.textContent = isEdit ? "保存修改" : "保存整改记录";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑服务区问题整改" : "服务区问题整改登记",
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
        App.UI.showToast("照片正在压缩保存，请稍候", "warning");
        return;
      }
      const areaName = nameInput.value.trim();
      if (!areaName) {
        App.UI.showToast("请填写服务区名称", "warning");
        nameInput.focus();
        return;
      }
      const problem = problemInput.value.trim();
      if (!problem) {
        App.UI.showToast("请填写存在问题", "warning");
        problemInput.focus();
        return;
      }

      const demand = demandInput.value.trim();
      const rectStatus = statusSelect.value === "已整改" ? "已整改" : "待整改";
      const foundAtVal = foundInput.value || toDateTimeLocalStr(Date.now());
      const closedAtVal = rectStatus === "已整改" ? (closedInput.value || toDateTimeLocalStr(Date.now())) : "";
      if (closedAtVal && localStrToMs(closedAtVal) < localStrToMs(foundAtVal)) {
        timeErrEl.style.display = "block";
        App.UI.showToast("闭环时间不能早于发现时间", "warning");
        return;
      }
      const ctx = getShiftCtx();
      const now = Date.now();
      const timeStr = shortNow();
      const matchedArea = managedAreas.find(function (x) { return x.name === areaName; });
      const stake = isEdit ? existingLog.stake || "" : (presetArea && presetArea.stake) || (matchedArea && matchedArea.stake) || "";
      const direction = isEdit
        ? existingLog.direction || ""
        : (presetArea && presetArea.direction) || (matchedArea && matchedArea.direction) || "双向";

      if (isEdit) {
        existingLog.areaName = areaName;
        existingLog.problem = problem;
        existingLog.rectifyDemand = demand;
        existingLog.hasIssue = true;
        existingLog.foundAt = foundAtVal;
        existingLog.closedAt = closedAtVal;
        existingLog.rectifyStatus = rectStatus;
        existingLog.imageIds = imagePicker.getImageIds();
        existingLog.updatedAt = now;
      } else {
        let linkedIssueId = "";
        if (toIssueCb && toIssueCb.checked) {
          if (App.ActionBus && typeof App.ActionBus.createLinkedIssue === "function") {
            const created = App.ActionBus.createLinkedIssue({
              description: "[" + areaName + "] " + problem,
              stake: stake,
              source: "现场巡查",
              status: rectStatus === "已整改" ? "已闭环" : "跟进中",
              note: demand ? "整改要求：" + demand : "",
              eventTypes: ["服务区"],
              responsibleDept: "服务区物业"
            });
            if (created) {
              linkedIssueId = created.id;
              if (demand) {
                created.progressLogs = [{ id: App.Utils.generateId("prg"), time: timeStr, text: demand }];
              }
              if (rectStatus === "已整改") created.closedAt = now;
            }
          } else {
            const data = App.getData();
            linkedIssueId = App.Utils.generateId("issue");
            data.issues.unshift({
              id: linkedIssueId,
              description: "[" + areaName + "] " + problem,
              stake: stake,
              source: "现场巡查",
              status: rectStatus === "已整改" ? "已闭环" : "跟进中",
              note: demand ? "整改要求：" + demand : "",
              autoTags: ["服务区"],
              eventTypes: [],
              remindAt: "",
              imageIds: [],
              progressLogs: demand ? [{ id: App.Utils.generateId("prg"), time: timeStr, text: demand }] : [],
              closedAt: rectStatus === "已整改" ? now : "",
              createdAt: localStrToMs(foundAtVal) || now,
              updatedAt: now
            });
          }
        }

        const issuedNotice = Boolean(noticeCb && noticeCb.checked);
        const nowHHMMStr = nowHHMM(new Date(now));
        const inProgIdx = getServiceAreaLogs().findIndex(function (l) {
          return l && l.areaName === areaName && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey && l.inProgress;
        });
        let inheritedArrivedAt = nowHHMMStr;
        let inheritedArrivedAtMs = now;
        if (inProgIdx >= 0) {
          const oldInProg = getServiceAreaLogs()[inProgIdx];
          if (oldInProg && oldInProg.arrivedAt) {
            inheritedArrivedAt = oldInProg.arrivedAt;
            inheritedArrivedAtMs = oldInProg.arrivedAtMs || now;
          }
          getServiceAreaLogs().splice(inProgIdx, 1);
          if (oldInProg && oldInProg.id && App.Sync && typeof App.Sync.recordTombstone === "function") {
            App.Sync.recordTombstone(String(oldInProg.id));
          }
        }
        getServiceAreaLogs().unshift({
          id: App.Utils.generateId("salog"),
          areaName: areaName,
          stake: stake,
          direction: direction,
          shiftDate: ctx.date,
          shiftKey: ctx.shiftKey,
          checkedAt: timeStr,
          arrivedAt: inheritedArrivedAt,
          arrivedAtMs: inheritedArrivedAtMs,
          departedAt: nowHHMMStr,
          departedAtMs: now,
          inProgress: false,
          foundAt: foundAtVal,
          closedAt: closedAtVal,
          hasIssue: true,
          problem: problem,
          rectifyDemand: demand,
          rectifyStatus: rectStatus,
          issuedNotice: issuedNotice,
          linkedIssueId: linkedIssueId,
          imageIds: imagePicker.getImageIds(),
          createdAt: now,
          updatedAt: now
        });

        if (issuedNotice) {
          const sm = App.Modules && App.Modules["shift-stats"];
          if (sm && typeof sm.adjustServiceAreaNotices === "function") {
            sm.adjustServiceAreaNotices(ctx.date, ctx.shiftKey, 1);
          }
        }
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(
        isEdit
          ? "已更新服务区整改记录"
          : Boolean(noticeCb && noticeCb.checked)
            ? "已保存服务区整改记录（当班「服务区整改通知」自动 +1 份）"
            : "已保存服务区问题整改记录",
        "success"
      );
    });

    global.requestAnimationFrame(function () {
      if (!nameInput.value) {
        nameInput.focus();
      } else {
        problemInput.focus();
      }
    });
  }

  // ==================== 交接班文本汇总与跨班施工点输出 ====================

  /**
   * 渲染「服务区检查」子视图（极简：常用服务区一键正常/问题整改 + 整改闭环台账）。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function renderServiceAreaView(wrap) {
    const areas = App.getServiceAreas ? App.getServiceAreas() : [];
    const logs = getServiceAreaLogs();
    const ctx = getShiftCtx();

    // 1. 常用服务区快捷点检卡片
    const presetCard = document.createElement("section");
    presetCard.className = "card";

    const head = document.createElement("div");
    head.className = "card-header";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = "辖区服务区快捷记录";

    const headOps = document.createElement("div");
    headOps.className = "badge-row";

    const addRectBtn = document.createElement("button");
    addRectBtn.type = "button";
    addRectBtn.className = "btn btn-sm btn-danger-outline";
    addRectBtn.textContent = "+ 问题整改";
    addRectBtn.addEventListener("click", function () {
      openServiceAreaRectifyModal(null, null);
    });

    const cfgBtn = document.createElement("button");
    cfgBtn.type = "button";
    cfgBtn.className = "btn btn-sm btn-outline";
    cfgBtn.textContent = "服务区设置（" + areas.length + "）";
    cfgBtn.addEventListener("click", openServiceAreaManagerModal);

    headOps.appendChild(addRectBtn);
    headOps.appendChild(cfgBtn);
    head.appendChild(title);
    head.appendChild(headOps);
    presetCard.appendChild(head);

    if (areas.length === 0) {
      const emptyTip = document.createElement("p");
      emptyTip.className = "text-muted";
      emptyTip.style.margin = "0 0 10px";
      emptyTip.textContent = "先在「服务区设置」添加本中队辖区的服务区/停车区，进场巡查时即可一键记录正常或登记问题整改。";
      presetCard.appendChild(emptyTip);

      const quickCfgBtn = document.createElement("button");
      quickCfgBtn.type = "button";
      quickCfgBtn.className = "btn btn-sm btn-primary";
      quickCfgBtn.textContent = "+ 添加本中队常用服务区";
      quickCfgBtn.addEventListener("click", openServiceAreaManagerModal);
      presetCard.appendChild(quickCfgBtn);
    } else {
      // 本班双幅/各服务区防漏状态胶囊条：一眼看清哪一侧已查、哪一侧待查（点待查直接打卡）
      const checkStrip = document.createElement("div");
      checkStrip.className = "chip-scroll-x";
      checkStrip.style.marginBottom = "10px";
      areas.forEach(function (area) {
        const doneThisShift = logs.some(function (l) {
          return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
        });
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "chip-btn" + (doneThisShift ? " is-active" : "");
        pill.textContent = (doneThisShift ? "✓ " : "待查 · ") + area.name;
        pill.title = doneThisShift ? "本班已完成该服务区巡查" : "点击一键记录本班巡查正常";
        pill.addEventListener("click", function () {
          markServiceAreaNormal(area);
        });
        checkStrip.appendChild(pill);
      });
      presetCard.appendChild(checkStrip);

      const areaGrid = document.createElement("div");
      areaGrid.className = "section-stack";
      areas.forEach(function (area) {
        const shiftLogsForArea = logs.filter(function (l) {
          return l && l.areaName === area.name && l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
        });
        const pendingCount = logs.filter(function (l) {
          return l && l.areaName === area.name && l.hasIssue && l.rectifyStatus === "待整改";
        }).length;

        const row = document.createElement("div");
        row.className = "sa-quick-row";

        const left = document.createElement("div");
        left.className = "sa-quick-info";
        const nameEl = document.createElement("strong");
        nameEl.className = "sa-quick-name";
        nameEl.textContent = area.name;
        left.appendChild(nameEl);

        const subRow = document.createElement("div");
        subRow.className = "badge-row";
        subRow.style.marginTop = "4px";
        if (area.stake || area.direction) {
          const locSpan = document.createElement("span");
          locSpan.className = "text-muted";
          locSpan.textContent = [area.stake, area.direction].filter(Boolean).join(" · ");
          subRow.appendChild(locSpan);
        }
        if (shiftLogsForArea.length > 0) {
          subRow.appendChild(App.UI.createBadge("本班已查 · " + shiftLogsForArea[0].checkedAt, "success"));
        }
        if (pendingCount > 0) {
          subRow.appendChild(App.UI.createBadge("待整改 " + pendingCount, "danger"));
        }
        left.appendChild(subRow);

        const right = document.createElement("div");
        right.className = "badge-row";

        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-primary";
        okBtn.textContent = "巡查正常";
        okBtn.addEventListener("click", function () {
          markServiceAreaNormal(area);
        });

        const okCopyBtn = document.createElement("button");
        okCopyBtn.type = "button";
        okCopyBtn.className = "btn btn-sm btn-outline";
        okCopyBtn.textContent = "打卡发群";
        okCopyBtn.addEventListener("click", function () {
          markServiceAreaNormal(area);
          const msg = buildServiceAreaGroupMsg(area.name);
          if (App.ActionBus && typeof App.ActionBus.copyGroupMessage === "function") {
            App.ActionBus.copyGroupMessage({
              text: msg,
              sendType: "serviceArea",
              label: "服务区巡查",
              stake: area.stake || "",
              direction: area.direction || "",
              successMsg: "已打卡并复制发群：" + area.name
            });
          } else {
            App.Utils.copyText(msg).then(function (ok) {
              App.UI.showToast(ok ? "已打卡并复制发群：" + area.name : "已打卡，复制失败", ok ? "success" : "warning");
            });
          }
        });

        const issueBtn = document.createElement("button");
        issueBtn.type = "button";
        issueBtn.className = "btn btn-sm btn-danger-outline";
        issueBtn.textContent = "问题整改";
        issueBtn.addEventListener("click", function () {
          openServiceAreaRectifyModal(area, null);
        });

        right.appendChild(okBtn);
        right.appendChild(okCopyBtn);
        right.appendChild(issueBtn);
        row.appendChild(left);
        row.appendChild(right);
        areaGrid.appendChild(row);
      });
      presetCard.appendChild(areaGrid);
    }
    wrap.appendChild(presetCard);

    // 2. 服务区问题整改与巡查记录筛选及列表
    const pendingTotal = logs.filter(function (l) { return l.hasIssue && l.rectifyStatus === "待整改"; }).length;
    const shiftTotal = logs.filter(function (l) { return l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey; }).length;

    const filterBar = document.createElement("div");
    filterBar.className = "chip-scroll-x";
    [
      { key: "all", label: "全部记录 (" + logs.length + ")", cls: "" },
      { key: "pending", label: "待整改 (" + pendingTotal + ")", cls: pendingTotal > 0 ? " chip-btn-danger" : "" },
      { key: "shift", label: "本班记录 (" + shiftTotal + ")", cls: "" }
    ].forEach(function (f) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + f.cls + (saFilter === f.key ? " is-active" : "");
      btn.textContent = f.label;
      btn.addEventListener("click", function () {
        saFilter = f.key;
        wrap.textContent = "";
        renderServiceAreaView(wrap);
      });
      filterBar.appendChild(btn);
    });
    wrap.appendChild(filterBar);

    const filteredLogs = logs.filter(function (l) {
      if (saFilter === "pending") {
        return l.hasIssue && l.rectifyStatus === "待整改";
      }
      if (saFilter === "shift") {
        return l.shiftDate === ctx.date && l.shiftKey === ctx.shiftKey;
      }
      return true;
    });

    if (filteredLogs.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState("暂无匹配的服务区记录", "进场巡查无异常点「巡查正常」，发现问题点「问题整改」登记跟进。")
      );
      return;
    }

    filteredLogs.forEach(function (log) {
      const isPending = log.hasIssue && log.rectifyStatus === "待整改";
      const card = document.createElement("article");
      card.className = "card" + (isPending ? " patrol-rectify-card" : "");

      const cHead = document.createElement("div");
      cHead.className = "card-header";
      const isInProgress = Boolean(log.inProgress);
      const bRow = document.createElement("div");
      bRow.className = "badge-row";
      bRow.appendChild(
        App.UI.createBadge(
          isInProgress ? "检查中" : !log.hasIssue ? "巡查正常" : log.rectifyStatus === "已整改" ? "已整改" : "待整改",
          isInProgress ? "warning" : (!log.hasIssue || log.rectifyStatus === "已整改" ? "success" : "danger")
        )
      );
      const areaTitle = document.createElement("strong");
      areaTitle.textContent = log.areaName;
      bRow.appendChild(areaTitle);
      cHead.appendChild(bRow);

      const timeTxt = document.createElement("span");
      timeTxt.className = "text-muted";
      const foundDisp = formatDisplayDateTime(resolveLogFoundAtLocal(log));
      const closedDisp = log.rectifyStatus === "已整改" && log.closedAt ? formatDisplayDateTime(log.closedAt) : "";
      const saRange = formatServiceAreaTimeRange(log);
      if (log.hasIssue) {
        timeTxt.textContent = "发现：" + (foundDisp || log.checkedAt || log.shiftDate || "—") +
          " · 闭环：" + (closedDisp || (isPending ? "未闭环" : "—"));
      } else if (saRange) {
        timeTxt.textContent = (log.shiftDate ? log.shiftDate + " " : "") + (isInProgress ? saRange : ("时段 " + saRange));
      } else {
        timeTxt.textContent = foundDisp || log.checkedAt || log.shiftDate || "";
      }
      cHead.appendChild(timeTxt);
      card.appendChild(cHead);

      if (log.hasIssue) {
        const probP = document.createElement("p");
        probP.className = "card-note";
        probP.style.marginTop = "4px";
        probP.textContent = "存在问题：" + log.problem + (log.rectifyDemand ? "（要求/处置：" + log.rectifyDemand + "）" : "");
        card.appendChild(probP);
      }

      const strip = App.UI.createImageStrip({ imageIds: log.imageIds });
      if (strip) {
        card.appendChild(strip);
      }

      const actions = document.createElement("div");
      actions.className = "card-actions";

      if (isPending) {
        const doneBtn = document.createElement("button");
        doneBtn.type = "button";
        doneBtn.className = "btn btn-sm btn-primary";
        doneBtn.style.minHeight = "36px";
        doneBtn.textContent = "已整改完成";
        doneBtn.addEventListener("click", function () {
          log.rectifyStatus = "已整改";
          log.closedAt = toDateTimeLocalStr(Date.now());
          log.updatedAt = Date.now();
          App.commitData();
          wrap.textContent = "";
          renderServiceAreaView(wrap);
          App.UI.showToast("已标记该服务区问题整改完成", "success");
        });
        actions.appendChild(doneBtn);
      }

      if (log.hasIssue) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.style.minHeight = "36px";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openServiceAreaRectifyModal(null, log);
        });
        actions.appendChild(editBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.style.minHeight = "36px";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        const confirmMsg = "确认删除「" + (log.areaName || "服务区") + "」的该条" +
          (log.hasIssue ? "问题整改记录" : "巡查打卡记录") + "？" +
          (log.issuedNotice ? "\n（将同步扣减当班服务区整改通知书 -1 份）" : "") +
          (log.linkedIssueId ? "\n（如有关联事件跟踪条目将同步移除）" : "");
        App.UI.confirmDialog("删除服务区记录", confirmMsg, {
          confirmText: "确认删除",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          try {
            const targetIdStr = String(log.id || "");
            const d = App.getData();
            d.serviceAreaLogs = getServiceAreaLogs().filter(function (x) {
              return String((x && x.id) || "") !== targetIdStr;
            });
            if (targetIdStr && App.Sync && typeof App.Sync.recordTombstone === "function") {
              App.Sync.recordTombstone(targetIdStr);
            }
            if (log.issuedNotice && log.shiftDate && log.shiftKey) {
              const sm = App.Modules && App.Modules["shift-stats"];
              if (sm && typeof sm.adjustServiceAreaNotices === "function") {
                sm.adjustServiceAreaNotices(log.shiftDate, log.shiftKey, -1);
              }
            }
            if (log.linkedIssueId && Array.isArray(d.issues)) {
              const liStr = String(log.linkedIssueId);
              d.issues = d.issues.filter(function (it) { return String((it && it.id) || "") !== liStr; });
              if (App.Sync && typeof App.Sync.recordTombstone === "function") {
                App.Sync.recordTombstone(liStr);
              }
            }
            App.commitData();
            wrap.textContent = "";
            renderServiceAreaView(wrap);
            App.UI.showToast("已删除该条服务区记录", "info");
          } catch (err) {
            App.UI.showToast("删除失败：" + ((err && err.message) || "未知错误"), "error");
          }
        });
      });
      actions.appendChild(delBtn);

      card.appendChild(actions);
      wrap.appendChild(card);
    });
  }

  const SA_TPL_STORAGE_KEY = "luzheng_sa_msg_templates_v1";
  const DEFAULT_SA_TEMPLATES = [
    {
      id: "sa_tpl_hc_north",
      name: "怀城服务区北区（现场整改）",
      areaHint: "怀城服务区北区",
      text: "结束检查怀城服务区北区，车辆停放有序，保洁和保安在岗，部省站三级调度系统在线。检查发现：第三卫生间有异味，已现场整改完毕，现往广西方向继续巡查。"
    },
    {
      id: "sa_tpl_lf_north",
      name: "龙甫服务区北区（正常）",
      areaHint: "龙甫服务区北区",
      text: "结束对龙甫服务区北区检查，区内卫生良好，车辆停放有序，保洁和保安在岗。掉头往广州方向继续巡查。"
    }
  ];

  function loadServiceAreaTemplates() {
    // 优先从统一「自定义数据库 → 描述库」读取（单源真相，自动随云同步合并）
    if (App.CustomDB && typeof App.CustomDB.getReportTemplates === "function") {
      try {
        const migratedKey = "luzheng_sa_tpl_migrated_to_cdb_v1";
        if (global.localStorage && global.localStorage.getItem(migratedKey) !== "1") {
          const legacyRaw = global.localStorage.getItem(SA_TPL_STORAGE_KEY);
          if (legacyRaw) {
            const legacyParsed = JSON.parse(legacyRaw);
            if (Array.isArray(legacyParsed) && legacyParsed.length > 0 && typeof App.CustomDB.saveReportTemplate === "function") {
              const existingSa = App.CustomDB.getReportTemplates({ sendType: "serviceAreaCheck" }) || [];
              const existingContents = new Set(existingSa.map(function (t) { return String(t.content || "").trim(); }));
              legacyParsed.forEach(function (lt) {
                if (!lt || !String(lt.text || "").trim()) return;
                const txt = String(lt.text).trim();
                if (!existingContents.has(txt)) {
                  existingContents.add(txt);
                  App.CustomDB.saveReportTemplate({
                    sendType: "serviceAreaCheck",
                    name: String(lt.name || lt.areaHint || "服务区检查模板").trim(),
                    content: txt
                  });
                }
              });
            }
          }
          global.localStorage.setItem(migratedKey, "1");
        }
        const cdbList = App.CustomDB.getReportTemplates({ sendType: "serviceAreaCheck", enabledOnly: true }) || [];
        if (cdbList.length > 0) {
          return cdbList.map(function (t) {
            return {
              id: t.id,
              name: t.name || "服务区检查模板",
              areaHint: t.areaHint || "",
              text: t.content || ""
            };
          }).filter(function (t) { return t.text.trim(); });
        }
      } catch (_) {}
    }
    try {
      const raw = global.localStorage ? global.localStorage.getItem(SA_TPL_STORAGE_KEY) : null;
      if (!raw) return DEFAULT_SA_TEMPLATES.map(function (t) { return Object.assign({}, t); });
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return DEFAULT_SA_TEMPLATES.map(function (t) { return Object.assign({}, t); });
      }
      return parsed.filter(function (t) { return t && typeof t.text === "string" && t.text.trim(); });
    } catch (_) {
      return DEFAULT_SA_TEMPLATES.map(function (t) { return Object.assign({}, t); });
    }
  }

  function saveServiceAreaTemplates(list) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(SA_TPL_STORAGE_KEY, JSON.stringify(list));
      }
    } catch (_) {}
  }

  function buildServiceAreaGroupMsg(areaName) {
    const cleanName = String(areaName || "").trim();
    if (cleanName) {
      const tpls = loadServiceAreaTemplates();
      const matched = tpls.find(function (t) {
        return (t.areaHint && t.areaHint === cleanName) ||
          (t.name && t.name.indexOf(cleanName) === 0);
      });
      if (matched && matched.text) {
        return matched.text;
      }
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    return hh + "时" + mm + "分巡查" + cleanName + "，场区交通秩序、消防安全及危化品车停放情况正常。";
  }

  function openServiceAreaTemplatesModal(onChanged) {
    // 统一收口至「自定义数据库 → 描述库」管理（保留旧函数签名兼容所有调用方）
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      App.CustomDB.openManagerModal({ initialGroup: "templates", onChanged: onChanged });
      return;
    }
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";
    const nameIn = document.createElement("input");
    nameIn.type = "text";
    nameIn.className = "form-control";
    nameIn.placeholder = "如：龙甫服务区北区（正常）";
    const areaIn = document.createElement("input");
    areaIn.type = "text";
    areaIn.className = "form-control";
    areaIn.placeholder = "匹配服务区名（选填），如：龙甫服务区北区";
    const textIn = document.createElement("textarea");
    textIn.className = "form-control";
    textIn.rows = 3;
    textIn.placeholder = "输入检查服务区发群模板文案…";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "保存新模板";

    addCard.appendChild(App.UI.createFormGroup("模板名称", nameIn));
    addCard.appendChild(App.UI.createFormGroup("对应服务区（选填，用于自动匹配）", areaIn));
    addCard.appendChild(App.UI.createFormGroup("模板内容", textIn));
    addCard.appendChild(addBtn);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderTplList() {
      listBox.textContent = "";
      const list = loadServiceAreaTemplates();
      if (list.length === 0) {
        listBox.appendChild(App.UI.createEmptyState("暂无模板", "可在上方新增服务区发群模板。"));
        return;
      }
      list.forEach(function (tpl, idx) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "6px";
        const title = document.createElement("strong");
        title.textContent = tpl.name || ("模板 " + (idx + 1));

        const ops = document.createElement("div");
        ops.className = "badge-row";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-outline";
        copyBtn.textContent = "复制";
        copyBtn.addEventListener("click", function () {
          App.Utils.copyText(tpl.text).then(function (ok) {
            App.UI.showToast(ok ? "已复制模板：" + (tpl.name || "") : "复制失败", ok ? "success" : "warning");
          });
        });
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = loadServiceAreaTemplates().filter(function (_, i) { return i !== idx; });
          saveServiceAreaTemplates(next);
          renderTplList();
          if (typeof onChanged === "function") onChanged();
          App.UI.showToast("已删除模板", "info");
        });
        ops.appendChild(copyBtn);
        ops.appendChild(delBtn);
        head.appendChild(title);
        head.appendChild(ops);

        const content = document.createElement("div");
        content.className = "text-muted";
        content.style.cssText = "font-size:13px;line-height:1.55;white-space:pre-wrap;";
        content.textContent = tpl.text;

        card.appendChild(head);
        card.appendChild(content);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const txt = textIn.value.trim();
      if (!txt) {
        App.UI.showToast("请先输入模板内容", "warning");
        textIn.focus();
        return;
      }
      const list = loadServiceAreaTemplates();
      list.unshift({
        id: App.Utils.generateId ? App.Utils.generateId("satpl") : ("satpl_" + Date.now()),
        name: nameIn.value.trim() || (areaIn.value.trim() ? areaIn.value.trim() + "模板" : "服务区检查模板"),
        areaHint: areaIn.value.trim(),
        text: txt
      });
      saveServiceAreaTemplates(list);
      nameIn.value = "";
      areaIn.value = "";
      textIn.value = "";
      renderTplList();
      if (typeof onChanged === "function") onChanged();
      App.UI.showToast("已保存服务区发群模板", "success");
    });

    renderTplList();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline btn-block";
    closeBtn.textContent = "关闭";
    const close = App.UI.openModal({
      title: "服务区检查发群模板",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);
  }

  function openServiceAreaLogsModal() {
    const body = document.createElement("div");
    body.className = "section-stack";
    renderServiceAreaView(body);
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline btn-block";
    closeBtn.textContent = "关闭";
    const close = App.UI.openModal({
      title: "服务区巡查与整改台账",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);
  }

  function openServiceAreaQuickActionModal(area, isCheckedThisShift, activeLog) {
    const body = document.createElement("div");
    body.className = "section-stack";
    const sub = document.createElement("div");
    sub.className = "text-muted";
    sub.style.fontSize = "13px";
    sub.textContent = [area.name, area.stake || "", area.direction || ""].filter(Boolean).join(" · ");
    body.appendChild(sub);

    const isInProgress = Boolean(activeLog && activeLog.inProgress);
    const curHHMM = nowHHMM();
    if (activeLog && (activeLog.arrivedAt || activeLog.departedAt)) {
      const timeBox = document.createElement("div");
      timeBox.className = "sa-modal-time-pill";
      const arr = extractHHMM(activeLog.arrivedAt);
      const dep = isInProgress ? curHHMM : extractHHMM(activeLog.departedAt);
      timeBox.textContent = isInProgress
        ? ("检查时段：" + (arr || curHHMM) + " – " + curHHMM + "（点下方完成并记录结束时间）")
        : ("本班检查时段：" + formatServiceAreaTimeRange(activeLog));
      body.appendChild(timeBox);
    }

    let closeFn = null;
    const okCopyBtn = document.createElement("button");
    okCopyBtn.type = "button";
    okCopyBtn.className = "btn btn-primary btn-block";
    okCopyBtn.textContent = isInProgress
      ? "结束检查 · 正常并复制发群"
      : isCheckedThisShift ? "重新复制发群（正常）" : "巡查正常并复制发群";
    okCopyBtn.addEventListener("click", function () {
      if (closeFn) closeFn();
      markServiceAreaNormal(area);
      const msg = buildServiceAreaGroupMsg(area.name);
      if (App.ActionBus && typeof App.ActionBus.copyGroupMessage === "function") {
        App.ActionBus.copyGroupMessage({
          text: msg,
          sendType: "serviceArea",
          label: "服务区巡查",
          stake: area.stake || "",
          direction: area.direction || "",
          successMsg: "已打卡并复制发群：" + area.name
        });
      } else {
        App.Utils.copyText(msg).then(function (ok) {
          App.UI.showToast(ok ? "已打卡并复制发群：" + area.name : "已打卡，复制失败", ok ? "success" : "warning");
        });
      }
    });

    const okOnlyBtn = document.createElement("button");
    okOnlyBtn.type = "button";
    okOnlyBtn.className = "btn btn-outline btn-block";
    okOnlyBtn.textContent = isInProgress ? "仅结束检查（不发群）" : "仅记录巡查正常";
    okOnlyBtn.addEventListener("click", function () {
      if (closeFn) closeFn();
      markServiceAreaNormal(area);
    });

    const issueBtn = document.createElement("button");
    issueBtn.type = "button";
    issueBtn.className = "btn btn-danger-outline btn-block";
    issueBtn.textContent = "发现问题 · 整改登记";
    issueBtn.addEventListener("click", function () {
      if (closeFn) closeFn();
      openServiceAreaRectifyModal(area, null);
    });

    body.appendChild(okCopyBtn);
    body.appendChild(okOnlyBtn);
    body.appendChild(issueBtn);

    if (isInProgress) {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "btn btn-sm btn-ghost-subtle btn-block";
      undoBtn.textContent = "撤销本次到达时间";
      undoBtn.addEventListener("click", function () {
        if (closeFn) closeFn();
        cancelServiceAreaArrival(activeLog);
      });
      body.appendChild(undoBtn);
    } else if (isCheckedThisShift) {
      const reArriveBtn = document.createElement("button");
      reArriveBtn.type = "button";
      reArriveBtn.className = "btn btn-sm btn-ghost-subtle btn-block";
      reArriveBtn.textContent = "开始新一轮到达打卡";
      reArriveBtn.addEventListener("click", function () {
        if (closeFn) closeFn();
        markServiceAreaArrival(area);
      });
      body.appendChild(reArriveBtn);
    }

    // 快捷发群模板（自动置顶匹配当前服务区）
    const tplWrap = document.createElement("div");
    tplWrap.style.marginTop = "4px";
    const tplHead = document.createElement("div");
    tplHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;";
    const tplTitle = document.createElement("span");
    tplTitle.className = "text-muted";
    tplTitle.style.fontSize = "12px";
    tplTitle.textContent = "常用检查发群模板";
    const manageTplBtn = document.createElement("button");
    manageTplBtn.type = "button";
    manageTplBtn.className = "btn btn-sm btn-ghost-subtle";
    manageTplBtn.style.cssText = "min-height:28px;padding:2px 8px;font-size:12px;";
    manageTplBtn.textContent = "管理/新增模板";
    manageTplBtn.addEventListener("click", function () {
      openServiceAreaTemplatesModal(renderQuickTpls);
    });
    tplHead.appendChild(tplTitle);
    tplHead.appendChild(manageTplBtn);
    tplWrap.appendChild(tplHead);

    const tplListEl = document.createElement("div");
    tplListEl.className = "section-stack";
    tplListEl.style.gap = "6px";
    function renderQuickTpls() {
      tplListEl.textContent = "";
      const allTpls = loadServiceAreaTemplates();
      const sorted = allTpls.slice().sort(function (a, b) {
        const aMatch = (a.areaHint && a.areaHint === area.name) || (a.name && a.name.indexOf(area.name) === 0) ? 1 : 0;
        const bMatch = (b.areaHint && b.areaHint === area.name) || (b.name && b.name.indexOf(area.name) === 0) ? 1 : 0;
        return bMatch - aMatch;
      });
      sorted.forEach(function (tpl) {
        const tb = document.createElement("button");
        tb.type = "button";
        tb.className = "btn btn-sm btn-secondary btn-block";
        tb.style.cssText = "text-align:left;justify-content:flex-start;line-height:1.4;white-space:normal;";
        tb.textContent = "模板发群 · " + (tpl.name || "服务区检查模板");
        tb.addEventListener("click", function () {
          if (closeFn) closeFn();
          markServiceAreaNormal(area);
          if (App.ActionBus && typeof App.ActionBus.copyGroupMessage === "function") {
            App.ActionBus.copyGroupMessage({
              text: tpl.text,
              sendType: "serviceArea",
              label: tpl.name || "服务区巡查",
              stake: area.stake || "",
              direction: area.direction || "",
              successMsg: "已打卡并复制模板：" + (tpl.name || area.name)
            });
          } else {
            App.Utils.copyText(tpl.text).then(function (ok) {
              App.UI.showToast(ok ? "已打卡并复制模板：" + (tpl.name || area.name) : "已打卡，复制失败", ok ? "success" : "warning");
            });
          }
        });
        tplListEl.appendChild(tb);
      });
    }
    renderQuickTpls();
    tplWrap.appendChild(tplListEl);
    body.appendChild(tplWrap);

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost-subtle btn-block";
    cancelBtn.textContent = "取消";
    closeFn = App.UI.openModal({
      title: "服务区快捷打卡",
      bodyEl: body,
      footerEl: cancelBtn
    });
    cancelBtn.addEventListener("click", closeFn);
  }

  /**
   * 创建紧凑单行「服务区打卡」胶囊条（供当班情况与施工检查页共用，替代独立服务区 Tab）。
   * @returns {HTMLDivElement}
   */
  function createCompactServiceAreaRow() {
    const row = document.createElement("div");
    row.className = "sa-compact-row";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "服务区巡查打卡");
    const areas = (App.getServiceAreas ? App.getServiceAreas() : []).filter(function (a) { return a && a.name && a.enabled !== false; });
    const logs = getServiceAreaLogs();
    const ctx = getShiftCtx();
    const pendingTotal = logs.filter(function (l) { return l && l.hasIssue && l.rectifyStatus === "待整改"; }).length;

    if (areas.length === 0) {
      const cfgBtn = document.createElement("button");
      cfgBtn.type = "button";
      cfgBtn.className = "chip-btn";
      cfgBtn.style.cssText = "flex:1;min-height:38px;justify-content:center;white-space:nowrap;";
      cfgBtn.textContent = "点击配置服务区";
      cfgBtn.addEventListener("click", openServiceAreaManagerModal);
      row.appendChild(cfgBtn);
      return row;
    }

    const grid = document.createElement("div");
    grid.className = "sa-compact-grid";
    if (areas.length === 1) {
      grid.style.gridTemplateColumns = "minmax(0, 1fr)";
    } else if (areas.length === 2) {
      grid.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
    } else if (areas.length === 3) {
      grid.style.gridTemplateColumns = "repeat(3, minmax(0, 1fr))";
    } else {
      grid.style.gridTemplateColumns = "repeat(2, minmax(0, 1fr))";
    }

    areas.forEach(function (area) {
      const latestLog = getLatestShiftAreaLog(area.name, ctx, logs);
      const isInProgress = Boolean(latestLog && latestLog.inProgress);
      const checked = Boolean(latestLog && !isInProgress);
      const hasPending = logs.some(function (l) {
        return l && l.areaName === area.name && l.hasIssue && l.rectifyStatus === "待整改";
      });
      const shortName = formatCompactServiceAreaName(area.name);
      const timeRangeTxt = latestLog ? formatServiceAreaTimeRange(latestLog) : "";

      const item = document.createElement("div");
      item.className = "sa-compact-item";

      const chip = document.createElement("button");
      chip.type = "button";
      chip.className =
        "sa-compact-chip " +
        (hasPending ? "is-pending" : isInProgress ? "is-arrived" : checked ? "is-checked" : "is-unchecked");
      chip.setAttribute("aria-pressed", (checked || isInProgress) ? "true" : "false");

      const nameSpan = document.createElement("span");
      nameSpan.className = "sa-compact-chip-name";
      nameSpan.textContent = (hasPending ? "⚠ " : isInProgress ? "● " : checked ? "✓ " : "") + shortName;

      const stateSpan = document.createElement("span");
      stateSpan.className = "sa-compact-chip-state";
      stateSpan.textContent = hasPending ? "待整改" : isInProgress ? "检查中" : checked ? "已查" : "待查";

      chip.appendChild(nameSpan);
      chip.appendChild(stateSpan);
      chip.title = area.name + (
        hasPending ? "（有待整改问题）"
          : isInProgress ? "（已到达，再次点击复制发群并结束检查）"
            : checked ? "（本班已查，点击查看/发群）"
              : "（点击记录到达时间）"
      );
      chip.addEventListener("click", function () {
        if (!latestLog) {
          markServiceAreaArrival(area);
        } else {
          openServiceAreaQuickActionModal(area, checked, latestLog);
        }
      });
      item.appendChild(chip);

      if (timeRangeTxt) {
        const timeEl = document.createElement("div");
        timeEl.className = "sa-compact-time" + (isInProgress ? " is-arrived" : checked ? " is-checked" : "");
        timeEl.textContent = timeRangeTxt;
        item.appendChild(timeEl);
      }

      grid.appendChild(item);
    });
    row.appendChild(grid);

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-sm btn-ghost-subtle sa-compact-more" + (pendingTotal > 0 ? " is-pending" : "");
    moreBtn.textContent = pendingTotal > 0 ? "整改(" + pendingTotal + ")" : "台账 ›";
    moreBtn.title = "打开服务区巡查与整改台账";
    moreBtn.addEventListener("click", function (ev) {
      if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
      openServiceAreaLogsModal();
    });
    row.appendChild(moreBtn);
    return row;
  }

  App.Modules = App.Modules || {};
  App.Modules["patrol-service-areas"] = {
    openServiceAreaManagerModal: openServiceAreaManagerModal,
    markServiceAreaArrival: markServiceAreaArrival,
    markServiceAreaNormal: markServiceAreaNormal,
    formatServiceAreaTimeRange: formatServiceAreaTimeRange,
    openServiceAreaRectifyModal: openServiceAreaRectifyModal,
    openServiceAreaLogsModal: openServiceAreaLogsModal,
    createCompactServiceAreaRow: createCompactServiceAreaRow,
    buildServiceAreaGroupMsg: buildServiceAreaGroupMsg,
    loadServiceAreaTemplates: loadServiceAreaTemplates,
    openServiceAreaTemplatesModal: openServiceAreaTemplatesModal,
    renderServiceAreaView: renderServiceAreaView
  };
})(window);
