/**
 * 重点管控桩号、预设巡查路线与当班路线分段核查引擎。
 * 拆出自 patrol-checks.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _pc() { return (App.Modules && App.Modules["patrol-checks"]) || {}; }
  function collectRouteWaypoints(opts) { return _pc().collectRouteWaypoints ? _pc().collectRouteWaypoints(opts) : []; }

  const ROUTE_STORAGE_KEY = "luzheng_patrol_route_v1";
  const PRESET_ROUTES_STORAGE_KEY = "luzheng_preset_routes_v1";
  const KEY_STAKES_STORAGE_KEY = "luzheng_key_stakes_v1";
  let routePlannerExpanded = false;
  let routePlannerTab = "construction"; // "construction"（施工） | "events"（事件跟踪与其他）
  let activeRouteId = "";
  let routeIncludeNormalCz = false;
  let routeRainMode = false;
  let routeHolidayMode = false;

  // 三中队参考固定路线（仅在用户点击「一键导入参考路线」时写入，支持自由改名与调整节点）
  const DEFAULT_PRESET_ROUTES = [
    {
      id: "route_demo_1",
      name: "路线一（先云东海后黄田）",
      start: "龙甫服务区",
      turn: "云东海收费站",
      turn2: "黄田收费站",
      end: "龙甫服务区"
    },
    {
      id: "route_demo_2",
      name: "路线二（先黄田后云东海）",
      start: "龙甫服务区",
      turn: "黄田收费站",
      turn2: "云东海收费站",
      end: "龙甫服务区"
    }
  ];

  // 三中队辖区默认核心重要桩号模板（优先读取全线桩号库 stake-library.js，精确到米）
  const DEFAULT_KEY_STAKES =
    App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getSquadStakes === "function"
      ? App.Data.StakeLibrary.getSquadStakes("squad3", { coreOnly: true })
      : [
          { name: "黄田互通", stake: "K2658+639", note: "二/三中队交界" },
          { name: "黄田收费站", stake: "K2659+073", note: "2入3出" },
          { name: "英兴隧道", stake: "K2660+384", note: "K2660+384～K2660+599（长215米）" },
          { name: "英兴互通立交", stake: "K2661+160", note: "接汕湛高速" },
          { name: "大崛岭2号隧道", stake: "K2662+126", note: "K2662+126～K2662+570（长445米）" },
          { name: "大崛岭1号隧道", stake: "K2662+757", note: "K2662+757～K2663+809（长1052米）" },
          { name: "马头塘隧道", stake: "K2665+066", note: "K2665+066～K2666+101（长1035米）" },
          { name: "下布隧道", stake: "K2669+464", note: "K2669+464～K2669+884（长420米）" },
          { name: "四会西收费站", stake: "K2671+133", note: "3入4出" },
          { name: "龙甫服务区", stake: "K2677+794", note: "南区/北区服务区检查点" },
          { name: "张洞互通立交", stake: "K2686+883", note: "接肇花高速/广佛肇高速" },
          { name: "沙沥互通立交", stake: "K2691+686", note: "沙沥互通枢纽" },
          { name: "大旺收费站", stake: "K2693+786", note: "4入4出" },
          { name: "北江特大桥", stake: "K2695+740", note: "长2913.38米" },
          { name: "肇庆佛山分界点", stake: "K2699+100", note: "肇庆/佛山市界" },
          { name: "唐家收费站", stake: "K2705+942", note: "4入6出" },
          { name: "云东海站", stake: "K2706+000", note: "云东海收费站，三中队终点调头位" }
        ];

  /**
   * 读取本地保存的重要桩号列表（按桩号从小到大排序）。
   * @returns {Array<{id: string, name: string, stake: string, note: string}>} 重要桩号数组
   */
  function loadKeyStakes() {
    try {
      const raw = global.localStorage.getItem(KEY_STAKES_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(function (x) {
          return x && typeof x === "object" && String(x.name || "").trim() && String(x.stake || "").trim();
        })
        .map(function (x, i) {
          const exact = parseExactStake(x.stake);
          const riskTags = Array.isArray(x.riskTags)
            ? x.riskTags.map(function (t) { return String(t || "").trim(); }).filter(Boolean)
            : [];
          return {
            id: typeof x.id === "string" && x.id ? x.id : "ks_" + (i + 1) + "_" + Date.now(),
            name: String(x.name || "").trim(),
            stake: exact !== null ? formatExactStake(exact) : String(x.stake || "").trim(),
            riskTags: riskTags,
            customRisk: typeof x.customRisk === "string" ? x.customRisk.trim() : "",
            note: typeof x.note === "string" ? x.note.trim() : ""
          };
        })
        .sort(function (a, b) {
          const na = parseExactStake(a.stake);
          const nb = parseExactStake(b.stake);
          if (na !== null && nb !== null) return na - nb;
          return 0;
        });
    } catch (_) {
      return [];
    }
  }

  /**
   * 保存重要桩号列表至 localStorage。
   * @param {Array<{id: string, name: string, stake: string, note?: string}>} list - 重要桩号列表
   * @returns {void}
   */
  function saveKeyStakes(list) {
    try {
      const sorted = (Array.isArray(list) ? list : [])
        .slice()
        .sort(function (a, b) {
          const na = parseExactStake(a.stake);
          const nb = parseExactStake(b.stake);
          if (na !== null && nb !== null) return na - nb;
          return 0;
        });
      global.localStorage.setItem(KEY_STAKES_STORAGE_KEY, JSON.stringify(sorted));
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 解析路线节点输入（支持直接填精确桩号如 K2677+790，也支持填已保存的重要桩号名称如「龙甫服务区」）。
   * @param {string} raw - 用户输入文本
   * @param {Array<object>} [keyStakes] - 可选传入的重要桩号列表
   * @returns {{km: number, label: string, name: string} | null} 解析结果或 null
   */
  function resolveRouteNode(raw, keyStakes) {
    const text = String(raw || "").trim();
    if (!text) {
      return null;
    }
    const list = Array.isArray(keyStakes) ? keyStakes : loadKeyStakes();
    const searchPools = [list];
    if (Array.isArray(DEFAULT_KEY_STAKES) && DEFAULT_KEY_STAKES.length > 0 && list !== DEFAULT_KEY_STAKES) {
      searchPools.push(DEFAULT_KEY_STAKES);
    }
    // 1. 优先精准匹配重要桩号名称（或兼容“收费站/站”后缀差异，如“黄田收费站”匹配“黄田站”）；若本地桩号库为空或缺失核心节点，自动兜底匹配默认桩号库
    const normNodeText = text.replace(/(收费站|站)$/, "");
    for (let p = 0; p < searchPools.length; p += 1) {
      const pool = searchPools[p];
      for (let i = 0; i < pool.length; i += 1) {
        const item = pool[i];
        const normItemName = String(item.name || "").replace(/(收费站|站)$/, "");
        if (
          text === item.name ||
          text.indexOf(item.name) === 0 ||
          (normNodeText && normItemName && normNodeText === normItemName)
        ) {
          const km = parseExactStake(item.stake);
          if (km !== null) {
            return { km: km, label: item.name + " " + formatExactStake(km), name: item.name };
          }
        }
      }
    }
    // 2. 尝试按精确桩号解析
    const directKm = parseExactStake(text);
    if (directKm !== null) {
      // 若恰好匹配某个重要桩号，顺带附带名称更直观
      const matched = list.find(function (item) {
        const ikm = parseExactStake(item.stake);
        return ikm !== null && Math.abs(ikm - directKm) < 0.0005;
      });
      return {
        km: directKm,
        label: matched ? matched.name + " " + formatExactStake(directKm) : formatExactStake(directKm),
        name: matched ? matched.name : ""
      };
    }
    return null;
  }

  /**
   * 打开「重要桩号管理」弹窗（支持新增、编辑、删除及一键导入三中队 13 个默认桩号）。
   * @param {Function} [onChanged] - 数据变更回调
   * @returns {void}
   */
  // 重点管控桩号段预设风险分类标签（动态读取 App.CustomDB，支持用户自由扩展）
  const KEY_STAKE_RISK_TAGS = [
    "隧道",
    "桥梁",
    "高边坡",
    "雨天防汛",
    "节假日/潮汐",
    "燃气管道交叉段",
    "建筑控制区易违建段",
    "其他重点段"
  ];
  function getKeyStakeRiskTagList() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("keyStakeRiskTags")
      : KEY_STAKE_RISK_TAGS;
  }

  /**
   * 获取重点桩号的风险分类标签（完全向后兼容旧记录：未填 riskTags 时按名称自动识别隧道/桥梁）。
   * @param {object} item - 重要桩号对象
   * @returns {string[]} 风险标签数组
   */
  function getKeyStakeRiskTags(item) {
    if (!item || typeof item !== "object") {
      return [];
    }
    const tags = [];
    if (Array.isArray(item.riskTags) && item.riskTags.length > 0) {
      item.riskTags.forEach(function (t) {
        const clean = String(t || "").trim();
        if (clean && tags.indexOf(clean) === -1) {
          tags.push(clean);
        }
      });
    } else {
      const name = String(item.name || "");
      if (/隧道/.test(name)) tags.push("隧道");
      else if (/大桥|高架|桥/.test(name)) tags.push("桥梁");
    }
    if (item.customRisk && String(item.customRisk).trim()) {
      const cr = String(item.customRisk).trim();
      if (tags.indexOf(cr) === -1) {
        tags.push(cr);
      }
    }
    return tags;
  }

  /**
   * 打开「重点管控桩号段（原重要桩号/隧道）」管理弹窗：
   * 支持风险分类多选标签、管控提示/备注、编辑、按风险筛选与桩号升/降序排列。
   * @param {Function} [onChanged] - 变更回调
   * @returns {void}
   */
  function openKeyStakesModal(onChanged, opts) {
    const readOnly = Boolean(opts && opts.readOnly);
    const body = document.createElement("div");
    body.className = "section-stack";
    body.style.cssText = "max-width:100%;min-width:0;overflow-x:hidden;box-sizing:border-box;";

    let selectedRisks = new Set();
    let filterRisk = "全部";
    let searchQuery = "";
    let sortOrder = "asc"; // "asc" | "desc"

    /**
     * 打开独立的二级「修改桩号/桥梁」弹窗：原地修改名称、精确桩号、风险标签与备注，
     * 保存后保持列表当前筛选与滚动位置不跳动。
     * @param {object} targetItem - 待修改的重点桩号对象
     * @returns {void}
     */
    function openEditKeyStakeModal(targetItem) {
      if (!targetItem) return;
      const editBody = document.createElement("div");
      editBody.className = "section-stack";

      const eNameIn = document.createElement("input");
      eNameIn.type = "text";
      eNameIn.className = "form-control";
      eNameIn.placeholder = "名称（如：北江特大桥、犁公顶隧道）";
      eNameIn.value = targetItem.name || "";

      const eStakeIn = document.createElement("input");
      eStakeIn.type = "text";
      eStakeIn.className = "form-control";
      eStakeIn.placeholder = "精确桩号（如 2695740 → K2695+740）";
      eStakeIn.value = targetItem.stake || "";
      if (App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
        App.RoadFeatures.bindStakeAutoFormat(eStakeIn, { mode: "single" });
      }

      const eRow1 = document.createElement("div");
      eRow1.className = "form-row-2";
      eRow1.appendChild(App.UI.createFormGroup("点位 / 桥梁名称", eNameIn, { required: true }));
      eRow1.appendChild(App.UI.createFormGroup("精确桩号", eStakeIn, { required: true }));
      editBody.appendChild(eRow1);

      const curRiskTagList = getKeyStakeRiskTagList();
      const eRisks = new Set(
        Array.isArray(targetItem.riskTags) && targetItem.riskTags.length > 0
          ? targetItem.riskTags
          : getKeyStakeRiskTags(targetItem).filter(function (t) { return curRiskTagList.indexOf(t) !== -1; })
      );

      const eRiskBox = document.createElement("div");
      eRiskBox.className = "chip-scroll-x";

      const eCustomIn = document.createElement("input");
      eCustomIn.type = "text";
      eCustomIn.className = "form-control";
      eCustomIn.placeholder = "输入自定义风险类型（如：易积水段、团雾多发段）";
      eCustomIn.value = targetItem.customRisk || "";
      const eCustomGroup = App.UI.createFormGroup("自定义风险说明（选填）", eCustomIn);

      function renderEditRiskChips() {
        eRiskBox.textContent = "";
        getKeyStakeRiskTagList().forEach(function (tag) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "chip-btn" + (eRisks.has(tag) ? " is-active" : "");
          btn.textContent = tag;
          btn.addEventListener("click", function () {
            if (eRisks.has(tag)) eRisks.delete(tag);
            else eRisks.add(tag);
            renderEditRiskChips();
          });
          eRiskBox.appendChild(btn);
        });
        eCustomGroup.hidden = !eRisks.has("其他重点段");
      }
      renderEditRiskChips();
      editBody.appendChild(App.UI.createFormGroup("风险类型标签（可多选）", eRiskBox));
      editBody.appendChild(eCustomGroup);

      const eNoteIn = document.createElement("input");
      eNoteIn.type = "text";
      eNoteIn.className = "form-control";
      eNoteIn.placeholder = "如：特大桥、3入4出、跨线渡槽、注意观察护栏";
      eNoteIn.value = targetItem.note || "";
      editBody.appendChild(App.UI.createFormGroup("管控提示 / 备注（选填）", eNoteIn));

      const eFooter = document.createDocumentFragment();
      const eCancelBtn = document.createElement("button");
      eCancelBtn.type = "button";
      eCancelBtn.className = "btn btn-outline";
      eCancelBtn.textContent = "取消";
      const eSaveBtn = document.createElement("button");
      eSaveBtn.type = "button";
      eSaveBtn.className = "btn btn-primary";
      eSaveBtn.textContent = "保存修改";
      eFooter.appendChild(eCancelBtn);
      eFooter.appendChild(eSaveBtn);

      const closeEdit = App.UI.openModal({
        title: "修改桩号 / 桥梁信息",
        bodyEl: editBody,
        footerEl: eFooter
      });

      eCancelBtn.addEventListener("click", closeEdit);

      function commitEdit() {
        const nextName = eNameIn.value.trim();
        const nextStakeRaw = eStakeIn.value.trim();
        const nextKm = parseExactStake(nextStakeRaw);
        if (!nextName) {
          App.UI.showToast("请填写点位或桥梁名称", "warning");
          eNameIn.focus();
          return;
        }
        if (nextKm === null) {
          App.UI.showToast("请输入有效的精确桩号（如 K2677+794）", "warning");
          eStakeIn.focus();
          return;
        }
        const formatted = formatExactStake(nextKm);
        const list = loadKeyStakes();
        const idx = list.findIndex(function (x) { return x.id === targetItem.id; });
        if (idx === -1) {
          closeEdit();
          return;
        }
        list[idx] = Object.assign({}, list[idx], {
          name: nextName,
          stake: formatted,
          riskTags: Array.from(eRisks),
          customRisk: eRisks.has("其他重点段") ? eCustomIn.value.trim() : "",
          note: eNoteIn.value.trim()
        });
        saveKeyStakes(list);
        closeEdit();
        renderFilterBar();
        renderList();
        notify();
        App.UI.showToast("已修改：" + nextName + " " + formatted, "success");
      }

      eSaveBtn.addEventListener("click", commitEdit);
      [eNameIn, eStakeIn, eNoteIn].forEach(function (inp) {
        inp.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commitEdit();
          }
        });
      });

      global.requestAnimationFrame(function () {
        eNameIn.focus();
      });
    }

    // 1. 分中队全线官方桩号库快捷导入卡（支持一/二/三中队按核心或全量导入）
    const stakeLib = App.Data && App.Data.StakeLibrary ? App.Data.StakeLibrary : null;
    const squadImportCard = document.createElement("div");
    squadImportCard.className = "card";
    squadImportCard.style.padding = "10px 12px";

    const currentSquadName =
      App.Modules && App.Modules["squad-settings"] && typeof App.Modules["squad-settings"].getConfig === "function"
        ? App.Modules["squad-settings"].getConfig().squadName
        : "";
    let selectedSquadKey = stakeLib ? stakeLib.detectSquadKey(currentSquadName) : "squad3";

    const squadHeader = document.createElement("div");
    squadHeader.className = "card-header";
    squadHeader.style.marginBottom = "8px";
    const squadTitle = document.createElement("strong");
    squadTitle.textContent = "二广高速全线分中队桩号库导入";
    squadHeader.appendChild(squadTitle);
    squadImportCard.appendChild(squadHeader);

    const squadSelect = document.createElement("select");
    squadSelect.className = "form-control";
    const squadList = stakeLib
      ? stakeLib.SQUADS
      : [{ key: "squad3", name: "三中队", rangeLabel: "黄田互通 — 云东海收费站" }];
    squadList.forEach(function (sq) {
      const opt = document.createElement("option");
      opt.value = sq.key;
      opt.textContent = sq.name + "（" + sq.rangeLabel + " · " + sq.jurisdictionMin + "～" + sq.jurisdictionMax + "）";
      squadSelect.appendChild(opt);
    });
    squadSelect.value = selectedSquadKey;
    squadImportCard.appendChild(squadSelect);

    const importBtnRow = document.createElement("div");
    importBtnRow.className = "form-row-2";
    importBtnRow.style.marginTop = "8px";

    const importCoreBtn = document.createElement("button");
    importCoreBtn.type = "button";
    importCoreBtn.className = "btn btn-secondary btn-block";

    const importAllBtn = document.createElement("button");
    importAllBtn.type = "button";
    importAllBtn.className = "btn btn-outline btn-block";

    function updateSquadImportLabels() {
      const coreItems = stakeLib ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: true }) : DEFAULT_KEY_STAKES;
      const allItems = stakeLib ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: false }) : DEFAULT_KEY_STAKES;
      importCoreBtn.textContent = "导入核心点位 (" + coreItems.length + ")";
      importAllBtn.textContent = "导入全部构造物 (" + allItems.length + ")";
    }
    updateSquadImportLabels();
    squadSelect.addEventListener("change", function () {
      selectedSquadKey = squadSelect.value;
      updateSquadImportLabels();
    });

    importBtnRow.appendChild(importCoreBtn);
    importBtnRow.appendChild(importAllBtn);
    squadImportCard.appendChild(importBtnRow);

    const importHint = document.createElement("div");
    importHint.className = "text-muted";
    importHint.style.fontSize = "12px";
    importHint.style.marginTop = "6px";
    importHint.textContent = "核心点位含互通、收费站、服务区、隧道、特大桥、西气东输管线及潮汐开口；全部构造物另含沿线全部大中桥/高架/分离立交。";
    squadImportCard.appendChild(importHint);
    if (!readOnly) {
      body.appendChild(squadImportCard);
    }

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "名称（如：大崛岭1号隧道、某燃气交叉段）";

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "精确桩号（如 2663500 → K2663+500）";
    if (App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
      App.RoadFeatures.bindStakeAutoFormat(stakeInput, { mode: "single" });
    }

    const row1 = document.createElement("div");
    row1.className = "form-row-2";
    row1.appendChild(App.UI.createFormGroup("点位名称", nameInput));
    row1.appendChild(App.UI.createFormGroup("精确桩号", stakeInput));
    addCard.appendChild(row1);

    // 风险类型标签多选胶囊
    const riskBox = document.createElement("div");
    riskBox.className = "chip-scroll-x";
    riskBox.style.marginBottom = "8px";

    const customRiskInput = document.createElement("input");
    customRiskInput.type = "text";
    customRiskInput.className = "form-control";
    customRiskInput.placeholder = "输入自定义风险类型（如：易积水段、团雾多发段）";
    const customRiskGroup = App.UI.createFormGroup("自定义风险说明（选填）", customRiskInput);
    customRiskGroup.hidden = true;

    function renderRiskChips() {
      riskBox.textContent = "";
      getKeyStakeRiskTagList().forEach(function (tag) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (selectedRisks.has(tag) ? " is-active" : "");
        btn.textContent = tag;
        btn.addEventListener("click", function () {
          if (selectedRisks.has(tag)) {
            selectedRisks.delete(tag);
          } else {
            selectedRisks.add(tag);
          }
          renderRiskChips();
        });
        riskBox.appendChild(btn);
      });
      customRiskGroup.hidden = !selectedRisks.has("其他重点段");
    }
    renderRiskChips();

    addCard.appendChild(App.UI.createFormGroup("风险类型标签（可多选）", riskBox));
    addCard.appendChild(customRiskGroup);

    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "如：驾车降速观察隔离栅、留意动土反光物";
    addCard.appendChild(App.UI.createFormGroup("管控提示 / 备注（选填）", noteInput));

    const btnRow = document.createElement("div");
    btnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 添加重点桩号";

    btnRow.appendChild(addBtn);
    addCard.appendChild(btnRow);
    if (!readOnly) {
      body.appendChild(addCard);
    }

    function resetForm() {
      nameInput.value = "";
      stakeInput.value = "";
      noteInput.value = "";
      customRiskInput.value = "";
      selectedRisks = new Set();
      renderRiskChips();
    }

    // 筛选、搜索与排序条
    const filterBar = document.createElement("div");
    filterBar.className = "card";
    filterBar.style.padding = "8px 10px";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "快速检索点位名称或桩号（如：2662、隧道、古水、西气东输）...";
    searchInput.style.marginBottom = "8px";
    searchInput.addEventListener("input", function () {
      searchQuery = searchInput.value.trim().toLowerCase();
      renderFilterBar();
      renderList();
    });
    filterBar.appendChild(searchInput);

    const riskFilterRow = document.createElement("div");
    riskFilterRow.className = "chip-scroll-x";
    filterBar.appendChild(riskFilterRow);

    const sortRow = document.createElement("div");
    sortRow.className = "badge-row";
    sortRow.style.marginTop = "8px";
    filterBar.appendChild(sortRow);
    body.appendChild(filterBar);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notify() {
      if (typeof onChanged === "function") {
        onChanged();
      }
      App.renderCurrentTab();
    }

    function renderFilterBar() {
      riskFilterRow.textContent = "";
      ["全部"].concat(getKeyStakeRiskTagList()).forEach(function (tg) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (filterRisk === tg ? " is-active" : "");
        b.textContent = tg === "全部" ? "全部类型" : tg;
        b.addEventListener("click", function () {
          filterRisk = tg;
          renderFilterBar();
          renderList();
        });
        riskFilterRow.appendChild(b);
      });

      sortRow.textContent = "";
      [
        { key: "asc", label: "按桩号升序 ↑" },
        { key: "desc", label: "按桩号降序 ↓" }
      ].forEach(function (s) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (sortOrder === s.key ? "btn-primary" : "btn-outline");
        b.textContent = s.label;
        b.addEventListener("click", function () {
          sortOrder = s.key;
          renderFilterBar();
          renderList();
        });
        sortRow.appendChild(b);
      });

      // 批量清理按钮（仅设置管理模式显示）
      const curList = loadKeyStakes();
      if (!readOnly && curList.length > 0) {
        const isFiltered = filterRisk !== "全部" || Boolean(searchQuery);
        if (isFiltered) {
          const matched = curList.filter(function (item) {
            if (filterRisk !== "全部" && getKeyStakeRiskTags(item).indexOf(filterRisk) === -1) return false;
            if (searchQuery) {
              const hay = [item.name, item.stake, item.note, item.customRisk].join(" ").toLowerCase();
              if (hay.indexOf(searchQuery) === -1) return false;
            }
            return true;
          });
          if (matched.length > 0 && matched.length < curList.length) {
            const delMatchedBtn = document.createElement("button");
            delMatchedBtn.type = "button";
            delMatchedBtn.className = "btn btn-sm btn-danger-outline";
            delMatchedBtn.textContent = "删当前筛选 (" + matched.length + ")";
            delMatchedBtn.addEventListener("click", function () {
              App.UI.confirmDialog(
                "删除当前筛选的桩号",
                "确认批量删除当前筛选命中的 " + matched.length + " 个重点桩号？其余 " + (curList.length - matched.length) + " 个点位将保留。",
                { confirmText: "确认删除", danger: true }
              ).then(function (ok) {
                if (!ok) return;
                const dropIds = new Set(matched.map(function (m) { return m.id; }));
                const remain = loadKeyStakes().filter(function (x) { return !dropIds.has(x.id); });
                saveKeyStakes(remain);
                renderFilterBar();
                renderList();
                notify();
                App.UI.showToast("已批量删除 " + matched.length + " 个桩号", "info");
              });
            });
            sortRow.appendChild(delMatchedBtn);
          }
        }

        const clearAllBtn = document.createElement("button");
        clearAllBtn.type = "button";
        clearAllBtn.className = "btn btn-sm btn-danger-outline";
        clearAllBtn.style.marginLeft = "auto";
        clearAllBtn.textContent = "一键清空 (" + curList.length + ")";
        clearAllBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "一键清空桩号库",
            "确认清空当前全部 " + curList.length + " 个重点管控桩号？清空后可在上方重新选择本中队一键导入（不会删除历史事件记录）。",
            { confirmText: "确认清空", danger: true }
          ).then(function (ok) {
            if (!ok) return;
            saveKeyStakes([]);
            resetForm();
            filterRisk = "全部";
            searchQuery = "";
            searchInput.value = "";
            renderFilterBar();
            renderList();
            notify();
            App.UI.showToast("已清空全部重点桩号，可重新选择中队导入", "success");
          });
        });
        sortRow.appendChild(clearAllBtn);
      }
    }

    function renderList() {
      listBox.textContent = "";
      const rawList = loadKeyStakes();
      if (rawList.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            "暂无重点管控桩号段",
            "可在上方选择一/二/三中队一键导入官方桩号库，或手动添加自定义重点点位。"
          )
        );
        return;
      }

      const filtered = rawList
        .filter(function (item) {
          if (filterRisk !== "全部" && getKeyStakeRiskTags(item).indexOf(filterRisk) === -1) {
            return false;
          }
          if (searchQuery) {
            const hay = [item.name, item.stake, item.note, item.customRisk].join(" ").toLowerCase();
            if (hay.indexOf(searchQuery) === -1) return false;
          }
          return true;
        })
        .slice()
        .sort(function (a, b) {
          const ka = parseExactStake(a.stake);
          const kb = parseExactStake(b.stake);
          if (ka !== null && kb !== null && ka !== kb) {
            return sortOrder === "asc" ? ka - kb : kb - ka;
          }
          return 0;
        });

      const countTip = document.createElement("div");
      countTip.className = "text-muted";
      countTip.style.fontSize = "12px";
      countTip.textContent = "已入库 " + rawList.length + " 个点位" + (filtered.length !== rawList.length ? "（当前匹配 " + filtered.length + " 个）" : "");
      listBox.appendChild(countTip);

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无匹配的重点桩号", "可清空搜索关键词或切换风险类型标签。")
        );
        return;
      }

      filtered.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.name;
        const meta = document.createElement("span");
        meta.className = "badge badge-primary";
        meta.style.marginLeft = "8px";
        meta.textContent = item.stake;
        info.appendChild(title);
        info.appendChild(meta);

        // 展示风险分类标签
        const rTags = getKeyStakeRiskTags(item);
        if (rTags.length > 0) {
          const rRow = document.createElement("div");
          rRow.className = "badge-row";
          rRow.style.marginTop = "6px";
          rTags.forEach(function (rt) {
            const tone = rt === "隧道" || rt === "燃气管道交叉段" || rt === "高边坡" ? "warning" : "primary";
            rRow.appendChild(App.UI.createBadge(rt, tone));
          });
          info.appendChild(rRow);
        }

        if (item.note) {
          const noteDiv = document.createElement("div");
          noteDiv.className = "text-muted";
          noteDiv.style.marginTop = "4px";
          noteDiv.textContent = "管控提示：" + item.note;
          info.appendChild(noteDiv);
        }

        // 显示该重点桩号周边（±500m）的未闭环与历史累计事件数量
        const nearStats = countEventsNearKeyStake(item, 0.5);
        const statRow = document.createElement("div");
        statRow.className = "badge-row";
        statRow.style.marginTop = "6px";
        statRow.appendChild(
          App.UI.createBadge("待办 " + nearStats.openCount, nearStats.openCount > 0 ? "danger" : "neutral")
        );
        statRow.appendChild(App.UI.createBadge("累计 " + nearStats.totalCount, "neutral"));
        info.appendChild(statRow);

        const ops = document.createElement("div");
        ops.className = "badge-row";

        if (nearStats.totalCount > 0) {
          const viewEventsBtn = document.createElement("button");
          viewEventsBtn.type = "button";
          viewEventsBtn.className = "btn btn-sm btn-secondary";
          viewEventsBtn.textContent = "看事件";
          viewEventsBtn.addEventListener("click", function () {
            const centerKm = parseExactStake(item.stake);
            if (centerKm !== null && App.Modules && App.Modules.issues && App.Modules.issues.focusByKeyStake) {
              App.Modules.issues.focusByKeyStake(item.name, centerKm, 0.5);
              App.navigateTo("issues");
            }
          });
          ops.appendChild(viewEventsBtn);
        }

        if (!readOnly) {
          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "btn btn-sm btn-outline";
          editBtn.textContent = "修改";
          editBtn.addEventListener("click", function () {
            openEditKeyStakeModal(item);
          });
          ops.appendChild(editBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "btn btn-sm btn-danger-outline";
          delBtn.textContent = "删除";
          delBtn.addEventListener("click", function () {
            const next = loadKeyStakes().filter(function (x) {
              return x.id !== item.id;
            });
            saveKeyStakes(next);
            renderFilterBar();
            renderList();
            notify();
            App.UI.showToast("已删除该重点桩号", "info");
          });
          ops.appendChild(delBtn);
        }

        head.appendChild(info);
        head.appendChild(ops);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      const stakeRaw = stakeInput.value.trim();
      const km = parseExactStake(stakeRaw);
      if (!name) {
        App.UI.showToast("请填写点位名称", "warning");
        nameInput.focus();
        return;
      }
      if (km === null) {
        App.UI.showToast("请输入有效的精确桩号（如 K2677+790）", "warning");
        stakeInput.focus();
        return;
      }
      const list = loadKeyStakes();
      const formatted = formatExactStake(km);
      const riskTags = Array.from(selectedRisks);
      const customRisk = selectedRisks.has("其他重点段") ? customRiskInput.value.trim() : "";
      const note = noteInput.value.trim();

      const existsIdx = list.findIndex(function (x) { return x.name === name; });
      if (existsIdx !== -1) {
        list[existsIdx].stake = formatted;
        list[existsIdx].riskTags = riskTags;
        list[existsIdx].customRisk = customRisk;
        list[existsIdx].note = note;
      } else {
        list.push({
          id: App.Utils.generateId("ks"),
          name: name,
          stake: formatted,
          riskTags: riskTags,
          customRisk: customRisk,
          note: note
        });
      }
      saveKeyStakes(list);
      resetForm();
      renderFilterBar();
      renderList();
      notify();
      App.UI.showToast("已保存重点桩号：" + name + " " + formatted, "success");
    });

    function importFromSquadLibrary(coreOnly) {
      const sqMeta = stakeLib ? stakeLib.getSquadMeta(selectedSquadKey) : { name: "三中队" };
      const templates = stakeLib
        ? stakeLib.getSquadStakes(selectedSquadKey, { coreOnly: coreOnly })
        : DEFAULT_KEY_STAKES;
      const list = loadKeyStakes();
      let added = 0;
      let updated = 0;
      templates.forEach(function (def, i) {
        const autoTags = Array.isArray(def.riskTags) && def.riskTags.length > 0 ? def.riskTags.slice() : getKeyStakeRiskTags(def);
        const existing = list.find(function (x) { return x.name === def.name; });
        if (!existing) {
          list.push({
            id: App.Utils.generateId("ks" + i),
            name: def.name,
            stake: def.stake,
            riskTags: autoTags,
            customRisk: "",
            note: def.note || ""
          });
          added += 1;
        } else if (existing.stake !== def.stake) {
          // 已有同名旧估算点位自动校准为路线图精确桩号，同时保留用户原有备注与风险标签
          existing.stake = def.stake;
          if (!existing.note && def.note) existing.note = def.note;
          if ((!existing.riskTags || existing.riskTags.length === 0) && autoTags.length > 0) {
            existing.riskTags = autoTags;
          }
          updated += 1;
        }
      });
      if (added === 0 && updated === 0) {
        App.UI.showToast(sqMeta.name + (coreOnly ? "核心点位" : "全部构造物") + "均已在桩号库中", "info");
        return;
      }
      saveKeyStakes(list);
      renderFilterBar();
      renderList();
      notify();
      const msgParts = [];
      if (added > 0) msgParts.push("新增 " + added + " 个");
      if (updated > 0) msgParts.push("校准桩号 " + updated + " 个");
      App.UI.showToast(sqMeta.name + "桩号库：" + msgParts.join("，"), "success");
    }

    importCoreBtn.addEventListener("click", function () {
      importFromSquadLibrary(true);
    });
    importAllBtn.addEventListener("click", function () {
      importFromSquadLibrary(false);
    });

    renderFilterBar();
    renderList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: readOnly ? "重点管控桩号点位" : "重点管控桩号段管理",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 精确到米的桩号解析函数，兼容“广州方向K2610+500”“广西方向K2685+050”“K2610+500”“2610.5”等格式。
   * @param {string | object} raw - 原始文本或记录对象
   * @returns {number | null} 精确到米的公里数值（如 2610.5 表示 K2610+500），无法解析返回 null
   */
  function parseExactStake(raw) {
    const candidates =
      typeof raw === "string"
        ? [raw]
        : raw && typeof raw === "object"
          ? [raw.stake, raw.title, raw.description, raw.areaName, raw.note]
          : [];
    for (let i = 0; i < candidates.length; i += 1) {
      const text = String(candidates[i] || "").trim();
      if (!text) {
        continue;
      }
      // 优先匹配 K2610+500 或 2610+500（精确到米）
      const plusMatch = text.match(/[kK]?\s*(\d{1,5})\s*\+\s*(\d{1,4})/);
      if (plusMatch) {
        const km = Number(plusMatch[1]);
        const meters = Number(plusMatch[2]);
        if (Number.isFinite(km) && Number.isFinite(meters)) {
          return Math.round((km * 1000 + meters)) / 1000;
        }
      }
      // 其次匹配 K2610.5 或 K2610
      const kMatch = text.match(/[kK]\s*(\d{1,5}(?:\.\d{1,3})?)/);
      if (kMatch) {
        const val = Number(kMatch[1]);
        if (Number.isFinite(val)) {
          return Math.round(val * 1000) / 1000;
        }
      }
      // 纯数字输入（如路线框里直接填 2610.5）
      const pureMatch = text.match(/^(\d{1,5}(?:\.\d{1,3})?)$/);
      if (pureMatch) {
        const num = Number(pureMatch[1]);
        if (Number.isFinite(num)) {
          return Math.round(num * 1000) / 1000;
        }
      }
    }
    return null;
  }

  /**
   * 将公里数值格式化为标准精确桩号（如 2610.5 -> K2610+500）。
   * @param {number} kmVal - 精确到米的公里数值
   * @returns {string} 标准桩号字符串
   */
  function formatExactStake(kmVal) {
    if (!Number.isFinite(kmVal)) {
      return "";
    }
    const totalMeters = Math.round(kmVal * 1000);
    const km = Math.floor(totalMeters / 1000);
    const m = Math.abs(totalMeters % 1000);
    return "K" + km + "+" + String(m).padStart(3, "0");
  }

  /**
   * 读取保存的本班巡查路线节点（出发 / 调头1 / 调头2 / 结束）。
   * @returns {{start: string, turn: string, turn2: string, end: string}} 路线节点对象
   */
  function loadSavedRoute() {
    try {
      const raw = global.localStorage.getItem(ROUTE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            start: typeof parsed.start === "string" ? parsed.start : "",
            turn: typeof parsed.turn === "string" ? parsed.turn : "",
            turn2: typeof parsed.turn2 === "string" ? parsed.turn2 : "",
            end: typeof parsed.end === "string" ? parsed.end : ""
          };
        }
      }
    } catch (_) {
      // 忽略异常
    }
    return { start: "", turn: "", turn2: "", end: "" };
  }

  /**
   * 根据出发、调头1、调头2（选填）、结束（选填，留空同出发）生成完整一趟的顺路待办清单。
   * 支持直接填精确桩号（如 K2677+790）或已保存的重要桩号名称（如 龙甫服务区）。
   * 广州方向：桩号从小到大（asc）；广西方向：桩号从大到小（desc）。
   * @param {string} startRaw - 出发点
   * @param {string} turn1Raw - 调头点 1
   * @param {string} endRaw - 结束点（留空默认等于出发点）
   * @param {{includeNormalCz?: boolean, turn2Raw?: string}} [opts] - 附加选项（含调头点 2）
   * @returns {{legs: Array<object>, totalCount: number, hasValidRoute: boolean, unlocatedCount: number}} 规划结果
   */
  function planRouteLegs(startRaw, turn1Raw, endRaw, opts) {
    const keyStakes = loadKeyStakes();
    const startNode = resolveRouteNode(startRaw, keyStakes);
    const turn1Node = resolveRouteNode(turn1Raw, keyStakes);
    const turn2Raw = opts && typeof opts.turn2Raw === "string" ? opts.turn2Raw : "";
    const turn2Node = String(turn2Raw || "").trim() ? resolveRouteNode(turn2Raw, keyStakes) : null;
    const endNode = String(endRaw || "").trim() ? resolveRouteNode(endRaw, keyStakes) : startNode;
    const incNormalCz = Boolean(opts && opts.includeNormalCz);
    const rainMode = Boolean(opts && opts.rainMode);
    const holidayMode = Boolean(opts && opts.holidayMode);

    const allPoints = collectRouteWaypoints({
      order: "asc",
      direction: "全部",
      includeNormalCz: incNormalCz
    }).map(function (wp) {
      const exact = parseExactStake(wp.stakeLabel) !== null ? parseExactStake(wp.stakeLabel) : parseExactStake(wp.raw);
      return Object.assign({}, wp, {
        stakeNum: exact,
        stakeLabel: exact !== null ? formatExactStake(exact) : wp.stakeLabel
      });
    });

    // 当开启「雨天防汛」或「节假日/潮汐」场景开关时，把带对应标签的重点管控桩号顺路插入路线
    if (rainMode || holidayMode) {
      keyStakes.forEach(function (ks) {
        if (!ks) return;
        const km = Number.isFinite(ks.stakeKm) ? ks.stakeKm : parseExactStake(ks.stake);
        if (km === null) return;
        const tags = getKeyStakeRiskTags(ks);
        const nameAndNote = String(ks.name || "") + " " + String(ks.note || "");
        const hitRain = rainMode && (tags.indexOf("雨天防汛") !== -1 || tags.indexOf("高边坡") !== -1 || /积水|边坡|排水|超高/.test(nameAndNote));
        const hitHoliday = holidayMode && (tags.indexOf("节假日/潮汐") !== -1 || tags.indexOf("隧道") !== -1 || /潮汐|服务区|隧道/.test(nameAndNote));
        if (!hitRain && !hitHoliday) return;
        const sceneLbl = hitRain && hitHoliday ? "防汛·节假日重点" : hitRain ? "雨天防汛重点" : "节假日/潮汐重点";
        allPoints.push({
          kind: "sceneAlert",
          kindLabel: sceneLbl,
          tone: hitRain ? "warning" : "danger",
          direction: "双向",
          stakeNum: km,
          stakeLabel: formatExactStake(km),
          title: ks.name + (ks.note ? "（" + ks.note + "）" : ""),
          raw: ks
        });
      });
    }

    // 联动「桥下空间」：存在隐患的点位始终顺路展示；开启雨天防汛时同步展示本月未查桥下空间
    const appDataForUb = App.getData ? App.getData() : null;
    const ubList = appDataForUb && Array.isArray(appDataForUb.underBridgeSites) ? appDataForUb.underBridgeSites : [];
    const curMonthKey = App.Utils && App.Utils.getCurrentMonthKey ? App.Utils.getCurrentMonthKey(new Date()) : "";
    ubList.forEach(function (ub) {
      if (!ub) return;
      const isHazard = ub.status === "存在隐患";
      const doneMonth = ub.lastCheckedMonth === curMonthKey || String(ub.lastCheckedAt || "").indexOf(curMonthKey) === 0;
      if (!isHazard && !(rainMode && !doneMonth)) return;
      const km = parseExactStake(ub.stake);
      if (km === null) return;
      allPoints.push({
        kind: "underBridge",
        kindLabel: isHazard ? "桥下隐患" : "桥下本月未查",
        tone: isHazard ? "danger" : "warning",
        direction: "双向",
        stakeNum: km,
        stakeLabel: formatExactStake(km),
        title: ub.name + (isHazard && ub.hazardDesc ? "：" + ub.hazardDesc : ub.accessNote ? "（" + ub.accessNote + "）" : ""),
        raw: ub
      });
    });

    const unlocatedCount = allPoints.filter(function (p) {
      return p.stakeNum === null;
    }).length;

    // 构建顺序节点链：出发 -> 调头1 -> (调头2) -> (结束)
    const nodes = [];
    if (startNode) nodes.push(startNode);
    if (turn1Node && (!nodes.length || nodes[nodes.length - 1].km !== turn1Node.km)) {
      nodes.push(turn1Node);
    }
    if (turn2Node && (!nodes.length || nodes[nodes.length - 1].km !== turn2Node.km)) {
      nodes.push(turn2Node);
    }
    if (endNode && (!nodes.length || nodes[nodes.length - 1].km !== endNode.km)) {
      nodes.push(endNode);
    }

    if (nodes.length < 2) {
      return {
        legs: [],
        totalCount: 0,
        hasValidRoute: false,
        unlocatedCount: unlocatedCount
      };
    }

    function buildLeg(label, fromNode, toNode) {
      const isAsc = toNode.km > fromNode.km;
      const direction = isAsc ? "广州方向" : "广西方向";
      const minKm = Math.min(fromNode.km, toNode.km);
      const maxKm = Math.max(fromNode.km, toNode.km);
      const points = allPoints
        .filter(function (p) {
          if (p.stakeNum === null) {
            return false;
          }
          if (p.stakeNum < minKm || p.stakeNum > maxKm) {
            return false;
          }
          return p.direction === direction || p.direction === "双向";
        })
        .sort(function (a, b) {
          return isAsc ? a.stakeNum - b.stakeNum : b.stakeNum - a.stakeNum;
        });

      return {
        label: label,
        direction: direction,
        fromLabel: fromNode.label,
        toLabel: toNode.label,
        orderSymbol: isAsc ? "↑" : "↓",
        points: points
      };
    }

    const legs = [];
    const segCount = nodes.length - 1;
    for (let i = 0; i < segCount; i += 1) {
      const label = segCount === 2 ? (i === 0 ? "去程" : "返程") : "第 " + (i + 1) + " 段";
      legs.push(buildLeg(label, nodes[i], nodes[i + 1]));
    }

    const totalCount = legs.reduce(function (sum, leg) {
      return sum + leg.points.length;
    }, 0);

    return {
      legs: legs,
      totalCount: totalCount,
      hasValidRoute: true,
      unlocatedCount: unlocatedCount
    };
  }

  /**
   * 计算指定桩号（或事件/记录对象）相对于重点桩号库的临近点位与所属区间文案。
   * 例如：“近龙甫服务区（约350m）” 或 “四会西站 ↔ 龙甫服务区”。
   * @param {string | object} raw - 桩号文本或事件/施工/建控区对象
   * @param {Array<object>} [keyStakes] - 可选传入重点桩号列表
   * @returns {{km: number, nearLabel: string, segmentLabel: string, badgeLabel: string} | null} 定位描述或 null
   */
  function describeStakeLocation(raw, keyStakes) {
    const list = Array.isArray(keyStakes) ? keyStakes : loadKeyStakes();
    if (list.length === 0) {
      return null;
    }
    const km = parseExactStake(raw);
    if (km === null) {
      return null;
    }
    const parsedList = list
      .map(function (it) {
        return { name: it.name, km: parseExactStake(it.stake) };
      })
      .filter(function (it) {
        return it.km !== null;
      })
      .sort(function (a, b) {
        return a.km - b.km;
      });
    if (parsedList.length === 0) {
      return null;
    }

    // 1. 找最近点位
    let nearest = parsedList[0];
    let minDiff = Math.abs(km - nearest.km);
    for (let i = 1; i < parsedList.length; i += 1) {
      const diff = Math.abs(km - parsedList[i].km);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = parsedList[i];
      }
    }
    const diffMeters = Math.round(minDiff * 1000);
    let nearLabel = "";
    if (diffMeters <= 30) {
      nearLabel = nearest.name;
    } else if (diffMeters <= 500) {
      nearLabel = "近" + nearest.name + "（约" + diffMeters + "m）";
    }

    // 2. 找所属区间（前后两个重点桩号）
    let segmentLabel = "";
    for (let j = 0; j < parsedList.length - 1; j += 1) {
      const a = parsedList[j];
      const b = parsedList[j + 1];
      if (km >= a.km && km <= b.km) {
        segmentLabel = a.name + " ↔ " + b.name;
        break;
      }
    }
    if (!segmentLabel) {
      if (km < parsedList[0].km) {
        segmentLabel = parsedList[0].name + "以北";
      } else if (km > parsedList[parsedList.length - 1].km) {
        segmentLabel = parsedList[parsedList.length - 1].name + "以南";
      }
    }

    return {
      km: km,
      nearLabel: nearLabel,
      segmentLabel: segmentLabel,
      badgeLabel: nearLabel || segmentLabel
    };
  }

  /**
   * 统计某个重点桩号周边（默认 ±500m）的未闭环事件数与历史累计事件数。
   * @param {{km?: number, stake?: string}} item - 重点桩号对象
   * @param {number} [radiusKm=0.5] - 半径（公里）
   * @returns {{openCount: number, totalCount: number}} 统计结果
   */
  function countEventsNearKeyStake(item, radiusKm) {
    const center = typeof item.km === "number" ? item.km : parseExactStake(item.stake);
    const radius = typeof radiusKm === "number" ? radiusKm : 0.5;
    if (center === null) {
      return { openCount: 0, totalCount: 0 };
    }
    const issues = (App.getData && App.getData().issues) || [];
    let openCount = 0;
    let totalCount = 0;
    issues.forEach(function (iss) {
      if (!iss) return;
      const km = parseExactStake(iss);
      if (km !== null && Math.abs(km - center) <= radius) {
        totalCount += 1;
        if (iss.status !== "已闭环" && iss.status !== "已销号") {
          openCount += 1;
        }
      }
    });
    return { openCount: openCount, totalCount: totalCount };
  }

  /**
   * 读取保存的固定巡查路线列表。
   * @returns {Array<{id: string, name: string, start: string, turn: string, turn2: string, end: string}>} 固定路线数组
   */
  function loadPresetRoutes() {
    try {
      const raw = global.localStorage.getItem(PRESET_ROUTES_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(function (x) {
          return x && typeof x === "object" && String(x.name || "").trim();
        })
        .map(function (x, i) {
          return {
            id: typeof x.id === "string" && x.id ? x.id : "route_" + (i + 1),
            name: String(x.name || "").trim(),
            start: String(x.start || "").trim(),
            turn: String(x.turn || "").trim(),
            turn2: String(x.turn2 || "").trim(),
            end: String(x.end || "").trim()
          };
        });
    } catch (_) {
      return [];
    }
  }

  /**
   * 保存固定巡查路线列表。
   * @param {Array<object>} list - 路线列表
   * @returns {void}
   */
  function savePresetRoutes(list) {
    try {
      global.localStorage.setItem(PRESET_ROUTES_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 生成本趟巡查重点提示纯文本（发车前一键发班组群提醒司机与副驾）。
   * @param {string} routeName - 当前路线名称
   * @param {object} plan - planRouteLegs 返回结果
   * @returns {string} 简明重点提示文本
   */
  function buildRouteBriefText(routeName, plan) {
    const lines = [
      "【本趟巡查重点 · " + (routeName || "固定路线") + "】",
      "共 " + (plan && plan.totalCount ? plan.totalCount : 0) + " 处沿途重点事项："
    ];
    const keyStakes = loadKeyStakes();
    (plan && plan.legs ? plan.legs : []).forEach(function (leg) {
      if (!leg.points || leg.points.length === 0) {
        return;
      }
      lines.push("▸ " + leg.label + "（" + leg.direction + "：" + leg.fromLabel + " " + leg.orderSymbol + " " + leg.toLabel + "）");
      leg.points.forEach(function (wp, idx) {
        const loc = describeStakeLocation(wp.stakeLabel, keyStakes);
        const locTag = loc && loc.badgeLabel ? "（" + loc.badgeLabel + "）" : "";
        lines.push("  " + (idx + 1) + ". [" + wp.kindLabel + "] " + wp.stakeLabel + locTag + " " + wp.title);
      });
    });
    return lines.join("\n");
  }

  /**
   * 打开「固定巡查路线设置」弹窗（支持维护中队常用的 2 条或多条路线及一键导入参考模板）。
   * @param {Function} [onChanged] - 变更回调
   * @returns {void}
   */
  function openPresetRoutesModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.placeholder = "路线名称（如：路线一 · 全线北南往返）";

    const datalistId = "luzheng-key-stakes-modal-dl";
    const dl = document.createElement("datalist");
    dl.id = datalistId;
    loadKeyStakes().forEach(function (ks) {
      const opt = document.createElement("option");
      opt.value = ks.name;
      opt.label = ks.stake;
      dl.appendChild(opt);
    });
    addCard.appendChild(dl);

    const sInput = document.createElement("input");
    sInput.type = "text";
    sInput.className = "form-control";
    sInput.setAttribute("list", datalistId);
    sInput.placeholder = "出发（如 龙甫服务区）";

    const t1Input = document.createElement("input");
    t1Input.type = "text";
    t1Input.className = "form-control";
    t1Input.setAttribute("list", datalistId);
    t1Input.placeholder = "调头1（如 唐家站）";

    const t2Input = document.createElement("input");
    t2Input.type = "text";
    t2Input.className = "form-control";
    t2Input.setAttribute("list", datalistId);
    t2Input.placeholder = "调头2 选填（如 黄田站）";

    const eInput = document.createElement("input");
    eInput.type = "text";
    eInput.className = "form-control";
    eInput.setAttribute("list", datalistId);
    eInput.placeholder = "结束 选填（留空同出发）";

    const grid = document.createElement("div");
    grid.className = "shift-route-inputs";
    grid.appendChild(App.UI.createFormGroup("出发点", sInput));
    grid.appendChild(App.UI.createFormGroup("调头位 1", t1Input));
    grid.appendChild(App.UI.createFormGroup("调头位 2（选填）", t2Input));
    grid.appendChild(App.UI.createFormGroup("结束点（选填）", eInput));

    const btnRow = document.createElement("div");
    btnRow.className = "form-row-2";
    btnRow.style.marginTop = "8px";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.textContent = "+ 保存为固定路线";

    const cancelEditBtn = document.createElement("button");
    cancelEditBtn.type = "button";
    cancelEditBtn.className = "btn btn-outline btn-block";
    cancelEditBtn.textContent = "取消编辑";
    cancelEditBtn.hidden = true;

    const demoBtn = document.createElement("button");
    demoBtn.type = "button";
    demoBtn.className = "btn btn-secondary btn-block";
    demoBtn.textContent = "导入参考路线(2条)";

    btnRow.appendChild(addBtn);
    btnRow.appendChild(demoBtn);
    btnRow.appendChild(cancelEditBtn);

    let editingRouteId = null;
    function resetRouteForm() {
      editingRouteId = null;
      nameInput.value = "";
      sInput.value = "";
      t1Input.value = "";
      t2Input.value = "";
      eInput.value = "";
      addBtn.textContent = "+ 保存为固定路线";
      demoBtn.hidden = false;
      cancelEditBtn.hidden = true;
    }
    cancelEditBtn.addEventListener("click", resetRouteForm);

    addCard.appendChild(App.UI.createFormGroup("路线名称", nameInput));
    addCard.appendChild(grid);
    addCard.appendChild(btnRow);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notify() {
      if (typeof onChanged === "function") onChanged();
      App.renderCurrentTab();
    }

    function renderRoutesList() {
      listBox.textContent = "";
      const list = loadPresetRoutes();
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("暂无固定路线", "添加本中队常用的 2 条路线后，出车前点一下即可切换查看整趟顺路待办。")
        );
        return;
      }
      list.forEach(function (r) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "0";

        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = r.name;
        const seq = [r.start, r.turn, r.turn2, r.end || r.start].filter(Boolean).join(" → ");
        const sub = document.createElement("div");
        sub.className = "text-muted";
        sub.style.marginTop = "2px";
        sub.textContent = seq;
        info.appendChild(title);
        info.appendChild(sub);

        const opGroup = document.createElement("div");
        opGroup.className = "badge-row";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-secondary";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          editingRouteId = r.id;
          nameInput.value = r.name || "";
          sInput.value = r.start || "";
          t1Input.value = r.turn || "";
          t2Input.value = r.turn2 || "";
          eInput.value = r.end || "";
          addBtn.textContent = "保存路线修改";
          demoBtn.hidden = true;
          cancelEditBtn.hidden = false;
          nameInput.focus();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const next = loadPresetRoutes().filter(function (x) {
            return x.id !== r.id;
          });
          savePresetRoutes(next);
          if (editingRouteId === r.id) {
            resetRouteForm();
          }
          if (activeRouteId === r.id) {
            activeRouteId = next[0] ? next[0].id : "";
          }
          renderRoutesList();
          notify();
          App.UI.showToast("已删除该固定路线", "info");
        });

        opGroup.appendChild(editBtn);
        opGroup.appendChild(delBtn);
        head.appendChild(info);
        head.appendChild(opGroup);
        card.appendChild(head);
        listBox.appendChild(card);
      });
    }

    addBtn.addEventListener("click", function () {
      const name = nameInput.value.trim();
      const start = sInput.value.trim();
      const turn = t1Input.value.trim();
      if (!name || !start || !turn) {
        App.UI.showToast("请填写路线名称、出发点与调头位1", "warning");
        return;
      }
      const list = loadPresetRoutes();
      if (editingRouteId) {
        const updated = list.map(function (item) {
          if (item.id === editingRouteId) {
            return {
              id: item.id,
              name: name,
              start: start,
              turn: turn,
              turn2: t2Input.value.trim(),
              end: eInput.value.trim()
            };
          }
          return item;
        });
        savePresetRoutes(updated);
        activeRouteId = editingRouteId;
        resetRouteForm();
        renderRoutesList();
        notify();
        App.UI.showToast("已更新固定路线：" + name, "success");
        return;
      }
      const newId = App.Utils.generateId("rt");
      list.push({
        id: newId,
        name: name,
        start: start,
        turn: turn,
        turn2: t2Input.value.trim(),
        end: eInput.value.trim()
      });
      savePresetRoutes(list);
      activeRouteId = newId;
      resetRouteForm();
      renderRoutesList();
      notify();
      App.UI.showToast("已保存固定路线：" + name, "success");
    });

    demoBtn.addEventListener("click", function () {
      const list = loadPresetRoutes();
      let added = 0;
      DEFAULT_PRESET_ROUTES.forEach(function (d) {
        if (!list.some(function (x) { return x.name === d.name; })) {
          list.push(Object.assign({}, d, { id: App.Utils.generateId("rt") }));
          added += 1;
        }
      });
      if (added === 0) {
        App.UI.showToast("参考路线已在列表中", "info");
        return;
      }
      savePresetRoutes(list);
      if (!activeRouteId && list[0]) {
        activeRouteId = list[0].id;
      }
      renderRoutesList();
      notify();
      App.UI.showToast("已导入 " + added + " 条参考路线，可自由修改", "success");
    });

    renderRoutesList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";
    const close = App.UI.openModal({
      title: "固定巡查路线设置",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 获取当前激活固定路线的简短摘要（供合并后的“班次+路线”锁定栏显示）。
   * @returns {{name: string, constructionCount: number, eventCount: number} | null} 路线摘要
   */
  function getActiveRouteId() {
    const routes = loadPresetRoutes();
    if (!routes.some(function (r) { return r.id === activeRouteId; })) {
      activeRouteId = routes[0] ? routes[0].id : "";
    }
    return activeRouteId;
  }

  function setActiveRouteId(id) {
    activeRouteId = String(id || "");
  }

  /** 沿可通行方向排序节点，保留重复过站，到必巡站集合完成或本路段调头位为止。 */
  function planPatrolContinuation(last, nodes, options) {
    const o = options || {};
    const directions = o.directions || [];
    const stops = Array.isArray(nodes) ? nodes : [];
    if (!last || directions.length !== 2 || !o.resolveStake || !o.isRequired) return null;
    function resolveDirection(value) {
      const key = String(value || "").trim().toLowerCase();
      return directions.find(function (item) {
        return [item.code, item.label].concat(item.aliases || []).some(function (alias) {
          return String(alias || "").trim().toLowerCase() === key;
        });
      });
    }
    const stopKey = o.stopKey || function (node) { return node.nodeType + "|" + node.name; };
    const currentKey = stopKey(last);
    const current = stops.find(function (node) {
      return node && (stopKey(node) === currentKey || (!o.stopKey && node.name === last.name));
    });
    const direction = resolveDirection(last.outgoingDirection || last.direction);
    const anchored = Number.isFinite(o.anchorStakeM);
    const currentStake = anchored ? o.anchorStakeM : (o.resolveStake(last) ?? (current ? o.resolveStake(current) : null));
    if (!direction || !Number.isFinite(currentStake)) return null;
    const opposite = directions.find(function (item) { return item !== direction; });
    const canTurn = o.canTurn || function (node) { return node && node.defaultUturn; };
    const seen = new Set();
    const candidates = stops.filter(function (node) {
      if (!node || !node.name || !["toll_gate", "service_area"].includes(node.nodeType) || o.isExcluded?.(node)) return false;
      const key = stopKey(node);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(function (node) { return { node, stake: o.resolveStake(node) }; })
      .filter(function (item) { return Number.isFinite(item.stake); });
    const segments = Array.isArray(o.segments) ? o.segments : [];
    function locate(stake, lineCode) {
      let position = null;
      for (const [index, segment] of segments.entries()) {
        if (segment && Number.isFinite(segment.startM) && Number.isFinite(segment.endM) &&
          (!lineCode || !segment.lineCode || segment.lineCode === lineCode) &&
          stake >= Math.min(segment.startM, segment.endM) && stake <= Math.max(segment.startM, segment.endM)) {
          if (position && segments[position.index].lineCode !== segment.lineCode) return null;
          if (!position) position = { index, offset: Math.abs(stake - segment.startM) };
        }
      }
      return position;
    }
    const currentPosition = locate(currentStake, last.lineCode || (current && current.lineCode));
    candidates.forEach(function (item) { item.position = locate(item.stake, item.node.lineCode); });
    if (!currentPosition && candidates.some(function (item) { return item.position; })) return null;
    // 有分段坐标时沿 segments[] 推进。旧模板缺少分段坐标时按模板桩号排序。
    function comparePositions(a, b) {
      return a.index - b.index || a.offset - b.offset;
    }
    const ordered = Array.isArray(o.orderedNodes) ? o.orderedNodes : stops;
    const deltas = new Map(directions.map(function (dir) { return [dir, 0]; }));
    let previous = null;
    // 路线模板按行车顺序保存。掉头站的离站方向从下一段起生效。
    for (const node of ordered) {
      if (!node || !["toll_gate", "service_area"].includes(node.nodeType)) continue;
      const stake = o.resolveStake(node);
      if (!Number.isFinite(stake)) {
        if (node.defaultUturn || node.isBoundary) previous = null;
        continue;
      }
      const out = resolveDirection(node.outDirection || node.direction);
      if (previous && previous.stake !== stake) {
        const legDir = previous.out || (!(node.defaultUturn || node.isBoundary) && out);
        if (legDir) deltas.set(legDir, deltas.get(legDir) + Math.sign(stake - previous.stake));
      }
      previous = { stake, out };
    }

    function stakeDirection(dir) {
      const reverseDir = dir === direction ? opposite : direction;
      const observed = deltas.get(dir);
      const reverseObserved = deltas.get(reverseDir);
      if (observed && reverseObserved && Math.sign(observed) === Math.sign(reverseObserved)) {
        return anchored ? 0 : dir.step;
      }
      return Math.sign(observed || -reverseObserved) || (anchored ? 0 : dir.step);
    }

    const missing = candidates.filter(function (item) { return o.isRequired(item.node); });
    if (!anchored && !missing.length) return null;

    function ahead(dir, includeBaseNeighbor) {
      const step = currentPosition ? (dir === directions[0] ? 1 : -1) : stakeDirection(dir);
      if (!step) return [];
      return candidates.filter(function (item) {
        if (item.node === current || (currentPosition && !item.position) ||
            (item.node.nodeType === "service_area" && resolveDirection(item.node.outDirection || item.node.direction) !== dir)) return false;
        const delta = currentPosition ? comparePositions(item.position, currentPosition) : item.stake - currentStake;
        return delta * step > 0 || (includeBaseNeighbor && delta === 0);
      }).sort(function (a, b) {
        return (currentPosition ? comparePositions(a.position, b.position) : a.stake - b.stake) * step;
      });
    }

    function buildQueue(list, dir, turnedBack) {
      const other = dir === direction ? opposite : direction;
      const remaining = new Set(missing);
      const queue = [];
      for (const item of list) {
        const needed = remaining.delete(item);
        const terminal = canTurn(item.node);
        const didUturn = terminal && (o.forwardOnly || item === list[list.length - 1]);
        if (needed || didUturn || anchored || !o.forwardOnly) {
          queue.push({
            node: item.node, direction: (didUturn ? other : dir).label,
            didUturn: Boolean(didUturn), turnedBack: Boolean(turnedBack && queue.length === 0)
          });
        }
        if (didUturn || (!anchored && remaining.size === 0)) break;
      }
      return queue;
    }

    const forward = ahead(direction, last.entryType === "base");
    // 仅显式续巡允许在端点折返，自动推进始终使用当前离站方向。
    if (!o.forwardOnly && !anchored && !forward.length && current && canTurn(current)) {
      return { queue: buildQueue(ahead(opposite, false), opposite, true), reverseStops: [], reverseDirection: opposite.label };
    }
    const queue = buildQueue(forward, direction, false);
    const hasForwardMissing = forward.some(function (item) { return o.isRequired(item.node); });
    const reverse = new Set(ahead(opposite, false));
    const reverseStops = hasForwardMissing ? [] : missing.filter(function (item) {
      return reverse.has(item);
    }).map(function (item) { return item.node.name; });
    return { queue, reverseStops, reverseDirection: opposite.label };
  }

  function selectPatrolContinuation(last, nodes, options) {
    const plan = planPatrolContinuation(last, nodes, options);
    return plan && plan.queue[0] || null;
  }

  function getActiveRouteSummary(options) {
    if (options && options.metadataOnly) {
      const ui = App.PatrolRouteUI;
      const direction = ui && typeof ui.getActivePatrolDirection === "function" && ui.getActivePatrolDirection();
      if (direction) return { name: direction };
    }
    const routes = loadPresetRoutes();
    const activeRoute = routes.find(function (r) { return r.id === activeRouteId; }) || routes[0] || null;
    if (!activeRoute) {
      return null;
    }
    if (options && options.metadataOnly) return { name: activeRoute.name };
    const plan = planRouteLegs(activeRoute.start, activeRoute.turn, activeRoute.end, {
      turn2Raw: activeRoute.turn2,
      includeNormalCz: routeIncludeNormalCz,
      rainMode: routeRainMode,
      holidayMode: routeHolidayMode
    });
    let cCount = 0;
    let eCount = 0;
    if (plan.hasValidRoute) {
      plan.legs.forEach(function (leg) {
        leg.points.forEach(function (wp) {
          if (wp.kind === "construction") cCount += 1;
          else eCount += 1;
        });
      });
    }
    return {
      name: activeRoute.name,
      constructionCount: cCount,
      eventCount: eCount
    };
  }

  /**
   * 渲染可嵌入「当班情况 → 班次与路线合并卡片」的「本班巡查路线」区块。
   * 优先展示 2 条（或多条）固定路线一键切换，附「重要桩号」「路线设置」「复制本趟重点」。
   * 当班次已锁定时，路线按钮点击会弹出修改确认提示。
   * @param {HTMLElement} wrap - 挂载容器
   * @param {{locked?: boolean, embedded?: boolean}} [opts] - 合并与锁定配置
   * @returns {void}
   */
  function renderShiftRoutePlanner(wrap, opts) {
    const cfg = opts || {};
    const isLocked = Boolean(cfg.locked);
    const isEmbedded = Boolean(cfg.embedded);
    const hideSummary = Boolean(cfg.hideSummary);
    const routes = loadPresetRoutes();
    if (!routes.some(function (r) { return r.id === activeRouteId; })) {
      activeRouteId = routes[0] ? routes[0].id : "";
    }
    const activeRoute = routes.find(function (r) { return r.id === activeRouteId; }) || null;
    const saved = loadSavedRoute();
    const curRouteData = activeRoute
      ? { start: activeRoute.start, turn: activeRoute.turn, turn2: activeRoute.turn2, end: activeRoute.end }
      : saved;

    const initialPlan = planRouteLegs(curRouteData.start, curRouteData.turn, curRouteData.end, {
      turn2Raw: curRouteData.turn2,
      includeNormalCz: routeIncludeNormalCz,
      rainMode: routeRainMode,
      holidayMode: routeHolidayMode
    });

    // 分别统计「施工」与「事件跟踪（含建控区）」两类数量，方便早班巡查分模块聚焦查看
    let totalConstruction = 0;
    let totalEvents = 0;
    if (initialPlan.hasValidRoute) {
      initialPlan.legs.forEach(function (leg) {
        leg.points.forEach(function (wp) {
          if (wp.kind === "construction") {
            totalConstruction += 1;
          } else {
            totalEvents += 1;
          }
        });
      });
    }

    const details = document.createElement(hideSummary ? "div" : "details");
    details.className = isEmbedded ? "shift-route-details is-embedded" : "card shift-route-details";
    if (!hideSummary) {
      details.open = isLocked ? false : isEmbedded ? true : routePlannerExpanded;
      details.addEventListener("toggle", function () {
        routePlannerExpanded = details.open;
      });
    }

    if (!hideSummary) {
      const summary = document.createElement("summary");
      summary.className = "shift-route-summary";
      const titleWrap = document.createElement("span");
      titleWrap.className = "shift-route-title";
      titleWrap.textContent = activeRoute
        ? "本班路线：" + activeRoute.name
        : "本班巡查路线（固定路线切换）";
      const countBadge = App.UI.createBadge(
        initialPlan.hasValidRoute ? "施工 " + totalConstruction + " · 事件 " + totalEvents : "点击选择",
        initialPlan.hasValidRoute && totalConstruction + totalEvents > 0 ? "primary" : "neutral"
      );
      summary.appendChild(titleWrap);
      summary.appendChild(countBadge);
      details.appendChild(summary);
    }

    const body = document.createElement("div");
    body.className = "shift-route-body";
    if (isEmbedded) {
      body.style.paddingTop = "6px";
      body.style.marginTop = "0";
    }

    // 1. 固定路线大号切换按钮栏（仅未锁定时显示；锁定态隐藏以节省空间，需切换可点卡片「修改」或「路线设置」）
    if (routes.length > 0 && !isLocked) {
      const routeBtnGrid = document.createElement("div");
      routeBtnGrid.className = "preset-route-grid";
      routes.forEach(function (r) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "preset-route-btn" + (r.id === activeRouteId ? " is-active" : "");
        if (isLocked && r.id !== activeRouteId) {
          btn.style.opacity = "0.62";
          btn.title = "当前班次已锁定，点击将弹出二次确认";
        }
        const nSpan = document.createElement("strong");
        nSpan.textContent = r.name;
        const seqSpan = document.createElement("span");
        seqSpan.textContent = [r.start, r.turn, r.turn2, r.end || r.start].filter(Boolean).join(" → ");
        btn.appendChild(nSpan);
        btn.appendChild(seqSpan);
        btn.addEventListener("click", function () {
          if (activeRouteId === r.id) {
            return;
          }
          if (isLocked) {
            App.UI.confirmDialog(
              "修改本班巡查路线",
              "当前班次与路线已锁定，确定要切换为「" + r.name + "」吗？",
              { confirmText: "确认切换" }
            ).then(function (ok) {
              if (!ok) return;
              activeRouteId = r.id;
              App.renderCurrentTab();
            });
            return;
          }
          activeRouteId = r.id;
          App.renderCurrentTab();
        });
        routeBtnGrid.appendChild(btn);
      });
      body.appendChild(routeBtnGrid);
    } else if (routes.length === 0) {
      const emptyTip = document.createElement("div");
      emptyTip.className = "text-muted";
      emptyTip.style.marginBottom = "8px";
      emptyTip.textContent = "暂未配置固定路线：点击「路线设置」添加本中队常用 2 条路线，此后出车前点一下即可。";
      body.appendChild(emptyTip);
    }

    // 2. 操作栏：重要桩号 + 路线设置 + 复制本趟重点（含正常监控建控区仅在“事件跟踪”模块显示）
    const optRow = document.createElement("div");
    optRow.className = "shift-route-opt-row";
    optRow.style.flexWrap = "wrap";

    const czLabel = document.createElement("label");
    czLabel.className = "inline-check-row";
    if (routePlannerTab !== "events") {
      czLabel.style.display = "none";
    }
    const czCb = document.createElement("input");
    czCb.type = "checkbox";
    czCb.className = "routine-checkbox";
    czCb.style.marginTop = "0";
    czCb.checked = routeIncludeNormalCz;
    const czSpan = document.createElement("span");
    czSpan.textContent = "含正常监控建控区";
    czLabel.appendChild(czCb);
    czLabel.appendChild(czSpan);

    const rightOps = document.createElement("div");
    rightOps.className = "badge-row";

    const keyStakeBtn = document.createElement("button");
    keyStakeBtn.type = "button";
    keyStakeBtn.className = "btn btn-sm btn-secondary";
    keyStakeBtn.textContent = "重要桩号(" + loadKeyStakes().length + ")";
    keyStakeBtn.addEventListener("click", function () {
      openKeyStakesModal(function () {
        keyStakeBtn.textContent = "重要桩号(" + loadKeyStakes().length + ")";
      });
    });

    const routeCfgBtn = document.createElement("button");
    routeCfgBtn.type = "button";
    routeCfgBtn.className = "btn btn-sm btn-outline";
    routeCfgBtn.textContent = "路线设置";
    routeCfgBtn.addEventListener("click", function () {
      openPresetRoutesModal();
    });

    const copyBriefBtn = document.createElement("button");
    copyBriefBtn.type = "button";
    copyBriefBtn.className = "btn btn-sm btn-primary";
    copyBriefBtn.textContent = "复制本趟重点";
    copyBriefBtn.addEventListener("click", function () {
      if (!initialPlan.hasValidRoute || initialPlan.totalCount === 0) {
        App.UI.showToast("当前路线暂无可复制的沿途重点事项", "info");
        return;
      }
      const text = buildRouteBriefText(activeRoute ? activeRoute.name : "本班路线", initialPlan);
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制本趟巡查重点，可直接发班组群" : "复制失败", ok ? "success" : "error");
      });
    });

    if (!isLocked) {
      rightOps.appendChild(keyStakeBtn);
      rightOps.appendChild(routeCfgBtn);
      rightOps.appendChild(copyBriefBtn);
    }
    optRow.appendChild(czLabel);
    if (!isLocked) {
      optRow.appendChild(rightOps);
    }
    if (!isLocked || routePlannerTab === "events") {
      body.appendChild(optRow);
    }

    // 异常天气 / 节假日顺路重点点位开关（仅在「事件跟踪」分栏展示，平时关闭零干扰）
    if (routePlannerTab === "events") {
      const sceneRow = document.createElement("div");
      sceneRow.className = "chip-scroll-x";
      sceneRow.style.marginTop = "6px";

      const rainBtn = document.createElement("button");
      rainBtn.type = "button";
      rainBtn.className = "chip-btn" + (routeRainMode ? " is-active" : "");
      rainBtn.textContent = "雨天防汛重点";
      rainBtn.title = "开启后将高边坡、易积水、雨天防汛重点桩号顺路插入本趟清单";
      rainBtn.addEventListener("click", function () {
        routeRainMode = !routeRainMode;
        App.renderCurrentTab();
      });

      const holidayBtn = document.createElement("button");
      holidayBtn.type = "button";
      holidayBtn.className = "chip-btn" + (routeHolidayMode ? " is-active" : "");
      holidayBtn.textContent = "节假日/潮汐重点";
      holidayBtn.title = "开启后将潮汐借道、隧道、服务区等节假日重点桩号顺路插入本趟清单";
      holidayBtn.addEventListener("click", function () {
        routeHolidayMode = !routeHolidayMode;
        App.renderCurrentTab();
      });

      sceneRow.appendChild(rainBtn);
      sceneRow.appendChild(holidayBtn);
      body.appendChild(sceneRow);
    }

    czCb.addEventListener("change", function () {
      routeIncludeNormalCz = czCb.checked;
      App.renderCurrentTab();
    });

    // 3. 分模块切换（「施工」 / 「事件跟踪」）与分段顺路列表，避免报修过多造成页面臃肿
    const resultBox = document.createElement("div");
    resultBox.className = "section-stack";
    resultBox.style.marginTop = isLocked ? "2px" : "8px";
    resultBox.style.gap = "8px";

    if (!initialPlan.hasValidRoute) {
      const quickDemoBtn = document.createElement("button");
      quickDemoBtn.type = "button";
      quickDemoBtn.className = "btn btn-sm btn-primary";
      quickDemoBtn.textContent = "+ 立即配置本中队固定路线";
      quickDemoBtn.addEventListener("click", function () {
        openPresetRoutesModal();
      });
      resultBox.appendChild(quickDemoBtn);
    } else {
      // 底部服务区打卡栏 UI 已移至巡查路线节点中（底层 serviceAreaLogs 历史数据与同步字段完整保留）
      const modSwitch = document.createElement("div");
      modSwitch.className = "comp-mode-switch";
      [
        { key: "construction", label: "施工 (" + totalConstruction + ")" },
        { key: "events", label: "事件跟踪 (" + totalEvents + ")" }
      ].forEach(function (tab) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (routePlannerTab === tab.key ? " is-active" : "");
        b.textContent = tab.label;
        b.addEventListener("click", function () {
          if (routePlannerTab !== tab.key) {
            routePlannerTab = tab.key;
            App.renderCurrentTab();
          }
        });
        modSwitch.appendChild(b);
      });
      resultBox.appendChild(modSwitch);

      if (routePlannerTab === "events") {
        const teamFilterMode = typeof App.getGlobalTeamFilter === "function" ? App.getGlobalTeamFilter() : "ALL";
        const curTeamName = typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "A班";
        const routeTeamBar = document.createElement("div");
        routeTeamBar.className = "badge-row";
        routeTeamBar.style.marginTop = "2px";
        [
          { key: "ALL", label: "全部班组" },
          { key: "CURRENT", label: "本班（" + curTeamName + "）" }
        ].forEach(function (opt) {
          const tb = document.createElement("button");
          tb.type = "button";
          tb.className = "chip-btn" + (teamFilterMode === opt.key ? " is-active" : "");
          tb.textContent = opt.label;
          tb.addEventListener("click", function () {
            if (typeof App.setGlobalTeamFilter === "function") {
              App.setGlobalTeamFilter(opt.key);
            }
            App.renderCurrentTab();
          });
          routeTeamBar.appendChild(tb);
        });
        resultBox.appendChild(routeTeamBar);
      }

      function formatCleanSchedule(rawSched) {
        const s = String(rawSched || "");
        if (!s.trim()) return "";
        const now = new Date();
        const todayFull = now.getFullYear() + "/" + String(now.getMonth() + 1).padStart(2, "0") + "/" + String(now.getDate()).padStart(2, "0");
        const todayShort = now.getFullYear() + "/" + (now.getMonth() + 1) + "/" + now.getDate();
        const todayDash = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
        let out = s
          .replace(/：/g, ":")
          .replace(/(\d)\s*:\s*(\d)/g, "$1:$2")
          .replace(/(\d{1,2}):(\d{2})/g, function (_, h, m) {
            return String(Number(h)).padStart(2, "0") + ":" + m;
          })
          .replace(/\s*[-–—~～]\s*/g, "–")
          .replace(/\s*长期\s*/g, " ")
          .replace(/\s{2,}/g, " ")
          .trim();
        // 单独今日日期简写为「今日」
        if (out.indexOf(todayFull + " ") === 0) out = "今日 " + out.slice(todayFull.length + 1);
        else if (out.indexOf(todayShort + " ") === 0) out = "今日 " + out.slice(todayShort.length + 1);
        else if (out.indexOf(todayDash + " ") === 0) out = "今日 " + out.slice(todayDash.length + 1);
        // 去掉当年年份前缀，如 2026/12/28–2026/12/30 → 12/28–12/30
        const yrRe = new RegExp(now.getFullYear() + "[/\\-]", "g");
        out = out.replace(yrRe, "");
        return out.trim();
      }

      function isNotStartedYetToday(rawS) {
        if (!rawS || rawS.entryStatus === "已进场" || rawS.manualEnteredAt) return false;
        const sched = String(rawS.schedule || "") + " " + String(rawS.timeRange || "");
        const m = sched.replace(/：/g, ":").match(/(\d{1,2})\s*:\s*(\d{2})\s*[-–—~～]/);
        if (!m) return false;
        const now = new Date();
        const startMin = Number(m[1]) * 60 + Number(m[2]);
        const curMin = now.getHours() * 60 + now.getMinutes();
        return curMin < startMin;
      }

      const keyStakes = loadKeyStakes();
      const shiftCtx = _pc().getShiftCtx ? _pc().getShiftCtx() : { date: "", shiftKey: "" };
      initialPlan.legs.forEach(function (leg) {
        const filteredPoints = leg.points.filter(function (wp) {
          return routePlannerTab === "construction" ? wp.kind === "construction" : wp.kind !== "construction";
        });

        // 精简分段标题：去桩号、去“服务区/收费站/站”、缩方向词，单行更利落
        const fromShort = String(leg.fromLabel || "")
          .replace(/\s*K\d+(?:\+\d+)?/gi, "")
          .replace(/(服务区|收费站|站)$/, "")
          .trim();
        const toShort = String(leg.toLabel || "")
          .replace(/\s*K\d+(?:\+\d+)?/gi, "")
          .replace(/(服务区|收费站|站)$/, "")
          .trim();
        const dirShort = String(leg.direction || "").replace(/方向$/, "");

        const legCard = document.createElement("div");
        legCard.className = "route-leg-block";
        if (filteredPoints.length === 0) {
          legCard.style.padding = "4px 2px";
          legCard.style.opacity = "0.65";
        }

        const legHead = document.createElement("div");
        legHead.className = "route-leg-head";
        if (filteredPoints.length === 0) {
          legHead.style.marginBottom = "0";
          legHead.style.borderBottom = "none";
        }
        const legTitle = document.createElement("strong");
        legTitle.style.fontSize = "13px";
        legTitle.textContent =
          leg.label + " · " + dirShort + " " + leg.orderSymbol + "（" + fromShort + " → " + toShort + "）";
        const legCount = App.UI.createBadge(filteredPoints.length + " 处", filteredPoints.length > 0 ? "primary" : "neutral");
        legHead.appendChild(legTitle);
        legHead.appendChild(legCount);
        legCard.appendChild(legHead);

        if (filteredPoints.length === 0) {
          resultBox.appendChild(legCard);
          return;
        } else {
          filteredPoints.forEach(function (wp) {
            const isCons = wp.kind === "construction" && wp.raw;
            const checkedThisShift = Boolean(
              isCons &&
              shiftCtx.date &&
              wp.raw.lastCheckShiftDate === shiftCtx.date &&
              wp.raw.lastCheckShiftKey === shiftCtx.shiftKey
            );
            const notStarted = Boolean(isCons && isNotStartedYetToday(wp.raw));

            const item = document.createElement("div");
            item.className =
              "route-leg-item" +
              (checkedThisShift ? " is-checked-shift" : notStarted ? " is-not-started" : "");
            item.style.display = "flex";
            item.style.flexDirection = "column";
            item.style.gap = "8px";

            // 第 1 行：桩号 + 标题同排左侧，状态徽章右对齐
            const headerRow = document.createElement("div");
            headerRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;width:100%;";

            const titleLeft = document.createElement("div");
            titleLeft.style.cssText = "display:flex;align-items:center;gap:6px;min-width:0;flex:1;";
            const sBadge = App.UI.createBadge(wp.stakeLabel, "primary");
            sBadge.classList.add("route-stake-pill");
            sBadge.style.flexShrink = "0";
            titleLeft.appendChild(sBadge);
            const tEl = document.createElement("span");
            tEl.className = "route-leg-item-title";
            tEl.textContent = wp.title;
            titleLeft.appendChild(tEl);

            const statusRight = document.createElement("div");
            statusRight.style.cssText = "display:flex;align-items:center;gap:4px;flex-shrink:0;";
            if (isCons) {
              if (checkedThisShift) {
                const timeMatch = String(wp.raw.lastCheckedAt || "").match(/(\d{1,2}:\d{2})/);
                const hasIssue = wp.raw.lastCheckResult === "发现问题";
                statusRight.appendChild(
                  App.UI.createBadge(
                    (hasIssue ? "已查·有问题" : "✓ 已查") + (timeMatch ? " " + timeMatch[1] : ""),
                    hasIssue ? "warning" : "success"
                  )
                );
              } else if (notStarted) {
                statusRight.appendChild(App.UI.createBadge("未到点", "neutral"));
              } else {
                const stBadge = (_pc().getDisplayStatusBadge ? _pc().getDisplayStatusBadge(wp.raw) : { label: "", tone: "neutral" });
                statusRight.appendChild(App.UI.createBadge(stBadge.label, stBadge.tone));
              }
              if (wp.raw.isLongTerm || /长期/.test(String(wp.raw.termType || ""))) {
                statusRight.appendChild(App.UI.createBadge("长期", "warning"));
              }
            } else {
              statusRight.appendChild(App.UI.createBadge(wp.kindLabel, wp.tone));
            }
            headerRow.appendChild(titleLeft);
            headerRow.appendChild(statusRight);

            const leftInfo = document.createElement("div");
            leftInfo.style.cssText = "width:100%;min-width:0;";
            leftInfo.appendChild(headerRow);

            // 第 2 行：清洗后的时段信息（无全角冒号/多余空格/重复“长期”）
            if (isCons) {
              const rawS = wp.raw;
              const rangePart =
                rawS.timeRange ||
                rawS.period ||
                (rawS.startTime && rawS.endTime ? rawS.startTime + "-" + rawS.endTime : "");
              const rawSchedText =
                rawS.schedule ||
                [rawS.date || "", rangePart].filter(Boolean).join(" ").trim();
              const cleanSched = formatCleanSchedule(rawSchedText);
              if (cleanSched) {
                const schedEl = document.createElement("div");
                schedEl.className = "text-muted";
                schedEl.style.cssText = "font-size:12.5px;line-height:1.4;margin-top:4px;";
                schedEl.textContent = "时段：" + cleanSched;
                leftInfo.appendChild(schedEl);
              }
              const meta = document.createElement("div");
              meta.className = "pc-cap-row";
              _pc().appendConstructionLanePills?.(meta, rawS);
              _pc().appendConstructionContact?.(meta, rawS);
              if (meta.childNodes.length) leftInfo.appendChild(meta);
            }

            // 操作按钮行（单行主操作 + 「更多 ▾」收纳撤场/转场，防车载误触）
            const actRow = document.createElement("div");
            actRow.className = "route-leg-actions";
            actRow.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;width:100%;max-width:100%;min-width:0;box-sizing:border-box;";

            if (isCons) {
              if (_pc().appendConstructionActionButtons) {
                _pc().appendConstructionActionButtons(actRow, wp.raw);
              }
            } else if (wp.kind === "underBridge") {
              const ubMod = App.Modules && App.Modules["under-bridge"];
              if (wp.raw && wp.raw.status === "存在隐患") {
                const resUbBtn = document.createElement("button");
                resUbBtn.type = "button";
                resUbBtn.className = "btn btn-sm btn-primary";
                resUbBtn.textContent = "已清理销号";
                resUbBtn.addEventListener("click", function () {
                  if (ubMod && typeof ubMod.resolveSiteHazard === "function") {
                    ubMod.resolveSiteHazard(wp.raw);
                  }
                });
                actRow.appendChild(resUbBtn);
              } else if (wp.raw) {
                const okUbBtn = document.createElement("button");
                okUbBtn.type = "button";
                okUbBtn.className = "btn btn-sm btn-primary";
                okUbBtn.textContent = "本月无异常 ✓";
                okUbBtn.addEventListener("click", function () {
                  if (ubMod && typeof ubMod.markSiteNormal === "function") {
                    ubMod.markSiteNormal(wp.raw);
                  }
                });
                actRow.appendChild(okUbBtn);
              }
            } else if (wp.kind === "issue") {
              const doneBtn = document.createElement("button");
              doneBtn.type = "button";
              doneBtn.className = "btn btn-sm btn-primary";
              doneBtn.textContent = "一键闭环";
              doneBtn.addEventListener("click", function () {
                const now = Date.now();
                wp.raw.status = "已闭环";
                wp.raw.closedAt = now;
                wp.raw.updatedAt = now;
                App.commitData();
                App.UI.showToast("事件已闭环", "success");
              });
              const viewBtn = document.createElement("button");
              viewBtn.type = "button";
              viewBtn.className = "btn btn-sm btn-outline";
              viewBtn.textContent = "查看/编辑";
              viewBtn.addEventListener("click", function () {
                if (App.Modules && App.Modules.issues && App.Modules.issues.openIssueModal) {
                  App.Modules.issues.openIssueModal(wp.raw);
                }
              });
              actRow.appendChild(doneBtn);
              actRow.appendChild(viewBtn);
            } else if (wp.kind === "controlZone") {
              const revBtn = document.createElement("button");
              revBtn.type = "button";
              revBtn.className = "btn btn-sm btn-primary";
              revBtn.textContent = "今日已复查";
              revBtn.addEventListener("click", function () {
                wp.raw.lastReviewedAt = App.Utils.formatDateOnly(new Date());
                wp.raw.updatedAt = Date.now();
                App.commitData();
                App.UI.showToast("已更新建控区最近复查日期", "success");
              });
              actRow.appendChild(revBtn);
            }

            item.appendChild(leftInfo);
            item.appendChild(actRow);
            legCard.appendChild(item);
          });
        }
        resultBox.appendChild(legCard);
      });
    }

    body.appendChild(resultBox);
    details.appendChild(body);
    wrap.appendChild(details);
  }

  App.Modules = App.Modules || {};
  App.Modules["patrol-route-planner"] = {
    DEFAULT_KEY_STAKES: DEFAULT_KEY_STAKES,
    DEFAULT_PRESET_ROUTES: DEFAULT_PRESET_ROUTES,
    KEY_STAKE_RISK_TAGS: typeof KEY_STAKE_RISK_TAGS !== "undefined" ? KEY_STAKE_RISK_TAGS : [],
    loadKeyStakes: loadKeyStakes,
    saveKeyStakes: saveKeyStakes,
    getKeyStakeRiskTags: getKeyStakeRiskTags,
    resolveRouteNode: resolveRouteNode,
    openKeyStakesModal: openKeyStakesModal,
    parseExactStake: parseExactStake,
    formatExactStake: formatExactStake,
    describeStakeLocation: describeStakeLocation,
    countEventsNearKeyStake: countEventsNearKeyStake,
    loadPresetRoutes: loadPresetRoutes,
    savePresetRoutes: savePresetRoutes,
    getActiveRouteId: getActiveRouteId,
    setActiveRouteId: setActiveRouteId,
    setActiveRouteByKind: function (kind) {
      var list = loadPresetRoutes();
      var hit = list.find(function (r) {
        var nm = String((r && r.name) || "");
        if (kind === "gz_first") return /先云东海|先往广州|云东海.*黄田/.test(nm);
        if (kind === "gx_first") return /先黄田|先往广西|黄田.*云东海/.test(nm);
        return false;
      });
      if (hit && hit.id) {
        setActiveRouteId(hit.id);
        return hit;
      }
      return null;
    },
    buildRouteBriefText: buildRouteBriefText,
    openPresetRoutesModal: openPresetRoutesModal,
    planRouteLegs: planRouteLegs,
    selectPatrolContinuation: selectPatrolContinuation,
    planPatrolContinuation: planPatrolContinuation,
    getActiveRouteSummary: getActiveRouteSummary,
    getRoutePlannerTab: function () { return routePlannerTab; },
    setRoutePlannerTab: function (tabKey) {
      routePlannerTab = tabKey === "events" ? "events" : "construction";
      return routePlannerTab;
    },
    renderShiftRoutePlanner: renderShiftRoutePlanner
  };
})(window);
