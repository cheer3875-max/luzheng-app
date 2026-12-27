/**
 * 突发事件 / 恶劣天气「一键快报」生成器。
 * 内置 7 类标准快报模板，支持初报 / 续报 / 终报切换，
 * 自动带入当前时间、当班车牌与附近枢纽/隧道/桥梁名称（联动 StakeLibrary），
 * 一键复制发群或同步转入「事件跟踪」。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TEMPLATES = [
    {
      key: "accident",
      label: "事故占道",
      title: "交通事故处置快报",
      laneDefault: "占用超车道，主慢车道缓慢通行",
      actionDefault: "现场已做好安全围蔽与来车预警，协同交警、拯救处置中",
      queueDefault: "后方缓慢通行约 500 米",
      linkStat: "accident"
    },
    {
      key: "debris",
      label: "抛洒物",
      title: "路面抛洒物处置快报",
      laneDefault: "主车道散落异物",
      actionDefault: "路政已做好警戒并清理完毕，道路恢复正常通行",
      queueDefault: "无车辆滞留",
      linkStat: "obstacle"
    },
    {
      key: "flood",
      label: "积水/塌方",
      title: "暴雨积水/边坡险情快报",
      laneDefault: "占用应急车道及慢车道",
      actionDefault: "现场已摆放交通锥警示，通知养护班组携带排水/抢险物资赶赴处置",
      queueDefault: "后方车辆减速有序通行",
      linkStat: ""
    },
    {
      key: "fog",
      label: "团雾",
      title: "团雾低能见度预警快报",
      laneDefault: "双向局部能见度不足 100 米",
      actionDefault: "已开启警灯警报巡逻提示并报监控中心发布情报板预警",
      queueDefault: "暂无事故与滞留",
      linkStat: ""
    },
    {
      key: "fire",
      label: "车辆自燃",
      title: "车辆起火/自燃处置快报",
      laneDefault: "停靠应急车道，临时管控慢车道",
      actionDefault: "已疏散车上人员至护栏外安全区域，联动消防、交警、拯救赴现场扑救",
      queueDefault: "后方间断缓行",
      linkStat: ""
    },
    {
      key: "closure",
      label: "临时封闭",
      title: "临时交通管制快报",
      laneDefault: "主线临时封闭分流",
      actionDefault: "配合交警在前方收费站/互通实施分流管制，做好现场值守提示",
      queueDefault: "请过往司乘提前绕行",
      linkStat: ""
    },
    {
      key: "construction_err",
      label: "施工异常",
      title: "涉路施工异常快报",
      laneDefault: "占道作业区围蔽异常",
      actionDefault: "路政现场已叫停整改，督促施工单位按规范加密锥桶及配齐安全员",
      queueDefault: "对主线通行影响较小",
      linkStat: ""
    }
  ];

  const STAGES = ["初报", "续报", "终报"];

  /**
   * 获取中队默认方向列表（广州方向 / 广西方向 / 双向）。
   * @returns {string[]}
   */
  function getDirOptions() {
    const dm = App.Utils && App.Utils.getDirectionMapping ? App.Utils.getDirectionMapping() : null;
    if (dm && dm.ascLabel && dm.descLabel) {
      return [dm.ascLabel, dm.descLabel, "双向"];
    }
    return ["广州方向", "广西方向", "双向"];
  }

  /**
   * 读取当前当班车牌与班次上下文。
   * @returns {{plate: string, crewName: string, shiftDate: string, shiftKey: string}}
   */
  function getShiftInfo() {
    const sm = App.Modules && App.Modules["shift-stats"];
    const ctx = sm && typeof sm.getCurrentShiftContext === "function" ? sm.getCurrentShiftContext() : null;
    let plate = "";
    try {
      const raw = global.localStorage.getItem("luzheng_shift_draft");
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.vehicles) && d.vehicles.length > 0) {
          const patrol = d.vehicles.find(function (v) { return v && v.role === "patrol"; }) || d.vehicles[0];
          plate = (patrol && (patrol.plate || patrol.name)) || "";
        }
      }
    } catch (_) {
      // 忽略异常
    }
    return {
      plate: plate,
      crewName: (ctx && ctx.crewName) || "",
      shiftDate: (ctx && ctx.date) || App.Utils.formatDateOnly(new Date()),
      shiftKey: (ctx && ctx.shiftKey) || "morning"
    };
  }

  /**
   * 根据输入桩号从全线桩号库联想最近的枢纽/隧道/大桥名称（≤1km 内）。
   * @param {string} stakeText - 桩号文本
   * @returns {string}
   */
  function findNearestLandmark(stakeText) {
    const lib = App.Data && App.Data.StakeLibrary;
    const parseKm = App.Utils && App.Utils.parseExactStake;
    if (!lib || !parseKm) return "";
    const km = parseKm(stakeText);
    if (km === null) return "";
    const all = lib.getSquadStakes("all", { coreOnly: false });
    let best = null;
    let minDiff = 1.0;
    all.forEach(function (item) {
      const ik = parseKm(item.stake);
      if (ik === null) return;
      const diff = Math.abs(ik - km);
      if (diff <= minDiff) {
        minDiff = diff;
        best = item;
      }
    });
    if (!best) return "";
    const m = Math.round(minDiff * 1000);
    return m <= 30 ? best.name : "近" + best.name + "约" + m + "m";
  }

  /**
   * 生成规范的群快报纯文本。
   * @param {object} p - 参数对象
   * @returns {string}
   */
  function buildReportText(p) {
    const lines = ["【" + p.stage + " · " + p.tpl.title + "】"];
    lines.push("时间：" + p.timeText);
    const loc = [p.direction, p.stake, p.landmark ? "（" + p.landmark + "）" : ""].filter(Boolean).join(" ");
    lines.push("地点：" + (loc || "待补桩号"));
    if (p.lane) lines.push("影响：" + p.lane);
    if (p.queue) lines.push("车流：" + p.queue);
    if (p.action) lines.push("处置：" + p.action);
    if (p.eta) lines.push("预计恢复：" + p.eta);
    if (p.plate) lines.push("巡查车：" + p.plate + (p.crewName ? "（" + p.crewName + "）" : ""));
    return lines.join("\n");
  }

  /**
   * 打开「突发事件 / 恶劣天气一键快报」弹窗。
   * @param {object} [prefill] - 可选预填参数 {stake, direction, templateKey}
   * @returns {void}
   */
  function openQuickReportModal(prefill) {
    const pre = prefill || {};
    const shift = getShiftInfo();
    const dirs = getDirOptions();
    let activeTpl = TEMPLATES.find(function (t) { return t.key === pre.templateKey; }) || TEMPLATES[0];
    let activeStage = "初报";
    let activeDir = pre.direction && dirs.indexOf(pre.direction) !== -1 ? pre.direction : dirs[0];

    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 事件类型胶囊
    const tplRow = document.createElement("div");
    tplRow.className = "chip-scroll-x";
    body.appendChild(App.UI.createFormGroup("快报类型", tplRow));

    // 2. 阶段（初报 / 续报 / 终报）与方向
    const stageRow = document.createElement("div");
    stageRow.className = "badge-row";
    const dirRow = document.createElement("div");
    dirRow.className = "badge-row";
    const topGrid = document.createElement("div");
    topGrid.className = "form-row-2";
    topGrid.appendChild(App.UI.createFormGroup("报告阶段", stageRow));
    topGrid.appendChild(App.UI.createFormGroup("行驶方向", dirRow));
    body.appendChild(topGrid);

    // 3. 桩号 + 联想地标 + 时间
    const stakeIn = document.createElement("input");
    stakeIn.type = "text";
    stakeIn.className = "form-control";
    stakeIn.placeholder = "如：K2672+800";
    stakeIn.value = pre.stake || "";

    const timeIn = document.createElement("input");
    timeIn.type = "text";
    timeIn.className = "form-control";
    timeIn.value = App.Utils.formatDateTime(new Date());

    const rowLoc = document.createElement("div");
    rowLoc.className = "form-row-2";
    rowLoc.appendChild(App.UI.createFormGroup("精确桩号", stakeIn));
    rowLoc.appendChild(App.UI.createFormGroup("报告时间", timeIn));
    body.appendChild(rowLoc);

    const landmarkHint = document.createElement("div");
    landmarkHint.className = "text-muted";
    landmarkHint.style.fontSize = "12px";
    body.appendChild(landmarkHint);

    // 4. 影响车道 / 车流 / 处置措施 / 预计恢复
    const laneIn = document.createElement("input");
    laneIn.type = "text";
    laneIn.className = "form-control";
    laneIn.value = activeTpl.laneDefault;

    const queueIn = document.createElement("input");
    queueIn.type = "text";
    queueIn.className = "form-control";
    queueIn.value = activeTpl.queueDefault;

    const actionIn = document.createElement("textarea");
    actionIn.className = "form-control";
    actionIn.rows = 2;
    actionIn.value = activeTpl.actionDefault;

    const etaIn = document.createElement("input");
    etaIn.type = "text";
    etaIn.className = "form-control";
    etaIn.placeholder = "选填，如：约 30 分钟后恢复 / 已恢复正常通行";

    body.appendChild(App.UI.createFormGroup("影响范围 / 占用车道", laneIn));
    body.appendChild(App.UI.createFormGroup("后方车流情况", queueIn));
    body.appendChild(App.UI.createFormGroup("现场处置进展", actionIn));
    body.appendChild(App.UI.createFormGroup("预计恢复时间（选填）", etaIn));

    // 5. 实时预览区
    const previewTa = document.createElement("textarea");
    previewTa.className = "form-control";
    previewTa.rows = 7;
    previewTa.readOnly = true;
    previewTa.style.fontSize = "13px";
    body.appendChild(App.UI.createFormGroup("快报预览（实时生成）", previewTa));

    function updatePreview() {
      const lm = findNearestLandmark(stakeIn.value.trim());
      landmarkHint.textContent = lm ? "📍 自动匹配地标：" + lm : "提示：输入精确桩号（如 K2663+500）自动联想最近隧道/桥梁/互通";
      previewTa.value = buildReportText({
        tpl: activeTpl,
        stage: activeStage,
        direction: activeDir,
        stake: stakeIn.value.trim(),
        landmark: lm,
        timeText: timeIn.value.trim(),
        lane: laneIn.value.trim(),
        queue: queueIn.value.trim(),
        action: actionIn.value.trim(),
        eta: etaIn.value.trim(),
        plate: shift.plate,
        crewName: shift.crewName
      });
    }

    function renderSelectors() {
      tplRow.textContent = "";
      TEMPLATES.forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (activeTpl.key === t.key ? " is-active" : "");
        b.textContent = t.label;
        b.addEventListener("click", function () {
          activeTpl = t;
          laneIn.value = t.laneDefault;
          queueIn.value = t.queueDefault;
          actionIn.value = t.actionDefault;
          renderSelectors();
          updatePreview();
        });
        tplRow.appendChild(b);
      });

      stageRow.textContent = "";
      STAGES.forEach(function (st) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (activeStage === st ? "btn-primary" : "btn-outline");
        b.textContent = st;
        b.addEventListener("click", function () {
          activeStage = st;
          if (st === "终报" && !etaIn.value.trim()) {
            etaIn.value = "已恢复正常通行";
          }
          renderSelectors();
          updatePreview();
        });
        stageRow.appendChild(b);
      });

      dirRow.textContent = "";
      dirs.forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (activeDir === d ? "btn-primary" : "btn-outline");
        b.textContent = d.replace("方向", "");
        b.addEventListener("click", function () {
          activeDir = d;
          renderSelectors();
          updatePreview();
        });
        dirRow.appendChild(b);
      });
    }

    [stakeIn, timeIn, laneIn, queueIn, actionIn, etaIn].forEach(function (inp) {
      inp.addEventListener("input", updatePreview);
    });

    renderSelectors();
    updatePreview();

    const footer = document.createDocumentFragment();
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "复制快报发群";

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "btn btn-secondary";
    syncBtn.textContent = "复制并转事件跟踪";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";

    footer.appendChild(closeBtn);
    footer.appendChild(syncBtn);
    footer.appendChild(copyBtn);

    const close = App.UI.openModal({
      title: "突发事件 / 恶劣天气一键快报",
      bodyEl: body,
      footerEl: footer
    });

    closeBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(previewTa.value).then(function (ok) {
        App.UI.showToast(ok ? "快报已复制，可直接发工作群/监控中心" : "复制失败", ok ? "success" : "error");
      });
    });

    syncBtn.addEventListener("click", function () {
      const text = previewTa.value;
      const lm = findNearestLandmark(stakeIn.value.trim());
      const stakeLabel = [activeDir, stakeIn.value.trim()].filter(Boolean).join("");
      const data = App.getData();
      const now = Date.now();
      data.issues.unshift({
        id: App.Utils.generateId("issue"),
        description:
          "[" + activeTpl.label + "·" + activeStage + "] " +
          (stakeLabel || "全线") +
          (lm ? "（" + lm + "）" : "") +
          " " + (laneIn.value.trim() || actionIn.value.trim()),
        stake: stakeLabel,
        source: "现场巡查",
        status: activeStage === "终报" ? "已闭环" : "跟进中",
        note: actionIn.value.trim(),
        autoTags: [activeTpl.label],
        eventTypes: [activeTpl.label],
        remindAt: "",
        imageIds: [],
        afterImageIds: [],
        shiftTeam: shift.crewName || "",
        progressLogs: [{ id: App.Utils.generateId("pl"), time: App.Utils.shortNow(), text: "已生成并复制" + activeStage + "快报" }],
        closedAt: activeStage === "终报" ? now : "",
        createdAt: now,
        updatedAt: now
      });
      App.commitData();
      App.Utils.copyText(text).then(function (ok) {
        close();
        App.UI.showToast(
          (ok ? "已复制快报" : "快报已保存") + "并同步转入「事件跟踪」",
          "success"
        );
      });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["quick-report"] = {
    TEMPLATES: TEMPLATES,
    buildReportText: buildReportText,
    openQuickReportModal: openQuickReportModal
  };
})(window);
