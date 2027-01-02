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
      tunnelSpeedLimit: 100,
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
      underBridgeSites: ubBase,
      customDb: App.CustomDB && typeof App.CustomDB.exportPayload === "function" ? App.CustomDB.exportPayload() : null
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
    if (parsed.customDb && App.CustomDB && typeof App.CustomDB.mergePayload === "function") {
      App.CustomDB.mergePayload(parsed.customDb, "merge");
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

    // 1. 中队基础属性（统一平铺在一页，不再默认折叠）
    const baseDetails = document.createElement("div");
    baseDetails.className = "section-stack";
    baseDetails.style.marginTop = "12px";
    const baseSummary = document.createElement("h4");
    baseSummary.className = "card-title";
    baseSummary.style.margin = "0";
    baseSummary.style.fontSize = "14px";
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
          tunnelSpeedSelect.value = String(sq.tunnelSpeedLimit || 100);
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
    teamInput.placeholder = "如：张三班组 / 李四班组";
    teamInput.value = cfg.myTeam || "";

    // 设备模式：个人手机（自由编辑我的班组）/ 值班手机模式（锁定我的班组，切换需密码）
    let currentDutyPhoneMode = Boolean(cfg.dutyPhoneMode);
    let currentDutyPhonePassword = String(cfg.dutyPhonePassword || "");

    const modeBar = document.createElement("div");
    modeBar.style.display = "flex";
    modeBar.style.alignItems = "center";
    modeBar.style.justifyContent = "space-between";
    modeBar.style.gap = "8px";
    modeBar.style.flexWrap = "wrap";
    modeBar.style.padding = "8px 10px";
    modeBar.style.marginBottom = "10px";
    modeBar.style.borderRadius = "8px";
    modeBar.style.background = "var(--bg-subtle)";
    modeBar.style.border = "1px solid var(--border)";

    const modeLabel = document.createElement("span");
    modeLabel.style.fontSize = "13px";
    modeLabel.style.fontWeight = "600";
    modeLabel.textContent = "设备使用模式";
    modeBar.appendChild(modeLabel);

    const modeBtnWrap = document.createElement("div");
    modeBtnWrap.style.display = "flex";
    modeBtnWrap.style.gap = "6px";

    const personalBtn = document.createElement("button");
    personalBtn.type = "button";
    personalBtn.className = "btn btn-sm";
    personalBtn.textContent = "个人手机";

    const dutyBtn = document.createElement("button");
    dutyBtn.type = "button";
    dutyBtn.className = "btn btn-sm";
    dutyBtn.textContent = "值班手机模式";

    const teamLockHint = document.createElement("div");
    teamLockHint.className = "text-muted";
    teamLockHint.style.fontSize = "12px";
    teamLockHint.style.marginTop = "4px";
    teamLockHint.textContent = "值班手机模式已锁定「我的班组」，切换为个人手机需输入管理密码。";

    function syncDutyPhoneUi() {
      personalBtn.className = "btn btn-sm " + (!currentDutyPhoneMode ? "btn-primary" : "btn-outline");
      dutyBtn.className = "btn btn-sm " + (currentDutyPhoneMode ? "btn-primary" : "btn-outline");
      teamLockHint.style.display = currentDutyPhoneMode ? "block" : "none";
      teamLockHint.textContent = "值班手机模式已锁定中队与班组设置，切换为个人手机需输入管理密码。";
      // 锁定整个基础设置表单区（除模式切换按钮本身外）
      baseCard.querySelectorAll("input, select, textarea, button").forEach(function (el) {
        if (el === personalBtn || el === dutyBtn) {
          el.disabled = false;
          return;
        }
        el.disabled = currentDutyPhoneMode;
        el.style.opacity = currentDutyPhoneMode ? "0.62" : "";
        el.style.cursor = currentDutyPhoneMode ? "not-allowed" : "";
      });
    }

    function openPasswordDialog(opts) {
      const box = document.createElement("div");
      box.className = "section-stack";
      const msg = document.createElement("p");
      msg.className = "card-note";
      msg.style.margin = "0";
      msg.textContent = opts.message || "";
      box.appendChild(msg);
      const pwdInput = document.createElement("input");
      pwdInput.type = "password";
      pwdInput.className = "form-control";
      pwdInput.placeholder = opts.placeholder || "请输入密码";
      pwdInput.autocomplete = "off";
      box.appendChild(pwdInput);

      const f = document.createElement("div");
      f.className = "modal-footer-row";
      const cBtn = document.createElement("button");
      cBtn.type = "button";
      cBtn.className = "btn btn-outline";
      cBtn.textContent = "取消";
      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-primary";
      okBtn.textContent = opts.confirmText || "确认";
      f.appendChild(cBtn);
      f.appendChild(okBtn);

      const closePwd = App.UI.openModal({
        title: opts.title || "输入密码",
        bodyEl: box,
        footerEl: f
      });
      setTimeout(function () { pwdInput.focus(); }, 60);
      cBtn.addEventListener("click", closePwd);
      okBtn.addEventListener("click", function () {
        const val = pwdInput.value.trim();
        if (!val) {
          App.UI.showToast("密码不能为空", "warning");
          pwdInput.focus();
          return;
        }
        if (typeof opts.onConfirm === "function") {
          const accepted = opts.onConfirm(val);
          if (accepted !== false) {
            closePwd();
          }
        } else {
          closePwd();
        }
      });
    }

    dutyBtn.addEventListener("click", function () {
      if (currentDutyPhoneMode) {
        return;
      }
      openPasswordDialog({
        title: "开启值班手机模式",
        message: "开启后将锁定「我的班组」，防止多人轮班误改。请设置管理密码（关闭值班模式时需验证此密码）：",
        placeholder: "如：1234",
        confirmText: "开启并锁定",
        onConfirm: function (pwd) {
          currentDutyPhoneMode = true;
          currentDutyPhonePassword = pwd;
          syncDutyPhoneUi();
          App.UI.showToast("已开启值班手机模式，记得点击底部「保存中队设置」生效", "success");
          return true;
        }
      });
    });

    personalBtn.addEventListener("click", function () {
      if (!currentDutyPhoneMode) {
        return;
      }
      if (!currentDutyPhonePassword) {
        currentDutyPhoneMode = false;
        syncDutyPhoneUi();
        return;
      }
      openPasswordDialog({
        title: "验证密码以切换为个人手机",
        message: "当前处于「值班手机模式」，请输入管理密码后解锁「我的班组」并切换为个人手机模式：",
        placeholder: "请输入管理密码",
        confirmText: "验证并解锁",
        onConfirm: function (pwd) {
          if (pwd !== currentDutyPhonePassword) {
            App.UI.showToast("密码错误，无法切换", "error");
            return false;
          }
          currentDutyPhoneMode = false;
          syncDutyPhoneUi();
          App.UI.showToast("已切换为个人手机模式，「我的班组」已解锁", "success");
          return true;
        }
      });
    });

    modeBtnWrap.appendChild(personalBtn);
    modeBtnWrap.appendChild(dutyBtn);
    modeBar.appendChild(modeBtnWrap);
    baseCard.appendChild(modeBar);

    const teamGroup = App.UI.createFormGroup("我的班组（筛选固定工作）", teamInput);
    teamGroup.appendChild(teamLockHint);

    const nameTeamRow = document.createElement("div");
    nameTeamRow.className = "form-row-2";
    nameTeamRow.appendChild(App.UI.createFormGroup("中队名称", nameInput));
    nameTeamRow.appendChild(teamGroup);
    baseCard.appendChild(nameTeamRow);

    syncDutyPhoneUi();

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
    tunnelSpeedSelect.value = String(cfg.tunnelSpeedLimit || 100);

    speedRow.appendChild(App.UI.createFormGroup("常规限速", speedSelect));
    speedRow.appendChild(App.UI.createFormGroup("隧道限速", tunnelSpeedSelect));
    baseCard.appendChild(speedRow);

    // 120 / 100 限速分界点（收口至「高级路段规则」折叠区）
    const advRulesDetails = document.createElement("details");
    advRulesDetails.className = "issue-collapse-filter";
    advRulesDetails.style.marginTop = "10px";
    advRulesDetails.open = false;
    const advRulesSummary = document.createElement("summary");
    advRulesSummary.style.fontWeight = "600";
    advRulesSummary.textContent = "高级路段规则（分段限速 / 施工间距 / 方向别名）";
    advRulesDetails.appendChild(advRulesSummary);
    const advRulesBody = document.createElement("div");
    advRulesBody.className = "section-stack";
    advRulesBody.style.marginTop = "8px";

    const splitStakeInput = document.createElement("input");
    splitStakeInput.type = "text";
    splitStakeInput.className = "form-control";
    splitStakeInput.placeholder = "选填，如：K2671+580";
    splitStakeInput.value = cfg.speedSplitStake || "";
    advRulesBody.appendChild(App.UI.createFormGroup("限速分界桩号（选填）", splitStakeInput));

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

    splitSpeedRow.appendChild(App.UI.createFormGroup("分界前限速", beforeSplitSelect));
    splitSpeedRow.appendChild(App.UI.createFormGroup("分界后限速", afterSplitSelect));
    advRulesBody.appendChild(splitSpeedRow);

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

    gapRow.appendChild(App.UI.createFormGroup("常规间距 ≥ (km)", gapNormalInput));
    gapRow.appendChild(App.UI.createFormGroup("抢修间距 ≥ (km)", gapEmergencyInput));
    advRulesBody.appendChild(gapRow);
    advRulesDetails.appendChild(advRulesBody);
    baseCard.appendChild(advRulesDetails);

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

    // 1.2 方向称谓统一映射（语义化 <details> 默认折叠，单行摘要显示当前映射与别名总数）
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
    dirDetails.open = false;
    dirDetails.setAttribute("aria-expanded", "false");
    const dirSummary = document.createElement("summary");
    dirSummary.style.cssText = "font-size:13.5px;font-weight:700;cursor:pointer;list-style:none;";
    dirDetails.addEventListener("toggle", function () {
      dirDetails.setAttribute("aria-expanded", dirDetails.open ? "true" : "false");
    });
    dirDetails.appendChild(dirSummary);

    const dirInner = document.createElement("div");
    dirInner.style.marginTop = "10px";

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

    function updateDirSummary() {
      const aLbl = ascLabelInput.value.trim() || defDm.ascLabel;
      const dLbl = descLabelInput.value.trim() || defDm.descLabel;
      const aCnt = ascAliasesInput.value.split(/[,，、\s]+/).filter(Boolean).length;
      const dCnt = descAliasesInput.value.split(/[,，、\s]+/).filter(Boolean).length;
      dirSummary.textContent = "方向称谓统一映射 · " + aLbl + " ↔ " + dLbl + "（共 " + (aCnt + dCnt) + " 个别名）";
    }
    [ascLabelInput, ascAliasesInput, descLabelInput, descAliasesInput].forEach(function (inp) {
      inp.addEventListener("input", updateDirSummary);
    });
    updateDirSummary();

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
    let tplExpanded = true;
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

    const toggleTplBtn = document.createElement("button");
    toggleTplBtn.type = "button";
    toggleTplBtn.className = "btn btn-sm btn-secondary";
    toggleTplBtn.textContent = "收起 ▲";
    toggleTplBtn.style.display = "none";

    tplHeadOps.appendChild(resetTplBtn);
    tplHead.appendChild(tplTitleWrap);
    tplHead.appendChild(tplHeadOps);
    tplCard.appendChild(tplHead);

    const tplBody = document.createElement("div");
    tplBody.className = "section-stack";
    tplBody.style.marginTop = "10px";
    tplBody.hidden = false;
    tplBody.style.display = "flex";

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

    const squadFullNameInput = document.createElement("input");
    squadFullNameInput.type = "text";
    squadFullNameInput.className = "form-control";
    squadFullNameInput.placeholder = "如：示例高速路政大队第三中队";
    squadFullNameInput.value = cfg.squadFullName || "";

    const dimMulSelect = document.createElement("select");
    dimMulSelect.className = "form-control";
    [
      { value: "×", label: "×（默认）" },
      { value: "X", label: "X" },
      { value: "x", label: "x" },
      { value: "*", label: "*" }
    ].forEach(function (it) {
      const opt = document.createElement("option");
      opt.value = it.value;
      opt.textContent = it.label;
      dimMulSelect.appendChild(opt);
    });
    dimMulSelect.value = (cfg.dimensionMultiplySymbol && ["×", "X", "x", "*"].indexOf(cfg.dimensionMultiplySymbol) !== -1)
      ? cfg.dimensionMultiplySymbol
      : "×";

    // 分组二：文书与笔录默认值（默认展开，统一收口高速名称、默认伤亡车损、中队全称与尺寸乘号）
    const docDefaultsCard = document.createElement("div");
    docDefaultsCard.className = "card";
    const docDefaultsTitle = document.createElement("h4");
    docDefaultsTitle.className = "card-title";
    docDefaultsTitle.style.cssText = "margin:0 0 8px;font-size:14px;";
    docDefaultsTitle.textContent = "文书与笔录默认值";
    docDefaultsCard.appendChild(docDefaultsTitle);

    const tplMetaStack = document.createElement("div");
    tplMetaStack.style.display = "flex";
    tplMetaStack.style.flexDirection = "column";
    tplMetaStack.style.gap = "8px";
    const docRow1 = document.createElement("div");
    docRow1.className = "form-row-2";
    docRow1.appendChild(App.UI.createFormGroup("高速名称", highwayInput));
    docRow1.appendChild(App.UI.createFormGroup("尺寸乘号", dimMulSelect));
    tplMetaStack.appendChild(docRow1);
    tplMetaStack.appendChild(App.UI.createFormGroup("中队全称", squadFullNameInput));
    tplMetaStack.appendChild(App.UI.createFormGroup("默认伤亡车损", damageDescInput));
    docDefaultsCard.appendChild(tplMetaStack);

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
    vehBtn.style.whiteSpace = "nowrap";
    vehBtn.textContent = "常用车辆 (" + (App.getVehicles ? App.getVehicles().length : 0) + ")";
    vehBtn.addEventListener("click", function () {
      const sm = App.Modules && App.Modules["shift-stats"];
      if (sm && typeof sm.openVehicleManagerModal === "function") {
        sm.openVehicleManagerModal(function () {
          vehBtn.textContent = "常用车辆 (" + (App.getVehicles ? App.getVehicles().length : 0) + ")";
        });
      } else {
        App.UI.showToast("请先切换至「当班巡查」管理车辆", "info");
      }
    });

    const routeBtn = document.createElement("button");
    routeBtn.type = "button";
    routeBtn.className = "btn btn-sm btn-secondary btn-block";
    routeBtn.style.whiteSpace = "nowrap";
    const pc = App.Modules && App.Modules["patrol-checks"];
    routeBtn.textContent = "巡查路线 (" + (pc && pc.loadPresetRoutes ? pc.loadPresetRoutes().length : 0) + ")";
    routeBtn.addEventListener("click", function () {
      if (pc && typeof pc.openPresetRoutesModal === "function") {
        pc.openPresetRoutesModal();
      }
    });

    const areaBtn = document.createElement("button");
    areaBtn.type = "button";
    areaBtn.className = "btn btn-sm btn-secondary btn-block";
    areaBtn.style.whiteSpace = "nowrap";
    areaBtn.textContent = "服务区 (" + (App.getServiceAreas ? App.getServiceAreas().length : 0) + ")";
    areaBtn.addEventListener("click", function () {
      if (pc && typeof pc.openServiceAreaManagerModal === "function") {
        pc.openServiceAreaManagerModal();
      }
    });

    const stakeBtn = document.createElement("button");
    stakeBtn.type = "button";
    stakeBtn.className = "btn btn-sm btn-secondary btn-block";
    stakeBtn.style.whiteSpace = "nowrap";
    stakeBtn.textContent = "重点桩号段 (" + (pc && pc.loadKeyStakes ? pc.loadKeyStakes().length : 0) + ")";
    stakeBtn.addEventListener("click", function () {
      if (pc && typeof pc.openKeyStakesModal === "function") {
        pc.openKeyStakesModal(function () {
          stakeBtn.textContent = "重点桩号段 (" + (pc && pc.loadKeyStakes ? pc.loadKeyStakes().length : 0) + ")";
        });
      }
    });

    const weekdayBtn = document.createElement("button");
    weekdayBtn.type = "button";
    weekdayBtn.className = "btn btn-sm btn-secondary btn-block";
    weekdayBtn.style.whiteSpace = "nowrap";
    weekdayBtn.textContent = "固定日提醒 (" + countWeekdayReminders() + ")";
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
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      const descLibBtn = document.createElement("button");
      descLibBtn.type = "button";
      descLibBtn.className = "btn btn-sm btn-outline btn-block";
      descLibBtn.style.whiteSpace = "nowrap";
      descLibBtn.textContent = "发群模板";
      descLibBtn.addEventListener("click", function () {
        App.CustomDB.openManagerModal({ initialGroup: "templates" });
      });
      resGrid.appendChild(descLibBtn);
    }
    resCard.appendChild(resGrid);
    // 勘验笔录模板已统一收起至「描述库」，此处不再展开占屏（保留 DOM/引用以便保存中队设置时不丢既有模板）
    tplCard.style.display = "none";
    resCard.appendChild(tplCard);
    resCard.appendChild(baseDetails);
    body.appendChild(resCard);
    body.appendChild(docDefaultsCard);
    // 方向别名映射并入「高级路段规则」折叠区
    advRulesBody.appendChild(dirCard);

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
    const holidayEndDateInput = App.UI.el("input", {
      type: "date",
      className: "form-control",
      value: curHoliday.endDate || ""
    });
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
      App.UI.createFormGroup("自动结束日期（选填，次日自动恢复常规）", holidayEndDateInput)
    );
    holidayCard.appendChild(holidayToggleRow);
    holidayCard.appendChild(holidayRow);
    holidayCard.appendChild(App.UI.createFormGroup("重点提示（选填）", holidayNoteInput));
    body.appendChild(holidayCard);

    // 1.6 特殊事件描述模板（统一平铺在一页，支持新增、编辑、删除、复制与恢复默认）
    const DEFAULT_SPECIAL_EVENT_TEMPLATES = [
      {
        id: "se_mesh",
        title: "编织网/隔离栅报修",
        text: "{方向}{桩号}，发现编织网自然损坏{面积}平方米（长{长}米X宽{宽}米），请安排养护及时修复。@{经办人}"
      },
      {
        id: "se_pothole",
        title: "路面坑槽报修",
        text: "{方向}{桩号}，发现第{车道}车道路面坑槽1处约{面积}平方米（长{长}米X宽{宽}米、深{深}米），请安排养护及时修复。@{经办人}"
      },
      {
        id: "se_drain",
        title: "排水沟/泄水孔堵塞",
        text: "{方向}{桩号}{桥梁名称}泄水孔堵塞{数量}处，请安排人员及时疏通处理。@{经办人}"
      },
      {
        id: "se_tile",
        title: "隧道壁瓷砖脱落",
        text: "{方向}{桩号}隧道壁瓷砖脱落{面积}平方米（长{长}米X宽{宽}米），请安排养护及时修复。@{经办人}"
      },
      {
        id: "se_joint",
        title: "桥梁伸缩缝损坏",
        text: "{方向}{桩号}第{车道}车道，伸缩缝损坏，长{长}米，宽{宽}米，请及时修复。@{经办人}"
      },
      {
        id: "se_escape",
        title: "事故逃逸/追逃报备",
        text: "{方向}{桩号}发生涉嫌肇事逃逸损坏路产事件，现场损坏：{损坏明细}，已现场拍照取证并移交交警协查追逃。"
      }
    ];
    let specialTemplates = Array.isArray(cfg.specialEventTemplates) && cfg.specialEventTemplates.length > 0
      ? cfg.specialEventTemplates.map(function (t) { return { id: t.id || ("se_" + Math.random()), title: String(t.title || ""), text: String(t.text || "") }; })
      : DEFAULT_SPECIAL_EVENT_TEMPLATES.map(function (t) { return Object.assign({}, t); });

    const seCard = document.createElement("div");
    seCard.className = "card";
    const seHead = document.createElement("div");
    seHead.className = "card-header";
    const seTitle = document.createElement("h3");
    seTitle.className = "card-title";
    seTitle.textContent = "特殊事件描述模板";
    const seOps = document.createElement("div");
    seOps.className = "badge-row";
    const seResetBtn = document.createElement("button");
    seResetBtn.type = "button";
    seResetBtn.className = "btn btn-sm btn-outline";
    seResetBtn.textContent = "恢复默认";
    const seAddBtn = document.createElement("button");
    seAddBtn.type = "button";
    seAddBtn.className = "btn btn-sm btn-secondary";
    seAddBtn.textContent = "+ 新增模板";
    seOps.appendChild(seResetBtn);
    seOps.appendChild(seAddBtn);
    seHead.appendChild(seTitle);
    seHead.appendChild(seOps);
    seCard.appendChild(seHead);

    const seList = document.createElement("div");
    seList.className = "section-stack";
    seCard.appendChild(seList);

    function openSpecialTemplateEditor(existing) {
      const isEd = Boolean(existing);
      const box = document.createElement("div");
      box.className = "section-stack";
      const tInput = document.createElement("input");
      tInput.type = "text";
      tInput.className = "form-control";
      tInput.placeholder = "如：护栏撞损报修 / 标志牌倾斜";
      tInput.value = isEd ? existing.title : "";
      const cInput = document.createElement("textarea");
      cInput.className = "form-control";
      cInput.rows = 4;
      cInput.placeholder = "可用占位符：{方向} {桩号} {车道} {面积} {长} {宽} {深} {数量} {经办人}";
      cInput.value = isEd ? existing.text : "";
      box.appendChild(App.UI.createFormGroup("模板名称 *", tInput));
      box.appendChild(App.UI.createFormGroup("描述模板内容 *", cInput));

      const f = document.createElement("div");
      f.className = "modal-footer-row";
      const cancelB = document.createElement("button");
      cancelB.type = "button";
      cancelB.className = "btn btn-outline";
      cancelB.textContent = "取消";
      const saveB = document.createElement("button");
      saveB.type = "button";
      saveB.className = "btn btn-primary";
      saveB.textContent = isEd ? "保存模板" : "添加模板";
      f.appendChild(cancelB);
      f.appendChild(saveB);

      const closeEd = App.UI.openModal({
        title: isEd ? "编辑特殊事件描述模板" : "新增特殊事件描述模板",
        bodyEl: box,
        footerEl: f
      });
      cancelB.addEventListener("click", closeEd);
      saveB.addEventListener("click", function () {
        const tv = tInput.value.trim();
        const cv = cInput.value.trim();
        if (!tv || !cv) {
          App.UI.showToast("请填写模板名称和内容", "warning");
          return;
        }
        if (isEd) {
          specialTemplates = specialTemplates.map(function (x) {
            return x.id === existing.id ? { id: x.id, title: tv, text: cv } : x;
          });
        } else {
          specialTemplates.push({ id: "se_" + Date.now(), title: tv, text: cv });
        }
        renderSpecialTemplates();
        closeEd();
        App.UI.showToast("已更新模板，记得点底部「保存中队设置」生效", "success");
      });
    }

    function renderSpecialTemplates() {
      seList.textContent = "";
      specialTemplates.forEach(function (tpl) {
        const item = document.createElement("div");
        item.style.padding = "8px 10px";
        item.style.borderRadius = "8px";
        item.style.border = "1px solid var(--border)";
        item.style.background = "var(--bg-subtle)";

        const rowTop = document.createElement("div");
        rowTop.style.display = "flex";
        rowTop.style.alignItems = "center";
        rowTop.style.justifyContent = "space-between";
        rowTop.style.gap = "8px";
        rowTop.style.marginBottom = "4px";

        const nameEl = document.createElement("strong");
        nameEl.style.fontSize = "13px";
        nameEl.textContent = tpl.title;
        rowTop.appendChild(nameEl);

        const acts = document.createElement("div");
        acts.style.display = "flex";
        acts.style.gap = "5px";
        const copyB = document.createElement("button");
        copyB.type = "button";
        copyB.className = "btn btn-sm btn-secondary";
        copyB.textContent = "复制";
        copyB.addEventListener("click", function () {
          App.Utils.copyText(tpl.text).then(function (ok) {
            App.UI.showToast(ok ? "已复制描述模板" : "复制失败", ok ? "success" : "error");
          });
        });
        const editB = document.createElement("button");
        editB.type = "button";
        editB.className = "btn btn-sm btn-outline";
        editB.textContent = "编辑";
        editB.addEventListener("click", function () {
          openSpecialTemplateEditor(tpl);
        });
        const delB = document.createElement("button");
        delB.type = "button";
        delB.className = "btn btn-sm btn-danger-outline";
        delB.textContent = "删除";
        delB.addEventListener("click", function () {
          specialTemplates = specialTemplates.filter(function (x) { return x.id !== tpl.id; });
          renderSpecialTemplates();
        });
        acts.appendChild(copyB);
        acts.appendChild(editB);
        acts.appendChild(delB);
        rowTop.appendChild(acts);
        item.appendChild(rowTop);

        const txtEl = document.createElement("div");
        txtEl.className = "text-muted";
        txtEl.style.fontSize = "12px";
        txtEl.style.lineHeight = "1.45";
        txtEl.textContent = tpl.text;
        item.appendChild(txtEl);
        seList.appendChild(item);
      });
    }

    seAddBtn.addEventListener("click", function () {
      openSpecialTemplateEditor(null);
    });
    seResetBtn.addEventListener("click", function () {
      specialTemplates = DEFAULT_SPECIAL_EVENT_TEMPLATES.map(function (t) { return Object.assign({}, t); });
      renderSpecialTemplates();
      App.UI.showToast("已恢复 6 套默认特殊事件描述模板，点底部保存生效", "info");
    });
    renderSpecialTemplates();
    body.appendChild(seCard);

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
    // 快报 / 报修 / 粤运拯救自定义配置卡片
    const customExtCard = document.createElement("div");
    customExtCard.className = "card";
    const customExtTitle = document.createElement("h3");
    customExtTitle.className = "card-title";
    customExtTitle.style.marginBottom = "8px";
    customExtTitle.textContent = "快报、报修与拯救车辆自定义";
    customExtCard.appendChild(customExtTitle);

    const reportUnitInput = document.createElement("input");
    reportUnitInput.type = "text";
    reportUnitInput.className = "form-control";
    reportUnitInput.placeholder = "如：广贺高速公路路产管理部";
    reportUnitInput.value = String(cfg.defaultReportUnit || "广贺高速公路路产管理部");

    const repairPrefixInput = document.createElement("input");
    repairPrefixInput.type = "text";
    repairPrefixInput.className = "form-control";
    repairPrefixInput.placeholder = "如：TZS-GH";
    repairPrefixInput.value = String(cfg.repairNoPrefix || "TZS-GH");

    const extRow1 = document.createElement("div");
    extRow1.className = "form-row-2";
    extRow1.appendChild(App.UI.createFormGroup("默认快报单位", reportUnitInput));
    extRow1.appendChild(App.UI.createFormGroup("报修单号前缀", repairPrefixInput));
    customExtCard.appendChild(extRow1);

    const repairHandlersInput = document.createElement("input");
    repairHandlersInput.type = "text";
    repairHandlersInput.className = "form-control";
    repairHandlersInput.placeholder = "顿号或逗号分隔，如：张三、李四";
    repairHandlersInput.value = String(cfg.repairHandlers !== undefined ? cfg.repairHandlers : "赵学君、李欣、熊汝杰、孟庆安、陈海龙、周波");
    customExtCard.appendChild(App.UI.createFormGroup("常用养护经办人（事件录入快捷点选）", repairHandlersInput));

    const qrModForDef = App.Modules && App.Modules["quick-report"];
    const defaultRescueMap = (qrModForDef && qrModForDef.RESCUE_VEHICLES_BY_SQUAD) || {};
    const curSquadKey = /一中队|1中队/.test(cfg.squadName || "")
      ? "一中队"
      : /二中队|2中队/.test(cfg.squadName || "")
        ? "二中队"
        : "三中队";
    const savedRescueMap = cfg.rescueVehiclesBySquad && typeof cfg.rescueVehiclesBySquad === "object"
      ? cfg.rescueVehiclesBySquad
      : {};
    const curRescueObj = savedRescueMap[curSquadKey] || defaultRescueMap[curSquadKey] || { plates: [], crew: "" };

    const rescuePlatesInput = document.createElement("input");
    rescuePlatesInput.type = "text";
    rescuePlatesInput.className = "form-control";
    rescuePlatesInput.placeholder = "顿号或逗号分隔，如：粤A00001、粤A0001挂";
    rescuePlatesInput.value = Array.isArray(curRescueObj.plates) ? curRescueObj.plates.join("、") : "";

    const rescueCrewInput = document.createElement("input");
    rescueCrewInput.type = "text";
    rescueCrewInput.className = "form-control";
    rescueCrewInput.placeholder = "如：张三、李四";
    rescueCrewInput.value = String(curRescueObj.crew || "");

    customExtCard.appendChild(App.UI.createFormGroup("本中队粤运拯救车牌（" + curSquadKey + "）", rescuePlatesInput));
    customExtCard.appendChild(App.UI.createFormGroup("本中队常用拯救人员（选填）", rescueCrewInput));

    const extHint = document.createElement("p");
    extHint.className = "text-muted";
    extHint.style.fontSize = "11.5px";
    extHint.style.margin = "4px 0 0";
    extHint.textContent = "保存后将自动同步至「一键快报」「事件跟踪 → 报修单号与经办人」。";
    customExtCard.appendChild(extHint);
    body.appendChild(customExtCard);

    // 施工统计口径配置（按中队隔离，零硬编码）
    const csrMod = App.ConstructionStatRules;
    const initStatRule = csrMod
      ? csrMod.normalizeRule(cfg.constructionStatRule, cfg.squadName)
      : (cfg.constructionStatRule || { includeTypes: "both", triggerTiming: "on_check_or_withdraw", dedupMode: "per_site_per_shift", unclassifiedFallback: "daily", targetStatKey: "constructionChecked" });
    const ruleCard = document.createElement("div");
    ruleCard.className = "card";
    const ruleTitle = document.createElement("h3");
    ruleTitle.className = "card-title";
    ruleTitle.style.marginBottom = "8px";
    ruleTitle.textContent = "施工统计口径（按中队配置）";
    ruleCard.appendChild(ruleTitle);

    const ruleGrid = document.createElement("div");
    ruleGrid.className = "form-row-2";
    const incSel = document.createElement("select");
    incSel.className = "form-control";
    [
      { v: "special_only", l: "仅专项施工" },
      { v: "daily_only", l: "仅日常施工" },
      { v: "both", l: "日常 + 专项" }
    ].forEach(function (o) { const opt = document.createElement("option"); opt.value = o.v; opt.textContent = o.l; incSel.appendChild(opt); });
    incSel.value = initStatRule.includeTypes;

    const trigSel = document.createElement("select");
    trigSel.className = "form-control";
    [
      { v: "on_withdraw", l: "仅撤场时计入" },
      { v: "on_check", l: "检查/进场即计入" },
      { v: "on_check_or_withdraw", l: "检查/进场或撤场触发" }
    ].forEach(function (o) { const opt = document.createElement("option"); opt.value = o.v; opt.textContent = o.l; trigSel.appendChild(opt); });
    trigSel.value = initStatRule.triggerTiming;
    ruleGrid.appendChild(App.UI.createFormGroup("计入施工类别", incSel));
    ruleGrid.appendChild(App.UI.createFormGroup("触发时机", trigSel));

    const ruleGrid2 = document.createElement("div");
    ruleGrid2.className = "form-row-2";
    const dedupSel = document.createElement("select");
    dedupSel.className = "form-control";
    [
      { v: "per_site_per_shift", l: "同点位单班去重（最多1）" },
      { v: "per_action", l: "按每次动作累计" }
    ].forEach(function (o) { const opt = document.createElement("option"); opt.value = o.v; opt.textContent = o.l; dedupSel.appendChild(opt); });
    dedupSel.value = initStatRule.dedupMode;

    const fbSel = document.createElement("select");
    fbSel.className = "form-control";
    [
      { v: "daily", l: "未分类旧记录视作日常" },
      { v: "special", l: "未分类旧记录视作专项" }
    ].forEach(function (o) { const opt = document.createElement("option"); opt.value = o.v; opt.textContent = o.l; fbSel.appendChild(opt); });
    fbSel.value = initStatRule.unclassifiedFallback;
    ruleGrid2.appendChild(App.UI.createFormGroup("去重模式", dedupSel));
    ruleGrid2.appendChild(App.UI.createFormGroup("旧记录兜底", fbSel));

    const rulePreview = document.createElement("div");
    rulePreview.className = "card-note";
    rulePreview.style.margin = "6px 0 0";
    function collectStatRule() {
      return {
        includeTypes: incSel.value,
        triggerTiming: trigSel.value,
        dedupMode: dedupSel.value,
        unclassifiedFallback: fbSel.value,
        targetStatKey: "constructionChecked"
      };
    }
    function refreshRulePreview() {
      const r = collectStatRule();
      rulePreview.textContent = "当前口径：" + (csrMod
        ? csrMod.formatRuleSummary(r, nameInput.value.trim() || cfg.squadName || "当前中队")
        : "已配置自定义施工统计规则");
    }
    [incSel, trigSel, dedupSel, fbSel].forEach(function (sel) { sel.addEventListener("change", refreshRulePreview); });
    nameInput.addEventListener("input", refreshRulePreview);
    refreshRulePreview();

    ruleCard.appendChild(ruleGrid);
    ruleCard.appendChild(ruleGrid2);
    ruleCard.appendChild(rulePreview);
    body.appendChild(ruleCard);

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

    appendVmsSettings(body);

    const close = App.UI.openModal({
      title: "中队与路段自定义设置",
      className: "is-squad-settings-modal",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const next = {
        squadName: nameInput.value.trim(),
        squadFullName: squadFullNameInput.value.trim(),
        dimensionMultiplySymbol: dimMulSelect.value || "×",
        myTeam: currentDutyPhoneMode ? (cfg.myTeam || "") : teamInput.value.trim(),
        dutyPhoneMode: currentDutyPhoneMode,
        dutyPhonePassword: currentDutyPhonePassword,
        highwayName: highwayInput.value.trim() || "二广高速公路(G55)",
        jurisdictionMin: minInput.value.trim() || "K2658+639",
        jurisdictionMax: maxInput.value.trim() || "K2706+000",
        speedLimit: Number(speedSelect.value) || 120,
        tunnelSpeedLimit: Number(tunnelSpeedSelect.value) || 100,
        speedSplitStake: splitStakeInput.value.trim(),
        speedBeforeSplit: Number(beforeSplitSelect.value) || 100,
        speedAfterSplit: Number(afterSplitSelect.value) || 120,
        gapNormalKm: Number(gapNormalInput.value),
        gapEmergencyKm: Number(gapEmergencyInput.value),
        exitCountsAsCheck: Boolean(exitCountCb.checked),
        constructionStatRule: collectStatRule(),
        holidayMode: {
          enabled: Boolean(holidayCb.checked),
          endDate: holidayEndDateInput.value.trim(),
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
        },
        specialEventTemplates: specialTemplates,
        defaultReportUnit: reportUnitInput.value.trim() || "广贺高速公路路产管理部",
        repairNoPrefix: repairPrefixInput.value.trim().toUpperCase().replace(/-+$/, "") || "TZS-GH",
        repairHandlers: repairHandlersInput.value.trim(),
        rescueVehiclesBySquad: (function () {
          const base = Object.assign({}, savedRescueMap);
          const platesArr = rescuePlatesInput.value
            .split(/[、,，\s]+/)
            .map(function (s) { return s.trim().toUpperCase(); })
            .filter(Boolean);
          const activeKey = /一中队|1中队/.test(nameInput.value || "")
            ? "一中队"
            : /二中队|2中队/.test(nameInput.value || "")
              ? "二中队"
              : "三中队";
          if (platesArr.length > 0 || rescueCrewInput.value.trim()) {
            base[activeKey] = {
              plates: platesArr,
              crew: rescueCrewInput.value.trim()
            };
          }
          return Object.keys(base).length > 0 ? base : null;
        })()
      };
      if (App.Storage && App.Storage.saveSquadSettings) {
        App.Storage.saveSquadSettings(next);
      }
      // 切换规则后立即按当前班次动作日志无漂移重算施工统计
      const pcMod = App.Modules && App.Modules["patrol-checks"];
      if (pcMod && typeof pcMod.recomputeCurrentShiftConstructionStat === "function") {
        pcMod.recomputeCurrentShiftConstructionStat();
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

  function appendVmsSettings(body) {
    const vms = App.Modules && App.Modules["vms-inspection"];
    const db = App.CustomDB;
    if (!vms || !db || !db.getVmsConfig) return;

    const section = document.createElement("details");
    section.className = "card section-stack vms-settings";
    const title = document.createElement("summary");
    title.textContent = "可变情报板配置与模板";
    section.appendChild(title);
    const content = document.createElement("div");
    content.className = "section-stack";
    section.appendChild(content);
    body.appendChild(section);

    function input(value) {
      const el = document.createElement("input");
      el.type = "text";
      el.className = "form-control";
      el.value = value || "";
      return el;
    }
    function button(parent, label, action) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "btn btn-outline";
      el.textContent = label;
      el.addEventListener("click", action);
      parent.appendChild(el);
      return el;
    }
    function save(ok) {
      App.UI.showToast(ok ? "配置已保存" : "保存失败，请检查输入及本机存储", ok ? "success" : "warning");
      return ok;
    }
    const config = db.getVmsConfig();
    const project = App.ProjectConfig?.getActiveProjectContext?.();
    const formCode = input(config.formCode);
    content.appendChild(App.UI.createFormGroup("表单编号", formCode));
    function checkbox(parent, text, checked) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = checked;
      label.appendChild(check);
      label.appendChild(document.createTextNode(text));
      parent.appendChild(label);
      return check;
    }
    const enabled = checkbox(content, "启用按班次提醒", config.reminderEnabled);
    const weekdays = document.createElement("div");
    weekdays.className = "badge-row";
    const days = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"].map((day, i) =>
      checkbox(weekdays, day, config.weekdays.includes(i))
    );
    content.appendChild(App.UI.createFormGroup("提醒星期", weekdays));
    const shifts = document.createElement("div");
    shifts.className = "vms-wrap";
    const schedule = project?.activeSquad?.shiftSchedule || project?.config?.shiftSchedule || [];
    const shiftOptions = new Map(schedule.map(({ id, label }) => [db.normalizeVmsShift(id), label || id]));
    config.shifts.forEach(key => { if (!shiftOptions.has(key)) shiftOptions.set(key, key); });
    const allShifts = checkbox(shifts, "全天（所有班次）", !config.shifts.length);
    const shiftChecks = Array.from(shiftOptions, ([key, label]) => [key, checkbox(shifts, label, config.shifts.includes(key))]);
    function updateShiftChecks() {
      shiftChecks.forEach(([, check]) => { check.disabled = allShifts.checked; });
    }
    allShifts.addEventListener("change", updateShiftChecks);
    updateShiftChecks();
    content.appendChild(App.UI.createFormGroup("提醒班次", shifts));
    if (!shiftOptions.size) {
      const hint = document.createElement("small");
      hint.className = "text-muted";
      hint.textContent = "当前项目未配置班次选项，可选择全天。";
      content.appendChild(hint);
    }
    const phrases = document.createElement("textarea");
    phrases.className = "form-control";
    phrases.rows = 4;
    phrases.value = config.phrases.join("\n");
    content.appendChild(App.UI.createFormGroup("常用标语（每行一条）", phrases));
    button(content, "保存提醒、编号与标语", function () {
      const selectedDays = days.flatMap((check, i) => check.checked ? [i] : []);
      const selectedShifts = shiftChecks.flatMap(([key, check]) => check.checked ? [key] : []);
      if (enabled.checked && (!selectedDays.length || (!allShifts.checked && !selectedShifts.length))) {
        App.UI.showToast("请选择提醒星期和班次，或关闭按班次提醒", "warning");
        return;
      }
      save(db.saveVmsConfig({
        reminderEnabled: enabled.checked, formCode: formCode.value, weekdays: selectedDays,
        shifts: allShifts.checked ? [] : selectedShifts, phrases: phrases.value.split(/\r?\n/)
      }));
    });

    const list = document.createElement("div");
    list.className = "section-stack";
    content.appendChild(list);
    const editor = document.createElement("div");
    editor.className = "section-stack";
    content.appendChild(editor);
    function openBoard(board = {}) {
      editor.textContent = "";
      const modes = document.createElement("div");
      modes.className = "vms-wrap";
      editor.appendChild(modes);
      let mode = board.stationName ? "station" : "stake";
      const main = document.createElement("div");
      const stationFields = document.createElement("div");
      main.className = stationFields.className = "section-stack";

      function select(values, value) {
        const el = document.createElement("select");
        el.className = "form-control";
        values.forEach(function ([key, label]) {
          const option = document.createElement("option");
          option.value = key;
          option.textContent = label;
          el.appendChild(option);
        });
        el.value = value;
        return el;
      }
      const format = project?.activeSquad?.stakeFormat || project?.config?.stakeFormat || {};
      const both = format.bothDir?.label || "双向";
      const labels = new Set([format.ascendingDir?.label, format.descendingDir?.label, both, board.direction].filter(Boolean));
      const direction = select(Array.from(labels, label => [label, label]), board.direction || both);
      const stake = input(board.stake);
      stake.placeholder = "如 K100+450、100+450 或 100.45";
      if (App.NumericInputs) App.NumericInputs.bindStakeField(stake, { inputMode: "decimal", autoFormat: false });
      const parsedStake = document.createElement("small");
      parsedStake.setAttribute("aria-live", "polite");
      const stakeGroup = App.UI.createFormGroup("主线桩号（必填）", stake);
      stakeGroup.appendChild(parsedStake);
      const oldPrefix = [board.direction, board.stake].filter(Boolean).join(" ");
      const oldName = board.name || "";
      const oldMainName = oldName === oldPrefix ? "" : (oldPrefix && oldName.startsWith(oldPrefix + " ") ? oldName.slice(oldPrefix.length + 1) : oldName);
      const supplement = input(board.stationName ? "" : (board.customLabel ?? oldMainName));
      supplement.placeholder = "留空自动用方向+桩号；特殊点位可填如 龙门架";
      main.appendChild(App.UI.createFormGroup("方向", direction));
      main.appendChild(stakeGroup);
      main.appendChild(App.UI.createFormGroup("补充名称（选填）", supplement));

      const names = Array.from(new Set(db.getTollGateRules().map(rule => rule.name).concat(board.stationName || [])));
      const station = select([["", "请选择站点"]].concat(names.map(name => [name, name])), board.stationName || "");
      stationFields.appendChild(App.UI.createFormGroup("所属站点（必填）", station));
      const suffixes = document.createElement("div");
      suffixes.className = "vms-wrap";
      let suffix = board.stationSuffix || "";
      const suffixButtons = ["", "收费站", "收费站入口"].map(function (value) {
        return button(suffixes, value || "原站名", function () {
          suffix = value;
          override.value = "";
          refresh();
        });
      });
      const override = input(board.stationName ? (board.customLabel ?? (board.name === board.stationName ? "" : board.name)) : "");
      override.placeholder = "可微调表内显示名称";
      const displayGroup = App.UI.createFormGroup("表内显示格式（选填）", override);
      displayGroup.appendChild(suffixes);
      stationFields.appendChild(displayGroup);
      editor.appendChild(main);
      editor.appendChild(stationFields);
      const remark = input(board.remark);
      editor.appendChild(App.UI.createFormGroup("默认登记备注（选填）", remark));
      const preview = document.createElement("small");
      preview.setAttribute("aria-live", "polite");
      editor.appendChild(preview);

      function current() {
        return db.buildVmsBoardFields({
          mode: mode, direction: direction.value, stake: stake.value, stationName: station.value,
          stationSuffix: suffix, customLabel: mode === "station" ? override.value : supplement.value
        });
      }
      function refresh() {
        const parsed = db.parseVmsStake(stake.value);
        const invalid = Boolean(stake.value.trim()) && !parsed;
        parsedStake.className = invalid ? "vms-error" : "text-muted";
        parsedStake.textContent = parsed ? "已识别：" + parsed.stake : (invalid ? "桩号格式无效，请用 K+米 或十进制公里" : "");
        stake.setAttribute("aria-invalid", String(invalid));
        suffixButtons.forEach((btn, i) => btn.setAttribute("aria-pressed", String(["", "收费站", "收费站入口"][i] === suffix)));
        const fields = current();
        preview.textContent = fields ? "表内位置：" + fields.name : "";
      }
      const mainButton = button(modes, "主线桩号", () => switchMode("stake"));
      const stationButton = button(modes, "收费站 / 站点", () => switchMode("station"));
      function switchMode(next) {
        mode = next;
        main.hidden = next !== "stake";
        stationFields.hidden = next !== "station";
        mainButton.setAttribute("aria-pressed", String(next === "stake"));
        stationButton.setAttribute("aria-pressed", String(next === "station"));
        refresh();
      }
      [stake, supplement, override].forEach(function (field) {
        field.addEventListener("input", function (event) { if (!event.isComposing) refresh(); });
        field.addEventListener("compositionend", refresh);
      });
      station.addEventListener("change", function () { override.value = ""; refresh(); });
      direction.addEventListener("change", refresh);
      switchMode(mode);
      button(editor, "保存点位", function () {
        const fields = current();
        if (!fields) {
          App.UI.showToast(mode === "stake" ? "请填写有效的主线桩号" : "请选择所属站点", "warning");
          return;
        }
        if (save(db.saveVmsBoard(Object.assign({}, board, fields, { remark: remark.value })))) {
          editor.textContent = "";
          renderBoards();
        }
      });
      button(editor, "取消编辑", function () { editor.textContent = ""; });
    }

    function moveBoard(id, delta) {
      const boards = db.getVmsConfig().boards.sort((a, b) => a.order - b.order);
      const from = boards.findIndex(item => item.id === id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= boards.length) return;
      [boards[from], boards[to]] = [boards[to], boards[from]];
      if (save(db.saveVmsConfig({ boards: boards.map((board, order) => Object.assign({}, board, { order: order })) }))) renderBoards();
    }

    function renderBoards() {
      list.textContent = "";
      const boards = db.getVmsConfig().boards.sort((a, b) => a.order - b.order);
      const label = document.createElement("strong");
      label.textContent = "情报板点位（" + boards.length + "）";
      list.appendChild(label);
      boards.forEach(function (board, index) {
        const row = document.createElement("div");
        row.className = "card section-stack";
        const info = document.createElement("div");
        info.textContent = [board.name, board.stationName, board.stake, board.direction].filter(Boolean).join(" · ");
        row.appendChild(info);
        const actions = document.createElement("div");
        actions.className = "badge-row";
        button(actions, "编辑", () => openBoard(board));
        button(actions, board.enabled ? "停用" : "启用", function () {
          if (save(db.saveVmsBoard({ id: board.id, name: board.name, enabled: !board.enabled }))) renderBoards();
        });
        button(actions, "上移", () => moveBoard(board.id, -1)).disabled = index === 0;
        button(actions, "下移", () => moveBoard(board.id, 1)).disabled = index === boards.length - 1;
        button(actions, "删除", async function () {
          if (await App.UI.confirmDialog("删除情报板点位？", board.name + " 将从点位清单移除，历史登记仍会保留。")) {
            if (save(db.deleteVmsBoard(board.id))) {
              editor.textContent = "";
              renderBoards();
            }
          }
        });
        row.appendChild(actions);
        list.appendChild(row);
      });
      button(list, "添加点位", () => openBoard());
    }
    renderBoards();

    const templateFile = document.createElement("input");
    templateFile.type = "file";
    templateFile.accept = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    templateFile.className = "form-control";
    const templateStatus = document.createElement("div");
    templateStatus.className = "text-muted";
    templateStatus.setAttribute("aria-live", "polite");
    templateStatus.textContent = "展开后读取本机模板";
    const templateGroup = App.UI.createFormGroup("本机 Word 模板", templateFile);
    templateGroup.appendChild(templateStatus);
    const templateHelp = document.createElement("small");
    templateHelp.className = "text-muted";
    templateHelp.textContent = "模板请保留 {date}、{docRecorder} 及 {#rows}…{/rows} 表格行，行内使用 {location}、{reportTime}、{content}、{reporter}、{recorder}、{remark}。表号可以用 {formCode}。";
    templateGroup.appendChild(templateHelp);
    content.appendChild(templateGroup);
    async function updateTemplateStatus() {
      const record = await vms.getCustomTemplateRecord();
      templateStatus.textContent = record ? record.name : "使用内置默认模板";
    }
    function showError(error) {
      App.UI.showToast(error.message || "操作失败，请重试", "error");
    }
    section.addEventListener("toggle", function () {
      if (section.open) updateTemplateStatus().catch(function (error) {
        templateStatus.textContent = error.message || "读取本机模板失败";
      });
    });
    let templateBusy = false;
    async function changeTemplate(action, success) {
      if (templateBusy) return;
      templateBusy = true;
      try {
        await action();
        await updateTemplateStatus();
        App.UI.showToast(success, "success");
      } catch (error) {
        showError(error);
      } finally {
        templateFile.value = "";
        templateBusy = false;
      }
    }
    templateFile.addEventListener("change", function () {
      const file = templateFile.files[0];
      if (file) changeTemplate(() => vms.saveTemplate(file), "自定义模板已保存");
    });
    button(content, "恢复内置默认模板", function () {
      changeTemplate(() => vms.restoreBuiltinTemplate(), "已恢复内置模板");
    });
    const sample = button(content, "测试导出样例 .docx", async function () {
      sample.disabled = true;
      try {
        const prepared = await vms.prepareSampleDocx();
        const result = await vms.deliverDocx(prepared);
        if (result !== "cancelled") App.UI.showToast(result === "shared" ? "样例已分享" : "样例下载已发起", "success");
      } catch (error) {
        showError(error);
      } finally {
        sample.disabled = false;
      }
    });
    button(content, "复制当天情报板汇报", async function () {
      try {
        const ok = await vms.copyVmsTextSummary(App.Utils.formatDateOnly(new Date()));
        App.UI.showToast(ok ? "当天汇报已复制" : "复制失败", ok ? "success" : "warning");
      } catch (error) { showError(error); }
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
