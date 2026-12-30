/**
 * 巡查路线打卡与记录（App.PatrolRouteUI）
 * - 数据独立存放在 luzheng_custom_db_v1（patrolRouteTemplates / patrolRouteRuns），随 payload.customDb 墓碑增量合并
 * - 只存 issues / constructions 的 ID 引用，严禁复制业务数据；严禁污染 getSummaryStats() / 施工统计 / 交班报告 / 实时看板 KPI
 * - 零百度 AK 依赖，纯离线可用；全部用户文本使用 textContent 渲染防 XSS；删除走 App.UI.confirmDialog()
 * - 按《广东省公路路政巡查记录表》内部现行格式原样执行，不加多余纠偏、强制重排、说明性脚注或必填拦截
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  // ==================== 内置模板（不含真实姓名、车牌、案号） ====================

  var BASE_TEMPLATES = {
    takeover: "{开始时间}与{上一班}人员交接班，上班，检查车辆装备齐全完好。",
    depart: "{开始时间}从四会中心站出发往{方向}开始巡查。",
    return_standby: "{开始时间}到达四会中心站，沿途路况正常，待命。",
    off_duty: "{结束时间}与{下一班}人员交接班，下班。",
    return_handover: "{开始时间}到达四会中心站，沿途路况正常，与{下一班}人员交接班，下班。"
  };

  var TOLL_GATE_MODES = [
    { key: "pass", label: "直行通过", tpl: "{开始时间}到达{节点}，沿途路况正常。" },
    { key: "refuse_overload", label: "入口拒超", tpl: "{开始时间}到达{节点}，沿途路况正常，收费站已落实入口拒超工作，{结束时间}结束检查。" },
    {
      key: "plaza_and_refuse",
      label: "外广场+拒超",
      tpl: "{开始时间}到达{节点}，沿途路况正常，外出检查{节点}外广场连接线，{子项结束时间}结束检查，收费站已落实入口拒超工作，{结束时间}结束检查。"
    },
    { key: "uturn", label: "掉头换向", tpl: "{开始时间}到达{节点}，沿途路况正常，掉头往{新方向}巡查。" },
    {
      key: "assist_refuse_uturn",
      label: "驻点协助拒超",
      tpl: "{开始时间}到达{节点}，沿途路况正常，当班人员在现场协助开展入口拒超工作，{结束时间}结束拒超工作，掉头往{新方向}巡查。"
    }
  ];
  var TOLL_GATE_MODE_MAP = {};
  TOLL_GATE_MODES.forEach(function (m) { TOLL_GATE_MODE_MAP[m.key] = m; });

  var SERVICE_AREA_TPL = "{开始时间}开始检查{节点}，{卫生范围}良好，{停放前缀}车辆停放有序，危运车辆临时停车位秩序正常，值班人员在岗。充电站设施设备外观未发生损毁、故障、场地沉降情况，污水处理设备运行正常，已按要求落实垃圾分类工作。部省站三级调度平台在线情况正常{服务区施工句}。{结束时间}结束检查。";

  var SPECIAL_CHECK_TEMPLATES = [
    { key: "jiaoyuan_bridge", label: "蕉园分离桥控制区", tpl: "{开始时间}巡查至广州方向K2689+250，检查蕉园分离桥右侧建筑控制区，无异常情况。" },
    { key: "beijiang_gx", label: "北江特大桥（往广西）", tpl: "{开始时间}巡查至广西方向北江特大桥，未发现北江特大桥跨越河道上游500米范围内异常情况。" },
    { key: "beijiang_gz", label: "北江特大桥（往广州）", tpl: "{开始时间}巡查至广州方向北江特大桥，未发现北江特大桥跨越河道下游3000米范围内异常情况。" },
    { key: "tunnel_bc_start", label: "隧道广播开始", tpl: "{开始时间}巡查至广西方向K2670+000，开始对K2658+639-K2670+000辖区路段沿线隧道广播播报进行检查。" },
    { key: "tunnel_bc_end", label: "隧道广播结束", tpl: "{结束时间}巡查至广州方向K2670+000，结束K2658+639-K2670+000辖区路段沿线隧道广播播报检查。" }
  ];

  var EXTRA_TEMPLATES = {
    construction_check: "{开始时间}巡查至{方向}{桩号}{施工单位}{施工项目}施工现场，现场封闭{封闭车道}，{通行车道}可通行，经检查，许可证件真实有效，施工符合方案要求，现场秩序情况正常，{结束时间}结束检查。",
    obstacle: "{接报时间}接监控中心来电，{方向}{路段}有障碍物，接报后立即从{出发地}前往现场清理。{开始时间}巡查至{方向}{桩号}，发现并清理{车道}{障碍物}{数量}处。",
    accident: "{接报时间}接监控中心来电，{地点}发生交通事故，接报后当班人员立即从{出发地}出发前往现场处理。{开始时间}到达现场，发现{车牌号}{车型}因{事故原因}撞向{碰撞部位}导致损坏公路路产，当班人员立即做好安全围蔽措施，封闭{围蔽部位}并在现场警戒。{交警到场时间}{交警单位}到达现场，经与当事人现场勘查和拍照取证，事故{伤亡情况}，有路产受损，车辆{车损程度}，受损路产包括：{受损清单}，路产损失共计{金额}元，{结束时间}现场处理完毕，解封{解封部位}，交通恢复正常。",
    mobile_team: "{报备时间}接机动班组来电，{出发时间}机动班组{人员}驾驶{车牌号}从四会中心站出发，对{路段}开展巡查，{归队时间}归队，巡查里程{里程}公里。"
  };

  var EQUIPMENT_FIELDS = [
    { key: "plateNo", label: "车牌" },
    { key: "vehicleCond", label: "车况" },
    { key: "mileageStart", label: "接班公里数" },
    { key: "mileageEnd", label: "交班公里数" },
    { key: "cones", label: "交通锥" },
    { key: "signs", label: "标志牌" },
    { key: "arrowBoard", label: "电子导向牌" },
    { key: "extinguisher", label: "灭火器" },
    { key: "ruler", label: "直(皮)尺" },
    { key: "calculator", label: "计算器" },
    { key: "ipad", label: "Ipad" },
    { key: "camera", label: "照相机" },
    { key: "printer", label: "车载打印机" },
    { key: "rangefinder", label: "测距仪" },
    { key: "legalDocs", label: "法律文书齐全/缺省" },
    { key: "mobilePhone", label: "移动电话" },
    { key: "walkie", label: "对讲机(数量及编号)" },
    { key: "jumperCable", label: "搭桥线" },
    { key: "towRope", label: "拖车绳" },
    { key: "firstAidKit", label: "药箱" },
    { key: "flashlight", label: "强光手电" },
    { key: "shovel", label: "铁铲" },
    { key: "remark", label: "备注" }
  ];

  // ==================== 两套按需导入示例路线框架（未知桩号留空） ====================

  function buildExampleTemplate(kind, squadId) {
    var sq = squadId || getCurrentSquadId();
    var now = Date.now();
    if (kind === "gz_first") {
      return {
        id: "prt_ex_gz_" + now.toString(36),
        squadId: sq,
        name: "示例① 先往广州（顺时针）",
        headerRouteLines: ["1.二广高速（黄田至云东海段）四会中心站--云东海--黄田--四会中心站"],
        nodes: [
          { nodeId: "gz_1", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "depart", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.depart },
          { nodeId: "gz_2", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_3", name: "唐家站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "plaza_and_refuse", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[2].tpl },
          { nodeId: "gz_4", name: "云东海站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "down", stake: "", stakeM: null, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
          { nodeId: "gz_5", name: "唐家站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_6", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_7", name: "龙甫服务区北区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
          { nodeId: "gz_8", name: "四会西站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "refuse_overload", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[1].tpl },
          { nodeId: "gz_9", name: "黄田站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "up", stake: "", stakeM: null, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
          { nodeId: "gz_10", name: "龙甫服务区南区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
          { nodeId: "gz_11", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "return_standby", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.return_standby }
        ],
        updatedAt: now,
        deleted: false
      };
    }
    return {
      id: "prt_ex_gx_" + now.toString(36),
      squadId: sq,
      name: "示例② 先往广西（逆时针）",
      headerRouteLines: ["1.二广高速（黄田至云东海段）四会中心站--黄田--云东海--四会中心站"],
      nodes: [
        { nodeId: "gx_1", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "depart", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.depart },
        { nodeId: "gx_2", name: "龙甫服务区北区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
        { nodeId: "gx_3", name: "四会西站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "refuse_overload", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[1].tpl },
        { nodeId: "gx_4", name: "黄田站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "up", stake: "", stakeM: null, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
        { nodeId: "gx_5", name: "龙甫服务区南区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
        { nodeId: "gx_6", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
        { nodeId: "gx_7", name: "唐家站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "plaza_and_refuse", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[2].tpl },
        { nodeId: "gx_8", name: "云东海站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "down", stake: "", stakeM: null, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
        { nodeId: "gx_9", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
        { nodeId: "gx_10", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "return_standby", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.return_standby }
      ],
      updatedAt: now,
      deleted: false
    };
  }

  // ==================== 纯时间与模板渲染函数 ====================

  function formatIsoWithOffset(ms) {
    var num = Number(ms);
    if (!isFinite(num) || num <= 0) num = Date.now();
    var bj = new Date(num + 8 * 3600 * 1000);
    return bj.getUTCFullYear() + "-" +
      String(bj.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(bj.getUTCDate()).padStart(2, "0") + "T" +
      String(bj.getUTCHours()).padStart(2, "0") + ":" +
      String(bj.getUTCMinutes()).padStart(2, "0") + ":00+08:00";
  }

  function parseTimeMs(val) {
    if (!val && val !== 0) return 0;
    if (typeof val === "number") return isFinite(val) && val > 0 ? val : 0;
    var s = String(val).trim();
    if (!s) return 0;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
      s = s + (s.length === 16 ? ":00" : "") + "+08:00";
    }
    var ms = Date.parse(s);
    return isFinite(ms) && ms > 0 ? ms : 0;
  }

  function toDateTimeLocalStr(val) {
    var ms = parseTimeMs(val);
    return ms ? formatIsoWithOffset(ms).slice(0, 16) : "";
  }

  function formatCNTime(val) {
    var ms = parseTimeMs(val);
    if (!ms) {
      var m = String(val || "").match(/(\d{1,2})[:时](\d{2})/);
      if (m) return String(m[1]).padStart(2, "0") + "时" + m[2] + "分";
      return "";
    }
    var bj = new Date(ms + 8 * 3600 * 1000);
    return String(bj.getUTCHours()).padStart(2, "0") + "时" + String(bj.getUTCMinutes()).padStart(2, "0") + "分";
  }

  function dirToLabel(dir) {
    var s = String(dir || "").trim();
    if (s === "up" || s === "广州方向" || s === "往广州方向") return "广州方向";
    if (s === "down" || s === "广西方向" || s === "往广西方向") return "广西方向";
    if (s === "both" || s === "双向") return "双向";
    return s.replace(/^往/, "");
  }

  function oppositeDir(dir) {
    var lbl = dirToLabel(dir);
    if (lbl === "广州方向") return "广西方向";
    if (lbl === "广西方向") return "广州方向";
    return lbl || "广州方向";
  }

  function defaultServiceAreaFlags(name, existing) {
    var ex = existing && typeof existing === "object" ? existing : {};
    var isNorth = /北区/.test(String(name || ""));
    return {
      hygieneScope: ex.hygieneScope !== undefined && ex.hygieneScope !== "" ? ex.hygieneScope : (isNorth ? "场区、大堂及公共卫生间卫生" : "卫生"),
      parkPrefix: ex.parkPrefix !== undefined ? ex.parkPrefix : (isNorth ? "场区" : ""),
      lngConstructionEnclosed: Boolean(ex.lngConstructionEnclosed)
    };
  }

  /**
   * 模板安全渲染：
   * - 时间占位符统一格式化为中文 HH时mm分（如 01时22分）
   * - 未知占位符原样保留，绝不报错
   */
  function renderNodeNoteTemplate(tpl, ctx) {
    var raw = typeof tpl === "string" ? tpl : "";
    if (!raw) return "";
    var c = ctx && typeof ctx === "object" ? ctx : {};
    var saFlags = c.serviceAreaFlags && typeof c.serviceAreaFlags === "object"
      ? c.serviceAreaFlags
      : defaultServiceAreaFlags(c.name || c.node || "");
    var map = {
      "日期": c.date || "",
      "开始时间": c.arrivedAt ? formatCNTime(c.arrivedAt) : (c.startTime || "{开始时间}"),
      "结束时间": c.leftAt ? formatCNTime(c.leftAt) : (c.endTime || "{结束时间}"),
      "子项结束时间": c.subLeftAt ? formatCNTime(c.subLeftAt) : (c.subEndTime || "{子项结束时间}"),
      "接报时间": c.reportAt ? formatCNTime(c.reportAt) : (c.reportTime || "{接报时间}"),
      "节点": c.name || c.node || "",
      "掉头状态": c.didUturn ? "掉头" : "",
      "方向": c.direction ? (String(c.direction).indexOf("往") === 0 ? c.direction : c.direction) : "",
      "新方向": c.newDirection || (c.didUturn ? oppositeDir(c.direction) : (c.direction || "")),
      "路段": c.section || "",
      "施工摘要": c.constructionSummary || "",
      "事件摘要": c.issueSummary || "",
      "卫生范围": saFlags.hygieneScope || "卫生",
      "停放前缀": saFlags.parkPrefix !== undefined ? saFlags.parkPrefix : "",
      "服务区施工句": saFlags.lngConstructionEnclosed ? "，场区正在进行LNG加气站建设施工，现场已做好围蔽" : ""
    };
    return raw.replace(/\{([^{}]+)\}/g, function (full, key) {
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        return String(map[key]);
      }
      return full;
    });
  }

  // ==================== 路段施工 / 事件区间去重吸附 ====================

  function matchDirCompat(recordDir, legDir) {
    if (!legDir || legDir === "both" || legDir === "双向") return true;
    var rd = String(recordDir || "").trim();
    if (!rd || rd === "both" || rd === "双向") return true;
    return dirToLabel(rd) === dirToLabel(legDir);
  }

  function resolveRecordTimeMs(rec) {
    if (!rec) return 0;
    var ts = Number(rec.checkedAtMs || rec.createdAt || rec.updatedAt || 0);
    if (isFinite(ts) && ts > 1e11) return ts;
    var p = parseTimeMs(rec.foundAt || rec.checkedAt || rec.createdAt || rec.date || "");
    return p || 0;
  }

  /**
   * 匹配单个路段 [prevArrivedAt, currArrivedAt] 内的施工与事件建议挂接项。
   * - 排除 deleted: true 墓碑
   * - 跨午夜安全（基于绝对时间戳）
   * - 通过 alreadyMatchedIds 去重，保证同一记录不会被自动塞入多段
   * - 绝不修改原 issues / constructions 数组或元素
   */
  function matchLegRecords(legCtx, issues, constructions, alreadyMatchedIds) {
    var ctx = legCtx || {};
    var startMs = parseTimeMs(ctx.prevArrivedAt);
    var endMs = parseTimeMs(ctx.currArrivedAt);
    var legDir = ctx.direction || "both";
    var used = alreadyMatchedIds instanceof Set ? alreadyMatchedIds : new Set(Array.isArray(alreadyMatchedIds) ? alreadyMatchedIds : []);
    var excluded = new Set(Array.isArray(ctx.excludedIds) ? ctx.excludedIds : []);
    var manualIssues = new Set(Array.isArray(ctx.linkedIssueIds) ? ctx.linkedIssueIds : []);
    var manualCons = new Set(Array.isArray(ctx.linkedConstructionIds) ? ctx.linkedConstructionIds : []);

    var matchedIssues = [];
    var matchedConstructions = [];

    function inTimeWindow(ms) {
      if (!startMs || !endMs || !ms) return false;
      var lo = Math.min(startMs, endMs);
      var hi = Math.max(startMs, endMs);
      return ms >= lo && ms <= hi;
    }

    (Array.isArray(issues) ? issues : []).forEach(function (ev) {
      if (!ev || ev.deleted || !ev.id) return;
      var idStr = String(ev.id);
      if (excluded.has(idStr)) return;
      if (manualIssues.has(idStr)) {
        matchedIssues.push(ev);
        return;
      }
      if (used.has(idStr)) return;
      var t = resolveRecordTimeMs(ev);
      if (inTimeWindow(t) && matchDirCompat(ev.direction || "", legDir)) {
        matchedIssues.push(ev);
        used.add(idStr);
      }
    });

    (Array.isArray(constructions) ? constructions : []).forEach(function (cs) {
      if (!cs || cs.deleted || !cs.id) return;
      var idStr = String(cs.id);
      if (excluded.has(idStr)) return;
      if (manualCons.has(idStr)) {
        matchedConstructions.push(cs);
        return;
      }
      if (used.has(idStr)) return;
      var t = resolveRecordTimeMs(cs);
      if (inTimeWindow(t) && matchDirCompat(cs.direction || "", legDir)) {
        matchedConstructions.push(cs);
        used.add(idStr);
      }
    });

    return {
      issues: matchedIssues,
      constructions: matchedConstructions,
      issueIds: matchedIssues.map(function (x) { return String(x.id); }),
      constructionIds: matchedConstructions.map(function (x) { return String(x.id); }),
      usedIds: used
    };
  }

  /**
   * 计算趟次各有效（未跳过）节点的自动行驶方向（遇掉头点后，下一段自动切换为新方向）。
   */
  function computeEffectiveDirections(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var curDir = "";
    return list.map(function (e) {
      if (!e || e.skipped) return e ? (e.direction || curDir) : curDir;
      var myDir = e.direction || curDir || "广州方向";
      curDir = e.didUturn ? oppositeDir(myDir) : dirToLabel(myDir);
      return myDir;
    });
  }

  // ==================== 导出生成器（无多余脚注） ====================

  function formatEntryLineText(e, seqNum) {
    var txt = String(e.note || "").trim();
    if (!txt) {
      txt = renderNodeNoteTemplate("{开始时间}到达{节点}，沿途路况正常。", e);
    }
    return "（" + seqNum + "）" + txt;
  }

  function exportPatrolRunText(run) {
    if (!run) return "";
    var lines = [];
    lines.push("《广东省公路路政巡查记录表》");
    if (run.shiftDate) lines.push("日期：" + run.shiftDate + (run.shiftType ? ("  班次：" + run.shiftType) : ""));
    if (run.weather || run.plateNo) {
      var meta = [];
      if (run.weather) meta.push("天气：" + run.weather);
      if (run.plateNo) meta.push("车牌：" + run.plateNo);
      lines.push(meta.join("  "));
    }
    if (run.inspectors || run.personTimes) {
      var pLine = [];
      if (run.inspectors) pLine.push("巡查人员：" + run.inspectors);
      if (run.personTimes) pLine.push("人次：" + run.personTimes);
      lines.push(pLine.join("  "));
    }
    if (run.mileageStart || run.mileageEnd || run.mileageTotal) {
      var mParts = [];
      if (run.mileageStart) mParts.push("接班" + run.mileageStart);
      if (run.mileageEnd) mParts.push("交班" + run.mileageEnd);
      if (run.mileageTotal) mParts.push("合计" + run.mileageTotal + "公里");
      lines.push("巡查里程：" + mParts.join(" / "));
    }
    var hLines = Array.isArray(run.headerRouteLines) ? run.headerRouteLines.filter(function (x) { return String(x || "").trim(); }) : [];
    if (hLines.length > 0) {
      lines.push("巡查线路：" + hLines.join("\n"));
    }
    var activeEntries = (Array.isArray(run.entries) ? run.entries : []).filter(function (e) { return e && !e.skipped; });
    activeEntries.forEach(function (e, idx) {
      lines.push(formatEntryLineText(e, idx + 1));
    });
    var ho = Array.isArray(run.handoverItems) ? run.handoverItems.filter(function (x) { return x && String(x.text || "").trim(); }) : [];
    if (ho.length > 0) {
      lines.push("移交跟进及其他事项：");
      ho.forEach(function (h) {
        lines.push((h.time ? (formatCNTime(h.time) + " ") : "") + String(h.text).trim());
      });
    } else {
      lines.push("移交跟进及其他事项：无");
    }
    return lines.join("\n");
  }

  function exportShiftReportText(runs) {
    var list = (Array.isArray(runs) ? runs : []).filter(function (r) { return r && !r.deleted; });
    if (list.length === 0) return "";
    if (list.length === 1) return exportPatrolRunText(list[0]);
    var first = list[0];
    var lines = [];
    lines.push("《广东省公路路政巡查记录表》");
    if (first.shiftDate) lines.push("日期：" + first.shiftDate + (first.shiftType ? ("  班次：" + first.shiftType) : ""));
    var headerSet = [];
    list.forEach(function (r) {
      (Array.isArray(r.headerRouteLines) ? r.headerRouteLines : []).forEach(function (hl) {
        var s = String(hl || "").trim();
        if (s && headerSet.indexOf(s) === -1) headerSet.push(s);
      });
    });
    if (headerSet.length > 0) lines.push("巡查线路：" + headerSet.join("\n"));
    var seq = 1;
    var hoAll = [];
    list.forEach(function (r) {
      (Array.isArray(r.entries) ? r.entries : []).forEach(function (e) {
        if (!e || e.skipped) return;
        lines.push(formatEntryLineText(e, seq));
        seq += 1;
      });
      (Array.isArray(r.handoverItems) ? r.handoverItems : []).forEach(function (h) {
        if (h && String(h.text || "").trim()) hoAll.push(h);
      });
    });
    if (hoAll.length > 0) {
      lines.push("移交跟进及其他事项：");
      hoAll.forEach(function (h) {
        lines.push((h.time ? (formatCNTime(h.time) + " ") : "") + String(h.text).trim());
      });
    } else {
      lines.push("移交跟进及其他事项：无");
    }
    return lines.join("\n");
  }

  // ==================== 数据读取辅助 ====================

  function getCurrentSquadId() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.squadId) return String(cfg.squadId);
      }
    } catch (_) {}
    return "squad_3";
  }

  function loadTemplates() {
    if (App.CustomDB && typeof App.CustomDB.getPatrolRouteTemplates === "function") {
      return App.CustomDB.getPatrolRouteTemplates().filter(function (t) { return t && !t.deleted; });
    }
    return [];
  }

  function loadRuns() {
    if (App.CustomDB && typeof App.CustomDB.getPatrolRouteRuns === "function") {
      return App.CustomDB.getPatrolRouteRuns().filter(function (r) { return r && !r.deleted; });
    }
    return [];
  }

  function getActiveRunBadge() {
    var runs = loadRuns();
    var active = runs.find(function (r) { return r.status === "active"; });
    if (!active) return null;
    var entries = (Array.isArray(active.entries) ? active.entries : []).filter(function (e) { return e && !e.skipped; });
    var done = entries.filter(function (e) { return Boolean(e.arrivedAt); }).length;
    return { runId: active.id, label: "巡查中 " + done + "/" + entries.length };
  }

  function createRunFromTemplate(tpl, opts) {
    var o = opts || {};
    var nowIso = formatIsoWithOffset(Date.now());
    var entries = (tpl.nodes || []).map(function (n, idx) {
      var saFlags = n.nodeType === "service_area" ? defaultServiceAreaFlags(n.name) : { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false };
      return {
        entryId: "e_" + Date.now().toString(36) + "_" + idx + "_" + Math.floor(Math.random() * 1000),
        nodeId: n.nodeId || "",
        entryType: n.nodeType || "toll_gate",
        name: n.name || "",
        arrivedAt: "",
        leftAt: "",
        subLeftAt: "",
        direction: dirToLabel(n.outDirection || "up"),
        didUturn: Boolean(n.defaultUturn),
        actionMode: n.defaultAction || "pass",
        serviceAreaFlags: saFlags,
        skipped: false,
        note: n.noteTemplate || "",
        geo: null,
        autoMatchedIssueIds: [],
        linkedIssueIds: [],
        linkedConstructionIds: [],
        excludedIds: []
      };
    });
    return {
      id: "prr_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 10000),
      squadId: getCurrentSquadId(),
      templateId: tpl.id || "",
      templateName: tpl.name || "巡查路线",
      headerRouteLines: Array.isArray(tpl.headerRouteLines) ? tpl.headerRouteLines.slice() : [],
      shiftDate: o.shiftDate || nowIso.slice(0, 10),
      shiftType: o.shiftType || "08-16",
      weather: o.weather || "",
      plateNo: o.plateNo || "",
      inspectors: o.inspectors || "",
      personTimes: "",
      mileageStart: "",
      mileageEnd: "",
      mileageTotal: "",
      status: "active",
      startedAt: nowIso,
      finishedAt: "",
      entries: entries,
      handoverItems: [],
      equipment: {},
      updatedAt: Date.now(),
      deleted: false
    };
  }

  // ==================== UI 弹窗 ====================

  function openEquipmentModal(run, allRuns, onSaved) {
    var body = document.createElement("div");
    body.className = "section-stack pr-eq-form";
    var eq = Object.assign({}, run.equipment || {});
    var inputs = {};

    var copyPrevBtn = document.createElement("button");
    copyPrevBtn.type = "button";
    copyPrevBtn.className = "btn btn-sm btn-outline";
    copyPrevBtn.textContent = "复制上一班装备数值";
    copyPrevBtn.addEventListener("click", function () {
      var prev = (allRuns || []).find(function (r) {
        return r && !r.deleted && r.id !== run.id && r.equipment && Object.keys(r.equipment).length > 0;
      });
      if (!prev) {
        App.UI.showToast("未找到上一班装备记录", "info");
        return;
      }
      EQUIPMENT_FIELDS.forEach(function (f) {
        if (prev.equipment[f.key] !== undefined && inputs[f.key]) {
          inputs[f.key].value = String(prev.equipment[f.key]);
        }
      });
      App.UI.showToast("已手动复制上一班装备数值（可继续修改）", "success");
    });
    body.appendChild(copyPrevBtn);

    var grid = document.createElement("div");
    grid.className = "pr-eq-grid";
    EQUIPMENT_FIELDS.forEach(function (f) {
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "form-control";
      inp.placeholder = "选填";
      inp.value = eq[f.key] !== undefined ? String(eq[f.key]) : "";
      inputs[f.key] = inp;
      grid.appendChild(App.UI.createFormGroup(f.label, inp));
    });
    body.appendChild(grid);

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.textContent = "保存交班装备（允许全部留空）";
    var close = App.UI.openModal({ title: "交班装备附表（选填）", bodyEl: body, footerEl: saveBtn });
    saveBtn.addEventListener("click", function () {
      var nextEq = {};
      EQUIPMENT_FIELDS.forEach(function (f) {
        var v = inputs[f.key].value.trim();
        if (v) nextEq[f.key] = v;
      });
      run.equipment = nextEq;
      run.updatedAt = Date.now();
      App.CustomDB.savePatrolRouteRun(run);
      close();
      App.UI.showToast("已保存交班装备附表", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  function openInsertEntryModal(afterIdx, run, onInserted) {
    var body = document.createElement("div");
    body.className = "section-stack";
    var typeSel = document.createElement("select");
    typeSel.className = "form-control";
    [
      { k: "mobile_team", l: "机动班组补记" },
      { k: "toll_gate", l: "临时停靠收费站（如二进大旺站）" },
      { k: "special_check", l: "专项检查点" },
      { k: "construction_check", l: "施工现场检查" },
      { k: "obstacle", l: "路面障碍物清理" },
      { k: "accident", l: "路产受损事故" },
      { k: "custom", l: "自定义条目" }
    ].forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = o.k; opt.textContent = o.l;
      typeSel.appendChild(opt);
    });
    var nameIn = document.createElement("input");
    nameIn.type = "text"; nameIn.className = "form-control";
    nameIn.placeholder = "名称（如：机动班组 / 大旺站 / 蕉园分离桥）";
    var spSel = document.createElement("select");
    spSel.className = "form-control";
    SPECIAL_CHECK_TEMPLATES.forEach(function (sp) {
      var opt = document.createElement("option");
      opt.value = sp.key; opt.textContent = sp.label;
      spSel.appendChild(opt);
    });
    var spWrap = App.UI.createFormGroup("专项模板", spSel);
    spWrap.style.display = "none";
    typeSel.addEventListener("change", function () {
      spWrap.style.display = typeSel.value === "special_check" ? "block" : "none";
    });
    body.appendChild(App.UI.createFormGroup("插入类型", typeSel));
    body.appendChild(spWrap);
    body.appendChild(App.UI.createFormGroup("节点名称", nameIn));

    var okBtn = document.createElement("button");
    okBtn.type = "button"; okBtn.className = "btn btn-primary btn-block"; okBtn.textContent = "插入此条目";
    var close = App.UI.openModal({ title: "在此后插入一条", bodyEl: body, footerEl: okBtn });
    okBtn.addEventListener("click", function () {
      var t = typeSel.value;
      var tpl = "";
      var nm = nameIn.value.trim();
      if (t === "mobile_team") { tpl = EXTRA_TEMPLATES.mobile_team; if (!nm) nm = "机动班组"; }
      else if (t === "toll_gate") { tpl = TOLL_GATE_MODES[4].tpl; if (!nm) nm = "大旺站"; }
      else if (t === "special_check") {
        var found = SPECIAL_CHECK_TEMPLATES.find(function (x) { return x.key === spSel.value; }) || SPECIAL_CHECK_TEMPLATES[0];
        tpl = found.tpl;
        if (!nm) nm = found.label;
      } else if (t === "construction_check") { tpl = EXTRA_TEMPLATES.construction_check; if (!nm) nm = "施工检查"; }
      else if (t === "obstacle") { tpl = EXTRA_TEMPLATES.obstacle; if (!nm) nm = "路面障碍物"; }
      else if (t === "accident") { tpl = EXTRA_TEMPLATES.accident; if (!nm) nm = "路产受损事故"; }
      else { tpl = "{开始时间}{节点}"; if (!nm) nm = "补充记录"; }
      var newEntry = {
        entryId: "e_ins_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000),
        nodeId: "",
        entryType: t,
        name: nm,
        arrivedAt: formatIsoWithOffset(Date.now()),
        leftAt: "",
        subLeftAt: "",
        direction: (run.entries[afterIdx] && run.entries[afterIdx].direction) || "广州方向",
        didUturn: false,
        actionMode: t === "toll_gate" ? "assist_refuse_uturn" : "custom",
        serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
        skipped: false,
        note: renderNodeNoteTemplate(tpl, { name: nm, arrivedAt: formatIsoWithOffset(Date.now()), direction: (run.entries[afterIdx] && run.entries[afterIdx].direction) || "广州方向" }),
        geo: null,
        autoMatchedIssueIds: [],
        linkedIssueIds: [],
        linkedConstructionIds: [],
        excludedIds: []
      };
      run.entries.splice(afterIdx + 1, 0, newEntry);
      run.updatedAt = Date.now();
      App.CustomDB.savePatrolRouteRun(run);
      close();
      if (typeof onInserted === "function") onInserted();
    });
  }

  function openLinkRecordsModal(entry, run, onSaved) {
    var d = App.getData ? App.getData() : {};
    var issues = (Array.isArray(d.issues) ? d.issues : []).filter(function (x) { return x && !x.deleted; }).slice(0, 40);
    var sites = (Array.isArray(d.constructionSites) ? d.constructionSites : []).filter(function (x) { return x && !x.deleted; }).slice(0, 40);
    var selIssues = new Set(entry.linkedIssueIds || []);
    var selSites = new Set(entry.linkedConstructionIds || []);

    var body = document.createElement("div");
    body.className = "section-stack";
    var iTitle = document.createElement("strong"); iTitle.textContent = "挂接事件（仅存引用 ID）";
    body.appendChild(iTitle);
    if (issues.length === 0) {
      var ni = document.createElement("div"); ni.className = "text-muted"; ni.style.fontSize = "12px"; ni.textContent = "暂无事件记录";
      body.appendChild(ni);
    } else {
      issues.forEach(function (ev) {
        var lbl = document.createElement("label"); lbl.className = "inline-check-row";
        var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = selIssues.has(String(ev.id));
        cb.addEventListener("change", function () { if (cb.checked) selIssues.add(String(ev.id)); else selIssues.delete(String(ev.id)); });
        var sp = document.createElement("span");
        sp.textContent = (ev.stake ? (ev.stake + " ") : "") + String(ev.description || "未命名事件").slice(0, 42);
        lbl.appendChild(cb); lbl.appendChild(sp);
        body.appendChild(lbl);
      });
    }

    var cTitle = document.createElement("strong"); cTitle.textContent = "挂接施工（仅存引用 ID）";
    body.appendChild(cTitle);
    if (sites.length === 0) {
      var nc = document.createElement("div"); nc.className = "text-muted"; nc.style.fontSize = "12px"; nc.textContent = "暂无施工记录";
      body.appendChild(nc);
    } else {
      sites.forEach(function (cs) {
        var lbl = document.createElement("label"); lbl.className = "inline-check-row";
        var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = selSites.has(String(cs.id));
        cb.addEventListener("change", function () { if (cb.checked) selSites.add(String(cs.id)); else selSites.delete(String(cs.id)); });
        var sp = document.createElement("span");
        sp.textContent = (cs.stake ? (cs.stake + " ") : "") + String(cs.name || cs.content || cs.project || "施工点").slice(0, 42);
        lbl.appendChild(cb); lbl.appendChild(sp);
        body.appendChild(lbl);
      });
    }

    var saveB = document.createElement("button"); saveB.type = "button"; saveB.className = "btn btn-primary btn-block"; saveB.textContent = "保存挂接";
    var close = App.UI.openModal({ title: "挂接已有施工/事件", bodyEl: body, footerEl: saveB });
    saveB.addEventListener("click", function () {
      entry.linkedIssueIds = Array.from(selIssues);
      entry.linkedConstructionIds = Array.from(selSites);
      run.updatedAt = Date.now();
      App.CustomDB.savePatrolRouteRun(run);
      close();
      if (typeof onSaved === "function") onSaved();
    });
  }

  function openPatrolRouteModal() {
    var activeView = "timeline"; // "timeline" | "templates"
    var body = document.createElement("div");
    body.className = "section-stack pr-root";

    var segBar = document.createElement("div");
    segBar.className = "comp-mode-switch";
    var btnTl = document.createElement("button"); btnTl.type = "button"; btnTl.className = "comp-mode-btn is-active"; btnTl.textContent = "当班时间线";
    var btnTp = document.createElement("button"); btnTp.type = "button"; btnTp.className = "comp-mode-btn"; btnTp.textContent = "路线模板管理";
    segBar.appendChild(btnTl); segBar.appendChild(btnTp);
    body.appendChild(segBar);

    var contentBox = document.createElement("div");
    contentBox.className = "section-stack";
    body.appendChild(contentBox);

    var selectedRunId = "";

    function switchView(v) {
      activeView = v;
      btnTl.classList.toggle("is-active", v === "timeline");
      btnTp.classList.toggle("is-active", v === "templates");
      renderContent();
    }
    btnTl.addEventListener("click", function () { switchView("timeline"); });
    btnTp.addEventListener("click", function () { switchView("templates"); });

    function renderTemplatesView() {
      contentBox.textContent = "";
      var tpls = loadTemplates();

      var topRow = document.createElement("div");
      topRow.className = "pr-toolbar";
      var impGz = document.createElement("button"); impGz.type = "button"; impGz.className = "btn btn-sm btn-outline"; impGz.textContent = "导入先往广州示例";
      impGz.addEventListener("click", function () {
        App.CustomDB.savePatrolRouteTemplate(buildExampleTemplate("gz_first"));
        App.UI.showToast("已导入示例①：先往广州（顺时针）", "success");
        renderTemplatesView();
      });
      var impGx = document.createElement("button"); impGx.type = "button"; impGx.className = "btn btn-sm btn-outline"; impGx.textContent = "导入先往广西示例";
      impGx.addEventListener("click", function () {
        App.CustomDB.savePatrolRouteTemplate(buildExampleTemplate("gx_first"));
        App.UI.showToast("已导入示例②：先往广西（逆时针）", "success");
        renderTemplatesView();
      });
      topRow.appendChild(impGz); topRow.appendChild(impGx);
      contentBox.appendChild(topRow);

      if (tpls.length === 0) {
        contentBox.appendChild(App.UI.createEmptyState("暂无路线模板", "点击上方按钮一键导入示例框架，或后续按需编辑节点与话术。"));
        return;
      }

      tpls.forEach(function (tpl) {
        var card = document.createElement("div");
        card.className = "card pr-tpl-card";
        var head = document.createElement("div");
        head.className = "card-header";
        var title = document.createElement("strong");
        title.textContent = tpl.name + "（" + (tpl.nodes ? tpl.nodes.length : 0) + " 节点）";
        var ops = document.createElement("div"); ops.className = "badge-row";

        var startBtn = document.createElement("button"); startBtn.type = "button"; startBtn.className = "btn btn-sm btn-primary"; startBtn.textContent = "以此开趟";
        startBtn.addEventListener("click", function () {
          var run = createRunFromTemplate(tpl);
          App.CustomDB.savePatrolRouteRun(run);
          selectedRunId = run.id;
          App.UI.showToast("已开启新一趟巡查：" + tpl.name, "success");
          switchView("timeline");
        });
        var delBtn = document.createElement("button"); delBtn.type = "button"; delBtn.className = "btn btn-sm btn-danger-outline"; delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除路线模板", "确认删除「" + tpl.name + "」？（写入墓碑，防多端复活）", { confirmText: "确认删除", danger: true }).then(function (ok) {
            if (!ok) return;
            App.CustomDB.deletePatrolRouteTemplate(tpl.id);
            renderTemplatesView();
          });
        });
        ops.appendChild(startBtn); ops.appendChild(delBtn);
        head.appendChild(title); head.appendChild(ops);
        card.appendChild(head);

        var hdrLine = document.createElement("div");
        hdrLine.className = "text-muted"; hdrLine.style.fontSize = "12px";
        hdrLine.textContent = "抬头：" + ((tpl.headerRouteLines || []).join(" / ") || "（未填）");
        card.appendChild(hdrLine);

        var nodesLine = document.createElement("div");
        nodesLine.className = "text-muted"; nodesLine.style.fontSize = "12px";
        nodesLine.textContent = (tpl.nodes || []).map(function (n) { return n.name + (n.defaultUturn ? "[掉头]" : ""); }).join(" → ");
        card.appendChild(nodesLine);

        contentBox.appendChild(card);
      });
    }

    function renderTimelineView() {
      contentBox.textContent = "";
      var runs = loadRuns();
      var tpls = loadTemplates();
      var currentRun = runs.find(function (r) { return r.id === selectedRunId; })
        || runs.find(function (r) { return r.status === "active"; })
        || runs[0] || null;
      if (currentRun) selectedRunId = currentRun.id;

      var toolbar = document.createElement("div");
      toolbar.className = "pr-toolbar";
      var newRunBtn = document.createElement("button"); newRunBtn.type = "button"; newRunBtn.className = "btn btn-sm btn-primary"; newRunBtn.textContent = "开始新一趟";
      newRunBtn.addEventListener("click", function () {
        if (tpls.length === 0) {
          App.UI.showToast("请先在「路线模板管理」导入示例或新建模板", "info");
          switchView("templates");
          return;
        }
        var run = createRunFromTemplate(tpls[0]);
        App.CustomDB.savePatrolRouteRun(run);
        selectedRunId = run.id;
        renderTimelineView();
      });
      toolbar.appendChild(newRunBtn);

      if (currentRun) {
        var copyRunBtn = document.createElement("button"); copyRunBtn.type = "button"; copyRunBtn.className = "btn btn-sm btn-outline"; copyRunBtn.textContent = "复制整趟记录";
        copyRunBtn.addEventListener("click", function () {
          App.Utils.copyText(exportPatrolRunText(currentRun)).then(function (ok) {
            App.UI.showToast(ok ? "已复制整趟《巡查记录表》" : "复制失败", ok ? "success" : "warning");
          });
        });
        var copyShiftBtn = document.createElement("button"); copyShiftBtn.type = "button"; copyShiftBtn.className = "btn btn-sm btn-outline"; copyShiftBtn.textContent = "复制整班合并";
        copyShiftBtn.addEventListener("click", function () {
          var sameShift = runs.filter(function (r) { return r.shiftDate === currentRun.shiftDate && r.shiftType === currentRun.shiftType; });
          App.Utils.copyText(exportShiftReportText(sameShift)).then(function (ok) {
            App.UI.showToast(ok ? "已复制整班合并记录" : "复制失败", ok ? "success" : "warning");
          });
        });
        var eqBtn = document.createElement("button"); eqBtn.type = "button"; eqBtn.className = "btn btn-sm btn-outline"; eqBtn.textContent = "交班装备(选填)";
        eqBtn.addEventListener("click", function () { openEquipmentModal(currentRun, runs, renderTimelineView); });

        var finBtn = document.createElement("button"); finBtn.type = "button";
        finBtn.className = "btn btn-sm " + (currentRun.status === "finished" ? "btn-ghost-subtle" : "btn-outline");
        finBtn.textContent = currentRun.status === "finished" ? "已结束" : "结束本趟";
        finBtn.addEventListener("click", function () {
          currentRun.status = currentRun.status === "finished" ? "active" : "finished";
          currentRun.finishedAt = currentRun.status === "finished" ? formatIsoWithOffset(Date.now()) : "";
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          renderTimelineView();
        });
        toolbar.appendChild(copyRunBtn);
        toolbar.appendChild(copyShiftBtn);
        toolbar.appendChild(eqBtn);
        toolbar.appendChild(finBtn);
      }
      contentBox.appendChild(toolbar);

      if (!currentRun) {
        contentBox.appendChild(App.UI.createEmptyState("尚未开始巡查趟次", "先在「路线模板管理」导入示例路线（先往广州 / 先往广西），或点「开始新一趟」。"));
        return;
      }

      // 趟次切换条（支持同班多趟）
      if (runs.length > 1) {
        var runSwitch = document.createElement("div");
        runSwitch.className = "chip-scroll-x";
        runs.slice(0, 8).forEach(function (r, idx) {
          var rb = document.createElement("button");
          rb.type = "button";
          rb.className = "chip-btn" + (r.id === currentRun.id ? " is-active" : "");
          rb.textContent = (r.shiftDate || "") + " " + (r.templateName || ("趟次" + (idx + 1))) + (r.status === "finished" ? " [完]" : "");
          rb.addEventListener("click", function () { selectedRunId = r.id; renderTimelineView(); });
          runSwitch.appendChild(rb);
        });
        contentBox.appendChild(runSwitch);
      }

      // 抬头巡查线路（允许手改）
      var metaCard = document.createElement("div");
      metaCard.className = "card pr-meta-card";
      var hdrIn = document.createElement("textarea");
      hdrIn.className = "form-control"; hdrIn.rows = 2;
      hdrIn.value = (currentRun.headerRouteLines || []).join("\n");
      hdrIn.placeholder = "抬头巡查线路（如 1.二广高速（黄田至云东海段）四会中心站--云东海--黄田--四会中心站）";
      hdrIn.addEventListener("change", function () {
        currentRun.headerRouteLines = hdrIn.value.split(/\r?\n/);
        currentRun.updatedAt = Date.now();
        App.CustomDB.savePatrolRouteRun(currentRun);
      });
      metaCard.appendChild(App.UI.createFormGroup("巡查线路抬头（导出原样使用，可手改）", hdrIn));
      contentBox.appendChild(metaCard);

      // 时间线节点 + 路段条
      var dAll = App.getData ? App.getData() : {};
      var effDirs = computeEffectiveDirections(currentRun.entries);
      var usedIds = new Set();
      var prevArrived = "";
      var seqNo = 0;

      (currentRun.entries || []).forEach(function (e, idx) {
        // 路段条（上一个未跳过节点 → 当前节点）
        if (!e.skipped && prevArrived && e.arrivedAt) {
          var legRes = matchLegRecords({
            prevArrivedAt: prevArrived,
            currArrivedAt: e.arrivedAt,
            direction: effDirs[idx] || e.direction,
            linkedIssueIds: e.linkedIssueIds,
            linkedConstructionIds: e.linkedConstructionIds,
            excludedIds: e.excludedIds
          }, dAll.issues || [], dAll.constructionSites || [], usedIds);
          usedIds = legRes.usedIds;

          var legDet = document.createElement("details");
          legDet.className = "pr-leg-strip";
          var legSum = document.createElement("summary");
          legSum.textContent = "本段施工 " + legRes.constructions.length + " 处 · 事件 " + legRes.issues.length + " 起";
          legDet.appendChild(legSum);
          var legBody = document.createElement("div");
          legBody.className = "pr-leg-body";
          legRes.constructions.forEach(function (cs) {
            var sp = document.createElement("div"); sp.className = "text-muted"; sp.style.fontSize = "12px";
            sp.textContent = "施工 · " + (cs.stake || "") + " " + (cs.name || cs.content || cs.project || "");
            legBody.appendChild(sp);
          });
          legRes.issues.forEach(function (ev) {
            var sp = document.createElement("div"); sp.className = "text-muted"; sp.style.fontSize = "12px";
            sp.textContent = "事件 · " + (ev.stake || "") + " " + String(ev.description || "").slice(0, 40);
            legBody.appendChild(sp);
          });
          var legOps = document.createElement("div"); legOps.className = "badge-row"; legOps.style.marginTop = "6px";
          var linkBtn = document.createElement("button"); linkBtn.type = "button"; linkBtn.className = "btn btn-sm btn-outline"; linkBtn.textContent = "+ 挂接已有施工/事件";
          linkBtn.addEventListener("click", function () { openLinkRecordsModal(e, currentRun, renderTimelineView); });
          legOps.appendChild(linkBtn);
          var newIssBtn = document.createElement("button"); newIssBtn.type = "button"; newIssBtn.className = "btn btn-sm btn-outline"; newIssBtn.textContent = "+ 新建本段事件";
          newIssBtn.addEventListener("click", function () {
            var issM = App.Modules && App.Modules.issues;
            if (issM && typeof issM.openIssueModal === "function") {
              issM.openIssueModal(null);
            }
          });
          legOps.appendChild(newIssBtn);
          legBody.appendChild(legOps);
          legDet.appendChild(legBody);
          contentBox.appendChild(legDet);
        }

        if (!e.skipped) seqNo += 1;
        var card = document.createElement("article");
        card.className = "card pr-node-card" + (e.skipped ? " is-skipped" : "") + (e.arrivedAt ? " is-done" : "");

        var nHead = document.createElement("div"); nHead.className = "pr-node-head";
        var leftB = document.createElement("div"); leftB.className = "badge-row";
        var seqEl = App.UI.createBadge(e.skipped ? "已跳过" : ("（" + seqNo + "）"), e.skipped ? "neutral" : (e.arrivedAt ? "success" : "info"));
        var nmEl = document.createElement("strong"); nmEl.textContent = e.name || "未命名节点";
        leftB.appendChild(seqEl); leftB.appendChild(nmEl);
        if (e.didUturn) leftB.appendChild(App.UI.createBadge("掉头", "warning"));
        leftB.appendChild(App.UI.createBadge(dirToLabel(effDirs[idx] || e.direction || "广州方向"), "neutral"));
        nHead.appendChild(leftB);
        card.appendChild(nHead);

        // 时间行
        var tRow = document.createElement("div"); tRow.className = "pr-time-row";
        var nowBtn = document.createElement("button"); nowBtn.type = "button"; nowBtn.className = "btn btn-sm btn-primary"; nowBtn.textContent = e.arrivedAt ? ("到达 " + formatCNTime(e.arrivedAt)) : "一键记到达";
        nowBtn.addEventListener("click", function () {
          e.arrivedAt = formatIsoWithOffset(Date.now());
          e.note = renderNodeNoteTemplate(e.note || "{开始时间}到达{节点}，沿途路况正常。", Object.assign({}, e, { direction: effDirs[idx] || e.direction }));
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          renderTimelineView();
        });
        var endBtn = document.createElement("button"); endBtn.type = "button"; endBtn.className = "btn btn-sm btn-outline"; endBtn.textContent = e.leftAt ? ("结束 " + formatCNTime(e.leftAt)) : "记结束时间";
        endBtn.addEventListener("click", function () {
          e.leftAt = formatIsoWithOffset(Date.now());
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          renderTimelineView();
        });
        tRow.appendChild(nowBtn); tRow.appendChild(endBtn);
        card.appendChild(tRow);

        // 收费站句式切换 / 服务区 LNG 开关
        if (e.entryType === "toll_gate") {
          var modeRow = document.createElement("div"); modeRow.className = "chip-scroll-x";
          TOLL_GATE_MODES.forEach(function (m) {
            var mb = document.createElement("button"); mb.type = "button";
            mb.className = "chip-btn" + (e.actionMode === m.key ? " is-active" : "");
            mb.textContent = m.label;
            mb.addEventListener("click", function () {
              e.actionMode = m.key;
              e.didUturn = (m.key === "uturn" || m.key === "assist_refuse_uturn");
              e.note = renderNodeNoteTemplate(m.tpl, Object.assign({}, e, { direction: effDirs[idx] || e.direction }));
              currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              renderTimelineView();
            });
            modeRow.appendChild(mb);
          });
          card.appendChild(modeRow);
        } else if (e.entryType === "service_area") {
          var saFlags = defaultServiceAreaFlags(e.name, e.serviceAreaFlags);
          var lngLbl = document.createElement("label"); lngLbl.className = "inline-check-row";
          var lngCb = document.createElement("input"); lngCb.type = "checkbox"; lngCb.checked = Boolean(saFlags.lngConstructionEnclosed);
          lngCb.addEventListener("change", function () {
            saFlags.lngConstructionEnclosed = lngCb.checked;
            e.serviceAreaFlags = saFlags;
            e.note = renderNodeNoteTemplate(SERVICE_AREA_TPL, Object.assign({}, e, { serviceAreaFlags: saFlags }));
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
            renderTimelineView();
          });
          var lngTxt = document.createElement("span"); lngTxt.style.fontSize = "12px"; lngTxt.textContent = "含常驻备注：LNG加气站建设施工已围蔽";
          lngLbl.appendChild(lngCb); lngLbl.appendChild(lngTxt);
          card.appendChild(lngLbl);
        }

        // 记录文本框
        var noteTa = document.createElement("textarea");
        noteTa.className = "form-control pr-note-ta"; noteTa.rows = 3;
        noteTa.value = e.note || "";
        noteTa.addEventListener("change", function () {
          e.note = noteTa.value;
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
        });
        card.appendChild(noteTa);

        // 操作栏
        var ops = document.createElement("div"); ops.className = "pr-node-ops";
        var copyOne = document.createElement("button"); copyOne.type = "button"; copyOne.className = "btn btn-sm btn-outline"; copyOne.textContent = "复制本条";
        copyOne.addEventListener("click", function () {
          App.Utils.copyText(noteTa.value.trim()).then(function (ok) {
            App.UI.showToast(ok ? "已复制本条记录" : "复制失败", ok ? "success" : "warning");
          });
        });
        var pasteBtn = document.createElement("button"); pasteBtn.type = "button"; pasteBtn.className = "btn btn-sm btn-outline"; pasteBtn.textContent = "粘贴覆盖";
        pasteBtn.addEventListener("click", function () {
          if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.readText === "function") {
            global.navigator.clipboard.readText().then(function (txt) {
              if (!txt) { App.UI.showToast("剪贴板为空，可长按文本框粘贴", "info"); return; }
              e.note = txt; noteTa.value = txt; currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              App.UI.showToast("已粘贴覆盖本条", "success");
            }).catch(function () {
              noteTa.focus();
              App.UI.showToast("浏览器限制读取剪贴板，请长按文本框直接粘贴", "info");
            });
          } else {
            noteTa.focus();
            App.UI.showToast("请长按文本框直接粘贴", "info");
          }
        });
        var insBtn = document.createElement("button"); insBtn.type = "button"; insBtn.className = "btn btn-sm btn-outline"; insBtn.textContent = "在此后插一条";
        insBtn.addEventListener("click", function () { openInsertEntryModal(idx, currentRun, renderTimelineView); });
        var skipBtn = document.createElement("button"); skipBtn.type = "button"; skipBtn.className = "btn btn-sm btn-ghost-subtle"; skipBtn.textContent = e.skipped ? "恢复节点" : "跳过";
        skipBtn.addEventListener("click", function () {
          e.skipped = !e.skipped;
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          renderTimelineView();
        });
        ops.appendChild(copyOne); ops.appendChild(pasteBtn); ops.appendChild(insBtn); ops.appendChild(skipBtn);
        card.appendChild(ops);

        contentBox.appendChild(card);
        if (!e.skipped && e.arrivedAt) prevArrived = e.arrivedAt;
      });
    }

    function renderContent() {
      if (activeView === "templates") renderTemplatesView();
      else renderTimelineView();
    }
    renderContent();

    var closeBtn = document.createElement("button");
    closeBtn.type = "button"; closeBtn.className = "btn btn-outline modal-return-btn"; closeBtn.textContent = "返回当班巡查";
    var close = App.UI.openModal({
      title: "巡查路线打卡与记录",
      subtitle: "《广东省公路路政巡查记录表》 · 离线可用",
      bodyEl: body,
      footerEl: closeBtn,
      fullscreen: true
    });
    closeBtn.addEventListener("click", function () {
      if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
      close();
    });
  }

  /**
   * 内嵌渲染于「当班巡查 → 班组详情」区域的精简巡查路线时间线：
   * - 已过节点（已记到达时间）自动收起隐藏进顶部「已过节点 (N)」折叠条，突出下一待过节点与复制文案
   * - 期间在施施工直接显示在相邻节点之间（无需手动点开）
   */
  function renderInlineTimeline(container) {
    if (!container) return;
    var root = document.createElement("div");
    root.className = "pr-inline-box";

    function rerender() {
      root.textContent = "";
      var runs = loadRuns();
      var tpls = loadTemplates();
      var currentRun = runs.find(function (r) { return r.status === "active"; }) || runs[0] || null;
      var dAll = App.getData ? App.getData() : {};
      var allIssues = Array.isArray(dAll.issues) ? dAll.issues : [];
      var allSites = (Array.isArray(dAll.constructionSites) ? dAll.constructionSites : []).filter(function (s) {
        return s && !s.deleted && s.status !== "已结束" && s.exitStatus !== "已撤场" && s.entryStatus !== "不进场";
      });

      var head = document.createElement("div");
      head.className = "pr-inline-head";
      var title = document.createElement("strong");
      title.className = "pr-inline-title";
      title.textContent = currentRun ? ("巡查路线 · " + (currentRun.templateName || "当班")) : "巡查路线打卡";
      head.appendChild(title);

      var hOps = document.createElement("div");
      hOps.className = "pr-inline-ops";
      if (currentRun) {
        var cpRun = document.createElement("button");
        cpRun.type = "button";
        cpRun.className = "btn btn-sm btn-outline pr-mini-btn";
        cpRun.textContent = "复制整趟";
        cpRun.addEventListener("click", function () {
          App.Utils.copyText(exportPatrolRunText(currentRun)).then(function (ok) {
            App.UI.showToast(ok ? "已复制整趟《巡查记录表》" : "复制失败", ok ? "success" : "warning");
          });
        });
        hOps.appendChild(cpRun);
      } else {
        var startBtn = document.createElement("button");
        startBtn.type = "button";
        startBtn.className = "btn btn-sm btn-primary pr-mini-btn";
        startBtn.textContent = "开始一趟";
        startBtn.addEventListener("click", function () {
          if (tpls.length === 0) {
            openPatrolRouteModal();
            return;
          }
          var run = createRunFromTemplate(tpls[0]);
          App.CustomDB.savePatrolRouteRun(run);
          rerender();
        });
        hOps.appendChild(startBtn);
      }
      var mgrBtn = document.createElement("button");
      mgrBtn.type = "button";
      mgrBtn.className = "btn btn-sm btn-ghost-subtle pr-mini-btn";
      mgrBtn.textContent = "管理 ›";
      mgrBtn.addEventListener("click", openPatrolRouteModal);
      hOps.appendChild(mgrBtn);
      head.appendChild(hOps);
      root.appendChild(head);

      if (!currentRun) {
        var emptyTip = document.createElement("div");
        emptyTip.className = "text-muted";
        emptyTip.style.cssText = "font-size:12px;padding:2px 0;";
        emptyTip.textContent = tpls.length === 0
          ? "尚未导入路线模板，点右上「管理 ›」一键导入先往广州/先往广西示例。"
          : "点击「开始一趟」开启打卡，每过一个节点自动隐藏，期间施工直显于节点之间。";
        root.appendChild(emptyTip);
        return;
      }

      var entries = Array.isArray(currentRun.entries) ? currentRun.entries : [];
      var effDirs = computeEffectiveDirections(entries);
      var passedItems = [];
      var upcomingItems = [];
      var seq = 0;

      entries.forEach(function (e, idx) {
        if (!e) return;
        if (!e.skipped) seq += 1;
        var item = { entry: e, idx: idx, seq: seq, dir: dirToLabel(effDirs[idx] || e.direction || "广州方向") };
        if (e.arrivedAt || e.skipped) {
          passedItems.push(item);
        } else {
          upcomingItems.push(item);
        }
      });

      // 已过节点默认折叠隐藏（仅保留一键复制记录与展开回看）
      if (passedItems.length > 0) {
        var pDet = document.createElement("details");
        pDet.className = "pr-passed-details";
        var pSum = document.createElement("summary");
        pSum.textContent = "已过节点（" + passedItems.length + "）· 点此展开查看/复制";
        pDet.appendChild(pSum);
        var pList = document.createElement("div");
        pList.className = "pr-passed-list";
        passedItems.forEach(function (it) {
          var row = document.createElement("div");
          row.className = "pr-passed-row";
          var txt = document.createElement("span");
          txt.className = "pr-passed-txt";
          txt.textContent = it.entry.skipped
            ? ("已跳过 · " + (it.entry.name || ""))
            : ("✓（" + it.seq + "）" + (it.entry.name || "") + " · " + formatCNTime(it.entry.arrivedAt));
          var ops = document.createElement("div");
          ops.className = "pr-passed-ops";
          if (!it.entry.skipped) {
            var cp = document.createElement("button");
            cp.type = "button";
            cp.className = "btn btn-sm btn-outline pr-mini-btn";
            cp.textContent = "复制";
            cp.addEventListener("click", function () {
              App.Utils.copyText(String(it.entry.note || "").trim()).then(function (ok) {
                App.UI.showToast(ok ? "已复制：" + it.entry.name : "复制失败", ok ? "success" : "warning");
              });
            });
            ops.appendChild(cp);
          }
          var undo = document.createElement("button");
          undo.type = "button";
          undo.className = "btn btn-sm btn-ghost-subtle pr-mini-btn";
          undo.textContent = it.entry.skipped ? "恢复" : "重开";
          undo.addEventListener("click", function () {
            it.entry.skipped = false;
            if (!it.entry.skipped) it.entry.arrivedAt = "";
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
            rerender();
          });
          ops.appendChild(undo);
          row.appendChild(txt);
          row.appendChild(ops);
          pList.appendChild(row);
        });
        pDet.appendChild(pList);
        root.appendChild(pDet);
      }

      if (upcomingItems.length === 0) {
        var doneTip = document.createElement("div");
        doneTip.className = "pr-all-done";
        doneTip.textContent = "本趟全部节点已打卡完成，可直接点上方「复制整趟」用于巡查记录表。";
        root.appendChild(doneTip);
        return;
      }

      // 展示下一待过节点（及后续节点），期间同方向施工直接显示在节点之间
      var usedCons = new Set();
      upcomingItems.forEach(function (it, uIdx) {
        var e = it.entry;
        var card = document.createElement("div");
        card.className = "pr-inline-node" + (uIdx === 0 ? " is-next" : "");

        var nRow = document.createElement("div");
        nRow.className = "pr-inline-node-head";
        var lbl = document.createElement("span");
        lbl.className = "pr-inline-node-name";
        lbl.textContent = "（" + it.seq + "）" + (e.name || "未命名节点") + (e.didUturn ? " · 掉头" : "") + " · " + it.dir;
        nRow.appendChild(lbl);

        var actRow = document.createElement("div");
        actRow.className = "pr-inline-ops";
        var passBtn = document.createElement("button");
        passBtn.type = "button";
        passBtn.className = "btn btn-sm " + (uIdx === 0 ? "btn-primary" : "btn-outline") + " pr-mini-btn";
        passBtn.textContent = uIdx === 0 ? "到达并隐藏" : "记到达";
        passBtn.addEventListener("click", function () {
          e.arrivedAt = formatIsoWithOffset(Date.now());
          e.note = renderNodeNoteTemplate(e.note || "{开始时间}到达{节点}，沿途路况正常。", Object.assign({}, e, { direction: it.dir }));
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          App.Utils.copyText(e.note).then(function (ok) {
            App.UI.showToast(ok ? ("已过「" + e.name + "」并复制记录") : ("已过「" + e.name + "」"), "success");
          });
          rerender();
        });
        var skipB = document.createElement("button");
        skipB.type = "button";
        skipB.className = "btn btn-sm btn-ghost-subtle pr-mini-btn";
        skipB.textContent = "跳过";
        skipB.addEventListener("click", function () {
          e.skipped = true;
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          rerender();
        });
        actRow.appendChild(passBtn);
        actRow.appendChild(skipB);
        nRow.appendChild(actRow);
        card.appendChild(nRow);

        // 仅在下一待过节点展开预览可复制/可编辑的描述文案
        if (uIdx === 0) {
          var ta = document.createElement("textarea");
          ta.className = "form-control pr-inline-ta";
          ta.rows = 2;
          ta.value = renderNodeNoteTemplate(e.note || "{开始时间}到达{节点}，沿途路况正常。", Object.assign({}, e, { direction: it.dir, arrivedAt: formatIsoWithOffset(Date.now()) }));
          ta.addEventListener("change", function () {
            e.note = ta.value;
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
          });
          card.appendChild(ta);
        }
        root.appendChild(card);

        // 在当前节点与下一节点之间，直接显示同方向的在施施工点（不折叠隐藏！）
        if (uIdx < upcomingItems.length - 1) {
          var dirCons = allSites.filter(function (cs) {
            if (usedCons.has(String(cs.id))) return false;
            return matchDirCompat(cs.direction || "", it.dir);
          });
          if (dirCons.length > 0 && uIdx === 0) {
            var legBox = document.createElement("div");
            legBox.className = "pr-inline-leg-cons";
            dirCons.forEach(function (cs) {
              usedCons.add(String(cs.id));
              var cRow = document.createElement("div");
              cRow.className = "pr-inline-cons-row";
              var cTxt = document.createElement("span");
              cTxt.className = "pr-inline-cons-txt";
              var kindTag = cs.workType === "special" ? "专项" : (cs.workType === "daily" ? "日养" : "施工");
              cTxt.textContent = "[" + kindTag + "] " + (cs.stake ? (cs.stake + " ") : "") + String(cs.name || cs.content || cs.project || "");
              var cCopy = document.createElement("button");
              cCopy.type = "button";
              cCopy.className = "btn btn-sm btn-outline pr-mini-btn";
              cCopy.textContent = "复制";
              cCopy.addEventListener("click", function () {
                var txt = renderNodeNoteTemplate(EXTRA_TEMPLATES.construction_check, {
                  arrivedAt: formatIsoWithOffset(Date.now()),
                  direction: cs.direction || it.dir,
                  name: cs.name || cs.content || ""
                }).replace("{桩号}", cs.stake || "").replace("{施工单位}", cs.unit || "").replace("{施工项目}", cs.name || cs.content || "");
                App.Utils.copyText(txt).then(function (ok) {
                  App.UI.showToast(ok ? "已复制施工检查文案" : "复制失败", ok ? "success" : "warning");
                });
              });
              cRow.appendChild(cTxt);
              cRow.appendChild(cCopy);
              legBox.appendChild(cRow);
            });
            root.appendChild(legBox);
          }
        }
      });

      // 如有挂接事件/未闭环事件快速提示
      var dirIssues = allIssues.filter(function (ev) { return ev && !ev.deleted && ev.status !== "已闭环" && ev.status !== "已销号"; }).length;
      if (dirIssues > 0 && upcomingItems.length > 0) {
        var footHint = document.createElement("div");
        footHint.className = "text-muted";
        footHint.style.cssText = "font-size:11px;text-align:right;";
        footHint.textContent = "在途未闭环事件 " + dirIssues + " 起 · 点「管理 ›」可挂接/插机动班组";
        root.appendChild(footHint);
      }
    }

    rerender();
    container.appendChild(root);
  }

  App.PatrolRouteUI = {
    BASE_TEMPLATES: BASE_TEMPLATES,
    TOLL_GATE_MODES: TOLL_GATE_MODES,
    SERVICE_AREA_TPL: SERVICE_AREA_TPL,
    SPECIAL_CHECK_TEMPLATES: SPECIAL_CHECK_TEMPLATES,
    EXTRA_TEMPLATES: EXTRA_TEMPLATES,
    EQUIPMENT_FIELDS: EQUIPMENT_FIELDS,
    buildExampleTemplate: buildExampleTemplate,
    formatIsoWithOffset: formatIsoWithOffset,
    formatCNTime: formatCNTime,
    renderNodeNoteTemplate: renderNodeNoteTemplate,
    computeEffectiveDirections: computeEffectiveDirections,
    matchLegRecords: matchLegRecords,
    exportPatrolRunText: exportPatrolRunText,
    exportShiftReportText: exportShiftReportText,
    getActiveRunBadge: getActiveRunBadge,
    createRunFromTemplate: createRunFromTemplate,
    renderInlineTimeline: renderInlineTimeline,
    openPatrolRouteModal: openPatrolRouteModal
  };
})(window);
