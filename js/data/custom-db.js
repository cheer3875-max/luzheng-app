/**
 * 全局自定义数据库与动态标签中心（App.CustomDB）。
 * 集中管理全站 19 类业务动态标签词库 + 用户自建速查资料表，
 * 支持单条/批量增删、置顶排序、重命名、分项恢复默认、JSON 导入导出与云同步合并。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var STORAGE_KEY = "luzheng_custom_db_v1";

  var GROUPS = [
    { key: "issues", label: "事件与报修" },
    { key: "monitor", label: "发群与处警" },
    { key: "patrol", label: "巡查与专项" },
    { key: "compensation", label: "赔补与勘验" },
    { key: "office", label: "资料与分类" },
    { key: "tables", label: "自建速查表" }
  ];

  var SCHEMA = [
    {
      key: "issueEventTypes",
      group: "issues",
      title: "事件快捷类型标签",
      hint: "联动「事件跟踪 → 新建/编辑/筛选」，前两项默认触发 3 天修复时限提醒",
      defaults: ["路面病害", "路产设施", "撞障碍物", "涉路施工", "事故/清障", "逃逸"]
    },
    {
      key: "issueQuickTags",
      group: "issues",
      title: "事件常用描述快捷词",
      hint: "联动「事件跟踪 → 事件描述快捷点选」，点击一键追加至描述框",
      legacyBridge: "quickTags",
      defaults: ["护栏撞损", "路面坑槽", "隔离栅破损", "防眩板缺失", "泄水孔堵塞", "标志牌倾斜", "边坡溜方"]
    },
    {
      key: "respDepartments",
      group: "issues",
      title: "责任 / 跟进部门标签",
      hint: "联动「事件跟踪 → 责任部门」与交班自检校验、跨部门超期催办统计",
      defaults: ["日常养护", "专项施工", "机电维护", "绿化保洁", "服务区物业", "粤运拯救", "高速交警", "综合执法"]
    },
    {
      key: "issueSources",
      group: "issues",
      title: "事件来源标签",
      hint: "联动「事件跟踪 → 来源」与交接班粘贴识别",
      defaults: ["现场巡查", "会议要求", "监控转办", "群众反映", "联动移交"]
    },
    {
      key: "debrisItems",
      group: "monitor",
      title: "清障常见障碍物词库",
      hint: "联动「监控群快发 → 清障发群」快捷物品胶囊",
      defaults: ["铁块", "轮胎皮", "木方", "纸箱", "塑料袋", "水马", "锥桶", "散落物", "石块", "树枝"]
    },
    {
      key: "vehicleTypes",
      group: "monitor",
      title: "常见涉事车型词库",
      hint: "联动「监控群快发」与「障碍物碰撞登记」车型胶囊",
      defaults: ["小型轿车", "小型普通客车", "大型客车", "轻型货车", "重型半挂车", "新能源小车", "危化品车"]
    },
    {
      key: "faultReasons",
      group: "monitor",
      title: "故障车常见原因",
      hint: "联动「监控群快发 → 故障车警戒」原因点选",
      defaults: ["机械故障", "爆胎", "没油/没电", "水温过高", "制动异常", "其他故障"]
    },
    {
      key: "coopUnits",
      group: "monitor",
      title: "协同 / 联动单位",
      hint: "联动「监控群快发」多选协同单位（选粤运拯救自动展开拯救车牌）",
      defaults: ["粤运拯救", "高速交警", "养护单位", "120", "消防", "综合执法"]
    },
    {
      key: "disposalObstacle",
      group: "monitor",
      title: "清障处置结果话术",
      hint: "联动「监控群快发 → 清障发群」处置情况胶囊",
      defaults: ["路政已清理完毕", "通知养护清理", "协同拯救协助清理", "已临时移至护栏外"]
    },
    {
      key: "disposalBroken",
      group: "monitor",
      title: "故障车处置结果话术",
      hint: "联动「监控群快发 → 故障车警戒」处置情况胶囊",
      defaults: ["现场围蔽警戒", "司机自修暂不拖车", "已自行驶离", "已由拯救拖离现场"]
    },
    {
      key: "keyStakeRiskTags",
      group: "patrol",
      title: "重点桩号风险分类标签",
      hint: "联动「重点管控桩号段」风险标签筛选与标注",
      defaults: ["隧道", "桥梁", "高边坡", "雨天防汛", "节假日/潮汐", "燃气管道交叉段", "建筑控制区易违建段", "易积水/团雾段", "其他重点段"]
    },
    {
      key: "tunnelCheckItems",
      group: "patrol",
      title: "隧道专项检查设施项",
      hint: "联动「固定工作 → 隧道专项快查卡」异常勾选胶囊",
      defaults: ["照明设施", "消防通道", "应急喇叭/广播", "排水沟盖板", "消防器材", "洞口交通锥", "反光轮廓标"]
    },
    {
      key: "underBridgeHazards",
      group: "patrol",
      title: "桥下空间常见隐患标签",
      hint: "联动「固定工作 → 桥下空间 → 发现隐患」一键填入描述",
      defaults: ["堆积易燃杂物", "隔离围网破损", "违建铁皮棚/种菜", "社会车辆违规停放", "排水边沟堵塞", "桥墩防撞设施受损"]
    },
    {
      key: "controlZoneCategories",
      group: "patrol",
      title: "建筑控制区巡查分类",
      hint: "联动「固定工作 → 建控区台账」类别筛选与登记",
      defaults: ["建构筑物/施工", "广告/堆放/其他", "管线/公用设施", "重点区域/界桩"]
    },
    {
      key: "compQuickTags",
      group: "compensation",
      title: "赔补偿高频路产搜索标签",
      hint: "联动「路产赔补偿」顶部一键检索胶囊",
      legacyBridge: "compQuickTags",
      defaults: ["单面波形钢板", "防阻块", "立柱", "Gr-SB-2E", "水马", "预制块砌体"]
    },
    {
      key: "accidentCauses",
      group: "compensation",
      title: "勘验笔录常见事故原因",
      hint: "联动「路产赔补偿 → 现场勘验笔录」事故原因胶囊",
      defaults: ["安全距离不足", "车辆爆胎", "超速行驶", "机械故障或失控", "疲劳或酒后驾驶", "驾驶不当", "超限或装载不当", "紧急避让", "行人", "其他"]
    },
    {
      key: "contactCategories",
      group: "office",
      title: "通讯录单位分类",
      hint: "联动「联系人」单位分类快捷标签",
      defaults: ["交警", "拯救", "养护", "服务区", "收费站", "监控中心", "内部", "村委/地方"]
    },
    {
      key: "studyCategories",
      group: "office",
      title: "文件通知分类标签",
      hint: "联动「文件通知」分类筛选与上传归类",
      defaults: ["法律法规", "涉路施工", "赔补偿依据", "建控区与治超", "内部通知", "安全学习"]
    },
    {
      key: "newsCategories",
      group: "office",
      title: "通讯稿灵感题材标签",
      hint: "联动「通讯稿灵感」题材分类筛选与新增",
      defaults: ["保通保畅", "应急处突", "隐患排查", "便民服务", "联合执法", "普法宣传"]
    }
  ];

  var SCHEMA_MAP = {};
  SCHEMA.forEach(function (item) {
    SCHEMA_MAP[item.key] = item;
  });

  function cleanStringArray(arr) {
    if (!Array.isArray(arr)) return [];
    var seen = new Set();
    var out = [];
    arr.forEach(function (raw) {
      var s = String(raw === null || raw === undefined ? "" : raw).trim();
      if (!s || s.length > 60) return;
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    });
    return out;
  }

  function normalizeUserTables(rawTables) {
    if (!Array.isArray(rawTables)) return [];
    return rawTables
      .filter(function (t) { return t && typeof t === "object" && String(t.name || "").trim(); })
      .map(function (t, idx) {
        var rows = Array.isArray(t.rows) ? t.rows : [];
        return {
          id: String(t.id || ("ut_" + (idx + 1))).trim(),
          name: String(t.name).trim().slice(0, 40),
          desc: String(t.desc || "").trim().slice(0, 100),
          updatedAt: Number(t.updatedAt) || Date.now(),
          rows: rows
            .filter(function (r) { return r && typeof r === "object" && (String(r.label || "").trim() || String(r.value || "").trim()); })
            .map(function (r, rIdx) {
              return {
                id: String(r.id || ("utr_" + (rIdx + 1))).trim(),
                label: String(r.label || "").trim().slice(0, 60),
                stake: String(r.stake || "").trim().slice(0, 40),
                tag: String(r.tag || "").trim().slice(0, 30),
                value: String(r.value || "").trim().slice(0, 300),
                updatedAt: Number(r.updatedAt) || Date.now()
              };
            })
        };
      });
  }

  function loadRawStore() {
    var parsed = null;
    try {
      var txt = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (txt) parsed = JSON.parse(txt);
    } catch (_) {
      parsed = null;
    }
    var base = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    var lists = base.lists && typeof base.lists === "object" && !Array.isArray(base.lists) ? base.lists : {};
    return {
      version: 1,
      updatedAt: Number(base.updatedAt) || 0,
      lists: lists,
      tables: normalizeUserTables(base.tables)
    };
  }

  function saveRawStore(store, opts) {
    var normalized = {
      version: 1,
      updatedAt: Date.now(),
      lists: {},
      tables: normalizeUserTables(store && store.tables)
    };
    var srcLists = (store && store.lists) || {};
    Object.keys(srcLists).forEach(function (k) {
      if (Array.isArray(srcLists[k])) {
        normalized.lists[k] = cleanStringArray(srcLists[k]);
      }
    });
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      }
    } catch (_) {}

    // 同步旧版独立标签键，确保双向 100% 兼容
    if (Array.isArray(normalized.lists.issueQuickTags)) {
      if (typeof App.setQuickTags === "function") {
        App.setQuickTags(normalized.lists.issueQuickTags.slice());
      } else if (App.Storage && typeof App.Storage.saveQuickTags === "function") {
        App.Storage.saveQuickTags(normalized.lists.issueQuickTags.slice());
      }
    }
    if (Array.isArray(normalized.lists.compQuickTags) && App.Storage && typeof App.Storage.saveCompQuickTags === "function") {
      App.Storage.saveCompQuickTags(normalized.lists.compQuickTags.slice());
    }

    if (!(opts && opts.silent)) {
      if (App.Sync && typeof App.Sync.notifyLocalMutation === "function") {
        App.Sync.notifyLocalMutation("custom-db");
      }
    }
    return normalized;
  }

  /**
   * 获取指定分类键的生效标签数组（永不为空，兜底返回内置默认值）。
   * @param {string} key - SCHEMA 中的键名
   * @returns {string[]}
   */
  function getList(key) {
    var meta = SCHEMA_MAP[key];
    var defaults = meta ? meta.defaults.slice() : [];
    var store = loadRawStore();

    if (meta && meta.legacyBridge === "quickTags" && !Array.isArray(store.lists[key])) {
      var legacyQt = typeof App.getQuickTags === "function"
        ? App.getQuickTags()
        : (App.Storage && App.Storage.loadQuickTags ? App.Storage.loadQuickTags() : []);
      var cleanedQt = cleanStringArray(legacyQt);
      if (cleanedQt.length > 0) return cleanedQt;
    }

    if (meta && meta.legacyBridge === "compQuickTags" && !Array.isArray(store.lists[key])) {
      var legacyCt = App.Storage && App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : [];
      var cleanedCt = cleanStringArray(legacyCt);
      if (cleanedCt.length > 0) return cleanedCt;
    }

    if (Array.isArray(store.lists[key])) {
      var custom = cleanStringArray(store.lists[key]);
      if (custom.length > 0) return custom;
      // 允许 issueQuickTags 清空吗？对业务分类标签不允许空数组以免渲染无选项，返回默认
      if (key === "issueQuickTags") return custom;
    }
    return defaults;
  }

  function setList(key, nextArr, opts) {
    var store = loadRawStore();
    store.lists[key] = cleanStringArray(nextArr);
    saveRawStore(store, opts);
    return getList(key);
  }

  function resetList(key) {
    var meta = SCHEMA_MAP[key];
    var store = loadRawStore();
    delete store.lists[key];
    if (meta && meta.legacyBridge === "quickTags") {
      store.lists[key] = meta.defaults.slice();
    } else if (meta && meta.legacyBridge === "compQuickTags") {
      store.lists[key] = meta.defaults.slice();
    }
    saveRawStore(store);
    return getList(key);
  }

  function getTables() {
    return loadRawStore().tables;
  }

  function saveTables(nextTables, opts) {
    var store = loadRawStore();
    store.tables = normalizeUserTables(nextTables);
    saveRawStore(store, opts);
    return store.tables;
  }

  function exportPayload() {
    var store = loadRawStore();
    var fullLists = {};
    SCHEMA.forEach(function (s) {
      fullLists[s.key] = getList(s.key);
    });
    return {
      version: 1,
      updatedAt: store.updatedAt || Date.now(),
      lists: fullLists,
      tables: store.tables
    };
  }

  function mergePayload(incoming, mode) {
    if (!incoming || typeof incoming !== "object") return loadRawStore();
    if (mode === "overwrite") {
      return saveRawStore({
        lists: incoming.lists || {},
        tables: incoming.tables || []
      }, { silent: true });
    }
    var local = loadRawStore();
    var inLists = incoming.lists && typeof incoming.lists === "object" ? incoming.lists : {};
    Object.keys(inLists).forEach(function (k) {
      if (!Array.isArray(inLists[k])) return;
      var base = Array.isArray(local.lists[k]) ? local.lists[k] : getList(k);
      local.lists[k] = cleanStringArray(base.concat(inLists[k]));
    });
    var inTables = normalizeUserTables(incoming.tables);
    var tableMap = {};
    local.tables.forEach(function (t) { tableMap[t.id] = t; });
    inTables.forEach(function (incT) {
      var ex = tableMap[incT.id];
      if (!ex) {
        local.tables.push(incT);
        tableMap[incT.id] = incT;
      } else {
        var rowMap = {};
        ex.rows.forEach(function (r) { rowMap[r.id] = r; });
        incT.rows.forEach(function (ir) {
          var er = rowMap[ir.id];
          if (!er) {
            ex.rows.push(ir);
          } else if ((Number(ir.updatedAt) || 0) > (Number(er.updatedAt) || 0)) {
            Object.assign(er, ir);
          }
        });
        if ((Number(incT.updatedAt) || 0) > (Number(ex.updatedAt) || 0)) {
          ex.name = incT.name || ex.name;
          ex.desc = incT.desc || ex.desc;
          ex.updatedAt = incT.updatedAt;
        }
      }
    });
    return saveRawStore(local, { silent: true });
  }

  function getSummaryStats() {
    var store = loadRawStore();
    var customizedCount = Object.keys(store.lists).length;
    var totalTags = 0;
    SCHEMA.forEach(function (s) {
      totalTags += getList(s.key).length;
    });
    var totalRows = store.tables.reduce(function (sum, t) {
      return sum + (Array.isArray(t.rows) ? t.rows.length : 0);
    }, 0);
    return {
      schemaCount: SCHEMA.length,
      customizedCount: customizedCount,
      totalTags: totalTags,
      tableCount: store.tables.length,
      tableRowCount: totalRows
    };
  }

  /**
   * 打开「自定义数据库与全局标签中心」管理弹窗。
   * @param {{focusKey?: string, initialGroup?: string, onChanged?: Function}} [opts]
   */
  function openManagerModal(opts) {
    var options = opts || {};
    var focusMeta = options.focusKey && SCHEMA_MAP[options.focusKey] ? SCHEMA_MAP[options.focusKey] : null;
    var activeGroup = focusMeta ? focusMeta.group : (options.initialGroup || "issues");
    var searchKw = "";
    var mutated = false;

    function markMutated() {
      mutated = true;
      if (typeof options.onChanged === "function") {
        try { options.onChanged(); } catch (_) {}
      }
      if (typeof App.renderCurrentTab === "function") {
        App.renderCurrentTab();
      }
    }

    var body = document.createElement("div");
    body.className = "section-stack";

    var intro = document.createElement("div");
    intro.className = "card-note";
    intro.style.margin = "0";
    intro.textContent =
      "集中管理全站 19 类动态业务标签与自建速查资料表。修改后立即在对应录入弹窗、筛选条、粘贴识别中实时生效，并随云同步与备份流转。";
    body.appendChild(intro);

    // 搜索 + 导出/导入工具行
    var topBar = document.createElement("div");
    topBar.className = "search-row";
    var searchIn = document.createElement("input");
    searchIn.type = "search";
    searchIn.className = "form-control";
    searchIn.placeholder = "搜索标签分类或词条名称…";

    var exportDbBtn = document.createElement("button");
    exportDbBtn.type = "button";
    exportDbBtn.className = "btn btn-sm btn-outline";
    exportDbBtn.style.flexShrink = "0";
    exportDbBtn.textContent = "导出库";
    exportDbBtn.addEventListener("click", function () {
      var payload = {
        app: "luzheng-custom-db",
        exportedAt: new Date().toISOString(),
        customDb: exportPayload()
      };
      var fn = "路政自定义数据库-" + App.Utils.formatDateOnly(new Date()) + ".json";
      App.Utils.triggerBlobDownload(JSON.stringify(payload, null, 2), fn, "application/json;charset=utf-8");
      App.UI.showToast("已导出自定义数据库 JSON", "success");
    });

    var importFileIn = document.createElement("input");
    importFileIn.type = "file";
    importFileIn.accept = "application/json,.json";
    importFileIn.hidden = true;
    var importDbBtn = document.createElement("button");
    importDbBtn.type = "button";
    importDbBtn.className = "btn btn-sm btn-outline";
    importDbBtn.style.flexShrink = "0";
    importDbBtn.textContent = "导入库";
    importDbBtn.addEventListener("click", function () {
      importFileIn.value = "";
      importFileIn.click();
    });
    importFileIn.addEventListener("change", function () {
      var f = importFileIn.files && importFileIn.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(String(reader.result || ""));
          var dbPart = obj && obj.customDb ? obj.customDb : obj;
          if (!dbPart || (!dbPart.lists && !dbPart.tables)) {
            throw new Error("未检测到有效的自定义数据库结构");
          }
          mergePayload(dbPart, "merge");
          markMutated();
          renderContent();
          App.UI.showToast("已增量合并导入自定义数据库", "success");
        } catch (err) {
          App.UI.showToast((err && err.message) || "导入 JSON 格式无效", "error");
        }
      };
      reader.readAsText(f, "utf-8");
    });

    topBar.appendChild(searchIn);
    topBar.appendChild(exportDbBtn);
    topBar.appendChild(importDbBtn);
    topBar.appendChild(importFileIn);
    body.appendChild(topBar);

    // 6 大分组切换胶囊
    var groupRow = document.createElement("div");
    groupRow.className = "chip-scroll-x";
    body.appendChild(groupRow);

    var contentWrap = document.createElement("div");
    contentWrap.className = "section-stack";
    body.appendChild(contentWrap);

    function renderGroupTabs() {
      groupRow.textContent = "";
      GROUPS.forEach(function (g) {
        var count = g.key === "tables"
          ? getTables().length
          : SCHEMA.filter(function (s) { return s.group === g.key; }).length;
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (!searchKw && activeGroup === g.key ? " is-active" : "");
        b.textContent = g.label + " (" + count + ")";
        b.addEventListener("click", function () {
          activeGroup = g.key;
          searchKw = "";
          searchIn.value = "";
          renderGroupTabs();
          renderContent();
        });
        groupRow.appendChild(b);
      });
    }

    function renderSchemaCard(schemaItem) {
      var card = document.createElement("div");
      card.className = "card";
      if (focusMeta && focusMeta.key === schemaItem.key) {
        card.style.borderColor = "var(--primary)";
        card.style.boxShadow = "0 0 0 2px rgba(37, 99, 235, 0.16)";
      }

      var items = getList(schemaItem.key);

      var head = document.createElement("div");
      head.className = "card-header";
      head.style.marginBottom = "4px";

      var titleWrap = document.createElement("div");
      var h3 = document.createElement("h3");
      h3.className = "card-title";
      h3.style.fontSize = "14.5px";
      h3.textContent = schemaItem.title + "（" + items.length + "）";
      var sub = document.createElement("div");
      sub.className = "text-muted";
      sub.style.fontSize = "12px";
      sub.style.marginTop = "2px";
      sub.textContent = schemaItem.hint;
      titleWrap.appendChild(h3);
      titleWrap.appendChild(sub);

      var resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn btn-sm btn-ghost-subtle";
      resetBtn.style.flexShrink = "0";
      resetBtn.textContent = "恢复默认";
      resetBtn.addEventListener("click", function () {
        resetList(schemaItem.key);
        markMutated();
        renderContent();
        App.UI.showToast("已恢复「" + schemaItem.title + "」默认标签", "info");
      });

      head.appendChild(titleWrap);
      head.appendChild(resetBtn);
      card.appendChild(head);

      // 快速添加行（支持单条或顿号/逗号批量分隔添加）
      var addRow = document.createElement("div");
      addRow.className = "search-row";
      addRow.style.margin = "8px 0";
      var addIn = document.createElement("input");
      addIn.type = "text";
      addIn.className = "form-control";
      addIn.placeholder = "输入新标签（支持用 、 或 ， 批量添加多个）";
      var addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn btn-sm btn-primary";
      addBtn.style.flexShrink = "0";
      addBtn.style.minHeight = "44px";
      addBtn.textContent = "+ 添加";

      function doAdd() {
        var raw = addIn.value.trim();
        if (!raw) return;
        var tokens = raw.split(/[、,，;；\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (tokens.length === 0) return;
        var cur = getList(schemaItem.key).slice();
        var added = 0;
        tokens.forEach(function (t) {
          if (cur.indexOf(t) === -1) {
            cur.push(t);
            added += 1;
          }
        });
        if (added === 0) {
          App.UI.showToast("标签已存在，无需重复添加", "info");
          addIn.value = "";
          return;
        }
        setList(schemaItem.key, cur);
        addIn.value = "";
        markMutated();
        renderContent();
        App.UI.showToast("已添加 " + added + " 个标签", "success");
      }

      addBtn.addEventListener("click", doAdd);
      addIn.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          doAdd();
        }
      });
      addRow.appendChild(addIn);
      addRow.appendChild(addBtn);
      card.appendChild(addRow);

      // 标签胶囊列表（点 ↑ 置顶，点标签名改名，点 × 删除）
      var chipsBox = document.createElement("div");
      chipsBox.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";
      items.forEach(function (tag, idx) {
        var pill = document.createElement("div");
        pill.className = "cdb-tag-pill";

        if (idx > 0) {
          var pinBtn = document.createElement("button");
          pinBtn.type = "button";
          pinBtn.className = "cdb-tag-op";
          pinBtn.title = "置顶到第一位";
          pinBtn.textContent = "↑";
          pinBtn.addEventListener("click", function () {
            var next = items.filter(function (_, i) { return i !== idx; });
            next.unshift(tag);
            setList(schemaItem.key, next);
            markMutated();
            renderContent();
          });
          pill.appendChild(pinBtn);
        }

        var txtBtn = document.createElement("button");
        txtBtn.type = "button";
        txtBtn.className = "cdb-tag-text";
        txtBtn.title = "点击重命名该标签";
        txtBtn.textContent = tag;
        txtBtn.addEventListener("click", function () {
          openRenameTagDialog(schemaItem.title, tag, function (newVal) {
            if (!newVal || newVal === tag) return;
            var next = items.map(function (x, i) { return i === idx ? newVal : x; });
            setList(schemaItem.key, next);
            markMutated();
            renderContent();
            App.UI.showToast("已更新标签为：" + newVal, "success");
          });
        });
        pill.appendChild(txtBtn);

        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "cdb-tag-op is-del";
        delBtn.title = "删除该标签";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", function () {
          if (items.length <= 1 && schemaItem.key !== "issueQuickTags") {
            App.UI.showToast("每个分类至少保留 1 个有效标签", "warning");
            return;
          }
          var next = items.filter(function (_, i) { return i !== idx; });
          setList(schemaItem.key, next);
          markMutated();
          renderContent();
        });
        pill.appendChild(delBtn);

        chipsBox.appendChild(pill);
      });
      card.appendChild(chipsBox);
      return card;
    }

    function openRenameTagDialog(catTitle, oldTag, onConfirm) {
      var box = document.createElement("div");
      box.className = "section-stack";
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "form-control";
      inp.value = oldTag;
      inp.maxLength = 50;
      box.appendChild(App.UI.createFormGroup("修改「" + catTitle + "」标签名称", inp));
      var f = document.createDocumentFragment();
      var cBtn = document.createElement("button");
      cBtn.type = "button";
      cBtn.className = "btn btn-outline";
      cBtn.textContent = "取消";
      var sBtn = document.createElement("button");
      sBtn.type = "button";
      sBtn.className = "btn btn-primary";
      sBtn.textContent = "保存";
      f.appendChild(cBtn);
      f.appendChild(sBtn);
      var closeDlg = App.UI.openModal({ title: "重命名标签", bodyEl: box, footerEl: f });
      cBtn.addEventListener("click", closeDlg);
      sBtn.addEventListener("click", function () {
        var v = inp.value.trim();
        if (!v) {
          App.UI.showToast("标签名称不能为空", "warning");
          return;
        }
        closeDlg();
        onConfirm(v);
      });
    }

    function renderUserTablesSection() {
      var tables = getTables();
      var headCard = document.createElement("div");
      headCard.className = "card";

      var top = document.createElement("div");
      top.className = "card-header";
      top.style.marginBottom = "6px";
      var h3 = document.createElement("h3");
      h3.className = "card-title";
      h3.textContent = "自建速查资料表（" + tables.length + " 张表）";
      var newTblBtn = document.createElement("button");
      newTblBtn.type = "button";
      newTblBtn.className = "btn btn-sm btn-primary";
      newTblBtn.textContent = "+ 新建资料表";
      top.appendChild(h3);
      top.appendChild(newTblBtn);
      headCard.appendChild(top);

      var note = document.createElement("p");
      note.className = "text-muted";
      note.style.cssText = "margin:0;font-size:12.5px;";
      note.textContent = "可自由创建中队专属数据库（如：沿线村委网格表、机电设备编号库、桥梁桩号速查、常用汇报口径），支持按标签检索与一键复制。";
      headCard.appendChild(note);
      contentWrap.appendChild(headCard);

      newTblBtn.addEventListener("click", function () {
        openTableMetaEditor(null);
      });

      if (tables.length === 0) {
        contentWrap.appendChild(
          App.UI.createEmptyState("暂未创建自建资料表", "点击上方「+ 新建资料表」建立中队专属速查数据库。")
        );
        return;
      }

      tables.forEach(function (tbl) {
        var tCard = document.createElement("div");
        tCard.className = "card";

        var th = document.createElement("div");
        th.className = "card-header";
        var tw = document.createElement("div");
        var tt = document.createElement("h3");
        tt.className = "card-title";
        tt.textContent = tbl.name + "（" + tbl.rows.length + " 条）";
        tw.appendChild(tt);
        if (tbl.desc) {
          var td = document.createElement("div");
          td.className = "text-muted";
          td.style.fontSize = "12px";
          td.textContent = tbl.desc;
          tw.appendChild(td);
        }

        var tops = document.createElement("div");
        tops.className = "badge-row";
        var addRowBtn = document.createElement("button");
        addRowBtn.type = "button";
        addRowBtn.className = "btn btn-sm btn-secondary";
        addRowBtn.textContent = "+ 记一条";
        addRowBtn.addEventListener("click", function () {
          openTableRowEditor(tbl.id, null);
        });
        var editTblBtn = document.createElement("button");
        editTblBtn.type = "button";
        editTblBtn.className = "btn btn-sm btn-outline";
        editTblBtn.textContent = "改表名";
        editTblBtn.addEventListener("click", function () {
          openTableMetaEditor(tbl);
        });
        var delTblBtn = document.createElement("button");
        delTblBtn.type = "button";
        delTblBtn.className = "btn btn-sm btn-danger-outline";
        delTblBtn.textContent = "删表";
        delTblBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除自建资料表", "确认删除「" + tbl.name + "」及其全部 " + tbl.rows.length + " 条记录吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            var next = getTables().filter(function (x) { return x.id !== tbl.id; });
            saveTables(next);
            markMutated();
            renderGroupTabs();
            renderContent();
          });
        });
        tops.appendChild(addRowBtn);
        tops.appendChild(editTblBtn);
        tops.appendChild(delTblBtn);
        th.appendChild(tw);
        th.appendChild(tops);
        tCard.appendChild(th);

        var kw = searchKw.toLowerCase();
        var filteredRows = tbl.rows.filter(function (r) {
          if (!kw) return true;
          return [r.label, r.stake, r.tag, r.value, tbl.name].join(" ").toLowerCase().indexOf(kw) !== -1;
        });

        if (filteredRows.length === 0) {
          var emp = document.createElement("div");
          emp.className = "text-muted";
          emp.style.fontSize = "12.5px";
          emp.textContent = tbl.rows.length === 0 ? "暂无词条，点击右上角「+ 记一条」添加。" : "无匹配搜索词的记录。";
          tCard.appendChild(emp);
        } else {
          var listStack = document.createElement("div");
          listStack.className = "section-stack";
          filteredRows.forEach(function (r) {
            var rBox = document.createElement("div");
            rBox.style.cssText = "padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-subtle);";
            var rHead = document.createElement("div");
            rHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;";
            var rLeft = document.createElement("div");
            rLeft.className = "badge-row";
            if (r.tag) rLeft.appendChild(App.UI.createBadge(r.tag, "primary"));
            if (r.stake) rLeft.appendChild(App.UI.createBadge(r.stake, "neutral"));
            var rLbl = document.createElement("strong");
            rLbl.style.fontSize = "13.5px";
            rLbl.textContent = r.label || "未命名条目";
            rLeft.appendChild(rLbl);

            var rOps = document.createElement("div");
            rOps.style.cssText = "display:flex;gap:5px;";
            var cpB = document.createElement("button");
            cpB.type = "button";
            cpB.className = "btn btn-sm btn-outline";
            cpB.textContent = "复制";
            cpB.addEventListener("click", function () {
              var fullTxt = [r.stake, r.label, r.value].filter(Boolean).join(" ");
              App.Utils.copyText(fullTxt).then(function (ok) {
                App.UI.showToast(ok ? "已复制条目内容" : "复制失败", ok ? "success" : "warning");
              });
            });
            var edB = document.createElement("button");
            edB.type = "button";
            edB.className = "btn btn-sm btn-ghost-subtle";
            edB.textContent = "编辑";
            edB.addEventListener("click", function () {
              openTableRowEditor(tbl.id, r);
            });
            var rmB = document.createElement("button");
            rmB.type = "button";
            rmB.className = "btn btn-sm btn-danger-outline";
            rmB.textContent = "删";
            rmB.addEventListener("click", function () {
              var allT = getTables().map(function (t) {
                if (t.id !== tbl.id) return t;
                return Object.assign({}, t, {
                  updatedAt: Date.now(),
                  rows: t.rows.filter(function (x) { return x.id !== r.id; })
                });
              });
              saveTables(allT);
              markMutated();
              renderContent();
            });
            rOps.appendChild(cpB);
            rOps.appendChild(edB);
            rOps.appendChild(rmB);
            rHead.appendChild(rLeft);
            rHead.appendChild(rOps);
            rBox.appendChild(rHead);

            if (r.value) {
              var rVal = document.createElement("div");
              rVal.className = "text-muted";
              rVal.style.cssText = "font-size:12.5px;margin-top:4px;line-height:1.45;word-break:break-word;";
              rVal.textContent = r.value;
              rBox.appendChild(rVal);
            }
            listStack.appendChild(rBox);
          });
          tCard.appendChild(listStack);
        }
        contentWrap.appendChild(tCard);
      });
    }

    function openTableMetaEditor(existingTbl) {
      var isEd = Boolean(existingTbl);
      var box = document.createElement("div");
      box.className = "section-stack";
      var nIn = document.createElement("input");
      nIn.type = "text";
      nIn.className = "form-control";
      nIn.placeholder = "如：沿线村委网格速查 / 常用桥梁涵洞库";
      nIn.value = isEd ? existingTbl.name : "";
      var dIn = document.createElement("input");
      dIn.type = "text";
      dIn.className = "form-control";
      dIn.placeholder = "选填：用途说明";
      dIn.value = isEd ? existingTbl.desc || "" : "";
      box.appendChild(App.UI.createFormGroup("资料表名称 *", nIn));
      box.appendChild(App.UI.createFormGroup("说明（选填）", dIn));
      var f = document.createDocumentFragment();
      var cB = document.createElement("button");
      cB.type = "button";
      cB.className = "btn btn-outline";
      cB.textContent = "取消";
      var sB = document.createElement("button");
      sB.type = "button";
      sB.className = "btn btn-primary";
      sB.textContent = isEd ? "保存修改" : "创建资料表";
      f.appendChild(cB);
      f.appendChild(sB);
      var closeSub = App.UI.openModal({ title: isEd ? "编辑资料表" : "新建自建资料表", bodyEl: box, footerEl: f });
      cB.addEventListener("click", closeSub);
      sB.addEventListener("click", function () {
        var name = nIn.value.trim();
        if (!name) {
          App.UI.showToast("请填写资料表名称", "warning");
          return;
        }
        var cur = getTables().slice();
        if (isEd) {
          cur = cur.map(function (t) {
            return t.id === existingTbl.id
              ? Object.assign({}, t, { name: name, desc: dIn.value.trim(), updatedAt: Date.now() })
              : t;
          });
        } else {
          cur.unshift({
            id: App.Utils.generateId("utbl"),
            name: name,
            desc: dIn.value.trim(),
            updatedAt: Date.now(),
            rows: []
          });
        }
        saveTables(cur);
        markMutated();
        closeSub();
        renderGroupTabs();
        renderContent();
      });
    }

    function openTableRowEditor(tblId, existingRow) {
      var isEd = Boolean(existingRow);
      var box = document.createElement("div");
      box.className = "section-stack";
      var lblIn = document.createElement("input");
      lblIn.type = "text";
      lblIn.className = "form-control";
      lblIn.placeholder = "如：黄田互通北侧排水口 / 李村村委张主任";
      lblIn.value = isEd ? existingRow.label : "";
      var row2 = document.createElement("div");
      row2.className = "form-row-2";
      var stkIn = document.createElement("input");
      stkIn.type = "text";
      stkIn.className = "form-control";
      stkIn.placeholder = "选填，如 K2668+500";
      stkIn.value = isEd ? existingRow.stake || "" : "";
      if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
        App.Utils.bindQuickStakeInput(stkIn);
      }
      var tagIn = document.createElement("input");
      tagIn.type = "text";
      tagIn.className = "form-control";
      tagIn.placeholder = "自定义标签，如：防汛 / 机电";
      tagIn.value = isEd ? existingRow.tag || "" : "";
      row2.appendChild(App.UI.createFormGroup("关联桩号（支持数字简输）", stkIn));
      row2.appendChild(App.UI.createFormGroup("分类标签（选填）", tagIn));

      var valIn = document.createElement("textarea");
      valIn.className = "form-control";
      valIn.rows = 3;
      valIn.placeholder = "填写具体内容、电话、处置指引或标准话术...";
      valIn.value = isEd ? existingRow.value || "" : "";

      box.appendChild(App.UI.createFormGroup("条目名称 *", lblIn));
      box.appendChild(row2);
      box.appendChild(App.UI.createFormGroup("详细内容 / 备注", valIn));

      var f = document.createDocumentFragment();
      var cB = document.createElement("button");
      cB.type = "button";
      cB.className = "btn btn-outline";
      cB.textContent = "取消";
      var sB = document.createElement("button");
      sB.type = "button";
      sB.className = "btn btn-primary";
      sB.textContent = "保存条目";
      f.appendChild(cB);
      f.appendChild(sB);
      var closeSub = App.UI.openModal({ title: isEd ? "编辑数据条目" : "新增数据条目", bodyEl: box, footerEl: f });
      cB.addEventListener("click", closeSub);
      sB.addEventListener("click", function () {
        var lv = lblIn.value.trim();
        var vv = valIn.value.trim();
        if (!lv && !vv) {
          App.UI.showToast("请至少填写条目名称或详细内容", "warning");
          return;
        }
        var now = Date.now();
        var next = getTables().map(function (t) {
          if (t.id !== tblId) return t;
          var rows = t.rows.slice();
          var rec = {
            id: isEd ? existingRow.id : App.Utils.generateId("urow"),
            label: lv || vv.slice(0, 20),
            stake: stkIn.value.trim(),
            tag: tagIn.value.trim(),
            value: vv,
            updatedAt: now
          };
          if (isEd) {
            rows = rows.map(function (x) { return x.id === existingRow.id ? rec : x; });
          } else {
            rows.unshift(rec);
          }
          return Object.assign({}, t, { updatedAt: now, rows: rows });
        });
        saveTables(next);
        markMutated();
        closeSub();
        renderContent();
      });
    }

    function renderContent() {
      contentWrap.textContent = "";
      var kw = searchKw.trim().toLowerCase();
      if (kw) {
        var matchedSchemas = SCHEMA.filter(function (s) {
          if (s.title.toLowerCase().indexOf(kw) !== -1 || s.hint.toLowerCase().indexOf(kw) !== -1) return true;
          return getList(s.key).some(function (t) { return t.toLowerCase().indexOf(kw) !== -1; });
        });
        matchedSchemas.forEach(function (s) {
          contentWrap.appendChild(renderSchemaCard(s));
        });
        var hasTblHit = getTables().some(function (t) {
          if (t.name.toLowerCase().indexOf(kw) !== -1) return true;
          return t.rows.some(function (r) {
            return [r.label, r.stake, r.tag, r.value].join(" ").toLowerCase().indexOf(kw) !== -1;
          });
        });
        if (hasTblHit) {
          renderUserTablesSection();
        }
        if (matchedSchemas.length === 0 && !hasTblHit) {
          contentWrap.appendChild(App.UI.createEmptyState("未找到匹配的标签或资料", "请尝试更换关键词，或切换上方分类直接添加。"));
        }
        return;
      }

      if (activeGroup === "tables") {
        renderUserTablesSection();
        return;
      }

      var list = SCHEMA.filter(function (s) { return s.group === activeGroup; });
      if (focusMeta && focusMeta.group === activeGroup) {
        list = [focusMeta].concat(list.filter(function (s) { return s.key !== focusMeta.key; }));
      }
      list.forEach(function (s) {
        contentWrap.appendChild(renderSchemaCard(s));
      });
    }

    searchIn.addEventListener("input", function () {
      searchKw = searchIn.value || "";
      renderGroupTabs();
      renderContent();
    });

    renderGroupTabs();
    renderContent();

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;justify-content:space-between;align-items:center;width:100%;gap:8px;";
    var resetAllBtn = document.createElement("button");
    resetAllBtn.type = "button";
    resetAllBtn.className = "btn btn-sm btn-danger-outline";
    resetAllBtn.textContent = "全部恢复默认";
    resetAllBtn.addEventListener("click", function () {
      App.UI.confirmDialog(
        "恢复全部默认标签",
        "将重置 19 类系统动态标签为出厂默认词库（自建速查资料表会保留，不会被清空），确认继续？",
        { confirmText: "确认重置标签", danger: true }
      ).then(function (ok) {
        if (!ok) return;
        var store = loadRawStore();
        store.lists = {};
        SCHEMA.forEach(function (s) {
          if (s.legacyBridge) store.lists[s.key] = s.defaults.slice();
        });
        saveRawStore(store);
        markMutated();
        renderContent();
        App.UI.showToast("已恢复全部 19 类系统默认标签", "success");
      });
    });

    var doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "btn btn-primary";
    doneBtn.textContent = "完成";
    footer.appendChild(resetAllBtn);
    footer.appendChild(doneBtn);

    var close = App.UI.openModal({
      title: "自定义数据库与全局标签中心",
      bodyEl: body,
      footerEl: footer,
      closeOnBackdrop: false
    });
    doneBtn.addEventListener("click", function () {
      if (mutated && typeof App.renderCurrentTab === "function") {
        App.renderCurrentTab();
      }
      close();
    });
  }

  App.CustomDB = {
    STORAGE_KEY: STORAGE_KEY,
    GROUPS: GROUPS,
    SCHEMA: SCHEMA,
    getList: getList,
    setList: setList,
    resetList: resetList,
    getTables: getTables,
    saveTables: saveTables,
    exportPayload: exportPayload,
    mergePayload: mergePayload,
    getSummaryStats: getSummaryStats,
    openManagerModal: openManagerModal
  };
})(window);
