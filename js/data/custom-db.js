/**
 * 全局自定义数据库与动态标签中心（App.CustomDB）。
 * 集中管理全站 19 类业务动态标签词库 + 用户自建速查资料表，
 * 支持单条/批量增删、置顶排序、重命名、分项恢复默认、JSON 导入导出与云同步合并。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var STORAGE_KEY = "luzheng_custom_db_v1";
  var LEGACY_MONITOR_TPL_KEY = "luzheng_monitor_templates_v1";
  var LEGACY_TPL_MIGRATED_KEY = "luzheng_monitor_tpl_migrated_v1";

  var REPORT_PLACEHOLDERS = [
    "{时间}", "{方向}", "{桩号}", "{车道}", "{车牌}", "{车型}", "{物品}", "{数量}",
    "{原因}", "{人员}", "{联动}", "{拯救车牌}", "{处置}"
  ];

  var REPORT_TYPE_LABELS = {
    obstacle: "障碍物清理",
    brokenVehicle: "故障车",
    accidentInit: "事故到场",
    accidentEnd: "事故解封",
    closeNote: "事故处理 · 结束发群",
    pedestrian: "劝离行人",
    parking: "劝离违停",
    diseaseRepair: "病害处置 · 报修",
    diseaseNotify: "病害处置 · 通知养护处置",
    disease: "病害处置 · 通知养护处置",
    constructionCheck: "施工检查",
    serviceAreaCheck: "服务区检查"
  };

  /**
   * 出厂只读内置话术模板（固定 id 与 builtinKey，防多端同步重复）。
   */
  var BUILTIN_REPORT_TEMPLATES = Object.freeze([
    Object.freeze({
      id: "tpl_builtin_obstacle",
      builtinKey: "obstacle_default",
      sendType: "obstacle",
      name: "默认话术 · 清障",
      content: "{时间}巡查至{方向}{桩号}发现并清理{车道}处{物品}{数量}处，{处置}。"
    }),
    Object.freeze({
      id: "tpl_builtin_broken",
      builtinKey: "broken_default",
      sendType: "brokenVehicle",
      name: "默认话术 · 故障车",
      content: "{时间}巡查至{方向}{桩号}，发现{车牌}{车型}因{原因}停在{车道}，{人员}，{联动}，{处置}。"
    }),
    Object.freeze({
      id: "tpl_builtin_acc_init",
      builtinKey: "accident_init_default",
      sendType: "accidentInit",
      name: "默认话术 · 事故到场",
      content: "{时间}到达{方向}{桩号}，发现{车牌}{车型}发生交通事故，车辆停在{车道}，{处置}，现场暂时封闭{车道}，{联动}。"
    }),
    Object.freeze({
      id: "tpl_builtin_acc_end",
      builtinKey: "accident_end_default",
      sendType: "accidentEnd",
      name: "默认话术 · 事故解封",
      content: "{时间}{联动}已将{方向}{桩号}{车牌}事故车辆拖离现场，现场解封{车道}，事故处理完毕，交通恢复正常。"
    }),
    Object.freeze({
      id: "tpl_builtin_ped",
      builtinKey: "pedestrian_default",
      sendType: "pedestrian",
      name: "默认话术 · 劝离行人",
      content: "{时间}巡查至{方向}{桩号}{车道}发现并安全劝离行人{数量}名，现场交通正常。"
    }),
    Object.freeze({
      id: "tpl_builtin_park",
      builtinKey: "parking_default",
      sendType: "parking",
      name: "默认话术 · 劝离违停",
      content: "{时间}巡查至{方向}{桩号}{车道}劝离违停车辆{数量}辆，现场交通正常。"
    }),
    Object.freeze({
      id: "tpl_builtin_disease_repair",
      builtinKey: "disease_repair_default",
      sendType: "diseaseRepair",
      name: "病害处置 · 报修",
      content: "{时间}巡查至{方向}{桩号}{车道}发现{物品}病害，已登记报修并做好安全警示，请相关单位跟进处治。"
    }),
    Object.freeze({
      id: "tpl_builtin_disease",
      builtinKey: "disease_default",
      sendType: "diseaseNotify",
      name: "病害处置 · 通知养护处置",
      content: "{时间}巡查至{方向}{桩号}{车道}发现{物品}病害，已做好警示标记并通知{联动}前往处治。"
    }),
    Object.freeze({
      id: "tpl_builtin_const_check",
      builtinKey: "const_check_default",
      sendType: "constructionCheck",
      name: "施工检查 · 正常在施",
      content: "{时间}检查{方向}{桩号}涉路施工现场，封闭{车道}，许可证件齐全，布设符合方案要求，现场秩序正常。"
    }),
    Object.freeze({
      id: "tpl_builtin_close_note",
      builtinKey: "close_note_default",
      sendType: "closeNote",
      name: "事故处理 · 结束发群",
      content: "{时间}{方向}{桩号}事故已处置完毕，现场{处置}，交通恢复正常。"
    }),
    Object.freeze({
      id: "tpl_builtin_sa_hc_north",
      builtinKey: "sa_hc_north_default",
      sendType: "serviceAreaCheck",
      name: "怀城服务区北区（现场整改）",
      areaHint: "怀城服务区北区",
      content: "结束检查怀城服务区北区，车辆停放有序，保洁和保安在岗，部省站三级调度系统在线。检查发现：第三卫生间有异味，已现场整改完毕，现往广西方向继续巡查。"
    }),
    Object.freeze({
      id: "tpl_builtin_sa_lf_north",
      builtinKey: "sa_lf_north_default",
      sendType: "serviceAreaCheck",
      name: "龙甫服务区北区（正常）",
      areaHint: "龙甫服务区北区",
      content: "结束对龙甫服务区北区检查，区内卫生良好，车辆停放有序，保洁和保安在岗。掉头往广州方向继续巡查。"
    })
  ]);

  var BUILTIN_DESCRIPTION_TEMPLATES = BUILTIN_REPORT_TEMPLATES;

  var GROUPS = [
    { key: "issues", label: "事件与报修" },
    { key: "monitor", label: "发群与处警" },
    { key: "templates", label: "发群模板" },
    { key: "mobile-squad", label: "机动班模板与人员" },
    { key: "patrol", label: "巡查与专项" },
    { key: "compensation", label: "赔补与勘验" },
    { key: "office", label: "资料与分类" },
    { key: "tables", label: "自建速查表" }
  ];

  var SCHEMA = [
    {
      key: "monitorSendTypes",
      group: "patrol",
      title: "监控群发报类型",
      hint: "联动当班「+ 监控群快发」顶部发报类型胶囊（默认：清障、报修、事故），支持增删改与排序",
      defaults: ["清障", "报修", "事故"]
    },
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
      key: "routeRoutineTasks",
      group: "patrol",
      title: "每班路线跟进工作词库",
      hint: "联动「巡查路线 → 在此后插一条」一键快捷插入每班必查工作",
      defaults: ["蕉园分离桥建筑控制区", "北江特大桥上下游巡查", "沿线隧道广播播报检查", "潮汐借道开口检查", "入口拒超驻点协助"]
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

  var DUTY_LANE_DEFAULTS = ["第一车道", "第二车道", "第三车道", "第四车道", "紧急停车带", "应急车道"];
  var DUTY_ROADSIDE_POSITIONS = Object.freeze(["公路左侧", "公路右侧"]);
  var DUTY_SETTING_KINDS = ["lanes", "positions", "obstacle", "accident", "repair"];

  function dutySettingKey(scope, kind) {
    if (!scope || DUTY_SETTING_KINDS.indexOf(kind) < 0 ||
        ![scope.orgId, scope.projectId, scope.squadId].every(function (id) {
          return typeof id === "string" && id.trim();
        })) return "";
    return JSON.stringify([scope.orgId, scope.projectId, scope.squadId, kind]);
  }

  // 逐项按作用域和类型合并，空值表示恢复默认，须保留时间戳防止旧配置复活。
  function mergeDutyQuickSettings(local, incoming) {
    var map = new Map();
    (Array.isArray(local) ? local : []).concat(Array.isArray(incoming) ? incoming : []).forEach(function (src) {
      var key = src && dutySettingKey(src, src.kind);
      if (!key || !Number.isFinite(src.updatedAt) || src.updatedAt <= 0) return;
      var value = src.value;
      if (value !== null) {
        var wordList = src.kind === "lanes" || src.kind === "positions";
        if (wordList && Array.isArray(value)) value = normalizeDutyLaneEntries(value).slice(0, 80);
        else if (!wordList && typeof value === "string" && value.trim()) value = value.slice(0, 4000);
        else return;
      }
      var current = map.get(key);
      if (!current || src.updatedAt > current.updatedAt ||
          (src.updatedAt === current.updatedAt && JSON.stringify(value) > JSON.stringify(current.value))) {
        map.set(key, {
          orgId: src.orgId, projectId: src.projectId, squadId: src.squadId,
          kind: src.kind, value: value, updatedAt: src.updatedAt,
          ...(src.kind === "positions" && src.positionDefaultsReviewed === true ? { positionDefaultsReviewed: true } : {})
        });
      }
    });
    return Array.from(map.values());
  }

  function normalizeDutyLaneEntries(list) {
    var seen = new Set();
    return list.flatMap(function (item) {
      var label = String(typeof item === "string" ? item : item && item.label || "").trim().slice(0, 60);
      if (!label || seen.has(label)) return [];
      seen.add(label);
      return [typeof item === "string" ? label : { label: label, enabled: item.enabled !== false }];
    });
  }

  function readDutyQuickSetting(kind, scope) {
    var key = dutySettingKey(scope, kind);
    return key && readStoreSection("dutyQuickSettings", null, function (raw) {
      return mergeDutyQuickSettings([], raw);
    }).find(function (row) { return dutySettingKey(row, row.kind) === key; });
  }

  function getDutyWordEntries(kind, scope) {
    var item = readDutyQuickSetting(kind, scope);
    var entries = item && item.value !== null ? item.value : (kind === "positions" ? DUTY_ROADSIDE_POSITIONS : DUTY_LANE_DEFAULTS);
    var rows = entries.map(function (row) {
      return typeof row === "string" ? { label: row, enabled: true } : row;
    });
    if (kind === "positions" && !item?.positionDefaultsReviewed) {
      // 旧配置只补齐显示。显式保存后，以用户管理过的列表为准。
      DUTY_ROADSIDE_POSITIONS.forEach(function (label) {
        if (!rows.some(function (row) { return row.label === label; })) rows.push({ label: label, enabled: true });
      });
    }
    return rows;
  }

  function getDutyLaneEntries(scope) {
    return getDutyWordEntries("lanes", scope);
  }

  function getDutyQuickSetting(kind, scope) {
    if (kind === "lanes") {
      var enabled = getDutyLaneEntries(scope).filter(function (row) { return row.enabled; }).map(function (row) { return row.label; });
      return enabled.length ? enabled : DUTY_LANE_DEFAULTS.slice();
    }
    if (kind === "positions") {
      return getDutyWordEntries(kind, scope).filter(function (row) { return row.enabled; }).map(function (row) { return row.label; });
    }
    var item = readDutyQuickSetting(kind, scope);
    return item ? item.value : null;
  }

  function refreshOpenLanePanels() {
    if (!global.document || typeof global.document.querySelectorAll !== "function") return;
    global.document.querySelectorAll("[data-monitor-lanes]").forEach(function (panel) {
      panel.dispatchEvent(new Event("dutylaneschange"));
    });
  }

  function saveDutyQuickSetting(kind, value, scope) {
    var currentScope = App.ProjectConfig && App.ProjectConfig.getScopeFilter();
    var key = dutySettingKey(scope, kind);
    if (!key || key !== dutySettingKey(currentScope, kind)) return false;
    var store = loadRawStore();
    var previous = store.dutyQuickSettings.find(function (row) { return dutySettingKey(row, row.kind) === key; });
    var record = Object.assign({}, scope, {
      kind: kind, value: value, updatedAt: Math.max(Date.now(), previous ? previous.updatedAt + 1 : 1)
    });
    if (kind === "positions") record.positionDefaultsReviewed = true;
    if (!mergeDutyQuickSettings([], [record]).length) return false;
    store.dutyQuickSettings = mergeDutyQuickSettings(store.dutyQuickSettings, [record]);
    var saved = Boolean(saveRawStore(store, { requireWrite: true, skipLegacyLists: true }));
    if (saved && (kind === "lanes" || kind === "positions")) refreshOpenLanePanels();
    return saved;
  }

  /** 将常用位置添加到当前作用域，重复的启用词条直接复用。 */
  function addDutyPosition(value, scope) {
    var label = String(value || "").trim();
    if (!label || label.length > 60) return false;
    var rows = getDutyWordEntries("positions", scope);
    var existing = rows.find(function (row) { return row.label === label; });
    if (existing && existing.enabled) return true;
    if (existing) existing.enabled = true;
    else {
      if (rows.length >= 80) return false;
      rows.push({ label: label, enabled: true });
    }
    return saveDutyQuickSetting("positions", rows, scope);
  }

  function openDutyWordManager(kind, scope, onSaved) {
    var body = document.createElement("div");
    body.className = "section-stack custom-db-modal-body";
    var rows = getDutyWordEntries(kind, scope);
    var label = kind === "positions" ? "位置" : "车道";
    var list = document.createElement("div");
    list.className = "section-stack duty-lane-editor";
    body.appendChild(list);
    function action(label, run) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-outline";
      button.textContent = label;
      button.addEventListener("click", run);
      return button;
    }
    function paint() {
      list.replaceChildren();
      rows.forEach(function (entry, index) {
        var row = document.createElement("div");
        row.className = "duty-lane-editor-row";
        var name = document.createElement("input");
        name.className = "form-control";
        name.value = entry.label;
        name.setAttribute("aria-label", label + "名称 " + (index + 1));
        name.addEventListener("input", function () { entry.label = name.value; });
        var toggle = document.createElement("label");
        var check = document.createElement("input");
        check.type = "checkbox";
        check.checked = entry.enabled;
        check.addEventListener("change", function () { entry.enabled = check.checked; });
        toggle.append(check, "启用");
        function move(delta) {
          var next = index + delta;
          [rows[index], rows[next]] = [rows[next], rows[index]];
          paint();
        }
        var up = action("↑", function () { move(-1); });
        var down = action("↓", function () { move(1); });
        up.disabled = index === 0;
        down.disabled = index === rows.length - 1;
        row.append(name, toggle, up, down, action("删除", function () { rows.splice(index, 1); paint(); }));
        list.appendChild(row);
      });
    }
    body.appendChild(action("添加" + label, function () { rows.push({ label: "", enabled: true }); paint(); }));
    paint();
    var footer = document.createDocumentFragment();
    function addButton(label, style, getValue) {
      var btn = document.createElement("button");
      btn.type = "button"; btn.className = style; btn.textContent = label;
      btn.addEventListener("click", function () {
        if (!saveDutyQuickSetting(kind, getValue(), scope)) {
          App.UI.showToast(label + "词库保存失败，请检查存储或当前中队", "error");
          return;
        }
        close();
        if (onSaved) onSaved();
        App.UI.showToast("已保存" + label + "词库", "info");
      });
      footer.appendChild(btn);
    }
    addButton("恢复默认", "btn btn-outline", function () { return null; });
    addButton("保存词库", "btn btn-primary", function () { return rows; });
    var close = App.UI.openModal({ title: "管理" + label + "词库", bodyEl: body, footerEl: footer });
  }

  function openDutyLaneManager(scope, onSaved) {
    openDutyWordManager("lanes", scope, onSaved);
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

  function renderReportTemplate(tplStr, vars) {
    var v = vars && typeof vars === "object" ? vars : {};
    return String(tplStr || "")
      .replace(/\{([^}]+)\}/g, function (_, key) {
        var val = v[key];
        return val !== undefined && val !== null ? String(val) : "";
      })
      .replace(/，{2,}/g, "，")
      .replace(/。{2,}/g, "。")
      .replace(/，。/g, "。")
      .replace(/。，/g, "。")
      .replace(/\s{2,}/g, " ")
      .replace(/^，+/, "")
      .trim();
  }

  function normalizeReportTemplate(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || ("tpl_" + (idx + 1))).trim();
    var content = String(raw.content || "").trim();
    if (!id || (!content && !raw.deleted)) return null;
    var builtinMatch = raw.builtinKey
      ? BUILTIN_REPORT_TEMPLATES.find(function (b) { return b.builtinKey === raw.builtinKey; })
      : BUILTIN_REPORT_TEMPLATES.find(function (b) { return b.id === id; });
    return {
      id: builtinMatch ? builtinMatch.id : id,
      builtinKey: builtinMatch ? builtinMatch.builtinKey : String(raw.builtinKey || ""),
      isBuiltin: Boolean(builtinMatch || raw.isBuiltin),
      userModified: Boolean(raw.userModified),
      sendType: String(raw.sendType || (builtinMatch ? builtinMatch.sendType : "obstacle")).trim(),
      name: String(raw.name || (builtinMatch ? builtinMatch.name : "自定义模板")).trim().slice(0, 40),
      content: content.slice(0, 600),
      enabled: raw.enabled !== false,
      deleted: Boolean(raw.deleted) && !Boolean(builtinMatch || raw.isBuiltin),
      sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : (idx + 1) * 10,
      updatedAt: Number(raw.updatedAt) || 0
    };
  }

  function ensureBuiltinTemplates(rawList) {
    var list = (Array.isArray(rawList) ? rawList : [])
      .map(function (it, idx) { return normalizeReportTemplate(it, idx); })
      .filter(Boolean);
    var byBuiltin = {};
    list.forEach(function (t) {
      if (t.builtinKey) byBuiltin[t.builtinKey] = t;
    });
    BUILTIN_REPORT_TEMPLATES.forEach(function (b, bIdx) {
      if (!byBuiltin[b.builtinKey]) {
        list.push({
          id: b.id,
          builtinKey: b.builtinKey,
          isBuiltin: true,
          userModified: false,
          sendType: b.sendType,
          name: b.name,
          content: b.content,
          enabled: true,
          deleted: false,
          sortOrder: (bIdx + 1) * 10,
          updatedAt: 0
        });
      }
    });
    return list.sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });
  }

  function migrateLegacyTemplatesOnce(existingList) {
    var list = existingList.slice();
    try {
      if (!global.localStorage) return list;
      if (global.localStorage.getItem(LEGACY_TPL_MIGRATED_KEY) === "1") return list;
      var rawLegacy = global.localStorage.getItem(LEGACY_MONITOR_TPL_KEY);
      if (!rawLegacy) return list;
      var parsed = JSON.parse(rawLegacy);
      if (parsed && typeof parsed === "object") {
        var existingIds = new Set(list.map(function (t) { return t.id; }));
        var nextOrder = list.reduce(function (m, t) { return Math.max(m, Number(t.sortOrder) || 0); }, 0) + 10;
        Object.keys(parsed).forEach(function (sendType) {
          var arr = Array.isArray(parsed[sendType]) ? parsed[sendType] : [];
          arr.forEach(function (old, index) {
            if (!old || !old.content) return;
            var oid = String(old.id || ("tpl_mig_" + sendType + "_" + index));
            if (existingIds.has(oid)) return;
            existingIds.add(oid);
            list.push({
              id: oid,
              builtinKey: "",
              isBuiltin: false,
              userModified: true,
              sendType: sendType,
              name: String(old.name || "旧版模板").trim().slice(0, 40),
              content: String(old.content).trim().slice(0, 600),
              enabled: true,
              deleted: false,
              sortOrder: nextOrder,
              updatedAt: Number(old.updatedAt) || 0
            });
            nextOrder += 10;
          });
        });
      }
    } catch (_) {}
    return list;
  }

  function _rf() { return App.RoadFeatures || null; }

  var storeReadCache = null;
  var vmsMemoryStore = null;
  var vmsLegacyScope = null;

  function invalidateStoreReadCache() {
    storeReadCache = null;
  }

  if (typeof global.addEventListener === "function") {
    global.addEventListener("storage", function (event) {
      if (event.key === STORAGE_KEY || event.key === null) {
        invalidateStoreReadCache();
        refreshOpenLanePanels();
      }
    });
  }

  function readStoreSnapshot() {
    var txt;
    try {
      txt = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
    } catch (_) {
      return { data: vmsMemoryStore || {}, sections: {} };
    }
    if (storeReadCache && storeReadCache.text === txt) return storeReadCache;
    var parsed;
    try { if (txt) parsed = JSON.parse(txt); } catch (_) {}
    var base = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    storeReadCache = { text: txt, data: Object.assign(base, vmsMemoryStore), sections: {} };
    return storeReadCache;
  }

  function cloneStoreValue(value) {
    if (Array.isArray(value)) return value.map(cloneStoreValue);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.keys(value).map(function (key) {
      return [key, cloneStoreValue(value[key])];
    }));
  }

  function readStoreSection(key, dependency, normalize) {
    var snapshot = readStoreSnapshot();
    var section = snapshot.sections[key];
    if (!section || section.dependency !== dependency) {
      section = { dependency: dependency, value: normalize(snapshot.data[key]) };
      snapshot.sections[key] = section;
    }
    return cloneStoreValue(section.value);
  }

  function scopedConfigKey() {
    var scope = App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {};
    return JSON.stringify([scope.orgId || "", scope.projectId || "", scope.squadId || ""]);
  }

  var MOBILE_SQUAD_TEMPLATES = {
    stationReportTemplate: "{squadName}{members}在{destination}驻点，车辆：{patrolVehicle}，电话：{phone}。",
    dailyTemplate: "{departTime}机动班组{members}驾驶{patrolVehicle}从{origin}出发，巡查{destination}。{returnTime}归队，处理交通事故{incidentCount}宗，巡查里程{patrolKm}公里。\n{incidentsText}",
    holidayTemplate: "{callTime}接电。{departTime}机动班组{members}驾驶{patrolVehicle}从{origin}出发，前往{destination}驻点保畅。{returnTime}归队，处理交通事故{incidentCount}宗，巡查里程{patrolKm}公里。\n{incidentsText}"
  };

  function normalizeMobileSquadConfig(raw) {
    var value = vmsObject(raw);
    return {
      dailyTemplate: vmsText(value.dailyTemplate).slice(0, 4000) || MOBILE_SQUAD_TEMPLATES.dailyTemplate,
      holidayTemplate: vmsText(value.holidayTemplate).slice(0, 4000) || MOBILE_SQUAD_TEMPLATES.holidayTemplate,
      stationReportTemplate: vmsText(value.stationReportTemplate).slice(0, 4000) || MOBILE_SQUAD_TEMPLATES.stationReportTemplate,
      vehicles: cleanStringArray(value.vehicles),
      destinations: cleanStringArray(value.destinations),
      members: cleanStringArray(value.members),
      origin: vmsText(value.origin),
      updatedAt: vmsStamp(value.updatedAt)
    };
  }

  function normalizeMobileSquadConfigs(raw) {
    return Object.fromEntries(Object.entries(vmsObject(raw))
      .filter(function (pair) { return vmsObject(pair[1]) === pair[1]; })
      .map(function (pair) { return [pair[0], normalizeMobileSquadConfig(pair[1])]; }));
  }

  function getMobileSquadConfig() {
    var key = scopedConfigKey();
    return readStoreSection("mobileSquadConfig", key, function (raw) {
      return normalizeMobileSquadConfig(vmsObject(raw)[key]);
    });
  }

  function saveMobileSquadConfig(patch) {
    if (App.Storage && App.Storage.isMainDataProtected && App.Storage.isMainDataProtected()) return false;
    var store = loadRawStore();
    var key = scopedConfigKey();
    var base = normalizeMobileSquadConfig(store.mobileSquadConfig[key]);
    store.mobileSquadConfig[key] = normalizeMobileSquadConfig(Object.assign({}, base, patch, {
      updatedAt: Math.max(Date.now(), base.updatedAt + 1)
    }));
    return Boolean(saveRawStore(store, { requireWrite: true, skipLegacyLists: true }));
  }

  function vmsText(value) { return typeof value === "string" ? value.trim() : ""; }
  function vmsStamp(value) { return Number.isFinite(value) && value > 0 ? value : 0; }
  function vmsObject(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
  function vmsDate(key) {
    if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    var date = new Date(key + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
  }

  function normalizeVmsShift(value) {
    return value === "afternoon" ? "middle" : vmsText(value);
  }

  function parseVmsStake(value) {
    var text = vmsText(value);
    var meters = parsePatrolStakeM(text);
    return meters === null ? null : { stakeM: meters, stake: formatPatrolStake(meters) };
  }

  function buildVmsBoardFields(input) {
    var station = vmsText(input.stationName);
    var customLabel = vmsText(input.customLabel);
    if (input.mode === "station") {
      if (!station) return null;
      var suffix = ["收费站", "收费站入口"].includes(input.stationSuffix) ? input.stationSuffix : "";
      var base = station.replace(/(?:收费站(?:入口)?|站(?:入口)?)$/, "");
      var name = customLabel || (suffix && base ? base + suffix : station);
      return { name: name, stationName: station, stationSuffix: suffix, customLabel: customLabel, direction: "双向", stake: "", stakeM: null };
    }
    var stake = parseVmsStake(input.stake);
    if (!stake) return null;
    var direction = vmsText(input.direction) || "双向";
    return Object.assign({
      name: [direction, stake.stake, customLabel].filter(Boolean).join(" "),
      stationName: "", stationSuffix: "", customLabel: customLabel, direction: direction
    }, stake);
  }

  function normalizeVmsConfig(raw) {
    var config = vmsObject(raw);
    var ids = new Set();
    var boards = (Array.isArray(config.boards) ? config.boards : []).filter(function (board) {
      if (!board || !vmsText(board.id) || !vmsText(board.name) || ids.has(vmsText(board.id))) return false;
      ids.add(vmsText(board.id));
      return true;
    }).map(function (board, index) {
      var stake = vmsText(board.stake);
      return {
        id: vmsText(board.id), name: vmsText(board.name),
        direction: vmsText(board.direction) || "双向",
        remark: vmsText(board.remark),
        stake: stake, stakeM: stake ? parsePatrolStakeM(stake) : parsePatrolStakeM(board.stakeM, true),
        stationName: vmsText(board.stationName),
        stationSuffix: vmsText(board.stationSuffix),
        customLabel: typeof board.customLabel === "string" ? vmsText(board.customLabel) : undefined,
        order: Number.isFinite(board.order) ? board.order : index,
        enabled: board.enabled !== false
      };
    });
    return {
      formCode: vmsText(config.formCode) || "GH-JK-3-001",
      reminderEnabled: config.reminderEnabled !== false && (config.reminderEnabled === true || Array.isArray(config.weekdays)),
      weekdays: Array.isArray(config.weekdays) ? Array.from(new Set(config.weekdays.filter(function (day) {
        return Number.isInteger(day) && day >= 0 && day <= 6;
      }))).sort() : [],
      shifts: Array.isArray(config.shifts) ? Array.from(new Set(config.shifts.map(normalizeVmsShift).filter(Boolean))) : [],
      phrases: cleanStringArray(Array.isArray(config.phrases) ? config.phrases : ["示例标语一", "示例标语二"]),
      boards: boards, updatedAt: vmsStamp(config.updatedAt)
    };
  }

  function vmsItemKey(boardId, shift) {
    return shift ? JSON.stringify([boardId, shift]) : boardId;
  }

  function normalizeVmsDay(raw, date) {
    var day = vmsObject(raw);
    var people = Object.fromEntries(Object.entries(vmsObject(day.lastPeopleByShift)).map(function (pair) {
      var entry = vmsObject(pair[1]);
      return [pair[0], {
        reporter: vmsText(entry.reporter), recorder: vmsText(entry.recorder), updatedAt: vmsStamp(entry.updatedAt)
      }];
    }));
    return {
      date: date,
      lastPeopleByShift: people,
      manualReminder: day.manualReminder === true,
      reminderUpdatedAt: vmsStamp(day.reminderUpdatedAt),
      docRecorder: vmsText(day.docRecorder),
      lastReporter: vmsText(day.lastReporter),
      lastRecorder: vmsText(day.lastRecorder),
      items: Object.fromEntries(Object.entries(vmsObject(day.items)).map(function (pair) {
        var item = vmsObject(pair[1]);
        var boardId = vmsText(item.boardId) || pair[0];
        var shift = normalizeVmsShift(item.shiftKey);
        return [vmsItemKey(boardId, shift), {
          boardId: boardId,
          location: vmsText(item.location), reportTime: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.reportTime) ? item.reportTime : "",
          content: vmsText(item.content), reporter: vmsText(item.reporter), recorder: vmsText(item.recorder),
          remark: vmsText(item.remark), shiftKey: shift, runId: vmsText(item.runId),
          updatedAt: vmsStamp(item.updatedAt), deleted: item.deleted === true
        }];
      })),
      updatedAt: vmsStamp(day.updatedAt)
    };
  }

  function isVmsScopePair(pair) {
    try {
      var keys = JSON.parse(pair[0]);
      return Array.isArray(keys) && keys.length === 3 && keys.every(function (key) { return typeof key === "string"; });
    } catch (_) {
      return false;
    }
  }

  function vmsScopedEntries(raw, isUnscoped) {
    var data = vmsObject(raw);
    var legacyKey = JSON.stringify(["", "", ""]);
    var entries = Object.entries(data).filter(function (pair) {
      return pair[0] !== legacyKey && isVmsScopePair(pair);
    });
    var legacy = data[legacyKey] || (isUnscoped(data) ? data : null);
    if (legacy) {
      var scope = vmsLegacyScope || (vmsLegacyScope = scopedConfigKey());
      if (!entries.some(function (pair) { return pair[0] === scope; })) entries.push([scope, legacy]);
    }
    return entries;
  }

  function vmsConfigEntries(raw) {
    return vmsScopedEntries(raw, function (data) {
      return ["boards", "weekdays", "shifts", "reminderEnabled", "phrases", "formCode"].some(function (key) {
        return Object.hasOwn(data, key);
      });
    });
  }

  function normalizeVmsConfigs(raw) {
    return Object.fromEntries(vmsConfigEntries(raw).map(function (pair) {
      return [pair[0], normalizeVmsConfig(pair[1])];
    }));
  }

  function normalizeVmsLogs(raw) {
    return Object.fromEntries(vmsScopedEntries(raw, function (data) {
      return Object.keys(data).some(vmsDate);
    }).map(function (pair) {
      return [pair[0], Object.fromEntries(Object.entries(vmsObject(pair[1])).filter(function (day) {
        return vmsDate(day[0]);
      }).map(function (day) { return [day[0], normalizeVmsDay(day[1], day[0])]; }))];
    }));
  }

  // 配置按作用域独立合并，台账逐日逐点位合并，撤销墓碑阻止旧副本恢复记录。
  function mergeVms(store, incoming) {
    Object.entries(normalizeVmsConfigs(incoming.vmsConfig)).forEach(function (pair) {
      var previous = store.vmsConfig[pair[0]];
      if (!previous || pair[1].updatedAt > previous.updatedAt) store.vmsConfig[pair[0]] = pair[1];
    });
    Object.entries(normalizeVmsLogs(incoming.vmsLogsByDate)).forEach(function (pair) {
      var days = store.vmsLogsByDate[pair[0]] || {};
      Object.entries(pair[1]).forEach(function (entry) {
        var next = entry[1], previous = days[entry[0]];
        if (!previous) { days[entry[0]] = next; return; }
        var items = new Map(Object.entries(previous.items));
        Object.entries(next.items).forEach(function (row) {
          var old = items.get(row[0]);
          if (!old || row[1].updatedAt > old.updatedAt ||
              (row[1].updatedAt === old.updatedAt && row[1].deleted)) items.set(row[0], row[1]);
        });
        var people = new Map(Object.entries(previous.lastPeopleByShift));
        Object.entries(next.lastPeopleByShift).forEach(function (pair) {
          var old = people.get(pair[0]);
          if (!old || pair[1].updatedAt > old.updatedAt) people.set(pair[0], pair[1]);
        });
        var reminder = next.reminderUpdatedAt > previous.reminderUpdatedAt ? next : previous;
        days[entry[0]] = Object.assign({}, next.updatedAt > previous.updatedAt ? next : previous, {
          items: Object.fromEntries(items), lastPeopleByShift: Object.fromEntries(people),
          manualReminder: reminder.manualReminder, reminderUpdatedAt: reminder.reminderUpdatedAt
        });
      });
      store.vmsLogsByDate[pair[0]] = days;
    });
  }

  function getVmsConfig() {
    var key = scopedConfigKey();
    return readStoreSection("vmsConfig", key, function (raw) {
      var config = vmsConfigEntries(raw).find(function (pair) { return pair[0] === key; });
      return normalizeVmsConfig(config && config[1]);
    });
  }

  function saveVmsPhrase(text, previous) {
    var phrase = vmsText(text);
    if (!phrase) return false;
    var phrases = getVmsConfig().phrases;
    var index = phrases.indexOf(vmsText(previous));
    if (index < 0) phrases.push(phrase);
    else phrases[index] = phrase;
    return saveVmsConfig({ phrases: phrases });
  }

  function deleteVmsPhrase(text) {
    return saveVmsConfig({ phrases: getVmsConfig().phrases.filter(function (phrase) { return phrase !== vmsText(text); }) });
  }

  function getVmsDay(date, shiftKey) {
    if (!vmsDate(date)) return null;
    var key = scopedConfigKey();
    var shift = normalizeVmsShift(shiftKey);
    return readStoreSection("vmsLogsByDate", JSON.stringify([key, date, shift]), function (raw) {
      var scoped = vmsScopedEntries(raw, function (data) { return Object.keys(data).some(vmsDate); });
      var pair = scoped.find(function (entry) { return entry[0] === key; });
      var day = normalizeVmsDay(pair && vmsObject(pair[1])[date], date);
      var items = new Map();
      // 无班次查询为日台账，每个点位取当天最新的有效登记。
      Object.values(day.items).forEach(function (item) {
        var dayTombstone = Object.hasOwn(day.items, item.boardId) && day.items[item.boardId];
        if (item.deleted || (shift && item.shiftKey !== shift) ||
            (dayTombstone && dayTombstone.deleted && dayTombstone.updatedAt >= item.updatedAt)) return;
        var previous = items.get(item.boardId);
        if (!previous || item.updatedAt >= previous.updatedAt) items.set(item.boardId, item);
      });
      day.items = Object.fromEntries(items);
      return day;
    });
  }

  function saveVmsStore(store) {
    return Boolean(saveRawStore(store, {
      requireWrite: true, skipLegacyLists: true,
      onStorageUnavailable: function (normalized) {
        vmsMemoryStore = { vmsConfig: normalized.vmsConfig, vmsLogsByDate: normalized.vmsLogsByDate };
        App.UI?.showToast?.("本机存储不可用，情报板改动仅在本次会话保留", "warning", { key: "vms-memory" });
      }
    }));
  }

  function saveVmsConfig(patch) {
    if (App.Storage && App.Storage.isMainDataProtected && App.Storage.isMainDataProtected()) return false;
    var key = scopedConfigKey();
    var store = loadRawStore();
    var base = normalizeVmsConfig(store.vmsConfig[key]);
    store.vmsConfig[key] = normalizeVmsConfig(Object.assign({}, base, patch, {
      updatedAt: Math.max(Date.now(), base.updatedAt + 1)
    }));
    if (!saveVmsStore(store)) return false;
    App.Modules?.["vms-inspection"]?.refreshShiftReminder?.();
    return true;
  }

  function saveVmsBoard(board) {
    if (!board || !vmsText(board.name) || (vmsText(board.stake) && parsePatrolStakeM(board.stake) === null)) return false;
    var config = getVmsConfig();
    var id = vmsText(board.id) || App.Utils.generateId("vms");
    var index = config.boards.findIndex(function (item) { return item.id === id; });
    var lastOrder = config.boards.reduce(function (last, item) { return Math.max(last, item.order); }, -1);
    var next = Object.assign({ order: lastOrder + 1 }, config.boards[index], board, { id: id });
    if (index < 0) config.boards.push(next);
    else config.boards[index] = next;
    return saveVmsConfig({ boards: config.boards });
  }

  function deleteVmsBoard(id) {
    var config = getVmsConfig();
    return saveVmsConfig({ boards: config.boards.filter(function (board) { return board.id !== id; }) });
  }

  function updateVmsDay(date, update) {
    if (!vmsDate(date) || (App.Storage && App.Storage.isMainDataProtected && App.Storage.isMainDataProtected())) return false;
    var key = scopedConfigKey(), store = loadRawStore();
    var days = store.vmsLogsByDate[key] || {};
    var day = normalizeVmsDay(days[date], date);
    day.updatedAt = Math.max(Date.now(), day.updatedAt + 1);
    days[date] = normalizeVmsDay(update(day), date);
    store.vmsLogsByDate[key] = days;
    return saveVmsStore(store);
  }

  function saveVmsDay(date, fields) {
    var patch = vmsObject(fields);
    return updateVmsDay(date, function (day) {
      ["docRecorder", "lastReporter", "lastRecorder"].forEach(function (key) {
        if (Object.hasOwn(patch, key)) day[key] = vmsText(patch[key]);
      });
      return day;
    });
  }

  function finishVmsItemWrite(saved, date) {
    if (!saved) return false;
    var vms = App.Modules && App.Modules["vms-inspection"];
    if (vms && vms.refreshShiftReminder) vms.refreshShiftReminder();
    if (!vmsMemoryStore && vms && vms.syncRoutineAfterVmsWrite && !vms.syncRoutineAfterVmsWrite(date) && App.UI) {
      App.UI.showToast("情报板记录已保存，固定工作联动保存失败", "warning");
    }
    return true;
  }

  function saveVmsItem(date, boardId, item) {
    if (!vmsText(boardId) || !item || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.reportTime || "")) return false;
    var saved = updateVmsDay(date, function (day) {
      day.items = Object.assign(Object.create(null), day.items);
      var shift = normalizeVmsShift(item.shiftKey);
      var key = vmsItemKey(boardId, shift);
      var previous = day.items[key];
      day.updatedAt = Math.max(day.updatedAt, previous ? previous.updatedAt + 1 : 0);
      day.items[key] = Object.assign({}, previous, item, {
        boardId: boardId, shiftKey: shift, updatedAt: day.updatedAt, deleted: false
      });
      day.lastReporter = vmsText(item.reporter) || day.lastReporter;
      day.lastRecorder = vmsText(item.recorder) || day.lastRecorder;
      if (shift) {
        var people = new Map(Object.entries(day.lastPeopleByShift));
        var last = people.get(shift) || {};
        people.set(shift, {
          reporter: vmsText(item.reporter) || last.reporter || "",
          recorder: vmsText(item.recorder) || last.recorder || "",
          updatedAt: day.updatedAt
        });
        day.lastPeopleByShift = Object.fromEntries(people);
      }
      return day;
    });
    return finishVmsItemWrite(saved, date);
  }

  function revokeVmsItem(date, boardId, shiftKey) {
    if (!vmsText(boardId)) return false;
    var saved = updateVmsDay(date, function (day) {
      day.items = Object.assign(Object.create(null), day.items);
      var shift = normalizeVmsShift(shiftKey);
      var key = vmsItemKey(boardId, shift);
      var previous = day.items[key];
      day.updatedAt = Math.max(day.updatedAt, previous ? previous.updatedAt + 1 : 0);
      day.items[key] = { boardId: boardId, shiftKey: shift, updatedAt: day.updatedAt, deleted: true };
      return day;
    });
    return finishVmsItemWrite(saved, date);
  }

  function loadRawStore() {
    var base = cloneStoreValue(readStoreSnapshot().data);
    var lists = base.lists && typeof base.lists === "object" && !Array.isArray(base.lists) ? base.lists : {};
    var seededTpls = ensureBuiltinTemplates(base.reportTemplates);
    var migratedTpls = migrateLegacyTemplatesOnce(seededTpls);
    var rf = _rf();
    var tagDefs = rf ? rf.ensureBuiltinRoadTags(base.roadTagDefs) : (Array.isArray(base.roadTagDefs) ? base.roadTagDefs : []);
    var zones = Array.isArray(base.roadFeatureZones)
      ? (rf ? base.roadFeatureZones.map(rf.normalizeRoadZone).filter(Boolean) : base.roadFeatureZones)
      : [];
    var geo = App.GeoUtils || null;
    var anchors = Array.isArray(base.stakeAnchors)
      ? (geo ? base.stakeAnchors.map(geo.normalizeStakeAnchor).filter(Boolean) : base.stakeAnchors)
      : [];
    var dClaims = Array.isArray(base.driverClaims)
      ? base.driverClaims.map(normalizeDriverClaimBasic).filter(Boolean)
      : [];
    var prTemplates = Array.isArray(base.patrolRouteTemplates)
      ? base.patrolRouteTemplates.map(normalizePatrolRouteTemplate).filter(Boolean)
      : [];
    var prRuns = Array.isArray(base.patrolRouteRuns)
      ? base.patrolRouteRuns.map(normalizePatrolRouteRun).filter(Boolean)
      : [];
    var liveSt = normalizeSquadLiveStatus(base.squadLiveStatus);
    var liveMap = normalizeSquadLiveStatusesMap(base.squadLiveStatuses, liveSt);
    var tgRules = ensureBuiltinTollGateRules(base.tollGateRules);
    return {
      version: 1,
      updatedAt: Number(base.updatedAt) || 0,
      lists: lists,
      tables: normalizeUserTables(base.tables),
      reportTemplates: migratedTpls,
      dutyQuickSettings: mergeDutyQuickSettings(base.dutyQuickSettings),
      roadTagDefs: tagDefs,
      roadFeatureZones: zones,
      stakeAnchors: anchors,
      driverClaims: dClaims,
      patrolRouteTemplates: prTemplates,
      patrolRouteRuns: prRuns,
      squadLiveStatus: liveSt,
      squadLiveStatuses: liveMap,
      tollGateRules: tgRules,
      patrolStationParams: normalizeStationParamsList(base.patrolStationParams),
      patrolDurationDefaults: normalizePatrolDurationDefaults(base.patrolDurationDefaults),
      segmentTasks: normalizeSegmentTasksList(base.segmentTasks),
      mobileSquadConfig: normalizeMobileSquadConfigs(base.mobileSquadConfig),
      vmsConfig: normalizeVmsConfigs(base.vmsConfig),
      vmsLogsByDate: normalizeVmsLogs(base.vmsLogsByDate)
    };
  }

  function saveRawStore(store, opts) {
    invalidateStoreReadCache();
    var rf = _rf();
    var geo = App.GeoUtils || null;
    var normalized = {
      version: 1,
      updatedAt: Date.now(),
      lists: {},
      tables: normalizeUserTables(store && store.tables),
      reportTemplates: migrateLegacyTemplatesOnce(ensureBuiltinTemplates(store && store.reportTemplates)),
      dutyQuickSettings: mergeDutyQuickSettings(store && store.dutyQuickSettings),
      roadTagDefs: rf ? rf.ensureBuiltinRoadTags(store && store.roadTagDefs) : (Array.isArray(store && store.roadTagDefs) ? store.roadTagDefs : []),
      roadFeatureZones: Array.isArray(store && store.roadFeatureZones)
        ? (rf ? store.roadFeatureZones.map(rf.normalizeRoadZone).filter(Boolean) : store.roadFeatureZones)
        : [],
      stakeAnchors: Array.isArray(store && store.stakeAnchors)
        ? (geo ? store.stakeAnchors.map(geo.normalizeStakeAnchor).filter(Boolean) : store.stakeAnchors)
        : [],
      driverClaims: Array.isArray(store && store.driverClaims)
        ? store.driverClaims.map(normalizeDriverClaimBasic).filter(Boolean)
        : [],
      patrolRouteTemplates: Array.isArray(store && store.patrolRouteTemplates)
        ? store.patrolRouteTemplates.map(normalizePatrolRouteTemplate).filter(Boolean)
        : [],
      patrolRouteRuns: Array.isArray(store && store.patrolRouteRuns)
        ? store.patrolRouteRuns.map(normalizePatrolRouteRun).filter(Boolean)
        : [],
      squadLiveStatus: normalizeSquadLiveStatus(store && store.squadLiveStatus),
      squadLiveStatuses: normalizeSquadLiveStatusesMap(store && store.squadLiveStatuses, store && store.squadLiveStatus),
      tollGateRules: ensureBuiltinTollGateRules(store && store.tollGateRules),
      patrolStationParams: normalizeStationParamsList(store && store.patrolStationParams),
      patrolDurationDefaults: normalizePatrolDurationDefaults(store && store.patrolDurationDefaults),
      segmentTasks: normalizeSegmentTasksList(store && store.segmentTasks),
      mobileSquadConfig: normalizeMobileSquadConfigs(store && store.mobileSquadConfig),
      vmsConfig: normalizeVmsConfigs(store && store.vmsConfig),
      vmsLogsByDate: normalizeVmsLogs(store && store.vmsLogsByDate)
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
        vmsMemoryStore = null;
        // 先存下迁入的新库，再标记旧模板已迁移。
        try {
          if (global.localStorage.getItem(LEGACY_TPL_MIGRATED_KEY) !== "1") {
            global.localStorage.setItem(LEGACY_TPL_MIGRATED_KEY, "1");
          }
        } catch (_) {}
      } else if (opts && opts.onStorageUnavailable) {
        opts.onStorageUnavailable(normalized);
        return normalized;
      } else if (opts && opts.requireWrite) {
        return null;
      }
    } catch (error) {
      if (opts && opts.onStorageUnavailable && ["SecurityError", "QuotaExceededError"].includes(error.name)) {
        opts.onStorageUnavailable(normalized);
        return normalized;
      }
      if (opts && opts.requireWrite) return null;
    }

    // 同步旧版独立标签键，确保双向 100% 兼容
    if (!(opts && opts.skipLegacyLists) && Array.isArray(normalized.lists.issueQuickTags)) {
      if (typeof App.setQuickTags === "function") {
        App.setQuickTags(normalized.lists.issueQuickTags.slice());
      } else if (App.Storage && typeof App.Storage.saveQuickTags === "function") {
        App.Storage.saveQuickTags(normalized.lists.issueQuickTags.slice());
      }
    }
    if (!(opts && opts.skipLegacyLists) && Array.isArray(normalized.lists.compQuickTags) && App.Storage && typeof App.Storage.saveCompQuickTags === "function") {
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

  function getReportTemplates(opts) {
    var o = opts || {};
    var store = loadRawStore();
    return store.reportTemplates.filter(function (t) {
      if (!t || t.deleted) return false;
      if (o.enabledOnly && t.enabled === false) return false;
      if (o.sendType && t.sendType !== o.sendType) return false;
      return true;
    }).sort(function (a, b) {
      return (a.sortOrder || 0) - (b.sortOrder || 0);
    });
  }

  function saveReportTemplate(tplObj) {
    var store = loadRawStore();
    var list = store.reportTemplates.slice();
    var incoming = tplObj && typeof tplObj === "object" ? tplObj : {};
    var idx = incoming.id ? list.findIndex(function (x) { return x && x.id === incoming.id; }) : -1;
    var now = Date.now();
    if (idx !== -1) {
      var prev = list[idx];
      list[idx] = Object.assign({}, prev, {
        name: String(incoming.name !== undefined ? incoming.name : prev.name).trim().slice(0, 40) || prev.name,
        sendType: String(incoming.sendType || prev.sendType).trim(),
        content: String(incoming.content !== undefined ? incoming.content : prev.content).trim().slice(0, 600),
        enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : prev.enabled,
        userModified: prev.isBuiltin ? true : true,
        updatedAt: now
      });
    } else {
      var maxOrder = list.reduce(function (m, t) { return Math.max(m, Number(t.sortOrder) || 0); }, 0);
      list.push({
        id: String(incoming.id || ("tpl_u_" + now + "_" + Math.floor(Math.random() * 1000))),
        builtinKey: "",
        isBuiltin: false,
        userModified: true,
        sendType: String(incoming.sendType || "obstacle").trim(),
        name: String(incoming.name || "自定义话术").trim().slice(0, 40),
        content: String(incoming.content || "").trim().slice(0, 600),
        enabled: true,
        deleted: false,
        sortOrder: maxOrder + 10,
        updatedAt: now
      });
    }
    store.reportTemplates = list;
    saveRawStore(store);
    return store.reportTemplates;
  }

  function deleteReportTemplate(id) {
    var store = loadRawStore();
    var target = store.reportTemplates.find(function (t) { return t && t.id === id; });
    if (!target || target.isBuiltin) return false;
    target.deleted = true;
    target.updatedAt = Date.now();
    saveRawStore(store);
    return true;
  }

  function restoreBuiltinTemplate(id) {
    var store = loadRawStore();
    var target = store.reportTemplates.find(function (t) { return t && t.id === id; });
    if (!target || !target.builtinKey) return false;
    var seed = BUILTIN_REPORT_TEMPLATES.find(function (b) { return b.builtinKey === target.builtinKey; });
    if (!seed) return false;
    target.name = seed.name;
    target.content = seed.content;
    target.enabled = true;
    target.userModified = false;
    target.updatedAt = Date.now();
    saveRawStore(store);
    return true;
  }

  function moveReportTemplate(id, dir) {
    var store = loadRawStore();
    var active = store.reportTemplates.filter(function (t) { return t && !t.deleted; })
      .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    var idx = active.findIndex(function (t) { return t.id === id; });
    var swapIdx = idx + (dir < 0 ? -1 : 1);
    if (idx === -1 || swapIdx < 0 || swapIdx >= active.length) return false;
    var tmpOrder = active[idx].sortOrder;
    active[idx].sortOrder = active[swapIdx].sortOrder;
    active[swapIdx].sortOrder = tmpOrder;
    active[idx].updatedAt = Date.now();
    active[swapIdx].updatedAt = Date.now();
    saveRawStore(store);
    return true;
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
      tables: store.tables,
      reportTemplates: store.reportTemplates,
      dutyQuickSettings: store.dutyQuickSettings,
      roadTagDefs: store.roadTagDefs || [],
      roadFeatureZones: store.roadFeatureZones || [],
      stakeAnchors: store.stakeAnchors || [],
      driverClaims: store.driverClaims || [],
      patrolRouteTemplates: store.patrolRouteTemplates || [],
      patrolRouteRuns: store.patrolRouteRuns || [],
      squadLiveStatus: store.squadLiveStatus || null,
      squadLiveStatuses: store.squadLiveStatuses || {},
      tollGateRules: store.tollGateRules || [],
      patrolStationParams: store.patrolStationParams,
      patrolDurationDefaults: store.patrolDurationDefaults,
      segmentTasks: store.segmentTasks,
      mobileSquadConfig: store.mobileSquadConfig,
      vmsConfig: store.vmsConfig,
      vmsLogsByDate: store.vmsLogsByDate
    };
  }

  function mergePayload(incoming, mode) {
    if (!incoming || typeof incoming !== "object") return loadRawStore();
    if (mode === "overwrite") {
      return saveRawStore({
        lists: incoming.lists || {},
        tables: incoming.tables || [],
        reportTemplates: incoming.reportTemplates || [],
        dutyQuickSettings: incoming.dutyQuickSettings || [],
        roadTagDefs: incoming.roadTagDefs || [],
        roadFeatureZones: incoming.roadFeatureZones || [],
        stakeAnchors: incoming.stakeAnchors || [],
        driverClaims: incoming.driverClaims || [],
        patrolRouteTemplates: incoming.patrolRouteTemplates || [],
        patrolRouteRuns: incoming.patrolRouteRuns || [],
        squadLiveStatus: incoming.squadLiveStatus || null,
        squadLiveStatuses: incoming.squadLiveStatuses || {},
        tollGateRules: incoming.tollGateRules || [],
        patrolStationParams: incoming.patrolStationParams ?? readStoreSection("patrolStationParams", null, normalizeStationParamsList),
        patrolDurationDefaults: incoming.patrolDurationDefaults ?? readStoreSection("patrolDurationDefaults", null, normalizePatrolDurationDefaults),
        segmentTasks: incoming.segmentTasks ?? readStoreSection("segmentTasks", null, normalizeSegmentTasksList),
        mobileSquadConfig: incoming.mobileSquadConfig ?? readStoreSection("mobileSquadConfig", null, normalizeMobileSquadConfigs),
        vmsConfig: incoming.vmsConfig ?? readStoreSection("vmsConfig", null, normalizeVmsConfigs),
        vmsLogsByDate: incoming.vmsLogsByDate ?? readStoreSection("vmsLogsByDate", null, normalizeVmsLogs)
      }, { silent: true });
    }
    var local = loadRawStore();
    mergeVms(local, incoming);
    local.patrolStationParams = mergePatrolLibrary(local.patrolStationParams, normalizeStationParamsList(incoming.patrolStationParams));
    local.patrolDurationDefaults = mergePatrolLibrary(local.patrolDurationDefaults, normalizePatrolDurationDefaults(incoming.patrolDurationDefaults));
    local.segmentTasks = mergePatrolLibrary(local.segmentTasks, normalizeSegmentTasksList(incoming.segmentTasks));
    Object.entries(normalizeMobileSquadConfigs(incoming.mobileSquadConfig)).forEach(function ([key, config]) {
      var existing = local.mobileSquadConfig[key];
      if (!existing || config.updatedAt > existing.updatedAt) {
        if (existing && !Object.prototype.hasOwnProperty.call(incoming.mobileSquadConfig[key], "stationReportTemplate")) {
          config.stationReportTemplate = existing.stationReportTemplate;
        }
        local.mobileSquadConfig[key] = config;
      }
    });
    local.dutyQuickSettings = mergeDutyQuickSettings(local.dutyQuickSettings, incoming.dutyQuickSettings);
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
    // 增量合并发报话术模板（固定 id 防重 + updatedAt 胜出 + deleted 墓碑 + 严禁覆盖 userModified）
    if (Array.isArray(incoming.reportTemplates)) {
      var tplMap = {};
      local.reportTemplates.forEach(function (t) { tplMap[t.id] = t; });
      incoming.reportTemplates.forEach(function (rawT, idx) {
        var incT = normalizeReportTemplate(rawT, idx);
        if (!incT) return;
        var ex = tplMap[incT.id];
        if (!ex) {
          local.reportTemplates.push(incT);
          tplMap[incT.id] = incT;
        } else {
          var exTs = Number(ex.updatedAt) || 0;
          var inTs = Number(incT.updatedAt) || 0;
          if (ex.isBuiltin && ex.userModified && !incT.userModified) return;
          if (inTs > exTs) {
            tplMap[incT.id] = Object.assign(ex, incT);
          }
        }
      });
    }
    // 增量合并路段特征标签字典（固定 ID + updatedAt 胜出 + 严禁覆盖用户修改内置项）
    var rfMerge = _rf();
    if (Array.isArray(incoming.roadTagDefs)) {
      var tagMap = {};
      (local.roadTagDefs || []).forEach(function (t) { if (t && t.id) tagMap[t.id] = t; });
      incoming.roadTagDefs.forEach(function (rawTag, idx) {
        var incTag = rfMerge ? rfMerge.normalizeRoadTag(rawTag, idx) : rawTag;
        if (!incTag || !incTag.id) return;
        var exTag = tagMap[incTag.id];
        if (!exTag) {
          local.roadTagDefs.push(incTag);
          tagMap[incTag.id] = incTag;
        } else {
          if (exTag.isBuiltin && exTag.userModified && !incTag.userModified) return;
          if ((Number(incTag.updatedAt) || 0) > (Number(exTag.updatedAt) || 0)) {
            tagMap[incTag.id] = Object.assign(exTag, incTag);
          }
        }
      });
    }
    // 增量合并路段特征区间（id + updatedAt + deleted 墓碑合并，隔离业务统计）
    if (Array.isArray(incoming.roadFeatureZones)) {
      var zMap = {};
      (local.roadFeatureZones || []).forEach(function (z) { if (z && z.id) zMap[z.id] = z; });
      incoming.roadFeatureZones.forEach(function (rawZ, idx) {
        var incZ = rfMerge ? rfMerge.normalizeRoadZone(rawZ, idx) : rawZ;
        if (!incZ || !incZ.id) return;
        var exZ = zMap[incZ.id];
        if (!exZ) {
          local.roadFeatureZones.push(incZ);
          zMap[incZ.id] = incZ;
        } else if ((Number(incZ.updatedAt) || 0) > (Number(exZ.updatedAt) || 0)) {
          zMap[incZ.id] = Object.assign(exZ, incZ);
        }
      });
    }
    // 增量合并 stakeAnchors（WGS-84 锚点，id + updatedAt + deleted 墓碑合并）
    var geoMerge = App.GeoUtils || null;
    if (Array.isArray(incoming.stakeAnchors)) {
      var aMap = {};
      (local.stakeAnchors || []).forEach(function (a) { if (a && a.id) aMap[a.id] = a; });
      incoming.stakeAnchors.forEach(function (rawA, idx) {
        var incA = geoMerge ? geoMerge.normalizeStakeAnchor(rawA, idx) : rawA;
        if (!incA || !incA.id) return;
        var exA = aMap[incA.id];
        if (!exA) {
          local.stakeAnchors.push(incA);
          aMap[incA.id] = incA;
        } else if ((Number(incA.updatedAt) || 0) > (Number(exA.updatedAt) || 0)) {
          aMap[incA.id] = Object.assign(exA, incA);
        }
      });
    }
    // 增量合并司机涉赔跟进（id + updatedAt + deleted 墓碑合并，不计入 getSummaryStats）
    if (Array.isArray(incoming.driverClaims)) {
      var dcMap = {};
      (local.driverClaims || []).forEach(function (c) { if (c && c.id) dcMap[c.id] = c; });
      incoming.driverClaims.forEach(function (rawC) {
        var incC = normalizeDriverClaimBasic(rawC);
        if (!incC || !incC.id) return;
        var exC = dcMap[incC.id];
        if (!exC) {
          local.driverClaims.push(incC);
          dcMap[incC.id] = incC;
        } else if ((Number(incC.updatedAt) || 0) > (Number(exC.updatedAt) || 0)) {
          dcMap[incC.id] = Object.assign(exC, incC);
        }
      });
    }
    // 增量合并巡查路线模板（id + updatedAt + deleted 墓碑合并，不计入 getSummaryStats）
    if (Array.isArray(incoming.patrolRouteTemplates)) {
      var prtMap = {};
      (local.patrolRouteTemplates || []).forEach(function (t) { if (t && t.id) prtMap[t.id] = t; });
      incoming.patrolRouteTemplates.forEach(function (rawT) {
        var incT = normalizePatrolRouteTemplate(rawT);
        if (!incT || !incT.id) return;
        var exT = prtMap[incT.id];
        if (!exT) {
          local.patrolRouteTemplates.push(incT);
          prtMap[incT.id] = incT;
        } else if ((Number(incT.updatedAt) || 0) > (Number(exT.updatedAt) || 0)) {
          prtMap[incT.id] = Object.assign(exT, incT);
        }
      });
    }
    // 增量合并巡查趟次记录（id + updatedAt + deleted 墓碑合并，不计入 getSummaryStats）
    if (Array.isArray(incoming.patrolRouteRuns)) {
      var prrMap = {};
      (local.patrolRouteRuns || []).forEach(function (r) { if (r && r.id) prrMap[r.id] = r; });
      incoming.patrolRouteRuns.forEach(function (rawR) {
        var incR = normalizePatrolRouteRun(rawR);
        if (!incR || !incR.id) return;
        var exR = prrMap[incR.id];
        if (!exR) {
          local.patrolRouteRuns.push(incR);
          prrMap[incR.id] = incR;
        } else {
          // 旧客户端上传同一趟次时可能省略班次归属，仍保留已知的关联。
          ["shiftId", "orgId", "projectId"].forEach(function (key) {
            if (!incR[key]) incR[key] = exR[key];
            if (!exR[key]) exR[key] = incR[key];
          });
          var segmentTaskProgress = mergeSegmentTaskProgress(exR.segmentTaskProgress, incR.segmentTaskProgress);
          if ((Number(incR.updatedAt) || 0) > (Number(exR.updatedAt) || 0)) {
            prrMap[incR.id] = Object.assign(exR, incR);
          }
          exR.segmentTaskProgress = segmentTaskProgress;
        }
      });
    }
    // 增量合并班组最新节点状态（支持按 slotKey 的 squadLiveStatuses 逐槽 LWW 合并 + 兼容旧单值 squadLiveStatus）
    local.squadLiveStatuses = mergeSquadLiveStatusesMap(local.squadLiveStatuses, incoming.squadLiveStatuses, incoming.squadLiveStatus);
    if (incoming.squadLiveStatus) {
      var incLive = normalizeSquadLiveStatus(incoming.squadLiveStatus);
      var exLive = normalizeSquadLiveStatus(local.squadLiveStatus);
      if (incLive && (!exLive || (Date.parse(incLive.updatedAt) || 0) > (Date.parse(exLive.updatedAt) || 0))) {
        local.squadLiveStatus = incLive;
      }
    }
    // 增量合并收费站与调头位自定义规则（id + updatedAt + deleted 墓碑合并，不计入 getSummaryStats）
    if (Array.isArray(incoming.tollGateRules)) {
      var tgrMap = {};
      (local.tollGateRules || []).forEach(function (r) { if (r && r.id) tgrMap[r.id] = r; });
      incoming.tollGateRules.forEach(function (rawR, idx) {
        var incR = normalizeTollGateRule(rawR, idx);
        if (!incR || !incR.id) return;
        var exR = tgrMap[incR.id];
        if (!exR) {
          local.tollGateRules.push(incR);
          tgrMap[incR.id] = incR;
        } else if ((Number(incR.updatedAt) || 0) > (Number(exR.updatedAt) || 0)) {
          tgrMap[incR.id] = Object.assign(exR, incR);
        }
      });
    }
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
    body.className = "section-stack custom-db-modal-body";

    var intro = document.createElement("div");
    intro.className = "card-note";
    intro.style.margin = "0";
    intro.textContent =
      "集中管理全站 19 类动态业务标签与自建速查资料表。修改后立即在对应录入弹窗、筛选条、粘贴识别中实时生效，并随云同步与备份流转。";
    body.appendChild(intro);
    var laneManagerBtn = document.createElement("button");
    laneManagerBtn.type = "button"; laneManagerBtn.className = "btn btn-sm btn-outline";
    laneManagerBtn.textContent = "管理车道词库";
    laneManagerBtn.addEventListener("click", function () {
      openDutyLaneManager(App.ProjectConfig && App.ProjectConfig.getScopeFilter(), markMutated);
    });
    body.appendChild(laneManagerBtn);
    var positionManagerBtn = document.createElement("button");
    positionManagerBtn.type = "button";
    positionManagerBtn.className = "btn btn-sm btn-outline";
    positionManagerBtn.textContent = "管理位置词库";
    positionManagerBtn.addEventListener("click", function () {
      openDutyWordManager("positions", App.ProjectConfig && App.ProjectConfig.getScopeFilter(), markMutated);
    });
    body.appendChild(positionManagerBtn);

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
    groupRow.className = "chip-scroll-x custom-db-group-tabs";
    body.appendChild(groupRow);

    var contentWrap = document.createElement("div");
    contentWrap.className = "section-stack custom-db-content-scroll";
    body.appendChild(contentWrap);

    function renderGroupTabs() {
      groupRow.textContent = "";
      var activeBtn = null;
      GROUPS.forEach(function (g) {
        var count = g.key === "tables"
          ? getTables().length
          : g.key === "templates"
            ? getReportTemplates().length
            : SCHEMA.filter(function (s) { return s.group === g.key; }).length;
        var b = document.createElement("button");
        b.type = "button";
        var isAct = !searchKw && activeGroup === g.key;
        b.className = "chip-btn" + (isAct ? " is-active" : "");
        b.textContent = g.key === "mobile-squad" ? g.label : g.label + " (" + count + ")";
        b.addEventListener("click", function () {
          activeGroup = g.key;
          searchKw = "";
          searchIn.value = "";
          renderGroupTabs();
          renderContent();
        });
        if (isAct) activeBtn = b;
        groupRow.appendChild(b);
      });
      if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
        try {
          activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
        } catch (_) {}
      }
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
      lblIn.placeholder = "如：某某省某某市某某路1号 / 某某村委张三";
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
      var mobile = App.Modules && App.Modules["mobile-squad"];
      var mobileHit = mobile && (activeGroup === "mobile-squad" && !kw ||
        kw && ["机动班模板与人员", "日常机动描述模板", "节假日保畅描述模板", "驻点报备发群模板", "机动班常用人员"].some(function (label) {
          return label.indexOf(kw) !== -1;
        }));
      if (mobileHit) {
        mobile.appendSettings(contentWrap, markMutated);
        if (!kw) return;
      }
      if (!kw && activeGroup === "compensation") {
        var compHint = document.createElement("div");
        compHint.className = "card-note";
        compHint.style.cssText = "margin:0;padding:8px 10px;border-radius:8px;background:var(--bg-soft, rgba(148,163,184,0.12));font-size:12px;";
        compHint.textContent = "案件勘验笔录模板请在「赔补偿 → 管理模板」中维护";
        contentWrap.appendChild(compHint);
      }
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
        if (matchedSchemas.length === 0 && !hasTblHit && !mobileHit) {
          contentWrap.appendChild(App.UI.createEmptyState("未找到匹配的标签或资料", "请尝试更换关键词，或切换上方分类直接添加。"));
        }
        return;
      }

    function renderReportTemplatesSection() {
      // 勘验笔录模板（默认折叠收起，直接读写 App.Storage.loadSquadSettings 唯一数据源）
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var sqCfg = App.Storage.loadSquadSettings() || {};
        var defRec = App.Storage.DEFAULT_RECORD_TEMPLATES || {
          onSite: "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆{车辆位置}，{伤亡车损}，经与当事人现场勘查，损坏路产如下：{损坏清单}。",
          offSite: "当事人{姓名}于{事发时间}驾驶{车牌}{车型}行至{高速名称}{方向}{桩号}，因{事故原因}发生交通事故导致损坏公路路产，事故发生后车辆自行离开现场，{伤亡车损}，经现场勘查，损坏路产如下：{损坏清单}。",
          defaultDamageDesc: "现场无人员伤亡，车辆一般损坏"
        };
        var curRec = sqCfg.recordTemplates || defRec;
        var recDet = document.createElement("details");
        recDet.className = "card";
        var recSum = document.createElement("summary");
        recSum.style.cssText = "cursor:pointer;font-size:14px;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:8px;";
        recSum.textContent = "勘验笔录模板 · " + (sqCfg.highwayName || "二广高速公路(G55)") + "（2套）";
        recDet.appendChild(recSum);

        var recBody = document.createElement("div");
        recBody.className = "section-stack";
        recBody.style.marginTop = "10px";

        var hwIn = document.createElement("input");
        hwIn.type = "text"; hwIn.className = "form-control";
        hwIn.value = sqCfg.highwayName || "二广高速公路(G55)";
        var dmgIn = document.createElement("input");
        dmgIn.type = "text"; dmgIn.className = "form-control";
        dmgIn.value = curRec.defaultDamageDesc || defRec.defaultDamageDesc;
        var onTa = document.createElement("textarea");
        onTa.className = "form-control"; onTa.rows = 3;
        onTa.value = curRec.onSite || defRec.onSite;
        var offTa = document.createElement("textarea");
        offTa.className = "form-control"; offTa.rows = 3;
        offTa.value = curRec.offSite || defRec.offSite;

        var recOps = document.createElement("div");
        recOps.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
        var saveRecBtn = document.createElement("button");
        saveRecBtn.type = "button"; saveRecBtn.className = "btn btn-sm btn-primary"; saveRecBtn.textContent = "保存笔录模板";
        saveRecBtn.addEventListener("click", function () {
          var latest = App.Storage.loadSquadSettings() || {};
          latest.highwayName = hwIn.value.trim() || "二广高速公路(G55)";
          latest.recordTemplates = {
            onSite: onTa.value.trim() || defRec.onSite,
            offSite: offTa.value.trim() || defRec.offSite,
            defaultDamageDesc: dmgIn.value.trim() || defRec.defaultDamageDesc
          };
          App.Storage.saveSquadSettings(latest);
          recSum.textContent = "勘验笔录模板 · " + latest.highwayName + "（2套）";
          App.UI.showToast("已保存勘验笔录模板", "success");
        });
        var resetRecBtn = document.createElement("button");
        resetRecBtn.type = "button"; resetRecBtn.className = "btn btn-sm btn-outline"; resetRecBtn.textContent = "恢复默认模板";
        resetRecBtn.addEventListener("click", function () {
          hwIn.value = "二广高速公路(G55)";
          dmgIn.value = defRec.defaultDamageDesc;
          onTa.value = defRec.onSite;
          offTa.value = defRec.offSite;
          App.UI.showToast("已重置为默认模板（点击保存生效）", "info");
        });
        recOps.appendChild(saveRecBtn);
        recOps.appendChild(resetRecBtn);

        recBody.appendChild(App.UI.createFormGroup("高速名称（{高速名称}）", hwIn));
        recBody.appendChild(App.UI.createFormGroup("默认伤亡车损（{伤亡车损}）", dmgIn));
        recBody.appendChild(App.UI.createFormGroup("车辆在现场模板", onTa));
        recBody.appendChild(App.UI.createFormGroup("车辆不在现场模板", offTa));
        recBody.appendChild(recOps);
        recDet.appendChild(recBody);
        contentWrap.appendChild(recDet);
      }

      var editingId = "";
      var editorCard = document.createElement("div");
      editorCard.className = "card";
      var eTitle = document.createElement("h3");
      eTitle.className = "card-title";
      eTitle.style.marginBottom = "8px";
      eTitle.textContent = "描述库 · 事件处理与群发描述模板（独立集合 · 不计入业务统计）";
      editorCard.appendChild(eTitle);

      var typeSel = document.createElement("select");
      typeSel.className = "form-control";
      Object.keys(REPORT_TYPE_LABELS).forEach(function (k) {
        var opt = document.createElement("option");
        opt.value = k;
        opt.textContent = REPORT_TYPE_LABELS[k];
        typeSel.appendChild(opt);
      });
      var nameIn = document.createElement("input");
      nameIn.type = "text";
      nameIn.className = "form-control";
      nameIn.placeholder = "模板名称（如：清障 · 通知养护）";
      var bodyTa = document.createElement("textarea");
      bodyTa.className = "form-control";
      bodyTa.rows = 3;
      bodyTa.placeholder = "输入话术模板，可点下方变量胶囊插入…";

      var phBar = document.createElement("div");
      phBar.className = "chip-scroll-x";
      phBar.style.marginBottom = "8px";
      REPORT_PLACEHOLDERS.forEach(function (ph) {
        var pb = document.createElement("button");
        pb.type = "button";
        pb.className = "chip-btn";
        pb.textContent = ph;
        pb.addEventListener("click", function () {
          var s = bodyTa.selectionStart || bodyTa.value.length;
          var e = bodyTa.selectionEnd || s;
          bodyTa.value = bodyTa.value.slice(0, s) + ph + bodyTa.value.slice(e);
          bodyTa.focus();
        });
        phBar.appendChild(pb);
      });

      var saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-sm btn-primary btn-block";
      saveBtn.textContent = "保存新模板";
      saveBtn.addEventListener("click", function () {
        if (!bodyTa.value.trim()) {
          App.UI.showToast("请先输入模板内容", "warning");
          return;
        }
        saveReportTemplate({
          id: editingId || "",
          sendType: typeSel.value,
          name: nameIn.value.trim() || (REPORT_TYPE_LABELS[typeSel.value] + "自定义话术"),
          content: bodyTa.value.trim()
        });
        editingId = "";
        nameIn.value = "";
        bodyTa.value = "";
        saveBtn.textContent = "保存新模板";
        markMutated();
        renderGroupTabs();
        renderContent();
        App.UI.showToast("已保存发报话术模板", "success");
      });

      editorCard.appendChild(App.UI.createFormGroup("适用类型", typeSel));
      editorCard.appendChild(App.UI.createFormGroup("模板名称", nameIn));
      editorCard.appendChild(App.UI.createFormGroup("模板内容", bodyTa));
      editorCard.appendChild(phBar);
      editorCard.appendChild(saveBtn);
      contentWrap.appendChild(editorCard);

      var list = getReportTemplates();
      list.forEach(function (tpl, idx) {
        var card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";
        var top = document.createElement("div");
        top.className = "card-header";
        top.style.marginBottom = "4px";
        var titleBox = document.createElement("div");
        titleBox.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
        var st = document.createElement("strong");
        st.style.fontSize = "13.5px";
        st.textContent = tpl.name;
        titleBox.appendChild(st);
        titleBox.appendChild(App.UI.createBadge(REPORT_TYPE_LABELS[tpl.sendType] || tpl.sendType, "info"));
        if (tpl.isBuiltin) titleBox.appendChild(App.UI.createBadge("内置", "neutral"));
        if (!tpl.enabled) titleBox.appendChild(App.UI.createBadge("已停用", "warning"));

        var ops = document.createElement("div");
        ops.className = "badge-row";
        var editB = document.createElement("button");
        editB.type = "button"; editB.className = "btn btn-sm btn-outline"; editB.textContent = "编辑";
        editB.addEventListener("click", function () {
          editingId = tpl.id;
          typeSel.value = tpl.sendType;
          nameIn.value = tpl.name;
          bodyTa.value = tpl.content;
          saveBtn.textContent = "更新此模板";
          editorCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
        var toggleB = document.createElement("button");
        toggleB.type = "button"; toggleB.className = "btn btn-sm btn-outline"; toggleB.textContent = tpl.enabled ? "停用" : "启用";
        toggleB.addEventListener("click", function () {
          saveReportTemplate({ id: tpl.id, enabled: !tpl.enabled });
          markMutated(); renderContent();
        });
        var upB = document.createElement("button");
        upB.type = "button"; upB.className = "btn btn-sm btn-outline"; upB.textContent = "↑"; upB.disabled = idx === 0;
        upB.addEventListener("click", function () { moveReportTemplate(tpl.id, -1); markMutated(); renderContent(); });
        var dnB = document.createElement("button");
        dnB.type = "button"; dnB.className = "btn btn-sm btn-outline"; dnB.textContent = "↓"; dnB.disabled = idx === list.length - 1;
        dnB.addEventListener("click", function () { moveReportTemplate(tpl.id, 1); markMutated(); renderContent(); });

        ops.appendChild(editB);
        ops.appendChild(toggleB);
        ops.appendChild(upB);
        ops.appendChild(dnB);
        if (tpl.isBuiltin) {
          var rstB = document.createElement("button");
          rstB.type = "button"; rstB.className = "btn btn-sm btn-outline"; rstB.textContent = "恢复默认";
          rstB.addEventListener("click", function () {
            restoreBuiltinTemplate(tpl.id);
            markMutated(); renderContent();
            App.UI.showToast("已恢复内置默认句式", "info");
          });
          ops.appendChild(rstB);
        } else {
          var delB = document.createElement("button");
          delB.type = "button"; delB.className = "btn btn-sm btn-danger-outline"; delB.textContent = "删除";
          delB.addEventListener("click", function () {
            deleteReportTemplate(tpl.id);
            markMutated(); renderGroupTabs(); renderContent();
            App.UI.showToast("已删除自定义模板", "info");
          });
          ops.appendChild(delB);
        }
        top.appendChild(titleBox);
        top.appendChild(ops);
        var txt = document.createElement("div");
        txt.className = "text-muted";
        txt.style.cssText = "font-size:12.5px;line-height:1.5;white-space:pre-wrap;";
        txt.textContent = tpl.content;
        card.appendChild(top);
        card.appendChild(txt);
        contentWrap.appendChild(card);
      });
    }

    if (activeGroup === "templates") {
        renderReportTemplatesSection();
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
      if (activeGroup === "patrol") {
        contentWrap.appendChild(renderTollGateRulesCard());
      }
    }

    function renderTollGateRulesCard() {
      var card = document.createElement("div");
      card.className = "card";
      var head = document.createElement("div");
      head.className = "card-header";
      head.style.marginBottom = "4px";
      var titleWrap = document.createElement("div");
      var h3 = document.createElement("h3");
      h3.className = "card-title";
      h3.style.fontSize = "14.5px";
      var rules = getTollGateRules();
      h3.textContent = "收费站、服务区与掉头位规则（" + rules.length + "）";
      var sub = document.createElement("div");
      sub.className = "text-muted";
      sub.style.cssText = "font-size:12px;margin-top:2px;";
      sub.textContent = "设置跨高速掉头的关联主线桩号，以及允许内部掉头的服务区。";
      titleWrap.appendChild(h3);
      titleWrap.appendChild(sub);
      var rstBtn = document.createElement("button");
      rstBtn.type = "button";
      rstBtn.className = "btn btn-sm btn-ghost-subtle";
      rstBtn.style.flexShrink = "0";
      rstBtn.textContent = "恢复默认";
      rstBtn.addEventListener("click", function () {
        if (!resetTollGateRules()) {
          App.UI.showToast("站点规则恢复失败，请重试", "error");
          return;
        }
        markMutated();
        renderContent();
        App.UI.showToast("已恢复当前中队站点默认规则", "info");
      });
      head.appendChild(titleWrap);
      head.appendChild(rstBtn);
      card.appendChild(head);

      var listBox = document.createElement("div");
      listBox.className = "section-stack";
      listBox.style.margin = "8px 0";
      rules.forEach(function (rule) {
        var row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--border);border-radius:8px;";
        var nameEl = document.createElement("strong");
        nameEl.style.fontSize = "13px";
        var serviceArea = rule.nodeType === "service_area";
        nameEl.textContent = rule.name + (serviceArea ? "（服务区）" : (rule.crossHighwayUturn ? "（跨高速）" : ""));
        row.appendChild(nameEl);

        var optsWrap = document.createElement("div");
        optsWrap.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
        function makeToggle(label, active, onClick) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "chip-btn" + (active ? " is-active" : "");
          b.style.cssText = "font-size:11.5px;padding:3px 8px;min-height:28px;";
          b.textContent = label;
          b.addEventListener("click", onClick);
          return b;
        }
        function saveRule(changes) {
          if (!saveTollGateRule(Object.assign({}, rule, changes))) {
            App.UI.showToast("站点规则保存失败，请重试", "error");
            return false;
          }
          markMutated();
          renderContent();
          return true;
        }
        if (serviceArea) {
          optsWrap.appendChild(makeToggle("允许掉头", rule.allowUturn, function () {
            saveRule({ allowUturn: !rule.allowUturn });
          }));
          var durationInput = document.createElement("input");
          durationInput.type = "text";
          durationInput.inputMode = "numeric";
          durationInput.className = "form-control";
          durationInput.value = getServiceAreaDefaultDuration(rule.name);
          durationInput.setAttribute("aria-label", "默认检查时长（分钟）");
          durationInput.addEventListener("wheel", function (event) { event.preventDefault(); }, { passive: false });
          var saveDuration = document.createElement("button");
          saveDuration.type = "button";
          saveDuration.className = "btn btn-outline";
          saveDuration.textContent = "保存默认时长";
          saveDuration.addEventListener("click", function () {
            var minutes = parseServiceAreaDuration(durationInput.value);
            durationInput.setAttribute("aria-invalid", String(minutes === null));
            if (minutes === null) {
              App.UI.showToast(SERVICE_AREA_DURATION_HINT, "warning");
              return;
            }
            if (!saveServiceAreaDefaultDuration(rule.name, minutes)) {
              App.UI.showToast("默认时长保存失败，请重试", "error");
              return;
            }
            markMutated();
            renderContent();
          });
          var durationGroup = App.UI.createFormGroup("默认检查时长（分钟）", durationInput);
          durationGroup.classList.add("pr-duration-config");
          durationGroup.appendChild(saveDuration);
          row.appendChild(durationGroup);
        } else {
          optsWrap.appendChild(makeToggle("仅掉头", Boolean(rule.uturnOnly), function () {
            saveRule({ uturnOnly: !rule.uturnOnly });
          }));
          optsWrap.appendChild(makeToggle("外广场", Boolean(rule.hasOuterPlaza), function () {
            saveRule({ hasOuterPlaza: !rule.hasOuterPlaza });
          }));
          optsWrap.appendChild(makeToggle("跨高速调头", Boolean(rule.crossHighwayUturn), function () {
            saveRule({ crossHighwayUturn: !rule.crossHighwayUturn, uturnOnly: !rule.crossHighwayUturn || rule.uturnOnly });
          }));
        }
        if (!rule.isBuiltin) {
          var delB = document.createElement("button");
          delB.type = "button";
          delB.className = "btn btn-sm btn-danger-outline";
          delB.style.cssText = "padding:2px 8px;min-height:28px;font-size:11.5px;";
          delB.textContent = "删除";
          delB.addEventListener("click", function () {
            if (!deleteTollGateRule(rule.id)) {
              App.UI.showToast("站点规则删除失败，请重试", "error");
              return;
            }
            markMutated(); renderContent();
          });
          optsWrap.appendChild(delB);
        }
        row.appendChild(optsWrap);
        if (rule.crossHighwayUturn || (serviceArea && rule.allowUturn)) {
          var anchorInput = createUturnStakeInput(rule.uturnStake);
          var saveAnchor = document.createElement("button");
          saveAnchor.type = "button";
          saveAnchor.className = "btn btn-outline";
          saveAnchor.textContent = "保存桩号";
          saveAnchor.addEventListener("click", function () {
            if (anchorInput.value.trim() && parsePatrolStakeM(anchorInput.value) === null) {
              App.UI.showToast("请输入有效的主线桩号", "warning");
              anchorInput.focus();
              return;
            }
            saveRule({ uturnStake: normalizeUturnStake(anchorInput.value) });
          });
          var anchorGroup = App.UI.createFormGroup("关联主线桩号（选填）", anchorInput);
          anchorGroup.style.flexBasis = "100%";
          anchorGroup.appendChild(saveAnchor);
          row.appendChild(anchorGroup);
        }
        listBox.appendChild(row);
      });
      card.appendChild(listBox);

      var addRow = document.createElement("div");
      addRow.className = "search-row";
      var addIn = document.createElement("input");
      addIn.type = "text";
      addIn.className = "form-control";
      addIn.placeholder = "输入站点名称";
      var addType = document.createElement("select");
      addType.className = "form-control";
      [["toll_gate", "收费站"], ["cross_highway", "跨高速掉头位"], ["service_area", "服务区"]].forEach(function (item) {
        var option = document.createElement("option");
        option.value = item[0];
        option.textContent = item[1];
        addType.appendChild(option);
      });
      addType.setAttribute("aria-label", "新增站点类型");
      var addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn btn-sm btn-primary";
      addBtn.style.cssText = "flex-shrink:0;min-height:44px;";
      addBtn.textContent = "+ 添加站点";
      function doAddRule() {
        var nm = addIn.value.trim();
        if (!nm) return;
        var isCross = addType.value === "cross_highway";
        var isServiceArea = addType.value === "service_area";
        if (!saveTollGateRule({
          name: nm,
          nodeType: isServiceArea ? "service_area" : "toll_gate",
          uturnOnly: isCross,
          crossHighwayUturn: isCross,
          allowUturn: !isServiceArea
        })) {
          App.UI.showToast("站点规则保存失败，请重试", "error");
          return;
        }
        addIn.value = "";
        markMutated(); renderContent();
        App.UI.showToast("已添加站点规则「" + nm + "」", "success");
      }
      addBtn.addEventListener("click", doAddRule);
      addIn.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") { ev.preventDefault(); doAddRule(); }
      });
      addRow.appendChild(addIn);
      addRow.appendChild(addBtn);
      card.appendChild(App.UI.createFormGroup("新增站点类型", addType));
      card.appendChild(addRow);

      var shiftMod = App.PatrolRouteUI;
      if (shiftMod && typeof shiftMod.loadTollModesByShift === "function" && typeof shiftMod.saveTollModesByShift === "function" && Array.isArray(shiftMod.TOLL_GATE_MODES)) {
        var smBox = document.createElement("div");
        smBox.style.cssText = "margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;";
        var smTitle = document.createElement("div");
        smTitle.style.cssText = "font-size:13px;font-weight:600;";
        smTitle.textContent = "各班次收费站按钮（早 / 中 / 晚班）";
        var smSub = document.createElement("div");
        smSub.className = "text-muted";
        smSub.style.cssText = "font-size:12px;";
        smSub.textContent = "独立控制各班次经过普通收费站时显示的动作按钮；纯掉头位锁定「掉头」，全不选时自动保留「直行/掉头」。";
        smBox.appendChild(smTitle);
        smBox.appendChild(smSub);

        var curCfg = shiftMod.loadTollModesByShift();
        var shiftDefs = [
          { key: "morning", label: "早班（08:00–16:00）" },
          { key: "middle", label: "中班（16:00–24:00）" },
          { key: "night", label: "晚班（00:00–08:00）" }
        ];
        shiftDefs.forEach(function (sh) {
          var sRow = document.createElement("div");
          sRow.style.cssText = "display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;";
          var sLabel = document.createElement("strong");
          sLabel.style.fontSize = "12.5px";
          sLabel.textContent = sh.label;
          sRow.appendChild(sLabel);

          var btnsWrap = document.createElement("div");
          btnsWrap.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
          shiftMod.TOLL_GATE_MODES.forEach(function (m) {
            var active = Array.isArray(curCfg[sh.key]) && curCfg[sh.key].indexOf(m.key) !== -1;
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "chip-btn" + (active ? " is-active" : "");
            btn.style.cssText = "font-size:11.5px;padding:3px 8px;min-height:30px;";
            btn.textContent = m.label;
            btn.addEventListener("click", function () {
              var nextCfg = shiftMod.loadTollModesByShift();
              var arr = Array.isArray(nextCfg[sh.key]) ? nextCfg[sh.key].slice() : [];
              var idx = arr.indexOf(m.key);
              if (idx !== -1) arr.splice(idx, 1);
              else arr.push(m.key);
              if (arr.length === 0) arr = ["pass", "uturn"];
              nextCfg[sh.key] = arr;
              shiftMod.saveTollModesByShift(nextCfg);
              renderContent();
              App.UI.showToast("已更新" + sh.label.split("（")[0] + "收费站按钮配置", "success");
            });
            btnsWrap.appendChild(btn);
          });
          sRow.appendChild(btnsWrap);
          smBox.appendChild(sRow);
        });
        card.appendChild(smBox);

        var timeSpec = document.createElement("p");
        timeSpec.className = "text-muted";
        timeSpec.textContent = "打卡时间槽按动作模板显示。";
        card.appendChild(timeSpec);
        var timeRows = document.createElement("ul");
        actionTemplates.forEach(function (tpl) {
          var row = document.createElement("li");
          row.textContent = tpl.label + "：" + tpl.timeSlots.map(function (slot) { return slot.label; }).join(" → ");
          timeRows.appendChild(row);
        });
        card.appendChild(timeRows);
      }
      return card;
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
      className: "is-custom-db-modal",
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

  function normalizeDriverClaimBasic(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var ALLOWED_STATUS = {
      pending_verify: true,
      waiting_driver: true,
      waiting_internal: true,
      pending_reply: true,
      escalated: true,
      closed: true
    };
    var ALLOWED_CHANNEL = {
      wechat: true,
      phone: true,
      sms: true,
      hotline_12328: true,
      onsite: true
    };
    var status = ALLOWED_STATUS[raw.status] ? raw.status : "pending_verify";
    var channel = ALLOWED_CHANNEL[raw.channel] ? raw.channel : "phone";
    var logs = Array.isArray(raw.logs)
      ? raw.logs
          .filter(function (l) { return l && typeof l === "object" && String(l.summary || "").trim(); })
          .map(function (l) {
            return {
              at: String(l.at || ""),
              by: String(l.by || "").trim().slice(0, 40),
              channel: ALLOWED_CHANNEL[l.channel] ? l.channel : "phone",
              summary: String(l.summary || "").trim().slice(0, 500),
              nextAt: String(l.nextAt || "")
            };
          })
          .slice(0, 200)
      : [];
    var evidenceFlags = Array.isArray(raw.evidenceFlags)
      ? raw.evidenceFlags.map(function (x) { return String(x || "").trim(); }).filter(Boolean).slice(0, 20)
      : [];
    var stakeVal = String(raw.stake || "").trim().slice(0, 80);
    var stakeMVal = typeof raw.stakeM === "number" && isFinite(raw.stakeM)
      ? raw.stakeM
      : (raw.stakeM === null || raw.stakeM === undefined || raw.stakeM === "" ? null : Number(raw.stakeM));
    if (typeof stakeMVal !== "number" || !isFinite(stakeMVal)) stakeMVal = null;
    // 严格剔除任何潜在图片 Base64 / 身份证 / 银行卡敏感字段
    return {
      id: id,
      squadId: String(raw.squadId || "squad_3").trim().slice(0, 32),
      incidentAt: String(raw.incidentAt || "").trim().slice(0, 40),
      stake: stakeVal,
      stakeM: stakeMVal,
      direction: String(raw.direction || "").trim().slice(0, 40),
      obstacleType: String(raw.obstacleType || "").trim().slice(0, 60),
      plateNo: String(raw.plateNo || "").trim().slice(0, 30),
      driverName: String(raw.driverName || "").trim().slice(0, 40),
      driverPhone: String(raw.driverPhone || "").trim().slice(0, 30),
      channel: channel,
      claimedAmount: raw.claimedAmount === "" || raw.claimedAmount === null || raw.claimedAmount === undefined
        ? ""
        : String(raw.claimedAmount).trim().slice(0, 24),
      evidenceFlags: evidenceFlags,
      linkedIssueId: String(raw.linkedIssueId || "").trim().slice(0, 64),
      status: status,
      highRisk: Boolean(raw.highRisk),
      nextFollowupAt: String(raw.nextFollowupAt || "").trim().slice(0, 40),
      lastContactAt: String(raw.lastContactAt || "").trim().slice(0, 40),
      lastContactBy: String(raw.lastContactBy || "").trim().slice(0, 40),
      currentBlocker: String(raw.currentBlocker || "").trim().slice(0, 200),
      logs: logs,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      deleted: Boolean(raw.deleted)
    };
  }

  function getRoadTagDefs() { return loadRawStore().roadTagDefs || []; }
  function getRoadFeatureZones() {
    var rf = _rf();
    return readStoreSection("roadFeatureZones", rf, function (list) {
      if (!Array.isArray(list)) return [];
      return rf ? list.map(rf.normalizeRoadZone).filter(Boolean) : list;
    });
  }
  function getStakeAnchors() { return loadRawStore().stakeAnchors || []; }
  function getDriverClaims() { return loadRawStore().driverClaims || []; }
  function saveRoadTagDefs(list) {
    var s = loadRawStore();
    s.roadTagDefs = list;
    return saveRawStore(s).roadTagDefs;
  }
  function saveRoadFeatureZones(list) {
    var s = loadRawStore();
    s.roadFeatureZones = list;
    return saveRawStore(s).roadFeatureZones;
  }
  function saveStakeAnchors(list) {
    var s = loadRawStore();
    s.stakeAnchors = list;
    return saveRawStore(s).stakeAnchors;
  }
  function saveDriverClaims(list) {
    var s = loadRawStore();
    s.driverClaims = Array.isArray(list) ? list : [];
    return saveRawStore(s).driverClaims;
  }
  function saveDriverClaim(claim) {
    var norm = normalizeDriverClaimBasic(claim);
    if (!norm) return null;
    norm.updatedAt = Number(norm.updatedAt) || Date.now();
    var s = loadRawStore();
    var list = Array.isArray(s.driverClaims) ? s.driverClaims.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === norm.id; });
    if (idx >= 0) {
      list[idx] = norm;
    } else {
      list.unshift(norm);
    }
    s.driverClaims = list;
    saveRawStore(s);
    return norm;
  }
  function deleteDriverClaim(id) {
    var cleanId = String(id || "").trim();
    if (!cleanId) return false;
    var s = loadRawStore();
    var list = Array.isArray(s.driverClaims) ? s.driverClaims.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === cleanId; });
    if (idx < 0) return false;
    list[idx] = Object.assign({}, list[idx], { deleted: true, updatedAt: Date.now() });
    s.driverClaims = list;
    saveRawStore(s);
    return true;
  }

  function normalizePatrolRouteTemplate(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var headerLines = Array.isArray(raw.headerRouteLines)
      ? raw.headerRouteLines.map(function (x) { return String(x || ""); })
      : (typeof raw.headerRouteLines === "string" ? raw.headerRouteLines.split(/\r?\n/) : []);
    var nodes = Array.isArray(raw.nodes)
      ? raw.nodes.filter(function (n) { return n && typeof n === "object"; }).map(function (n, idx) {
          return {
            nodeId: String(n.nodeId || ("n_" + idx)).trim(),
            ...(n.stationId ? { stationId: String(n.stationId).trim() } : {}),
            ...(n.lineCode ? { lineCode: String(n.lineCode).trim() } : {}),
            name: String(n.name || "").trim(),
            nodeType: String(n.nodeType || "toll_gate").trim(),
            allowUturn: Boolean(n.allowUturn),
            defaultUturn: Boolean(n.defaultUturn),
            outDirection: String(n.outDirection || "both").trim(),
            stake: String(n.stake || "").trim(),
            stakeM: parsePatrolStakeM(n.stakeM, true) ?? parsePatrolStakeM(n.stake),
            defaultAction: String(n.defaultAction || "pass").trim(),
            mergeWithPrevOpt: Boolean(n.mergeWithPrevOpt),
            noteTemplate: typeof n.noteTemplate === "string" ? n.noteTemplate : ""
          };
        })
      : [];
    return {
      id: id,
      squadId: String(raw.squadId || "squad_3").trim(),
      ...(raw.orgId ? { orgId: String(raw.orgId).trim() } : {}),
      ...(raw.projectId ? { projectId: String(raw.projectId).trim() } : {}),
      name: String(raw.name || "未命名路线").trim(),
      headerRouteLines: headerLines,
      nodes: nodes,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      deleted: Boolean(raw.deleted)
    };
  }

  function normalizePatrolRouteRun(raw) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var headerLines = Array.isArray(raw.headerRouteLines)
      ? raw.headerRouteLines.map(function (x) { return String(x || ""); })
      : (typeof raw.headerRouteLines === "string" ? raw.headerRouteLines.split(/\r?\n/) : []);
    var entries = Array.isArray(raw.entries)
      ? raw.entries.filter(function (e) { return e && typeof e === "object"; }).map(function (e, idx) {
          var entryType = String(e.entryType || "toll_gate").trim();
          var duration = entryType === "service_area" ? parseServiceAreaDuration(e.serviceAreaDurationMinutes) : null;
          return {
            entryId: String(e.entryId || ("e_" + idx)).trim(),
            nodeId: String(e.nodeId || "").trim(),
            ...(e.stationId ? { stationId: String(e.stationId).trim() } : {}),
            ...(e.lineCode ? { lineCode: String(e.lineCode).trim() } : {}),
            origOrder: isFinite(Number(e.origOrder)) ? Number(e.origOrder) : idx,
            isTempStop: Boolean(e.isTempStop),
            uturnStake: normalizeStoredTurnStake(e) || undefined,
            stake: typeof e.stake === "string" ? e.stake.trim() : undefined,
            stakeM: (parsePatrolStakeM(e.stakeM, true) ?? parsePatrolStakeM(e.stake)) ?? undefined,
            relocatedFromSkip: Boolean(e.relocatedFromSkip),
            recheckBadge: typeof e.recheckBadge === "string" ? e.recheckBadge : "",
            entryType: entryType,
            name: String(e.name || "").trim(),
            arrivedAt: String(e.arrivedAt || "").trim(),
            leftAt: String(e.leftAt || "").trim(),
            subLeftAt: String(e.subLeftAt || "").trim(),
            times: normalizePatrolTimeSlots(e.times, false),
            lockedTimeSlots: normalizePatrolTimeSlots(e.lockedTimeSlots, true),
            ...(duration === null ? {} : { serviceAreaDurationMinutes: duration }),
            pinnedArrivedHHMM: typeof e.pinnedArrivedHHMM === "string" ? e.pinnedArrivedHHMM : undefined,
            direction: String(e.direction || "").trim(),
            didUturn: Boolean(e.didUturn),
            actionMode: String(e.actionMode || "pass").trim(),
            ...(e.stationTollAction === true ? { stationTollAction: true } : {}),
            ...(e.noteManuallyEdited === true ? { noteManuallyEdited: true } : {}),
            serviceAreaFlags: (e.serviceAreaFlags && typeof e.serviceAreaFlags === "object")
              ? {
                  hygieneScope: typeof e.serviceAreaFlags.hygieneScope === "string" ? e.serviceAreaFlags.hygieneScope : "",
                  parkPrefix: typeof e.serviceAreaFlags.parkPrefix === "string" ? e.serviceAreaFlags.parkPrefix : "",
                  lngConstructionEnclosed: Boolean(e.serviceAreaFlags.lngConstructionEnclosed)
                }
              : { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
            skipped: Boolean(e.skipped),
            note: typeof e.note === "string" ? e.note : "",
            geo: (e.geo && typeof e.geo === "object" && isFinite(Number(e.geo.lat)) && isFinite(Number(e.geo.lng)))
              ? { lat: Number(e.geo.lat), lng: Number(e.geo.lng) }
              : null,
            autoMatchedIssueIds: Array.isArray(e.autoMatchedIssueIds) ? e.autoMatchedIssueIds.map(String) : [],
            linkedIssueIds: Array.isArray(e.linkedIssueIds) ? e.linkedIssueIds.map(String) : [],
            linkedConstructionIds: Array.isArray(e.linkedConstructionIds) ? e.linkedConstructionIds.map(String) : [],
            excludedIds: Array.isArray(e.excludedIds) ? e.excludedIds.map(String) : []
          };
        })
      : [];
    var handoverItems = Array.isArray(raw.handoverItems)
      ? raw.handoverItems.filter(function (h) { return h && typeof h === "object"; }).map(function (h) {
          return { text: String(h.text || ""), time: String(h.time || "") };
        })
      : [];
    var eq = (raw.equipment && typeof raw.equipment === "object" && !Array.isArray(raw.equipment))
      ? Object.assign({}, raw.equipment)
      : {};
    return {
      id: id,
      shiftId: String(raw.shiftId || "").trim(),
      orgId: String(raw.orgId || "").trim(),
      projectId: String(raw.projectId || "").trim(),
      squadId: String(raw.squadId || "squad_3").trim(),
      templateId: String(raw.templateId || "").trim(),
      templateName: String(raw.templateName || "").trim(),
      headerRouteLines: headerLines,
      shiftDate: String(raw.shiftDate || "").trim(),
      shiftType: String(raw.shiftType || "").trim(),
      weather: String(raw.weather || "").trim(),
      plateNo: String(raw.plateNo || "").trim(),
      inspectors: String(raw.inspectors || "").trim(),
      personTimes: String(raw.personTimes || "").trim(),
      mileageStart: raw.mileageStart === undefined || raw.mileageStart === null ? "" : String(raw.mileageStart),
      mileageEnd: raw.mileageEnd === undefined || raw.mileageEnd === null ? "" : String(raw.mileageEnd),
      mileageTotal: raw.mileageTotal === undefined || raw.mileageTotal === null ? "" : String(raw.mileageTotal),
      status: raw.status === "finished" ? "finished" : "active",
      startedAt: String(raw.startedAt || "").trim(),
      finishedAt: String(raw.finishedAt || "").trim(),
      entries: entries,
      segmentTaskProgress: mergeSegmentTaskProgress([], raw.segmentTaskProgress),
      waivedSkipKeys: cleanStringArray(raw.waivedSkipKeys),
      earlyReturnAuthorized: raw.earlyReturnAuthorized === true,
      earlyReturnAt: String(raw.earlyReturnAt || "").trim(),
      collapsedConstructionIds: Array.isArray(raw.collapsedConstructionIds) ? raw.collapsedConstructionIds.map(String) : [],
      handoverItems: handoverItems,
      equipment: eq,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      deleted: Boolean(raw.deleted)
    };
  }

  function normalizeNodesSummary(rawList) {
    if (!Array.isArray(rawList)) return [];
    var allowedState = { done: true, checking: true, skipped: true, pending: true };
    var allowedKind = { station: true, construction: true, clearing: true, accident: true, breakdown: true, emergency: true, overload: true };
    return rawList.slice(0, 36).filter(function (x) { return x && typeof x === "object"; }).map(function (x, idx) {
      var st = String(x.state || "pending").trim();
      if (!allowedState[st]) st = "pending";
      var kd = String(x.kind || "station").trim();
      if (!allowedKind[kd]) kd = "station";
      // 严格白名单：严禁夹带 lat/lng、手机号、负责人姓名、note 正文或密钥
      return {
        kind: kd,
        order: isFinite(Number(x.order)) ? Number(x.order) : (idx + 1),
        short: String(x.short || "").trim().slice(0, 4),
        name: String(x.name || "").trim().slice(0, 40),
        label: String(x.label || x.name || "").trim().slice(0, 40),
        dir: String(x.dir || "").trim().slice(0, 16),
        isUturn: Boolean(x.isUturn),
        state: st,
        timeLabel: String(x.timeLabel || "").trim().slice(0, 16),
        stakeText: String(x.stakeText || "").trim().slice(0, 32)
      };
    });
  }

  function normalizeSquadLiveStatus(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var nodeName = String(raw.nodeName || raw.lastNodeName || "").trim();
    if (!nodeName) return null;
    var st = String(raw.state || "passed").trim();
    if (st !== "passed" && st !== "checking" && st !== "standby") st = "passed";
    var nodes = normalizeNodesSummary(raw.nodesSummary);
    // 严格只存节点级状态，绝不附带个人设备经纬度/GPS 字段、手机号或 note 原文
    return {
      slotKey: String(raw.slotKey || ((raw.squadId || "squad_3") + "_main")).trim().slice(0, 48),
      squadId: String(raw.squadId || "squad_3").trim().slice(0, 32),
      squadName: String(raw.squadName || "").trim().slice(0, 24),
      shiftType: String(raw.shiftType || "08-16").trim().slice(0, 16),
      plateNo: String(raw.plateNo || "").trim().slice(0, 24),
      nodeName: nodeName.slice(0, 60),
      lastNodeName: String(raw.lastNodeName || nodeName).trim().slice(0, 60),
      nextNodeName: String(raw.nextNodeName || "").trim().slice(0, 60),
      legLabel: String(raw.legLabel || "").trim().slice(0, 80),
      direction: String(raw.direction || "").trim().slice(0, 30),
      state: st,
      updatedAt: String(raw.updatedAt || "").trim().slice(0, 40),
      nodesSummary: nodes
    };
  }

  function normalizeSquadLiveStatusesMap(rawMap, legacySingle) {
    var out = {};
    if (rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)) {
      Object.keys(rawMap).forEach(function (k) {
        var norm = normalizeSquadLiveStatus(rawMap[k]);
        if (norm) out[norm.slotKey || k] = norm;
      });
    }
    var singleNorm = normalizeSquadLiveStatus(legacySingle);
    if (singleNorm) {
      var sk = singleNorm.slotKey || ((singleNorm.squadId || "squad_3") + "_main");
      if (!out[sk] || (Date.parse(singleNorm.updatedAt) || 0) > (Date.parse(out[sk].updatedAt) || 0)) {
        out[sk] = singleNorm;
      }
    }
    return out;
  }

  function mergeSquadLiveStatusesMap(localMap, incomingMap, incomingLegacySingle) {
    var merged = normalizeSquadLiveStatusesMap(localMap, null);
    var inc = normalizeSquadLiveStatusesMap(incomingMap, incomingLegacySingle);
    Object.keys(inc).forEach(function (sk) {
      var incItem = inc[sk];
      var exItem = merged[sk];
      if (!exItem || (Date.parse(incItem.updatedAt) || 0) > (Date.parse(exItem.updatedAt) || 0)) {
        merged[sk] = incItem;
      }
    });
    return merged;
  }

  function getSquadLiveStatus() { return loadRawStore().squadLiveStatus || null; }
  function getSquadLiveStatuses() { return loadRawStore().squadLiveStatuses || {}; }
  function setSquadLiveStatus(raw) {
    var norm = normalizeSquadLiveStatus(raw);
    if (!norm) return null;
    var s = loadRawStore();
    s.squadLiveStatus = norm;
    var map = normalizeSquadLiveStatusesMap(s.squadLiveStatuses, null);
    map[norm.slotKey] = norm;
    s.squadLiveStatuses = map;
    saveRawStore(s);
    return norm;
  }

  function getPatrolRouteTemplates() {
    return readStoreSection("patrolRouteTemplates", null, function (list) {
      return Array.isArray(list) ? list.map(normalizePatrolRouteTemplate).filter(Boolean) : [];
    });
  }
  function getPatrolRouteRuns() {
    return readStoreSection("patrolRouteRuns", null, function (list) {
      return Array.isArray(list) ? list.map(normalizePatrolRouteRun).filter(Boolean) : [];
    });
  }
  function savePatrolRouteTemplate(tpl) {
    var norm = normalizePatrolRouteTemplate(tpl);
    if (!norm) return null;
    norm.updatedAt = Number(norm.updatedAt) || Date.now();
    var s = loadRawStore();
    var list = Array.isArray(s.patrolRouteTemplates) ? s.patrolRouteTemplates.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === norm.id; });
    if (idx >= 0) list[idx] = norm;
    else list.unshift(norm);
    s.patrolRouteTemplates = list;
    saveRawStore(s);
    return norm;
  }
  function deletePatrolRouteTemplate(id) {
    var cleanId = String(id || "").trim();
    if (!cleanId) return false;
    var s = loadRawStore();
    var list = Array.isArray(s.patrolRouteTemplates) ? s.patrolRouteTemplates.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === cleanId; });
    if (idx < 0) return false;
    list[idx] = Object.assign({}, list[idx], { deleted: true, updatedAt: Date.now() });
    s.patrolRouteTemplates = list;
    saveRawStore(s);
    return true;
  }
  function savePatrolRouteRun(run) {
    if (App.PiiGuard?.blockSensitiveWrite(run)) return null;
    var staged = run;
    var routeUI = App.PatrolRouteUI;
    if (run && typeof run === "object" && routeUI && typeof routeUI.repairPatrolRunEntries === "function") {
      staged = Object.assign({}, run, { status: run.status === "finished" ? "finished" : "active" });
      routeUI.repairPatrolRunEntries(staged);
    }
    var norm = normalizePatrolRouteRun(staged);
    if (!norm) return null;
    norm.updatedAt = Number(norm.updatedAt) || Date.now();
    var s = loadRawStore();
    var list = Array.isArray(s.patrolRouteRuns) ? s.patrolRouteRuns.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === norm.id; });
    if (idx >= 0) {
      norm.segmentTaskProgress = mergeSegmentTaskProgress(list[idx].segmentTaskProgress, norm.segmentTaskProgress);
      list[idx] = norm;
    } else list.unshift(norm);
    s.patrolRouteRuns = list;
    return saveRawStore(s, { requireWrite: true }) ? norm : null;
  }
  /** 仅写趟次的专项进度，独立版本既有巡查记录与专项补勾。 */
  function savePatrolSegmentTaskResult(runId, task, fields) {
    if (!task || !fields || App.PiiGuard?.blockSensitiveWrite(fields)) return null;
    var store = loadRawStore();
    var active = getStationRuleScope();
    var run = store.patrolRouteRuns.find(function (row) {
      return row.id === runId && !row.deleted && stationRuleMatchesScope(row, active);
    });
    if (!run) return null;
    var current = run.segmentTaskProgress.find(function (row) { return row.id === task.id; });
    var next = Object.assign({}, task, {
      completed: fields.completed ?? current?.completed ?? task.completed,
      note: fields.note ?? current?.note ?? task.note,
      timeRangeOpened: fields.timeRangeOpened ?? current?.timeRangeOpened ?? task.timeRangeOpened,
      times: fields.times ?? current?.times ?? task.times,
      lockedTimeSlots: fields.lockedTimeSlots ?? current?.lockedTimeSlots ?? task.lockedTimeSlots,
      arrivalEntryId: current?.arrivalEntryId || (task.reached ? task.arrivalEntryId : ""),
      updatedAt: Math.max(Date.now(), (current?.updatedAt || 0) + 1)
    });
    run.segmentTaskProgress = mergeSegmentTaskProgress(run.segmentTaskProgress, [next]);
    var saved = run.segmentTaskProgress.find(function (row) { return row.id === task.id; });
    return saved && saveRawStore(store, { requireWrite: true }) ? saved : null;
  }

  function deletePatrolRouteRun(id) {
    var cleanId = String(id || "").trim();
    if (!cleanId) return false;
    var s = loadRawStore();
    var list = Array.isArray(s.patrolRouteRuns) ? s.patrolRouteRuns.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === cleanId; });
    if (idx < 0) return false;
    list[idx] = Object.assign({}, list[idx], { deleted: true, updatedAt: Date.now() });
    s.patrolRouteRuns = list;
    saveRawStore(s);
    return true;
  }

  // ==================== 收费站与调头位规则（tollGateRules，隔离 getSummaryStats） ====================

  function normalizePatrolTimeSlots(value, locks) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    var out = {};
    ["t1", "t2", "t3"].forEach(function (key) {
      if (locks ? value[key] === true : typeof value[key] === "string") out[key] = value[key];
    });
    return out;
  }

  var SERVICE_AREA_DEFAULT_DURATION_MINUTES = 30;
  var SERVICE_AREA_MAX_DURATION_MINUTES = 240;
  var SERVICE_AREA_DURATION_HINT = "请输入 1–" + SERVICE_AREA_MAX_DURATION_MINUTES + " 的整数分钟。";

  /** 解析服务区时长，拒绝空值、小数及超出范围的分钟数。 */
  function parseServiceAreaDuration(value) {
    var raw = String(value ?? "").trim();
    if (!/^\d+$/.test(raw)) return null;
    var minutes = Number(raw);
    return minutes >= 1 && minutes <= SERVICE_AREA_MAX_DURATION_MINUTES ? minutes : null;
  }

  // 模板独立定义槽位及顺延关系，站点仅通过动作 ID 选择模板。
  var actionTemplates = [
    { id: "pass", label: "直行", isUturn: false, timeSlots: [["到达", 0]],
      template: "{{t1}}到达{{nodeName}}，沿途路况正常。" },
    { id: "refuse_overload", label: "入口拒超", isUturn: false, timeSlots: [["到达", 0], ["拒超结束", 10]],
      template: "{{t1}}到达{{nodeName}}，沿途路况正常，收费站已落实入口拒超工作，{{t2}}结束检查。" },
    { id: "plaza_and_refuse", label: "外广场+拒超", isUturn: false,
      timeSlots: [["到达", 0], ["外广场结束", 5], ["拒超结束", 10]],
      template: "{{t1}}到达{{nodeName}}，沿途路况正常，外出检查{{nodeName}}外广场连接线，{{t2}}结束检查，收费站已落实入口拒超工作，{{t3}}结束检查。" },
    { id: "uturn", label: "掉头", isUturn: true, timeSlots: [["到达", 0]],
      template: "{{t1}}到达{{nodeName}}，沿途路况正常，掉头往{{newDirection}}巡查。" },
    { id: "assist_refuse_uturn", label: "协助拒超", isUturn: true, timeSlots: [["到达", 0], ["拒超结束", 10]],
      template: "{{t1}}到达{{nodeName}}，沿途路况正常，当班人员在现场协助开展入口拒超工作，{{t2}}结束拒超工作，掉头往{{newDirection}}巡查。" },
    { id: "service_area_check", label: "服务区检查", isUturn: false, timeSlots: [["开始", 0], ["检查结束", SERVICE_AREA_DEFAULT_DURATION_MINUTES]],
      template: "{{t1}}开始检查{{nodeName}}，{卫生范围}良好，{停放前缀}车辆停放有序，危运车辆临时停车位秩序正常，值班人员在岗。充电站设施设备外观未发生损毁、故障、场地沉降情况，污水处理设备运行正常，已按要求落实垃圾分类工作。部省站三级调度平台在线情况正常{服务区施工句}。{{t2}}结束检查。" }
  ].map(function (item) {
    return Object.freeze(Object.assign({}, item, { timeSlots: Object.freeze(item.timeSlots.map(function (slot, i) {
      return Object.freeze({ key: "t" + (i + 1), label: slot[0], offsetFromPrev: slot[1] });
    })) }));
  });
  Object.freeze(actionTemplates);

  /** 单点桩号或十进制公里数统一换算为整数米。 */
  function parsePatrolStakeM(value, metersField) {
    var s = String(value ?? "").trim().replace(/＋/g, "+");
    if (metersField) return /^\d+(?:\.\d+)?$/.test(s) && Number.isSafeInteger(Math.round(Number(s)))
      ? Math.round(Number(s)) : null;
    var compound = /^(?:[a-z]?k)?(\d{1,5})\s*\+\s*(\d{1,3})$/i.exec(s);
    if (compound) return Number(compound[1]) * 1000 + Number(compound[2]);
    var km = /^(?:[a-z]?k)?(\d{1,5}(?:[.,]\d{1,3})?)$/i.exec(s);
    return km ? Math.round(Number(km[1].replace(",", ".")) * 1000) : null;
  }

  function formatPatrolStake(meters) {
    return meters === null ? "" : "K" + Math.floor(meters / 1000) + "+" + String(meters % 1000).padStart(3, "0");
  }

  function normalizeUturnStake(value) {
    return formatPatrolStake(parsePatrolStakeM(value));
  }

  function normalizeStoredTurnStake(record) {
    var raw = [record.uturnStake, record.anchorStake].find(function (value) {
      return value != null && String(value).trim();
    });
    if (raw != null) return normalizeUturnStake(raw) || String(raw).trim();
    return formatPatrolStake(parsePatrolStakeM(record.uturnStakeM, true) ?? parsePatrolStakeM(record.anchorStakeM, true));
  }

  function createUturnStakeInput(value) {
    var input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.inputMode = "decimal";
    input.placeholder = "如 K2690+500 或 2690.5，留空按当前位置推算";
    input.style.minHeight = "48px";
    input.style.fontSize = "16px";
    input.value = value || "";
    if (App.NumericInputs && App.NumericInputs.bindStakeField) {
      // 大多数桩号控件把小数点当加号，此处保留十进制公里输入到提交时再解析。
      App.NumericInputs.bindStakeField(input, { inputMode: "decimal", autoFormat: false });
    }
    return input;
  }

  function getStationActionIds(station) {
    var rule = station || {};
    if (rule.nodeType === "service_area") return rule.allowUturn ? ["service_area_check", "uturn"] : ["service_area_check"];
    if (rule.uturnOnly || rule.crossHighwayUturn) return ["uturn"];
    if (Array.isArray(rule.actions)) return rule.actions.slice();
    return actionTemplates.filter(function (tpl) {
      return tpl.id !== "service_area_check" && (rule.hasOuterPlaza || tpl.id !== "plaza_and_refuse") &&
        (rule.allowUturn !== false || !tpl.isUturn);
    }).map(function (tpl) { return tpl.id; });
  }

  var BUILTIN_STATION_RULES = Object.freeze([
    Object.freeze({ id: "tgr_ht", name: "黄田站", nodeType: "toll_gate", uturnOnly: true, hasOuterPlaza: false, crossHighwayUturn: false, allowUturn: true, isBuiltin: true }),
    Object.freeze({ id: "tgr_shx", name: "四会西站", nodeType: "toll_gate", uturnOnly: false, hasOuterPlaza: false, crossHighwayUturn: false, allowUturn: true, isBuiltin: true }),
    Object.freeze({ id: "tgr_dw", name: "大旺站", nodeType: "toll_gate", uturnOnly: false, hasOuterPlaza: false, crossHighwayUturn: false, allowUturn: true, isBuiltin: true }),
    Object.freeze({ id: "tgr_tj", name: "唐家站", nodeType: "toll_gate", uturnOnly: false, hasOuterPlaza: true, crossHighwayUturn: false, allowUturn: true, isBuiltin: true }),
    Object.freeze({ id: "tgr_ydh", name: "云东海站", nodeType: "toll_gate", uturnOnly: true, hasOuterPlaza: false, crossHighwayUturn: false, allowUturn: true, isBuiltin: true })
  ]);

  // 服务区掉头能力按预设所属作用域生效。
  var BUILTIN_SERVICE_RULES = [
    { id: "tgr_sa_lf_n", name: "龙甫服务区北区" },
    { id: "tgr_sa_lf_s", name: "龙甫服务区南区" }
  ].map(function (station) {
    return Object.assign({}, station, {
      orgId: "org_default", projectId: "proj_g55_gz", squadId: "squad_3",
      nodeType: "service_area", allowUturn: true, isBuiltin: true
    });
  });

  function normalizeTollGateRule(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var name = String(raw.name || "").trim().slice(0, 40);
    var id = String(raw.id || ("tgr_u_" + (idx + 1))).trim();
    if (!id || (!name && !raw.deleted)) return null;
    var builtinMatch = BUILTIN_STATION_RULES.find(function (b) { return b.id === id || b.name === name; });
    var nodeType = String(raw.nodeType || "toll_gate").trim();
    var serviceArea = nodeType === "service_area";
    var isCross = !serviceArea && Boolean(raw.crossHighwayUturn);
    var duration = serviceArea ? parseServiceAreaDuration(raw.defaultCheckDurationMinutes) : null;
    return {
      id: builtinMatch ? builtinMatch.id : id,
      name: name || (builtinMatch ? builtinMatch.name : "未命名站"),
      nodeType: nodeType,
      orgId: String(raw.orgId || "").trim(),
      projectId: String(raw.projectId || "").trim(),
      squadId: String(raw.squadId || "").trim(),
      uturnStake: normalizeStoredTurnStake(raw),
      actions: Array.isArray(raw.actions) ? Array.from(new Set(raw.actions.filter(function (id) {
        return actionTemplates.some(function (tpl) { return tpl.id === id; });
      }))) : undefined,
      uturnOnly: isCross ? true : Boolean(raw.uturnOnly),
      hasOuterPlaza: Boolean(raw.hasOuterPlaza),
      crossHighwayUturn: isCross,
      ...(duration === null ? {} : { defaultCheckDurationMinutes: duration }),
      allowUturn: serviceArea
        ? (raw.allowUturn === true || (raw.allowUturn == null && Array.isArray(raw.actions) && raw.actions.includes("uturn")))
        : raw.allowUturn !== false,
      isBuiltin: Boolean(builtinMatch || raw.isBuiltin),
      updatedAt: Number(raw.updatedAt) || 0,
      deleted: Boolean(raw.deleted) && !Boolean(builtinMatch)
    };
  }

  function ensureBuiltinTollGateRules(rawList) {
    var list = (Array.isArray(rawList) ? rawList : [])
      .map(function (r, idx) { return normalizeTollGateRule(r, idx); })
      .filter(Boolean);
    var byId = {};
    list.forEach(function (r) { byId[r.id] = r; });
    BUILTIN_STATION_RULES.forEach(function (b) {
      if (!byId[b.id]) {
        list.push({
          id: b.id,
          name: b.name,
          nodeType: b.nodeType,
          uturnOnly: b.uturnOnly,
          hasOuterPlaza: b.hasOuterPlaza,
          crossHighwayUturn: b.crossHighwayUturn,
          allowUturn: b.allowUturn,
          isBuiltin: true,
          updatedAt: 0,
          deleted: false
        });
      }
    });
    return list;
  }

  // 巡查设置单独按站点 ID 存放，旧收费站动作和服务区规则仍可作为默认值。
  function normalizePatrolStationParams(raw) {
    var id = vmsText(raw.id);
    if (!id) return null;
    var toll = vmsObject(raw.tollActions);
    return {
      id: id,
      defaultDesc: vmsText(raw.defaultDesc),
      serviceAreaDurationMin: parseServiceAreaDuration(raw.serviceAreaDurationMin),
      overloadDurationMin: parseServiceAreaDuration(raw.overloadDurationMin),
      tollActions: {
        enabled: typeof toll.enabled === "boolean" ? toll.enabled : null,
        order: Array.isArray(toll.order) ? cleanStringArray(toll.order).filter(function (id) {
          return actionTemplates.some(function (tpl) { return tpl.id === id && id !== "service_area_check"; });
        }) : null
      }
    };
  }

  function normalizePatrolDurationRecord(raw) {
    return { id: "default", overloadDurationMin: parseServiceAreaDuration(raw.overloadDurationMin),
      serviceAreaDurationMin: parseServiceAreaDuration(raw.serviceAreaDurationMin) };
  }

  function normalizePatrolDurationDefaults(raw) {
    return normalizePatrolLibrary(raw, normalizePatrolDurationRecord);
  }

  function getPatrolDurationDefaults(scope) {
    var active = getStationRuleScope(scope);
    return readStoreSection("patrolDurationDefaults", scopedConfigKey(), normalizePatrolDurationDefaults).find(function (row) {
      return !row.deleted && isExactStationRuleScope(row, active);
    }) || normalizePatrolDurationRecord({});
  }

  function savePatrolDurationDefaults(fields, scope) {
    return savePatrolLibraryRecord("patrolDurationDefaults", normalizePatrolDurationRecord(fields), scope);
  }

  function normalizeSegmentTask(raw) {
    var id = vmsText(raw.id);
    var from = vmsText(raw.fromStationId);
    var to = vmsText(raw.toStationId);
    var title = vmsText(raw.title);
    if (!id || (!raw.deleted && (!from || !to || from === to || !title))) return null;
    return {
      id: id,
      fromStationId: from,
      toStationId: to,
      direction: vmsText(raw.direction),
      bidirectional: raw.bidirectional == null ? !vmsText(raw.direction) : raw.bidirectional === true,
      title: title,
      defaultDesc: vmsText(raw.defaultDesc),
      stake: vmsText(raw.stake),
      enableTimeRange: raw.enableTimeRange === true,
      defaultDurationMin: raw.enableTimeRange === true ? parseServiceAreaDuration(raw.defaultDurationMin) : null,
      enabled: raw.enabled !== false
    };
  }

  function patrolLibraryRecordKey(record) {
    return JSON.stringify([record.orgId, record.projectId, record.squadId, record.id]);
  }

  /** 按作用域与业务 ID 合并，保留删除记录防止旧备份复活条目。 */
  function mergePatrolLibrary(local, incoming) {
    var records = new Map(local.map(function (record) { return [patrolLibraryRecordKey(record), record]; }));
    incoming.forEach(function (row) {
      var key = patrolLibraryRecordKey(row);
      var previous = records.get(key);
      if (!previous || row.updatedAt > previous.updatedAt ||
          (row.updatedAt === previous.updatedAt && row.deleted && !previous.deleted)) records.set(key, row);
    });
    return Array.from(records.values());
  }

  function normalizePatrolLibrary(raw, normalize) {
    var active = getStationRuleScope();
    var records = (Array.isArray(raw) ? raw : []).map(function (value) {
      var row = vmsObject(value);
      var record = normalize(row);
      if (!record) return null;
      return Object.assign(record, {
        orgId: vmsText(row.orgId) || vmsText(active.orgId),
        projectId: vmsText(row.projectId) || vmsText(active.projectId),
        squadId: vmsText(row.squadId) || vmsText(active.squadId),
        updatedAt: vmsStamp(row.updatedAt),
        deleted: row.deleted === true
      });
    }).filter(Boolean);
    return mergePatrolLibrary([], records);
  }

  function normalizeStationParamsList(raw) {
    return normalizePatrolLibrary(raw, normalizePatrolStationParams);
  }

  function normalizeSegmentTasksList(raw) {
    return normalizePatrolLibrary(raw, normalizeSegmentTask);
  }

  function getPatrolStationParams(stationId, scope) {
    var active = getStationRuleScope(scope);
    var rows = readStoreSection("patrolStationParams", scopedConfigKey(), normalizeStationParamsList);
    return rows.find(function (row) {
      return !row.deleted && row.id === stationId && isExactStationRuleScope(row, active);
    }) || normalizePatrolStationParams({ id: stationId });
  }

  function getSegmentTasks(scope) {
    var active = getStationRuleScope(scope);
    return readStoreSection("segmentTasks", scopedConfigKey(), normalizeSegmentTasksList).filter(function (row) {
      return !row.deleted && isExactStationRuleScope(row, active);
    });
  }

  function savePatrolLibraryRecord(section, record, scopeArg, deleted) {
    if (!record || App.PiiGuard?.blockSensitiveWrite(record)) return null;
    var scope = getStationRuleScope(scopeArg);
    var store = loadRawStore();
    var rows = store[section];
    var index = rows.findIndex(function (row) {
      return row.id === record.id && isExactStationRuleScope(row, scope);
    });
    if (deleted && (index < 0 || rows[index].deleted)) return null;
    var updatedAt = Math.max(Date.now(), (rows[index]?.updatedAt || 0) + 1);
    var result = Object.assign({}, record, scope, { updatedAt: updatedAt, deleted: Boolean(deleted) });
    if (index < 0) rows.push(result);
    else rows[index] = result;
    return saveRawStore(store, { requireWrite: true }) ? result : null;
  }

  function savePatrolStationParams(stationId, fields, scope) {
    return savePatrolLibraryRecord("patrolStationParams",
      normalizePatrolStationParams(Object.assign({}, fields, { id: stationId })), scope);
  }

  function resetPatrolStationParams(stationId, scope) {
    var current = getPatrolStationParams(stationId, scope);
    return current && (!current.updatedAt || Boolean(savePatrolLibraryRecord("patrolStationParams",
      normalizePatrolStationParams({ id: stationId }), scope, true)));
  }

  function saveSegmentTask(fields, scope) {
    var id = vmsText(fields?.id) || ("pst_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2));
    var interval = App.PatrolRouteUI?.locatePatrolSegment?.(fields?.stake, fields?.direction, scope);
    var endpoints = interval ? { fromStationId: interval.from.id, toStationId: interval.to.id } : {};
    return savePatrolLibraryRecord("segmentTasks", normalizeSegmentTask(Object.assign({}, fields, endpoints, { id: id })), scope);
  }

  function deleteSegmentTask(id, scope) {
    return Boolean(savePatrolLibraryRecord("segmentTasks", normalizeSegmentTask({ id: id, deleted: true }), scope, true));
  }

  /** 每项专项分别合并，避免旧端或其他专项的更新覆盖本项记录。 */
  function mergeSegmentTaskProgress(local, incoming) {
    var progress = new Map();
    [local, incoming].forEach(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (value) {
        var row = vmsObject(value);
        var task = normalizeSegmentTask(Object.assign({}, row, { deleted: false }));
        if (!task) return;
        var current = progress.get(task.id);
        var updatedAt = vmsStamp(row.updatedAt);
        if (current && current.updatedAt >= updatedAt) return;
        progress.set(task.id, {
          id: task.id,
          title: task.title,
          defaultDesc: task.defaultDesc,
          direction: task.direction,
          bidirectional: task.bidirectional,
          stake: task.stake,
          enableTimeRange: task.enableTimeRange,
          defaultDurationMin: task.defaultDurationMin,
          timeRangeOpened: row.timeRangeOpened === true,
          times: normalizePatrolTimeSlots(row.times, false),
          lockedTimeSlots: normalizePatrolTimeSlots(row.lockedTimeSlots, true),
          fromStationId: task.fromStationId,
          toStationId: task.toStationId,
          fromName: vmsText(row.fromName),
          toName: vmsText(row.toName),
          arrivalEntryId: vmsText(row.arrivalEntryId),
          completed: row.completed === true,
          note: vmsText(row.note).slice(0, 240),
          updatedAt: updatedAt
        });
      });
    });
    return Array.from(progress.values());
  }

  function openPatrolStationLibrary() {
    var route = App.PatrolRouteUI;
    var scope = getStationRuleScope();
    var stations = route.getPatrolStations(scope);
    var stationById = new Map(stations.map(function (station) { return [station.id, station]; }));
    var body = document.createElement("div");
    body.className = "section-stack";
    var tabs = document.createElement("div");
    tabs.className = "badge-row";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "巡查站点与专项库");
    var stationPanel = document.createElement("div");
    var taskPanel = document.createElement("div");
    var editingStationId = "";
    var editingTask = null;
    var tabItems = [
      { label: "站点参数与收费站", panel: stationPanel, id: "patrol-library-stations" },
      { label: "站点间专项工作", panel: taskPanel, id: "patrol-library-tasks" }
    ];

    function button(text, className, onClick) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = className;
      btn.textContent = text;
      btn.addEventListener("click", onClick);
      return btn;
    }

    function field(parent, label, input) {
      var wrap = document.createElement("label");
      wrap.className = "form-group";
      var text = document.createElement("span");
      text.className = "form-label";
      text.textContent = label;
      wrap.append(text, input);
      parent.appendChild(wrap);
      return input;
    }

    function control(tag, value) {
      var input = document.createElement(tag);
      input.className = "form-control";
      if (value != null) input.value = String(value);
      return input;
    }

    function addOption(select, value, label) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    }

    function checkbox(label, checked, parent) {
      var input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      var wrap = document.createElement("label");
      wrap.append(input, " " + label);
      parent.appendChild(wrap);
      return input;
    }

    function actionRow(parent) {
      var row = document.createElement("div");
      row.className = "badge-row";
      parent.appendChild(row);
      return row;
    }

    function onSaved(message, result, onSuccess) {
      if (!result) {
        App.UI.showToast("保存失败，请重试", "error");
        return;
      }
      onSuccess();
      App.UI.showToast(message, "success");
      App.renderCurrentTab?.();
    }

    function renderStationEditor(parent, station) {
      var settings = route.getPatrolStationSettings(station, scope);
      var rule = getStationRule(station.name, "toll_gate", scope);
      var desc = field(parent, "默认描述", control("textarea", settings.defaultDesc));
      desc.rows = 2;
      desc.placeholder = "留空时沿用系统原有文案";
      var enabled = control("select");
      addOption(enabled, "", "沿用站点类型");
      addOption(enabled, "on", "启用");
      addOption(enabled, "off", "停用");
      enabled.value = settings.tollActions.enabled == null ? "" : settings.tollActions.enabled ? "on" : "off";
      field(parent, "收费站功能", enabled);

      var actionList = document.createElement("div");
      actionList.className = "section-stack";
      parent.appendChild(actionList);
      var inherited = getStationActionIds(rule);
      var order = settings.tollActions.order?.slice() ?? null;
      var labels = new Map(actionTemplates.filter(function (tpl) { return tpl.id !== "service_area_check"; })
        .map(function (tpl) { return [tpl.id, tpl.label]; }));
      function renderActions(focusId) {
        var focusTarget;
        actionList.textContent = "";
        actionList.hidden = enabled.value === "off" || (!enabled.value && station.nodeType !== "toll_gate");
        if (actionList.hidden) return;
        var selected = (order ?? inherited).filter(function (id) { return labels.has(id); });
        var visible = selected.concat(Array.from(labels.keys()).filter(function (id) { return !selected.includes(id); }));
        visible.forEach(function (id) {
          var index = selected.indexOf(id);
          var row = actionRow(actionList);
          var check = checkbox(labels.get(id), index >= 0, row);
          if (id === focusId) focusTarget = check;
          check.addEventListener("change", function () {
            order = check.checked ? selected.concat(id) : selected.filter(function (key) { return key !== id; });
            renderActions(id);
          });
          if (index < 0) return;
          [-1, 1].forEach(function (delta) {
            var target = index + delta;
            var move = button(delta < 0 ? "上移" : "下移", "btn btn-sm btn-outline", function () {
              order = selected.slice();
              [order[index], order[target]] = [order[target], order[index]];
              renderActions(id);
            });
            move.setAttribute("aria-label", (delta < 0 ? "上移" : "下移") + labels.get(id));
            move.disabled = target < 0 || target >= selected.length;
            row.appendChild(move);
          });
        });
        focusTarget?.focus();
      }
      enabled.addEventListener("change", function () { renderActions(); });
      renderActions();

      var actions = actionRow(parent);
      actions.appendChild(button("保存站点", "btn btn-sm btn-primary", function () {
        onSaved("站点参数已保存", savePatrolStationParams(station.id, {
          defaultDesc: desc.value,
          serviceAreaDurationMin: settings.serviceAreaDurationMin,
          overloadDurationMin: settings.overloadDurationMin,
          tollActions: { enabled: enabled.value ? enabled.value === "on" : null, order: order }
        }, scope), renderStations);
      }));
      actions.appendChild(button("恢复默认", "btn btn-sm btn-outline", function () {
        onSaved("已恢复站点默认设置", resetPatrolStationParams(station.id, scope), renderStations);
      }));
    }

    function durationField(parent, label, value) {
      var input = control("input", value);
      input.type = "text";
      input.inputMode = "numeric";
      input.placeholder = "留空时沿用原默认时长";
      App.NumericInputs?.bindIntegerField(input, {});
      return field(parent, label, input);
    }

    function renderStations() {
      stationPanel.textContent = "";
      var card = document.createElement("div");
      card.className = "card section-stack";
      var heading = document.createElement("strong");
      heading.textContent = "默认时长设置";
      card.appendChild(heading);
      var defaults = getPatrolDurationDefaults(scope);
      var toll = durationField(card, "收费站默认时长（分钟）", defaults.overloadDurationMin);
      var service = durationField(card, "服务区默认时长（分钟）", defaults.serviceAreaDurationMin);
      card.appendChild(button("保存默认时长", "btn btn-sm btn-primary", function () {
        var overloadMinutes = parseServiceAreaDuration(toll.value);
        var serviceMinutes = parseServiceAreaDuration(service.value);
        if ((toll.value.trim() && overloadMinutes === null) || (service.value.trim() && serviceMinutes === null)) {
          App.UI.showToast(SERVICE_AREA_DURATION_HINT, "warning");
          return;
        }
        onSaved("默认时长已保存", savePatrolDurationDefaults({
          overloadDurationMin: overloadMinutes, serviceAreaDurationMin: serviceMinutes
        }, scope), renderStations);
      }));
      stationPanel.appendChild(card);
      if (!stations.length) {
        stationPanel.appendChild(App.UI.createEmptyState("当前中队暂无巡查站点", "请先配置巡查路线或站点。"));
        return;
      }
      stations.forEach(function (station) {
        var card = document.createElement("div");
        card.className = "card section-stack";
        var open = station.id === editingStationId;
        var line = station.lineCode || station.lineId;
        var duplicateName = line && stations.some(function (row) { return row.id !== station.id && row.name === station.name; });
        var heading = button(station.name + (duplicateName ? "（" + line + "）" : ""), "btn btn-sm btn-outline", function () {
          editingStationId = open ? "" : station.id;
          renderStations();
        });
        heading.setAttribute("aria-expanded", String(open));
        card.appendChild(heading);
        if (open) renderStationEditor(card, station);
        stationPanel.appendChild(card);
      });
    }

    function stationSelect(parent, label, value) {
      var select = control("select");
      addOption(select, "", "请选择站点");
      stations.forEach(function (station) {
        var line = station.lineCode || station.lineId;
        addOption(select, station.id, station.name + (line ? "（" + line + "）" : ""));
      });
      select.value = stationById.has(value) ? value : "";
      return field(parent, label, select);
    }

    function renderTaskEditor(parent, task) {
      var title = field(parent, "专项名称", control("input", task.title));
      var directions = route.getSegmentDirectionOptions(scope);
      var direction = control("select");
      if (task.id && !task.direction) addOption(direction, "", "沿用原方向规则");
      directions.forEach(function (option) { addOption(direction, option.code, option.label); });
      var savedDirection = directions.find(function (option) {
        return option.code === task.direction || option.label === task.direction;
      });
      if (task.direction && !savedDirection) addOption(direction, task.direction, task.direction);
      direction.value = savedDirection?.code || task.direction || (task.id ? "" : directions[0]?.code || "");
      field(parent, "行驶方向", direction);
      var stake = field(parent, "桩号", control("input", task.stake));
      stake.placeholder = "如 2689250 → K2689+250";
      App.NumericInputs?.bindStakeField(stake, { mode: "single" });
      var intervalHint = document.createElement("p");
      intervalHint.className = "pr-segment-interval-hint";
      intervalHint.setAttribute("aria-live", "polite");
      parent.appendChild(intervalHint);
      var manual = document.createElement("div");
      parent.appendChild(manual);
      var from = stationSelect(manual, "起始站点", task.fromStationId);
      var to = stationSelect(manual, "结束站点", task.toStationId);
      var composing = false;
      function refreshInterval() {
        var interval = route.locatePatrolSegment(stake.value, direction.value, scope, stations);
        manual.hidden = Boolean(interval) || (!stake.value.trim() && !task.id);
        var text = interval ? "自动归属区间：" + interval.from.name + " → " + interval.to.name :
          manual.hidden ? "输入桩号后自动定位区间。" : "无法自动定位，请手动选择起止站点。";
        if (intervalHint.textContent !== text) intervalHint.textContent = text;
        return interval;
      }
      stake.addEventListener("compositionstart", function () { composing = true; });
      stake.addEventListener("compositionend", function () { composing = false; refreshInterval(); });
      stake.addEventListener("input", function (event) { if (!composing && !event.isComposing) refreshInterval(); });
      stake.addEventListener("focusout", refreshInterval);
      direction.addEventListener("change", refreshInterval);
      refreshInterval();
      var twoWay = checkbox("双向生效", task.bidirectional === true, parent);
      var timeRange = checkbox("记录到达与结束时间（可选）", task.enableTimeRange, parent);
      var durationBox = document.createElement("div");
      parent.appendChild(durationBox);
      var duration = durationField(durationBox, "默认时长（分钟）", task.defaultDurationMin);
      durationBox.hidden = !timeRange.checked;
      timeRange.addEventListener("change", function () { durationBox.hidden = !timeRange.checked; });
      var desc = field(parent, "默认说明", control("textarea", task.defaultDesc));
      desc.classList.add("pr-segment-task-description");
      var actions = actionRow(parent);
      actions.appendChild(button("保存专项", "btn btn-sm btn-primary", function () {
        if (composing) return;
        var interval = refreshInterval();
        if (!title.value.trim()) {
          App.UI.showToast("请填写专项名称", "warning");
          return;
        }
        if ((!stake.value.trim() && !task.id) || (stake.value.trim() && parsePatrolStakeM(stake.value) === null)) {
          App.UI.showToast("请输入有效桩号，例如 K2689+250", "warning");
          stake.focus();
          return;
        }
        if (!interval && (!from.value || !to.value || from.value === to.value)) {
          App.UI.showToast("请选择两个不同的站点", "warning");
          return;
        }
        var minutes = timeRange.checked ? parseServiceAreaDuration(duration.value) : null;
        if (timeRange.checked && duration.value.trim() && minutes === null) {
          App.UI.showToast(SERVICE_AREA_DURATION_HINT, "warning");
          duration.focus();
          return;
        }
        onSaved("专项工作已保存", saveSegmentTask({
          id: task.id, direction: direction.value,
          fromStationId: interval?.from.id || from.value, toStationId: interval?.to.id || to.value,
          bidirectional: twoWay.checked, title: title.value, defaultDesc: desc.value, enabled: task.enabled !== false,
          stake: stake.value, enableTimeRange: timeRange.checked, defaultDurationMin: minutes
        }, scope), function () { editingTask = null; renderTasks(); });
      }));
      actions.appendChild(button("取消", "btn btn-sm btn-outline", function () { editingTask = null; renderTasks(); }));
    }

    function renderTasks() {
      taskPanel.textContent = "";
      var add = button("新增专项", "btn btn-sm btn-primary", function () { editingTask = {}; renderTasks(); });
      add.disabled = stations.length < 2;
      taskPanel.appendChild(add);
      var tasks = getSegmentTasks(scope);
      if (!tasks.length && !editingTask) {
        taskPanel.appendChild(App.UI.createEmptyState("暂无站点间专项工作",
          add.disabled ? "配置至少两个站点后即可新增专项。" : "选择方向并输入桩号，设置巡查途中要完成的工作。"));
      }
      if (editingTask && !editingTask.id) {
        var form = document.createElement("div");
        form.className = "card section-stack";
        renderTaskEditor(form, editingTask);
        taskPanel.appendChild(form);
      }
      tasks.forEach(function (task) {
        var card = document.createElement("div");
        card.className = "card section-stack";
        var title = document.createElement("strong");
        title.textContent = task.title + (task.stake ? " · " + task.stake : "");
        var path = document.createElement("small");
        path.className = "text-muted";
        path.textContent = (stationById.get(task.fromStationId)?.name || "未配置站点") +
          (task.bidirectional ? " ↔ " : " → ") + (stationById.get(task.toStationId)?.name || "未配置站点") +
          (task.enabled ? " · 已启用" : " · 已停用");
        card.append(title, path);
        if (editingTask?.id === task.id) renderTaskEditor(card, task);
        else {
          var actions = actionRow(card);
          actions.appendChild(button("编辑", "btn btn-sm btn-outline", function () { editingTask = task; renderTasks(); }));
          actions.appendChild(button(task.enabled ? "停用" : "启用", "btn btn-sm btn-outline", function () {
            onSaved(task.enabled ? "专项已停用" : "专项已启用",
              saveSegmentTask(Object.assign({}, task, { enabled: !task.enabled }), scope), renderTasks);
          }));
          actions.appendChild(button("删除", "btn btn-sm btn-outline", async function () {
            if (!await App.UI.confirmDialog("删除专项工作", "确定删除「" + task.title + "」？", { danger: true })) return;
            onSaved("专项已删除", deleteSegmentTask(task.id, scope), renderTasks);
          }));
        }
        taskPanel.appendChild(card);
      });
    }

    function activate(index) {
      tabItems.forEach(function (item, i) {
        item.panel.hidden = index !== i;
        item.button.className = index === i ? "btn btn-sm btn-primary" : "btn btn-sm btn-outline";
        item.button.setAttribute("aria-selected", String(index === i));
      });
    }
    tabItems.forEach(function (item, i) {
      item.button = button(item.label, "", function () { activate(i); });
      item.button.id = item.id + "-tab";
      item.button.setAttribute("role", "tab");
      item.button.setAttribute("aria-controls", item.id);
      item.panel.id = item.id;
      item.panel.className = "section-stack";
      item.panel.setAttribute("role", "tabpanel");
      item.panel.setAttribute("aria-labelledby", item.button.id);
      tabs.appendChild(item.button);
    });
    body.append(tabs, stationPanel, taskPanel);
    renderStations();
    renderTasks();
    activate(0);
    App.UI.openModal({ title: "巡查站点与专项库", bodyEl: body });
  }

  function getStationRuleScope(scope) {
    var project = App.ProjectConfig;
    var active = project && project.getScopeFilter ? project.getScopeFilter() : {};
    if (!scope) return active;
    return {
      orgId: scope.orgId || active.orgId,
      projectId: scope.projectId || active.projectId,
      squadId: scope.squadId || active.squadId
    };
  }

  function stationRuleMatchesScope(rule, scope) {
    return ["orgId", "projectId", "squadId"].every(function (key) {
      return !rule[key] || rule[key] === scope[key];
    });
  }

  function isExactStationRuleScope(rule, scope) {
    return ["orgId", "projectId", "squadId"].every(function (key) {
      return (rule[key] || "") === (scope[key] || "");
    });
  }

  function getTollGateRules(scopeArg) {
    var scope = getStationRuleScope(scopeArg);
    var stored = readStoreSection("tollGateRules", null, ensureBuiltinTollGateRules)
      .filter(function (rule) { return rule && stationRuleMatchesScope(rule, scope); });
    var defaults = BUILTIN_SERVICE_RULES.filter(function (rule) {
      return stationRuleMatchesScope(rule, scope) && !stored.some(function (saved) {
        return saved.id === rule.id || (!saved.deleted && saved.nodeType === rule.nodeType && saved.name === rule.name);
      });
    });
    return stored.concat(defaults).filter(function (rule) { return !rule.deleted; });
  }

  function getStationRule(name, nodeType, scope) {
    var target = String(name || "").trim();
    var type = nodeType || "toll_gate";
    var stripped = target.replace(/(收费站|站)$/, "");
    var rules = getTollGateRules(scope);
    var matches = rules.filter(function (r) {
      return r.nodeType === type && (r.name === target || r.name.replace(/(收费站|站)$/, "") === stripped);
    });
    var scopeFilter = type === "service_area" ? getStationRuleScope(scope) : null;
    var scopedServiceRule = scopeFilter && matches.find(function (rule) { return isExactStationRuleScope(rule, scopeFilter); });
    return scopedServiceRule || matches.find(function (rule) { return rule.squadId; }) || matches[0] ||
      { name: target, nodeType: type, allowUturn: type !== "service_area" };
  }

  function saveTollGateRule(rule) {
    if (!rule || typeof rule !== "object") return null;
    var s = loadRawStore();
    var list = Array.isArray(s.tollGateRules) ? s.tollGateRules.slice() : [];
    var now = Date.now();
    var incomingId = String(rule.id || "").trim();
    var idx = incomingId ? list.findIndex(function (x) { return x && x.id === incomingId; }) : -1;
    var scope = getStationRuleScope();
    var scopedRule = incomingId ? rule : Object.assign({}, scope, rule);
    if (idx < 0 && !incomingId && rule.name) {
      var nm = String(rule.name).trim();
      idx = list.findIndex(function (x) {
        return x && !x.deleted && x.name === nm && x.nodeType === (rule.nodeType || "toll_gate") &&
          ["orgId", "projectId", "squadId"].every(function (key) { return x[key] === scopedRule[key]; });
      });
    }
    var norm = normalizeTollGateRule(Object.assign({}, scopedRule, {
      id: idx >= 0 ? list[idx].id : (incomingId || ("tgr_u_" + now.toString(36) + "_" + Math.floor(Math.random() * 1000))),
      updatedAt: now,
      deleted: false
    }), list.length);
    if (!norm) return null;
    if (idx >= 0) list[idx] = norm;
    else list.push(norm);
    s.tollGateRules = list;
    return saveRawStore(s, { requireWrite: true }) ? norm : null;
  }

  function getServiceAreaDefaultDuration(name, scopeArg) {
    var scope = getStationRuleScope(scopeArg);
    var context = App.ProjectConfig?.getActiveProjectContext?.(undefined, scope.squadId);
    return getStationRule(name, "service_area", scope).defaultCheckDurationMinutes ??
      parseServiceAreaDuration(context?.activeSquad?.defaultCheckDurationMinutes) ??
      parseServiceAreaDuration(context?.config?.defaultCheckDurationMinutes) ??
      SERVICE_AREA_DEFAULT_DURATION_MINUTES;
  }

  /** 保存当前作用域的服务区默认时长，保留已有站点规则。 */
  function saveServiceAreaDefaultDuration(name, value, scopeArg) {
    var minutes = parseServiceAreaDuration(value);
    if (minutes === null || !String(name || "").trim()) return null;
    var scope = getStationRuleScope(scopeArg);
    var rule = getStationRule(name, "service_area", scope);
    var isScopedRule = isExactStationRuleScope(rule, scope);
    return saveTollGateRule(Object.assign({}, rule, scope, {
      id: isScopedRule ? rule.id : undefined,
      isBuiltin: isScopedRule && rule.isBuiltin,
      defaultCheckDurationMinutes: minutes
    }));
  }

  function deleteTollGateRule(id) {
    var cleanId = String(id || "").trim();
    if (!cleanId) return false;
    var s = loadRawStore();
    var list = Array.isArray(s.tollGateRules) ? s.tollGateRules.slice() : [];
    var idx = list.findIndex(function (x) { return x && x.id === cleanId; });
    if (idx < 0 || list[idx].isBuiltin) return false;
    list[idx] = Object.assign({}, list[idx], { deleted: true, updatedAt: Date.now() });
    s.tollGateRules = list;
    return Boolean(saveRawStore(s, { requireWrite: true }));
  }

  function resetTollGateRules() {
    var s = loadRawStore();
    var scope = getStationRuleScope();
    s.tollGateRules = ensureBuiltinTollGateRules((s.tollGateRules || []).filter(function (rule) {
      return rule && !stationRuleMatchesScope(rule, scope);
    }));
    return saveRawStore(s, { requireWrite: true }) ? getTollGateRules() : null;
  }

  App.CustomDB = {
    getMobileSquadConfig: getMobileSquadConfig,
    saveMobileSquadConfig: saveMobileSquadConfig,
    getDefaultMobileTemplates: function () { return Object.assign({}, MOBILE_SQUAD_TEMPLATES); },
    getVmsConfig: getVmsConfig,
    getVmsScopeKey: scopedConfigKey,
    parseVmsStake: parseVmsStake,
    buildVmsBoardFields: buildVmsBoardFields,
    normalizeVmsShift: normalizeVmsShift,
    saveVmsConfig: saveVmsConfig,
    saveVmsBoard: saveVmsBoard,
    deleteVmsBoard: deleteVmsBoard,
    setVmsPhrases: function (phrases) { return saveVmsConfig({ phrases: phrases }); },
    saveVmsPhrase: saveVmsPhrase,
    deleteVmsPhrase: deleteVmsPhrase,
    getVmsDay: getVmsDay,
    saveVmsDay: saveVmsDay,
    setVmsReminder: function (date, enabled) {
      return updateVmsDay(date, function (day) {
        day.reminderUpdatedAt = Math.max(day.updatedAt, day.reminderUpdatedAt + 1);
        day.manualReminder = enabled === true;
        return day;
      });
    },
    saveVmsItem: saveVmsItem,
    revokeVmsItem: revokeVmsItem,
    STORAGE_KEY: STORAGE_KEY,
    BUILTIN_STATION_RULES: BUILTIN_STATION_RULES,
    getTollGateRules: getTollGateRules,
    parsePatrolStakeM: parsePatrolStakeM,
    parseUturnStakeM: parsePatrolStakeM,
    normalizeUturnStake: normalizeUturnStake,
    createUturnStakeInput: createUturnStakeInput,
    getStationRule: getStationRule,
    getPatrolActionTemplates: function () { return actionTemplates; },
    getStationActionIds: getStationActionIds,
    saveTollGateRule: saveTollGateRule,
    parseServiceAreaDuration: parseServiceAreaDuration,
    getServiceAreaDefaultDuration: getServiceAreaDefaultDuration,
    saveServiceAreaDefaultDuration: saveServiceAreaDefaultDuration,
    SERVICE_AREA_DURATION_HINT: SERVICE_AREA_DURATION_HINT,
    SERVICE_AREA_DEFAULT_DURATION_MINUTES: SERVICE_AREA_DEFAULT_DURATION_MINUTES,
    deleteTollGateRule: deleteTollGateRule,
    resetTollGateRules: resetTollGateRules,
    getRoadTagDefs: getRoadTagDefs,
    getRoadFeatureZones: getRoadFeatureZones,
    getStakeAnchors: getStakeAnchors,
    getDriverClaims: getDriverClaims,
    openPatrolStationLibrary: openPatrolStationLibrary,
    getPatrolDurationDefaults: getPatrolDurationDefaults,
    savePatrolDurationDefaults: savePatrolDurationDefaults,
    getPatrolStationParams: getPatrolStationParams,
    savePatrolStationParams: savePatrolStationParams,
    resetPatrolStationParams: resetPatrolStationParams,
    getSegmentTasks: getSegmentTasks,
    savePatrolSegmentTaskResult: savePatrolSegmentTaskResult,
    saveSegmentTask: saveSegmentTask,
    deleteSegmentTask: deleteSegmentTask,
    getPatrolRouteTemplates: getPatrolRouteTemplates,
    getPatrolRouteRuns: getPatrolRouteRuns,
    getSquadLiveStatus: getSquadLiveStatus,
    getSquadLiveStatuses: getSquadLiveStatuses,
    setSquadLiveStatus: setSquadLiveStatus,
    normalizeSquadLiveStatus: normalizeSquadLiveStatus,
    mergeSquadLiveStatusesMap: mergeSquadLiveStatusesMap,
    normalizeNodesSummary: normalizeNodesSummary,
    saveRoadTagDefs: saveRoadTagDefs,
    saveRoadFeatureZones: saveRoadFeatureZones,
    saveStakeAnchors: saveStakeAnchors,
    saveDriverClaims: saveDriverClaims,
    saveDriverClaim: saveDriverClaim,
    deleteDriverClaim: deleteDriverClaim,
    savePatrolRouteTemplate: savePatrolRouteTemplate,
    deletePatrolRouteTemplate: deletePatrolRouteTemplate,
    savePatrolRouteRun: savePatrolRouteRun,
    deletePatrolRouteRun: deletePatrolRouteRun,
    normalizeDriverClaim: normalizeDriverClaimBasic,
    GROUPS: GROUPS,
    SCHEMA: SCHEMA,
    BUILTIN_REPORT_TEMPLATES: BUILTIN_REPORT_TEMPLATES,
    BUILTIN_DESCRIPTION_TEMPLATES: BUILTIN_DESCRIPTION_TEMPLATES,
    REPORT_PLACEHOLDERS: REPORT_PLACEHOLDERS,
    getList: getList,
    setList: setList,
    resetList: resetList,
    getTables: getTables,
    saveTables: saveTables,
    getReportTemplates: getReportTemplates,
    saveReportTemplate: saveReportTemplate,
    getDutyQuickSetting: getDutyQuickSetting,
    getDutyLaneEntries: getDutyLaneEntries,
    saveDutyQuickSetting: saveDutyQuickSetting,
    openDutyLaneManager: openDutyLaneManager,
    openDutyPositionManager: function (scope) { openDutyWordManager("positions", scope); },
    addDutyPosition: addDutyPosition,
    DUTY_ROADSIDE_POSITIONS: DUTY_ROADSIDE_POSITIONS,
    deleteReportTemplate: deleteReportTemplate,
    restoreBuiltinTemplate: restoreBuiltinTemplate,
    moveReportTemplate: moveReportTemplate,
    renderReportTemplate: renderReportTemplate,
    exportPayload: exportPayload,
    mergePayload: mergePayload,
    getSummaryStats: getSummaryStats,
    openManagerModal: openManagerModal
  };
})(window);
