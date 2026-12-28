(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 获取当前中队与路段自定义配置（带安全默认值）。
   * @returns {object} 中队配置对象
   */
  function getConfig() {
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      return App.Storage.loadSquadSettings();
    }
    return {
      squadName: "",
      myTeam: "",
      jurisdictionMin: "K2658+639",
      jurisdictionMax: "K2706+000",
      speedLimit: 120,
      tunnelSpeedLimit: 80,
      gapNormalKm: 5,
      gapEmergencyKm: 3,
      exitCountsAsCheck: true
    };
  }

  /**
   * 构建仅包含中队配置与基础资源（车辆、路线、服务区、重要桩号）的轻量共享包 JSON，
   * 不包含个人业务记录，方便一/二/三中队各自配好后群内一键同步。
   * @returns {object} 可导出配置包
   */
  function countWeekdayReminders() {
    const map = App.getWeekdayReminders ? App.getWeekdayReminders() : {};
    let total = 0;
    Object.keys(map || {}).forEach(function (k) {
      if (Array.isArray(map[k])) {
        total += map[k].length;
      }
    });
    return total;
  }

  function buildSquadPackagePayload() {
    const pc = App.Modules && App.Modules["patrol-checks"];
    const data = App.getData ? App.getData() : null;
    const ubBase = (data && Array.isArray(data.underBridgeSites) ? data.underBridgeSites : []).map(function (s) {
      return {
        name: s.name || "",
        stake: s.stake || "",
        accessNote: s.accessNote || "",
        contactName: s.contactName || "",
        contactPhone: s.contactPhone || "",
        note: s.note || ""
      };
    });
    return {
      app: "luzheng-squad-config",
      version: 1,
      exportedAt: new Date().toISOString(),
      squadSettings: getConfig(),
      vehicles: App.getVehicles ? App.getVehicles() : [],
      serviceAreas: App.getServiceAreas ? App.getServiceAreas() : [],
      presetRoutes: pc && typeof pc.loadPresetRoutes === "function" ? pc.loadPresetRoutes() : [],
      keyStakes: pc && typeof pc.loadKeyStakes === "function" ? pc.loadKeyStakes() : [],
      weekdayReminders: App.getWeekdayReminders ? App.getWeekdayReminders() : {},
      underBridgeSites: ubBase
    };
  }

  /**
   * 导入中队配置包 JSON（不会覆盖用户已有的事件、施工检查、当班记录等业务数据）。
   * @param {string} jsonText - 配置包 JSON 文本
   * @returns {{settingsUpdated: boolean, vehiclesCount: number, areasCount: number, routesCount: number, stakesCount: number}} 导入摘要
   */
  function applySquadPackageJson(jsonText) {
    if (!jsonText || !jsonText.trim()) {
      throw new Error("配置包文件内容为空");
    }
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("配置包格式无效");
    }
    const pc = App.Modules && App.Modules["patrol-checks"];
    let settingsUpdated = false;
    if (parsed.squadSettings && App.Storage && App.Storage.saveSquadSettings) {
      App.Storage.saveSquadSettings(parsed.squadSettings);
      settingsUpdated = true;
    }
    let vehiclesCount = 0;
    if (Array.isArray(parsed.vehicles) && App.setVehicles) {
      App.setVehicles(parsed.vehicles);
      vehiclesCount = parsed.vehicles.length;
    }
    let areasCount = 0;
    if (Array.isArray(parsed.serviceAreas) && App.setServiceAreas) {
      App.setServiceAreas(parsed.serviceAreas);
      areasCount = parsed.serviceAreas.length;
    }
    let routesCount = 0;
    if (Array.isArray(parsed.presetRoutes) && pc && typeof pc.savePresetRoutes === "function") {
      pc.savePresetRoutes(parsed.presetRoutes);
      routesCount = parsed.presetRoutes.length;
    }
    let stakesCount = 0;
    if (Array.isArray(parsed.keyStakes) && pc && typeof pc.saveKeyStakes === "function") {
      pc.saveKeyStakes(parsed.keyStakes);
      stakesCount = parsed.keyStakes.length;
    }
    let remindersCount = 0;
    if (parsed.weekdayReminders && typeof parsed.weekdayReminders === "object" && App.setWeekdayReminders) {
      const normalized = {};
      ["0", "1", "2", "3", "4", "5", "6"].forEach(function (k) {
        const arr = Array.isArray(parsed.weekdayReminders[k])
          ? parsed.weekdayReminders[k].map(function (s) { return String(s || "").trim(); }).filter(Boolean)
          : [];
        normalized[k] = arr;
        remindersCount += arr.length;
      });
      App.setWeekdayReminders(normalized);
    }
    // 增量导入桥下空间底数（按 桩号+名称 去重，不覆盖本地已有的本月巡查记录）
    let ubAdded = 0;
    if (Array.isArray(parsed.underBridgeSites) && App.getData) {
      const data = App.getData();
      if (!Array.isArray(data.underBridgeSites)) data.underBridgeSites = [];
      const now = Date.now();
      parsed.underBridgeSites.forEach(function (item) {
        if (!item || (!item.name && !item.stake)) return;
        const exists = data.underBridgeSites.some(function (ex) {
          return ex && ex.stake === item.stake && ex.name === item.name;
        });
        if (!exists) {
          data.underBridgeSites.push({
            id: App.Utils.generateId("ub"),
            name: String(item.name || item.stake).trim(),
            stake: String(item.stake || "").trim(),
            accessNote: String(item.accessNote || "").trim(),
            contactName: String(item.contactName || "").trim(),
            contactPhone: String(item.contactPhone || "").trim(),
            note: String(item.note || "").trim(),
            status: "正常",
            hazardDesc: "",
            lastCheckedMonth: "",
            lastCheckedAt: "",
            countedShiftTokens: [],
            imageIds: [],
            createdAt: now,
            updatedAt: now
          });
          ubAdded += 1;
        }
      });
      if (ubAdded > 0 && App.commitData) {
        App.commitData();
      }
    }
    return {
      settingsUpdated: settingsUpdated,
      vehiclesCount: vehiclesCount,
      areasCount: areasCount,
      routesCount: routesCount,
      stakesCount: stakesCount,
      remindersCount: remindersCount,
      ubAdded: ubAdded
    };
  }

  /**
   * 打开「中队与路段自定义设置」弹窗（从「备份/恢复」进入）。
   * 集中管理：中队名称、辖区起止桩号、路段限速、施工间距规则、车辆/路线/服务区/重要桩号快捷入口与中队配置包导出导入。
   * @returns {void}
   */
  function openSquadSettingsModal() {
    const cfg = getConfig();
    const body = document.createElement("div");
    body.className = "section-stack";

    const intro = document.createElement("p");
    intro.className = "text-muted";
    intro.style.margin = "0";
    intro.textContent = "三个中队可分别设置各自的路段属性与基础资源；保存后自动联动「施工审核助手」「标准布设桩号核对器」等模块。";
    body.appendChild(intro);

    // 1. 中队基础属性（构建为默认收起的折叠区，放入下方「中队作业资源管理」内）
    const baseDetails = document.createElement("details");
    baseDetails.className = "issue-collapse-filter";
    baseDetails.style.marginTop = "10px";
    const baseSummary = document.createElement("summary");
    baseSummary.textContent =
      "路段基础属性（" +
      (cfg.squadName || "未设中队") +
      " · " +
      (cfg.speedSplitStake
        ? (cfg.speedBeforeSplit || 100) + "/" + (cfg.speedAfterSplit || 120) + "分界 " + cfg.speedSplitStake
        : "限速 " + (cfg.speedLimit || 120)) +
      " · " +
      (cfg.jurisdictionMin || "K2658+639") +
      "~" +
      (cfg.jurisdictionMax || "K2706+000") +
      "）";
    baseDetails.appendChild(baseSummary);

    const baseCard = document.createElement("div");
    baseCard.style.marginTop = "8px";

    // 一键套用一/二/三中队官方辖区起止桩号与默认限速（数据来自 stake-library.js）
    if (App.Data && App.Data.StakeLibrary && Array.isArray(App.Data.StakeLibrary.SQUADS)) {
      const quickSquadRow = document.createElement("div");
      quickSquadRow.className = "badge-row";
      quickSquadRow.style.marginBottom = "10px";
      const quickLabel = document.createElement("span");
      quickLabel.className = "text-muted";
      quickLabel.style.fontSize = "12px";
      quickLabel.textContent = "一键套用：";
      quickSquadRow.appendChild(quickLabel);
      App.Data.StakeLibrary.SQUADS.forEach(function (sq) {
        const qBtn = document.createElement("button");
        qBtn.type = "button";
        qBtn.className = "btn btn-sm btn-outline";
        qBtn.textContent = sq.name;
        qBtn.title = sq.rangeLabel + "（" + sq.jurisdictionMin + "～" + sq.jurisdictionMax + "）";
        qBtn.addEventListener("click", function () {
          nameInput.value = sq.name;
          minInput.value = sq.jurisdictionMin;
          maxInput.value = sq.jurisdictionMax;
          speedSelect.value = String(sq.speedLimit || 120);
          tunnelSpeedSelect.value = String(sq.tunnelSpeedLimit || 80);
          splitStakeInput.value = sq.speedSplitStake || "";
          if (sq.speedBeforeSplit) beforeSplitSelect.value = String(sq.speedBeforeSplit);
          if (sq.speedAfterSplit) afterSplitSelect.value = String(sq.speedAfterSplit);
          App.UI.showToast("已套用" + sq.name + "辖区范围（" + sq.jurisdictionMin + "～" + sq.jurisdictionMax + "），点底部保存生效", "info");
        });
        quickSquadRow.appendChild(qBtn);
      });
      baseCard.appendChild(quickSquadRow);
    }

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "如：一中队 / 二中队 / 三中队";
    nameInput.value = cfg.squadName || "";

    const teamInput = document.createElement("input");
    teamInput.type = "text";
    teamInput.className = "form-control";
    teamInput.placeholder = "如：钱大勋班组 / 潘晓东班组";
    teamInput.value = cfg.myTeam || "";

    const nameTeamRow = document.createElement("div");
    nameTeamRow.className = "form-row-2";
    nameTeamRow.appendChild(App.UI.createFormGroup("中队名称", nameInput));
    nameTeamRow.appendChild(App.UI.createFormGroup("我的班组（筛选固定工作）", teamInput));
    baseCard.appendChild(nameTeamRow);

    const rangeRow = document.createElement("div");
    rangeRow.className = "form-row-2";
    const minInput = document.createElement("input");
    minInput.type = "text";
    minInput.className = "form-control";
    minInput.placeholder = "如：K2658+639";
    minInput.value = cfg.jurisdictionMin || "";
    const maxInput = document.createElement("input");
    maxInput.type = "text";
    maxInput.className = "form-control";
    maxInput.placeholder = "如：K2706+000";
    maxInput.value = cfg.jurisdictionMax || "";
    rangeRow.appendChild(App.UI.createFormGroup("辖区起点桩号", minInput));
    rangeRow.appendChild(App.UI.createFormGroup("辖区终点桩号", maxInput));
    baseCard.appendChild(rangeRow);

    const speedRow = document.createElement("div");
    speedRow.className = "form-row-2";
    const speedSelect = document.createElement("select");
    speedSelect.className = "form-control";
    [120, 100, 80].forEach(function (v) {
      const opt = document.createElement("option");
      opt.value = String(v);
      opt.textContent = v + " km/h";
      speedSelect.appendChild(opt);
    });
    speedSelect.value = String(cfg.speedLimit || 120);

    const tunnelSpeedSelect = document.createElement("select");
    tunnelSpeedSelect.className = "form-control";
    [100, 80, 60].forEach(function (v) {
      const opt = document.createElement("option");
      opt.value = String(v);
      opt.textContent = v + " km/h";
      tunnelSpeedSelect.appendChild(opt);
    });
    tunnelSpeedSelect.value = String(cfg.tunnelSpeedLimit || 80);

    speedRow.appendChild(App.UI.createFormGroup("常规路段限速（联动布设牌）", speedSelect));
    speedRow.appendChild(App.UI.createFormGroup("隧道限速", tunnelSpeedSelect));
    baseCard.appendChild(speedRow);

    // 120 / 100 限速分界点（选填，适配一中队、三中队等混合限速辖区；三中队示例：四会西站附近 K2671+580）
    const splitStakeInput = document.createElement("input");
    splitStakeInput.type = "text";
    splitStakeInput.className = "form-control";
    splitStakeInput.placeholder = "选填，如：K2671+580（四会西站附近）";
    splitStakeInput.value = cfg.speedSplitStake || "";
    baseCard.appendChild(App.UI.createFormGroup("120/100 限速分界点桩号（选填）", splitStakeInput));

    const splitSpeedRow = document.createElement("div");
    splitSpeedRow.className = "form-row-2";
    const beforeSplitSelect = document.createElement("select");
    beforeSplitSelect.className = "form-control";
    [100, 120, 80].forEach(function (v) {
      const opt = document.createElement("option");
      opt.value = String(v);
      opt.textContent = v + " km/h";
      beforeSplitSelect.appendChild(opt);
    });
    beforeSplitSelect.value = String(cfg.speedBeforeSplit || 100);

    const afterSplitSelect = document.createElement("select");
    afterSplitSelect.className = "form-control";
    [120, 100, 80].forEach(function (v) {
      const opt = document.createElement("option");
      opt.value = String(v);
      opt.textContent = v + " km/h";
      afterSplitSelect.appendChild(opt);
    });
    afterSplitSelect.value = String(cfg.speedAfterSplit || 120);

    splitSpeedRow.appendChild(App.UI.createFormGroup("分界点前限速（小桩号侧）", beforeSplitSelect));
    splitSpeedRow.appendChild(App.UI.createFormGroup("分界点后限速（大桩号侧）", afterSplitSelect));
    baseCard.appendChild(splitSpeedRow);

    const gapRow = document.createElement("div");
    gapRow.className = "form-row-2";
    const gapNormalInput = document.createElement("input");
    gapNormalInput.type = "number";
    gapNormalInput.min = "0";
    gapNormalInput.step = "0.5";
    gapNormalInput.className = "form-control";
    gapNormalInput.value = String(cfg.gapNormalKm);

    const gapEmergencyInput = document.createElement("input");
    gapEmergencyInput.type = "number";
    gapEmergencyInput.min = "0";
    gapEmergencyInput.step = "0.5";
    gapEmergencyInput.className = "form-control";
    gapEmergencyInput.value = String(cfg.gapEmergencyKm);

    gapRow.appendChild(App.UI.createFormGroup("常规施工间距 ≥ (km)", gapNormalInput));
    gapRow.appendChild(App.UI.createFormGroup("抢修施工间距 ≥ (km)", gapEmergencyInput));
    baseCard.appendChild(gapRow);

    const exitCountLabel = document.createElement("label");
    exitCountLabel.className = "inline-check-row";
    const exitCountCb = document.createElement("input");
    exitCountCb.type = "checkbox";
    exitCountCb.className = "routine-checkbox";
    exitCountCb.style.marginTop = "0";
    exitCountCb.checked = Boolean(cfg.exitCountsAsCheck);
    const exitCountTxt = document.createElement("span");
    exitCountTxt.textContent = "撤场核查计入当班「检查施工点」次数";
    exitCountLabel.appendChild(exitCountCb);
    exitCountLabel.appendChild(exitCountTxt);
    baseCard.appendChild(exitCountLabel);
    baseDetails.appendChild(baseCard);

    // 1.2 方向称谓统一映射（默认收起）
    const defDm =
      (App.Storage && App.Storage.DEFAULT_DIRECTION_MAPPING) || {
        ascLabel: "广州方向",
        ascAliases: "上行,南行,广向,往广州,广州",
        descLabel: "广西方向",
        descAliases: "下行,北行,怀集方向,怀集,桂向,往广西,往怀集,广西"
      };
    const curDm = cfg.directionMapping || defDm;

    const dirCard = document.createElement("div");
    dirCard.className = "card";
    const dirDetails = document.createElement("details");
    dirDetails.className = "issue-collapse-filter";
    const dirSummary = document.createElement("summary");
    dirSummary.textContent =
      "方向称谓统一映射（" +
      (curDm.ascLabel || defDm.ascLabel) +
      " ↔ " +
      (curDm.descLabel || defDm.descLabel) +
      "）";
    dirDetails.appendChild(dirSummary);

    const dirInner = document.createElement("div");
    dirInner.style.marginTop = "8px";

    const ascRow = document.createElement("div");
    ascRow.className = "form-row-2";
    const ascLabelInput = document.createElement("input");
    ascLabelInput.type = "text";
    ascLabelInput.className = "form-control";
    ascLabelInput.placeholder = "如：广州方向";
    ascLabelInput.value = curDm.ascLabel || defDm.ascLabel;

    const ascAliasesInput = document.createElement("input");
    ascAliasesInput.type = "text";
    ascAliasesInput.className = "form-control";
    ascAliasesInput.placeholder = "逗号分隔，如：上行,南行,广向,往广州,广州";
    ascAliasesInput.value = curDm.ascAliases !== undefined ? curDm.ascAliases : defDm.ascAliases;

    ascRow.appendChild(App.UI.createFormGroup("升序方向（桩号从小到大）", ascLabelInput));
    ascRow.appendChild(App.UI.createFormGroup("对应别名（逗号分隔）", ascAliasesInput));
    dirInner.appendChild(ascRow);

    const descRow = document.createElement("div");
    descRow.className = "form-row-2";
    const descLabelInput = document.createElement("input");
    descLabelInput.type = "text";
    descLabelInput.className = "form-control";
    descLabelInput.placeholder = "如：广西方向";
    descLabelInput.value = curDm.descLabel || defDm.descLabel;

    const descAliasesInput = document.createElement("input");
    descAliasesInput.type = "text";
    descAliasesInput.className = "form-control";
    descAliasesInput.placeholder = "逗号分隔，如：下行,北行,怀集方向,桂向";
    descAliasesInput.value = curDm.descAliases !== undefined ? curDm.descAliases : defDm.descAliases;

    descRow.appendChild(App.UI.createFormGroup("降序方向（桩号从大到小）", descLabelInput));
    descRow.appendChild(App.UI.createFormGroup("对应别名（逗号分隔）", descAliasesInput));
    dirInner.appendChild(descRow);

    const dirTip = document.createElement("p");
    dirTip.className = "text-muted";
    dirTip.style.margin = "4px 0 0 0";
    dirTip.style.fontSize = "12px";
    dirTip.textContent =
      "导入 WPS 表格、登记施工及生成报告时，将自动把上述别名统一转换为对应的显示名称，并用于汇总排序（升序从小到大 / 降序从大到小）。";
    dirInner.appendChild(dirTip);
    dirDetails.appendChild(dirInner);
    dirCard.appendChild(dirDetails);

    // 1.5 勘验笔录模板自定义（默认折叠，展开后支持双模板 Tab 切换与点击插入占位符）
    const defTpl =
      (App.Storage && App.Storage.DEFAULT_RECORD_TEMPLATES) || {
        onSite:
          "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆{车辆位置}，{伤亡车损}，经与当事人现场勘查，损坏路产如下：{损坏清单}。",
        offSite:
          "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆自行离开现场，{伤亡车损}，经现场勘查，损坏路产如下：{损坏清单}。",
        defaultDamageDesc: "现场无人员伤亡，车辆一般损坏"
      };
    const curTpl = cfg.recordTemplates || defTpl;
    let tplExpanded = false;
    let activeTplTab = "onSite"; // "onSite" | "offSite"

    const tplCard = document.createElement("div");
    tplCard.className = "card";
    const tplHead = document.createElement("div");
    tplHead.className = "card-header";
    tplHead.style.marginBottom = "0";
    tplHead.style.gap = "8px";

    const tplTitleWrap = document.createElement("div");
    tplTitleWrap.style.minWidth = "0";
    const tplTitle = document.createElement("h3");
    tplTitle.className = "card-title";
    tplTitle.textContent = "勘验笔录模板";
    const tplSub = document.createElement("div");
    tplSub.className = "text-muted";
    tplSub.style.fontSize = "12px";
    tplSub.style.marginTop = "2px";
    tplSub.textContent = (cfg.highwayName || "二广高速公路(G55)") + " · 2套模板";
    tplTitleWrap.appendChild(tplTitle);
    tplTitleWrap.appendChild(tplSub);

    const tplHeadOps = document.createElement("div");
    tplHeadOps.style.display = "flex";
    tplHeadOps.style.alignItems = "center";
    tplHeadOps.style.gap = "6px";
    tplHeadOps.style.flexShrink = "0";

    const resetTplBtn = document.createElement("button");
    resetTplBtn.type = "button";
    resetTplBtn.className = "btn btn-sm btn-outline";
    resetTplBtn.textContent = "恢复默认模板";
    resetTplBtn.hidden = true;
    resetTplBtn.style.display = "none";

    const toggleTplBtn = document.createElement("button");
    toggleTplBtn.type = "button";
    toggleTplBtn.className = "btn btn-sm btn-secondary";
    toggleTplBtn.textContent = "展开编辑 ▼";

    tplHeadOps.appendChild(resetTplBtn);
    tplHeadOps.appendChild(toggleTplBtn);
    tplHead.appendChild(tplTitleWrap);
    tplHead.appendChild(tplHeadOps);
    tplCard.appendChild(tplHead);

    const tplBody = document.createElement("div");
    tplBody.className = "section-stack";
    tplBody.style.marginTop = "10px";
    tplBody.hidden = true;
    tplBody.style.display = "none";

    const highwayInput = document.createElement("input");
    highwayInput.type = "text";
    highwayInput.className = "form-control";
    highwayInput.placeholder = "如：二广高速公路(G55)";
    highwayInput.value = cfg.highwayName || "二广高速公路(G55)";
    highwayInput.addEventListener("input", function () {
      tplSub.textContent = (highwayInput.value.trim() || "二广高速公路(G55)") + " · 2套模板";
    });

    const damageDescInput = document.createElement("input");
    damageDescInput.type = "text";
    damageDescInput.className = "form-control";
    damageDescInput.placeholder = "如：现场无人员伤亡，车辆一般损坏";
    damageDescInput.value = curTpl.defaultDamageDesc || defTpl.defaultDamageDesc;

    // 窄屏单列上下排列，避免文字被截断
    const tplMetaStack = document.createElement("div");
    tplMetaStack.style.display = "flex";
    tplMetaStack.style.flexDirection = "column";
    tplMetaStack.style.gap = "8px";
    tplMetaStack.appendChild(App.UI.createFormGroup("高速名称（{高速名称}）", highwayInput));
    tplMetaStack.appendChild(App.UI.createFormGroup("默认伤亡车损（{伤亡车损}）", damageDescInput));
    tplBody.appendChild(tplMetaStack);

    // 顶部切换胶囊（一次仅显示 1 个模板编辑框）
    const tplTabBar = document.createElement("div");
    tplTabBar.style.display = "flex";
    tplTabBar.style.gap = "8px";
    tplTabBar.style.flexWrap = "wrap";
    const onSiteTabBtn = document.createElement("button");
    onSiteTabBtn.type = "button";
    onSiteTabBtn.textContent = "车辆在现场模板";
    const offSiteTabBtn = document.createElement("button");
    offSiteTabBtn.type = "button";
    offSiteTabBtn.textContent = "车辆不在现场模板";
    tplTabBar.appendChild(onSiteTabBtn);
    tplTabBar.appendChild(offSiteTabBtn);
    tplBody.appendChild(tplTabBar);

    const onSiteTplInput = document.createElement("textarea");
    onSiteTplInput.className = "form-control";
    onSiteTplInput.rows = 5;
    onSiteTplInput.style.minHeight = "120px";
    onSiteTplInput.style.lineHeight = "1.55";
    onSiteTplInput.value = curTpl.onSite || defTpl.onSite;

    const offSiteTplInput = document.createElement("textarea");
    offSiteTplInput.className = "form-control";
    offSiteTplInput.rows = 5;
    offSiteTplInput.style.minHeight = "120px";
    offSiteTplInput.style.lineHeight = "1.55";
    offSiteTplInput.value = curTpl.offSite || defTpl.offSite;

    function syncTplTabs() {
      onSiteTabBtn.className = "chip-btn" + (activeTplTab === "onSite" ? " is-active" : "");
      offSiteTabBtn.className = "chip-btn" + (activeTplTab === "offSite" ? " is-active" : "");
      const showOn = activeTplTab === "onSite";
      onSiteTplInput.hidden = !showOn;
      onSiteTplInput.style.display = showOn ? "" : "none";
      offSiteTplInput.hidden = showOn;
      offSiteTplInput.style.display = showOn ? "none" : "";
    }
    onSiteTabBtn.addEventListener("click", function () {
      activeTplTab = "onSite";
      syncTplTabs();
    });
    offSiteTabBtn.addEventListener("click", function () {
      activeTplTab = "offSite";
      syncTplTabs();
    });
    syncTplTabs();

    tplBody.appendChild(onSiteTplInput);
    tplBody.appendChild(offSiteTplInput);

    // 可点击占位符小标签，点击直接插入当前编辑框光标处
    const phLabel = document.createElement("div");
    phLabel.className = "text-muted";
    phLabel.style.fontSize = "12px";
    phLabel.textContent = "点击下方占位符即可插入到当前模板光标处：";
    tplBody.appendChild(phLabel);

    const phChipsWrap = document.createElement("div");
    phChipsWrap.style.display = "flex";
    phChipsWrap.style.flexWrap = "wrap";
    phChipsWrap.style.gap = "6px";

    [
      "{姓名}", "{事发时间}", "{车牌}", "{车型}", "{高速名称}",
      "{方向}", "{桩号}", "{事故原因}", "{车辆位置}", "{伤亡车损}", "{损坏清单}"
    ].forEach(function (ph) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip-btn";
      chip.style.fontSize = "12px";
      chip.style.padding = "3px 8px";
      chip.textContent = ph;
      chip.addEventListener("click", function () {
        const target = activeTplTab === "offSite" ? offSiteTplInput : onSiteTplInput;
        const val = target.value || "";
        const start = typeof target.selectionStart === "number" ? target.selectionStart : val.length;
        const end = typeof target.selectionEnd === "number" ? target.selectionEnd : val.length;
        target.value = val.slice(0, start) + ph + val.slice(end);
        const nextPos = start + ph.length;
        target.focus();
        if (typeof target.setSelectionRange === "function") {
          target.setSelectionRange(nextPos, nextPos);
        }
      });
      phChipsWrap.appendChild(chip);
    });
    tplBody.appendChild(phChipsWrap);

    toggleTplBtn.addEventListener("click", function () {
      tplExpanded = !tplExpanded;
      tplBody.hidden = !tplExpanded;
      tplBody.style.display = tplExpanded ? "flex" : "none";
      resetTplBtn.hidden = !tplExpanded;
      resetTplBtn.style.display = tplExpanded ? "" : "none";
      toggleTplBtn.textContent = tplExpanded ? "收起 ▲" : "展开编辑 ▼";
      tplHead.style.marginBottom = tplExpanded ? "4px" : "0";
    });

    resetTplBtn.addEventListener("click", function () {
      highwayInput.value = "二广高速公路(G55)";
      damageDescInput.value = defTpl.defaultDamageDesc;
      onSiteTplInput.value = defTpl.onSite;
      offSiteTplInput.value = defTpl.offSite;
      tplSub.textContent = "二广高速公路(G55) · 2套模板";
      App.UI.showToast("已填入默认笔录模板，请点击底部「保存中队设置」生效", "info");
    });

    tplCard.appendChild(tplBody);

    // 2. 中队作业资源快捷入口（车辆 / 巡查路线 / 服务区 / 重要桩号）
    const resCard = document.createElement("div");
    resCard.className = "card";
    const resTitle = document.createElement("h3");
    resTitle.className = "card-title";
    resTitle.style.marginBottom = "8px";
    resTitle.textContent = "中队作业资源管理";
    resCard.appendChild(resTitle);

    const resGrid = document.createElement("div");
    resGrid.className = "form-row-2";

    const vehBtn = document.createElement("button");
    vehBtn.type = "button";
    vehBtn.className = "btn btn-sm btn-secondary btn-block";
    vehBtn.textContent = "常用车辆管理（" + (App.getVehicles ? App.getVehicles().length : 0) + "）";
    vehBtn.addEventListener("click", function () {
      const sm = App.Modules && App.Modules["shift-stats"];
      if (sm && typeof sm.openVehicleManagerModal === "function") {
        sm.openVehicleManagerModal(function () {
          vehBtn.textContent = "常用车辆管理（" + (App.getVehicles ? App.getVehicles().length : 0) + "）";
        });
      } else {
        App.UI.showToast("请先切换至「当班情况」管理车辆", "info");
      }
    });

    const routeBtn = document.createElement("button");
    routeBtn.type = "button";
    routeBtn.className = "btn btn-sm btn-secondary btn-block";
    const pc = App.Modules && App.Modules["patrol-checks"];
    routeBtn.textContent = "固定巡查路线（" + (pc && pc.loadPresetRoutes ? pc.loadPresetRoutes().length : 0) + "）";
    routeBtn.addEventListener("click", function () {
      if (pc && typeof pc.openPresetRoutesModal === "function") {
        pc.openPresetRoutesModal();
      }
    });

    const areaBtn = document.createElement("button");
    areaBtn.type = "button";
    areaBtn.className = "btn btn-sm btn-secondary btn-block";
    areaBtn.textContent = "服务区管理（" + (App.getServiceAreas ? App.getServiceAreas().length : 0) + "）";
    areaBtn.addEventListener("click", function () {
      if (pc && typeof pc.openServiceAreaManagerModal === "function") {
        pc.openServiceAreaManagerModal();
      }
    });

    const stakeBtn = document.createElement("button");
    stakeBtn.type = "button";
    stakeBtn.className = "btn btn-sm btn-secondary btn-block";
    stakeBtn.textContent = "重点管控桩号段（" + (pc && pc.loadKeyStakes ? pc.loadKeyStakes().length : 0) + "）";
    stakeBtn.addEventListener("click", function () {
      if (pc && typeof pc.openKeyStakesModal === "function") {
        pc.openKeyStakesModal(function () {
          stakeBtn.textContent = "重点管控桩号段（" + (pc && pc.loadKeyStakes ? pc.loadKeyStakes().length : 0) + "）";
        });
      }
    });

    const weekdayBtn = document.createElement("button");
    weekdayBtn.type = "button";
    weekdayBtn.className = "btn btn-sm btn-secondary btn-block";
    weekdayBtn.style.gridColumn = "1 / -1";
    weekdayBtn.textContent = "固定日工作提醒（" + countWeekdayReminders() + "）";
    weekdayBtn.addEventListener("click", function () {
      const sm = App.Modules && App.Modules["shift-stats"];
      if (sm && typeof sm.openWeekdayReminderModal === "function") {
        sm.openWeekdayReminderModal();
      } else {
        App.UI.showToast("固定日提醒模块暂不可用", "warning");
      }
    });

    resGrid.appendChild(vehBtn);
    resGrid.appendChild(routeBtn);
    resGrid.appendChild(areaBtn);
    resGrid.appendChild(stakeBtn);
    resGrid.appendChild(weekdayBtn);
    resCard.appendChild(resGrid);
    resCard.appendChild(baseDetails);
    // 重排布局：先「中队作业资源管理」（内含折叠的基础属性），再折叠的「方向称谓」和「勘验笔录模板」
    body.appendChild(resCard);
    body.appendChild(dirCard);

    // 1.3 重大节假日 / 保通模式开关（平时关闭完全隐藏不占首页空间）
    const curHoliday = cfg.holidayMode && typeof cfg.holidayMode === "object"
      ? cfg.holidayMode
      : { enabled: false, label: "", note: "" };
    const holidayCard = App.UI.el("div", { className: "card" },
      App.UI.el("h3", { className: "card-title", style: { marginBottom: "8px" } }, "重大节假日 / 保通模式")
    );
    const holidayCb = App.UI.el("input", {
      type: "checkbox",
      className: "routine-checkbox",
      style: { marginTop: "0" },
      checked: Boolean(curHoliday.enabled)
    });
    const holidayToggleRow = App.UI.el("label", { className: "inline-check-row", style: { marginBottom: "8px" } },
      holidayCb,
      App.UI.el("span", {}, "开启节假日保通顶部提醒条（平时关闭自动隐藏）")
    );
    const holidayLabelInput = App.UI.el("input", {
      type: "text",
      className: "form-control",
      placeholder: "如：元旦保通 / 春运保畅 / 国庆值守",
      value: curHoliday.label || ""
    });
    const holidayNoteInput = App.UI.el("input", {
      type: "text",
      className: "form-control",
      placeholder: "选填：本班重点保通提示，如加密服务区与隧道巡查",
      value: curHoliday.note || ""
    });
    const holidayRow = App.UI.el("div", { className: "form-row-2" },
      App.UI.createFormGroup("保通名称", holidayLabelInput),
      App.UI.createFormGroup("重点提示（选填）", holidayNoteInput)
    );
    holidayCard.appendChild(holidayToggleRow);
    holidayCard.appendChild(holidayRow);
    body.appendChild(holidayCard);
    body.appendChild(tplCard);

    // 3. 中队配置包导出 / 导入（仅同步配置与资源，不动个人业务数据）
    const pkgCard = document.createElement("div");
    pkgCard.className = "card";
    const pkgTitle = document.createElement("h3");
    pkgTitle.className = "card-title";
    pkgTitle.style.marginBottom = "6px";
    pkgTitle.textContent = "中队配置包共享（不覆盖业务记录）";
    pkgCard.appendChild(pkgTitle);

    const pkgRow = document.createElement("div");
    pkgRow.className = "form-row-2";

    const exportPkgBtn = document.createElement("button");
    exportPkgBtn.type = "button";
    exportPkgBtn.className = "btn btn-sm btn-outline btn-block";
    exportPkgBtn.textContent = "导出中队配置包";
    exportPkgBtn.addEventListener("click", function () {
      const payload = buildSquadPackagePayload();
      const sName = payload.squadSettings.squadName || "未命名中队";
      const fileName = "中队配置-" + sName + "-" + App.Utils.formatDateOnly(new Date()) + ".json";
      App.Utils.triggerBlobDownload(JSON.stringify(payload, null, 2), fileName, "application/json;charset=utf-8");
      App.UI.showToast("已导出中队配置包，可发群供同事一键导入", "success");
    });

    const importPkgInput = document.createElement("input");
    importPkgInput.type = "file";
    importPkgInput.accept = "application/json,.json";
    importPkgInput.hidden = true;

    const importPkgBtn = document.createElement("button");
    importPkgBtn.type = "button";
    importPkgBtn.className = "btn btn-sm btn-outline btn-block";
    importPkgBtn.textContent = "导入中队配置包";
    importPkgBtn.addEventListener("click", function () {
      importPkgInput.value = "";
      importPkgInput.click();
    });

    importPkgInput.addEventListener("change", function () {
      const f = importPkgInput.files && importPkgInput.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const res = applySquadPackageJson(String(reader.result || ""));
          App.renderCurrentTab();
          close();
          App.UI.showToast(
            "配置导入成功：车辆 " +
              res.vehiclesCount +
              " / 路线 " +
              res.routesCount +
              " / 服务区 " +
              res.areasCount +
              " / 重点桩号 " +
              res.stakesCount +
              " / 固定日提醒 " +
              res.remindersCount,
            "success"
          );
        } catch (err) {
          App.UI.showToast((err && err.message) || "配置包格式无效", "error");
        }
      };
      reader.readAsText(f, "utf-8");
    });

    pkgRow.appendChild(exportPkgBtn);
    pkgRow.appendChild(importPkgBtn);
    pkgCard.appendChild(importPkgInput);
    pkgCard.appendChild(pkgRow);
    body.appendChild(pkgCard);

    // 底部保存/取消
    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "关闭";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存中队设置";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: "中队与路段自定义设置",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const next = {
        squadName: nameInput.value.trim(),
        myTeam: teamInput.value.trim(),
        highwayName: highwayInput.value.trim() || "二广高速公路(G55)",
        jurisdictionMin: minInput.value.trim() || "K2658+639",
        jurisdictionMax: maxInput.value.trim() || "K2706+000",
        speedLimit: Number(speedSelect.value) || 120,
        tunnelSpeedLimit: Number(tunnelSpeedSelect.value) || 80,
        speedSplitStake: splitStakeInput.value.trim(),
        speedBeforeSplit: Number(beforeSplitSelect.value) || 100,
        speedAfterSplit: Number(afterSplitSelect.value) || 120,
        gapNormalKm: Number(gapNormalInput.value),
        gapEmergencyKm: Number(gapEmergencyInput.value),
        exitCountsAsCheck: Boolean(exitCountCb.checked),
        holidayMode: {
          enabled: Boolean(holidayCb.checked),
          label: holidayLabelInput.value.trim(),
          note: holidayNoteInput.value.trim()
        },
        directionMapping: {
          ascLabel: ascLabelInput.value.trim() || defDm.ascLabel,
          ascAliases: ascAliasesInput.value.trim(),
          descLabel: descLabelInput.value.trim() || defDm.descLabel,
          descAliases: descAliasesInput.value.trim()
        },
        recordTemplates: {
          onSite: onSiteTplInput.value.trim() || defTpl.onSite,
          offSite: offSiteTplInput.value.trim() || defTpl.offSite,
          defaultDamageDesc: damageDescInput.value.trim() || defTpl.defaultDamageDesc
        }
      };
      if (App.Storage && App.Storage.saveSquadSettings) {
        App.Storage.saveSquadSettings(next);
      }
      // 同步兼容旧的「撤场计次」与「辖区范围」键，确保全局一致
      try {
        global.localStorage.setItem("luzheng_construction_exit_counts_v1", next.exitCountsAsCheck ? "true" : "false");
        global.localStorage.setItem(
          "luzheng_audit_jurisdiction_v1",
          JSON.stringify({ min: next.jurisdictionMin, max: next.jurisdictionMax })
        );
      } catch (_) {
        // 忽略异常
      }
      close();
      App.renderCurrentTab();
      App.UI.showToast("中队与路段设置已保存", "success");
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["squad-settings"] = {
    getConfig: getConfig,
    buildSquadPackagePayload: buildSquadPackagePayload,
    applySquadPackageJson: applySquadPackageJson,
    openSquadSettingsModal: openSquadSettingsModal
  };
})(window);
