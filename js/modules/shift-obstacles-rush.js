/**
 * 路面障碍物撞击与冲卡车处置记录（标准化话术生成、数据规范化与录入弹窗）。
 * 拆出自 shift-stats.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const DEFAULT_OBSTACLE_HANDLING = "车辆已自行前往高速交警二大队处理";
  const OBSTACLE_VEHICLE_TYPES = ["小型轿车", "小型普通客车", "中型/大型货车", "其他车型"];
  function _ss() { return (App.Modules && App.Modules["shift-stats"]) || {}; }
  function formatTimeCN(hhmm) {
    return _ss().formatTimeCN ? _ss().formatTimeCN(hhmm) : String(hhmm || "");
  }
  function getCurrentTimeHHmm() {
    const d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function persistDraft(opts) {
    if (_ss().persistDraft) _ss().persistDraft(opts);
  }
  function sanitizeCount(raw, allowDecimal) {
    if (_ss().sanitizeCount) return _ss().sanitizeCount(raw, allowDecimal);
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return 0;
    return allowDecimal ? Math.round(n * 100) / 100 : Math.floor(n);
  }

  /**
   * 生成车辆撞障碍物标准记录话术。
   * @param {object} hit - 撞障碍物记录对象
   * @param {number} [seq=1] - 序号（从 1 开始）
   * @returns {string} 标准话术纯文本
   */
  function buildObstacleScript(hit, seq) {
    const idx = typeof seq === "number" && seq > 0 ? seq : 1;
    const reportTime = formatTimeCN(hit.reportTime || hit.time || getCurrentTimeHHmm());
    const incidentTime = formatTimeCN(hit.incidentTime || hit.time || "");
    const plate = String(hit.plate || "").trim().toUpperCase();
    const vType = String(hit.vehicleType || "小型轿车").trim();
    const dir = String(hit.direction || "广西方向").trim();
    const stake = String(hit.stake || "").trim();
    const obstacle = String(hit.obstacle || "路面障碍物").trim() || "路面障碍物";
    const handling = String(hit.handling || DEFAULT_OBSTACLE_HANDLING).trim() || DEFAULT_OBSTACLE_HANDLING;
    return (
      "（" +
      idx +
      "）" +
      reportTime +
      "接监控中心来电，" +
      incidentTime +
      plate +
      vType +
      "行驶至" +
      dir +
      stake +
      "路段，因撞" +
      obstacle +
      "导致车辆损坏，" +
      handling +
      "，当班人员做好记录。"
    );
  }

  /**
   * 清洗并规范化当班“车辆撞障碍物记录”数组，兼容旧历史数据与损坏条目。
   * @param {unknown} rawList - 原始列表
   * @returns {Array<object>} 规范化数组
   */
  function normalizeObstacleHits(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    return rawList
      .filter(function (item) {
        return Boolean(item) && typeof item === "object";
      })
      .map(function (item) {
        const legacyTime = String(item.time || "").trim();
        return {
          id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("obs"),
          plate: String(item.plate || "").trim().toUpperCase(),
          time: legacyTime,
          reportTime: String(item.reportTime || legacyTime || "").trim(),
          incidentTime: String(item.incidentTime || legacyTime || "").trim(),
          vehicleType: String(item.vehicleType || "小型轿车").trim(),
          direction: String(item.direction || "广西方向").trim(),
          stake: String(item.stake || "").trim(),
          obstacle: String(item.obstacle || "路面障碍物").trim(),
          handling: String(item.handling || DEFAULT_OBSTACLE_HANDLING).trim(),
          note: String(item.note || "").trim(),
          imageIds: App.ImageStore
            ? App.ImageStore.normalizeImageIds(item.imageIds)
            : Array.isArray(item.imageIds)
              ? item.imageIds.slice()
              : []
        };
      })
      .filter(function (item) {
        return item.plate !== "";
      });
  }

  /**
   * 将当班撞障碍物记录格式化为单行汇总文案。
   * @param {Array<object>} hits - 撞障碍物记录列表
   * @returns {string} 汇总文本
   */
  function formatObstacleSummary(hits) {
    const list = normalizeObstacleHits(hits);
    if (list.length === 0) {
      return "撞障碍物：0起";
    }
    const details = list.map(function (item) {
      const parts = [item.plate, item.time, item.stake, item.obstacle].filter(Boolean);
      if (item.note) {
        parts.push("备注：" + item.note);
      }
      return parts.join("，");
    });
    return "撞障碍物：" + list.length + "起（" + details.join("；") + "）";
  }

  /**
   * 创建全新的当班情况表单草稿（默认提供 1 条空白当班车辆行，机动班车辆按需添加）。
   * @param {string} [preferredShift] - 保持的班次键
   * @returns {object} 表单草稿对象
   */
  const DEFAULT_RUSH_ROAD_STATUS = "沿途路况正常，收费站已落实入口拒超工作";
  const DEFAULT_RUSH_WEIGHT_STATUS = "现场无称重数据，未造成设施设备损坏";
  const DEFAULT_RUSH_FOLLOW = "已报高速交警及执法局，当班人员做好记录并在现场协助开展入口拒超工作";

  /**
   * 规范化冲卡车处置记录数组，兼容旧历史数据无该字段。
   * @param {unknown} rawList - 原始列表
   * @returns {Array<object>} 规范化数组
   */
  function normalizeRushGateLogs(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    return rawList
      .filter(function (item) {
        return Boolean(item) && typeof item === "object";
      })
      .map(function (item) {
        return {
          id: typeof item.id === "string" && item.id ? item.id : App.Utils.generateId("rush"),
          reportTime: String(item.reportTime || "").trim(),
          startDir: String(item.startDir || "广西方向").trim(),
          startStake: String(item.startStake || "").trim(),
          tollStation: String(item.tollStation || "").trim(),
          arriveTime: String(item.arriveTime || "").trim(),
          verifyTime: String(item.verifyTime || "").trim(),
          vehicleDesc: String(item.vehicleDesc || "").trim(),
          lane: String(item.lane || "").trim(),
          roadStatus: String(item.roadStatus || DEFAULT_RUSH_ROAD_STATUS).trim(),
          weightStatus: String(item.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS).trim(),
          reportFollow: String(item.reportFollow || DEFAULT_RUSH_FOLLOW).trim(),
          createdAt: item.createdAt || Date.now()
        };
      });
  }

  /**
   * 生成冲卡车处置标准话术。
   * @param {object} rec - 冲卡车处置记录
   * @returns {string} 标准话术纯文本
   */
  function buildRushGateScript(rec) {
    const r = rec || {};
    const reportTime = formatTimeCN(r.reportTime || getCurrentTimeHHmm());
    const station = String(r.tollStation || "收费站").trim() || "收费站";
    const startDir = String(r.startDir || "广西方向").trim();
    const startStake = String(r.startStake || "").trim();
    const arriveTime = formatTimeCN(r.arriveTime || "");
    const roadStatus = String(r.roadStatus || DEFAULT_RUSH_ROAD_STATUS).trim() || DEFAULT_RUSH_ROAD_STATUS;
    const verifyTime = formatTimeCN(r.verifyTime || "");
    const vehDesc = String(r.vehicleDesc || "冲卡车辆").trim() || "冲卡车辆";
    const lane = String(r.lane || "").trim();
    const weightStatus = String(r.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS).trim() || DEFAULT_RUSH_WEIGHT_STATUS;
    const follow = String(r.reportFollow || DEFAULT_RUSH_FOLLOW).trim() || DEFAULT_RUSH_FOLLOW;

    return (
      reportTime +
      "接监控中心来电，" +
      station +
      "有车辆强行冲卡上高速，当班人员接报后立即从" +
      startDir +
      startStake +
      "出发前往现场处理。" +
      arriveTime +
      "到达" +
      station +
      "，" +
      roadStatus +
      "。" +
      verifyTime +
      "经现场了解，" +
      vehDesc +
      "在" +
      station +
      lane +
      "强行冲卡上高速，" +
      weightStatus +
      "，" +
      follow +
      "。"
    );
  }

  /**
   * 打开「冲卡车速记与标准话术生成」弹窗。
   * @param {object} targetDraft - 当前当班草稿
   * @param {object | null} [existing=null] - 编辑时传入原记录
   * @param {number} [editIndex=-1] - 编辑索引
   * @returns {void}
   */
  function openRushGateModal(targetDraft, existing, editIndex) {
    const isEdit = Boolean(existing) && typeof editIndex === "number" && editIndex >= 0;
    const form = document.createElement("div");
    const nowHHmm = getCurrentTimeHHmm();

    const reportTimeInput = document.createElement("input");
    reportTimeInput.type = "time";
    reportTimeInput.className = "form-control";
    reportTimeInput.value = isEdit ? existing.reportTime || nowHHmm : nowHHmm;

    const arriveTimeInput = document.createElement("input");
    arriveTimeInput.type = "time";
    arriveTimeInput.className = "form-control";
    arriveTimeInput.value = isEdit ? existing.arriveTime || nowHHmm : nowHHmm;

    const verifyTimeInput = document.createElement("input");
    verifyTimeInput.type = "time";
    verifyTimeInput.className = "form-control";
    verifyTimeInput.value = isEdit ? existing.verifyTime || nowHHmm : nowHHmm;

    const timeRow = document.createElement("div");
    timeRow.className = "form-row-2";
    timeRow.appendChild(App.UI.createFormGroup("接报时间", reportTimeInput));
    timeRow.appendChild(App.UI.createFormGroup("到达时间", arriveTimeInput));
    form.appendChild(timeRow);
    form.appendChild(App.UI.createFormGroup("核实时间", verifyTimeInput));

    // 出发方向 + 出发桩号
    let selectedDir = isEdit && existing.startDir ? existing.startDir : "广西方向";
    const dirRow = document.createElement("div");
    dirRow.className = "comp-mode-switch";
    function renderDirs() {
      dirRow.textContent = "";
      ["广西方向", "广州方向"].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (selectedDir === d ? " is-active" : "");
        b.textContent = d;
        b.addEventListener("click", function () {
          selectedDir = d;
          renderDirs();
          refreshPreview();
        });
        dirRow.appendChild(b);
      });
    }
    renderDirs();

    const startStakeInput = document.createElement("input");
    startStakeInput.type = "text";
    startStakeInput.className = "form-control";
    startStakeInput.placeholder = "如：K2671+000";
    startStakeInput.value = isEdit ? existing.startStake || "" : "";

    const startRow = document.createElement("div");
    startRow.className = "form-row-2";
    startRow.appendChild(App.UI.createFormGroup("出发方向", dirRow));
    startRow.appendChild(App.UI.createFormGroup("出发桩号", startStakeInput));
    form.appendChild(startRow);

    // 收费站（支持快捷点选常用站）+ 冲卡车道
    const stationInput = document.createElement("input");
    stationInput.type = "text";
    stationInput.className = "form-control";
    stationInput.placeholder = "如：唐家站";
    stationInput.value = isEdit ? existing.tollStation || "" : "";

    const laneInput = document.createElement("input");
    laneInput.type = "text";
    laneInput.className = "form-control";
    laneInput.placeholder = "如：82车道";
    laneInput.value = isEdit ? existing.lane || "" : "";

    const stRow = document.createElement("div");
    stRow.className = "form-row-2";
    stRow.appendChild(App.UI.createFormGroup("收费站名称", stationInput, { required: true }));
    stRow.appendChild(App.UI.createFormGroup("冲卡车道", laneInput));
    form.appendChild(stRow);

    // 从「重点管控桩号段」读取辖区常用站供快捷点选
    const pcMod = App.Modules && App.Modules["patrol-checks"];
    const stationNames = (pcMod && pcMod.loadKeyStakes ? pcMod.loadKeyStakes() : [])
      .filter(function (k) { return k && /站$/.test(String(k.name || "")); })
      .map(function (k) { return k.name; });
    if (stationNames.length > 0) {
      const chipBox = document.createElement("div");
      chipBox.className = "quick-tags-box";
      stationNames.forEach(function (nm) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "quick-tag-btn";
        b.textContent = nm;
        b.addEventListener("click", function () {
          stationInput.value = nm;
          refreshPreview();
        });
        chipBox.appendChild(b);
      });
      form.appendChild(chipBox);
    }

    const vehDescInput = document.createElement("input");
    vehDescInput.type = "text";
    vehDescInput.className = "form-control";
    vehDescInput.placeholder = "如：两辆无牌半挂牵引车";
    vehDescInput.value = isEdit ? existing.vehicleDesc || "" : "";
    form.appendChild(App.UI.createFormGroup("车辆描述", vehDescInput, { required: true }));

    const roadStatusInput = document.createElement("textarea");
    roadStatusInput.className = "form-control";
    roadStatusInput.rows = 2;
    roadStatusInput.value = isEdit ? existing.roadStatus || DEFAULT_RUSH_ROAD_STATUS : DEFAULT_RUSH_ROAD_STATUS;
    form.appendChild(App.UI.createFormGroup("路况与处置状态", roadStatusInput));

    const weightStatusInput = document.createElement("textarea");
    weightStatusInput.className = "form-control";
    weightStatusInput.rows = 2;
    weightStatusInput.value = isEdit ? existing.weightStatus || DEFAULT_RUSH_WEIGHT_STATUS : DEFAULT_RUSH_WEIGHT_STATUS;
    form.appendChild(App.UI.createFormGroup("称重与设施情况", weightStatusInput));

    const followInput = document.createElement("textarea");
    followInput.className = "form-control";
    followInput.rows = 2;
    followInput.value = isEdit ? existing.reportFollow || DEFAULT_RUSH_FOLLOW : DEFAULT_RUSH_FOLLOW;
    form.appendChild(App.UI.createFormGroup("上报与后续", followInput));

    const previewBox = document.createElement("div");
    previewBox.className = "obs-script-preview";
    form.appendChild(App.UI.createFormGroup("标准话术实时预览", previewBox));

    function collectObj() {
      return {
        id: isEdit ? existing.id : App.Utils.generateId("rush"),
        reportTime: reportTimeInput.value || nowHHmm,
        startDir: selectedDir,
        startStake: startStakeInput.value.trim(),
        tollStation: stationInput.value.trim(),
        arriveTime: arriveTimeInput.value || nowHHmm,
        verifyTime: verifyTimeInput.value || nowHHmm,
        vehicleDesc: vehDescInput.value.trim(),
        lane: laneInput.value.trim(),
        roadStatus: roadStatusInput.value.trim() || DEFAULT_RUSH_ROAD_STATUS,
        weightStatus: weightStatusInput.value.trim() || DEFAULT_RUSH_WEIGHT_STATUS,
        reportFollow: followInput.value.trim() || DEFAULT_RUSH_FOLLOW,
        createdAt: isEdit ? existing.createdAt || Date.now() : Date.now()
      };
    }

    function refreshPreview() {
      previewBox.textContent = buildRushGateScript(collectObj());
    }

    [
      reportTimeInput,
      arriveTimeInput,
      verifyTimeInput,
      startStakeInput,
      stationInput,
      laneInput,
      vehDescInput,
      roadStatusInput,
      weightStatusInput,
      followInput
    ].forEach(function (el) {
      el.addEventListener("input", refreshPreview);
      el.addEventListener("change", refreshPreview);
    });
    refreshPreview();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const copyOnlyBtn = document.createElement("button");
    copyOnlyBtn.type = "button";
    copyOnlyBtn.className = "btn btn-secondary";
    copyOnlyBtn.textContent = "复制话术";

    const copyAndAddBtn = document.createElement("button");
    copyAndAddBtn.type = "button";
    copyAndAddBtn.className = "btn btn-primary";
    copyAndAddBtn.textContent = isEdit ? "保存并复制话术" : "复制并记入冲卡 +1";

    footer.appendChild(cancelBtn);
    footer.appendChild(copyOnlyBtn);
    footer.appendChild(copyAndAddBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑冲卡车处置记录" : "冲卡车处置速记",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    copyOnlyBtn.addEventListener("click", function () {
      const txt = buildRushGateScript(collectObj());
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制冲卡车处置话术" : "复制失败", ok ? "success" : "error");
      });
    });

    copyAndAddBtn.addEventListener("click", function () {
      const rec = collectObj();
      if (!rec.tollStation) {
        App.UI.showToast("请填写收费站名称", "warning");
        stationInput.focus();
        return;
      }
      if (!rec.vehicleDesc) {
        App.UI.showToast("请填写车辆描述", "warning");
        vehDescInput.focus();
        return;
      }
      if (!Array.isArray(targetDraft.rushGateLogs)) {
        targetDraft.rushGateLogs = [];
      }
      if (isEdit) {
        targetDraft.rushGateLogs[editIndex] = rec;
      } else {
        targetDraft.rushGateLogs.push(rec);
        targetDraft.dailySummary.rushGateCount = sanitizeCount(targetDraft.dailySummary.rushGateCount, false) + 1;
      }
      persistDraft();
      const txt = buildRushGateScript(rec);
      close();
      App.renderCurrentTab();
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(
          isEdit
            ? ok ? "已保存并复制话术" : "已保存修改"
            : ok ? "已保存并记入冲卡 +1，话术已复制" : "已保存并记入冲卡 +1",
          "success"
        );
      });
    });
  }

  /**
   * 打开“车辆撞障碍物速记 → 标准话术自动生成”弹窗，支持实时预览、一键复制话术与保存。
   * @param {object} targetDraft - 当前当班草稿
   * @param {object | null} [existingHit=null] - 编辑时传入原记录
   * @param {number} [editIndex=-1] - 编辑索引
   * @returns {void}
   */
  function openObstacleHitModal(targetDraft, existingHit, editIndex) {
    const isEdit = Boolean(existingHit) && typeof editIndex === "number" && editIndex >= 0;
    const seqNum = isEdit
      ? editIndex + 1
      : Array.isArray(targetDraft.obstacleHits)
        ? targetDraft.obstacleHits.length + 1
        : 1;
    const form = document.createElement("div");

    const nowHHmm = getCurrentTimeHHmm();
    const reportTimeInput = document.createElement("input");
    reportTimeInput.type = "time";
    reportTimeInput.className = "form-control";
    reportTimeInput.value = isEdit ? existingHit.reportTime || existingHit.time || nowHHmm : nowHHmm;

    const incidentTimeInput = document.createElement("input");
    incidentTimeInput.type = "time";
    incidentTimeInput.className = "form-control";
    incidentTimeInput.value = isEdit ? existingHit.incidentTime || existingHit.time || nowHHmm : nowHHmm;

    const rowTime = document.createElement("div");
    rowTime.className = "form-row-2";
    rowTime.appendChild(App.UI.createFormGroup("接报时间", reportTimeInput));
    rowTime.appendChild(App.UI.createFormGroup("事发时间", incidentTimeInput));
    form.appendChild(rowTime);

    const plateInput = document.createElement("input");
    plateInput.type = "text";
    plateInput.className = "form-control";
    plateInput.placeholder = "如：粤EA16770";
    plateInput.value = isEdit ? existingHit.plate || "" : "";

    const vehicleTypeInput = document.createElement("input");
    vehicleTypeInput.type = "text";
    vehicleTypeInput.className = "form-control";
    vehicleTypeInput.placeholder = "如：小型轿车";
    vehicleTypeInput.value = isEdit ? existingHit.vehicleType || "小型轿车" : "小型轿车";

    const vTypeChips = document.createElement("div");
    vTypeChips.className = "quick-tags-box";
    OBSTACLE_VEHICLE_TYPES.forEach(function (vt) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "quick-tag-btn";
      b.textContent = vt;
      b.addEventListener("click", function () {
        vehicleTypeInput.value = vt;
        updateScriptPreview();
      });
      vTypeChips.appendChild(b);
    });

    const rowVeh = document.createElement("div");
    rowVeh.className = "form-row-2";
    rowVeh.appendChild(App.UI.createFormGroup("车牌号", plateInput, { required: true }));
    rowVeh.appendChild(App.UI.createFormGroup("车型", vehicleTypeInput));
    form.appendChild(rowVeh);
    form.appendChild(vTypeChips);

    // 方向单选（广西方向 / 广州方向）+ 桩号
    let selectedDir = isEdit && existingHit.direction ? existingHit.direction : "广西方向";
    const dirRow = document.createElement("div");
    dirRow.className = "comp-mode-switch";
    function renderDirToggle() {
      dirRow.textContent = "";
      ["广西方向", "广州方向"].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (selectedDir === d ? " is-active" : "");
        b.textContent = d;
        b.addEventListener("click", function () {
          selectedDir = d;
          renderDirToggle();
          updateScriptPreview();
        });
        dirRow.appendChild(b);
      });
    }
    renderDirToggle();

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "如：K2659";
    stakeInput.value = isEdit ? existingHit.stake || "" : "";

    const rowLoc = document.createElement("div");
    rowLoc.className = "form-row-2";
    rowLoc.appendChild(App.UI.createFormGroup("行驶方向", dirRow));
    rowLoc.appendChild(App.UI.createFormGroup("桩号", stakeInput));
    form.appendChild(rowLoc);

    const obstacleInput = document.createElement("input");
    obstacleInput.type = "text";
    obstacleInput.className = "form-control";
    obstacleInput.placeholder = "默认：路面障碍物";
    obstacleInput.value = isEdit ? existingHit.obstacle || "路面障碍物" : "路面障碍物";
    form.appendChild(App.UI.createFormGroup("障碍物名称", obstacleInput));

    const handlingInput = document.createElement("textarea");
    handlingInput.className = "form-control";
    handlingInput.rows = 2;
    handlingInput.value = isEdit
      ? existingHit.handling || DEFAULT_OBSTACLE_HANDLING
      : DEFAULT_OBSTACLE_HANDLING;
    form.appendChild(App.UI.createFormGroup("处置情况", handlingInput));

    // 实时标准话术预览区
    const previewBox = document.createElement("div");
    previewBox.className = "obs-script-preview";
    form.appendChild(App.UI.createFormGroup("标准话术实时预览", previewBox));

    function collectHitObj() {
      return {
        id: isEdit ? existingHit.id : App.Utils.generateId("obs"),
        plate: plateInput.value.trim().toUpperCase(),
        time: incidentTimeInput.value || reportTimeInput.value || nowHHmm,
        reportTime: reportTimeInput.value || nowHHmm,
        incidentTime: incidentTimeInput.value || nowHHmm,
        vehicleType: vehicleTypeInput.value.trim() || "小型轿车",
        direction: selectedDir,
        stake: stakeInput.value.trim(),
        obstacle: obstacleInput.value.trim() || "路面障碍物",
        handling: handlingInput.value.trim() || DEFAULT_OBSTACLE_HANDLING,
        note: noteInput.value.trim(),
        imageIds: imagePicker.getImageIds()
      };
    }

    function updateScriptPreview() {
      previewBox.textContent = buildObstacleScript(
        {
          reportTime: reportTimeInput.value || nowHHmm,
          incidentTime: incidentTimeInput.value || nowHHmm,
          plate: plateInput.value.trim().toUpperCase() || "粤XXXXX",
          vehicleType: vehicleTypeInput.value.trim() || "小型轿车",
          direction: selectedDir,
          stake: stakeInput.value.trim() || "K26XX",
          obstacle: obstacleInput.value.trim() || "路面障碍物",
          handling: handlingInput.value.trim() || DEFAULT_OBSTACLE_HANDLING
        },
        seqNum
      );
    }

    var noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "选填：补充备注...";
    noteInput.value = isEdit ? existingHit.note || "" : "";
    form.appendChild(App.UI.createFormGroup("补充备注（选填）", noteInput));

    var imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingHit.imageIds : [],
      label: "现场照片（异物 / 受损部位，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    [reportTimeInput, incidentTimeInput, plateInput, vehicleTypeInput, stakeInput, obstacleInput, handlingInput].forEach(
      function (el) {
        el.addEventListener("input", updateScriptPreview);
        el.addEventListener("change", updateScriptPreview);
      }
    );
    updateScriptPreview();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const copyAndSaveBtn = document.createElement("button");
    copyAndSaveBtn.type = "button";
    copyAndSaveBtn.className = "btn btn-secondary";
    copyAndSaveBtn.textContent = "复制话术并保存";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "仅保存";

    footer.appendChild(cancelBtn);
    footer.appendChild(copyAndSaveBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑撞障碍物记录" : "撞障碍物速记（自动生成话术）",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    function commitHit(doCopy) {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候片刻", "warning");
        return;
      }
      const plate = plateInput.value.trim().toUpperCase();
      if (!plate) {
        App.UI.showToast("请填写车牌号", "warning");
        plateInput.focus();
        return;
      }
      const hit = collectHitObj();
      if (!Array.isArray(targetDraft.obstacleHits)) {
        targetDraft.obstacleHits = [];
      }
      if (isEdit) {
        targetDraft.obstacleHits[editIndex] = hit;
      } else {
        targetDraft.obstacleHits.push(hit);
      }
      saved = true;
      imagePicker.commitDeletions();
      persistDraft();
      const scriptText = buildObstacleScript(hit, seqNum);
      close();
      App.renderCurrentTab();
      if (doCopy) {
        App.Utils.copyText(scriptText).then(function (ok) {
          App.UI.showToast(ok ? "已保存并复制标准话术" : "已保存，但复制失败", ok ? "success" : "warning");
        });
      } else {
        App.UI.showToast(isEdit ? "已更新撞障碍物记录" : "已添加撞障碍物记录", "success");
      }
    }

    cancelBtn.addEventListener("click", close);
    copyAndSaveBtn.addEventListener("click", function () { commitHit(true); });
    saveBtn.addEventListener("click", function () { commitHit(false); });
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-obstacles-rush"] = {
    buildObstacleScript: buildObstacleScript,
    normalizeObstacleHits: normalizeObstacleHits,
    formatObstacleSummary: formatObstacleSummary,
    normalizeRushGateLogs: normalizeRushGateLogs,
    buildRushGateScript: buildRushGateScript,
    openRushGateModal: openRushGateModal,
    openObstacleHitModal: openObstacleHitModal
  };
})(window);
