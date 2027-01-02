/**
 * 巡查路线打卡与记录（App.PatrolRouteUI）— 统一紧凑手风琴版
 * - 单一数据源：主页班组详情内嵌区与弹窗共用同一 active 趟次与 renderAccordionTimeline()
 * - 自动读取当前班次所选路线（路线一先云东海后黄田 -> 先往广州；路线二先黄田后云东海 -> 先往广西）
 * - 施工与事件严格按方向排序（往广西降序 / 往广州升序）；仅存 ID 引用，不复制业务记录，不污染 getSummaryStats()
 * - 零百度 AK 依赖，纯离线可用；全部用户文本使用 textContent 防 XSS；删除走 App.UI.confirmDialog()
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
    { key: "pass", label: "直行", tpl: "{开始时间}到达{节点}，沿途路况正常。" },
    { key: "refuse_overload", label: "入口拒超", tpl: "{开始时间}到达{节点}，沿途路况正常，收费站已落实入口拒超工作，{结束时间}结束检查。" },
    {
      key: "plaza_and_refuse",
      label: "外广场+拒超",
      tpl: "{开始时间}到达{节点}，沿途路况正常，外出检查{节点}外广场连接线，{子项结束时间}结束检查，收费站已落实入口拒超工作，{结束时间}结束检查。"
    },
    { key: "uturn", label: "掉头", tpl: "{开始时间}到达{节点}，沿途路况正常，掉头往{新方向}巡查。" },
    {
      key: "assist_refuse_uturn",
      label: "协助拒超",
      tpl: "{开始时间}到达{节点}，沿途路况正常，当班人员在现场协助开展入口拒超工作，{结束时间}结束拒超工作，掉头往{新方向}巡查。"
    }
  ];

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

  // 三中队既有核心收费站/服务区真实桩号（严格摘自 js/data/stake-library.js，严禁臆造未知站桩号）
  var KNOWN_STATION_STAKES = {
    "黄田站": 2659073, "黄田收费站": 2659073,
    "四会西站": 2671133, "四会西收费站": 2671133,
    "龙甫服务区北区": 2677794, "龙甫服务区南区": 2677794, "龙甫服务区": 2677794,
    "大旺站": 2693786, "大旺收费站": 2693786,
    "唐家站": 2705942, "唐家收费站": 2705942,
    "云东海站": 2706000, "云东海收费站": 2706000
  };

  // 三中队物理走廊顺序（严格按 stake-library.js 桩号升序排列；往广州=升序，往广西=降序）
  var SQUAD3_CORRIDOR = [
    { key: "ht", name: "黄田站", nodeType: "toll_gate", stake: "K2659+073", stakeM: 2659073, isBoundary: true, defaultAction: "uturn", tpl: TOLL_GATE_MODES[3].tpl },
    { key: "shx", name: "四会西站", nodeType: "toll_gate", stake: "K2671+133", stakeM: 2671133, defaultAction: "pass", tpl: TOLL_GATE_MODES[0].tpl },
    { key: "lf", name: "龙甫服务区", northName: "龙甫服务区北区", southName: "龙甫服务区南区", nodeType: "service_area", stake: "K2677+794", stakeM: 2677794, defaultAction: "service_area", tpl: SERVICE_AREA_TPL },
    { key: "dw", name: "大旺站", nodeType: "toll_gate", stake: "K2693+786", stakeM: 2693786, defaultAction: "pass", tpl: TOLL_GATE_MODES[0].tpl },
    { key: "tj", name: "唐家站", nodeType: "toll_gate", stake: "K2705+942", stakeM: 2705942, defaultAction: "pass", tpl: TOLL_GATE_MODES[0].tpl },
    { key: "ydh", name: "云东海站", nodeType: "toll_gate", stake: "K2706+000", stakeM: 2706000, isBoundary: true, defaultAction: "uturn", tpl: TOLL_GATE_MODES[3].tpl }
  ];

  function findCorridorIndexByName(name) {
    var nm = String(name || "").trim();
    if (nm === "四会中心站" || /龙甫服务区/.test(nm)) return 2; // 龙甫服务区同址位
    for (var i = 0; i < SQUAD3_CORRIDOR.length; i++) {
      var c = SQUAD3_CORRIDOR[i];
      if (nm === c.name || nm.indexOf(c.name.replace(/站$/, "")) === 0) return i;
    }
    return -1;
  }

  function normalizeStationKey(name) {
    return String(name || "").trim().replace(/(收费站|站)$/, "");
  }

  function buildVisitedSets(entries) {
    var visitedTollGates = new Set();
    var visitedServiceAreas = new Set();
    var skippedNames = new Set();
    (Array.isArray(entries) ? entries : []).forEach(function (e) {
      if (!e || !e.name) return;
      var k = normalizeStationKey(e.name);
      if (e.skipped) {
        if (!e.isManualExtra) skippedNames.add(k);
        return;
      }
      if (!e.arrivedAt) return;
      if (e.entryType === "toll_gate") visitedTollGates.add(k);
      else if (e.entryType === "service_area") visitedServiceAreas.add(String(e.name).trim());
    });
    return {
      visitedTollGates: visitedTollGates,
      visitedServiceAreas: visitedServiceAreas,
      skippedNames: skippedNames
    };
  }

  function dedupeRedundantSkippedEntries(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var seenSkipped = new Set();
    var kept = [];
    var removedCount = 0;
    list.forEach(function (e) {
      if (!e) return;
      if (e.skipped && !e.isManualExtra) {
        var k = normalizeStationKey(e.name) + "|" + dirToLabel(e.direction || "");
        if (seenSkipped.has(k)) {
          removedCount += 1;
          return;
        }
        seenSkipped.add(k);
      }
      kept.push(e);
    });
    return { entries: kept, removedCount: removedCount };
  }

  /**
   * 动态推导下一站：严格依据「上一打卡站 + 实际驶离方向（掉头后取新方向）」。
   * 自动跳过同趟已打卡收费站（visitedTollGates）、同侧已查服务区（visitedServiceAreas）与已跳过站（skippedNames），
   * 彻底消除「掉头后重复出现已去过的大旺站」及「点跳过连出 8 个灰色虚环」死循环。
   */
  function predictNextNode(lastEntry, visitedArg, opts) {
    if (!lastEntry) return null;
    var o = opts || {};
    var allowRevisitOnRemaining = Boolean(o.allowRevisitOnRemaining);
    var curName = String(lastEntry.name || "").trim();
    var outDir = dirToLabel(lastEntry.direction || "广州方向");
    var visited = visitedArg || { visitedTollGates: new Set(), visitedServiceAreas: new Set(), skippedNames: new Set() };
    function isAlreadyVisitedOrSkipped(candName, nodeType) {
      if (nodeType === "toll_gate") {
        var tk = normalizeStationKey(candName);
        return visited.visitedTollGates.has(tk) || visited.skippedNames.has(tk);
      }
      if (nodeType === "service_area") {
        return visited.visitedServiceAreas.has(String(candName).trim()) || visited.skippedNames.has(normalizeStationKey(candName));
      }
      return false;
    }

    // 刚从四会中心站出发：往广州先检龙甫服务区南区，往广西先检龙甫服务区北区
    if (curName === "四会中心站") {
      var saName = outDir === "广州方向" ? "龙甫服务区南区" : "龙甫服务区北区";
      if (!isAlreadyVisitedOrSkipped(saName, "service_area")) {
        return {
          name: saName, nodeType: "service_area", stake: "K2677+794", stakeM: 2677794,
          direction: outDir, didUturn: false, actionMode: "service_area", noteTemplate: SERVICE_AREA_TPL
        };
      }
    }
    var idx = findCorridorIndexByName(curName);
    if (idx < 0) return null;
    var step = outDir === "广州方向" ? 1 : -1;
    var nextIdx = idx + step;

    function buildCandFromCorridor(target, isRevisit) {
      var nm = target.nodeType === "service_area" ? (outDir === "广州方向" ? target.southName : target.northName) : target.name;
      var autoUturn = Boolean(target.isBoundary);
      var nextDir = autoUturn ? oppositeDir(outDir) : outDir;
      return {
        name: nm,
        nodeType: target.nodeType,
        stake: target.stake,
        stakeM: target.stakeM,
        direction: nextDir,
        didUturn: autoUturn,
        actionMode: autoUturn ? "uturn" : (isRevisit && target.nodeType === "toll_gate" ? "pass" : target.defaultAction),
        noteTemplate: autoUturn ? TOLL_GATE_MODES[3].tpl : (isRevisit && target.nodeType === "toll_gate" ? TOLL_GATE_MODES[0].tpl : target.tpl),
        isRevisitPass: Boolean(isRevisit)
      };
    }

    // 第 1 遍：沿走廊优先推进到尚未打卡/未跳过的站点
    while (nextIdx >= 0 && nextIdx < SQUAD3_CORRIDOR.length) {
      var target = SQUAD3_CORRIDOR[nextIdx];
      var nm = target.nodeType === "service_area" ? (outDir === "广州方向" ? target.southName : target.northName) : target.name;
      if (!isAlreadyVisitedOrSkipped(nm, target.nodeType)) {
        return buildCandFromCorridor(target, false);
      }
      nextIdx += step;
    }

    // 第 2 遍（中途掉头且仍有未遍历必巡站时）：允许按行驶方向重复过站（直行或至前方收费站再掉头折返补完剩余站点）
    if (allowRevisitOnRemaining) {
      var immIdx = idx + step;
      while (immIdx >= 0 && immIdx < SQUAD3_CORRIDOR.length) {
        var immTarget = SQUAD3_CORRIDOR[immIdx];
        // 重复过站优先给出前方收费站（可直行或掉头折返），跳过已查过的同侧服务区
        if (immTarget.nodeType === "toll_gate") {
          return buildCandFromCorridor(immTarget, true);
        }
        immIdx += step;
      }
    }
    return null;
  }

  var SHOW_ALL_PRESET_KEY = "luzheng_pr_show_all_nodes_v1";
  function loadShowAllNodes() {
    try { return global.localStorage && global.localStorage.getItem(SHOW_ALL_PRESET_KEY) === "1"; } catch (_) { return false; }
  }
  function saveShowAllNodes(val) {
    try { if (global.localStorage) global.localStorage.setItem(SHOW_ALL_PRESET_KEY, val ? "1" : "0"); } catch (_) {}
  }

  function resolveEntryStakeM(entry, exact) {
    if (!entry) return null;
    var anchor = readUturnStake(entry.uturnStake);
    if (anchor !== null && entry.didUturn) return anchor;
    var stake = readPatrolStake(entry.stakeM, true) ?? readPatrolStake(entry.stake);
    if (stake !== null) return stake;
    var fromText = exact ? null : parseStakeFirstAndAll(entry.stake || "").first;
    if (fromText !== null) return fromText;
    var nm = String(entry.name || "").trim();
    if (Object.prototype.hasOwnProperty.call(KNOWN_STATION_STAKES, nm)) return KNOWN_STATION_STAKES[nm];
    return null;
  }

  /**
   * 预览态渲染模板：未产生的开始/结束时间用 --时--分，绝不裸露 {开始时间}/{卫生范围}/{服务区施工句} 等占位符。
   */
  function previewEntryNote(entry, dir) {
    var e = entry || {};
    var saFlags = defaultServiceAreaFlags(e.name, e.serviceAreaFlags);
    var custom = !e.arrivedAt && !e.noteManuallyEdited && getPatrolEntryStationSettings(e)?.defaultDesc;
    return renderNodeNoteTemplate(custom || e.note || "{开始时间}到达{节点}，沿途路况正常。", Object.assign({}, e, {
      direction: dir || e.direction || "",
      serviceAreaFlags: saFlags,
      startTime: e.arrivedAt ? formatCNTime(e.arrivedAt) : "--时--分",
      endTime: e.leftAt ? formatCNTime(e.leftAt) : "--时--分",
      subEndTime: e.subLeftAt ? formatCNTime(e.subLeftAt) : "--时--分",
      reportTime: e.reportAt ? formatCNTime(e.reportAt) : "--时--分"
    }));
  }

  /**
   * 核心规则：
   * - 非收费站节点保留原位跳过。
   * - 收费站保留去程跳过记录，可在后续掉头节点后安排反向补查。
   *   多站跳过时严格按不变的 origOrder 降序稳定排列（与跳过点击顺序无关）
   * - U 后同方向已存在同名站点时合并标为「去程跳过 · 补查」，不重复生成
   */
  function relocateSkippedEntry(entries, skipIdx, run) {
    var list = Array.isArray(entries) ? entries.map(function (x, i) {
      var copy = Object.assign({}, x);
      if (copy && !isFinite(Number(copy.origOrder))) copy.origOrder = i;
      return copy;
    }) : [];
    var target = list[skipIdx];
    if (!target) return { entries: list, relocated: false };
    var tType = String(target.entryType || "toll_gate");
    // 施工、服务区等记录仍须归属原路段。
    if (tType !== "toll_gate") {
      target.skipped = true;
      return { entries: list, relocated: false, reason: "stay_in_place" };
    }
    if (target.relocatedFromSkip) {
      target.skipped = true;
      return { entries: list, relocated: false, reason: "already_relocated" };
    }
    if (!target.isManualExtra) {
      var vSet = buildVisitedSets(list);
      if (vSet.visitedTollGates.has(normalizeStationKey(target.name))) {
        target.skipped = true;
        return { entries: list, relocated: false, reason: "already_visited" };
      }
    }
    var uturnIdx = -1;
    // 严格从 skipIdx + 1 向后搜索未打卡的待处理掉头节点，绝不命中前面已打卡的掉头站
    for (var i = skipIdx + 1; i < list.length; i++) {
      if (list[i] && !list[i].skipped && !list[i].arrivedAt && (list[i].didUturn || list[i].isUturn)) {
        uturnIdx = i;
        break;
      }
    }
    if (uturnIdx < 0) {
      target.skipped = true;
      return { entries: list, relocated: false, reason: "no_uturn_ahead" };
    }
    var config = getPatrolDirectionConfig(run);
    var side = patrolDirectionSide(config, target.direction || list[uturnIdx].direction);
    if (!side) {
      target.skipped = true;
      return { entries: list, relocated: false };
    }
    var flippedDir = side === 1 ? config.descending.label : config.ascending.label;
    var dupIdx = -1;
    for (var j = uturnIdx + 1; j < list.length; j++) {
      if (list[j] && !list[j].skipped && !list[j].arrivedAt && list[j].name === target.name &&
          patrolDirectionSide(config, list[j].direction || flippedDir) === -side) {
        dupIdx = j;
        break;
      }
    }
    if (dupIdx >= 0) {
      target.skipped = true;
      target.relocatedToEntryId = list[dupIdx].entryId;
      list[dupIdx].relocatedFromSkip = true;
      list[dupIdx].recheckBadge = "去程跳过 · 补查";
      list[dupIdx].originalIndex = skipIdx;
      list[dupIdx].originalDirection = target.direction;
      return { entries: list, relocated: true, mergedIntoExisting: true };
    }
    // 同一个去程节点只生成一次补查，避免恢复后再跳过时重复排站。
    target.skipped = true;
    var recheckId = target.entryId + "_recheck";
    if (list.some(function (entry) { return entry && entry.entryId === recheckId; })) {
      return { entries: list, relocated: false };
    }
    var removed = Object.assign({}, target, { entryId: recheckId });
    removed.originalIndex = skipIdx;
    removed.originalDirection = removed.direction;
    removed.direction = flippedDir;
    removed.skipped = false;
    removed.arrivedAt = "";
    delete removed.times;
    delete removed.lockedTimeSlots;
    removed.relocatedFromSkip = true;
    removed.recheckBadge = "补查";
    list.splice(uturnIdx + 1, 0, removed);

    // 对紧邻 U 之后的「补查」站群按 origOrder 降序稳定重排（彻底消除跳过顺序导致的乱序 Bug）
    var blkStart = uturnIdx + 1;
    var blkEnd = blkStart;
    while (blkEnd < list.length && list[blkEnd] && list[blkEnd].relocatedFromSkip && list[blkEnd].recheckBadge === "补查") {
      blkEnd += 1;
    }
    if (blkEnd - blkStart > 1) {
      var block = list.slice(blkStart, blkEnd).sort(function (a, b) {
        return (Number(b.origOrder) || 0) - (Number(a.origOrder) || 0);
      });
      for (var k = 0; k < block.length; k++) {
        list[blkStart + k] = block[k];
      }
    }
    return { entries: list, relocated: true, mergedIntoExisting: false };
  }

  /**
   * 检测模板中是否存在重复收费站或重复同区服务区（不删改原模板）。
   */
  function detectDuplicateTemplateStops(tpl) {
    var nodes = (tpl && Array.isArray(tpl.nodes)) ? tpl.nodes : [];
    var seenToll = {};
    var seenSa = {};
    var dups = [];
    nodes.forEach(function (n) {
      if (!n || !n.name) return;
      var nm = String(n.name).trim();
      if (n.nodeType === "toll_gate") {
        if (seenToll[nm]) dups.push(nm);
        seenToll[nm] = true;
      } else if (n.nodeType === "service_area") {
        if (seenSa[nm]) dups.push(nm);
        seenSa[nm] = true;
      }
    });
    return dups;
  }

  function deduplicateTemplate(tpl) {
    if (!tpl || !Array.isArray(tpl.nodes)) return tpl;
    var seenToll = {};
    var seenSa = {};
    var nextNodes = tpl.nodes.filter(function (n) {
      if (!n || !n.name) return true;
      var nm = String(n.name).trim();
      if (n.nodeType === "toll_gate") {
        if (seenToll[nm]) return false;
        seenToll[nm] = true;
      } else if (n.nodeType === "service_area") {
        if (seenSa[nm]) return false;
        seenSa[nm] = true;
      }
      return true;
    });
    return Object.assign({}, tpl, { nodes: nextNodes, updatedAt: Date.now() });
  }

  function undoRelocatedEntry(entries, entryId) {
    var list = Array.isArray(entries) ? entries.map(function (x) { return Object.assign({}, x); }) : [];
    var idx = list.findIndex(function (x) { return x && x.entryId === entryId; });
    if (idx < 0) return list;
    var item = list[idx];
    if (!item.relocatedFromSkip) return list;
    if (item.recheckBadge === "去程跳过 · 补查") {
      delete item.recheckBadge;
      item.relocatedFromSkip = false;
      var src = list.find(function (x) { return x && x.relocatedToEntryId === entryId; });
      if (src) { src.skipped = false; delete src.relocatedToEntryId; }
      return list;
    }
    var original = list.find(function (x) { return x && x.skipped && x.entryId + "_recheck" === entryId; });
    if (original) {
      original.skipped = false;
      list.splice(idx, 1);
      return list;
    }
    var removed = list.splice(idx, 1)[0];
    var restorePos = Math.min(list.length, Math.max(0, Number(removed.originalIndex) || 0));
    if (removed.originalDirection) removed.direction = removed.originalDirection;
    removed.relocatedFromSkip = false;
    delete removed.recheckBadge;
    delete removed.originalIndex;
    delete removed.originalDirection;
    list.splice(restorePos, 0, removed);
    return list;
  }

  function indexPatrolStakes(sites, parsedStakes) {
    sites.forEach(function (site) {
      if (!site || parsedStakes.has(site)) return;
      var parsed = parseStakeFirstAndAll(site.stake || "");
      parsed.min = Math.min.apply(null, parsed.all);
      parsed.max = Math.max.apply(null, parsed.all);
      parsedStakes.set(site, parsed);
    });
    return parsedStakes;
  }

  function assignConstructionsToLegs(entries, effDirs, sites, parsedStakes) {
    var list = Array.isArray(entries) ? entries : [];
    var constructionList = Array.isArray(sites) ? sites : [];
    var stakes = parsedStakes || indexPatrolStakes(constructionList, new Map());
    var legMap = {};
    var assignedIds = new Set();
    var prevIdx = -1;
    var prevStakeM = null;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || e.skipped) continue;
      var curStakeM = resolveEntryStakeM(e);
      if (prevIdx >= 0 && prevStakeM !== null && curStakeM !== null && prevStakeM !== curStakeM) {
        var lo = Math.min(prevStakeM, curStakeM);
        var hi = Math.max(prevStakeM, curStakeM);
        var legDir = dirToLabel((effDirs && effDirs[prevIdx]) || (list[prevIdx] && list[prevIdx].direction) || e.direction || "广州方向");
        var hits = [];
        constructionList.forEach(function (cs) {
          if (!cs || assignedIds.has(String(cs.id))) return;
          var parsed = stakes.get(cs);
          if (parsed.all.length === 0) return;
          if (parsed.min <= hi && parsed.max >= lo && matchDirCompat(cs.direction || "", legDir)) {
            hits.push(cs);
            assignedIds.add(String(cs.id));
          }
        });
        if (hits.length > 0) legMap[i] = sortConstructionsByDirection(hits, legDir, stakes);
      }
      if (curStakeM !== null) { prevIdx = i; prevStakeM = curStakeM; }
    }
    var unassigned = (Array.isArray(sites) ? sites : []).filter(function (cs) {
      return cs && !assignedIds.has(String(cs.id));
    });
    return { legMap: legMap, unassigned: unassigned };
  }

  // 模块级统一 UI 状态（主页内嵌与弹窗共享同一份 active 趟次，杜绝状态分叉）
  /**
   * 兜底清理任何裸露占位符（如未结束检查时的 {结束时间}），绝不直接展示或复制到剪贴板。
   */
  function sanitizeNoteForDisplay(txt) {
    return String(txt || "")
      .replace(/\{结束时间\}/g, "--时--分")
      .replace(/\{开始时间\}/g, "--时--分")
      .replace(/\{子项结束时间\}/g, "--时--分")
      .replace(/\{接报时间\}/g, "--时--分")
      .replace(/\{节点\}/g, "")
      .replace(/\{卫生范围\}/g, "场区、大堂及公共卫生间卫生")
      .replace(/\{停放前缀\}/g, "场区")
      .replace(/\{服务区施工句\}/g, "")
      .replace(/\{新方向\}/g, "")
      .replace(/\{方向\}/g, "");
  }

  function buildShiftTimeIso(shiftDateStr, hhmm, fallbackNowMs) {
    var m = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return formatIsoWithOffset(fallbackNowMs || Date.now());
    var dStr = /^\d{4}-\d{2}-\d{2}$/.test(String(shiftDateStr || ""))
      ? String(shiftDateStr)
      : formatIsoWithOffset(Date.now()).slice(0, 10);
    return dStr + "T" + String(m[1]).padStart(2, "0") + ":" + m[2] + ":00+08:00";
  }

  function openDirectionPickerModal(onPicked, tpls) {
    var body = document.createElement("div");
    body.className = "section-stack";
    var grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";
    var closeRef = null;
    [
      { kind: "gz_first", label: "先往广州", sub: "云东海 → 黄田" },
      { kind: "gx_first", label: "先往广西", sub: "黄田 → 云东海" }
    ].forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-primary";
      b.style.cssText = "display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:64px;gap:2px;";
      var t = document.createElement("strong"); t.textContent = it.label;
      var s = document.createElement("span"); s.style.cssText = "font-size:11px;opacity:0.85;"; s.textContent = it.sub;
      b.appendChild(t); b.appendChild(s);
      b.addEventListener("click", function () {
        if (closeRef) closeRef();
        onPicked(it.kind, null);
      });
      grid.appendChild(b);
    });
    body.appendChild(grid);
    var customTpls = (tpls || []).filter(function (t) {
      var k = detectRouteKindFromName(t.name);
      return k !== "gz_first" && k !== "gx_first";
    });
    if (customTpls.length > 0) {
      var ctBox = document.createElement("div");
      ctBox.className = "section-stack";
      customTpls.forEach(function (ct) {
        var cb = document.createElement("button");
        cb.type = "button"; cb.className = "btn btn-sm btn-outline";
        cb.textContent = cleanTemplateDisplayName(ct.name);
        cb.addEventListener("click", function () {
          if (closeRef) closeRef();
          onPicked("custom", ct);
        });
        ctBox.appendChild(cb);
      });
      body.appendChild(App.UI.createFormGroup("自定义模板", ctBox));
    }
    closeRef = App.UI.openModal({ title: "选择巡查方向", bodyEl: body });
  }

  // ==================== 统一施工状态发群话术与确认弹窗 ====================

  var EVENT_DOT_META = {
    construction: { short: "施", label: "施工" },
    clearing: { short: "障", label: "清障" },
    accident: { short: "故", label: "事故" },
    breakdown: { short: "车", label: "故障车" },
    emergency: { short: "急", label: "应急" },
    overload: { short: "超", label: "拒超" }
  };

  function isIssueClosedStatus(status) {
    var s = String(status || "").trim();
    return s === "已闭环" || s === "已销号" || s === "已办结";
  }

  function classifyIssueEventKind(ev) {
    var parts = [
      ev && ev.category || "",
      ev && ev.type || "",
      ev && ev.eventType || "",
      ev && Array.isArray(ev.eventTypes) ? ev.eventTypes.join(" ") : "",
      ev && Array.isArray(ev.autoTags) ? ev.autoTags.join(" ") : "",
      ev && ev.description || "",
      ev && ev.note || ""
    ];
    var txt = parts.join(" ");
    var lower = txt.toLowerCase();
    // 优先识别清障/障碍物别名（如“撞障碍物”、“路面障碍物”、“处理路面障碍物”、“抛洒物”），避免误判为事故
    if (/撞障碍物|路面障碍物|处理路面障碍物|障碍物|清障|抛洒|散落|轮胎皮|轮胎|木方|木板|纸箱|铁块/.test(txt) || /\b(clearing|obstacle)\b/.test(lower)) {
      return "clearing";
    }
    if (/故障车|抛锚|违停|坏车/.test(txt) || /\bbreakdown\b/.test(lower)) return "breakdown";
    if (/拒超|治超|超限/.test(txt) || /\boverload\b/.test(lower)) return "overload";
    if (/事故|追尾|侧翻|碰撞|撞车|撞护栏|单方事故/.test(txt) || /\baccident\b/.test(lower)) return "accident";
    if (/行人|火情|自燃|起火|应急/.test(txt) || /\bemergency\b/.test(lower)) return "emergency";
    return "emergency";
  }

  function isIssueInRunScope(ev, run, nowMs) {
    if (!ev || ev.deleted || !run) return false;
    if (ev.sourceRunId && String(ev.sourceRunId) === String(run.id)) return true;
    var evMs = NaN;
    var rawTime = ev.foundAt || ev.createdAt || ev.date || "";
    if (typeof rawTime === "number" && isFinite(rawTime) && rawTime > 0) {
      evMs = rawTime;
    } else if (typeof rawTime === "string" && rawTime.trim()) {
      var parsed = parseTimeMs(rawTime);
      if (isFinite(parsed) && parsed > 0) evMs = parsed;
    }
    if (!isFinite(evMs) || evMs <= 0) return false;
    var startMs = parseTimeMs(run.startedAt || "");
    if (!isFinite(startMs) || startMs <= 0) {
      var firstArr = (Array.isArray(run.entries) ? run.entries : []).find(function (x) { return x && x.arrivedAt; });
      if (firstArr) startMs = parseTimeMs(firstArr.arrivedAt);
    }
    if (!isFinite(startMs) || startMs <= 0) {
      // 回退：仅匹配同一班次日期，不混入跨日历史旧账
      var runDate = String(run.shiftDate || "").slice(0, 10);
      var evDate = formatIsoWithOffset(evMs).slice(0, 10);
      return Boolean(runDate && evDate === runDate);
    }
    var endMs = (run.status === "active")
      ? ((typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now()) + 10 * 60 * 1000)
      : (parseTimeMs(run.finishedAt || "") || (startMs + 8 * 3600 * 1000));
    if (!isFinite(endMs) || endMs < startMs) endMs = startMs + 8 * 3600 * 1000;
    return evMs >= (startMs - 10 * 60 * 1000) && evMs <= (endMs + 10 * 60 * 1000);
  }

  function isRealStationEntry(e) {
    if (!e) return false;
    var t = String(e.entryType || "").trim();
    if (t === "obstacle" || t === "construction_check" || t === "issue" || t === "mobile_team") return false;
    return true;
  }

  function computePatrolProgress(run, timelineItems, options) {
    var o = options || {};
    var entries = (run && Array.isArray(run.entries)) ? run.entries : [];
    var doneStations = 0;
    var pendingStations = 0;
    var skippedStations = 0;
    var lastDoneStation = null;
    var lastDoneIdx = -1;
    var nextPendingStation = null;
    var nextPendingIdx = -1;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!isRealStationEntry(e)) continue;
      if (e.skipped) {
        skippedStations += 1;
        continue;
      }
      if (e.arrivedAt) {
        doneStations += 1;
        lastDoneStation = e;
        lastDoneIdx = i;
      } else {
        pendingStations += 1;
        if (!nextPendingStation) {
          nextPendingStation = e;
          nextPendingIdx = i;
        }
      }
    }
    var consIds = new Set();
    var evIds = new Set();
    (Array.isArray(timelineItems) ? timelineItems : []).forEach(function (it) {
      if (!it) return;
      if (it.sourceType === "construction" || it.kind === "construction") {
        if (it.sourceId) consIds.add(String(it.sourceId));
      } else {
        evIds.add(String(it.sourceType || "issue") + ":" + String(it.sourceId || ""));
      }
    });
    if (o.legMap && typeof o.legMap === "object") {
      Object.keys(o.legMap).forEach(function (k) {
        var arr = o.legMap[k];
        if (!Array.isArray(arr)) return;
        arr.forEach(function (cs) {
          if (cs && cs.id) consIds.add(String(cs.id));
        });
      });
    }
    var constructionCount = consIds.size;
    var eventCount = evIds.size;
    return {
      doneStations: doneStations,
      pendingStations: pendingStations,
      skippedStations: skippedStations,
      lastDoneStation: lastDoneStation,
      lastDoneIdx: lastDoneIdx,
      nextPendingStation: nextPendingStation,
      nextPendingIdx: nextPendingIdx,
      constructionCount: constructionCount,
      eventCount: eventCount,
      viaTotal: constructionCount + eventCount
    };
  }

  function getActiveRunId() {
    var runs = loadRuns();
    var r = getActiveRun(runs);
    return (r && r.id) ? String(r.id) : "";
  }

  function buildPatrolTimelineItems(run, constructions, issues) {
    var items = [];
    var seen = new Set();
    var collapsedSet = new Set((run && Array.isArray(run.collapsedConstructionIds)) ? run.collapsedConstructionIds.map(String) : []);
    (Array.isArray(constructions) ? constructions : []).forEach(function (cs) {
      if (!cs || !cs.id || cs.deleted) return;
      if (!collapsedSet.has(String(cs.id))) return;
      var k = "construction:" + cs.id;
      if (seen.has(k)) return;
      seen.add(k);
      items.push({
        kind: "construction",
        sourceType: "construction",
        sourceId: String(cs.id),
        short: "施",
        label: String(cs.title || cs.content || "涉路施工").slice(0, 32),
        dir: shortDirLabel(cs.direction || ""),
        stakeText: String(cs.stake || ""),
        state: cs.status === "待整改" ? "rectify" : ((cs.exitStatus === "已撤场" || cs.status === "已结束") ? "done" : "active"),
        timeLabel: cs.lastCheckedAt ? formatCNTime(cs.lastCheckedAt) : "",
        raw: cs
      });
    });
    (Array.isArray(issues) ? issues : []).forEach(function (ev) {
      if (!ev || !ev.id || ev.deleted) return;
      var kind = classifyIssueEventKind(ev);
      var k = "issue:" + ev.id;
      if (seen.has(k)) return;
      seen.add(k);
      var meta = EVENT_DOT_META[kind] || EVENT_DOT_META.emergency;
      items.push({
        kind: kind,
        sourceType: "issue",
        sourceId: String(ev.id),
        short: meta.short,
        label: String(ev.description || meta.label).slice(0, 36),
        dir: shortDirLabel(ev.direction || ""),
        stakeText: String(ev.stake || ""),
        state: isIssueClosedStatus(ev.status) ? "done" : "active",
        statusText: String(ev.status || "待处理"),
        timeLabel: ev.foundAt ? formatCNTime(ev.foundAt) : (ev.createdAt ? formatCNTime(ev.createdAt) : ""),
        afterNodeId: String(ev.afterNodeId || ""),
        raw: ev
      });
    });
    return items;
  }

  function normalizeConstructionStatusKey(status) {
    var s = String(status || "").trim();
    if (s === "setup" || s === "布设中") return "setup";
    if (s === "withdrawing" || s === "撤场中" || s === "正在撤场") return "withdrawing";
    if (s === "withdrawn" || s === "已撤场" || s === "已结束") return "withdrawn";
    if (s === "rectify" || s === "整改" || s === "待整改" || s === "问题整改") return "rectify";
    return "checked";
  }

  function getConstructionStatusZh(key) {
    var map = { setup: "布设中", checked: "检查", withdrawing: "撤场中", withdrawn: "已撤场", rectify: "整改" };
    return map[key] || "检查";
  }

  function buildConstructionGroupMessage(item, targetStatus, options) {
    var o = options || {};
    var key = normalizeConstructionStatusKey(targetStatus);
    var cs = item || {};
    var timeLabel = o.timeLabel || formatCNTime(o.timeIso || Date.now());
    var dirRaw = dirToLabel(cs.direction || "");
    var dirLabel = (dirRaw === "广州方向" || dirRaw === "广西方向") ? dirRaw : "";
    var stakeRaw = String(cs.stake || "").trim();
    var stakeMs = stakeRaw.match(/[Kk]?\d{3,4}(?:\+\d{1,3})?/g);
    var stake = stakeRaw;
    if (stakeMs && stakeMs.length >= 2) {
      var toM = function (tok) {
        var m = tok.match(/[Kk]?(\d{3,4})(?:\+(\d{1,3}))?/);
        return m ? (Number(m[1]) * 1000 + Number(m[2] || 0)) : NaN;
      };
      var isDesc = /广西|down/.test(dirLabel);
      var picked = stakeMs[0], pickedM = toM(stakeMs[0]);
      for (var si = 1; si < stakeMs.length; si += 1) {
        var cm = toM(stakeMs[si]);
        if (isFinite(cm) && (!isFinite(pickedM) || (isDesc ? cm > pickedM : cm < pickedM))) {
          picked = stakeMs[si]; pickedM = cm;
        }
      }
      stake = picked.toUpperCase();
    } else if (stakeMs && stakeMs.length === 1) {
      stake = stakeMs[0].toUpperCase();
    }
    var titleRaw = String(cs.title || cs.content || cs.project || "").trim();
    var titlePart = titleRaw ? titleRaw : "";
    var loc = [dirLabel, stake, titlePart].filter(Boolean).join("");
    var lanes = String(cs.lanes || "").trim();
    var lanePart = lanes ? ("，占用" + lanes) : "";
    var issueNote = String(o.issueNote || "").trim() || "存在安全隐患";

    var unitRaw = String(cs.unit || cs.company || "").trim();
    if (!unitRaw) {
      unitRaw = String(cs.contractor || "").replace(/安全员\s*[:：]?\s*/g, "").replace(/(1\d{10}|0\d{2,3}-?\d{7,8})/g, "").trim().split(/\s+/)[0] || "";
    }
    var laneCloseTxt = lanes ? ("封闭" + lanes.replace(/^封闭/, "")) : "";
    if (key === "setup") {
      return "巡查至" + dirLabel + stake + "，" + unitRaw + laneCloseTxt + titlePart + "施工，正在布设交安设施中。";
    }
    if (key === "withdrawing") {
      return timeLabel + "巡查至" + dirLabel + stake + unitRaw + titlePart + "施工现场，已施工完毕，正在回收交安设施。";
    }
    if (key === "withdrawn") {
      return timeLabel + "巡查至" + dirLabel + stake + unitRaw + titlePart + "施工现场，已撤场。";
    }
    if (key === "rectify") {
      return timeLabel + "检查" + loc + "发现问题：" + issueNote + "，已责令现场立即整改。";
    }
    return timeLabel + "巡查至" + loc + "施工现场" + lanePart + "，经检查，许可证件真实有效，施工符合方案要求，现场秩序情况正常，" + timeLabel + "结束检查。";
  }

  function openConstructionStatusCopyDialog(item, targetStatus, options) {
    var o = options || {};
    var key = normalizeConstructionStatusKey(targetStatus);
    var zhLabel = getConstructionStatusZh(key);
    var isSame = Boolean(o.isSameStatus);
    var nowIso = formatIsoWithOffset(Date.now());
    var baseDate = nowIso.slice(0, 10);
    var curHHMM = nowIso.slice(11, 16);

    var body = document.createElement("div");
    body.className = "section-stack";

    var tRow = document.createElement("div");
    tRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;";
    var tIn = document.createElement("input");
    tIn.type = "text";
    tIn.setAttribute("inputmode", "numeric");
    tIn.className = "form-control";
    tIn.style.cssText = "width:84px;min-height:36px;height:36px;padding:4px 8px;font-size:15px;";
    tIn.value = curHHMM;
    tRow.appendChild(tIn);

    function nudge(delta) {
      if (App.NumericInputs && typeof App.NumericInputs.shiftTimeMinutes === "function") {
        var res = App.NumericInputs.shiftTimeMinutes(baseDate, tIn.value || curHHMM, delta);
        if (res) tIn.value = res.hhmm;
      }
      refreshPreview();
    }
    [{ l: "此刻", d: null }, { l: "−5", d: -5 }, { l: "−1", d: -1 }, { l: "+1", d: 1 }, { l: "+5", d: 5 }].forEach(function (cfg) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "btn btn-sm btn-outline pr-mini-btn"; b.textContent = cfg.l;
      b.addEventListener("click", function () {
        if (cfg.d === null) tIn.value = formatIsoWithOffset(Date.now()).slice(11, 16);
        else nudge(cfg.d);
        refreshPreview();
      });
      tRow.appendChild(b);
    });
    body.appendChild(App.UI.createFormGroup("发群时间", tRow));

    var issueNoteIn = null;
    if (key === "rectify") {
      issueNoteIn = document.createElement("input");
      issueNoteIn.type = "text"; issueNoteIn.className = "form-control";
      issueNoteIn.placeholder = "选填整改说明（如：安全锥间距不足）";
      body.appendChild(App.UI.createFormGroup("整改说明", issueNoteIn));
    }

    var previewTa = document.createElement("textarea");
    previewTa.className = "form-control"; previewTa.rows = 4;
    body.appendChild(App.UI.createFormGroup("发群话术预览（可微调）", previewTa));

    function refreshPreview() {
      var m = String(tIn.value || "").match(/(\d{1,2}):(\d{2})/);
      var tLbl = m ? (String(m[1]).padStart(2, "0") + "时" + m[2] + "分") : formatCNTime(Date.now());
      previewTa.value = buildConstructionGroupMessage(item, key, {
        timeLabel: tLbl,
        issueNote: issueNoteIn ? issueNoteIn.value : ""
      });
    }
    var composing = false;
    tIn.addEventListener("input", function () { if (!composing) refreshPreview(); });
    if (issueNoteIn) {
      issueNoteIn.addEventListener("compositionstart", function () { composing = true; });
      issueNoteIn.addEventListener("compositionend", function () { composing = false; refreshPreview(); });
      issueNoteIn.addEventListener("input", function () { if (!composing) refreshPreview(); });
    }
    refreshPreview();

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var skipBtn = document.createElement("button");
    skipBtn.type = "button"; skipBtn.className = "btn btn-outline"; skipBtn.style.flex = "1"; skipBtn.textContent = "不复制";
    var copyBtn = document.createElement("button");
    copyBtn.type = "button"; copyBtn.className = "btn btn-primary"; copyBtn.style.flex = "1.4"; copyBtn.textContent = "复制话术发群";
    footer.appendChild(skipBtn);
    footer.appendChild(copyBtn);

    var titleStr = isSame
      ? ("当前「" + zhLabel + "」· 是否重新复制发群话术？")
      : ("已切换为「" + zhLabel + "」· 是否复制发群话术？");
    var close = App.UI.openModal({ title: titleStr, bodyEl: body, footerEl: footer });

    function finish(copied) {
      close();
      if (typeof o.onClosed === "function") o.onClosed(copied);
    }
    skipBtn.addEventListener("click", function () { finish(false); });
    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(previewTa.value.trim()).then(function (ok) {
        App.UI.showToast(ok ? "已复制，可直接发群" : "复制失败", ok ? "success" : "warning");
        finish(Boolean(ok));
      });
    });
  }

  var PENDING_ALERTS_KEY = "luzheng_pr_pending_alerts_v1";
  function loadPendingAlerts() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(PENDING_ALERTS_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }
  function savePendingAlerts(list) {
    try { if (global.localStorage) global.localStorage.setItem(PENDING_ALERTS_KEY, JSON.stringify(Array.isArray(list) ? list : [])); } catch (_) {}
  }

  function parseMonitorAlertText(rawText) {
    var s = String(rawText || "").replace(/\s+/g, " ").trim();
    var kind = "突发事件";
    var category = "none";
    if (/故障车|抛锚|停在/.test(s)) { kind = "故障车"; category = "brokenVehicleHelped"; }
    else if (/事故|撞|追尾|侧翻/.test(s)) { kind = "事故"; category = "accident"; }
    else if (/障碍物|散落物|轮胎皮|铁块|木方|纸箱|石块|树枝/.test(s)) { kind = "障碍物"; category = "roadObstacles"; }
    else if (/行人/.test(s)) { kind = "行人"; category = "pedestriansRemoved"; }
    else if (/违停/.test(s)) { kind = "违停"; category = "illegalParkingRemoved"; }

    var dir = "";
    if (/广州方向|北行|上行/.test(s)) dir = "广州方向";
    else if (/广西方向|怀集|南行|下行/.test(s)) dir = "广西方向";

    var stakeM = s.match(/K\s*\d{3,4}(?:\s*\+\s*\d{1,3})?/i);
    var stake = stakeM ? stakeM[0].replace(/\s+/g, "").toUpperCase() : "";
    var plateM = s.match(/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{4,6}/i);
    var plate = plateM ? plateM[0].toUpperCase() : "";

    return {
      raw: s,
      kind: kind,
      category: category,
      direction: dir,
      stake: stake,
      plate: plate,
      summary: [kind, dir, stake, plate].filter(Boolean).join(" · ")
    };
  }

  function openUturnOrAlertModal(currentRun, tpls, onDone) {
    var body = document.createElement("div");
    body.className = "section-stack";
    var ta = document.createElement("textarea");
    ta.className = "form-control";
    ta.rows = 4;
    ta.placeholder = "粘贴监控群发来的故障车、事故或障碍物信息（自动识别类型、方向、桩号、车牌）…";
    body.appendChild(App.UI.createFormGroup("粘贴监控接报信息（选填）", ta));

    var preview = document.createElement("div");
    preview.className = "text-muted";
    preview.style.cssText = "font-size:12px;min-height:20px;line-height:1.4;";
    preview.textContent = "未粘贴信息时，可直接点下方「仅掉头往对向」。";
    body.appendChild(preview);

    ta.addEventListener("input", function () {
      var p = parseMonitorAlertText(ta.value);
      preview.textContent = ta.value.trim() ? ("识别结果：" + p.summary) : "未粘贴信息时，可直接点下方「仅掉头往对向」。";
    });

    var footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var onlyTurnBtn = document.createElement("button");
    onlyTurnBtn.type = "button"; onlyTurnBtn.className = "btn btn-sm btn-outline"; onlyTurnBtn.style.flex = "1";
    onlyTurnBtn.textContent = "仅掉头往对向";
    var pinBtn = document.createElement("button");
    pinBtn.type = "button"; pinBtn.className = "btn btn-sm btn-primary"; pinBtn.style.flex = "1.4";
    pinBtn.textContent = "识别并置顶提醒";
    footer.appendChild(onlyTurnBtn);
    footer.appendChild(pinBtn);

    var close = App.UI.openModal({ title: "掉头 / 监控接报", bodyEl: body, footerEl: footer });

    onlyTurnBtn.addEventListener("click", function () {
      close();
      openDirectionPickerModal(function (kind, customTpl) {
        var nextTpl = customTpl || (tpls.find(function (t) { return detectRouteKindFromName(t.name) === kind; }) || buildExampleTemplate(kind));
        if (!customTpl) {
          var prp = App.Modules && App.Modules["patrol-route-planner"];
          if (prp && typeof prp.setActiveRouteByKind === "function") prp.setActiveRouteByKind(kind);
        }
        var nextRun = createRunFromTemplate(nextTpl, getActivePatrolShiftContext() || currentRun);
        if (!saveNewPatrolRun(nextRun)) return;
        currentRun.status = "finished";
        currentRun.updatedAt = Date.now();
        App.CustomDB.savePatrolRouteRun(currentRun);
        sharedSelectedRunId = nextRun.id;
        sharedExpandedEntryId = (nextRun.entries[0] && nextRun.entries[0].entryId) || "";
        if (typeof onDone === "function") onDone();
      }, tpls);
    });

    pinBtn.addEventListener("click", function () {
      var rawTxt = ta.value.trim();
      if (!rawTxt) {
        App.UI.showToast("请先粘贴监控接报信息", "warning");
        ta.focus();
        return;
      }
      var parsed = parseMonitorAlertText(rawTxt);
      if (App.PiiGuard?.blockSensitiveWrite(parsed)) return;
      var list = loadPendingAlerts();
      list.unshift({
        id: "pa_" + Date.now().toString(36),
        kind: parsed.kind,
        category: parsed.category,
        direction: parsed.direction || (currentRun && currentRun.entries && currentRun.entries[0] ? currentRun.entries[0].direction : "广州方向"),
        stake: parsed.stake,
        plate: parsed.plate,
        raw: parsed.raw,
        reportAt: formatIsoWithOffset(Date.now())
      });
      savePendingAlerts(list);
      close();
      App.UI.showToast("已识别并置顶提醒，到场/清理后点「已到场/已清理」记录", "success");
      if (typeof onDone === "function") onDone();
    });
  }

  var sharedTimeDirtyMap = {};
  var sharedNoteExpandedMap = {};
  var sharedTimeDraftMap = {};

  var sharedSelectedRunId = "";
  var sharedExpandedEntryId = "";
  var sharedEditingCheckedId = ""; // 显式编辑某个已打卡节点时锁定，防重渲染被自动收起或跳走
  var sharedDotDetailKey = ""; // "entry:<id>" | "cons:<idx>" | ""（互斥，仅展开 1 块）
  var TRACK_ISSUES_KEY = "luzheng_pr_track_issues_v1";
  var SAME_LOCATION_PAIRS = {
    "四会中心站|龙甫服务区南区": true,
    "龙甫服务区南区|四会中心站": true,
    "四会中心站|龙甫服务区北区": true,
    "龙甫服务区北区|四会中心站": true
  };

  /**
   * 80 km/h 站间防误点双重校验纯函数：
   * 1) 顺序防跳点：前方仍有未打卡且未跳过站点 -> kind: "order"
   * 2) 物理最小耗时（基于完整秒级 ISO 时间戳）：
   *    - 同址节点豁免 (0s)
   *    - 时间倒流 (<0s) -> kind: "time_backward"
   *    - 已知桩号/距离 (distanceKm > 0): minSeconds = distanceKm * 45 (80 km/h) -> 超速 kind: "speed"
   *    - 无桩号异址站点: 30s 最小冷却 -> kind: "cooldown"
   */
  function validatePatrolCheckinGuard(prevEntry, targetEntry, targetTimeIso, options) {
    var o = options || {};
    if (o.hasPriorUnchecked) {
      return {
        ok: false,
        kind: "order",
        message: "前面还有「" + (o.priorUncheckedName || "前一站") + "」尚未打卡，确定跳过直接打卡「" + ((targetEntry && targetEntry.name) || "此站") + "」吗？"
      };
    }
    if (!prevEntry || (!prevEntry.arrivedAt && !prevEntry.leftAt && !prevEntry.subLeftAt)) return { ok: true };
    var pName = String(prevEntry.name || "").trim();
    var tName = String((targetEntry && targetEntry.name) || "").trim();
    if (pName === tName || SAME_LOCATION_PAIRS[pName + "|" + tName]) {
      return { ok: true };
    }
    var prevMs = parseTimeMs(prevEntry.arrivedAt) || 0;
    var prevLatestMs = prevMs;
    var prevLatestLabel = "打卡";
    function considerPrevTime(rawVal, lbl) {
      var ms = parseTimeMs(rawVal);
      if (ms && ms > prevLatestMs) {
        prevLatestMs = ms;
        prevLatestLabel = lbl;
      }
    }
    considerPrevTime(prevEntry.subLeftAt, "结束");
    considerPrevTime(prevEntry.leftAt, "结束");
    if (prevEntry.times && typeof prevEntry.times === "object") {
      Object.keys(prevEntry.times).forEach(function (tk) {
        considerPrevTime(prevEntry.times[tk], tk === "t1" ? "开始" : "结束");
      });
    }
    var currMs = parseTimeMs(targetTimeIso);
    if (!prevLatestMs || !currMs) return { ok: true };
    var elapsedSec = Math.round((currMs - prevLatestMs) / 1000);
    if (elapsedSec < 0) {
      return {
        ok: false,
        kind: "time_backward",
        elapsedSec: elapsedSec,
        message: "打卡时间早于上一站「" + pName + "」" + prevLatestLabel + "时间（" + formatCNTime(prevLatestMs) + "），疑似时间倒流，仍要继续吗？"
      };
    }
    var distanceKm = Number(o.distanceKm) > 0 ? Number(o.distanceKm) : 0;
    if (!distanceKm) {
      var s1 = resolveEntryStakeM(prevEntry);
      var s2 = resolveEntryStakeM(targetEntry);
      if (s1 !== null && s2 !== null && s1 !== s2) {
        distanceKm = Math.abs(s2 - s1) / 1000;
      }
    }
    if (distanceKm > 0) {
      var minSeconds = distanceKm * 45; // 80 km/h => 45 sec/km
      if (elapsedSec < minSeconds) {
        var mins = Math.floor(elapsedSec / 60);
        var secs = elapsedSec % 60;
        var speedKmh = elapsedSec > 0 ? (distanceKm / (elapsedSec / 3600)) : 999;
        return {
          ok: false,
          kind: "speed",
          distanceKm: Math.round(distanceKm * 100) / 100,
          elapsedSec: elapsedSec,
          minSeconds: Math.round(minSeconds),
          speedKmh: Math.round(speedKmh * 10) / 10,
          message: "相距 " + (Math.round(distanceKm * 100) / 100) + " km，仅间隔 " + mins + " 分 " + secs + " 秒（均速约 " + (Math.round(speedKmh * 10) / 10) + " km/h，超过 80 km/h 上限）"
        };
      }
      return { ok: true, distanceKm: distanceKm, elapsedSec: elapsedSec };
    }
    if (elapsedSec < 30) {
      return {
        ok: false,
        kind: "cooldown",
        elapsedSec: elapsedSec,
        minSeconds: 30,
        message: "距上一站「" + pName + "」仅间隔 " + elapsedSec + " 秒（低于 30 秒冷却），确认不是误点吗？"
      };
    }
    return { ok: true, elapsedSec: elapsedSec };
  }

  function validateEndTimeGuard(entry, endTimeIso) {
    if (!entry || !entry.arrivedAt) return { ok: true };
    var startMs = parseTimeMs(entry.arrivedAt);
    var endMs = parseTimeMs(endTimeIso);
    if (!startMs || !endMs) return { ok: true };
    if (endMs < startMs) {
      return {
        ok: false,
        kind: "time_backward",
        message: "结束时间早于开始时间（" + formatCNTime(startMs) + "），疑似时间倒流，仍要继续吗？"
      };
    }
    return { ok: true };
  }

  /**
   * 从当前 active 巡查趟次推导方向与合法桩号区间（单一上下文源）。
   * 若 prevNode 为掉头节点，其 direction 已是掉头后的新方向；无活跃趟次时返回 null。
   */
  function deriveCurrentPatrolContext(runArg, squadBoundsArg) {
    var run = runArg !== undefined ? runArg : getActiveRun();
    if (!run || run.status !== "active") return null;
    var entries = Array.isArray(run.entries) ? run.entries : [];
    var prevIdx = -1;
    for (var i = entries.length - 1; i >= 0; i--) {
      if (entries[i] && !entries[i].skipped && entries[i].arrivedAt) {
        prevIdx = i;
        break;
      }
    }
    if (prevIdx < 0) return null;
    var prevNode = entries[prevIdx];
    var currentDirection = dirToLabel(prevNode.direction || "广州方向");
    var nextUturnNode = null;
    for (var j = prevIdx + 1; j < entries.length; j++) {
      var cand = entries[j];
      if (cand && !cand.skipped && cand.didUturn) {
        nextUturnNode = cand;
        break;
      }
    }
    var bounds = squadBoundsArg || getSquadStakeBounds();
    var minBound = bounds && isFinite(Number(bounds.minM)) ? Number(bounds.minM) : (bounds && isFinite(Number(bounds.minStakeM)) ? Number(bounds.minStakeM) : null);
    var maxBound = bounds && isFinite(Number(bounds.maxM)) ? Number(bounds.maxM) : (bounds && isFinite(Number(bounds.maxStakeM)) ? Number(bounds.maxStakeM) : null);
    var prevStakeM = resolveEntryStakeM(prevNode);
    var nextUturnStakeM = nextUturnNode ? resolveEntryStakeM(nextUturnNode) : null;
    var minAllowedM = null;
    var maxAllowedM = null;
    var usedFallbackBound = false;

    if (currentDirection === "广西方向") {
      maxAllowedM = prevStakeM;
      if (nextUturnStakeM !== null) {
        minAllowedM = nextUturnStakeM;
      } else if (minBound !== null) {
        minAllowedM = minBound;
        usedFallbackBound = true;
      }
    } else {
      minAllowedM = prevStakeM;
      if (nextUturnStakeM !== null) {
        maxAllowedM = nextUturnStakeM;
      } else if (maxBound !== null) {
        maxAllowedM = maxBound;
        usedFallbackBound = true;
      }
    }

    return {
      runId: run.id || "",
      prevNode: prevNode,
      prevIdx: prevIdx,
      prevStakeM: prevStakeM,
      currentDirection: currentDirection,
      nextUturnNode: nextUturnNode,
      nextUturnStakeM: nextUturnStakeM,
      minAllowedM: minAllowedM,
      maxAllowedM: maxAllowedM,
      squadBounds: { minM: minBound, maxM: maxBound },
      usedFallbackBound: usedFallbackBound,
      missingPrevStake: prevStakeM === null
    };
  }

  function alignUturnNoteDirection(noteTxt, entry, dirLabel) {
    var s = sanitizeNoteForDisplay(noteTxt || "");
    if (!entry || !isRealUturnNode(entry) || !dirLabel) return s;
    var canonical = dirToLabel(dirLabel);
    var opp = oppositeDir(canonical);
    if (s.indexOf("掉头往" + opp) !== -1) {
      s = s.replace(new RegExp("掉头往" + opp, "g"), "掉头往" + canonical);
    }
    return s;
  }

  function formatMetersToStakeLabel(m) {
    if (m === null || m === undefined || !isFinite(Number(m))) return "";
    var n = Math.round(Number(m));
    return "K" + Math.floor(n / 1000) + "+" + String(Math.abs(n % 1000)).padStart(3, "0");
  }

  /**
   * 校验输入桩号与当前方向及巡查区间是否一致（纯函数，兼容单桩号与区间桩号）。
   * - 上一站后方容差默认 300 m；
   * - 掉头位 / 管段边界容差默认 0 m（上限 200 m，绝不放宽到 1000 m）。
   */
  function validateStakeAgainstLeg(stakeInput, selectedDir, patrolCtx, options) {
    var o = options || {};
    var prevTol = isFinite(Number(o.prevToleranceM)) ? Math.max(0, Number(o.prevToleranceM)) : 300;
    var boundaryTol = isFinite(Number(o.boundaryToleranceM)) ? Math.min(200, Math.max(0, Number(o.boundaryToleranceM))) : 0;
    var parsed = parseStakeFirstAndAll(stakeInput || "");
    if (parsed.all.length === 0) {
      return {
        ok: true,
        missingPrevHint: (patrolCtx && patrolCtx.missingPrevStake && patrolCtx.prevNode)
          ? ("当前「" + patrolCtx.prevNode.name + "」未填桩号，仅按管段边界校验（可在自定义库补填）")
          : ""
      };
    }
    var minM = Math.min.apply(null, parsed.all);
    var maxM = Math.max.apply(null, parsed.all);
    var dirLabel = dirToLabel(selectedDir || (patrolCtx ? patrolCtx.currentDirection : "") || "");
    var missingHint = (patrolCtx && patrolCtx.missingPrevStake && patrolCtx.prevNode)
      ? ("当前「" + patrolCtx.prevNode.name + "」未填桩号，仅按管段边界校验（可在自定义库补填）")
      : "";

    // 1. 区间桩号自身起止方向倒置检查
    if (parsed.all.length >= 2 && parsed.all[0] !== parsed.all[parsed.all.length - 1]) {
      var isAsc = parsed.all[parsed.all.length - 1] > parsed.all[0];
      if (dirLabel === "广西方向" && isAsc) {
        return {
          ok: false,
          code: "direction_conflict",
          suggestedDirection: "广州方向",
          missingPrevHint: missingHint,
          message: "区间桩号呈递增趋势（" + formatMetersToStakeLabel(parsed.all[0]) + "→" + formatMetersToStakeLabel(parsed.all[parsed.all.length - 1]) + "），与「往广西方向」相反"
        };
      }
      if (dirLabel === "广州方向" && !isAsc) {
        return {
          ok: false,
          code: "direction_conflict",
          suggestedDirection: "广西方向",
          missingPrevHint: missingHint,
          message: "区间桩号呈递减趋势（" + formatMetersToStakeLabel(parsed.all[0]) + "→" + formatMetersToStakeLabel(parsed.all[parsed.all.length - 1]) + "），与「往广州方向」相反"
        };
      }
    }

    if (!patrolCtx) return { ok: true, missingPrevHint: "" };

    // 2. 掉头位 / 管段边界越界校验（容差默认 0m，严格拦住 K2658+000 vs K2658+639）
    if (dirLabel === "广西方向") {
      var lowerBound = patrolCtx.minAllowedM !== null ? patrolCtx.minAllowedM
        : (patrolCtx.squadBounds && patrolCtx.squadBounds.minM !== null ? patrolCtx.squadBounds.minM : null);
      if (lowerBound !== null && minM < lowerBound - boundaryTol) {
        var diffDown = Math.round(lowerBound - minM);
        var bLabelDown = (patrolCtx.nextUturnNode && !patrolCtx.usedFallbackBound)
          ? ("掉头位「" + patrolCtx.nextUturnNode.name + "」(" + formatMetersToStakeLabel(lowerBound) + ")")
          : ("管段边界 " + formatMetersToStakeLabel(lowerBound));
        return {
          ok: false,
          code: "beyond_uturn",
          diffM: diffDown,
          missingPrevHint: missingHint,
          message: "桩号 " + formatMetersToStakeLabel(minM) + " 超出" + bLabelDown + " 约 " + diffDown + " m"
        };
      }
    } else if (dirLabel === "广州方向") {
      var upperBound = patrolCtx.maxAllowedM !== null ? patrolCtx.maxAllowedM
        : (patrolCtx.squadBounds && patrolCtx.squadBounds.maxM !== null ? patrolCtx.squadBounds.maxM : null);
      if (upperBound !== null && maxM > upperBound + boundaryTol) {
        var diffUp = Math.round(maxM - upperBound);
        var bLabelUp = (patrolCtx.nextUturnNode && !patrolCtx.usedFallbackBound)
          ? ("掉头位「" + patrolCtx.nextUturnNode.name + "」(" + formatMetersToStakeLabel(upperBound) + ")")
          : ("管段边界 " + formatMetersToStakeLabel(upperBound));
        return {
          ok: false,
          code: "beyond_uturn",
          diffM: diffUp,
          missingPrevHint: missingHint,
          message: "桩号 " + formatMetersToStakeLabel(maxM) + " 超出" + bLabelUp + " 约 " + diffUp + " m"
        };
      }
    }

    // 3. 位于上一站后方（仅在当前选择方向与巡查行驶方向一致时提示，避免用户主动切向后重复打扰）
    if (patrolCtx.prevStakeM !== null && dirLabel === dirToLabel(patrolCtx.currentDirection)) {
      if (dirLabel === "广西方向" && maxM > patrolCtx.prevStakeM + prevTol) {
        var behindDown = Math.round(maxM - patrolCtx.prevStakeM);
        return {
          ok: false,
          code: "behind_prev",
          diffM: behindDown,
          suggestedDirection: "广州方向",
          missingPrevHint: missingHint,
          message: "当前已过「" + patrolCtx.prevNode.name + "」(" + formatMetersToStakeLabel(patrolCtx.prevStakeM) + ") 往广西方向，输入 " + formatMetersToStakeLabel(maxM) + " 位于后方约 " + behindDown + " m，是否应为「往广州方向」？"
        };
      }
      if (dirLabel === "广州方向" && minM < patrolCtx.prevStakeM - prevTol) {
        var behindUp = Math.round(patrolCtx.prevStakeM - minM);
        return {
          ok: false,
          code: "behind_prev",
          diffM: behindUp,
          suggestedDirection: "广西方向",
          missingPrevHint: missingHint,
          message: "当前已过「" + patrolCtx.prevNode.name + "」(" + formatMetersToStakeLabel(patrolCtx.prevStakeM) + ") 往广州方向，输入 " + formatMetersToStakeLabel(minM) + " 位于后方约 " + behindUp + " m，是否应为「往广西方向」？"
        };
      }
    }

    return { ok: true, missingPrevHint: missingHint };
  }

  /**
   * 绑定非打断式行内桩号预警（防抖 500ms + 避开中文 IME 组合态 + blur 即时校验）。
   * 仅更新 hintEl.textContent，严禁弹 Toast、严禁重绘表单或抢焦点。
   */
  function bindInlineStakeLegGuard(inputEl, hintEl, getDirFn, options) {
    if (!inputEl || !hintEl) return function () {};
    var timer = null;
    var composing = false;
    function refresh() {
      if (composing) return;
      var ctx = deriveCurrentPatrolContext();
      var dir = typeof getDirFn === "function" ? getDirFn() : "";
      var res = validateStakeAgainstLeg(inputEl.value, dir, ctx, options);
      if (!res.ok) {
        hintEl.textContent = "⚠ " + res.message;
        hintEl.className = "stake-leg-hint is-warn";
      } else if (res.missingPrevHint) {
        hintEl.textContent = res.missingPrevHint;
        hintEl.className = "stake-leg-hint is-muted";
      } else {
        hintEl.textContent = "";
        hintEl.className = "stake-leg-hint";
      }
    }
    inputEl.addEventListener("compositionstart", function () { composing = true; });
    inputEl.addEventListener("compositionend", function () { composing = false; refresh(); });
    inputEl.addEventListener("input", function () {
      if (composing) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(refresh, 500);
    });
    inputEl.addEventListener("focusout", function () {
      if (timer) { clearTimeout(timer); timer = null; }
      refresh();
    });
    return refresh;
  }

  /** 返回本次提交的处理结果，只有主动切换时才同步建议方向。 */
  function confirmStakeLegGuard(stakeInput, selectedDir, patrolCtx, onApplyDirection, options) {
    var ctx = patrolCtx !== undefined ? patrolCtx : deriveCurrentPatrolContext();
    var res = validateStakeAgainstLeg(stakeInput, selectedDir, ctx, options);
    if (res.ok || !App.UI) {
      return Promise.resolve("keep");
    }
    if ((res.code === "behind_prev" || res.code === "direction_conflict") && res.suggestedDirection) {
      return new Promise(function (resolve) {
        var choice = "cancel";
        var body = document.createElement("div");
        body.className = "section-stack stake-direction-note";
        var message = document.createElement("div");
        message.textContent = res.message;
        var hint = document.createElement("div");
        hint.textContent = "若为补录此前经过路段的记录，可选择「仍按原方向」继续。";
        body.append(message, hint);
        var actions = document.createElement("div");
        actions.className = "stake-direction-actions";
        [["仍按原方向", "btn-outline", "keep"], ["改用" + res.suggestedDirection, "btn-primary", "switch"]].forEach(function (item) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "btn " + item[1];
          button.textContent = item[0];
          button.addEventListener("click", function () {
            choice = item[2];
            close();
          });
          actions.appendChild(button);
        });
        var close = App.UI.openModal({
          title: "桩号与方向核对", bodyEl: body, footerEl: actions, closeOnBackdrop: false,
          onClose: function () { resolve(choice); }
        });
      }).then(function (choice) {
        if (choice === "switch" && typeof onApplyDirection === "function") onApplyDirection(res.suggestedDirection);
        return choice;
      });
    }
    if (typeof App.UI.confirmDialog !== "function") return Promise.resolve("keep");
    return App.UI.confirmDialog(
      "桩号边界提醒",
      res.message,
      { confirmText: "确认无误继续保存", cancelText: "返回修改" }
    ).then(function (confirmed) { return confirmed ? "keep" : "cancel"; });
  }

  function getStationRuleSafe(name, nodeType, run) {
    if (App.CustomDB && typeof App.CustomDB.getStationRule === "function") {
      return App.CustomDB.getStationRule(name, nodeType, run && run.squadId ? run : undefined);
    }
    return { name: String(name || "").trim(), allowUturn: nodeType !== "service_area" };
  }

  function allowsServiceAreaTurn(entry, run) {
    var rule = getStationRuleSafe(entry.name, "service_area", run);
    return rule.nodeType === "service_area" && rule.allowUturn === true;
  }

  function readPatrolStake(value, metersField) {
    var db = App.CustomDB;
    if (db && typeof db.parsePatrolStakeM === "function") return db.parsePatrolStakeM(value, metersField);
    if (metersField) return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
    return db && typeof db.parseUturnStakeM === "function" ? db.parseUturnStakeM(value) : null;
  }

  function readUturnStake(value) {
    return readPatrolStake(value);
  }

  function getTurnStakeLabel(value) {
    var input = String(value || "").trim();
    if (!input) return "";
    var normalized = App.CustomDB && App.CustomDB.normalizeUturnStake && App.CustomDB.normalizeUturnStake(input);
    return normalized ? "已识别主线桩号：" + normalized : "主线桩号格式无效，请核对";
  }

  function paintTurnStakeStatus(status, value) {
    status.textContent = getTurnStakeLabel(value);
    status.className = "pr-turn-stake" + (value && readUturnStake(value) === null ? " is-invalid" : "");
  }

  function appendTurnStakeStatus(parent, entry) {
    if (!entry || !entry.didUturn || !entry.uturnStake) return;
    var status = document.createElement("small");
    paintTurnStakeStatus(status, entry.uturnStake);
    parent.appendChild(status);
  }

  var TOLL_MODES_BY_SHIFT_KEY = "luzheng_toll_modes_by_shift_v1";
  var TIME_RANGE_MODES_KEY = "luzheng_time_range_modes_v1";
  var DEFAULT_TIME_RANGE_MODES = ["service_area", "refuse_overload", "plaza_and_refuse", "assist_refuse_uturn"];
  var lastJustCheckedEntryId = "";

  function loadTimeRangeModes() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(TIME_RANGE_MODES_KEY);
      if (!raw) return DEFAULT_TIME_RANGE_MODES.slice();
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.map(function (x) { return String(x || ""); }).filter(Boolean);
    } catch (_) {}
    return DEFAULT_TIME_RANGE_MODES.slice();
  }

  function saveTimeRangeModes(modes) {
    try {
      var clean = Array.isArray(modes) ? modes.map(function (x) { return String(x || ""); }).filter(Boolean) : DEFAULT_TIME_RANGE_MODES.slice();
      global.localStorage && global.localStorage.setItem(TIME_RANGE_MODES_KEY, JSON.stringify(clean));
    } catch (_) {}
  }

  function normalizePatrolShiftKey(shiftType) {
    var s = String(shiftType || "").trim().toLowerCase();
    if (s === "morning" || /^早|^08/.test(s)) return "morning";
    if (s === "middle" || /^中|^16/.test(s)) return "middle";
    if (s === "night" || /^[晚夜]|^00/.test(s)) return "night";
    return "";
  }

  function normalizeShiftKeyForModes(shiftType) {
    var key = normalizePatrolShiftKey(shiftType);
    if (key) return key;
    var d = App.Modules && App.Modules["shift-stats"] && App.Modules["shift-stats"].getDraftShiftKey ? App.Modules["shift-stats"].getDraftShiftKey() : "";
    if (d === "morning" || d === "middle" || d === "night") return d;
    return "morning";
  }

  function loadTollModesByShift() {
    var allKeys = TOLL_GATE_MODES.map(function (m) { return m.key; });
    var defaults = { morning: allKeys.slice(), middle: allKeys.slice(), night: allKeys.slice() };
    try {
      var raw = global.localStorage && global.localStorage.getItem(TOLL_MODES_BY_SHIFT_KEY);
      if (!raw) return defaults;
      var parsed = JSON.parse(raw) || {};
      ["morning", "middle", "night"].forEach(function (k) {
        if (Array.isArray(parsed[k])) defaults[k] = parsed[k].filter(function (x) { return allKeys.indexOf(x) !== -1; });
      });
    } catch (_) {}
    return defaults;
  }

  function saveTollModesByShift(cfg) {
    try {
      global.localStorage && global.localStorage.setItem(TOLL_MODES_BY_SHIFT_KEY, JSON.stringify(cfg));
    } catch (_) {}
  }

  function openTollModesByShiftModal(onSaved) {
    var cfg = loadTollModesByShift();
    var body = document.createElement("div");
    body.className = "section-stack";
    var checks = {};
    [
      { key: "morning", label: "早班（08:00–16:00）" },
      { key: "middle", label: "中班（16:00–24:00）" },
      { key: "night", label: "晚班（00:00–08:00）" }
    ].forEach(function (sh) {
      var box = document.createElement("div");
      box.style.cssText = "padding:8px 10px;border-radius:10px;border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;";
      var ttl = document.createElement("strong");
      ttl.style.fontSize = "13px";
      ttl.textContent = sh.label;
      box.appendChild(ttl);
      var row = document.createElement("div");
      row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";
      checks[sh.key] = {};
      TOLL_GATE_MODES.forEach(function (m) {
        var lbl = document.createElement("label");
        lbl.style.cssText = "display:inline-flex;align-items:center;gap:4px;font-size:12.5px;cursor:pointer;";
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = cfg[sh.key].indexOf(m.key) !== -1;
        checks[sh.key][m.key] = cb;
        lbl.appendChild(cb);
        var sp = document.createElement("span");
        sp.textContent = m.label;
        lbl.appendChild(sp);
        row.appendChild(lbl);
      });
      box.appendChild(row);
      body.appendChild(box);
    });
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存各班次按钮";
    var closeM = App.UI.openModal({ title: "收费站按钮定制（按班次）", bodyEl: body, footerEl: saveBtn });
    saveBtn.addEventListener("click", function () {
      var next = { morning: [], middle: [], night: [] };
      ["morning", "middle", "night"].forEach(function (sk) {
        TOLL_GATE_MODES.forEach(function (m) {
          if (checks[sk][m.key].checked) next[sk].push(m.key);
        });
        if (next[sk].length === 0) next[sk] = ["pass", "uturn"];
      });
      saveTollModesByShift(next);
      closeM();
      App.UI.showToast("已保存各班次收费站按钮配置", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  function getAllowedTollGateModes(name, shiftType, run, entry, settings) {
    var station = settings || getPatrolEntryStationSettings(entry || { name: name, entryType: "toll_gate" }, run);
    var toll = station?.tollActions;
    if (toll?.enabled === false || (entry && entry.entryType !== "toll_gate" && toll?.enabled !== true)) return [];
    var rule = getStationRuleSafe(name, "toll_gate", run);
    var db = App.CustomDB;
    var templates = getPatrolActionTemplates();
    var stationIds;
    if (Array.isArray(toll?.order)) {
      stationIds = toll.order;
    } else if (db && typeof db.getStationActionIds === "function") {
      stationIds = db.getStationActionIds(rule);
    } else if (Array.isArray(rule.actions)) {
      stationIds = rule.actions;
    } else if (rule.uturnOnly || rule.crossHighwayUturn) {
      stationIds = ["uturn"];
    } else {
      stationIds = templates.filter(function (tpl) {
        return tpl.id !== "service_area_check" && (rule.hasOuterPlaza || tpl.id !== "plaza_and_refuse") &&
          (rule.allowUturn !== false || !tpl.isUturn);
      }).map(function (tpl) { return tpl.id; });
    }
    var candidates = stationIds.map(function (id) {
      return templates.find(function (tpl) { return tpl.id === id; });
    }).filter(function (tpl) { return tpl && tpl.id !== "service_area_check"; });
    if (Array.isArray(toll?.order)) return candidates.map(function (tpl) {
      return Object.assign({ key: tpl.id, tpl: tpl.template }, tpl);
    });
    var shiftKey = normalizeShiftKeyForModes(shiftType);
    var cfg = loadTollModesByShift();
    var allowed = candidates.filter(function (tpl) { return cfg[shiftKey].indexOf(tpl.id) !== -1; });
    return (allowed.length ? allowed : candidates).map(function (tpl) {
      return Object.assign({ key: tpl.id, tpl: tpl.template }, tpl);
    });
  }

  function getPatrolActionTemplates() {
    var db = App.CustomDB;
    if (db && typeof db.getPatrolActionTemplates === "function") return db.getPatrolActionTemplates();
    // 已缓存的旧版自定义库不提供模板接口，仍须保留既有打卡动作与时间槽。
    var slotsByMode = {
      refuse_overload: [["拒超结束", 10]],
      plaza_and_refuse: [["外广场结束", 5], ["拒超结束", 10]],
      assist_refuse_uturn: [["拒超结束", 10]],
      service_area_check: [["检查结束", db?.SERVICE_AREA_DEFAULT_DURATION_MINUTES ?? 10]]
    };
    return TOLL_GATE_MODES.concat({ key: "service_area_check", label: "服务区检查", tpl: SERVICE_AREA_TPL }).map(function (mode) {
      var tpl = mode.tpl.replace(/\{开始时间\}/g, "{{t1}}")
        .replace(/\{子项结束时间\}/g, "{{t2}}")
        .replace(/\{结束时间\}/g, mode.key === "plaza_and_refuse" ? "{{t3}}" : "{{t2}}")
        .replace(/\{新方向\}/g, "{{newDirection}}");
      return {
        id: mode.key,
        label: mode.label,
        isUturn: mode.key === "uturn" || mode.key === "assist_refuse_uturn",
        template: tpl,
        timeSlots: [[mode.key === "service_area_check" ? "开始" : "到达", 0]].concat(slotsByMode[mode.key] || []).map(function (slot, i) {
          return { key: "t" + (i + 1), label: slot[0], offsetFromPrev: slot[1] };
        })
      };
    });
  }

  /** 按动作 ID 查找模板，服务区旧记录按节点类型兼容。 */
  function resolveActionTemplate(entry, templates, run) {
    var e = entry || {};
    var list = templates || getPatrolActionTemplates();
    var id = e.entryType === "service_area" && !e.stationTollAction ? "service_area_check" : e.actionMode;
    var action = list.find(function (tpl) { return tpl.id === id; }) ||
      list.find(function (tpl) { return tpl.id === "pass"; }) ||
      { id: "pass", timeSlots: [{ key: "t1", label: "到达", offsetFromPrev: 0 }] };
    if (!run) return action;
    var serviceCheck = action.id === "service_area_check";
    var overloadCheck = ["refuse_overload", "plaza_and_refuse", "assist_refuse_uturn"].includes(action.id);
    if (!serviceCheck && !overloadCheck) return action;
    var station = getPatrolEntryStationSettings(e, run);
    var stationMinutes = serviceCheck ? station?.serviceAreaDurationMin : station?.overloadDurationMin;
    var context = getPatrolDirectionConfig(run).ctx;
    var parse = App.CustomDB?.parseServiceAreaDuration;
    var defaults = App.CustomDB?.getPatrolDurationDefaults?.(run);
    var configuredMinutes = serviceCheck ? defaults?.serviceAreaDurationMin : defaults?.overloadDurationMin;
    var minutes = configuredMinutes ?? stationMinutes ?? (serviceCheck
      ? (App.CustomDB?.getServiceAreaDefaultDuration?.(e.name, run) ?? getStationRuleSafe(e.name, "service_area", run).defaultCheckDurationMinutes)
      : (parse?.(context?.activeSquad?.defaultOverloadDurationMin) ?? parse?.(context?.config?.defaultOverloadDurationMin)));
    if (minutes == null) return action;
    var slots = action.timeSlots.slice();
    var last = slots.length - 1;
    slots[last] = Object.assign({}, slots[last], { offsetFromPrev: minutes });
    return Object.assign({}, action, { timeSlots: slots, refreshDefaults: overloadCheck });
  }

  /** 优先读取新字段，旧记录按动作槽数映射到达、子项结束与结束。 */
  function hydrateEntryTimes(entry, tpl) {
    var slots = tpl.timeSlots;
    var times = Object.assign({}, entry.times);
    if (times.t1 === undefined) times.t1 = entry.arrivedAt || "";
    if (slots.length >= 2) {
      var last = slots[slots.length - 1].key;
      if (times[last] === undefined) times[last] = entry.leftAt || "";
    }
    if (slots.length >= 3 && times.t2 === undefined) times.t2 = entry.subLeftAt || "";
    return times;
  }

  /** 返回更新后的副本，保留旧消费者读取的时间字段。 */
  function syncLegacyTimeFields(entry, tpl) {
    var slots = tpl.timeSlots;
    var times = hydrateEntryTimes(entry, tpl);
    var next = Object.assign({}, entry, { times: times, arrivedAt: times.t1 || "" });
    if (slots.length >= 2) next.leftAt = times[slots[slots.length - 1].key] || "";
    if (slots.length >= 3) next.subLeftAt = times.t2 || "";
    return next;
  }

  function slotHHMM(value) {
    var text = String(value || "");
    var match = text.match(/(?:^|T)(\d{2}:\d{2})(?:$|:)/);
    return match ? match[1] : "";
  }

  function slotDate(value) {
    return (String(value || "").match(/^\d{4}-\d{2}-\d{2}/) || [])[0] || "";
  }

  function shiftSlotValue(value, delta, baseDate) {
    var hhmm = slotHHMM(value);
    if (!hhmm || !App.NumericInputs) return "";
    var date = slotDate(value) || baseDate;
    var shifted = App.NumericInputs.shiftTimeMinutes(date || "1970-01-01", hhmm, delta);
    return shifted ? (date ? shifted.iso : shifted.hhmm) : "";
  }

  /**
   * 从被修改的槽向后逐槽顺延；锁定槽不变时停止传播。
   * 接受 HH:mm，也接受微调产生的带日期 ISO，以保留跨零点的日期。
   */
  function applySlotTimeWithCascade(entry, tpl, slotKey, newHHMM, isManual) {
    var slots = tpl.timeSlots;
    var index = slots.findIndex(function (slot) { return slot.key === slotKey; });
    var times = hydrateEntryTimes(entry, tpl);
    var locks = Object.assign({}, entry.lockedTimeSlots);
    if (index < 0) return entry;
    var date = slotDate(times[slotKey]) || (index > 0 && slotDate(times[slots[index - 1].key])) ||
      slotDate(times.t1) || entry.shiftDate;
    var value = newHHMM === "" ? "" : (slotDate(newHHMM) && parseTimeMs(newHHMM)
      ? newHHMM : shiftSlotValue(newHHMM, 0, date));
    if (newHHMM !== "" && !value) return entry;
    if (!isManual && locks[slotKey] && times[slotKey] !== value && (slotKey !== "t1" || times.t1)) return entry;
    if (isManual) locks[slotKey] = true;
    var changed = times[slotKey] !== value;
    times[slotKey] = value;
    var serviceStart = index === 0 && entry.entryType === "service_area" && tpl.id === "service_area_check";
    for (var i = index + 1; (changed || serviceStart) && i < slots.length; i += 1) {
      var key = slots[i].key;
      if (locks[key]) break;
      var next = shiftSlotValue(times[slots[i - 1].key], slots[i].offsetFromPrev, date);
      changed = times[key] !== next;
      times[key] = next;
    }
    return syncLegacyTimeFields(Object.assign({}, entry, { times: times, lockedTimeSlots: locks }), tpl);
  }

  /** 从已有时间重新推算未锁定槽，已锁定的中间槽仍可作为后续槽的起点。 */
  function refreshPatrolTimeDefaults(entry, action) {
    var times = hydrateEntryTimes(entry, action);
    action.timeSlots.slice(1).forEach(function (slot, index) {
      if (entry.lockedTimeSlots?.[slot.key]) return;
      times[slot.key] = shiftSlotValue(times[action.timeSlots[index].key], slot.offsetFromPrev, entry.shiftDate);
    });
    return syncLegacyTimeFields(Object.assign({}, entry, { times: times }), action);
  }

  function setPatrolEntryTime(entry, key, value, run) {
    var action = resolveActionTemplate(entry, null, run);
    var next = applySlotTimeWithCascade(entry, action, key, value, false);
    if (key === "t1" && action.refreshDefaults) next = refreshPatrolTimeDefaults(next, action);
    return Object.assign(entry, next);
  }

  function restorePatrolState(entry, previous) {
    Object.keys(entry).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(previous, key)) delete entry[key];
    });
    Object.assign(entry, previous);
  }

  function setPatrolEntryEnd(entry, value) {
    var action = resolveActionTemplate(entry);
    var slots = action.timeSlots;
    if (slots.length >= 2) {
      Object.assign(entry, applySlotTimeWithCascade(entry, action, slots[slots.length - 1].key, value, true));
    }
    else entry.leftAt = value;
  }

  function hasReversedTimeSlots(entry, tpl) {
    var times = hydrateEntryTimes(entry, tpl);
    function rank(value) {
      var ms = slotDate(value) ? Date.parse(value) : Date.parse("1970-01-01T" + slotHHMM(value) + ":00+08:00");
      return Math.floor(ms / 60000);
    }
    return tpl.timeSlots.some(function (slot, i, list) {
      var current = times[slot.key], previous = i && times[list[i - 1].key];
      return Boolean(previous && current && rank(current) < rank(previous));
    });
  }

  function runWithCheckinGuard(entries, idx, targetEntry, targetTimeIso, onProceed) {
    var priorUnchecked = entries.slice(0, idx).find(function (x) { return x && !x.skipped && !x.arrivedAt; });
    var prevChecked = entries.slice(0, idx).reverse().find(function (x) { return x && !x.skipped && x.arrivedAt; });
    var guard = validatePatrolCheckinGuard(prevChecked, targetEntry, targetTimeIso, {
      hasPriorUnchecked: Boolean(priorUnchecked),
      priorUncheckedName: priorUnchecked ? priorUnchecked.name : ""
    });
    if (!guard.ok && App.UI && typeof App.UI.confirmDialog === "function") {
      App.UI.confirmDialog(
        guard.kind === "order" ? "顺序提醒" : "行程时序提醒",
        guard.message,
        { confirmText: guard.kind === "order" ? "跳过并打卡" : "确认补录", cancelText: "取消（误点了）" }
      ).then(function (ok) { if (ok) onProceed(); });
      return;
    }
    onProceed();
  }

  function normalizeStopKey(entry, lineCode) {
    if (!entry) return "";
    var nm = normalizeStationKey(entry.name || "");
    var rawName = String(entry.name || "").trim();
    var side = "";
    if (/北区|北侧/.test(rawName)) side = "N";
    else if (/南区|南侧/.test(rawName)) side = "S";
    else if (/东区|东侧/.test(rawName)) side = "E";
    else if (/西区|西侧/.test(rawName)) side = "W";
    var lc = String(lineCode || entry.lineCode || "").trim().toUpperCase();
    return [lc, nm, side].join("|");
  }

  function buildRequiredStopKeys(templateNodes, config) {
    var cfg = config || (App.ProjectConfig && App.ProjectConfig.DEFAULT_PROJECT_CONFIG) || {};
    var hasServiceArea = !(cfg.featureFlags && cfg.featureFlags.hasServiceArea === false);
    var keys = [];
    var seen = new Set();
    (Array.isArray(templateNodes) ? templateNodes : []).forEach(function (nd) {
      if (!nd) return;
      var t = String(nd.nodeType || nd.entryType || "");
      if (t === "base" || nd.isManualExtra) return;
      if (t === "service_area" && !hasServiceArea) return;
      var k = normalizeStopKey(nd, nd.lineCode);
      if (!k || seen.has(k)) return;
      seen.add(k);
      keys.push(k);
    });
    return keys;
  }

  /**
   * 通用「路线遍历完成才解锁回站终点」纯门控函数（零硬编码地名）。
   */
  /**
   * 通用「掉头位到掉头位」完整一趟三段式智能规划纯函数（零硬编码地名/方向）。
   * 输出：{ spanStatus, visitedTurnaroundKeys, missingTurnaroundKeys, missingIntermediateKeys,
   *         skippedUnwaivedKeys, returnUnlocked, gateReason, plannedRemainingNodes, legConnectors }
   */
  function planRemainingPatrolNodes(run, squadConfig, projectConfig, templateNodes) {
    var sq = squadConfig || {};
    var cfg = projectConfig || (App.ProjectConfig && App.ProjectConfig.DEFAULT_PROJECT_CONFIG) || {};
    var sf = cfg.stakeFormat || {};
    var ascDir = sf.ascendingDir || { code: "up", label: "上行", aliases: ["上行", "up"] };
    var descDir = sf.descendingDir || { code: "down", label: "下行", aliases: ["下行", "down"] };
    var policy = sq.routePolicy || {};
    var rawTurnarounds = Array.isArray(sq.turnaroundEndpoints) ? sq.turnaroundEndpoints : [];
    var isTurnaroundMode = policy.mode !== "ordered_stops" && rawTurnarounds.length >= 2;
    var requireFull = policy.requireFullTraversalBeforeReturn !== false;

    function normKey(obj) {
      if (!obj) return "";
      if (obj.stopKey) return String(obj.stopKey).trim();
      return normalizeStopKey(obj, obj.lineCode || "");
    }
    function dirCodeOf(raw) {
      var s = String(raw || "").trim().toLowerCase();
      if (!s) return ascDir.code;
      if (s === String(ascDir.code).toLowerCase() || (ascDir.aliases || []).some(function (a) { return s.indexOf(String(a).toLowerCase()) !== -1; })) return ascDir.code;
      if (s === String(descDir.code).toLowerCase() || (descDir.aliases || []).some(function (a) { return s.indexOf(String(a).toLowerCase()) !== -1; })) return descDir.code;
      return ascDir.code;
    }
    function dirLabelOf(code) { return code === descDir.code ? descDir.label : ascDir.label; }
    function oppCode(code) { return code === descDir.code ? ascDir.code : descDir.code; }

    var turnKeySet = new Set();
    var turnByKey = {};
    var turnList = rawTurnarounds.map(function (t) {
      var k = normKey(t);
      turnKeySet.add(k);
      turnByKey[k] = t;
      return {
        stopKey: k,
        name: String(t.name || k),
        short: String(t.short || (t.name || "").slice(0, 1)),
        stakeM: typeof t.stakeM === "number" && isFinite(t.stakeM) ? t.stakeM : null,
        turnToDirCode: String(t.turnToDirCode || ""),
        isRequiredTurnaround: true
      };
    });

    var entries = (run && Array.isArray(run.entries)) ? run.entries : [];
    var waivedSet = new Set((run && Array.isArray(run.waivedSkipKeys)) ? run.waivedSkipKeys.map(String) : []);
    var doneKeys = new Set();
    var skippedKeys = new Set();
    var visitedTurnaroundKeys = [];
    var lastDoneEntry = null;
    var curStakeM = null;
    var curDirCode = ascDir.code;

    entries.forEach(function (e) {
      if (!e || e.entryType === "base") {
        if (e && e.arrivedAt && !e.skipped) {
          lastDoneEntry = e;
          if (e.outgoingDirection || e.direction) curDirCode = dirCodeOf(e.outgoingDirection || e.direction);
          var bm = resolveEntryStakeM(e);
          if (bm !== null) curStakeM = bm;
        }
        return;
      }
      var k = normKey(e);
      if (e.arrivedAt && !e.skipped) {
        doneKeys.add(k);
        lastDoneEntry = e;
        if (e.outgoingDirection || e.direction) curDirCode = dirCodeOf(e.outgoingDirection || e.direction);
        var sm = resolveEntryStakeM(e);
        if (sm !== null) curStakeM = sm;
        if (turnKeySet.has(k) && visitedTurnaroundKeys.indexOf(k) === -1) visitedTurnaroundKeys.push(k);
      } else if (e.skipped) {
        skippedKeys.add(k);
      }
    });
    // 如果匹配掉头位键时带 lineCode 差异，做宽松名称兜底匹配
    turnList.forEach(function (t) {
      if (visitedTurnaroundKeys.indexOf(t.stopKey) !== -1) return;
      var tNameKey = normalizeStationKey(t.name);
      var hitEntry = entries.find(function (e) { return e && e.arrivedAt && !e.skipped && normalizeStationKey(e.name) === tNameKey; });
      if (hitEntry) {
        visitedTurnaroundKeys.push(t.stopKey);
        doneKeys.add(t.stopKey);
      }
    });

    var missingTurnaroundKeys = isTurnaroundMode
      ? turnList.filter(function (t) { return visitedTurnaroundKeys.indexOf(t.stopKey) === -1; }).map(function (t) { return t.stopKey; })
      : [];

    var spanStatus = "ordered_only";
    if (isTurnaroundMode) {
      if (missingTurnaroundKeys.length === turnList.length) spanStatus = "not_started_span";
      else if (missingTurnaroundKeys.length > 0) spanStatus = "in_span";
      else spanStatus = "span_completed";
    }

    var poolSource = Array.isArray(templateNodes) && templateNodes.length > 0 ? templateNodes : entries;
    var hasServiceArea = !(cfg.featureFlags && cfg.featureFlags.hasServiceArea === false);
    var intermediateMap = {};
    var intermediateOrder = [];
    poolSource.forEach(function (nd, idx) {
      if (!nd) return;
      var nt = String(nd.nodeType || nd.entryType || "toll_gate");
      if (nt === "base" || nd.isManualExtra) return;
      if (nt === "service_area" && !hasServiceArea) return;
      var k = normKey(nd);
      if (turnKeySet.has(k)) return;
      // 名称级去重兼容带/不带 lineCode
      if (turnList.some(function (t) { return normalizeStationKey(t.name) === normalizeStationKey(nd.name); })) return;
      if (!intermediateMap[k]) {
        intermediateMap[k] = {
          stopKey: k,
          name: String(nd.name || k),
          short: getShortStationLabel(nd.name || k),
          nodeType: nt,
          stakeM: resolveEntryStakeM(nd),
          dirCode: dirCodeOf(nd.outDirection || nd.direction || ""),
          origOrder: typeof nd.origOrder === "number" ? nd.origOrder : idx,
          isRequiredTurnaround: false
        };
        intermediateOrder.push(k);
      }
    });

    var missingIntermediateKeys = [];
    var skippedUnwaivedKeys = [];
    var unvisitedNodes = [];
    intermediateOrder.forEach(function (k) {
      var item = intermediateMap[k];
      var nameKey = normalizeStationKey(item.name);
      var isDone = doneKeys.has(k) || entries.some(function (e) { return e && e.arrivedAt && !e.skipped && normalizeStationKey(e.name) === nameKey; });
      if (isDone) return;
      var isSkip = skippedKeys.has(k) || entries.some(function (e) { return e && e.skipped && normalizeStationKey(e.name) === nameKey; });
      if (isSkip && !waivedSet.has(k)) skippedUnwaivedKeys.push(k);
      else if (!isSkip) missingIntermediateKeys.push(k);
      if (!waivedSet.has(k)) unvisitedNodes.push(item);
    });

    // 补充缺失的必到掉头位节点
    missingTurnaroundKeys.forEach(function (tk) {
      var tObj = turnByKey[tk];
      if (!tObj) return;
      var tNameKey = normalizeStationKey(tObj.name);
      var isSkip = entries.some(function (e) { return e && e.skipped && normalizeStationKey(e.name) === tNameKey; });
      if (isSkip && !waivedSet.has(tk)) skippedUnwaivedKeys.push(tk);
      unvisitedNodes.push({
        stopKey: tk,
        name: tObj.name,
        short: tObj.short || getShortStationLabel(tObj.name),
        nodeType: "toll_gate",
        stakeM: typeof tObj.stakeM === "number" ? tObj.stakeM : null,
        dirCode: oppCode(tObj.turnToDirCode || ascDir.code),
        turnToDirCode: tObj.turnToDirCode || "",
        origOrder: 999,
        isRequiredTurnaround: true
      });
    });

    // 三段式智能重排（Forward Leg -> Opposite Leg -> Closing Leg），严格去重不重复已 done 节点
    var planned = [];
    var legConnectors = [];
    var placedKeys = new Set();
    function sortByDir(list, dCode) {
      return list.slice().sort(function (a, b) {
        if (a.stakeM !== null && b.stakeM !== null && a.stakeM !== b.stakeM) {
          return dCode === ascDir.code ? (a.stakeM - b.stakeM) : (b.stakeM - a.stakeM);
        }
        return (a.origOrder || 0) - (b.origOrder || 0);
      });
    }
    function isAhead(nd, refStake, dCode) {
      if (refStake === null || nd.stakeM === null) return true;
      return dCode === ascDir.code ? (nd.stakeM > refStake) : (nd.stakeM < refStake);
    }

    var leg1 = unvisitedNodes.filter(function (n) {
      return (n.nodeType === "toll_gate" || n.isRequiredTurnaround || n.dirCode === curDirCode) && isAhead(n, curStakeM, curDirCode);
    });
    sortByDir(leg1, curDirCode).forEach(function (n) {
      if (placedKeys.has(n.stopKey)) return;
      placedKeys.add(n.stopKey);
      planned.push(Object.assign({}, n, { leg: "forward", direction: dirLabelOf(curDirCode) }));
    });

    var oppDirCode = oppCode(curDirCode);
    var leg2 = unvisitedNodes.filter(function (n) { return !placedKeys.has(n.stopKey); });
    if (leg2.length > 0 && planned.length > 0 && !planned[planned.length - 1].isRequiredTurnaround) {
      legConnectors.push({ afterIndex: planned.length - 1, type: "need_reverse", toDir: dirLabelOf(oppDirCode), reasonText: "需折返补巡未到掉头位" });
    }
    sortByDir(leg2, oppDirCode).forEach(function (n) {
      if (placedKeys.has(n.stopKey)) return;
      placedKeys.add(n.stopKey);
      planned.push(Object.assign({}, n, { leg: "opposite", direction: dirLabelOf(oppDirCode) }));
    });

    // 若全部已 done 或提前返站授权/关闭门控则解锁回站
    var gateReason = "all_traversed";
    var returnUnlocked = true;
    if (!requireFull) {
      gateReason = "rule_disabled";
    } else if (run && run.earlyReturnAuthorized === true) {
      gateReason = "early_return";
    } else if (isTurnaroundMode && spanStatus !== "span_completed") {
      returnUnlocked = false;
      gateReason = "missing_turnaround";
    } else if (missingIntermediateKeys.length > 0) {
      returnUnlocked = false;
      gateReason = "has_pending";
    } else if (skippedUnwaivedKeys.length > 0) {
      returnUnlocked = false;
      gateReason = "has_unwaived_skipped";
    }

    return {
      spanStatus: spanStatus,
      visitedTurnaroundKeys: visitedTurnaroundKeys,
      missingTurnaroundKeys: missingTurnaroundKeys,
      missingIntermediateKeys: missingIntermediateKeys,
      skippedUnwaivedKeys: skippedUnwaivedKeys,
      returnUnlocked: returnUnlocked,
      gateReason: gateReason,
      plannedRemainingNodes: planned,
      legConnectors: legConnectors
    };
  }

  function evaluateReturnToBaseGate(run, requiredStopKeys, rules) {
    var r = rules || {};
    var requireFull = r.requireFullTraversalBeforeReturn !== false;
    if (!requireFull) {
      return { returnUnlocked: true, pendingStopKeys: [], skippedStopKeys: [], reason: "rule_disabled" };
    }
    if (run && run.earlyReturnAuthorized === true) {
      return { returnUnlocked: true, pendingStopKeys: [], skippedStopKeys: [], reason: "early_return" };
    }
    var reqKeys = Array.isArray(requiredStopKeys) ? requiredStopKeys.filter(Boolean) : [];
    var entries = (run && Array.isArray(run.entries)) ? run.entries : [];
    var waivedSet = new Set((run && Array.isArray(run.waivedSkipKeys)) ? run.waivedSkipKeys.map(String) : []);
    var doneSet = new Set();
    var skippedSet = new Set();
    entries.forEach(function (e) {
      if (!e || e.entryType === "base" || e.isManualExtra) return;
      var k = normalizeStopKey(e, e.lineCode);
      if (!k) return;
      if (e.arrivedAt && !e.skipped) doneSet.add(k);
      else if (e.skipped) skippedSet.add(k);
    });
    var pendingStopKeys = [];
    var skippedStopKeys = [];
    reqKeys.forEach(function (k) {
      if (doneSet.has(k)) return;
      if (skippedSet.has(k)) {
        if (!waivedSet.has(k)) skippedStopKeys.push(k);
      } else {
        pendingStopKeys.push(k);
      }
    });
    if (pendingStopKeys.length > 0) {
      return { returnUnlocked: false, pendingStopKeys: pendingStopKeys, skippedStopKeys: skippedStopKeys, reason: "has_pending" };
    }
    if (skippedStopKeys.length > 0) {
      return { returnUnlocked: false, pendingStopKeys: [], skippedStopKeys: skippedStopKeys, reason: "has_unwaived_skipped" };
    }
    return { returnUnlocked: true, pendingStopKeys: [], skippedStopKeys: [], reason: "all_traversed" };
  }

  // ==================== PatrolEngine 纯函数薄适配层（零存储写入、零硬编码站名/方向名） ====================

  function getPatrolEngine() {
    if (App.PatrolEngine && typeof App.PatrolEngine.derivePatrolState === "function") {
      return App.PatrolEngine;
    }
    return null;
  }

  /**
   * 动态解析当前中队配置的中心站（驻地）元数据，严禁硬编码任何真实中心站名称。
   */
  function resolveBaseStationMeta(run, templates) {
    var list = Array.isArray(templates) ? templates : loadTemplates();
    var matchedTpl = null;
    if (run) {
      matchedTpl =
        list.find(function (item) {
          return item && item.id === run.templateId && (!run.squadId || !item.squadId || item.squadId === run.squadId);
        }) ||
        list.find(function (item) {
          return item && item.name === run.templateName && (!run.squadId || !item.squadId || item.squadId === run.squadId);
        });
    }
    var tplNodes = matchedTpl && Array.isArray(matchedTpl.nodes) ? matchedTpl.nodes : [];
    var runEntries = run && Array.isArray(run.entries) ? run.entries : [];

    // 若 run.entries 全部是与 matchedTpl 无交集的外部自定义序列（如纯站点夹具），不强行借用无关模板的驻地
    var entriesMatchTpl =
      tplNodes.length > 0 &&
      (runEntries.length === 0 ||
        runEntries.some(function (e) {
          if (!e) return false;
          if (e.entryType === "base") return true;
          var ek = canonicalEngineStopId(e);
          return tplNodes.some(function (n) {
            return n && n.nodeType !== "base" && (canonicalEngineStopId(n) === ek ||
              (e.entryType === "service_area" && n.nodeType === "service_area" && n.name === e.name));
          });
        }));

    var effTplNodes = entriesMatchTpl ? tplNodes : [];
    var startBaseTpl = effTplNodes.find(function (n) {
      return n && n.nodeType === "base";
    });
    var endBaseTpl = effTplNodes
      .slice()
      .reverse()
      .find(function (n) {
        return n && n.nodeType === "base";
      });
    var runBaseEntry = runEntries.find(function (e) {
      return e && e.entryType === "base";
    });

    var dirCfg = getPatrolDirectionConfig(run);
    var activeSquad = dirCfg && dirCfg.ctx && dirCfg.ctx.activeSquad;
    var squadBaseName =
      activeSquad && typeof activeSquad.baseStationName === "string" && activeSquad.baseStationName.trim()
        ? activeSquad.baseStationName.trim()
        : "";

    var site = endBaseTpl || startBaseTpl || runBaseEntry || null;
    var hasBase = Boolean(site || squadBaseName);
    var name = String((site && site.name) || squadBaseName || "中心站").trim() || "中心站";
    var stake = String((site && site.stake) || "").trim();
    var stakeM = site ? resolveEntryStakeM(site, true) : null;
    var returnNoteTpl =
      (endBaseTpl && endBaseTpl.defaultAction === "return_standby" && endBaseTpl.noteTemplate) ||
      "{{t1}}到达{{nodeName}}，沿途路况正常，待命。";

    return {
      hasBase: hasBase,
      id: hasBase ? "base:main" : null,
      rawNodeId: (site && (site.nodeId || site.id)) || "",
      stationId: site?.stationId,
      lineCode: site?.lineCode,
      name: name,
      stake: stake,
      stakeM: Number.isFinite(stakeM) ? stakeM : null,
      returnNoteTemplate: returnNoteTpl,
      matchedTemplate: entriesMatchTpl || (run?.templateId && matchedTpl?.id === run.templateId &&
        runEntries.every(function (e) { return !e || e.isTempStop || e.isManualExtra; })) ? matchedTpl : null
    };
  }

  function createReturnBaseEntry(direction, run, templates) {
    var dirCfg = getPatrolDirectionConfig(run);
    var fallbackDir = (dirCfg && dirCfg.descending && dirCfg.descending.label) || "";
    var side = patrolDirectionSide(dirCfg, direction);
    var d = side === 1 ? dirCfg.ascending.label : side === -1 ? dirCfg.descending.label : dirToLabel(direction || fallbackDir);
    var baseMeta = resolveBaseStationMeta(run, templates);
    return {
      entryId: "e_ret_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000),
      nodeId: baseMeta.rawNodeId || "",
      stationId: baseMeta.stationId,
      lineCode: baseMeta.lineCode,
      entryType: "base",
      baseRole: "end",
      engineMode: "return_base",
      name: baseMeta.name,
      stake: baseMeta.stake,
      stakeM: baseMeta.stakeM,
      arrivedAt: "",
      leftAt: "",
      subLeftAt: "",
      direction: d,
      didUturn: false,
      actionMode: "return_standby",
      serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
      skipped: false,
      note: baseMeta.returnNoteTemplate,
      geo: null,
      autoMatchedIssueIds: [],
      linkedIssueIds: [],
      linkedConstructionIds: [],
      excludedIds: []
    };
  }

  function createEarlyReturnEntry(run, templates) {
    var direction = getActivePatrolDirection(run);
    var entry = createReturnBaseEntry(direction, run, templates);
    entry.recheckBadge = "提前归队";
    return entry;
  }

  function canonicalEngineStopId(nodeOrEntry, baseId) {
    if (!nodeOrEntry) return "";
    var nt = String(nodeOrEntry.entryType || nodeOrEntry.nodeType || nodeOrEntry.type || "toll_gate").trim();
    if (nt === "base") return baseId || "base:main";
    if (nt === "service_area") {
      var serviceId = String(nodeOrEntry.nodeId || "").trim();
      var line = String(nodeOrEntry.lineCode || "main").trim();
      return serviceId ? "sa:" + line + ":id:" + serviceId : "sa:" + line + ":name:" + String(nodeOrEntry.name || "").trim();
    }
    var k = normalizeStationKey(nodeOrEntry.name || nodeOrEntry.nodeId || nodeOrEntry.id || "");
    var lineCode = patrolStationLine(nodeOrEntry);
    return k ? "tg:" + (lineCode ? lineCode + ":" : "") + k : "";
  }

  function resolveEngineStopId(entry, routeConfig) {
    var id = canonicalEngineStopId(entry, routeConfig.baseNodeId);
    var type = patrolStationType(entry);
    if (routeConfig._metaById[id] || !["service_area", "toll_gate"].includes(type)) return id;
    var line = patrolStationLine(entry);
    var matches = routeConfig.nodes.filter(function (node) {
      var raw = routeConfig._metaById[node.id]?.rawNode;
      if (node.type !== type || (line && patrolStationLine(node) !== line)) return false;
      if (raw?.nodeId && entry.nodeId && raw.nodeId === entry.nodeId) return true;
      if (type === "service_area" && entry.nodeId) return false;
      return patrolStationNameKey({ name: node.name, nodeType: type }) === patrolStationNameKey(entry);
    });
    return matches.length === 1 ? matches[0].id : id;
  }

  /**
   * 将当前中队路线模板与项目方向配置映射为 PatrolEngine.derivePatrolState 的标准 routeConfig。
   */
  function buildEngineRouteConfig(run, templates) {
    var dirCfg = getPatrolDirectionConfig(run);
    var ascLabel = (dirCfg.ascending && dirCfg.ascending.label) || "up";
    var descLabel = (dirCfg.descending && dirCfg.descending.label) || "down";
    var baseMeta = resolveBaseStationMeta(run, templates);
    var tpl = baseMeta.matchedTemplate;
    var runEntries = run && Array.isArray(run.entries) ? run.entries : [];

    var sourceNodes = [];
    if (tpl && Array.isArray(tpl.nodes) && tpl.nodes.length > 0) {
      sourceNodes = tpl.nodes.filter(Boolean);
    } else {
      sourceNodes = runEntries
        .filter(function (e) {
          return e && !e.isTempStop && !e.isManualExtra;
        })
        .map(function (e) {
          return {
            nodeId: e.nodeId || "",
            stationId: e.stationId,
            lineCode: e.lineCode,
            name: e.name || "",
            nodeType: e.entryType || "toll_gate",
            outDirection: e.didUturn ? getOppositePatrolDirection(run, e.direction) : e.direction,
            defaultUturn: Boolean(e.didUturn),
            defaultAction: e.actionMode || "pass",
            stake: e.stake || "",
            stakeM: e.stakeM,
            noteTemplate: e.note || ""
          };
        });
    }

    // 自动检测模板同向相邻节点的桩号增减极性（兼容递减主线或无桩号线性序列）
    var invertPolarity = false;
    for (var i = 1; i < sourceNodes.length; i += 1) {
      var prevN = sourceNodes[i - 1];
      var curN = sourceNodes[i];
      if (!prevN || !curN || prevN.nodeType === "base" || curN.nodeType === "base") continue;
      if (prevN.defaultUturn) continue;
      var pDir = prevN.outDirection;
      var cDir = curN.defaultUturn ? getOppositePatrolDirection(run, dirToLabel(curN.outDirection)) : curN.outDirection;
      var pSide = patrolDirectionSide(dirCfg, pDir);
      var cSide = patrolDirectionSide(dirCfg, cDir);
      if (pSide && pSide === cSide) {
        var pm = resolveEntryStakeM(prevN, true);
        var cm = resolveEntryStakeM(curN, true);
        if (Number.isFinite(pm) && Number.isFinite(cm) && cm !== pm) {
          if ((cm - pm) * pSide < 0) invertPolarity = true;
          break;
        }
      }
    }

    function engineDirection(value) {
      var side = patrolDirectionSide(dirCfg, value);
      return side > 0 ? ascLabel : side < 0 ? descLabel : dirToLabel(value);
    }
    var effAsc = invertPolarity ? descLabel : ascLabel;
    var effDesc = invertPolarity ? ascLabel : descLabel;
    function stepForLabel(lbl) {
      var normLbl = engineDirection(lbl);
      if (normLbl === effAsc) return 1;
      if (normLbl === effDesc) return -1;
      var s = patrolDirectionSide(dirCfg, lbl);
      if (!s) return 1;
      return invertPolarity ? -s : s;
    }

    var nodes = [];
    var metaById = Object.create(null);
    var cursorSyntheticOrder = 0;

    sourceNodes.forEach(function (n, idx) {
      if (!n || n.nodeType === "base") return;
      var cid = canonicalEngineStopId(n, baseMeta.id);
      if (!cid || metaById[cid]) return;

      var nt = String(n.nodeType || "toll_gate").trim();
      var rawDir = n.defaultUturn
        ? getOppositePatrolDirection(run, engineDirection(n.outDirection))
        : engineDirection(n.outDirection || effAsc);
      var step = stepForLabel(rawDir);
      var sm = resolveEntryStakeM(n, true);
      var orderVal;
      if (Number.isFinite(sm)) {
        orderVal = sm;
        cursorSyntheticOrder = sm;
      } else {
        cursorSyntheticOrder += step * 1000 || (idx + 1) * 1000;
        orderVal = cursorSyntheticOrder;
      }

      var isTurnEndpoint = Boolean(
        n.isBoundary ||
          n.defaultUturn ||
          (Array.isArray(dirCfg.turns) &&
            dirCfg.turns.some(function (turn) {
              return turn && normalizeStationKey(turn.name) === normalizeStationKey(n.name);
            }))
      );

      var engNode = {
        id: cid,
        name: String(n.name || "").trim(),
        type: nt,
        lineId: String(n.lineCode || "main").trim() || "main",
        order: orderVal,
        stake: String(n.stake || "").trim() || null,
        directions: nt === "service_area" && rawDir ? [rawDir] : undefined,
        isBoundary: isTurnEndpoint
      };
      nodes.push(engNode);
      metaById[cid] = {
        rawNode: n,
        stakeM: Number.isFinite(sm) ? sm : null,
        isBoundary: isTurnEndpoint,
        defaultAction: n.defaultAction || (nt === "service_area" ? "service_area" : isTurnEndpoint ? "uturn" : "pass"),
        noteTemplate:
          n.noteTemplate ||
          (nt === "service_area" ? SERVICE_AREA_TPL : isTurnEndpoint ? TOLL_GATE_MODES[3].tpl : TOLL_GATE_MODES[0].tpl)
      };
    });

    // 若运行记录中包含未出现在模板中的常规站点（非临时插站），一并纳入引擎节点表防漏算
    runEntries.forEach(function (e, idx) {
      if (!e || e.entryType === "base" || e.isTempStop || e.isManualExtra) return;
      var cid = resolveEngineStopId(e, { baseNodeId: baseMeta.id, nodes: nodes, _metaById: metaById });
      if (!cid || metaById[cid]) return;
      var nt = String(e.entryType || "toll_gate").trim();
      var inDir = engineDirection(getPatrolIncomingDirection(run, e) || effAsc);
      var sm = resolveEntryStakeM(e, true);
      var orderVal = Number.isFinite(sm) ? sm : (nodes.length + idx + 1) * 1000;
      nodes.push({
        id: cid,
        name: String(e.name || "").trim(),
        type: nt,
        lineId: String(e.lineCode || "main").trim() || "main",
        order: orderVal,
        stake: String(e.stake || "").trim() || null,
        directions: nt === "service_area" && inDir ? [inDir] : undefined,
        isBoundary: Boolean(e.didUturn)
      });
      metaById[cid] = {
        rawNode: e,
        stakeM: Number.isFinite(sm) ? sm : null,
        isBoundary: Boolean(e.didUturn),
        defaultAction: e.actionMode || (nt === "service_area" ? "service_area" : "pass"),
        noteTemplate: e.note || (nt === "service_area" ? SERVICE_AREA_TPL : TOLL_GATE_MODES[0].tpl)
      };
    });

    if (baseMeta.hasBase && baseMeta.id) {
      var baseOrder = baseMeta.stakeM;
      if (!Number.isFinite(baseOrder)) {
        var nonBaseTpl = sourceNodes.filter(function (n) {
          return n && n.nodeType !== "base";
        });
        var firstNb = nonBaseTpl[0];
        var lastNb = nonBaseTpl[nonBaseTpl.length - 1];
        var startBaseNode = sourceNodes.find(function (n) {
          return n && n.nodeType === "base";
        });
        var firstId = firstNb ? canonicalEngineStopId(firstNb, baseMeta.id) : "";
        var lastId = lastNb ? canonicalEngineStopId(lastNb, baseMeta.id) : "";
        var firstEng = nodes.find(function (x) {
          return x.id === firstId;
        });
        var lastEng = nodes.find(function (x) {
          return x.id === lastId;
        });
        var startEntry = runEntries[0]?.entryType === "base" && runEntries[0].baseRole !== "end" ? runEntries[0] : null;
        var depDir = engineDirection(startEntry?.direction || startBaseNode?.outDirection || firstNb?.outDirection || effAsc);
        var depStep = stepForLabel(depDir);
        function matchesDepartureService(node) {
          return node?.type === "service_area" && node.directions?.includes(depDir) &&
            Number.isFinite(metaById[node.id]?.stakeM);
        }
        // 居中驻地的去程侧服务区可能排在模板末尾。仅在两侧同线路同桩号时采用该锚点，避免把远端服务区误作驻地。
        var departureService = startBaseNode && matchesDepartureService(firstEng) ? firstEng : null;
        if (!departureService && startBaseNode && matchesDepartureService(lastEng) && nodes.some(function (node) {
          return node.type === "service_area" && node.lineId === lastEng.lineId &&
            metaById[node.id]?.stakeM === lastEng.order &&
            node.directions?.includes(getOppositePatrolDirection(run, depDir));
        })) departureService = lastEng;
        if (departureService) {
          baseOrder = departureService.order;
        } else if (firstEng) {
          if (depStep > 0) {
            var lastDir = lastNb
              ? lastNb.defaultUturn
                ? getOppositePatrolDirection(run, dirToLabel(lastNb.outDirection))
                : dirToLabel(lastNb.outDirection || depDir)
              : depDir;
            var lastStep = stepForLabel(lastDir);
            if (lastEng && lastStep > 0 && lastEng.order < firstEng.order) {
              baseOrder = lastEng.order + 0.5;
            } else {
              baseOrder = firstEng.order - 0.5;
            }
          } else {
            baseOrder = firstEng.order + 0.5;
          }
        } else {
          baseOrder = 0;
        }
      }
      nodes.push({
        id: baseMeta.id,
        name: baseMeta.name,
        type: "base",
        lineId: String(baseMeta.lineCode || "main").trim(),
        order: baseOrder,
        stake: baseMeta.stake || null
      });
    }

    return {
      baseNodeId: baseMeta.hasBase ? baseMeta.id : null,
      directions: { asc: effAsc, desc: effDesc },
      nodes: nodes,
      _metaById: metaById,
      _baseMeta: baseMeta,
      _stepForLabel: stepForLabel,
      _direction: engineDirection,
      _dirCfg: dirCfg
    };
  }

  function isStopWaivedInRun(entry, run) {
    if (!entry || !run || !Array.isArray(run.waivedSkipKeys) || !run.waivedSkipKeys.length) return false;
    var sk = normalizeStopKey(entry, entry.lineCode);
    var shortSk = sk ? sk.slice(sk.indexOf("|")) : "";
    return run.waivedSkipKeys.some(function (w) {
      return w && (w === sk || (shortSk && w.slice(w.indexOf("|")) === shortSk));
    });
  }

  /**
   * 将当前趟次记录映射为 PatrolEngine.derivePatrolState 的原子事件日志序列。
   */
  function buildEngineLogsFromRun(run, routeConfig, templates) {
    var logs = [];
    if (!run || !routeConfig) return logs;
    var entries = Array.isArray(run.entries) ? run.entries : [];
    var stepForLabel = routeConfig._stepForLabel || function () { return 1; };
    var engineDirection = routeConfig._direction || dirToLabel;
    var nodeById = Object.create(null);
    (routeConfig.nodes || []).forEach(function (n) {
      nodeById[n.id] = n;
    });

    var e0 = entries[0];
    var isStartBase = Boolean(
      e0 && e0.entryType === "base" && e0.baseRole !== "end" && e0.actionMode !== "return_standby" && e0.actionMode !== "return_handover"
    );
    var hasHistoryAfterFirst = entries.slice(1).some(function (x) {
      return x && (x.arrivedAt || x.skipped);
    });

    if (run.departAnchor && typeof run.departAnchor === "object") {
      var anc = run.departAnchor;
      var ancId = anc.nodeId ? resolveEngineStopId({ name: anc.name, nodeId: anc.nodeId, nodeType: anc.nodeType }, routeConfig) : "";
      logs.push({
        type: "depart",
        anchorNodeId: ancId && nodeById[ancId] ? ancId : undefined,
        order: Number.isFinite(anc.order) ? anc.order : Number.isFinite(anc.stakeM) ? anc.stakeM : undefined,
        dir: engineDirection(anc.dir || anc.direction || (e0 && e0.direction) || routeConfig.directions.asc),
        timestamp: run.startedAt || null
      });
    } else if (isStartBase) {
      // 尚未点击中心站出发卡且无后续打卡/跳过时，保持未出发态，使首张中心站出发卡正常停留待确认
      if (!e0.arrivedAt && !hasHistoryAfterFirst && run.status !== "finished" && !run.handoverEnded) {
        return logs;
      }
      logs.push({
        type: "depart",
        nodeId: routeConfig.baseNodeId,
        entryId: e0.entryId,
        dir: engineDirection(e0.direction || routeConfig.directions.asc),
        timestamp: e0.arrivedAt || run.startedAt || null
      });
    } else if (e0) {
      var firstInDir = engineDirection(getPatrolIncomingDirection(run, e0) || routeConfig.directions.asc);
      var firstCid = resolveEngineStopId(e0, routeConfig);
      var firstNode = firstCid ? nodeById[firstCid] : null;
      var initStep = stepForLabel(firstInDir);
      var startOrd = firstNode ? firstNode.order - initStep * 0.5 : undefined;
      logs.push({
        type: "depart",
        order: startOrd,
        lineId: firstNode?.lineId,
        dir: firstInDir,
        timestamp: run.startedAt || e0.arrivedAt || null
      });
    }

    entries.forEach(function (e, idx) {
      if (!e) return;
      if (idx === 0 && isStartBase) return;
      if (!e.arrivedAt && !e.skipped) return;

      var isRetBase =
        e.entryType === "base" &&
        (e.baseRole === "end" || e.actionMode === "return_standby" || e.actionMode === "return_handover" || idx > 0);

      if (isRetBase) {
        if (e.arrivedAt && !e.skipped) {
          logs.push({
            type: "return_base",
            nodeId: routeConfig.baseNodeId || undefined,
            entryId: e.entryId,
            dir: engineDirection(e.direction),
            timestamp: e.arrivedAt
          });
        }
        return;
      }

      var cid = resolveEngineStopId(e, routeConfig);
      var knownNode = cid ? nodeById[cid] : null;

      if (e.skipped) {
        if (knownNode) {
          logs.push({
            type: "skip",
            nodeId: knownNode.id,
            confirmSkip: Boolean(e.confirmSkip || isStopWaivedInRun(e, run)),
            timestamp: e.skippedAt || null
          });
        }
        return;
      }

      if (e.arrivedAt) {
        var inDir = engineDirection(getPatrolIncomingDirection(run, e));
        var didTurn = isRealUturnNode(e);
        if (knownNode && (!e.isTempStop || !didTurn)) {
          logs.push({
            type: "checkin",
            nodeId: knownNode.id,
            entryId: e.entryId,
            dir: inDir,
            timestamp: e.arrivedAt
          });
        }
        if (didTurn) {
          var outDir = engineDirection(e.direction || getOppositePatrolDirection(run, inDir));
          var outStep = stepForLabel(outDir);
          var rule = getStationRuleSafe(e.name, e.entryType, run);
          var isHub = Boolean(e.crossHighwayUturn || e.uturnStake || (rule && rule.crossHighwayUturn));
          var rawAnchor =
            isInsertedOrServiceTurn(e) || isHub
              ? getConfirmedTurnAnchor(run, e, templates || loadTemplates())
              : null;
          var anchorOrd = Number.isFinite(rawAnchor) ? rawAnchor + outStep * 0.2 : undefined;
          logs.push({
            type: "uturn",
            uturnType: isHub ? "hub_transfer" : "normal",
            nodeId: anchorOrd === undefined && knownNode ? knownNode.id : undefined,
            anchorOrder: anchorOrd,
            traversalOrder: rawAnchor ?? undefined,
            traversalNodeId: knownNode?.id,
            entryId: e.entryId,
            lineId: e.lineCode || knownNode?.lineId,
            dir: inDir,
            toDir: outDir,
            timestamp: e.leftAt || e.arrivedAt
          });
        }
      }
    });

    var lastLog = logs[logs.length - 1];
    var endedByReturn = Boolean(lastLog && lastLog.type === "return_base");
    if (!endedByReturn && (run.handoverEnded || run.endReason === "handover_end" || run.status === "finished")) {
      logs.push({
        type: "handover_end",
        timestamp: run.finishedAt || null
      });
    }

    return logs;
  }

  /**
   * 纯函数：调用 PatrolEngine.derivePatrolState 实时推导当前趟次状态（零写盘）。
   */
  function deriveRunPatrolEngineState(run, templates) {
    var engine = getPatrolEngine();
    var routeConfig = buildEngineRouteConfig(run, templates);
    var logs = buildEngineLogsFromRun(run, routeConfig, templates);
    if (!engine) {
      return {
        routeConfig: routeConfig,
        logs: logs,
        state: {
          currentDir: null,
          nextStop: null,
          nodeStates: {},
          skippedList: [],
          canReturnBase: false,
          isEnded: Boolean(run && run.status === "finished")
        }
      };
    }
    return {
      routeConfig: routeConfig,
      logs: logs,
      state: engine.derivePatrolState(routeConfig, logs)
    };
  }

  /**
   * 将引擎输出的 nextStop 构造为待打卡 UI 条目（优先复用已有未打卡对象以保留锁定时间、已选动作与关联施工 ID）。
   */
  function createPendingEntryFromEngineStop(nextStop, run, routeConfig, templates, reusablePool) {
    if (!nextStop) return null;
    var pool = Array.isArray(reusablePool) ? reusablePool : [];

    if (nextStop.mode === "return_base") {
      var existingBase = pool.find(function (x) {
        return x && x.entryType === "base" && (x.baseRole === "end" || x.actionMode === "return_standby");
      });
      if (existingBase) {
        existingBase.name = nextStop.name;
        existingBase.direction = nextStop.dir || existingBase.direction;
        existingBase.engineMode = "return_base";
        if (existingBase.recheckBadge !== "提前归队") existingBase.recheckBadge = "";
        return existingBase;
      }
      return createReturnBaseEntry(nextStop.dir, run, templates);
    }

    var matchedExisting = pool.find(function (x) {
      return x && resolveEngineStopId(x, routeConfig) === nextStop.nodeId;
    });

    var meta = (routeConfig && routeConfig._metaById && routeConfig._metaById[nextStop.nodeId]) || {};
    var isService = nextStop.type === "service_area";
    var autoUturn = Boolean(!isService && meta.isBoundary);
    var inDir = (routeConfig._direction || dirToLabel)(nextStop.dir || "");
    var outDir = autoUturn ? getOppositePatrolDirection(run, inDir) : inDir;
    var badge = nextStop.mode === "resume_skip" ? "续巡补查" : "";

    if (matchedExisting) {
      matchedExisting.engineMode = nextStop.mode;
      // 自定义库保留补查标记，用它区分重新投影的默认动作和用户已明确选择的动作。
      var chosen = matchedExisting.recheckBadge === "续巡补查·已选动作";
      matchedExisting.recheckBadge = chosen ? matchedExisting.recheckBadge : badge;
      if (!chosen && nextStop.mode === "resume_skip" && autoUturn) {
        matchedExisting.didUturn = true;
        matchedExisting.actionMode = "uturn";
        matchedExisting.note = TOLL_GATE_MODES[3].tpl;
      }
      if (!matchedExisting.arrivedAt) {
        matchedExisting.direction = matchedExisting.didUturn
          ? getOppositePatrolDirection(run, inDir)
          : inDir;
      }
      return matchedExisting;
    }

    var actionMode = autoUturn ? "uturn" : meta.defaultAction || (isService ? "service_area" : "pass");
    var tplText = autoUturn
      ? TOLL_GATE_MODES[3].tpl
      : meta.noteTemplate || (isService ? SERVICE_AREA_TPL : TOLL_GATE_MODES[0].tpl);

    return {
      entryId: App.Utils.generateId("e_eng"),
      nodeId: (meta.rawNode && (meta.rawNode.nodeId || meta.rawNode.id)) || nextStop.nodeId,
      stationId: meta.rawNode?.stationId,
      entryType: nextStop.type,
      name: nextStop.name,
      stake: nextStop.stake || "",
      stakeM: Number.isFinite(meta.stakeM) ? meta.stakeM : Number.isFinite(nextStop.order) ? nextStop.order : null,
      lineCode: nextStop.lineId === "main" ? undefined : nextStop.lineId,
      arrivedAt: "",
      leftAt: "",
      subLeftAt: "",
      direction: outDir,
      didUturn: autoUturn,
      actionMode: actionMode,
      engineMode: nextStop.mode,
      recheckBadge: badge,
      serviceAreaFlags: isService
        ? defaultServiceAreaFlags(nextStop.name)
        : { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
      skipped: false,
      note: tplText,
      geo: null,
      autoMatchedIssueIds: [],
      linkedIssueIds: [],
      linkedConstructionIds: [],
      excludedIds: []
    };
  }

  /**
   * 在发生用户交互变更（打卡、跳过、掉头、恢复、撤销）时，用引擎推导结果同步当前趟次的唯一待办项。
   */
  function syncNextPendingEntryFromEngine(currentRun, templates) {
    if (!currentRun || !Array.isArray(currentRun.entries)) return null;
    var tpls = templates || loadTemplates();
    var bundle = deriveRunPatrolEngineState(currentRun, tpls);
    var st = bundle.state;
    // 尚未触发出发事件时（中心站首卡待打卡），保留初始模板节点不变
    if (!bundle.logs.length && !st.isEnded) {
      return bundle;
    }

    var historyEntries = [];
    var manualPendingEntries = [];
    var autoPendingPool = [];

    currentRun.entries.forEach(function (item) {
      if (!item) return;
      if (item.arrivedAt || item.skipped) {
        historyEntries.push(item);
      } else if (item.isTempStop || item.isManualExtra) {
        manualPendingEntries.push(item);
      } else {
        autoPendingPool.push(item);
      }
    });

    var nextAuto = [];
    if (!st.isEnded && st.nextStop) {
      var built = createPendingEntryFromEngineStop(st.nextStop, currentRun, bundle.routeConfig, tpls, autoPendingPool);
      if (built) nextAuto.push(built);
    }

    currentRun.entries = historyEntries.concat(manualPendingEntries, nextAuto);
    if (st.isEnded && currentRun.status !== "finished") {
      currentRun.status = "finished";
    }
    return bundle;
  }

  /**
   * 现场交接班直接闭环结束本趟（映射 handover_end 事件）。
   */
  function handoverEndPatrolRun(runArg, onChanged, rerenderFn) {
    var fresh = runArg && runArg.id ? loadRuns().find(function (r) { return r && r.id === runArg.id; }) || runArg : getActiveRun();
    if (!fresh || fresh.status !== "active") return false;
    var nowIso = formatIsoWithOffset(Date.now());
    var keptHistory = (Array.isArray(fresh.entries) ? fresh.entries : []).filter(function (x) {
      return x && (x.arrivedAt || x.skipped);
    });
    storeReachedSegmentTasks(fresh);
    var updated = Object.assign({}, fresh, {
      entries: keptHistory,
      handoverEnded: true,
      endReason: "handover_end",
      status: "finished",
      finishedAt: nowIso,
      updatedAt: Date.now()
    });
    var saved = App.CustomDB.savePatrolRouteRun(updated);
    if (!saved) {
      App.UI.showToast("现场交接结束保存失败，请重试", "error");
      return false;
    }
    Object.assign(fresh, updated);
    sharedExpandedEntryId = "";
    sharedEditingCheckedId = "";
    var baseMeta = resolveBaseStationMeta(fresh);
    var lastEntry =
      keptHistory
        .slice()
        .reverse()
        .find(function (x) {
          return x && !x.skipped && x.arrivedAt;
        }) || { name: baseMeta.name, direction: "" };
    updateSquadLiveStatusFromEntry(fresh, lastEntry, "standby", lastEntry.direction);
    if (typeof onChanged === "function") onChanged();
    if (typeof rerenderFn === "function") rerenderFn();
    return true;
  }

  function resolveRunRequiredStopKeys(run, tpls) {
    if (run && Array.isArray(run.requiredStopKeys) && run.requiredStopKeys.length > 0) {
      return run.requiredStopKeys.slice();
    }
    var list = Array.isArray(tpls) ? tpls : loadTemplates();
    var matchedTpl = run && run.templateId ? list.find(function (t) { return t && t.id === run.templateId; }) : null;
    if (!matchedTpl && run) {
      var rk = detectRouteKindFromName(run.templateName);
      matchedTpl = list.find(function (t) { return t && detectRouteKindFromName(t.name) === rk; }) || buildExampleTemplate(rk || "gz_first");
    }
    if (matchedTpl && Array.isArray(matchedTpl.nodes) && matchedTpl.nodes.length > 0) {
      return buildRequiredStopKeys(matchedTpl.nodes);
    }
    return buildRequiredStopKeys((run && run.entries) || []);
  }

  function formatStopKeyDisplay(k) {
    var parts = String(k || "").split("|");
    var nm = parts[1] || k;
    var side = parts[2] || "";
    var label = { N: "北", S: "南", E: "东", W: "西" }[side];
    return label && !new RegExp(label + "[区侧]").test(nm) ? nm + label + "区" : nm;
  }

  // recheckBadge 是已持久化的字段，续巡队列和跳过位置可在刷新后继续识别。
  function isPatrolContinuation(entry) {
    return entry && ["重复过站", "折返补查", "续巡补查", "续巡掉头", "续巡补查·已选动作"].indexOf(entry.recheckBadge) !== -1;
  }

  function getPatrolDirectionConfig(run) {
    var project = App.ProjectConfig;
    var ctx = project && typeof project.getActiveProjectContext === "function"
      ? project.getActiveProjectContext(undefined, run && run.squadId) : null;
    var projectFormat = ctx?.config?.stakeFormat || project?.DEFAULT_PROJECT_CONFIG?.stakeFormat || {};
    var fmt = Object.assign({}, projectFormat, ctx?.activeSquad?.stakeFormat);
    return {
      ctx: ctx,
      both: fmt.bothDir,
      ascending: fmt.ascendingDir || { code: "up", label: dirToLabel("up"), aliases: [shortDirLabel("up")] },
      descending: fmt.descendingDir || { code: "down", label: dirToLabel("down"), aliases: [shortDirLabel("down")] },
      turns: ctx && ctx.activeSquad && ctx.activeSquad.turnaroundEndpoints
    };
  }

  function patrolDirectionSide(config, value) {
    var key = String(value || "").trim().toLowerCase();
    function matches(direction) {
      return [direction.code, direction.label].concat(direction.aliases || []).some(function (alias) {
        return String(alias || "").trim().toLowerCase() === key;
      });
    }
    return matches(config.ascending) ? 1 : (matches(config.descending) ? -1 : 0);
  }

  function getDepartureOptions(run) {
    var config = getPatrolDirectionConfig(run);
    return [
      { kind: "gz_first", direction: config.ascending.label, label: shortDirLabel(config.ascending.label), arrow: "↑" },
      { kind: "gx_first", direction: config.descending.label, label: shortDirLabel(config.descending.label), arrow: "↓" }
    ];
  }

  function selectDeparturePreset(kind) {
    var planner = App.Modules && App.Modules["patrol-route-planner"];
    if (planner && typeof planner.setActiveRouteByKind === "function") planner.setActiveRouteByKind(kind);
  }

  function getOppositePatrolDirection(run, value) {
    var config = getPatrolDirectionConfig(run);
    var side = patrolDirectionSide(config, value);
    return side === 1 ? config.descending.label : (side === -1 ? config.ascending.label : oppositeDir(value));
  }

  function getPatrolIncomingDirection(run, entry) {
    return entry.didUturn ? getOppositePatrolDirection(run, entry.direction) : entry.direction;
  }

  function updateContinuationTurn(entry, didUturn) {
    if (!isPatrolContinuation(entry)) return;
    if (didUturn) entry.recheckBadge = "续巡掉头";
    else if (entry.recheckBadge === "续巡掉头") entry.recheckBadge = "续巡补查";
  }

  function getActivePatrolDirection(runArg) {
    var run = runArg || getActiveRun();
    if (!run || run.status !== "active") return "";
    var entries = run.entries || [];
    var pendingTemp = entries.find(function (entry) {
      return entry && (entry.isTempStop || entry.isManualExtra) && !entry.skipped && !entry.arrivedAt && entry.direction;
    });
    if (pendingTemp) {
      return getPatrolIncomingDirection(run, pendingTemp);
    }
    var bundle = deriveRunPatrolEngineState(run);
    if (bundle && bundle.state && bundle.state.currentDir) {
      return bundle.state.currentDir;
    }
    var next = entries.find(function (entry) {
      return isRealStationEntry(entry) && !entry.skipped && !entry.arrivedAt && entry.direction;
    });
    var last = entries.slice().reverse().find(function (entry) {
      return isRealStationEntry(entry) && !entry.skipped && entry.arrivedAt && entry.direction;
    });
    return (next && getPatrolIncomingDirection(run, next)) || (last && last.direction) || "";
  }

  function matchesLegacyPatrolCorridor(config) {
    return !config.ctx || (Array.isArray(config.turns) && SQUAD3_CORRIDOR.filter(function (station) {
      return station.isBoundary;
    }).every(function (station) {
      return config.turns.some(function (turn) {
        return turn && turn.stakeM === station.stakeM && normalizeStationKey(turn.name) === normalizeStationKey(station.name);
      });
    }));
  }

  function getPatrolContinuationPlan(run, last, pendingKeys, tpls, anchorStakeM) {
    var planner = App.Modules && App.Modules["patrol-route-planner"];
    if (!last || (!pendingKeys.length && !Number.isFinite(anchorStakeM)) ||
        !planner || typeof planner.planPatrolContinuation !== "function") return null;
    var templates = tpls || loadTemplates();
    var template = templates.find(function (t) { return t.id === run.templateId && t.squadId === run.squadId; }) ||
      templates.find(function (t) { return t.name === run.templateName && t.squadId === run.squadId; });
    var nodes = template && Array.isArray(template.nodes) ? template.nodes : [];
    var config = getPatrolDirectionConfig(run);
    var lastIdx = findCorridorIndexByName(last.name);
    var anchored = Number.isFinite(anchorStakeM);
    var hasConfiguredStations = nodes.some(function (node) { return node && (node.nodeType === "toll_gate" || node.nodeType === "service_area"); });
    // 有桩号的掉头优先使用本趟模板，避免旧版走廊坐标替换新配置。
    var useCorridor = (!anchored || !hasConfiguredStations) && matchesLegacyPatrolCorridor(config) && (lastIdx >= 0 || anchored) &&
      nodes.every(function (node) { return !node || node.nodeType === "base" || findCorridorIndexByName(node.name) >= 0; });
    var orderedNodes = nodes;
    if (useCorridor) {
      if (!hasConfiguredStations) orderedNodes = buildExampleTemplate("gz_first", run.squadId).nodes;
      var configuredStations = new Map(nodes.filter(Boolean).map(function (node) { return [normalizeStationKey(node.name), node]; }));
      nodes = SQUAD3_CORRIDOR.reduce(function (all, station) {
        function addStation(name, direction) {
          all.push(Object.assign({}, station, { name: name, outDirection: direction }, configuredStations.get(normalizeStationKey(name))));
        }
        if (station.nodeType === "service_area") {
          addStation(station.southName, config.ascending.code);
          addStation(station.northName, config.descending.code);
        } else {
          addStation(station.name);
        }
        return all;
      }, []);
    }
    var required = new Set(pendingKeys.map(function (key) {
      return useCorridor ? key.slice(key.indexOf("|")) : key;
    }));
    return planner.planPatrolContinuation(last, nodes, {
      anchorStakeM: anchorStakeM,
      orderedNodes: orderedNodes,
      directions: [Object.assign({ step: 1 }, config.ascending), Object.assign({ step: -1 }, config.descending)],
      resolveStake: function (node) {
        return resolveEntryStakeM(node, true) ?? (useCorridor && lastIdx >= 0 && node === last ? SQUAD3_CORRIDOR[lastIdx].stakeM : null);
      },
      isRequired: function (node) {
        var key = normalizeStopKey(node);
        return required.has(useCorridor ? key.slice(key.indexOf("|")) : key);
      },
      canTurn: function (node) {
        return node && (node.isBoundary || node.defaultUturn || (Array.isArray(config.turns) && config.turns.some(function (turn) {
          return turn && ((turn.stopKey || normalizeStopKey(turn)) === normalizeStopKey(node) ||
            (node.nodeType === "toll_gate" && normalizeStationKey(turn.name) === normalizeStationKey(node.name) &&
              resolveEntryStakeM(turn) === resolveEntryStakeM(node)));
        })));
      }
    });
  }

  function buildPatrolContinuationQueue(run, last, pendingKeys, tpls, anchorStakeM) {
    var plan = getPatrolContinuationPlan(run, last, pendingKeys, tpls, anchorStakeM);
    if (!plan) return [];
    var visited = buildVisitedSets(run.entries);
    return plan.queue.map(function (step) {
      var node = step.node;
      var serviceArea = node.nodeType === "service_area";
      return createPredictedPatrolEntry(Object.assign({}, node, {
        direction: step.direction,
        didUturn: step.didUturn,
        turnedBack: step.turnedBack,
        isRevisitPass: serviceArea ? visited.visitedServiceAreas.has(node.name) : visited.visitedTollGates.has(normalizeStationKey(node.name)),
        actionMode: step.didUturn ? "uturn" : (serviceArea ? "service_area" : "pass"),
        noteTemplate: step.didUturn ? TOLL_GATE_MODES[3].tpl : (serviceArea ? SERVICE_AREA_TPL : TOLL_GATE_MODES[0].tpl)
      }), true);
    });
  }

  function createPredictedPatrolEntry(predicted, continuation) {
    return {
      entryId: App.Utils.generateId("e_dyn"),
      nodeId: predicted.nodeId || "", entryType: predicted.nodeType, name: predicted.name,
      stake: predicted.stake, stakeM: predicted.stakeM, lineCode: predicted.lineCode,
      arrivedAt: "", leftAt: "", subLeftAt: "",
      direction: predicted.direction, didUturn: Boolean(predicted.didUturn), actionMode: predicted.actionMode,
      recheckBadge: continuation ? (predicted.turnedBack ? "折返补查" : (predicted.isRevisitPass ? "重复过站" : "续巡补查")) : "",
      serviceAreaFlags: predicted.nodeType === "service_area" ? defaultServiceAreaFlags(predicted.name) : { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
      skipped: false, note: predicted.noteTemplate || "",
      geo: null, autoMatchedIssueIds: [], linkedIssueIds: [], linkedConstructionIds: [], excludedIds: []
    };
  }

  function hasLaterCheckins(entries, idx) {
    return entries.slice(idx + 1).some(function (entry) { return entry && entry.arrivedAt && !entry.skipped; });
  }

  function isInsertedOrServiceTurn(entry) {
    return entry.didUturn && (entry.isTempStop || entry.entryType === "service_area");
  }

  function getConfirmedTurnAnchor(run, entry, templates) {
    var anchor = readUturnStake(entry.uturnStake);
    if (entry.uturnStake || entry.entryType !== "service_area") return anchor;
    var template = templates.find(function (item) { return item.id === run.templateId; });
    var node = template && template.nodes.find(function (item) { return item.name === entry.name; });
    var rule = getStationRuleSafe(entry.name, "service_area", run);
    return readUturnStake(rule.uturnStake) ?? resolveEntryStakeM(node || entry, true);
  }

  function recomputeDynamicNextEntry(currentRun) {
    syncNextPendingEntryFromEngine(currentRun);
  }
  function loadTrackIssuesOn() {
    try { return global.localStorage && global.localStorage.getItem(TRACK_ISSUES_KEY) === "1"; } catch (_) { return false; }
  }
  function saveTrackIssuesOn(val) {
    try { if (global.localStorage) global.localStorage.setItem(TRACK_ISSUES_KEY, val ? "1" : "0"); } catch (_) {}
  }
  var sharedLoopOnlyOpen = false;

  // ==================== 正式路线模板（无示例①/②前缀，未知桩号留空） ====================

  function buildExampleTemplate(kind, squadId) {
    var sq = squadId || getCurrentSquadId();
    var now = Date.now();
    if (kind === "gz_first") {
      // 9 节点默认路线：5 收费站各 1 次、龙甫南/北服务区各 1 次（无重复）
      return {
        id: "prt_gz_" + now.toString(36),
        squadId: sq,
        routeKind: "gz_first",
        name: "先往广州（云东海→黄田）",
        headerRouteLines: ["1.二广高速（黄田至云东海段）四会中心站--云东海--黄田--四会中心站"],
        nodes: [
          { nodeId: "gz_1", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "depart", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.depart },
          { nodeId: "gz_2", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "K2693+786", stakeM: 2693786, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_3", name: "唐家站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "K2705+942", stakeM: 2705942, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_4", name: "云东海站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "down", stake: "K2706+000", stakeM: 2706000, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
          { nodeId: "gz_5", name: "龙甫服务区北区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "K2677+794", stakeM: 2677794, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
          { nodeId: "gz_6", name: "四会西站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "K2671+133", stakeM: 2671133, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
          { nodeId: "gz_7", name: "黄田站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "up", stake: "K2659+073", stakeM: 2659073, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
          { nodeId: "gz_8", name: "龙甫服务区南区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "K2677+794", stakeM: 2677794, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
          { nodeId: "gz_9", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "", stakeM: null, defaultAction: "return_standby", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.return_standby }
        ],
        updatedAt: now,
        deleted: false
      };
    }
    // 9 节点默认路线：5 收费站各 1 次、龙甫南/北服务区各 1 次（无重复）
    return {
      id: "prt_gx_" + now.toString(36),
      squadId: sq,
      routeKind: "gx_first",
      name: "先往广西（黄田→云东海）",
      headerRouteLines: ["1.二广高速（黄田至云东海段）四会中心站--黄田--云东海--四会中心站"],
      nodes: [
        { nodeId: "gx_1", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "depart", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.depart },
        { nodeId: "gx_2", name: "龙甫服务区北区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "K2677+794", stakeM: 2677794, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
        { nodeId: "gx_3", name: "四会西站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "down", stake: "K2671+133", stakeM: 2671133, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
        { nodeId: "gx_4", name: "黄田站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "up", stake: "K2659+073", stakeM: 2659073, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
        { nodeId: "gx_5", name: "龙甫服务区南区", nodeType: "service_area", allowUturn: false, defaultUturn: false, outDirection: "up", stake: "K2677+794", stakeM: 2677794, defaultAction: "service_area", mergeWithPrevOpt: false, noteTemplate: SERVICE_AREA_TPL },
        { nodeId: "gx_6", name: "大旺站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "K2693+786", stakeM: 2693786, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
        { nodeId: "gx_7", name: "唐家站", nodeType: "toll_gate", allowUturn: true, defaultUturn: false, outDirection: "up", stake: "K2705+942", stakeM: 2705942, defaultAction: "pass", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[0].tpl },
        { nodeId: "gx_8", name: "云东海站", nodeType: "toll_gate", allowUturn: true, defaultUturn: true, outDirection: "down", stake: "K2706+000", stakeM: 2706000, defaultAction: "uturn", mergeWithPrevOpt: false, noteTemplate: TOLL_GATE_MODES[3].tpl },
        { nodeId: "gx_9", name: "四会中心站", nodeType: "base", allowUturn: false, defaultUturn: false, outDirection: "down", stake: "", stakeM: null, defaultAction: "return_standby", mergeWithPrevOpt: false, noteTemplate: BASE_TEMPLATES.return_standby }
      ],
      updatedAt: now,
      deleted: false
    };
  }

  function cleanTemplateDisplayName(name) {
    return String(name || "")
      .replace(/^示例[①②12]\s*/, "")
      .replace(/（顺时针）/, "（云东海→黄田）")
      .replace(/（逆时针）/, "（黄田→云东海）")
      .trim() || "巡查路线";
  }

  function detectRouteKindFromName(name) {
    var s = String(name || "");
    if (/先云东海|先往广州|云东海.*黄田/.test(s)) return "gz_first";
    if (/先黄田|先往广西|黄田.*云东海/.test(s)) return "gx_first";
    return "";
  }

  function detectShiftRouteKind() {
    try {
      var pc = App.Modules && App.Modules["patrol-checks"];
      if (pc && typeof pc.getActiveRouteSummary === "function") {
        var sum = pc.getActiveRouteSummary();
        if (sum && sum.name) return detectRouteKindFromName(sum.name);
      }
    } catch (_) {}
    return "";
  }

  // ==================== 纯时间、桩号排序与模板渲染 ====================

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

  /**
   * 只有实际配置了本次掉头动作的节点才显示离站方向。
   */
  function isRealUturnNode(entry) {
    if (!entry) return false;
    if (entry.entryType === "base") return false;
    if (entry.entryType === "service_area") return Boolean(entry.didUturn);
    return Boolean(entry.isUturn === true || entry.actionMode === "uturn" || entry.actionMode === "assist_refuse_uturn");
  }

  function getShortStationLabel(name) {
    var s = String(name || "").trim();
    if (s.indexOf("四会中心") === 0) return "中";
    if (s.indexOf("大旺") === 0) return "旺";
    if (s.indexOf("唐家") === 0) return "唐";
    if (s.indexOf("云东海") === 0) return "云";
    if (s.indexOf("龙甫服务区北") === 0) return "北";
    if (s.indexOf("龙甫服务区南") === 0) return "南";
    if (s.indexOf("四会西") === 0) return "西";
    if (s.indexOf("黄田") === 0) return "黄";
    return s.replace(/(收费站|服务区|站)$/, "").slice(0, 2) || "站";
  }

  function shortDirLabel(dir) {
    var lbl = dirToLabel(dir);
    if (lbl === "广州方向") return "往广州";
    if (lbl === "广西方向") return "往广西";
    return lbl || "双向";
  }

  function oppositeDir(dir) {
    var lbl = dirToLabel(dir);
    if (lbl === "广州方向") return "广西方向";
    if (lbl === "广西方向") return "广州方向";
    return lbl || "广州方向";
  }

  function parseStakeFirstAndAll(stakeStr) {
    var s = String(stakeStr || "").trim().toUpperCase().replace(/[＋]/g, "+");
    var matches = s.match(/K(\d{3,4})(?:\+(\d{1,3}))?/g) || [];
    var meters = matches.map(function (tok) {
      var m = tok.match(/K(\d{3,4})(?:\+(\d{1,3}))?/);
      return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : null;
    }).filter(function (v) { return v !== null && isFinite(v); });
    return { first: meters.length > 0 ? meters[0] : null, all: meters };
  }

  /**
   * 施工按行驶方向自然排序：往广西方向按桩号降序，往广州方向按桩号升序。
   */
  function sortConstructionsByDirection(sites, direction, parsedStakes) {
    var isDesc = /广西|down|南/.test(String(direction || ""));
    return (Array.isArray(sites) ? sites.slice() : []).sort(function (a, b) {
      var pa = parsedStakes ? parsedStakes.get(a).first : parseStakeFirstAndAll(a && a.stake).first;
      var pb = parsedStakes ? parsedStakes.get(b).first : parseStakeFirstAndAll(b && b.stake).first;
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return isDesc ? (pb - pa) : (pa - pb);
    });
  }

  function detectOutOfRangeStakeTag(stakeStr, minM, maxM, parsedStake) {
    var parsed = parsedStake || parseStakeFirstAndAll(stakeStr);
    if (parsed.all.length === 0 || !isFinite(minM) || !isFinite(maxM)) return "";
    var out = parsed.all.find(function (m) { return m < minM || m > maxM; });
    if (out === undefined) return "";
    return "含管段外 K" + Math.floor(out / 1000) + "+" + String(out % 1000).padStart(3, "0");
  }

  function getSquadStakeBounds() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.stakeStart && cfg.stakeEnd) {
          var a = parseStakeFirstAndAll(cfg.stakeStart).first;
          var b = parseStakeFirstAndAll(cfg.stakeEnd).first;
          if (a !== null && b !== null) return { minM: Math.min(a, b), maxM: Math.max(a, b) };
        }
      }
    } catch (_) {}
    return { minM: 2658639, maxM: 2706000 };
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

  function renderNodeNoteTemplate(tpl, ctx) {
    var raw = typeof tpl === "string" ? tpl : "";
    if (!raw) return "";
    var c = ctx && typeof ctx === "object" ? ctx : {};
    var saFlags = c.serviceAreaFlags && typeof c.serviceAreaFlags === "object"
      ? c.serviceAreaFlags
      : defaultServiceAreaFlags(c.name || c.node || "");
    var action = resolveActionTemplate(c);
    var times = hydrateEntryTimes(c, action);
    var last = action.timeSlots[action.timeSlots.length - 1].key;
    var start = formatCNTime(times.t1) || c.startTime;
    var end = formatCNTime(action.timeSlots.length >= 2 ? times[last] : c.leftAt) || c.endTime;
    var subEnd = formatCNTime(action.timeSlots.length >= 3 ? times.t2 : c.subLeftAt) || c.subEndTime;
    var newDirection = c.newDirection || (c.didUturn ? oppositeDir(c.direction) : (c.direction || ""));
    var slots = {
      t1: start || "--时--分",
      t2: formatCNTime(times.t2) || "--时--分",
      t3: formatCNTime(times.t3) || "--时--分",
      nodeName: c.name || c.node || "",
      newDirection: newDirection
    };
    var map = {
      "日期": c.date || "",
      "开始时间": start || "{开始时间}",
      "结束时间": end || "{结束时间}",
      "子项结束时间": subEnd || "{子项结束时间}",
      "接报时间": c.reportAt ? formatCNTime(c.reportAt) : (c.reportTime || "{接报时间}"),
      "节点": c.name || c.node || "",
      "掉头状态": c.didUturn ? "掉头" : "",
      "方向": c.direction || "",
      "新方向": newDirection,
      "路段": c.section || "",
      "施工摘要": c.constructionSummary || "",
      "事件摘要": c.issueSummary || "",
      "卫生范围": saFlags.hygieneScope || "卫生",
      "停放前缀": saFlags.parkPrefix !== undefined ? saFlags.parkPrefix : "",
      "服务区施工句": saFlags.lngConstructionEnclosed ? "，场区正在进行LNG加气站建设施工，现场已做好围蔽" : ""
    };
    return raw.replace(/\{\{([^{}]+)\}\}|\{([^{}]+)\}/g, function (full, slotKey, legacyKey) {
      var values = slotKey ? slots : map;
      var key = slotKey || legacyKey;
      return Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : full;
    });
  }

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
    return parseTimeMs(rec.foundAt || rec.checkedAt || rec.createdAt || rec.date || "") || 0;
  }

  function matchLegRecords(legCtx, issues, constructions, alreadyMatchedIds) {
    var ctx = legCtx || {};
    var startMs = parseTimeMs(ctx.prevArrivedAt);
    var endMs = parseTimeMs(ctx.currArrivedAt);
    var hasStakeRange = isFinite(ctx.prevStakeM) && isFinite(ctx.currStakeM);
    var sLo = hasStakeRange ? Math.min(ctx.prevStakeM, ctx.currStakeM) : 0;
    var sHi = hasStakeRange ? Math.max(ctx.prevStakeM, ctx.currStakeM) : 0;
    var legDir = ctx.direction || "both";
    var used = alreadyMatchedIds instanceof Set ? alreadyMatchedIds : new Set(Array.isArray(alreadyMatchedIds) ? alreadyMatchedIds : []);
    var excluded = new Set(Array.isArray(ctx.excludedIds) ? ctx.excludedIds : []);
    var manualIssues = new Set(Array.isArray(ctx.linkedIssueIds) ? ctx.linkedIssueIds : []);
    var manualCons = new Set(Array.isArray(ctx.linkedConstructionIds) ? ctx.linkedConstructionIds : []);

    var matchedIssues = [];
    var matchedConstructions = [];

    function inTimeWindow(ms) {
      if (!startMs || !endMs || !ms) return false;
      return ms >= Math.min(startMs, endMs) && ms <= Math.max(startMs, endMs);
    }
    function inStakeWindow(rec) {
      if (!hasStakeRange) return false;
      var sm = parseStakeFirstAndAll(rec.stake || "").first;
      return sm !== null && sm >= sLo && sm <= sHi;
    }

    (Array.isArray(issues) ? issues : []).forEach(function (ev) {
      if (!ev || ev.deleted || !ev.id) return;
      var idStr = String(ev.id);
      if (excluded.has(idStr)) return;
      if (manualIssues.has(idStr)) { matchedIssues.push(ev); return; }
      if (used.has(idStr)) return;
      var t = resolveRecordTimeMs(ev);
      if ((inStakeWindow(ev) || inTimeWindow(t)) && matchDirCompat(ev.direction || "", legDir)) {
        matchedIssues.push(ev);
        used.add(idStr);
      }
    });

    (Array.isArray(constructions) ? constructions : []).forEach(function (cs) {
      if (!cs || cs.deleted || !cs.id) return;
      var idStr = String(cs.id);
      if (excluded.has(idStr)) return;
      if (manualCons.has(idStr)) { matchedConstructions.push(cs); return; }
      if (used.has(idStr)) return;
      var t = resolveRecordTimeMs(cs);
      if ((inStakeWindow(cs) || inTimeWindow(t)) && matchDirCompat(cs.direction || "", legDir)) {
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

  function formatEntryLineText(e, seqNum, run) {
    var custom = !e.arrivedAt && !e.noteManuallyEdited && getPatrolEntryStationSettings(e, run)?.defaultDesc;
    var txt = custom ? renderNodeNoteTemplate(custom, e) : String(e.note || "").trim();
    if (!txt) txt = renderNodeNoteTemplate("{开始时间}到达{节点}，沿途路况正常。", e);
    return "（" + seqNum + "）" + txt;
  }

  function appendCompletedSegmentTasks(lines, run) {
    var tasks = (run.segmentTaskProgress || []).filter(function (task) { return task.completed; });
    if (!tasks.length) return;
    lines.push("已完成区间专项工作：");
    tasks.forEach(function (task) {
      var times = (task.enableTimeRange || task.timeRangeOpened) && task.times;
      var arrival = times?.t1 && formatCNTime(times.t1);
      var end = times?.t2 && formatCNTime(times.t2);
      var time = arrival && end ? arrival + "–" + (slotDate(times.t1) !== slotDate(times.t2) ? slotDate(times.t2) + " " : "") + end :
        (arrival ? "到达 " + arrival : end ? "结束 " + end : "");
      lines.push("· " + [segmentTaskLabel(task), time, task.defaultDesc, task.note].filter(Boolean).join("｜"));
    });
  }

  function exportPatrolRunText(run) {
    if (!run) return "";
    var lines = ["《广东省公路路政巡查记录表》"];
    if (run.shiftDate) lines.push("日期：" + run.shiftDate + (run.shiftType ? ("  班次：" + run.shiftType) : ""));
    if (run.weather || run.plateNo) {
      var meta = [];
      if (run.weather) meta.push("天气：" + run.weather);
      if (run.plateNo) meta.push("车牌：" + run.plateNo);
      lines.push(meta.join("  "));
    }
    var hLines = Array.isArray(run.headerRouteLines) ? run.headerRouteLines.filter(function (x) { return String(x || "").trim(); }) : [];
    if (hLines.length > 0) lines.push("巡查线路：" + hLines.join("\n"));
    var activeEntries = (Array.isArray(run.entries) ? run.entries : []).filter(function (e) { return e && !e.skipped; });
    activeEntries.forEach(function (e, idx) { lines.push(formatEntryLineText(e, idx + 1, run)); });
    appendCompletedSegmentTasks(lines, run);
    var ho = Array.isArray(run.handoverItems) ? run.handoverItems.filter(function (x) { return x && String(x.text || "").trim(); }) : [];
    if (ho.length > 0) {
      lines.push("移交跟进及其他事项：");
      ho.forEach(function (h) { lines.push((h.time ? (formatCNTime(h.time) + " ") : "") + String(h.text).trim()); });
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
    var lines = ["《广东省公路路政巡查记录表》"];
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
        lines.push(formatEntryLineText(e, seq, r));
        seq += 1;
      });
      appendCompletedSegmentTasks(lines, r);
      (Array.isArray(r.handoverItems) ? r.handoverItems : []).forEach(function (h) {
        if (h && String(h.text || "").trim()) hoAll.push(h);
      });
    });
    if (hoAll.length > 0) {
      lines.push("移交跟进及其他事项：");
      hoAll.forEach(function (h) { lines.push((h.time ? (formatCNTime(h.time) + " ") : "") + String(h.text).trim()); });
    } else {
      lines.push("移交跟进及其他事项：无");
    }
    return lines.join("\n");
  }

  // ==================== 班组当前进度条（节点级准实时，零连续 GPS） ====================

  var LIVE_STATE_LABELS = {
    passed: "已通过",
    checking: "检查中",
    standby: "待命"
  };

  /**
   * 3 段施工分组纯函数（以龙甫服务区 K2677+790 为中界，按出发方向动态排序，无日常/专项分类）。
   */
  function groupConstructionsInto3Legs(sites, tripKind, bounds) {
    var MID_STAKE_M = 2677790;
    var isGzStart = tripKind !== "gx_first";
    var legs3 = isGzStart
      ? [
          { key: "l1", title: "第 1 段 · 广州↑（龙甫 → 云东海）", dir: "广州方向", asc: true, items: [] },
          { key: "l2", title: "第 2 段 · 广西↓（云东海 → 黄田）", dir: "广西方向", asc: false, items: [] },
          { key: "l3", title: "第 3 段 · 广州↑（黄田 → 龙甫）", dir: "广州方向", asc: true, items: [] }
        ]
      : [
          { key: "l1", title: "第 1 段 · 广西↓（龙甫 → 黄田）", dir: "广西方向", asc: false, items: [] },
          { key: "l2", title: "第 2 段 · 广州↑（黄田 → 云东海）", dir: "广州方向", asc: true, items: [] },
          { key: "l3", title: "第 3 段 · 广西↓（云东海 → 龙甫）", dir: "广西方向", asc: false, items: [] }
        ];
    var unknownBucket = [];
    (Array.isArray(sites) ? sites : []).forEach(function (cs) {
      if (!cs) return;
      var parsedS = parseStakeFirstAndAll(cs.stake || "");
      var dLbl = dirToLabel(cs.direction || "");
      if (parsedS.all.length === 0 || (dLbl !== "广州方向" && dLbl !== "广西方向")) {
        unknownBucket.push(cs);
        return;
      }
      var sFirst = parsedS.all[0];
      var sLo = Math.min.apply(null, parsedS.all);
      var sHi = Math.max.apply(null, parsedS.all);
      var isCrossMid = sLo < MID_STAKE_M && sHi > MID_STAKE_M;
      var targetLeg = 0;
      if (isGzStart) {
        if (dLbl === "广西方向") targetLeg = 1;
        else targetLeg = sFirst >= MID_STAKE_M ? 0 : 2;
      } else {
        if (dLbl === "广州方向") targetLeg = 1;
        else targetLeg = sFirst <= MID_STAKE_M ? 0 : 2;
      }
      var oor = bounds ? detectOutOfRangeStakeTag(cs.stake, bounds.minM, bounds.maxM) : "";
      legs3[targetLeg].items.push({ cs: cs, startM: sFirst, crossMid: isCrossMid, outOfRangeTag: oor });
    });
    legs3.forEach(function (lg) {
      lg.items.sort(function (a, b) {
        return lg.asc ? (a.startM - b.startM) : (b.startM - a.startM);
      });
    });
    return { legs: legs3, unknown: unknownBucket };
  }

  /**
   * 从活跃巡查趟次推导只读轻量实时状态（严格无 lat/lng、手机号、note 原文或密钥）。
   */
  function deriveSquadLiveStatus(run) {
    if (!run || !Array.isArray(run.entries)) return null;
    var entries = run.entries;
    var lastIdx = -1;
    for (var i = entries.length - 1; i >= 0; i--) {
      if (entries[i] && !entries[i].skipped && entries[i].arrivedAt) { lastIdx = i; break; }
    }
    if (lastIdx < 0) return null;
    var lastE = entries[lastIdx];
    var nextE = entries.slice(lastIdx + 1).find(function (x) { return x && !x.skipped && !x.arrivedAt; }) || null;
    var st = run.status === "finished" ? "standby"
      : ((lastE.entryType === "service_area" && !lastE.leftAt) ? "checking" : "passed");
    var sqId = run.squadId || "squad_3";
    var lastNm = lastE.name || "巡查节点";
    var nextNm = nextE ? (nextE.name || "") : "";
    var legLabel = st === "checking"
      ? ("停留检查：" + lastNm)
      : st === "standby"
        ? ("归队待命：" + lastNm)
        : (nextNm ? (lastNm + " → " + nextNm) : (lastNm + "（接近本趟终点）"));
    return {
      slotKey: sqId + "_main",
      squadId: sqId,
      squadName: sqId === "squad_1" ? "一中队" : (sqId === "squad_2" ? "二中队" : "三中队"),
      shiftType: run.shiftType || "08-16",
      state: st,
      legLabel: legLabel,
      nodeName: lastNm,
      lastNodeName: lastNm,
      nextNodeName: nextNm,
      direction: dirToLabel(lastE.direction || ""),
      updatedAt: lastE.leftAt || lastE.arrivedAt || formatIsoWithOffset(Date.now()),
      nodesSummary: buildNodesSummary(run, lastE, st)
    };
  }

  function buildNodesSummary(run, activeEntry, activeState) {
    var entries = (run && Array.isArray(run.entries)) ? run.entries : [];
    var order = 0;
    return entries.filter(Boolean).map(function (e) {
      var st = "pending";
      if (e.skipped) st = "skipped";
      else if (activeEntry && e.entryId === activeEntry.entryId && activeState === "checking") st = "checking";
      else if (e.arrivedAt) st = "done";
      if (!e.skipped) order += 1;
      return {
        order: e.skipped ? 0 : order,
        short: getShortStationLabel(e.name),
        name: String(e.name || "").trim().slice(0, 40),
        dir: shortDirLabel(e.direction || ""),
        isUturn: isRealUturnNode(e),
        state: st,
        timeLabel: e.arrivedAt ? formatCNTime(e.arrivedAt) : ""
      };
    });
  }

  function updateSquadLiveStatusFromEntry(run, entry, state, dirLabel) {
    if (!App.CustomDB || typeof App.CustomDB.setSquadLiveStatus !== "function") return null;
    if (!run || !entry) return null;
    var nowIso = formatIsoWithOffset(Date.now());
    var sqId = run.squadId || getCurrentSquadId();
    var entries = Array.isArray(run.entries) ? run.entries : [];
    var curIdx = entries.findIndex(function (x) { return x && x.entryId === entry.entryId; });
    var nextEntry = curIdx >= 0
      ? entries.slice(curIdx + 1).find(function (x) { return x && !x.skipped && !x.arrivedAt; })
      : null;
    var lastName = state === "standby" ? (entry.name || "四会中心站") : (entry.name || "巡查节点");
    var nextName = nextEntry ? (nextEntry.name || "") : "";
    var dir = dirToLabel(dirLabel || entry.direction || "");
    var legLabel = state === "checking"
      ? ("停留检查：" + lastName)
      : state === "standby"
        ? ("归队待命：" + lastName)
        : (nextName ? (lastName + " → " + nextName) : (lastName + "（接近本趟终点）"));
    return App.CustomDB.setSquadLiveStatus({
      slotKey: sqId + "_main",
      squadId: sqId,
      squadName: sqId === "squad_1" ? "一中队" : (sqId === "squad_2" ? "二中队" : "三中队"),
      shiftType: run.shiftType || "08-16",
      plateNo: run.plateNo || "",
      nodeName: lastName,
      lastNodeName: lastName,
      nextNodeName: nextName,
      legLabel: legLabel,
      direction: dir,
      state: state || "passed",
      updatedAt: nowIso,
      nodesSummary: buildNodesSummary(run, entry, state)
    });
  }

  function formatSquadLiveStatusInfo(status, nowMs) {
    if (!status || !status.nodeName) return null;
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var ts = parseTimeMs(status.updatedAt);
    var elapsedMin = ts > 0 ? Math.max(0, Math.floor((now - ts) / 60000)) : 0;
    var stale = ts > 0 && elapsedMin > 30;
    var stateTxt = LIVE_STATE_LABELS[status.state] || "已通过";
    var timeTxt = ts > 0 ? formatCNTime(ts) : "";
    var dirTxt = shortDirLabel(status.direction || "");
    var parts = [timeTxt, stateTxt, dirTxt].filter(Boolean).join(" · ");
    return {
      text: "最近位置：" + status.nodeName + (parts ? ("（" + parts + "）") : ""),
      stale: stale,
      elapsedMin: elapsedMin,
      staleText: stale ? ("上次更新于 " + elapsedMin + " 分钟前") : ""
    };
  }

  /**
   * 领导白名单快照导出辅助：仅在明确勾选 includeSquadLiveStatus 时输出白名单字段，
   * plateNo 须单独勾选 includePlateNo 才放行；严禁附带 lat/lng、人员姓名、手机号、note 原文或密钥。
   */
  function buildLeaderLiveSnapshot(opts) {
    if (!opts || !opts.includeSquadLiveStatus) return null;
    var live = App.CustomDB && typeof App.CustomDB.getSquadLiveStatus === "function"
      ? App.CustomDB.getSquadLiveStatus()
      : null;
    if (!live) return null;
    var out = {
      slotKey: live.slotKey || ((live.squadId || "squad_3") + "_main"),
      squadId: live.squadId,
      squadName: live.squadName || "",
      shiftType: live.shiftType,
      state: live.state,
      legLabel: live.legLabel || "",
      nodeName: live.nodeName || live.lastNodeName || "",
      lastNodeName: live.lastNodeName || live.nodeName || "",
      nextNodeName: live.nextNodeName || "",
      direction: live.direction,
      updatedAt: live.updatedAt,
      nodesSummary: Array.isArray(live.nodesSummary)
        ? live.nodesSummary.map(function (n) {
            return {
              order: n.order,
              short: n.short,
              name: n.name,
              dir: n.dir,
              isUturn: Boolean(n.isUturn),
              state: n.state,
              timeLabel: n.timeLabel || ""
            };
          })
        : []
    };
    if (opts.includePlateNo && live.plateNo) {
      out.plateNo = live.plateNo;
    }
    return out;
  }

  // ==================== 单一数据源读取 ====================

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
      var config = App.ProjectConfig;
      var scope = getPatrolRunScope();
      return App.CustomDB.getPatrolRouteRuns().filter(function (r) {
        if (!r || r.deleted) return false;
        if (config && typeof config.matchesScope === "function") return config.matchesScope(r, scope);
        return !r.squadId || r.squadId === scope.squadId;
      });
    }
    return [];
  }

  function getPatrolRunScope() {
    var config = App.ProjectConfig;
    return config && typeof config.getScopeFilter === "function" ? config.getScopeFilter() : { squadId: getCurrentSquadId() };
  }

  function patrolStationType(node) {
    return node.entryType || node.nodeType || node.type || "toll_gate";
  }

  function patrolStationLine(node) {
    return String(node.lineCode || node.lineId || "").trim().toUpperCase();
  }

  function patrolStationNameKey(node) {
    return patrolStationType(node) === "toll_gate" ? normalizeStationKey(node.name) : String(node.name || "").trim();
  }

  /** 同一物理站点可在不同巡查模板中使用不同 nodeId，配置中的 stationId 优先。 */
  function getPatrolStationId(node, stations) {
    if (!node || !node.name) return "";
    if (node.stationId) return String(node.stationId).trim();
    var type = patrolStationType(node);
    var line = patrolStationLine(node);
    var key = patrolStationNameKey(node);
    var matches = (stations || []).filter(function (station) {
      return patrolStationType(station) === type && patrolStationNameKey(station) === key &&
        (!line || !patrolStationLine(station) || patrolStationLine(station) === line);
    });
    var exactNode = node.nodeId && matches.find(function (station) { return station.nodeId === node.nodeId; });
    if (exactNode) return exactNode.id;
    var exact = matches.find(function (station) { return line && patrolStationLine(station) === line; });
    if (exact) return exact.id;
    if (matches.length === 1) return matches[0].id;
    return JSON.stringify([type, line, key]);
  }

  /** 汇总当前作用域的配置站点和路线站点，保留同名异线路站点。 */
  function getPatrolStations(scopeArg) {
    var scope = getPatrolRunScope();
    if (scopeArg) {
      scope = { orgId: scopeArg.orgId || scope.orgId, projectId: scopeArg.projectId || scope.projectId,
        squadId: scopeArg.squadId || scope.squadId };
    }
    var project = App.ProjectConfig;
    var context = project?.getActiveProjectContext?.(undefined, scope.squadId);
    var config = context?.config || {};
    var squad = context?.activeSquad || {};
    var matchesScope = function (record) {
      return typeof project?.matchesScope === "function" ? project.matchesScope(record, scope) :
        (!record.squadId || record.squadId === scope.squadId);
    };
    var templates = loadTemplates().filter(matchesScope);
    var directions = getPatrolDirectionConfig(scope);
    if (matchesLegacyPatrolCorridor(directions)) {
      [1, -1].forEach(function (side) {
        if (!templates.some(function (template) {
          return patrolDirectionSide(directions, template.nodes?.[0]?.outDirection) === side;
        })) templates.push(buildExampleTemplate(side > 0 ? "gz_first" : "gx_first", scope.squadId));
      });
    }

    var stations = new Map();
    function add(node, configured) {
      if (!node || !node.name || !matchesScope(node)) return;
      var type = patrolStationType(node);
      if (type === "service_area" && config.featureFlags?.hasServiceArea === false) return;
      if (!["base", "toll_gate", "service_area"].includes(type)) return;
      var id = configured && (node.stationId || node.id);
      if (!id) id = getPatrolStationId(node, Array.from(stations.values()));
      if (id && !stations.has(id)) stations.set(id, Object.assign({}, node, { id: id, nodeType: type }));
    }
    [squad.stations, config.stations].forEach(function (list) {
      if (Array.isArray(list)) list.forEach(function (node) { add(node, true); });
    });
    templates.forEach(function (template) { (template.nodes || []).forEach(function (node) { add(node, false); }); });
    (App.CustomDB?.getTollGateRules?.(scope) || []).forEach(function (rule) {
      if (rule.squadId && rule.squadId === scope.squadId) add(rule, false);
    });
    return Array.from(stations.values());
  }

  function getSegmentDirectionOptions(scope) {
    var config = getPatrolDirectionConfig(scope);
    return [config.ascending, config.descending].map(function (dir) {
      return { code: dir.code || dir.label, label: dir.label || dir.code };
    });
  }

  /** 仅使用有配置桩号的同线路站点，避免从其他中队或旧默认线路补出虚假区间。 */
  function locatePatrolSegment(stake, direction, scope, catalog) {
    var config = getPatrolDirectionConfig(scope);
    var side = patrolDirectionSide(config, direction);
    if (!side) return null;
    var parse = App.CustomDB?.parsePatrolStakeM;
    var stakeM = parse?.(stake);
    if (stakeM == null) return null;
    var lines = new Set((config.ctx?.activeSquad?.segments || []).map(function (segment) {
      return String(segment.lineCode || "").trim().toUpperCase();
    }).filter(Boolean));
    var defaultLine = lines.size === 1 ? lines.values().next().value : "";
    var stations = (catalog || getPatrolStations(scope)).filter(function (station) {
      var explicit = station.directions || (station.direction && [station.direction]);
      var directions = Array.isArray(explicit) && explicit.length ? explicit :
        (station.nodeType === "service_area" && station.outDirection ? [station.outDirection] : []);
      if (directions.length && !directions.some(function (dir) {
        return patrolDirectionSide(config, dir) === (station.defaultUturn && !explicit ? -side : side) ||
          [config.both?.code, config.both?.label].concat(config.both?.aliases || []).some(function (alias) { return alias && dir === alias; });
      })) return false;
      return station.nodeType !== "base" || (parse?.(station.stakeM, true) ?? parse?.(station.stake)) != null;
    }).map(function (station) {
      return { id: station.id, name: station.name, lineCode: patrolStationLine(station) || defaultLine,
        stakeM: parse?.(station.stakeM, true) ?? parse?.(station.stake) };
    });
    return App.PatrolEngine?.locateSegmentByStake(stations, stakeM, side) || null;
  }

  function getPatrolStationSettings(station, scope) {
    var db = App.CustomDB;
    var saved = db?.getPatrolStationParams?.(station.id, scope);
    if (saved?.updatedAt) return saved;
    return {
      defaultDesc: typeof station.defaultDesc === "string" ? station.defaultDesc : "",
      serviceAreaDurationMin: db?.parseServiceAreaDuration(station.serviceAreaDurationMin) ?? null,
      overloadDurationMin: db?.parseServiceAreaDuration(station.overloadDurationMin) ?? null,
      tollActions: {
        enabled: station.tollActions?.enabled ?? null,
        order: Array.isArray(station.tollActions?.order) ? station.tollActions.order : null
      }
    };
  }

  function getPatrolEntryStationSettings(entry, run) {
    if (!entry?.name || !["base", "toll_gate", "service_area"].includes(patrolStationType(entry))) return null;
    var stations = getPatrolStations(run?.squadId ? run : undefined);
    var id = getPatrolStationId(entry, stations);
    return getPatrolStationSettings(stations.find(function (station) { return station.id === id; }) || { id: id },
      run?.squadId ? run : undefined);
  }

  /** 取当前趟次已触发的专项，并可附带下一站到达时会经过的专项。 */
  function getRunSegmentTasks(run, templates, nextEntry, routeConfig, logs) {
    if (!run) return [];
    var stored = new Map((run.segmentTaskProgress || []).map(function (task) { return [task.id, task]; }));
    var checkedIds = new Set((run.entries || []).filter(function (entry) {
      return entry.arrivedAt && !entry.skipped;
    }).map(function (entry) { return entry.entryId; }));
    var result = new Map();
    stored.forEach(function (task) {
      if (checkedIds.has(task.arrivalEntryId)) {
        result.set(task.id, Object.assign({}, task, { runId: run.id, reached: true }));
      }
    });
    if (run.status === "finished") return Array.from(result.values());

    var library = (App.CustomDB?.getSegmentTasks?.(run) || []).filter(function (task) { return task.enabled; });
    if (!library.length || !App.PatrolEngine?.matchSegmentTasks) return Array.from(result.values());
    var byId = new Map(library.map(function (task) { return [task.id, task]; }));
    var config = routeConfig || buildEngineRouteConfig(run, templates);
    var events = logs || buildEngineLogsFromRun(run, config, templates);
    var stations = getPatrolStations(run);
    var topologyNodes = config.nodes.filter(function (node) {
      return ["base", "toll_gate", "service_area"].includes(node.type);
    });
    var topology = Object.assign({}, config, { nodes: topologyNodes.map(function (node) {
      var raw = config._metaById[node.id]?.rawNode || Object.assign({}, node, config._baseMeta);
      return Object.assign({}, node, { stationId: getPatrolStationId(raw, stations) });
    }) });
    function include(matches, reached) {
      matches.forEach(function (hit) {
        if (result.has(hit.id)) return;
        var previous = stored.get(hit.id);
        result.set(hit.id, Object.assign({}, byId.get(hit.id), hit, {
          runId: run.id, reached: reached,
          note: previous?.note || "",
          timeRangeOpened: previous?.timeRangeOpened === true,
          times: previous?.times,
          lockedTimeSlots: previous?.lockedTimeSlots,
          completed: previous?.completed === true,
          updatedAt: previous?.updatedAt || 0
        }));
      });
    }
    var directions = getPatrolDirectionConfig(run);
    var matchingTasks = library.map(function (task) {
      var side = task.direction && patrolDirectionSide(directions, task.direction);
      var label = side === 1 ? directions.ascending.label : side === -1 ? directions.descending.label : task.direction;
      return Object.assign({}, task, { direction: label });
    });
    include(App.PatrolEngine.matchSegmentTasks(topology, events, matchingTasks), true);
    if (nextEntry && !nextEntry.arrivedAt && !nextEntry.skipped && !nextEntry.isTempStop) {
      var nodeId = resolveEngineStopId(nextEntry, config);
      if (nodeId) {
        var type = nextEntry.entryType === "base" && config.baseNodeId === nodeId ? "return_base" : "checkin";
        var preview = { type: type, nodeId: nodeId, entryId: nextEntry.entryId,
          dir: config._direction(getPatrolIncomingDirection(run, nextEntry)) };
        include(App.PatrolEngine.matchSegmentTasks(topology, events.concat(preview), matchingTasks), false);
      }
    }
    return Array.from(result.values());
  }

  function storeReachedSegmentTasks(run, templates, bundle) {
    var progress = new Map((run.segmentTaskProgress || []).map(function (task) { return [task.id, task]; }));
    getRunSegmentTasks(run, templates, null, bundle?.routeConfig, bundle?.logs).forEach(function (task) {
      var stored = progress.get(task.id);
      if (task.reached && stored?.arrivalEntryId !== task.arrivalEntryId) {
        progress.set(task.id, Object.assign({}, task, { updatedAt: Math.max(Date.now(), (stored?.updatedAt || 0) + 1) }));
      }
    });
    if (progress.size) run.segmentTaskProgress = Array.from(progress.values());
  }

  function segmentTaskTitle(task) {
    return task.title + (task.stake ? " · " + task.stake : "");
  }

  function segmentTaskLabel(task) {
    return segmentTaskTitle(task) + "（" + task.fromName + " → " + task.toName + "）";
  }

  function segmentTaskButton(text, className, action) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.className = className;
    button.addEventListener("click", action);
    return button;
  }

  /** 专项时间与趟次一起保存，沿用站点时间槽的跨日计算和手动锁。 */
  function appendSegmentTaskTimes(card, task, save, signal) {
    var panel = document.createElement("div");
    panel.className = "pr-slot-panel";
    var grid = document.createElement("div");
    grid.className = "pr-slot-grid";
    var tools = document.createElement("div");
    tools.className = "pr-slot-tools";
    var hint = document.createElement("span");
    hint.className = "pr-slot-warning";
    hint.setAttribute("aria-live", "polite");
    var slots = [{ key: "t1", label: "到达时间", offsetFromPrev: 0 },
      { key: "t2", label: "结束时间", offsetFromPrev: task.defaultDurationMin }];
    var tpl = { timeSlots: slots };
    var model = { times: Object.assign({}, task.times), lockedTimeSlots: Object.assign({}, task.lockedTimeSlots) };
    var fields = {};
    var active = "t1";

    function commit(key, iso) {
      if ((model.times[key] || "") === iso) return;
      var action = key === "t1" && !task.defaultDurationMin ? { timeSlots: slots.slice(0, 1) } : tpl;
      var next = applySlotTimeWithCascade(model, action, key, iso, true);
      var saved = save({ timeRangeOpened: true, times: next.times, lockedTimeSlots: next.lockedTimeSlots });
      if (!saved) return;
      model = next;
      slots.forEach(function (slot) {
        var field = fields[slot.key];
        if (document.activeElement !== field.input) field.input.value = slotHHMM(model.times[slot.key]);
        field.lock.hidden = !model.lockedTimeSlots[slot.key];
        field.date.textContent = slotDate(model.times[slot.key]);
      });
      hint.textContent = hasReversedTimeSlots(model, tpl) ? "时间顺序有倒置，请核对。" : "";
    }

    slots.forEach(function (slot) {
      var box = document.createElement("label");
      box.className = "pr-slot-chip";
      var label = document.createElement("span");
      label.className = "pr-slot-label";
      label.textContent = slot.label;
      var input = document.createElement("input");
      input.className = "pr-slot-value";
      input.value = slotHHMM(model.times[slot.key]);
      input.placeholder = "HH:mm";
      input.setAttribute("aria-label", slot.label);
      var lock = document.createElement("span");
      lock.className = "pr-slot-lock";
      lock.textContent = "锁";
      lock.hidden = !model.lockedTimeSlots[slot.key];
      var date = document.createElement("small");
      date.textContent = slotDate(model.times[slot.key]);
      var field = { input: input, lock: lock, date: date };
      fields[slot.key] = field;
      function baseDate() { return slotDate(model.times[slot.key]) || slotDate(model.times.t1) || slotDate(formatIsoWithOffset(Date.now())); }
      field.binding = App.NumericInputs.bindTimeField(input, {
        signal: signal, getBaseDate: baseDate, hintEl: hint,
        onChange: function (iso) { commit(slot.key, iso); },
        onCommit: function () {
          var text = input.value.trim();
          var value = App.NumericInputs.parseCompactTime(text);
          if (!text) commit(slot.key, "");
          else if (value && value !== slotHHMM(model.times[slot.key])) commit(slot.key, shiftSlotValue(value, 0, baseDate()));
        }
      });
      input.addEventListener("focus", function () { active = slot.key; });
      box.append(label, lock, input, date);
      grid.appendChild(box);
    });
    [["-5m", -5], ["-1m", -1], ["+1m", 1], ["+5m", 5], ["此刻", 0]].forEach(function (item) {
      tools.appendChild(segmentTaskButton(item[0], "btn btn-sm btn-outline pr-time-nudge-btn", function () {
        var binding = fields[active].binding;
        if (item[1]) binding.nudgeMinutes(item[1]);
        else binding.setNow();
      }));
    });
    panel.append(grid, tools, hint);
    card.appendChild(panel);
  }

  function openSegmentTaskEditor(tasks, onChanged) {
    var body = document.createElement("div");
    body.className = "section-stack";
    var flushers = [];
    var lifecycle = new AbortController();
    var changed = false;
    function flushAll() { flushers.forEach(function (flush) { flush(); }); }
    function flushWhenHidden() { if (document.visibilityState === "hidden") flushAll(); }
    tasks.forEach(function (task) {
      var card = document.createElement("div");
      card.className = "card section-stack";
      var title = document.createElement("strong");
      title.textContent = segmentTaskLabel(task);
      card.appendChild(title);
      if (task.defaultDesc) {
        var desc = document.createElement("div");
        desc.className = "text-muted";
        desc.textContent = task.defaultDesc;
        card.appendChild(desc);
      }
      var note = document.createElement("textarea");
      note.className = "form-control";
      note.rows = 2;
      note.maxLength = 240;
      note.placeholder = "简短备注（选填）";
      note.setAttribute("aria-label", task.title + "备注");
      var savedNote = task.note || "";
      note.value = savedNote;
      var composing = false;
      var timer;
      var error = document.createElement("small");
      error.setAttribute("role", "status");
      function save(fields) {
        var saved = App.CustomDB.savePatrolSegmentTaskResult(task.runId, task, fields);
        error.textContent = saved ? "" : "专项保存失败，请重试。";
        if (saved) {
          savedNote = saved.note;
          changed = true;
        }
        return saved;
      }
      function flush() {
        global.clearTimeout(timer);
        if (!composing && note.value.trim() !== savedNote) save({ note: note.value.trim() });
      }
      function schedule() {
        global.clearTimeout(timer);
        timer = global.setTimeout(flush, 800);
      }
      note.addEventListener("compositionstart", function () { composing = true; global.clearTimeout(timer); });
      note.addEventListener("compositionend", function () { composing = false; schedule(); });
      note.addEventListener("input", function (event) { if (!composing && !event.isComposing) schedule(); });
      note.addEventListener("focusout", flush);
      flushers.push(flush);
      if (App.NumericInputs?.bindTimeField) {
        if (task.enableTimeRange || task.timeRangeOpened) appendSegmentTaskTimes(card, task, save, lifecycle.signal);
        else {
          var addTimes = segmentTaskButton("录入时间", "btn btn-sm btn-outline", function () {
            if (!save({ timeRangeOpened: true })) return;
            addTimes.remove();
            appendSegmentTaskTimes(card, task, save, lifecycle.signal);
          });
          card.appendChild(addTimes);
        }
      }
      var completed = task.completed;
      var done = segmentTaskButton(completed ? "已完成" : "标记已完成", "btn btn-sm btn-outline", function () {
        if (composing) return;
        var saved = save({ completed: !completed, note: note.value.trim() });
        if (saved) {
          completed = saved.completed;
          done.textContent = completed ? "已完成" : "标记已完成";
          done.setAttribute("aria-pressed", String(completed));
        }
      });
      done.setAttribute("aria-pressed", String(completed));
      card.append(done, note, error);
      body.appendChild(card);
    });
    document.addEventListener("visibilitychange", flushWhenHidden);
    global.addEventListener("pagehide", flushAll);
    var close = App.UI.openModal({
      title: "区间专项工作",
      bodyEl: body,
      footerEl: segmentTaskButton("返回", "btn btn-outline", function () { close(); }),
      onClose: function () {
        document.removeEventListener("visibilitychange", flushWhenHidden);
        global.removeEventListener("pagehide", flushAll);
        flushAll();
        lifecycle.abort();
        if (changed) onChanged?.();
      }
    });
  }

  /** 有未完成项时拦截当前动作，补勾后由用户重新发起。 */
  function confirmSegmentTasks(tasks, onChanged) {
    var pending = tasks.filter(function (task) { return !task.completed; });
    if (!pending.length) return null;
    return new Promise(function (resolve) {
      var body = document.createElement("div");
      body.className = "section-stack";
      var list = document.createElement("ul");
      pending.forEach(function (task) {
        var row = document.createElement("li");
        row.textContent = segmentTaskLabel(task);
        list.appendChild(row);
      });
      body.appendChild(list);
      var footer = document.createDocumentFragment();
      var accepted = false;
      footer.append(
        segmentTaskButton("去补勾", "btn btn-outline", function () {
          close();
          openSegmentTaskEditor(pending, onChanged);
        }),
        segmentTaskButton("确认忽略并继续", "btn btn-primary", function () {
          accepted = true;
          close();
        })
      );
      var close = App.UI.openModal({
        title: "尚有 " + pending.length + " 项区间专项未完成",
        bodyEl: body,
        footerEl: footer,
        onClose: function () { resolve(accepted); }
      });
    });
  }

  function confirmShiftSegmentTasks(shift, onChanged) {
    var templates = loadTemplates();
    var tasks = selectShiftRuns(loadRuns(), shift).flatMap(function (run) {
      return getRunSegmentTasks(run, templates);
    });
    return confirmSegmentTasks(tasks, onChanged);
  }

  function getActivePatrolShiftContext() {
    var shiftStats = App.Modules && App.Modules["shift-stats"];
    return shiftStats && typeof shiftStats.getActivePatrolShiftContext === "function" ? shiftStats.getActivePatrolShiftContext() : null;
  }

  /**
   * 班次 ID 优先；旧记录仅在日期和班次匹配时进入候选，有接班时间时还须落在接班后。
   */
  function selectShiftRuns(runs, shift) {
    var shiftId = String(shift.shiftId || "").trim();
    var date = String(shift.shiftDate || "").slice(0, 10);
    var shiftKey = normalizePatrolShiftKey(shift.shiftType);
    var acceptedAt = parseTimeMs(shift.acceptedAt);
    var exact = shiftId ? runs.filter(function (run) { return run.shiftId === shiftId; }) : [];
    if (exact.length && !acceptedAt) return exact;
    var legacy = runs.filter(function (run) {
      if (run.shiftId || !date || !shiftKey) return false;
      if (String(run.shiftDate || run.startedAt || "").slice(0, 10) !== date) return false;
      if (normalizePatrolShiftKey(run.shiftType) !== shiftKey) return false;
      return !acceptedAt || parseTimeMs(run.startedAt) >= acceptedAt;
    });
    return exact.concat(legacy);
  }

  function comparePatrolRunStarts(a, b) {
    var aStart = parseTimeMs(a.startedAt) || Number(a.createdAt || a.updatedAt || 0);
    var bStart = parseTimeMs(b.startedAt) || Number(b.createdAt || b.updatedAt || 0);
    return aStart - bStart || a.id.localeCompare(b.id);
  }

  function saveNewPatrolRun(run) {
    if (App.CustomDB && typeof App.CustomDB.savePatrolRouteRun === "function" && App.CustomDB.savePatrolRouteRun(run)) return true;
    App.UI.showToast("巡查趟次保存失败，请重试", "error");
    return false;
  }

  /**
   * 统一获取当前 active 趟次（主页与弹窗共用唯一数据源，绝不各自维护分叉状态）。
   */
  function archiveActiveRunsForShift(shiftId, shiftContext) {
    var runs = loadRuns();
    var shift = shiftContext || { shiftId: shiftId };
    runs = selectShiftRuns(runs, shift);
    var nowIso = formatIsoWithOffset(Date.now());
    var sealed = [];
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      if (r.status !== "active") continue;
      storeReachedSegmentTasks(r);
      r.status = "finished";
      r.finishedAt = r.finishedAt || nowIso;
      r.updatedAt = Date.now();
      if (!App.CustomDB.savePatrolRouteRun(r)) {
        App.UI.showToast("巡查趟次归档保存失败，请重试", "error");
        return null;
      }
      sealed.push(r);
    }
    sharedSelectedRunId = "";
    sharedExpandedEntryId = "";
    sharedDotDetailKey = "";
    return sealed;
  }

  function startFreshRunForShift(shiftMeta) {
    var m = shiftMeta || {};
    var newShiftId = String(m.shiftId || ("sh_" + Date.now().toString(36)));
    var runs = loadRuns();
    var nowIso = formatIsoWithOffset(Date.now());
    // 若同一 shiftId 下已有进行中路线（续巡），保留不重置
    var existingSame = runs.find(function (r) { return r && !r.deleted && r.status === "active" && r.shiftId && String(r.shiftId) === newShiftId; });
    if (existingSame) {
      sharedSelectedRunId = existingSame.id;
      return m.departureKind ? setUnstartedRunDeparture(existingSame, m.departureKind) : existingSame;
    }
    var tpls = loadTemplates();
    var tpl = m.departureKind ? resolveDepartureTemplate(tpls, m.departureKind) : findOrBuildTemplateForShift(tpls);
    if (!tpl) return null;
    var fresh = createRunFromTemplate(tpl, Object.assign({}, m, { shiftId: newShiftId }));
    if (!saveNewPatrolRun(fresh)) return null;
    if (m.departureKind) selectDeparturePreset(m.departureKind);
    // 封存当前作用域残留的旧活跃趟次。
    runs.forEach(function (r) {
      if (!r || r.deleted || r.status !== "active") return;
      if (!r.shiftId || String(r.shiftId) !== newShiftId) {
        r.status = "finished";
        r.finishedAt = r.finishedAt || nowIso;
        r.updatedAt = Date.now();
        if (App.CustomDB && typeof App.CustomDB.savePatrolRouteRun === "function") {
          App.CustomDB.savePatrolRouteRun(r);
        }
      }
    });
    sharedSelectedRunId = fresh.id;
    sharedExpandedEntryId = (fresh.entries && fresh.entries[0] && fresh.entries[0].entryId) || "";
    sharedDotDetailKey = "";
    return fresh;
  }

  function hasPatrolCheckins(run) {
    return Boolean(run && Array.isArray(run.entries) && run.entries.some(function (entry) { return entry && entry.arrivedAt; }));
  }

  // 开巡前替换同一趟的路线数据，保留趟次 ID、时间及班次归属。
  function setUnstartedRunDeparture(run, kind) {
    if (hasPatrolCheckins(run)) {
      App.UI.showToast("本趟已开始巡查，请在站点卡片选择「掉头」切换方向", "info");
      return null;
    }
    var tpl = resolveDepartureTemplate(loadTemplates(), kind);
    if (!tpl) return null;
    if (run.templateId === tpl.id) return run;
    var planned = createRunFromTemplate(tpl, run);
    var updated = Object.assign({}, run, {
      templateId: planned.templateId,
      templateName: planned.templateName,
      headerRouteLines: planned.headerRouteLines,
      requiredStopKeys: planned.requiredStopKeys,
      entries: planned.entries,
      updatedAt: Date.now()
    });
    if (!saveNewPatrolRun(updated)) return null;
    selectDeparturePreset(kind);
    sharedSelectedRunId = updated.id;
    sharedExpandedEntryId = updated.entries.length ? updated.entries[0].entryId : "";
    sharedDotDetailKey = "";
    return updated;
  }

  function toggleUnstartedDeparture(shift) {
    if (!shift || (!shift.shiftId && !shift.shiftDate)) {
      App.UI.showToast("尚未生成本班巡查路线，请先完成接班", "info");
      return null;
    }
    var run = getActiveRun(selectShiftRuns(loadRuns(), shift));
    if (!run || run.status !== "active") {
      App.UI.showToast("当前没有进行中的巡查趟次", "info");
      return null;
    }
    var side = patrolDirectionSide(getPatrolDirectionConfig(run), getActivePatrolDirection(run));
    var kind = detectRouteKindFromName(run.templateName);
    return setUnstartedRunDeparture(run, (side === -1 || (!side && kind === "gx_first")) ? "gz_first" : "gx_first");
  }

  function getActiveRun(runsArg) {
    var runs = runsArg;
    if (!Array.isArray(runs)) {
      var shift = getActivePatrolShiftContext();
      runs = loadRuns();
      if (shift) runs = selectShiftRuns(runs, shift);
    }
    if (sharedSelectedRunId) {
      var found = runs.find(function (r) { return r.id === sharedSelectedRunId && r.status === "active"; });
      if (found) return found;
    }
    var ordered = runs.slice().sort(comparePatrolRunStarts).reverse();
    var active = ordered.find(function (r) { return r.status === "active"; });
    if (active) {
      sharedSelectedRunId = active.id;
      return active;
    }
    if (sharedSelectedRunId) {
      var sel = runs.find(function (r) { return r.id === sharedSelectedRunId; });
      if (sel) return sel;
    }
    return ordered[0] || null;
  }

  function getActiveRunBadge() {
    var run = getActiveRun();
    if (!run || run.status !== "active") return null;
    var entries = (Array.isArray(run.entries) ? run.entries : []).filter(function (e) { return e && !e.skipped; });
    var done = entries.filter(function (e) { return Boolean(e.arrivedAt); }).length;
    return { runId: run.id, label: "巡查中 " + done + "/" + entries.length };
  }

  function createRunFromTemplate(tpl, opts) {
    var o = opts || {};
    var scope = getPatrolRunScope();
    var nowIso = formatIsoWithOffset(Date.now());
    var rawNodes = Array.isArray(tpl && tpl.nodes) ? tpl.nodes : [];
    var seenStopKeys = new Set();
    var dedupedNodes = [];
    rawNodes.forEach(function (n, idx) {
      if (!n) return;
      var nt = n.nodeType || "toll_gate";
      if (nt !== "base" && !n.isManualExtra) {
        var sk = canonicalEngineStopId(n);
        if (sk && seenStopKeys.has(sk)) return;
        if (sk) seenStopKeys.add(sk);
      }
      dedupedNodes.push(Object.assign({}, n, { _srcIdx: idx }));
    });
    var baseCount = 0;
    var directionConfig = getPatrolDirectionConfig(scope);
    var entries = dedupedNodes.map(function (n, idx) {
      var nt = n.nodeType || "toll_gate";
      var side = patrolDirectionSide(directionConfig, n.outDirection);
      var bRole = "";
      if (nt === "base") {
        bRole = baseCount === 0 && n.defaultAction !== "return_standby" ? "start" : "end";
        baseCount += 1;
      }
      var saFlags = nt === "service_area" ? defaultServiceAreaFlags(n.name) : { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false };
      return {
        entryId: "e_" + Date.now().toString(36) + "_" + idx + "_" + Math.floor(Math.random() * 1000),
        nodeId: n.nodeId || "",
        stationId: n.stationId,
        lineCode: n.lineCode,
        origOrder: idx,
        entryType: nt,
        baseRole: bRole,
        name: n.name || "",
        stake: n.stake,
        stakeM: resolveEntryStakeM(n, true) ?? undefined,
        arrivedAt: "",
        leftAt: "",
        subLeftAt: "",
        direction: side === -1 ? directionConfig.descending.label :
          side === 1 ? directionConfig.ascending.label : dirToLabel(n.outDirection || "up"),
        didUturn: Boolean(n.defaultUturn),
        actionMode: n.defaultAction || (bRole === "end" ? "return_standby" : "pass"),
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
      shiftId: o.shiftId ? String(o.shiftId) : "",
      orgId: scope.orgId || "",
      projectId: scope.projectId || "",
      squadId: scope.squadId,
      templateId: tpl.id || "",
      templateName: cleanTemplateDisplayName(tpl.name || "巡查路线"),
      headerRouteLines: Array.isArray(tpl.headerRouteLines) ? tpl.headerRouteLines.slice() : [],
      shiftDate: o.shiftDate || nowIso.slice(0, 10),
      shiftType: o.shiftType || "",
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
      requiredStopKeys: buildRequiredStopKeys(dedupedNodes),
      entries: entries,
      handoverItems: [],
      equipment: {},
      updatedAt: Date.now(),
      deleted: false
    };
  }

  /**
   * 清理进行中趟次的重复待办节点：同趟内每个收费站与同侧服务区只需遍历一次，
   * 已打卡（arrivedAt && !skipped）后自动去除后续重复待办（不影响手工临时加站与已打卡记录）。
   */
  function pruneDuplicatePendingEntries(run) {
    if (!run || !Array.isArray(run.entries)) return false;
    var doneSet = new Set();
    var seenPendingSet = new Set();
    var changed = false;
    var next = [];
    run.entries.forEach(function (e) {
      if (!e) return;
      if (e.entryType === "base" || e.isTempStop || e.isManualExtra) {
        next.push(e);
        return;
      }
      var key = canonicalEngineStopId(e);
      if (e.arrivedAt && !e.skipped) {
        doneSet.add(key);
        next.push(e);
        return;
      }
      if (e.skipped) {
        next.push(e);
        return;
      }
      // 待办节点：若同趟已遍历过或前方已存在相同待办，去重移除
      if ((doneSet.has(key) && !isPatrolContinuation(e)) || seenPendingSet.has(key)) {
        changed = true;
        return;
      }
      seenPendingSet.add(key);
      next.push(e);
    });
    if (changed) run.entries = next;
    return changed;
  }

  function resolveDepartureTemplate(templates, kind) {
    var scope = getPatrolRunScope();
    var config = getPatrolDirectionConfig(scope);
    var side = kind === "gz_first" ? 1 : -1;
    var match = templates.find(function (template) {
      var first = template.nodes && template.nodes[0];
      return template.squadId === scope.squadId && first && patrolDirectionSide(config, first.outDirection) === side;
    });
    if (match) return match;
    if (!matchesLegacyPatrolCorridor(config)) {
      App.UI.showToast("当前中队尚未配置所选方向的巡查路线", "warning");
      return null;
    }
    var builtin = buildExampleTemplate(kind, scope.squadId);
    if (!App.CustomDB || typeof App.CustomDB.savePatrolRouteTemplate !== "function" ||
        !App.CustomDB.savePatrolRouteTemplate(builtin)) {
      App.UI.showToast("巡查路线模板保存失败，请重试", "error");
      return null;
    }
    return builtin;
  }

  function findOrBuildTemplateForShift(tpls) {
    var desiredKind = detectShiftRouteKind();
    if (desiredKind) {
      var hit = (tpls || []).find(function (t) { return detectRouteKindFromName(t.name) === desiredKind; });
      if (hit) return hit;
      var built = buildExampleTemplate(desiredKind);
      if (App.CustomDB && typeof App.CustomDB.savePatrolRouteTemplate === "function") {
        App.CustomDB.savePatrolRouteTemplate(built);
      }
      return built;
    }
    return (tpls && tpls[0]) || buildExampleTemplate("gz_first");
  }

  // ==================== 弹窗辅助（装备 / 插入 / 模板管理） ====================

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
      if (!prev) { App.UI.showToast("未找到上一班装备记录", "info"); return; }
      EQUIPMENT_FIELDS.forEach(function (f) {
        if (prev.equipment[f.key] !== undefined && inputs[f.key]) inputs[f.key].value = String(prev.equipment[f.key]);
      });
      App.UI.showToast("已手动复制上一班装备数值", "success");
    });
    body.appendChild(copyPrevBtn);

    var grid = document.createElement("div");
    grid.className = "pr-eq-grid";
    EQUIPMENT_FIELDS.forEach(function (f) {
      var inp = document.createElement("input");
      inp.type = "text"; inp.className = "form-control"; inp.placeholder = "选填";
      inp.value = eq[f.key] !== undefined ? String(eq[f.key]) : "";
      inputs[f.key] = inp;
      grid.appendChild(App.UI.createFormGroup(f.label, inp));
    });
    body.appendChild(grid);

    var saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "btn btn-primary btn-block"; saveBtn.textContent = "保存交班装备（允许留空）";
    var close = App.UI.openModal({ title: "交班装备附表（选填）", bodyEl: body, footerEl: saveBtn });
    saveBtn.addEventListener("click", function () {
      var nextEq = {};
      EQUIPMENT_FIELDS.forEach(function (f) {
        var v = inputs[f.key].value.trim();
        if (v) nextEq[f.key] = v;
      });
      run.equipment = nextEq; run.updatedAt = Date.now();
      App.CustomDB.savePatrolRouteRun(run);
      close();
      App.UI.showToast("已保存交班装备附表", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  function openInsertEntryModal(afterIdx, run, onInserted) {
    var db = App.CustomDB;
    var body = document.createElement("div");
    body.className = "section-stack";
    var typeSel = document.createElement("select"); typeSel.className = "form-control";
    [
      { k: "toll_gate", l: "临时下收费站（如大旺站拒超）" },
      { k: "service_area", l: "服务区" },
      { k: "special_check", l: "专项检查点（蕉园分离桥/北江特大桥/隧道广播）" },
      { k: "construction_check", l: "施工现场检查" },
      { k: "obstacle_acc", l: "路面障碍物 / 路产受损事故" },
      { k: "mobile_team", l: "机动班组补记" },
      { k: "custom", l: "自定义条目" }
    ].forEach(function (o) {
      var opt = document.createElement("option"); opt.value = o.k; opt.textContent = o.l;
      typeSel.appendChild(opt);
    });
    var nameIn = document.createElement("input");
    nameIn.type = "text"; nameIn.className = "form-control";
    nameIn.placeholder = "名称（如：大旺站 / 机动班组 / 蕉园分离桥）";
    typeSel.value = "toll_gate";
    var tempActionKey = "uturn";
    var stakeIn = db && db.createUturnStakeInput ? db.createUturnStakeInput() : document.createElement("input");
    var stakeGroup = App.UI.createFormGroup("掉头对应主线桩号（选填）", stakeIn);
    var stakeStatus = document.createElement("small");
    stakeStatus.setAttribute("aria-live", "polite");
    stakeGroup.appendChild(stakeStatus);
    var stakeComposing = false;
    var stakeEdited = false;
    function updateStakeStatus() {
      var raw = String(stakeIn.value || "").trim();
      paintTurnStakeStatus(stakeStatus, raw);
      stakeIn.setAttribute("aria-invalid", raw && readUturnStake(raw) === null ? "true" : "false");
    }
    stakeIn.addEventListener("compositionstart", function () { stakeComposing = true; });
    stakeIn.addEventListener("compositionend", function () {
      stakeComposing = false;
      stakeEdited = true;
      updateStakeStatus();
    });
    stakeIn.addEventListener("input", function (event) {
      stakeEdited = true;
      if (!stakeComposing && !event.isComposing) updateStakeStatus();
    });
    function isTurnAction() {
      return tempActionKey === "uturn" || tempActionKey === "assist_refuse_uturn";
    }
    function isStationType() {
      return typeSel.value === "toll_gate" || typeSel.value === "service_area";
    }
    var tollQuickWrap = document.createElement("div");
    tollQuickWrap.className = "section-stack";
    var stationChips = document.createElement("div");
    stationChips.className = "chip-scroll-x";
    var stationRules = db && typeof db.getTollGateRules === "function" ? db.getTollGateRules() : [];
    if (!stationRules.length) {
      stationRules = SQUAD3_CORRIDOR.filter(function (node) { return node.nodeType === "toll_gate"; });
    }
    stationRules.filter(function (rule) {
      return rule.nodeType === "toll_gate" || (rule.nodeType === "service_area" && rule.allowUturn);
    }).forEach(function (rule) {
      var sb = document.createElement("button");
      sb.type = "button"; sb.className = "quick-tag-btn"; sb.textContent = rule.name;
      if (rule.crossHighwayUturn || rule.nodeType === "service_area") {
        sb.appendChild(App.UI.createBadge(rule.crossHighwayUturn ? "跨高速" : "服务区", "neutral"));
      }
      sb.addEventListener("click", function () {
        nameIn.value = rule.name;
        typeSel.value = rule.nodeType;
        tempActionKey = rule.crossHighwayUturn || rule.nodeType === "service_area" ? "uturn" : tempActionKey;
        stakeEdited = false;
        stakeIn.value = rule.uturnStake || "";
        renderActionChips();
      });
      stationChips.appendChild(sb);
    });
    var actionChips = document.createElement("div");
    actionChips.className = "chip-scroll-x";
    function renderActionChips() {
      actionChips.textContent = "";
      tollQuickWrap.style.display = isStationType() ? "flex" : "none";
      var modes = [];
      if (typeSel.value === "toll_gate") modes = getAllowedTollGateModes(nameIn.value.trim(), run.shiftType, run);
      if (typeSel.value === "service_area") {
        modes = [{ key: "service_area", label: "服务区检查" }];
        if (allowsServiceAreaTurn({ name: nameIn.value.trim() }, run)) modes.push({ key: "uturn", label: "掉头" });
      }
      if (!modes.some(function (m) { return m.key === tempActionKey; })) {
        tempActionKey = modes.length ? modes[0].key : "";
      }
      stakeGroup.style.display = isStationType() && isTurnAction() ? "" : "none";
      updateStakeStatus();
      modes.forEach(function (m) {
        var ab = document.createElement("button");
        ab.type = "button";
        ab.className = "chip-btn" + (tempActionKey === m.key ? " is-active" : "");
        ab.textContent = m.label;
        ab.addEventListener("click", function () {
          tempActionKey = m.key;
          renderActionChips();
        });
        actionChips.appendChild(ab);
      });
    }
    nameIn.addEventListener("change", function () {
      if (!stakeEdited && isStationType()) stakeIn.value = getStationRuleSafe(nameIn.value.trim(), typeSel.value, run).uturnStake || "";
      renderActionChips();
    });
    renderActionChips();
    tollQuickWrap.appendChild(App.UI.createFormGroup("快捷选收费站 / 服务区", stationChips));
    tollQuickWrap.appendChild(App.UI.createFormGroup("本次下站动作", actionChips));

    var spSel = document.createElement("select"); spSel.className = "form-control";
    SPECIAL_CHECK_TEMPLATES.forEach(function (sp) {
      var opt = document.createElement("option"); opt.value = sp.key; opt.textContent = sp.label;
      spSel.appendChild(opt);
    });
    var spWrap = App.UI.createFormGroup("专项检查模板", spSel);
    spWrap.style.display = "none";
    typeSel.addEventListener("change", function () {
      spWrap.style.display = typeSel.value === "special_check" ? "block" : "none";
      tempActionKey = typeSel.value === "toll_gate" ? "uturn" : "service_area";
      renderActionChips();
    });
    body.appendChild(App.UI.createFormGroup("插入类型", typeSel));
    body.appendChild(tollQuickWrap);
    body.appendChild(spWrap);
    body.appendChild(App.UI.createFormGroup("节点名称", nameIn));
    body.appendChild(stakeGroup);

    // 自定义数据库 → 每班路线跟进工作词库（一键填入）
    var routineList = (App.CustomDB && typeof App.CustomDB.getList === "function")
      ? (App.CustomDB.getList("routeRoutineTasks") || [])
      : [];
    if (routineList.length > 0) {
      var chipWrap = document.createElement("div");
      chipWrap.className = "quick-tags-box";
      routineList.forEach(function (label) {
        var cBtn = document.createElement("button");
        cBtn.type = "button";
        cBtn.className = "quick-tag-btn";
        cBtn.textContent = label;
        cBtn.addEventListener("click", function () {
          nameIn.value = label;
          typeSel.value = /桥|隧道|控制区|广播/.test(label) ? "special_check" : (/拒超/.test(label) ? "toll_gate" : "custom");
          spWrap.style.display = typeSel.value === "special_check" ? "block" : "none";
          tollQuickWrap.style.display = typeSel.value === "toll_gate" ? "flex" : "none";
          tempActionKey = typeSel.value === "toll_gate" ? "uturn" : "pass";
          renderActionChips();
        });
        chipWrap.appendChild(cBtn);
      });
      body.appendChild(App.UI.createFormGroup("每班常用跟进工作（可在「设置 → 自定义数据库」维护）", chipWrap));
    }

    var okBtn = document.createElement("button");
    okBtn.type = "button"; okBtn.className = "btn btn-primary btn-block"; okBtn.textContent = "插入并重编序号";
    var close = App.UI.openModal({ title: "插入（在当前待办站前）", bodyEl: body, footerEl: okBtn });
    okBtn.addEventListener("click", function () {
      var t = typeSel.value;
      var tpl = "";
      var nm = nameIn.value.trim();
      var entryType = t;
      if (stakeComposing) return;
      var chosenAction = isStationType() ? tempActionKey : "custom";
      var isUturnAdd = isStationType() && isTurnAction();
      var rawStake = isUturnAdd ? String(stakeIn.value || "").trim() : "";
      if (rawStake && readUturnStake(rawStake) === null) {
        updateStakeStatus();
        App.UI.showToast("请输入有效的掉头主线桩号", "warning");
        stakeIn.focus();
        return;
      }
      if (t === "mobile_team") { tpl = EXTRA_TEMPLATES.mobile_team; if (!nm) nm = "机动班组"; }
      else if (t === "toll_gate") {
        if (!nm) nm = "大旺站";
        var foundMode = TOLL_GATE_MODES.find(function (m) { return m.key === chosenAction; }) || TOLL_GATE_MODES[1];
        tpl = foundMode.tpl;
      }
      else if (t === "service_area") {
        if (!nm) { App.UI.showToast("请选择或填写服务区名称", "warning"); return; }
        if (isUturnAdd && !allowsServiceAreaTurn({ name: nm }, run)) {
          App.UI.showToast("该服务区未配置允许掉头", "warning");
          return;
        }
        chosenAction = "service_area";
        tpl = SERVICE_AREA_TPL;
      }
      else if (t === "special_check") {
        var found = SPECIAL_CHECK_TEMPLATES.find(function (x) { return x.key === spSel.value; }) || SPECIAL_CHECK_TEMPLATES[0];
        tpl = found.tpl; if (!nm) nm = found.label;
      } else if (t === "construction_check") { tpl = EXTRA_TEMPLATES.construction_check; if (!nm) nm = "施工检查"; }
      else if (t === "obstacle_acc") { entryType = "obstacle"; tpl = EXTRA_TEMPLATES.obstacle; if (!nm) nm = "障碍物/事故"; }
      else { tpl = "{开始时间}{节点}"; if (!nm) nm = "补充记录"; }
      var baseDir = getActivePatrolDirection(run) || getPatrolDirectionConfig(run).ascending.label;
      var curDir = isUturnAdd ? getOppositePatrolDirection(run, baseDir) : baseDir;
      var newEntry = {
        entryId: "e_ins_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000),
        nodeId: "", entryType: entryType, name: nm,
        origOrder: Math.max(0, afterIdx - 0.5),
        isTempStop: isStationType(),
        uturnStake: rawStake ? db.normalizeUturnStake(rawStake) : "",
        arrivedAt: "", leftAt: "", subLeftAt: "", direction: curDir, didUturn: isUturnAdd,
        actionMode: chosenAction,
        serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
        skipped: false,
        note: renderNodeNoteTemplate(tpl, { name: nm, direction: curDir, newDirection: curDir }),
        geo: null, autoMatchedIssueIds: [], linkedIssueIds: [], linkedConstructionIds: [], excludedIds: []
      };
      var insertPos = Math.min(run.entries.length, Math.max(0, afterIdx));
      var updatedRun = Object.assign({}, run, { entries: run.entries.slice(), updatedAt: Date.now() });
      updatedRun.entries.splice(insertPos, 0, newEntry);
      // 若插入障碍物/清障/事故等非站点项，同步写入/关联 issues 记录并记录 afterNodeId
      if (t === "obstacle_acc") {
        try {
          var dIns = App.getData ? App.getData() : null;
          if (dIns && Array.isArray(dIns.issues)) {
            var nowIns = Date.now();
            var afterRef = run.entries[Math.max(0, afterIdx)];
            var issDesc = "[巡查记录] " + nm + (curDir ? ("（" + curDir + "）") : "");
            var newIssId = (App.Utils && typeof App.Utils.generateId === "function") ? App.Utils.generateId("issue") : ("issue_" + nowIns.toString(36));
            dIns.issues.unshift({
              id: newIssId,
              description: issDesc,
              stake: "",
              direction: curDir,
              sourceRunId: run.id,
              afterNodeId: (afterRef && afterRef.entryId) || "",
              source: "现场巡查",
              status: "跟进中",
              note: newEntry.note || "",
              autoTags: [nm.indexOf("事故") !== -1 ? "事故/清障" : "路面障碍物"],
              eventTypes: [nm.indexOf("事故") !== -1 ? "事故/清障" : "路面障碍物"],
              remindAt: "",
              imageIds: [],
              afterImageIds: [],
              shiftTeam: "",
              progressLogs: [{ id: "pl_" + nowIns.toString(36), time: formatCNTime(nowIns), text: "从巡查路线「插入」新增" }],
              closedAt: "",
              createdAt: nowIns,
              updatedAt: nowIns
            });
            newEntry.linkedIssueIds = [newIssId];
            if (typeof App.commitData === "function") App.commitData();
          }
        } catch (_) {}
      }
      if (!saveNewPatrolRun(updatedRun)) return;
      sharedExpandedEntryId = newEntry.entryId;
      close();
      if (typeof onInserted === "function") onInserted();
    });
  }

  /**
   * 按当前执勤班次自动记一条施工巡查记录，跨趟次复查沿用已关联的记录。
   * @returns {boolean|null} true 表示已记录，false 表示未能保存，null 表示无须新增
   */
  function recordConstructionCheckForDuty(site, times) {
    var shift = getActivePatrolShiftContext();
    var siteId = String(site && site.id || "");
    if (!shift || !siteId) return null;
    var config = App.ProjectConfig;
    if (config?.matchesScope && !config.matchesScope(site, getPatrolRunScope())) return null;
    var runs = selectShiftRuns(loadRuns(), shift);
    if (runs.some(function (run) {
      return (run.entries || []).some(function (entry) {
        return entry && !entry.skipped && entry.entryType === "construction_check"
          && (entry.linkedConstructionIds || []).some(function (id) { return String(id) === siteId; });
      });
    })) return null;

    var run = getActiveRun(runs);
    if (!run) {
      // 接班后尚无路线时仍能保存本次检查，留待用户选择正式巡查路线。
      run = createRunFromTemplate({ name: "施工巡查" }, shift);
      run.status = "finished";
      run.finishedAt = times.endAt;
    }
    var entries = run.entries || [];
    var afterIdx = times.afterEntryId ? entries.findIndex(function (entry) {
      return entry && entry.entryId === times.afterEntryId;
    }) : -1;
    if (afterIdx < 0) {
      for (var i = entries.length - 1; i >= 0; i--) {
        if (entries[i] && !entries[i].skipped && entries[i].arrivedAt) {
          afterIdx = i;
          break;
        }
      }
    }
    var dir = dirToLabel(site.direction || entries[afterIdx]?.direction || run.direction || "");
    var projName = String(site.content || site.title || site.project || site.name || "涉路施工").trim();
    var text = EXTRA_TEMPLATES.construction_check
      .replace("{开始时间}", formatCNTime(times.startAt))
      .replace("{结束时间}", formatCNTime(times.endAt))
      .replace("{方向}", dir)
      .replace("{桩号}", String(site.stake || ""))
      .replace("{施工单位}", String(site.unit || site.company || ""))
      .replace("{施工项目}", projName)
      .replace("{封闭车道}", String(site.closedLane || site.lanes || "施工车道"))
      .replace("{通行车道}", String(site.passableLane || "其余车道"));
    var newEntry = {
      entryId: "e_cs_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000),
      nodeId: "", entryType: "construction_check", name: (site.stake ? (site.stake + " ") : "") + projName.slice(0, 14),
      arrivedAt: times.startAt, leftAt: times.endAt, subLeftAt: "", direction: dir, didUturn: false,
      actionMode: "construction_check",
      serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
      skipped: false, note: text, geo: null,
      autoMatchedIssueIds: [], linkedIssueIds: [], linkedConstructionIds: [String(site.id)], excludedIds: []
    };
    var updatedEntries = entries.slice();
    updatedEntries.splice(afterIdx + 1, 0, newEntry);
    return Boolean(App.CustomDB.savePatrolRouteRun(Object.assign({}, run, {
      entries: updatedEntries,
      updatedAt: Date.now()
    })));
  }

  function insertIssueEntry(run, issue, afterIdx, onDone) {
    var nowIso = formatIsoWithOffset(Date.now());
    var dir = dirToLabel(issue.direction || (run.entries[afterIdx] && run.entries[afterIdx].direction) || "广州方向");
    var desc = String(issue.description || "道路事件").trim();
    var text = formatCNTime(nowIso) + "巡查至" + dir + (issue.stake || "") + "，" + desc + "。";
    var newEntry = {
      entryId: "e_iss_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1000),
      nodeId: "", entryType: "custom", name: (issue.stake ? (issue.stake + " ") : "") + "事件",
      arrivedAt: nowIso, leftAt: "", subLeftAt: "", direction: dir, didUturn: false,
      actionMode: "custom",
      serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
      skipped: false, note: text, geo: null,
      autoMatchedIssueIds: [], linkedIssueIds: [String(issue.id)], linkedConstructionIds: [], excludedIds: []
    };
    var pos = Math.min(run.entries.length, Math.max(0, afterIdx + 1));
    run.entries.splice(pos, 0, newEntry);
    run.updatedAt = Date.now();
    App.CustomDB.savePatrolRouteRun(run);
    App.Utils.copyText(text).then(function (ok) {
      App.UI.showToast(ok ? "已插入事件记录并复制" : "已插入事件记录", "success");
    });
    if (typeof onDone === "function") onDone();
  }

  // ==================== 统一紧凑手风琴时间线（主页与弹窗共用） ====================

  function autoSizeTextarea(ta) {
    try {
      ta.style.height = "auto";
      ta.style.height = Math.max(48, Math.min(180, ta.scrollHeight || 48)) + "px";
    } catch (_) {}
  }

  function repairPatrolRunEntries(run) {
    if (!run || run.status !== "active" || !Array.isArray(run.entries)) return false;
    return pruneDuplicatePendingEntries(run);
  }

  function repairActiveRunOnLoad(includeStandalone) {
    var shift = getActivePatrolShiftContext();
    if ((!shift && !includeStandalone) || !App.CustomDB ||
        (App.Storage && App.Storage.isMainDataProtected && App.Storage.isMainDataProtected())) return false;
    var runs = loadRuns();
    var run = getActiveRun(shift ? selectShiftRuns(runs, shift) : runs);
    if (!repairPatrolRunEntries(run)) return false;
    run.updatedAt = Date.now();
    return Boolean(App.CustomDB.savePatrolRouteRun(run));
  }

  var closeOpenPatrolMore = null;

  function bindPatrolMore(trigger, panel) {
    var cleanup;
    var observer;
    var viewport = global.visualViewport;
    function close(restoreFocus) {
      if (!cleanup) return;
      cleanup.abort();
      cleanup = null;
      observer.disconnect();
      panel.remove();
      trigger.setAttribute("aria-expanded", "false");
      closeOpenPatrolMore = null;
      if (restoreFocus && trigger.isConnected) trigger.focus();
    }
    function place() {
      if (!trigger.isConnected || !trigger.getClientRects().length) { close(); return; }
      var rect = trigger.getBoundingClientRect();
      var margin = 8;
      var left = (viewport ? viewport.offsetLeft : 0) + margin;
      var right = (viewport ? viewport.offsetLeft + viewport.width : document.documentElement.clientWidth) - margin;
      var top = (viewport ? viewport.offsetTop : 0) + margin;
      var bottom = (viewport ? viewport.offsetTop + viewport.height : document.documentElement.clientHeight) - margin;
      if (rect.bottom <= top || rect.top >= bottom) { close(); return; }
      panel.style.maxWidth = Math.max(0, right - left) + "px";
      var below = bottom - rect.bottom - 4;
      var above = rect.top - top - 4;
      var openAbove = below < panel.scrollHeight && above > below;
      panel.style.maxHeight = Math.max(0, openAbove ? above : below) + "px";
      var panelRect = panel.getBoundingClientRect();
      panel.style.left = Math.max(left, Math.min(rect.right - panelRect.width, right - panelRect.width)) + "px";
      panel.style.top = (openAbove ? rect.top - 4 - panelRect.height : rect.bottom + 4) + "px";
    }
    trigger.addEventListener("click", function () {
      if (cleanup) { close(true); return; }
      if (closeOpenPatrolMore) closeOpenPatrolMore();
      cleanup = new AbortController();
      var signal = cleanup.signal;
      observer = new MutationObserver(function () { if (!trigger.isConnected) close(); });
      document.body.appendChild(panel);
      observer.observe(document.body, { childList: true, subtree: true });
      trigger.setAttribute("aria-expanded", "true");
      closeOpenPatrolMore = close;
      document.addEventListener("click", function (event) {
        if (!panel.contains(event.target) && !trigger.contains(event.target)) close();
      }, { capture: true, signal: signal });
      document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close(true);
      }, { capture: true, signal: signal });
      global.addEventListener("scroll", place, { capture: true, passive: true, signal: signal });
      global.addEventListener("resize", place, { signal: signal });
      viewport?.addEventListener("scroll", place, { signal: signal });
      viewport?.addEventListener("resize", place, { signal: signal });
      place();
      if (cleanup) panel.firstElementChild?.focus({ preventScroll: true });
    });
    return close;
  }

  function renderAccordionTimeline(container, opts) {
    if (!container) return;
    var o = opts || {};
    var onChanged = typeof o.onChanged === "function" ? o.onChanged : null;
    var shift = o.shift || getActivePatrolShiftContext();
    var root = document.createElement("div");
    root.className = "pr-acc-root";
    var renderToken = 0;
    var closeMoreMenu;
    var nextFrame = typeof global.requestAnimationFrame === "function"
      ? global.requestAnimationFrame.bind(global)
      : function (callback) { global.setTimeout(callback, 16); };

    function rerender(moveSkipFocus) {
      var skipFocusTarget = null;
      var token = ++renderToken;
      var details = [];
      var cursor = 0;
      function fillDetailBatch() {
        if (token !== renderToken || !root.isConnected) return;
        var deadline = Date.now() + 7;
        var limit = cursor + 12;
        while (cursor < details.length && cursor < limit && Date.now() <= deadline) {
          try {
            details[cursor++]();
          } catch (error) {
            console.error("[巡查明细]", error);
          }
        }
        if (cursor < details.length) nextFrame(fillDetailBatch);
      }
      if (closeMoreMenu) closeMoreMenu();
      root.textContent = "";
      var runs = loadRuns();
      if (shift) runs = selectShiftRuns(runs, shift);
      var tpls = loadTemplates();
      var currentRun = getActiveRun(runs);
      var dAll = App.getData ? App.getData() : {};
      var constructionChecks = App.Modules?.["patrol-checks"];
      var project = App.ProjectConfig;
      var constructionScope = project?.getScopeFilter?.();
      var visibleSites = App.PiiGuard?.filterVisibleRecords(dAll.constructionSites) || dAll.constructionSites || [];
      var allSites = visibleSites.filter(function (s) {
        if (!s || s.deleted || (constructionScope && project.matchesScope && !project.matchesScope(s, constructionScope))) return false;
        if (constructionChecks?.isConstructionArchived) return !constructionChecks.isConstructionArchived(s);
        return s.status !== "已结束" && s.exitStatus !== "已撤场" && s.entryStatus !== "不进场";
      });
      var nowScopeMs = Date.now();
      var curShiftDate = (currentRun && currentRun.shiftDate) || formatIsoWithOffset(nowScopeMs).slice(0, 10);
      var visibleIssues = App.PiiGuard?.filterVisibleRecords(dAll.issues) || dAll.issues || [];
      var rawIssuesAll = visibleIssues.filter(function (ev) { return ev && !ev.deleted; });
      var scopedIssues = currentRun
        ? rawIssuesAll.filter(function (ev) { return isIssueInRunScope(ev, currentRun, nowScopeMs); })
        : rawIssuesAll.filter(function (ev) {
            var evDate = String(ev.date || ev.foundAt || "").slice(0, 10);
            if (!evDate && ev.createdAt) {
              var tMs = Number(ev.createdAt);
              if (isFinite(tMs) && tMs > 0) evDate = formatIsoWithOffset(tMs).slice(0, 10);
            }
            return !evDate || evDate === curShiftDate;
          });
      var openIssues = scopedIssues.filter(function (ev) { return !isIssueClosedStatus(ev.status); });

      var trackIssuesOn = false;
      var vms = App.Modules?.["vms-inspection"];
      var crewDraft = App.Modules?.["shift-stats"]?.getActiveDraft?.();
      var inspectionShift = shift?.shiftType || currentRun?.shiftType || "";
      var vmsPanel = vms?.createPatrolPanel?.({
        dateKey: shift?.shiftDate || curShiftDate,
        shiftKey: inspectionShift, daily: !inspectionShift,
        runId: currentRun?.id || "",
        crewName: crewDraft?.crewName || currentRun?.inspectors || "",
        nowHHMM: function () { return formatIsoWithOffset(Date.now()).slice(11, 16); }
      });
      if (!currentRun) {
        var startBtn = document.createElement("button");
        startBtn.type = "button"; startBtn.className = "btn btn-sm btn-primary pr-mini-btn"; startBtn.textContent = "开始巡查";
        startBtn.addEventListener("click", function () {
          var tpl = findOrBuildTemplateForShift(tpls);
          var run = createRunFromTemplate(tpl, shift);
          if (!saveNewPatrolRun(run)) return;
          sharedSelectedRunId = run.id;
          sharedExpandedEntryId = (run.entries[0] && run.entries[0].entryId) || "";
          if (onChanged) onChanged();
          rerender();
        });
      }

      var moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "btn btn-sm btn-ghost-subtle pr-more-menu";
      moreBtn.textContent = "更多 ▾";
      moreBtn.setAttribute("aria-expanded", "false");
      var morePanel = document.createElement("div");
      morePanel.className = "pr-more-panel is-portal";
      closeMoreMenu = bindPatrolMore(moreBtn, morePanel);
      function addMoreAction(label, fn) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "pr-more-item"; b.textContent = label;
        b.addEventListener("click", function () { closeMoreMenu(true); fn(); });
        morePanel.appendChild(b);
      }
      if (vmsPanel) addMoreAction("情报板打卡", vmsPanel.open);
      addMoreAction("修改班次信息", function () {
        var sm = App.Modules && App.Modules["shift-stats"];
        if (sm && typeof sm.openEditCurrentShift === "function") {
          sm.openEditCurrentShift();
        }
      });
      addMoreAction("开始新一趟（先选方向）", function () {
        openDirectionPickerModal(function (kind, customTpl) {
          var nextTpl = customTpl || (tpls.find(function (t) { return detectRouteKindFromName(t.name) === kind; }) || buildExampleTemplate(kind));
          var prp = App.Modules && App.Modules["patrol-route-planner"];
          if (!customTpl && prp && typeof prp.setActiveRouteByKind === "function") prp.setActiveRouteByKind(kind);
          var run = createRunFromTemplate(nextTpl, shift || currentRun);
          if (!saveNewPatrolRun(run)) return;
          sharedSelectedRunId = run.id;
          sharedExpandedEntryId = (run.entries[0] && run.entries[0].entryId) || "";
          if (onChanged) onChanged();
          rerender();
        }, tpls);
      });
      function afterSegmentCheck(action, nextEntry) {
        var fresh = loadRuns().find(function (run) { return run.id === currentRun.id; });
        if (!fresh || fresh.status !== "active") return;
        var decision = confirmSegmentTasks(getRunSegmentTasks(fresh, tpls, nextEntry), rerender);
        if (!decision) action();
        else decision.then(function (ok) { if (ok && token === renderToken) action(); });
      }

      if (currentRun) {
        addMoreAction("记当前站结束时间", function () {
          var list = Array.isArray(currentRun.entries) ? currentRun.entries : [];
          var targetE = (sharedExpandedEntryId && list.find(function (x) { return x && x.entryId === sharedExpandedEntryId; }))
            || list.slice().reverse().find(function (x) { return x && !x.skipped && x.arrivedAt; })
            || list.find(function (x) { return x && !x.skipped && !x.arrivedAt; });
          if (!targetE) {
            App.UI.showToast("当前暂无可记结束时间的站点", "info");
            return;
          }
          var nowIso = formatIsoWithOffset(Date.now());
          var endGuard = validateEndTimeGuard(targetE, nowIso);
          var doSetEnd = function () {
            if (!targetE.arrivedAt) setPatrolEntryTime(targetE, "t1", nowIso, currentRun);
            setPatrolEntryEnd(targetE, nowIso);
            var tDir = dirToLabel(targetE.direction || "广州方向");
            targetE.note = sanitizeNoteForDisplay(renderNodeNoteTemplate(targetE.note || "", Object.assign({}, targetE, { direction: tDir })));
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
            updateSquadLiveStatusFromEntry(currentRun, targetE, "passed", tDir);
            App.UI.showToast("已记录「" + (targetE.name || "当前站") + "」结束时间 " + formatCNTime(nowIso), "success");
            rerender();
          };
          if (!endGuard.ok && App.UI && typeof App.UI.confirmDialog === "function") {
            App.UI.confirmDialog("行程时序提醒", endGuard.message, { confirmText: "确认补录", cancelText: "取消" })
              .then(function (ok) { if (ok) doSetEnd(); });
            return;
          }
          doSetEnd();
        });
        addMoreAction("临时下收费站", function () {
          openInsertEntryModal(Math.max(0, (currentRun.entries || []).length - 1), currentRun, rerender);
        });
        addMoreAction("清理重复跳过节点", function () {
          var res = dedupeRedundantSkippedEntries(currentRun.entries);
          if (res.removedCount <= 0) {
            App.UI.showToast("当前趟次没有重复的跳过节点", "info");
            return;
          }
          App.UI.confirmDialog("清理重复跳过节点", "检测到 " + res.removedCount + " 个连续重复的跳过占位点，确认清理吗？（不影响已打卡记录）", { confirmText: "确认清理" }).then(function (ok) {
            if (!ok) return;
            currentRun.entries = res.entries;
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
            App.UI.showToast("已清理 " + res.removedCount + " 个重复跳过节点", "success");
            rerender();
          });
        });
        addMoreAction("复制整趟", function () {
          App.Utils.copyText(exportPatrolRunText(currentRun)).then(function (ok) {
            App.UI.showToast(ok ? "已复制整趟《巡查记录表》" : "复制失败", ok ? "success" : "warning");
          });
        });
        addMoreAction("复制整班合并", function () {
          var same = shift ? runs : selectShiftRuns(runs, currentRun);
          App.Utils.copyText(exportShiftReportText(same)).then(function (ok) {
            App.UI.showToast(ok ? "已复制整班合并记录" : "复制失败", ok ? "success" : "warning");
          });
        });
        if (currentRun.status === "active") {
          addMoreAction("现场交接结束本趟", function () {
            afterSegmentCheck(function () {
              App.UI.confirmDialog(
                "现场交接结束本趟？",
                "确认在事故/执勤现场直接交接并闭环结束本趟巡查吗？（无需返回中心站）",
                { confirmText: "确认现场结束" }
              ).then(function (ok) {
                if (!ok) return;
                if (handoverEndPatrolRun(currentRun, onChanged, rerender)) {
                  App.UI.showToast("已完成现场交接并结束本趟巡查", "success");
                }
              });
            });
          });
          addMoreAction("提前返站（应急出口）", function () {
            var engNow = deriveRunPatrolEngineState(currentRun, tpls).state;
            var missCount = engNow.skippedList ? engNow.skippedList.length : 0;
            App.UI.confirmDialog(
              "确认提前返站？",
              missCount > 0 ? ("当前仍有 " + missCount + " 处跳过站点待补查，确认因突发情况提前生成回站归队卡吗？") : "确认立即生成回站归队卡吗？",
              { confirmText: "确认提前返站" }
            ).then(function (ok) {
              if (!ok) return;
              var earlyBase = createEarlyReturnEntry(currentRun, tpls);
              var keptHist = (currentRun.entries || []).filter(function (x) { return x && (x.arrivedAt || x.skipped); });
              currentRun.entries = keptHist.concat([earlyBase]);
              currentRun.earlyReturnAuthorized = true;
              currentRun.earlyReturnAt = formatIsoWithOffset(Date.now());
              currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              sharedExpandedEntryId = earlyBase.entryId;
              rerender();
            });
          });
          addMoreAction("结束本趟", function () {
            afterSegmentCheck(function () {
              var engEnd = deriveRunPatrolEngineState(currentRun, tpls).state;
              var missNames = (engEnd.skippedList || []).map(function (item) { return item.name; });
              if (missNames.length > 0) {
                App.UI.confirmDialog(
                  "尚未完全补查，确认结束？",
                  "本趟尚有 " + missNames.length + " 处跳过站点未补查（" + missNames.join("、") + "），确认直接结束本趟巡查吗？",
                  { confirmText: "确认结束" }
                ).then(function (ok) {
                  if (!ok) return;
                  handoverEndPatrolRun(currentRun, onChanged, rerender);
                });
                return;
              }
              handoverEndPatrolRun(currentRun, onChanged, rerender);
            });
          });
        }
      }
      if (!o.inModal) {
        addMoreAction("路线管理 / 完整视图", openPatrolRouteModal);
      }
      function appendSummary(card, text) {
        var row = document.createElement("div");
        row.className = "patrol-dot-summary-row";
        var summary = document.createElement("div");
        summary.className = "patrol-dot-summary";
        summary.textContent = text;
        row.appendChild(summary);
        row.appendChild(moreBtn);
        card.appendChild(row);
      }

      // 班组当前进度条（与下方圆点轨 lastDoneStation 同源，超过 30 分钟弱化提示防误判，零经纬度）
      var liveRaw = App.CustomDB && typeof App.CustomDB.getSquadLiveStatus === "function"
        ? App.CustomDB.getSquadLiveStatus()
        : null;
      if (currentRun) {
        var preProg = computePatrolProgress(currentRun, [], {});
        if (preProg.lastDoneStation && preProg.lastDoneStation.arrivedAt) {
          var ldSt = preProg.lastDoneStation;
          var ldDir = dirToLabel(ldSt.direction || "");
          var baseMetaLive = resolveBaseStationMeta(currentRun, tpls);
          liveRaw = Object.assign({}, liveRaw || {}, {
            nodeName: ldSt.name || baseMetaLive.name,
            direction: ldDir,
            state: currentRun.status === "finished" ? "standby" : "passed",
            updatedAt: ldSt.arrivedAt
          });
        }
      }
      // 已移除重复的蓝色通栏状态条（pr-live-bar），最近打卡时间直接标注在进度条对应站点节点下方

      if (!currentRun) {
        var emptyCard = document.createElement("div");
        emptyCard.className = "patrol-dot-chain";
        appendSummary(emptyCard, "点击「开始巡查」自动匹配当前班次路线");
        emptyCard.appendChild(startBtn);
        root.appendChild(emptyCard);
        return;
      }

      // 班次路线不一致轻量提示
      var shiftKind = detectShiftRouteKind();
      var runKind = detectRouteKindFromName(currentRun.templateName);
      if (currentRun.status === "active" && shiftKind && runKind && shiftKind !== runKind) {
        var mismatch = document.createElement("div");
        mismatch.className = "pr-mismatch-bar";
        var mTxt = document.createElement("span");
        mTxt.textContent = "当前路线与班次路线不一致";
        var swBtn = document.createElement("button");
        swBtn.type = "button"; swBtn.className = "btn btn-sm btn-outline pr-mini-btn"; swBtn.textContent = "切换";
        swBtn.addEventListener("click", function () {
          var nextTpl = findOrBuildTemplateForShift(tpls);
          var nextRun = createRunFromTemplate(nextTpl, shift || currentRun);
          if (!saveNewPatrolRun(nextRun)) return;
          currentRun.status = "finished";
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
          sharedSelectedRunId = nextRun.id;
          sharedExpandedEntryId = (nextRun.entries[0] && nextRun.entries[0].entryId) || "";
          if (onChanged) onChanged();
          rerender();
        });
        mismatch.appendChild(mTxt); mismatch.appendChild(swBtn);
        root.appendChild(mismatch);
      }

      // 置顶监控接报提醒条（故障车 / 事故 / 障碍物，到场或清理后自动移除并记录数据）
      var pendingAlerts = loadPendingAlerts();
      if (App.PiiGuard) pendingAlerts = App.PiiGuard.filterVisibleRecords(pendingAlerts);
      if (pendingAlerts.length > 0) {
        pendingAlerts.forEach(function (al) {
          var bar = document.createElement("div");
          bar.style.cssText = "padding:8px 10px;border-radius:10px;border:1px solid rgba(245,158,11,0.55);background:rgba(245,158,11,0.14);display:flex;flex-direction:column;gap:6px;";
          var top = document.createElement("div");
          top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;";
          var lbl = document.createElement("strong");
          lbl.style.cssText = "font-size:12.5px;color:#fbbf24;";
          lbl.textContent = "置顶提醒 · " + [al.kind, al.direction, al.stake, al.plate].filter(Boolean).join(" ");
          var tm = document.createElement("span");
          tm.className = "text-muted"; tm.style.fontSize = "11px";
          tm.textContent = al.reportAt ? (formatCNTime(al.reportAt) + " 接报") : "";
          top.appendChild(lbl); top.appendChild(tm);
          var rawLine = document.createElement("div");
          rawLine.style.cssText = "font-size:12px;line-height:1.4;word-break:break-word;color:var(--text);";
          rawLine.textContent = al.raw || "";
          var opsBar = document.createElement("div");
          opsBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
          var copyAlBtn = document.createElement("button");
          copyAlBtn.type = "button"; copyAlBtn.className = "btn btn-sm btn-outline pr-mini-btn"; copyAlBtn.textContent = "复制发巡查";
          copyAlBtn.addEventListener("click", function () {
            var txt = (al.reportAt ? (formatCNTime(al.reportAt) + "接监控中心来电，") : "") + (al.direction || "") + (al.stake || "") + (al.plate ? (" " + al.plate) : "") + " " + (al.kind || "突发情况") + "，接报后立即前往现场处置。";
            App.Utils.copyText(txt).then(function (ok) {
              App.UI.showToast(ok ? "已复制，可粘贴进巡查 App" : "复制失败", ok ? "success" : "warning");
            });
          });
          var doneAlBtn = document.createElement("button");
          doneAlBtn.type = "button"; doneAlBtn.className = "btn btn-sm btn-primary pr-mini-btn"; doneAlBtn.textContent = "已到场/已清理";
          doneAlBtn.addEventListener("click", function () {
            var nowIso = formatIsoWithOffset(Date.now());
            var recTxt = (al.reportAt ? (formatCNTime(al.reportAt) + "接监控中心来电，") : "") +
              formatCNTime(nowIso) + "已到达" + (al.direction || "") + (al.stake || "") +
              (al.plate ? (" " + al.plate) : "") + "（" + (al.kind || "突发情况") + "）现场并处置完毕。";
            if (currentRun) {
              var insEntry = {
                entryId: "e_al_" + Date.now().toString(36),
                nodeId: "", origOrder: (currentRun.entries || []).length,
                entryType: "custom",
                name: [al.kind, al.stake].filter(Boolean).join(" "),
                arrivedAt: nowIso, leftAt: nowIso, subLeftAt: "",
                direction: al.direction || "广州方向", didUturn: false,
                actionMode: "custom",
                serviceAreaFlags: { hygieneScope: "", parkPrefix: "", lngConstructionEnclosed: false },
                skipped: false, note: recTxt,
                geo: null, autoMatchedIssueIds: [], linkedIssueIds: [], linkedConstructionIds: [], excludedIds: []
              };
              currentRun.entries.push(insEntry);
              currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              updateSquadLiveStatusFromEntry(currentRun, insEntry, "passed", insEntry.direction);
            }
            var ss = App.Modules && App.Modules["shift-stats"];
            if (ss && typeof ss.recordPatrolQuickAction === "function" && al.category && al.category !== "none") {
              try { ss.recordPatrolQuickAction({ category: al.category, qty: 1, label: al.kind }); } catch (_) {}
            }
            savePendingAlerts(loadPendingAlerts().filter(function (x) { return x && x.id !== al.id; }));
            App.Utils.copyText(recTxt).then(function (ok) {
              App.UI.showToast(ok ? "已移除提醒、记录数据并复制" : "已移除提醒并记录数据", "success");
            });
            if (onChanged) onChanged();
            rerender();
          });
          opsBar.appendChild(copyAlBtn);
          opsBar.appendChild(doneAlBtn);
          bar.appendChild(top);
          bar.appendChild(rawLine);
          bar.appendChild(opsBar);
          root.appendChild(bar);
        });
      }

      // 已移除重复的「出发方向：XX」整行（始发方向统一由顶卡方向胶囊展示，「掉头」按钮已迁至「进行中 | 闭环跟踪」行）

      // 3. 实时调用纯函数巡查引擎推导状态（纯内存计算，零写盘）
      var engineBundle = deriveRunPatrolEngineState(currentRun, tpls);
      var engineRouteConfig = engineBundle.routeConfig;
      var engineState = engineBundle.state;
      var isRunFinished = Boolean(engineState.isEnded || currentRun.status === "finished");

      var storedEntries = Array.isArray(currentRun.entries) ? currentRun.entries : [];
      var entries = storedEntries.slice();
      var hasStoredPending = entries.some(function (e) {
        return e && !e.skipped && !e.arrivedAt;
      });
      // 若存储中暂无待打卡项但引擎推导出 nextStop（如续巡补查或中心站归队兜底），仅在内存投影虚拟待办卡（零写盘）
      if (!isRunFinished && !hasStoredPending && engineState.nextStop) {
        var projected = createPendingEntryFromEngineStop(engineState.nextStop, currentRun, engineRouteConfig, tpls, []);
        if (projected) {
          projected.entryId = "e_veng_" + currentRun.id + "_" + engineState.nextStop.mode + "_" + engineState.nextStop.nodeId;
          projected._virtualEngineStop = true;
          entries.push(projected);
        }
      }

      function materializeVirtualEntryIfNeeded(targetRun, entryCandidate) {
        if (!targetRun || !Array.isArray(targetRun.entries) || !entryCandidate) return -1;
        var foundIdx = targetRun.entries.findIndex(function (item) {
          return item && item.entryId === entryCandidate.entryId;
        });
        if (foundIdx >= 0) return foundIdx;
        if (!entryCandidate._virtualEngineStop) return -1;
        var cloned = Object.assign({}, entryCandidate);
        delete cloned._virtualEngineStop;
        targetRun.entries.push(cloned);
        return targetRun.entries.length - 1;
      }

      var effDirs = computeEffectiveDirections(entries);
      var activeEntryIdx = entries.findIndex(function (e) { return e && !e.skipped && !e.arrivedAt; });
      var noPendingEntries = activeEntryIdx < 0;
      var segmentTasks = getRunSegmentTasks(currentRun, tpls, entries[activeEntryIdx], engineRouteConfig, engineBundle.logs);
      var tasksByArrivalId = new Map();
      segmentTasks.forEach(function (task) {
        if (!tasksByArrivalId.has(task.arrivalEntryId)) tasksByArrivalId.set(task.arrivalEntryId, []);
        tasksByArrivalId.get(task.arrivalEntryId).push(task);
      });
      if (noPendingEntries) activeEntryIdx = Math.max(0, entries.length - 1);
      var bounds = getSquadStakeBounds();

      var parsedStakes = indexPatrolStakes(allSites, new Map());
      var legAssign = assignConstructionsToLegs(entries, effDirs, allSites, parsedStakes);
      var issueAssign = trackIssuesOn
        ? assignConstructionsToLegs(entries, effDirs, openIssues, indexPatrolStakes(openIssues, parsedStakes))
        : { legMap: {}, unassigned: [] };

      // 4. 紧凑手风琴时间线：消费引擎状态，仅展开当前唯一待办卡
      var showAllMode = false;
      if (isRunFinished) {
        sharedExpandedEntryId = "";
        sharedEditingCheckedId = "";
      } else {
        var firstTodoAfterDyn = entries.find(function (e) { return e && !e.skipped && !e.arrivedAt; });
        var curExpEntry = entries.find(function (e) { return e && e.entryId === sharedExpandedEntryId; });
        var isExplicitEdit = Boolean(sharedEditingCheckedId && curExpEntry && curExpEntry.entryId === sharedEditingCheckedId);
        if (!isExplicitEdit && (!curExpEntry || curExpEntry.skipped || curExpEntry.arrivedAt)) {
          sharedExpandedEntryId = firstTodoAfterDyn ? firstTodoAfterDyn.entryId : "";
        }
      }

      // 4. 紧凑手风琴时间线（连续已完成/已跳过站压缩为 patrol-dot-chain 圆点串联轨）
      var visibleCutoffIdx = entries.length - 1;
      if (!showAllMode) {
        var firstPendingIdx = entries.findIndex(function (x) { return x && !x.skipped && !x.arrivedAt; });
        if (firstPendingIdx >= 0) visibleCutoffIdx = firstPendingIdx;
      }
      var dotRunEnd = 0;
      while (dotRunEnd < entries.length && entries[dotRunEnd] && (entries[dotRunEnd].arrivedAt || entries[dotRunEnd].skipped)) {
        dotRunEnd += 1;
      }
      var renderRunView = entries === storedEntries ? currentRun : Object.assign({}, currentRun, { entries: entries });
      var timelineItems = buildPatrolTimelineItems(renderRunView, allSites, scopedIssues);
      var patrolProg = computePatrolProgress(renderRunView, timelineItems, { legMap: legAssign.legMap });
      var useDotChain = entries.length > 0 || timelineItems.length > 0;
      var dotSeqMap = {};
      var seqCounterDot = 0;
      for (var ds = 0; ds < entries.length; ds++) {
        if (entries[ds] && isRealStationEntry(entries[ds]) && !entries[ds].skipped) {
          seqCounterDot += 1;
          dotSeqMap[ds] = seqCounterDot;
        }
      }
      function jumpToIssuesTab(issueId) {
        var issMod = App.Modules && App.Modules.issues;
        if (typeof App.switchTab === "function") App.switchTab("issues");
        if (issMod && typeof issMod.focusIssueCard === "function") {
          global.setTimeout(function () { issMod.focusIssueCard(issueId); }, 40);
        }
      }
      function advanceIssueStatus(ev, targetStatus) {
        var dRef = App.getData ? App.getData() : null;
        if (!dRef || !Array.isArray(dRef.issues) || !ev || !ev.id) return;
        var target = dRef.issues.find(function (x) { return x && x.id === ev.id; });
        if (!target) return;
        var doUpdate = function () {
          var nowU = Date.now();
          target.status = targetStatus;
          target.updatedAt = nowU;
          if (isIssueClosedStatus(targetStatus)) target.closedAt = nowU;
          if (!Array.isArray(target.progressLogs)) target.progressLogs = [];
          target.progressLogs.push({
            id: "pl_" + nowU.toString(36) + "_" + Math.floor(Math.random() * 1000),
            time: formatCNTime(nowU),
            text: "巡查闭环跟踪更新状态为「" + targetStatus + "」"
          });
          if (typeof App.commitData === "function") App.commitData();
          App.UI.showToast("已更新为「" + targetStatus + "」", "success");
          if (onChanged) onChanged();
          rerender();
        };
        if (isIssueClosedStatus(targetStatus) && App.UI && typeof App.UI.confirmDialog === "function") {
          App.UI.confirmDialog("确认办结", "确定将「" + String(ev.description || "该事件").slice(0, 40) + "」标记为「已闭环」吗？将同步更新事件跟踪台账。", { confirmText: "确认办结" })
            .then(function (ok) { if (ok) doUpdate(); });
          return;
        }
        doUpdate();
      }
      function makeEventDotBtn(item) {
        var isSelEv = sharedDotDetailKey === ("ev:" + item.sourceType + ":" + item.sourceId);
        var isOpenEv = item.state !== "done";
        var cls = "patrol-dot-btn is-ev-" + item.kind;
        if (isSelEv) cls += " is-selected";
        if (trackIssuesOn) {
          cls += isOpenEv ? " is-loop-highlight" : " is-loop-closed";
        }
        var b = document.createElement("button");
        b.type = "button";
        b.className = cls;
        b.setAttribute("data-ev-key", item.sourceType + ":" + item.sourceId);
        var meta = EVENT_DOT_META[item.kind] || EVENT_DOT_META.emergency;
        b.setAttribute("aria-label", meta.label + " " + (item.stakeText || "") + " " + (item.dir || "") + " " + (item.timeLabel || "") + " " + (item.label || ""));
        var c = document.createElement("span");
        c.className = "patrol-dot-circle";
        var lbl = document.createElement("span");
        lbl.className = "patrol-dot-lbl";
        lbl.textContent = item.short || meta.short;
        b.appendChild(c);
        b.appendChild(lbl);
        b.addEventListener("click", function () {
          var k = "ev:" + item.sourceType + ":" + item.sourceId;
          sharedDotDetailKey = sharedDotDetailKey === k ? "" : k;
          rerender();
        });
        return b;
      }
      var chainBox = document.createElement("div");
      chainBox.className = "patrol-dot-chain";
      var lastDone = patrolProg.lastDoneStation;
      var viaText = " · 途经 " + patrolProg.viaTotal + " 项";
      if (patrolProg.constructionCount > 0 || patrolProg.eventCount > 0) {
        viaText += "（施工 " + patrolProg.constructionCount + " · 事件 " + patrolProg.eventCount + "）";
      }
      var pendingTail = isRunFinished ? "" : " · 待办 " + patrolProg.pendingStations + " 站";
      appendSummary(chainBox, "已打卡 " + patrolProg.doneStations + " 站" + viaText +
        (lastDone ? " · 最近：" + formatCNTime(lastDone.arrivedAt) + " 过 " + (lastDone.name || "") +
          (lastDone.direction ? "（" + shortDirLabel(lastDone.direction) + "）" : "") : "") + pendingTail);
      root.appendChild(chainBox);
      var previousTasks = !isRunFinished && lastDone
        ? (tasksByArrivalId.get(lastDone.entryId) || []).filter(function (task) { return task.reached && !task.completed; }) : [];
      if (previousTasks.length) {
        var notice = segmentTaskButton("上一段尚有 " + previousTasks.length + " 项专项工作未完成",
          "btn btn-sm btn-outline pr-segment-task-warning", function () { openSegmentTaskEditor(previousTasks, rerender); });
        notice.setAttribute("aria-label", notice.textContent + "，查看并勾选");
        root.appendChild(notice);
      }
      if (useDotChain) {
        appendTurnStakeStatus(chainBox, lastDone);

        var track = document.createElement("div");
        track.className = "patrol-dot-track";
        var detailSlot = document.createElement("div");

        function renderDotDetail() {
          detailSlot.textContent = "";
          if (!sharedDotDetailKey) return;
          if (sharedDotDetailKey.indexOf("ev:") === 0) {
            var evKey = sharedDotDetailKey.slice(3);
            var hitEv = timelineItems.find(function (it) { return (it.sourceType + ":" + it.sourceId) === evKey; });
            if (!hitEv) return;
            var metaEv = EVENT_DOT_META[hitEv.kind] || EVENT_DOT_META.emergency;
            var evBox = document.createElement("div");
            evBox.className = "patrol-dot-detail";
            var ehD = document.createElement("div");
            ehD.className = "patrol-dot-detail-head";
            var etD = document.createElement("strong");
            etD.textContent = "[" + metaEv.label + "] " + [hitEv.timeLabel, hitEv.dir, hitEv.stakeText].filter(Boolean).join(" · ");
            var eClose = document.createElement("button");
            eClose.type = "button"; eClose.className = "btn btn-sm btn-ghost-subtle pr-mini-btn"; eClose.textContent = "收起";
            eClose.addEventListener("click", function () { sharedDotDetailKey = ""; rerender(); });
            ehD.appendChild(etD); ehD.appendChild(eClose);
            evBox.appendChild(ehD);
            var edTxt = document.createElement("div");
            edTxt.className = "text-muted";
            edTxt.style.cssText = "font-size:12px;line-height:1.45;word-break:break-word;";
            edTxt.textContent = (hitEv.label || metaEv.label) + (hitEv.statusText ? (" · 状态：" + hitEv.statusText) : "");
            evBox.appendChild(edTxt);
            var evOps = document.createElement("div");
            evOps.className = "pr-inline-ops";
            var cpEvBtn = document.createElement("button");
            cpEvBtn.type = "button"; cpEvBtn.className = "btn btn-sm btn-outline pr-mini-btn"; cpEvBtn.textContent = "复制本条";
            cpEvBtn.addEventListener("click", function () {
              var copyTxt = [hitEv.timeLabel, hitEv.dir, hitEv.stakeText, hitEv.label].filter(Boolean).join(" ");
              App.Utils.copyText(copyTxt).then(function (ok) {
                App.UI.showToast(ok ? "已复制事件摘要" : "复制失败", ok ? "success" : "warning");
              });
            });
            evOps.appendChild(cpEvBtn);
            if (hitEv.sourceType === "issue") {
              var goEvBtn = document.createElement("button");
              goEvBtn.type = "button"; goEvBtn.className = "btn btn-sm btn-primary pr-mini-btn"; goEvBtn.textContent = "去事件跟踪";
              goEvBtn.addEventListener("click", function () { jumpToIssuesTab(hitEv.sourceId); });
              evOps.appendChild(goEvBtn);
            }
            evBox.appendChild(evOps);
            detailSlot.appendChild(evBox);
            return;
          }
          if (sharedDotDetailKey.indexOf("entry:") === 0) {
            var targetId = sharedDotDetailKey.slice(6);
            var dIdx = entries.findIndex(function (x) { return x && x.entryId === targetId; });
            if (dIdx < 0) return;
            var de = entries[dIdx];
            var dDir = dirToLabel(de.direction || effDirs[dIdx] || "广州方向");
            var dBox = document.createElement("div");
            dBox.className = "patrol-dot-detail";
            var dh = document.createElement("div");
            dh.className = "patrol-dot-detail-head";
            var dt = document.createElement("strong");
            dt.textContent = (de.skipped ? "已跳过 " : ("（" + (dotSeqMap[dIdx] || "") + "）")) + (de.name || "节点") + " · " + (isRealUturnNode(de) ? ("掉头→" + shortDirLabel(dDir)) : shortDirLabel(dDir)) + (de.arrivedAt ? (" · " + formatCNTime(de.arrivedAt)) : "");
            var dClose = document.createElement("button");
            dClose.type = "button"; dClose.className = "btn btn-sm btn-ghost-subtle pr-mini-btn"; dClose.textContent = "收起";
            dClose.addEventListener("click", function () { sharedDotDetailKey = ""; rerender(); });
            dh.appendChild(dt); dh.appendChild(dClose);
            dBox.appendChild(dh);
            appendTurnStakeStatus(dBox, de);
            if (de.note) {
              var dn = document.createElement("div");
              dn.className = "patrol-dot-detail-note";
              dn.style.cssText = "font-size:12.5px;line-height:1.48;word-break:break-word;";
              var deFlags = de.entryType === "service_area" ? defaultServiceAreaFlags(de.name, de.serviceAreaFlags) : de.serviceAreaFlags;
              var rawInterpolated = renderNodeNoteTemplate(de.note, Object.assign({}, de, { direction: dDir, newDirection: dDir, serviceAreaFlags: deFlags }));
              dn.textContent = sanitizeNoteForDisplay(alignUturnNoteDirection(rawInterpolated, de, dDir));
              dBox.appendChild(dn);
            }
            var dOps = document.createElement("div");
            dOps.className = "pr-inline-ops";
            if (!de.leftAt && (de.entryType === "service_area" || de.entryType === "toll_gate" || de.entryType === "construction_check")) {
              var dotEndCopyBtn = document.createElement("button");
              dotEndCopyBtn.type = "button"; dotEndCopyBtn.className = "btn btn-sm btn-primary pr-mini-btn"; dotEndCopyBtn.textContent = "结束并复制";
              dotEndCopyBtn.addEventListener("click", function () {
                var endIso = formatIsoWithOffset(Date.now());
                var eg = validateEndTimeGuard(de, endIso);
                var doDotEnd = function () {
                  setPatrolEntryEnd(de, endIso);
                  de.note = sanitizeNoteForDisplay(renderNodeNoteTemplate(de.note || "", Object.assign({}, de, { direction: dDir })));
                  currentRun.updatedAt = Date.now();
                  App.CustomDB.savePatrolRouteRun(currentRun);
                  updateSquadLiveStatusFromEntry(currentRun, de, "passed", dDir);
                  App.Utils.copyText(de.note).then(function (ok) {
                    App.UI.showToast(ok ? "已记结束时间并复制" : "已记结束时间", "success");
                  });
                  rerender();
                };
                if (!eg.ok && App.UI && typeof App.UI.confirmDialog === "function") {
                  App.UI.confirmDialog("行程时序提醒", eg.message, { confirmText: "确认补录", cancelText: "取消（误点了）" })
                    .then(function (ok) { if (ok) doDotEnd(); });
                  return;
                }
                doDotEnd();
              });
              dOps.appendChild(dotEndCopyBtn);
            }
            var cpB = document.createElement("button");
            cpB.type = "button"; cpB.className = "btn btn-sm btn-outline pr-mini-btn"; cpB.textContent = "复制本条";
            cpB.addEventListener("click", function () {
              App.Utils.copyText(alignUturnNoteDirection(de.note || "", de, dDir)).then(function (ok) {
                App.UI.showToast(ok ? "已复制本条记录" : "复制失败", ok ? "success" : "warning");
              });
            });
            if (de.skipped) {
              var restB = document.createElement("button");
              restB.type = "button"; restB.className = "btn btn-sm btn-outline pr-mini-btn"; restB.textContent = "恢复";
              restB.addEventListener("click", function () {
                var restKey = normalizeStopKey(de, de.lineCode);
                de.skipped = false;
                delete de.confirmSkip;
                if (Array.isArray(currentRun.waivedSkipKeys) && restKey) {
                  var shortRest = restKey.slice(restKey.indexOf("|"));
                  currentRun.waivedSkipKeys = currentRun.waivedSkipKeys.filter(function (k) {
                    return k !== restKey && (!shortRest || String(k || "").slice(String(k || "").indexOf("|")) !== shortRest);
                  });
                }
                var deCid = (engineRouteConfig ? resolveEngineStopId(de, engineRouteConfig) : canonicalEngineStopId(de));
                currentRun.entries = currentRun.entries.filter(function (item) {
                  if (!item) return false;
                  if (item === de) return true;
                  if (!item.arrivedAt && !item.skipped && !item.isTempStop && deCid && (engineRouteConfig ? resolveEngineStopId(item, engineRouteConfig) : canonicalEngineStopId(item)) === deCid) {
                    return false;
                  }
                  return true;
                });
                sharedDotDetailKey = "";
                sharedExpandedEntryId = de.entryId;
                currentRun.updatedAt = Date.now();
                App.CustomDB.savePatrolRouteRun(currentRun);
                rerender();
              });
              dOps.appendChild(cpB); dOps.appendChild(restB);
            } else {
              var editB = document.createElement("button");
              editB.type = "button"; editB.className = "btn btn-sm btn-outline pr-mini-btn"; editB.textContent = "修改";
              editB.addEventListener("click", function () {
                sharedDotDetailKey = "";
                sharedEditingCheckedId = de.entryId;
                sharedExpandedEntryId = de.entryId;
                rerender();
              });
              var undoB = document.createElement("button");
              undoB.type = "button"; undoB.className = "btn btn-sm btn-danger-outline pr-mini-btn"; undoB.textContent = "撤销";
              undoB.addEventListener("click", function () {
                // 保留撤回前时间草稿供直接修改，回退已打卡状态并锁定当前节点编辑卡片（不跳去下一站）
                if (de.arrivedAt) {
                  var bjU = new Date(parseTimeMs(de.arrivedAt) + 8 * 3600 * 1000);
                  var hhmmU = String(bjU.getUTCHours()).padStart(2, "0") + ":" + String(bjU.getUTCMinutes()).padStart(2, "0");
                  de.pinnedArrivedHHMM = hhmmU;
                  sharedTimeDirtyMap[de.entryId] = true;
                  sharedTimeDraftMap[de.entryId] = hhmmU;
                }
                de.arrivedAt = "";
                de.leftAt = "";
                de.subLeftAt = "";
                delete de.times;
                delete de.lockedTimeSlots;
                if (currentRun.status === "finished") {
                  currentRun.status = "active";
                  currentRun.finishedAt = "";
                  delete currentRun.handoverEnded;
                  delete currentRun.endReason;
                }
                currentRun.entries = currentRun.entries.filter(function (item, itemIdx) {
                  if (!item) return false;
                  if (itemIdx <= dIdx) return true;
                  return Boolean(item.arrivedAt || item.skipped || item.isTempStop || item.isManualExtra);
                });
                sharedDotDetailKey = "";
                sharedEditingCheckedId = "";
                sharedExpandedEntryId = de.entryId;
                var prevValid = currentRun.entries.slice(0, dIdx).reverse().find(function (x) { return x && !x.skipped && x.arrivedAt; });
                if (prevValid) {
                  updateSquadLiveStatusFromEntry(currentRun, prevValid, "passed", prevValid.direction);
                }
                currentRun.updatedAt = Date.now();
                App.CustomDB.savePatrolRouteRun(currentRun);
                App.UI.showToast("已撤销打卡，请直接在当前卡片修改后重新打卡", "info");
                rerender();
              });
              dOps.appendChild(cpB); dOps.appendChild(editB); dOps.appendChild(undoB);
            }
            dBox.appendChild(dOps);
            detailSlot.appendChild(dBox);
          } else if (sharedDotDetailKey.indexOf("cons:") === 0) {
            var legIdx = Number(sharedDotDetailKey.slice(5));
            var cList = legAssign.legMap[legIdx] || [];
            if (cList.length === 0) return;
            var wrapC = document.createElement("div");
            wrapC.className = "patrol-dot-detail";
            var ch = document.createElement("div");
            ch.className = "patrol-dot-detail-head";
            var ct = document.createElement("strong");
            ct.textContent = "站间施工（" + cList.length + " 处）";
            var cClose = document.createElement("button");
            cClose.type = "button"; cClose.className = "btn btn-sm btn-ghost-subtle pr-mini-btn"; cClose.textContent = "收起";
            cClose.addEventListener("click", function () { sharedDotDetailKey = ""; rerender(); });
            ch.appendChild(ct); ch.appendChild(cClose);
            wrapC.appendChild(ch);
            cList.forEach(function (cs) {
              var mini = document.createElement("div");
              mini.className = "pr-leg-cons-card";
              var mh = document.createElement("div"); mh.className = "pr-leg-cons-head";
              var ml = document.createElement("div"); ml.className = "badge-row";
              if (cs.stake) ml.appendChild(App.UI.createBadge(cs.stake, "primary"));
              var mTitle = document.createElement("strong"); mTitle.className = "pr-leg-cons-title";
              mTitle.textContent = String(cs.content || cs.title || cs.project || cs.name || "涉路施工");
              ml.appendChild(mTitle);
              mh.appendChild(ml);
              mh.appendChild(App.UI.createBadge(cs.stage || cs.status || "在施", cs.status === "待整改" ? "danger" : "info"));
              mini.appendChild(mh);
              wrapC.appendChild(mini);
            });
            detailSlot.appendChild(wrapC);
          }
        }

        // 方案 A：全量渲染真实站点（绿实心=已完成，亮蓝虚环=下一站，暗灰空心○=待到站，灰虚环=跳过）+ 连线表达进度
        var visibleEvItems = (trackIssuesOn && sharedLoopOnlyOpen)
          ? timelineItems.filter(function (it) { return it.state !== "done"; })
          : timelineItems.slice();
        var evAfterMap = {};
        var trailingEvItems = [];
        var entryIndexById = new Map();
        entries.forEach(function (entry, index) {
          if (entry && !entryIndexById.has(entry.entryId)) entryIndexById.set(entry.entryId, index);
        });
        visibleEvItems.forEach(function (it) {
          var targetEntryIdx = it.afterNodeId && entryIndexById.get(it.afterNodeId);
          if (typeof targetEntryIdx === "number") {
            if (!evAfterMap[targetEntryIdx]) evAfterMap[targetEntryIdx] = [];
            evAfterMap[targetEntryIdx].push(it);
          } else {
            trailingEvItems.push(it);
          }
        });
        var renderAnchorIdx = patrolProg.lastDoneIdx >= 0 ? patrolProg.lastDoneIdx : -1;
        var hasRenderedStation = false;
        for (var di = 0; di < entries.length; di++) {
          (function (ci) {
            var ce = entries[ci];
            if (!ce || !isRealStationEntry(ce)) return;
            var ceCid = (engineRouteConfig ? resolveEngineStopId(ce, engineRouteConfig) : canonicalEngineStopId(ce));
            var ceNodeState = ceCid && engineState && engineState.nodeStates ? engineState.nodeStates[ceCid] : null;
            // 若某跳过节点已在后续 resume_skip 阶段完成补查打卡，圆点轨由已完成圆点表达，不再重复渲染旧跳过虚环
            if (ce.skipped && ceNodeState && ceNodeState.status === "checked") return;
            var isDoneCe = Boolean(!ce.skipped && ce.arrivedAt);
            var isNextCe = ci === patrolProg.nextPendingIdx;
            var isPendingCe = !ce.skipped && !ce.arrivedAt && !isNextCe;
            if (hasRenderedStation) {
              if (legAssign.legMap[ci] && legAssign.legMap[ci].length > 0) {
                var cHits = legAssign.legMap[ci];
                var hasRect = cHits.some(function (cs) { return cs && cs.status === "待整改"; });
                var pill = document.createElement("button");
                pill.type = "button";
                pill.className = "patrol-dot-cons-pill" + (trackIssuesOn && hasRect ? " is-loop-highlight" : "");
                pill.textContent = "施工·" + cHits.length;
                if (hasRect) {
                  var rDot = document.createElement("span");
                  rDot.className = "shift-dual-dot";
                  pill.appendChild(rDot);
                }
                pill.addEventListener("click", function () {
                  var k = "cons:" + ci;
                  sharedDotDetailKey = sharedDotDetailKey === k ? "" : k;
                  rerender();
                });
                track.appendChild(pill);
              } else {
                var lnk = document.createElement("span");
                var prevSkipped = ci > 0 && entries[ci - 1] && entries[ci - 1].skipped;
                var isActiveLeg = isNextCe && patrolProg.lastDoneIdx >= 0;
                var lnkCls = "patrol-dot-link";
                if (ce.skipped || prevSkipped) lnkCls += " is-skipped-link";
                else if (isActiveLeg) lnkCls += " is-active-leg";
                else if (!isDoneCe) lnkCls += " is-pending-link";
                lnk.className = lnkCls;
                lnk.setAttribute("aria-hidden", "true");
                track.appendChild(lnk);
              }
            }
            (tasksByArrivalId.get(ce.entryId) || []).forEach(function (task) {
              var chip = document.createElement("span");
              chip.className = "pr-segment-task-chip";
              var pill = segmentTaskButton((task.completed ? "✓ " : "") + segmentTaskTitle(task),
                "patrol-dot-cons-pill pr-segment-task-pill", function () { openSegmentTaskEditor([task], rerender); });
              pill.setAttribute("aria-label", "区间专项工作：" + segmentTaskLabel(task) + (task.completed ? "，已完成" : ""));
              chip.appendChild(pill);
              if (!task.completed) {
                var done = segmentTaskButton("完成", "btn btn-sm btn-outline pr-segment-task-done", function () {
                  if (App.CustomDB.savePatrolSegmentTaskResult(task.runId, task, { completed: true })) rerender();
                  else App.UI.showToast("专项保存失败，请重试", "error");
                });
                done.setAttribute("aria-label", "标记已完成：" + task.title);
                chip.appendChild(done);
              }
              track.appendChild(chip);
            });
            hasRenderedStation = true;
            var dBtn = document.createElement("button");
            dBtn.type = "button";
            var isSel = sharedDotDetailKey === ("entry:" + ce.entryId);
            var isUt = isRealUturnNode(ce);
            var isJustPopped = Boolean(lastJustCheckedEntryId && ce.entryId === lastJustCheckedEntryId);
            if (isJustPopped) lastJustCheckedEntryId = "";
            dBtn.className = "patrol-dot-btn" +
              (ce.skipped ? " is-skipped" : "") +
              (isNextCe ? " is-next-pending" : (isPendingCe ? " is-pending" : "")) +
              (isUt ? " is-uturn" : "") +
              (isJustPopped ? " is-dot-pop-in" : "") +
              (isSel ? " is-selected" : "");
            var cDir = dirToLabel(ce.direction || effDirs[ci] || "广州方向");
            var stLabel = ce.skipped ? "已跳过" : (isDoneCe ? "已完成" : (isNextCe ? "下一站" : "待到站"));
            dBtn.setAttribute("aria-label", (ce.skipped ? "跳过 " : ("（" + (dotSeqMap[ci] || "") + "）")) + (ce.name || "节点") + " " + stLabel + (ce.arrivedAt ? (" " + formatCNTime(ce.arrivedAt)) : "") + " " + shortDirLabel(cDir));
            var dotCircle = document.createElement("span");
            dotCircle.className = "patrol-dot-circle";
            var dotLbl = document.createElement("span");
            dotLbl.className = "patrol-dot-lbl";
            dotLbl.textContent = getShortStationLabel(ce.name);
            dBtn.appendChild(dotCircle);
            dBtn.appendChild(dotLbl);
            if (ci === patrolProg.lastDoneIdx && ce.arrivedAt) {
              var bjDotT = new Date(parseTimeMs(ce.arrivedAt) + 8 * 3600 * 1000);
              var dotTime = document.createElement("span");
              dotTime.className = "patrol-dot-time";
              dotTime.textContent = String(bjDotT.getUTCHours()).padStart(2, "0") + ":" + String(bjDotT.getUTCMinutes()).padStart(2, "0");
              dBtn.appendChild(dotTime);
            }
            dBtn.addEventListener("click", function () {
              if (isDoneCe || ce.skipped) {
                var k = "entry:" + ce.entryId;
                sharedDotDetailKey = sharedDotDetailKey === k ? "" : k;
              } else {
                sharedDotDetailKey = "";
                sharedExpandedEntryId = ce.entryId;
              }
              rerender();
            });
            track.appendChild(dBtn);
            if (evAfterMap[ci] && evAfterMap[ci].length > 0) {
              evAfterMap[ci].forEach(function (evIt) {
                var lnkEv = document.createElement("span");
                lnkEv.className = "patrol-dot-link";
                lnkEv.setAttribute("aria-hidden", "true");
                track.appendChild(lnkEv);
                track.appendChild(makeEventDotBtn(evIt));
              });
            }
            if (ci === renderAnchorIdx && trailingEvItems.length > 0) {
              trailingEvItems.forEach(function (evIt) {
                var lnkTr = document.createElement("span");
                lnkTr.className = "patrol-dot-link is-active-leg";
                lnkTr.setAttribute("aria-hidden", "true");
                track.appendChild(lnkTr);
                track.appendChild(makeEventDotBtn(evIt));
              });
            }
          })(di);
        }
        if (renderAnchorIdx < 0 && trailingEvItems.length > 0) {
          trailingEvItems.forEach(function (evIt) {
            if (hasRenderedStation) {
              var lnkTr2 = document.createElement("span");
              lnkTr2.className = "patrol-dot-link is-pending-link";
              lnkTr2.setAttribute("aria-hidden", "true");
              track.appendChild(lnkTr2);
            }
            track.appendChild(makeEventDotBtn(evIt));
          });
        }
        chainBox.appendChild(track);
        if (sharedDotDetailKey) details.push(renderDotDetail);
        chainBox.appendChild(detailSlot);
      }

      // 闭环跟踪联动面板（单数据源直连 issues）
      if (trackIssuesOn) {
        var loopPanel = document.createElement("div");
        loopPanel.className = "pr-closed-loop-panel";
        var loopHead = document.createElement("div");
        loopHead.className = "pr-loop-head";
        var loopTitle = document.createElement("strong");
        loopTitle.textContent = "闭环跟踪清单（" + openIssues.length + "）";
        var onlyOpenBtn = document.createElement("button");
        onlyOpenBtn.type = "button";
        onlyOpenBtn.className = "btn btn-sm " + (sharedLoopOnlyOpen ? "btn-primary" : "btn-outline") + " pr-mini-btn";
        onlyOpenBtn.textContent = sharedLoopOnlyOpen ? "仅看未闭环：开" : "仅看未闭环";
        onlyOpenBtn.addEventListener("click", function () {
          sharedLoopOnlyOpen = !sharedLoopOnlyOpen;
          rerender();
        });
        loopHead.appendChild(loopTitle);
        loopHead.appendChild(onlyOpenBtn);
        loopPanel.appendChild(loopHead);

        if (openIssues.length === 0) {
          var emptyLoop = document.createElement("div");
          emptyLoop.className = "text-muted";
          emptyLoop.style.cssText = "font-size:12px;padding:4px 2px;";
          emptyLoop.textContent = "本趟暂无未闭环事件";
          loopPanel.appendChild(emptyLoop);
        } else {
          openIssues.forEach(function (ev) {
            var kindEv = classifyIssueEventKind(ev);
            var metaL = EVENT_DOT_META[kindEv] || EVENT_DOT_META.emergency;
            var cardL = document.createElement("div");
            cardL.className = "pr-loop-card";
            cardL.setAttribute("data-loop-issue-id", ev.id);

            var topL = document.createElement("div");
            topL.className = "pr-loop-card-top";
            var leftL = document.createElement("div");
            leftL.className = "badge-row";
            var tagL = document.createElement("span");
            tagL.className = "pr-loop-kind is-ev-" + kindEv;
            tagL.textContent = metaL.short + " · " + metaL.label;
            leftL.appendChild(tagL);
            if (ev.stake || ev.direction) {
              leftL.appendChild(App.UI.createBadge([shortDirLabel(ev.direction || ""), ev.stake || ""].filter(Boolean).join(" "), "neutral"));
            }
            var tStr = ev.foundAt ? formatCNTime(ev.foundAt) : (ev.createdAt ? formatCNTime(ev.createdAt) : "");
            if (tStr) {
              var tmL = document.createElement("span");
              tmL.className = "text-muted";
              tmL.style.fontSize = "11px";
              tmL.textContent = tStr;
              leftL.appendChild(tmL);
            }
            topL.appendChild(leftL);
            topL.appendChild(App.UI.createBadge(ev.status || "待处理", ev.status === "待处理" ? "danger" : "warning"));
            cardL.appendChild(topL);

            var descL = document.createElement("div");
            descL.className = "pr-loop-desc";
            descL.textContent = String(ev.description || metaL.label).slice(0, 96);
            cardL.appendChild(descL);

            var opsL = document.createElement("div");
            opsL.className = "pr-inline-ops";
            var locBtn = document.createElement("button");
            locBtn.type = "button"; locBtn.className = "btn btn-sm btn-outline pr-mini-btn"; locBtn.textContent = "定位";
            locBtn.addEventListener("click", function () {
              sharedDotDetailKey = "ev:issue:" + ev.id;
              rerender();
              if (global.requestAnimationFrame) {
                global.requestAnimationFrame(function () {
                  var dotEl = root.querySelector('[data-ev-key="issue:' + ev.id + '"]');
                  if (dotEl && typeof dotEl.scrollIntoView === "function") {
                    dotEl.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
                  }
                });
              }
            });
            opsL.appendChild(locBtn);

            if ((ev.status || "待处理") === "待处理") {
              var advBtn = document.createElement("button");
              advBtn.type = "button"; advBtn.className = "btn btn-sm btn-outline pr-mini-btn"; advBtn.textContent = "推进：跟进中";
              advBtn.addEventListener("click", function () { advanceIssueStatus(ev, "跟进中"); });
              opsL.appendChild(advBtn);
            }
            var closeBtnL = document.createElement("button");
            closeBtnL.type = "button"; closeBtnL.className = "btn btn-sm btn-primary pr-mini-btn"; closeBtnL.textContent = "办结";
            closeBtnL.addEventListener("click", function () { advanceIssueStatus(ev, "已闭环"); });
            opsL.appendChild(closeBtnL);

            var goBtnL = document.createElement("button");
            goBtnL.type = "button"; goBtnL.className = "btn btn-sm btn-ghost-subtle pr-mini-btn"; goBtnL.textContent = "去事件跟踪";
            goBtnL.addEventListener("click", function () { jumpToIssuesTab(ev.id); });
            opsL.appendChild(goBtnL);

            cardL.appendChild(opsL);
            loopPanel.appendChild(cardL);
          });
        }
        root.appendChild(loopPanel);
      }

      var seqBeforePending = 0;
      for (var ds2 = 0; ds2 < dotRunEnd; ds2++) {
        if (entries[ds2] && !entries[ds2].skipped) seqBeforePending += 1;
      }
      var seq = useDotChain ? seqBeforePending : 0;
      function renderTimelineEntry(e, idx) {
        if (!e) return;
        if (useDotChain && idx < dotRunEnd && e.entryId !== sharedEditingCheckedId) return;
        if (isRunFinished && !e.arrivedAt) return;
        if (!showAllMode && idx > visibleCutoffIdx && !e.arrivedAt) return;
        if ((legAssign.legMap[idx] && legAssign.legMap[idx].length) ||
            (trackIssuesOn && issueAssign.legMap[idx] && issueAssign.legMap[idx].length)) {
          var legSlot = document.createComment("巡查站间明细");
          root.appendChild(legSlot);
          details.push(function () { renderLegDetails(idx, legSlot); });
        }
        renderStationEntry(e, idx);
      }

      function renderLegDetails(idx, slot) {
        if (legAssign.legMap[idx] && legAssign.legMap[idx].length > 0) {
          var legCardBox = document.createElement("div");
          legCardBox.className = "pr-inline-leg-cons";
          var pcMod = App.Modules && App.Modules["patrol-checks"];
          function renderLegConstruction(cs) {
            var cardEl = document.createElement("div");
            cardEl.className = "pr-leg-cons-card";

            // 头部：桩号 + 施工内容 + 当前状态徽标
            var headR = document.createElement("div");
            headR.className = "pr-leg-cons-head";
            var leftR = document.createElement("div");
            leftR.className = "badge-row";
            if (cs.stake) leftR.appendChild(App.UI.createBadge(cs.stake, "primary"));
            var tSpan = document.createElement("strong");
            tSpan.className = "pr-leg-cons-title";
            tSpan.textContent = String(cs.content || cs.title || cs.project || cs.workContent || cs.name || "涉路施工");
            leftR.appendChild(tSpan);
            headR.appendChild(leftR);

            var oor = detectOutOfRangeStakeTag(cs.stake, bounds.minM, bounds.maxM, parsedStakes.get(cs));
            var statusBadge = pcMod?.getDisplayStatusBadge?.(cs) || { label: "待确认进场", tone: "neutral" };
            headR.appendChild(App.UI.createBadge(oor ? oor : statusBadge.label, oor ? "warning" : statusBadge.tone));
            cardEl.appendChild(headR);

            if (pcMod?.appendConstructionLanePills && pcMod.appendConstructionContact) {
              const meta = document.createElement("div");
              meta.className = "pc-cap-row";
              pcMod.appendConstructionLanePills(meta, cs);
              pcMod.appendConstructionContact(meta, cs);
              if (meta.childNodes.length) cardEl.appendChild(meta);
            }
            var csTimeTxt = String(cs.timeRange || cs.workTime || cs.period || (cs.startTime && cs.endTime ? (cs.startTime + "-" + cs.endTime) : "")).replace(/[—–]/g, "-");
            if (csTimeTxt) {
              var timeR = document.createElement("div");
              timeR.className = "pr-leg-cons-meta";
              timeR.textContent = "时段：" + String(csTimeTxt);
              cardEl.appendChild(timeR);
            }

            var barR = document.createElement("div");
            barR.className = "pr-leg-action-bar";
            pcMod?.appendConstructionActionButtons?.(barR, cs, {
              afterEntryId: entries[idx - 1]?.entryId,
              onDone: rerender
            });
            cardEl.appendChild(barR);
            legCardBox.appendChild(cardEl);
          }
          legAssign.legMap[idx].forEach(function (cs) {
            details.push(function () { renderLegConstruction(cs); });
          });
          slot.parentNode.insertBefore(legCardBox, slot);
        }
        if (trackIssuesOn && issueAssign.legMap[idx] && issueAssign.legMap[idx].length > 0) {
          var legIssBox = document.createElement("div");
          legIssBox.className = "pr-inline-leg-cons is-issue-leg";
          function renderLegIssue(ev) {
            var eCard = document.createElement("div");
            eCard.className = "pr-leg-cons-card is-issue";
            var eh = document.createElement("div"); eh.className = "pr-leg-cons-head";
            var el = document.createElement("div"); el.className = "badge-row";
            el.appendChild(App.UI.createBadge("事件", "danger"));
            if (ev.stake) el.appendChild(App.UI.createBadge(ev.stake, "neutral"));
            eh.appendChild(el);
            eh.appendChild(App.UI.createBadge(ev.status || "待处理", "warning"));
            eCard.appendChild(eh);
            var ed = document.createElement("div");
            ed.style.cssText = "font-size:12px;color:var(--text);word-break:break-word;";
            ed.textContent = String(ev.description || "道路事件").slice(0, 80);
            eCard.appendChild(ed);
            var eOps = document.createElement("div"); eOps.className = "pr-inline-ops";
            var openB = document.createElement("button"); openB.type = "button";
            openB.className = "btn btn-sm btn-outline pr-leg-act-btn"; openB.textContent = "查看/闭环";
            openB.addEventListener("click", function () {
              var issM = App.Modules && App.Modules.issues;
              if (issM && typeof issM.openIssueModal === "function") issM.openIssueModal(ev);
            });
            var insEB = document.createElement("button"); insEB.type = "button";
            insEB.className = "btn btn-sm btn-primary pr-leg-act-btn"; insEB.textContent = "插入记录";
            insEB.addEventListener("click", function () { insertIssueEntry(currentRun, ev, Math.max(0, idx - 1), rerender); });
            eOps.appendChild(openB); eOps.appendChild(insEB);
            eCard.appendChild(eOps);
            legIssBox.appendChild(eCard);
          }
          issueAssign.legMap[idx].forEach(function (ev) {
            details.push(function () { renderLegIssue(ev); });
          });
          slot.parentNode.insertBefore(legIssBox, slot);
        }
      }

      function renderStationEntry(e, idx) {
        if (!e.skipped) seq += 1;
        var fallbackDirLbl =
          (engineState && engineState.currentDir) ||
          (engineRouteConfig && engineRouteConfig.directions && engineRouteConfig.directions.asc) ||
          "";
        var dir = dirToLabel(e.direction || effDirs[idx] || fallbackDirLbl);
        var isExpanded = sharedExpandedEntryId === e.entryId;
        var isTrueUturn = isRealUturnNode(e);
        var uturnText = isTrueUturn ? ("掉头→" + shortDirLabel(dir)) : shortDirLabel(dir);
        var tempSuffix = e.isTempStop ? " · 临时下站" : "";

        // 严格按引擎推导的 nextStop.mode 决定标题后缀：normal 严禁拼接「续巡补查」，resume_skip 显示「续巡补查」
        var entryMode = e.engineMode || (String(e.recheckBadge || "").startsWith("续巡补查") ? "resume_skip" : null);
        if (!e.arrivedAt && !e.skipped && !e.isTempStop && !e.isManualExtra && idx === activeEntryIdx && engineState && engineState.nextStop) {
          var expectedId = (engineRouteConfig ? resolveEngineStopId(e, engineRouteConfig) : canonicalEngineStopId(e));
          if (expectedId === engineState.nextStop.nodeId || (e.entryType === "base" && engineState.nextStop.mode === "return_base")) {
            entryMode = engineState.nextStop.mode;
          }
        }
        var modeLabel = "";
        if (!e.isTempStop && !e.isManualExtra) {
          if (entryMode === "resume_skip") {
            modeLabel = "续巡补查";
          } else if (entryMode === "return_base" && e.recheckBadge === "提前归队") {
            modeLabel = "提前归队";
          } else if (entryMode === "normal") {
            modeLabel = "";
          } else if (e.arrivedAt && (e.engineMode === "resume_skip" || e.recheckBadge === "续巡补查")) {
            modeLabel = "续巡补查";
          }
        }
        var badgeSuffix = tempSuffix + (modeLabel ? (" · " + modeLabel) : "");

        if (!isExpanded) {
          // 折叠单行
          var row = document.createElement("div");
          row.className = "pr-acc-row" + (e.arrivedAt ? " is-done" : "") + (e.skipped ? " is-skipped" : "");
          var left = document.createElement("button");
          left.type = "button"; left.className = "pr-acc-row-main";
          left.textContent = (e.skipped ? "跳过 " : ("（" + seq + "）")) + (e.name || "节点") + " · " + uturnText + badgeSuffix;
          left.addEventListener("click", function () {
            sharedExpandedEntryId = e.entryId;
            rerender();
          });
          appendTurnStakeStatus(left, e);
          row.appendChild(left);

          var isNextTodo = !e.skipped && !e.arrivedAt && idx === activeEntryIdx;
          var rightBtn = document.createElement("button");
          rightBtn.type = "button";
          rightBtn.className = e.arrivedAt ? "pr-time-pill" : ("btn btn-sm " + (isNextTodo ? "btn-primary" : "btn-outline") + " pr-mini-btn");
          rightBtn.textContent = e.skipped ? "恢复" : (e.arrivedAt ? formatCNTime(e.arrivedAt) : "打卡");
          rightBtn.addEventListener("click", function (ev) {
            if (ev && ev.stopPropagation) ev.stopPropagation();
            if (e.skipped) {
              e.skipped = false;
              currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              if (onChanged) onChanged();
              rerender();
              return;
            }
            if (e.arrivedAt || e.recheckBadge === "提前归队" || isInsertedOrServiceTurn(e)) {
              sharedExpandedEntryId = e.entryId;
              rerender();
              return;
            }
            var nowIso = e.lockedTimeSlots && e.lockedTimeSlots.t1 && e.times && e.times.t1 ||
              (e.pinnedArrivedHHMM ? buildShiftTimeIso(currentRun.shiftDate, e.pinnedArrivedHHMM, Date.now()) : formatIsoWithOffset(Date.now()));
            runWithCheckinGuard(entries, idx, e, nowIso, function () {
              materializeVirtualEntryIfNeeded(currentRun, e);
              var realTarget = currentRun.entries.find(function (item) { return item && item.entryId === e.entryId; }) || e;
              var previousEntry = Object.assign({}, realTarget);
              var previousEntries = currentRun.entries.slice();
              var previousUpdatedAt = currentRun.updatedAt;
              setPatrolEntryTime(realTarget, "t1", nowIso, currentRun);
              delete realTarget.pinnedArrivedHHMM;
              delete sharedTimeDirtyMap[e.entryId];
              delete sharedTimeDraftMap[e.entryId];
              var custom = !realTarget.noteManuallyEdited && getPatrolEntryStationSettings(realTarget, currentRun)?.defaultDesc;
              var template = custom || realTarget.note || resolveActionTemplate(realTarget).template;
              realTarget.note = renderNodeNoteTemplate(template, Object.assign({}, realTarget, {
                direction: dirToLabel(realTarget.direction || dir), newDirection: dirToLabel(realTarget.direction || dir)
              }));
              var previousTasks = currentRun.segmentTaskProgress;
              var postCheckin = syncNextPendingEntryFromEngine(currentRun, tpls);
              storeReachedSegmentTasks(currentRun, tpls, postCheckin);
              currentRun.updatedAt = Date.now();
              if (!App.CustomDB.savePatrolRouteRun(currentRun)) {
                currentRun.segmentTaskProgress = previousTasks;
                restorePatrolState(realTarget, previousEntry);
                currentRun.entries = previousEntries;
                currentRun.updatedAt = previousUpdatedAt;
                App.UI.showToast("打卡保存失败，请重试", "error");
                return;
              }
              var nextTodo = currentRun.entries.find(function (x) { return x && !x.skipped && !x.arrivedAt; });
              sharedExpandedEntryId = nextTodo ? nextTodo.entryId : "";
              updateSquadLiveStatusFromEntry(currentRun, realTarget, realTarget.entryType === "service_area" ? "checking" : "passed", dir);
              App.Utils.copyText(realTarget.note).then(function (ok) {
                App.UI.showToast(ok ? ("已打卡「" + realTarget.name + "」并复制") : ("已打卡「" + realTarget.name + "」"), "success");
              });
              if (onChanged) onChanged();
              rerender();
            });
          });
          row.appendChild(rightBtn);
          root.appendChild(row);
          return;
        }

        // 展开态当前节点卡片
        var card = document.createElement("article");
        card.className = "card pr-acc-expanded" + (e.arrivedAt ? " is-done" : "") +
          (e.entryType === "service_area" ? " is-service-area" : "");
        var head = document.createElement("div"); head.className = "pr-inline-head";
        var hTitle = document.createElement("strong"); hTitle.className = "pr-inline-title";
        hTitle.textContent = "（" + seq + "）" + (e.name || "节点") + " · " + uturnText + badgeSuffix;
        head.appendChild(hTitle);
        var headActions = document.createElement("div");
        headActions.className = "pr-head-actions";
        if (currentRun.status === "active" && !e.arrivedAt && !e.skipped) {
          if (moveSkipFocus === true && e.entryId === sharedExpandedEntryId) skipFocusTarget = hTitle;
          var insTopBtn = document.createElement("button"); insTopBtn.type = "button";
          insTopBtn.className = "btn btn-sm btn-ghost-subtle pr-head-mini-btn"; insTopBtn.textContent = "插入";
          insTopBtn.addEventListener("click", function () { openInsertEntryModal(Math.min(idx, currentRun.entries.length), currentRun, rerender); });
          headActions.appendChild(insTopBtn);

          var isReturnCard = entryMode === "return_base" || (e.entryType === "base" && (e.baseRole === "end" || e.actionMode === "return_standby" || idx > 0));
          var isStartBaseCard = e.entryType === "base" && !isReturnCard;
          if (!isReturnCard && !isStartBaseCard) {
            var skipTopBtn = document.createElement("button"); skipTopBtn.type = "button";
            skipTopBtn.className = "btn btn-sm btn-ghost-subtle pr-head-mini-btn"; skipTopBtn.textContent = "跳过";
            skipTopBtn.addEventListener("click", function () {
              if (card.classList.contains("is-collapsing-to-dot")) {
                App.UI.showToast("正在保存到达记录，请稍后再操作", "warning");
                return;
              }
              var saved;
              var isResumeSkipAction = entryMode === "resume_skip" || e.engineMode === "resume_skip";
              try {
                var fresh = loadRuns().find(function (run) { return run.id === currentRun.id; });
                if (!fresh || fresh.status !== "active" || token !== renderToken) {
                  App.UI.showToast("本趟状态已变化，请在当前卡片操作", "warning");
                  return;
                }
                var working = Object.assign({}, fresh, {
                  entries: fresh.entries.map(function (item) { return item ? Object.assign({}, item) : item; }),
                  waivedSkipKeys: Array.isArray(fresh.waivedSkipKeys) ? fresh.waivedSkipKeys.slice() : []
                });
                var pos = materializeVirtualEntryIfNeeded(working, e);
                var target = pos >= 0 ? working.entries[pos] : null;
                if (!target || target.arrivedAt || target.skipped) {
                  App.UI.showToast("该节点已变化，无法跳过", "warning");
                  rerender();
                  return;
                }

                if (isResumeSkipAction) {
                  // resume_skip 二次手动跳过：传入 confirmSkip: true 豁免待补查阻塞，清理当前补查待办卡并推进到下一站/归队卡
                  var targetCid = (engineRouteConfig ? resolveEngineStopId(target, engineRouteConfig) : canonicalEngineStopId(target));
                  var origSkipped = working.entries.find(function (item) {
                    return item && item.skipped && (engineRouteConfig ? resolveEngineStopId(item, engineRouteConfig) : canonicalEngineStopId(item)) === targetCid;
                  });
                  if (origSkipped) {
                    origSkipped.confirmSkip = true;
                  } else {
                    target.skipped = true;
                    target.confirmSkip = true;
                    target.skippedAt = formatIsoWithOffset(Date.now());
                  }
                  var skKey = normalizeStopKey(target, target.lineCode);
                  if (skKey && working.waivedSkipKeys.indexOf(skKey) === -1) {
                    working.waivedSkipKeys.push(skKey);
                  }
                  if (origSkipped) {
                    working.entries.splice(pos, 1);
                  }
                } else {
                  target.skipped = true;
                  target.skippedAt = formatIsoWithOffset(Date.now());
                  delete target.pinnedArrivedHHMM;
                  delete target.times;
                  delete target.lockedTimeSlots;
                }
                delete sharedTimeDirtyMap[e.entryId];
                delete sharedTimeDraftMap[e.entryId];

                syncNextPendingEntryFromEngine(working, tpls);
                working.updatedAt = Date.now();
                saved = App.CustomDB.savePatrolRouteRun(working);
              } catch (error) {
                console.error("[巡查跳过]", error);
              }
              if (!saved) {
                App.UI.showToast("跳过未能保存，请重试", "error");
                return;
              }
              var nextTodo = saved.entries.find(function (x) { return x && !x.skipped && !x.arrivedAt; });
              sharedExpandedEntryId = nextTodo ? nextTodo.entryId : "";
              sharedEditingCheckedId = "";
              sharedDotDetailKey = "";
              var message = isResumeSkipAction
                ? ("已确认跳过补查「" + (e.name || "节点") + "」")
                : ("已跳过「" + (e.name || "节点") + "」");
              if (!nextTodo) message += "，当前方向待办已清空";
              App.UI.showToast(message, "info");
              rerender(true);
            });
            headActions.appendChild(skipTopBtn);
          }
        }
        if (e.arrivedAt) {
          var collapseBtn = document.createElement("button");
          collapseBtn.type = "button"; collapseBtn.className = "btn btn-sm btn-ghost-subtle pr-head-mini-btn"; collapseBtn.textContent = "收起 ▴";
          collapseBtn.addEventListener("click", function () { sharedExpandedEntryId = ""; rerender(); });
          headActions.appendChild(collapseBtn);
        }
        head.appendChild(headActions);
        card.appendChild(head);
        appendTurnStakeStatus(card, e);

        var stationSettings = getPatrolEntryStationSettings(e, currentRun);
        var stationDesc = stationSettings?.defaultDesc;
        var allowedModes = getAllowedTollGateModes(e.name, currentRun.shiftType, currentRun, e, stationSettings);
        var serviceTurnAllowed = e.entryType === "service_area" && allowsServiceAreaTurn(e, currentRun);
        if (!e.arrivedAt && e.entryType === "toll_gate" && allowedModes.length &&
            !e.lockedTimeSlots?.t2 && !e.lockedTimeSlots?.t3 &&
            !allowedModes.some(function (mode) { return mode.id === e.actionMode; })) {
          var incoming = getPatrolIncomingDirection(currentRun, e);
          e.actionMode = allowedModes[0].id;
          e.didUturn = allowedModes[0].isUturn;
          e.direction = e.didUturn ? getOppositePatrolDirection(currentRun, incoming) : incoming;
        }
        if (!e.arrivedAt && isPatrolContinuation(e) && !e.didUturn &&
            (serviceTurnAllowed || allowedModes.some(function (mode) { return mode.isUturn; }))) {
          var hintGate = evaluateReturnToBaseGate(currentRun, resolveRunRequiredStopKeys(currentRun, tpls), {});
          var hintPlan = getPatrolContinuationPlan(currentRun, e, hintGate.pendingStopKeys, tpls);
          if (hintPlan && hintPlan.reverseStops.length) {
            var turnHint = document.createElement("p");
            turnHint.className = "pr-continuation-hint";
            var reverseLabel = shortDirLabel(hintPlan.reverseDirection).replace(/方向$/, "");
            turnHint.textContent = "未遍历「" + hintPlan.reverseStops.join("、") + "」在" +
              reverseLabel + "方向，可在本站选「掉头」折返";
            card.appendChild(turnHint);
          }
        }
        var actionTpl = resolveActionTemplate(e, null, currentRun);
        var isServiceCheck = e.entryType === "service_area" && actionTpl.id === "service_area_check";
        var timeModel = Object.assign({ shiftDate: currentRun.shiftDate }, e, {
          times: hydrateEntryTimes(e, actionTpl), lockedTimeSlots: Object.assign({}, e.lockedTimeSlots)
        });
        if (!timeModel.times.t1) {
          timeModel = applySlotTimeWithCascade(timeModel, actionTpl, "t1",
            e.pinnedArrivedHHMM ? buildShiftTimeIso(currentRun.shiftDate, e.pinnedArrivedHHMM, Date.now()) : formatIsoWithOffset(Date.now()), false);
        } else if (isServiceCheck && (!e.arrivedAt || !timeModel.times.t2) && !timeModel.lockedTimeSlots.t2) {
          // 待办旧记录可能缓存了旧默认结束时间，打开卡片时只在内存重算。
          timeModel = applySlotTimeWithCascade(timeModel, actionTpl, "t1", timeModel.times.t1, false);
        }
        if (!e.arrivedAt && actionTpl.refreshDefaults) timeModel = refreshPatrolTimeDefaults(timeModel, actionTpl);

        var taRef = null;
        var previewTextRef = null;
        var noteEdited = false;
        function generatedNote() {
          var tpl = stationDesc || (e.entryType === "toll_gate" || e.entryType === "service_area" || e.stationTollAction
            ? actionTpl.template : (e.note || actionTpl.template));
          if (!stationDesc && isServiceCheck && e.didUturn) tpl = tpl.replace(/。$/, "") + "，掉头往{{newDirection}}继续巡查。";
          var activeDir = dirToLabel(e.direction || dir);
          return sanitizeNoteForDisplay(renderNodeNoteTemplate(tpl, Object.assign({}, e, timeModel, {
            direction: activeDir, newDirection: activeDir
          })));
        }
        function syncTextareaFromTime() {
          if (!taRef || noteEdited || document.activeElement === taRef) return;
          taRef.value = generatedNote();
          if (previewTextRef) previewTextRef.textContent = taRef.value || "点击编辑打卡话术…";
          autoSizeTextarea(taRef);
        }

        var panel = document.createElement("div");
        panel.className = "pr-slot-panel" + (actionTpl.timeSlots.length === 1 ? " is-single" : "");
        var grid = document.createElement("div");
        grid.className = "pr-slot-grid";
        var toolbar = document.createElement("div");
        toolbar.className = "pr-slot-tools";
        var warning = document.createElement("span");
        warning.className = "pr-slot-warning";
        warning.setAttribute("aria-live", "polite");
        var activeSlot = actionTpl.timeSlots[0].key;
        var fields = {};
        var pendingEdit = null;
        var timeTimer = null;

        function paintSlots() {
          actionTpl.timeSlots.forEach(function (slot) {
            var field = fields[slot.key];
            field.box.classList.toggle("is-active", activeSlot === slot.key);
            field.lock.hidden = !timeModel.lockedTimeSlots[slot.key];
            if (!field.composing && document.activeElement !== field.input) field.input.value = slotHHMM(timeModel.times[slot.key]);
          });
          warning.textContent = hasReversedTimeSlots(timeModel, actionTpl) ? "时间顺序有倒置，请核对。" : "";
        }
        function saveTimeModel(next, key) {
          materializeVirtualEntryIfNeeded(currentRun, e);
          var targetEntry = currentRun.entries.find(function (item) { return item && item.entryId === e.entryId; }) || e;
          var before = Object.assign({}, targetEntry);
          var updatedAt = currentRun.updatedAt;
          targetEntry.times = next.times;
          targetEntry.lockedTimeSlots = next.lockedTimeSlots;
          if (targetEntry.arrivedAt) targetEntry.arrivedAt = next.arrivedAt;
          if (actionTpl.timeSlots.length >= 2) targetEntry.leftAt = next.leftAt;
          if (actionTpl.timeSlots.length >= 3) targetEntry.subLeftAt = next.subLeftAt;
          if (key === "t1") targetEntry.pinnedArrivedHHMM = slotHHMM(next.times.t1);
          Object.assign(e, targetEntry);
          var prior = timeModel;
          timeModel = next;
          if (targetEntry.arrivedAt && !noteEdited) targetEntry.note = e.note = generatedNote();
          currentRun.updatedAt = Date.now();
          if (!App.CustomDB.savePatrolRouteRun(currentRun)) {
            restorePatrolState(targetEntry, before);
            Object.assign(e, targetEntry);
            currentRun.updatedAt = updatedAt;
            timeModel = prior;
            warning.textContent = "时间保存失败，请重试。";
            return false;
          }
          paintSlots();
          syncTextareaFromTime();
          return true;
        }
        function saveSlotTime(key, value) {
          return saveTimeModel(applySlotTimeWithCascade(timeModel, actionTpl, key, value, true), key);
        }
        function flushSlotEdit() {
          global.clearTimeout(timeTimer);
          if (!pendingEdit) return true;
          var field = pendingEdit;
          if (field.composing) return false;
          var raw = field.input.value.trim();
          var value = raw ? App.NumericInputs.parseCompactTime(raw) : "";
          if ((raw && !value) || (!raw && field.key === "t1")) {
            warning.textContent = "请输入有效时间，例如 09:05。";
            return false;
          }
          if (!saveSlotTime(field.key, value)) return false;
          pendingEdit = null;
          return true;
        }
        actionTpl.timeSlots.forEach(function (slot) {
          var box = document.createElement("label");
          box.className = "pr-slot-chip";
          var label = document.createElement("span");
          label.className = "pr-slot-label";
          label.textContent = slot.label;
          var input = document.createElement("input");
          input.type = "text";
          input.inputMode = "numeric";
          input.maxLength = 5;
          input.placeholder = "HH:mm";
          input.className = "pr-slot-value";
          input.setAttribute("aria-label", slot.label);
          var lock = document.createElement("span");
          lock.className = "pr-slot-lock";
          lock.textContent = "锁";
          lock.title = "该时间已手动锁定";
          var field = fields[slot.key] = { key: slot.key, box: box, input: input, lock: lock, composing: false };
          function stageTime() {
            pendingEdit = field;
            global.clearTimeout(timeTimer);
            timeTimer = global.setTimeout(flushSlotEdit, 800);
          }
          input.addEventListener("focus", function () {
            if (pendingEdit && pendingEdit !== field) flushSlotEdit();
            activeSlot = slot.key;
            paintSlots();
          });
          input.addEventListener("compositionstart", function () {
            field.composing = true;
            global.clearTimeout(timeTimer);
          });
          input.addEventListener("compositionend", function () {
            field.composing = false;
            stageTime();
          });
          input.addEventListener("input", function (event) {
            if (!event.isComposing && !field.composing) stageTime();
          });
          input.addEventListener("focusout", function () {
            if (pendingEdit === field) flushSlotEdit();
            if (!pendingEdit) paintSlots();
          });
          box.appendChild(label);
          box.appendChild(lock);
          box.appendChild(input);
          grid.appendChild(box);
        });
        [{ label: "-5m", delta: -5 }, { label: "-1m", delta: -1 }, { label: "+1m", delta: 1 },
          { label: "+5m", delta: 5 }, { label: "此刻", delta: 0 }].forEach(function (nudge) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "btn btn-sm btn-outline pr-time-nudge-btn";
          button.textContent = nudge.label;
          button.addEventListener("click", function () {
            if (!canChangeCard()) return;
            var now = formatIsoWithOffset(Date.now());
            var current = timeModel.times[activeSlot] || now;
            var next = nudge.delta ? shiftSlotValue(current, nudge.delta, currentRun.shiftDate) : now;
            saveSlotTime(activeSlot, next);
          });
          toolbar.appendChild(button);
        });
        panel.appendChild(grid);
        panel.appendChild(toolbar);
        panel.appendChild(warning);
        card.appendChild(panel);
        paintSlots();

        function canChangeCard() {
          return !Object.keys(fields).some(function (key) { return fields[key].composing; }) && flushSlotEdit();
        }
        function resolveCardCheckinIso() {
          if (!canChangeCard()) return "";
          if (e.arrivedAt) return timeModel.times.t1;
          if (timeModel.lockedTimeSlots.t1 || e.pinnedArrivedHHMM) return timeModel.times.t1;
          return formatIsoWithOffset(Date.now());
        }
        if (allowedModes.length) {
          var modeRow = document.createElement("div"); modeRow.className = "chip-scroll-x";
          var customToll = e.entryType !== "toll_gate";
          var nativeMode = e.entryType === "service_area" ? "service_area" :
            (e.baseRole === "end" || idx > 0 ? "return_standby" : "depart");
          var modes = customToll ? [{
            id: nativeMode, key: nativeMode, label: e.entryType === "service_area" ? "服务区检查" : "驻地打卡",
            isUturn: false, native: true
          }].concat(allowedModes) : allowedModes;
          modes.forEach(function (m) {
            var mb = document.createElement("button"); mb.type = "button";
            var isUturnBtn = m.isUturn;
            var selected = customToll && !e.stationTollAction ? m.native : e.actionMode === m.key;
            mb.className = "chip-btn" + (isUturnBtn ? " pr-uturn-chip" : "") + (selected ? " is-active" : "");
            mb.textContent = m.label;
            mb.addEventListener("click", function () {
              if (selected || !canChangeCard()) return;
              var previousRun = Object.assign({}, currentRun);
              var previousEntry = Object.assign({}, e);
              var wasUturn = Boolean(e.didUturn);
              var willUturn = m.isUturn;
              var prevEntry = entries.slice(0, idx).reverse().find(function (x) { return x && !x.skipped; });
              var incomingDir = isPatrolContinuation(e) ? getPatrolIncomingDirection(currentRun, e)
                : (prevEntry ? dirToLabel(prevEntry.direction || dir) : dirToLabel(dir));
              e.actionMode = m.key;
              e.stationTollAction = customToll && !m.native;
              e.didUturn = willUturn;
              e.direction = willUturn ? getOppositePatrolDirection(currentRun, incomingDir) : incomingDir;
              if (willUturn !== wasUturn) updateContinuationTurn(e, willUturn);
              if (entryMode === "resume_skip") e.recheckBadge = "续巡补查·已选动作";
              var activeDirNow = dirToLabel(e.direction || dir);
              var oldLast = actionTpl.timeSlots[actionTpl.timeSlots.length - 1].key;
              var nextAction = resolveActionTemplate(e, null, currentRun);
              var newLast = nextAction.timeSlots[nextAction.timeSlots.length - 1].key;
              var switched = applySlotTimeWithCascade(Object.assign({}, e, {
                shiftDate: currentRun.shiftDate, arrivedAt: "", leftAt: "", subLeftAt: "",
                times: {}, lockedTimeSlots: timeModel.lockedTimeSlots.t1 ? { t1: true } : {}
              }), nextAction, "t1", timeModel.times.t1, false);
              nextAction.timeSlots.slice(1).forEach(function (slot) {
                var sameSlot = actionTpl.timeSlots.slice(1).find(function (oldSlot) { return oldSlot.label === slot.label; });
                var originalKey = sameSlot?.key || (slot.key === newLast && oldLast !== "t1" ? oldLast : "");
                if (originalKey && timeModel.lockedTimeSlots[originalKey]) {
                  switched = applySlotTimeWithCascade(switched, nextAction, slot.key, timeModel.times[originalKey], true);
                } else if (originalKey && slot.key === newLast && e.arrivedAt && timeModel.times[originalKey]) {
                  switched = applySlotTimeWithCascade(switched, nextAction, slot.key, timeModel.times[originalKey], false);
                }
              });
              e.times = switched.times;
              e.lockedTimeSlots = switched.lockedTimeSlots;
              e.leftAt = newLast === "t1" ? "" : switched.leftAt;
              e.subLeftAt = nextAction.timeSlots.length >= 3 ? switched.subLeftAt : "";
              if (!noteEdited) {
                var text = stationDesc || (m.native && e.entryType === "base" ? BASE_TEMPLATES[nativeMode] : nextAction.template);
                e.note = renderNodeNoteTemplate(text, Object.assign({}, switched, {
                  direction: activeDirNow, newDirection: activeDirNow
                }));
              }
              // 已打卡节点修改掉头状态后，由引擎重算下一站；待办节点仅保存当前动作草稿
              materializeVirtualEntryIfNeeded(currentRun, e);
              var modeTarget = currentRun.entries.find(function (item) { return item && item.entryId === e.entryId; });
              if (modeTarget && modeTarget !== e) Object.assign(modeTarget, e);
              if (willUturn !== wasUturn && e.arrivedAt && !hasLaterCheckins(currentRun.entries, idx)) {
                syncNextPendingEntryFromEngine(currentRun, tpls);
              }
              currentRun.updatedAt = Date.now();
              if (!App.CustomDB.savePatrolRouteRun(currentRun)) {
                restorePatrolState(e, previousEntry);
                Object.assign(currentRun, previousRun);
                App.UI.showToast("动作保存失败，请重试", "error");
                return;
              }
              rerender();
            });
            modeRow.appendChild(mb);
          });
          card.appendChild(modeRow);
        }
        if (serviceTurnAllowed && !e.stationTollAction) {
          var saFlags = defaultServiceAreaFlags(e.name, e.serviceAreaFlags);
          var saUturnBtn = document.createElement("button"); saUturnBtn.type = "button";
          saUturnBtn.className = "chip-btn pr-uturn-chip" + (e.didUturn ? " is-active" : "");
          saUturnBtn.style.cssText = "flex-shrink:0;white-space:nowrap;padding:3px 9px;min-height:26px;font-size:11.5px;";
          saUturnBtn.textContent = e.didUturn ? ("掉头→" + shortDirLabel(e.direction || dir)) : "掉头";
          saUturnBtn.addEventListener("click", function () {
            if (!canChangeCard()) return;
            var previousRun = Object.assign({}, currentRun, { entries: currentRun.entries.slice() });
            var previousEntry = Object.assign({}, e);
            var nextUturn = !Boolean(e.didUturn);
            var prevEntry = entries.slice(0, idx).reverse().find(function (x) { return x && !x.skipped; });
            var incomingDir = isPatrolContinuation(e) ? getPatrolIncomingDirection(currentRun, e)
              : (prevEntry ? dirToLabel(prevEntry.direction || dir) : dirToLabel(dir));
            e.didUturn = nextUturn;
            e.direction = nextUturn ? getOppositePatrolDirection(currentRun, incomingDir) : incomingDir;
            if (e.arrivedAt) updateContinuationTurn(e, nextUturn);
            var activeDirNow = dirToLabel(e.direction);
            if (!noteEdited) {
              var serviceTpl = stationDesc || (nextUturn ? actionTpl.template.replace(/。$/, "") + "，掉头往{{newDirection}}继续巡查。" : actionTpl.template);
              e.note = renderNodeNoteTemplate(serviceTpl, Object.assign({}, e, {
                direction: activeDirNow, newDirection: activeDirNow, serviceAreaFlags: saFlags
              }));
            }
            materializeVirtualEntryIfNeeded(currentRun, e);
            var saTarget = currentRun.entries.find(function (item) { return item && item.entryId === e.entryId; });
            if (saTarget && saTarget !== e) Object.assign(saTarget, e);
            if (e.arrivedAt && !hasLaterCheckins(currentRun.entries, idx)) syncNextPendingEntryFromEngine(currentRun, tpls);
            currentRun.updatedAt = Date.now();
            if (!App.CustomDB.savePatrolRouteRun(currentRun)) {
              restorePatrolState(e, previousEntry);
              Object.assign(currentRun, previousRun);
              App.UI.showToast("掉头动作保存失败，请重试", "error");
              return;
            }
            rerender();
          });
          headActions.insertBefore(saUturnBtn, headActions.firstChild);
        }

        // 话术默认折叠为单行预览（带编辑图标），点击展开多行 textarea
        var isNoteExpanded = Boolean(sharedNoteExpandedMap[e.entryId]);
        var notePreviewBar = document.createElement("button");
        notePreviewBar.type = "button";
        notePreviewBar.className = "pr-note-preview-bar";
        notePreviewBar.setAttribute("aria-expanded", isNoteExpanded ? "true" : "false");
        var previewTextEl = document.createElement("span");
        previewTextEl.className = "pr-note-preview-text";
        previewTextRef = previewTextEl;
        var previewIcon = document.createElement("span");
        previewIcon.className = "pr-note-preview-icon";
        previewIcon.textContent = isNoteExpanded ? "收起 ▴" : "✎ 编辑";
        notePreviewBar.appendChild(previewTextEl);
        notePreviewBar.appendChild(previewIcon);

        var ta = document.createElement("textarea");
        taRef = ta;
        ta.className = "form-control pr-inline-ta"; ta.rows = 2;
        ta.style.display = isNoteExpanded ? "" : "none";
        if (e.note && (e.arrivedAt || e.noteManuallyEdited || !stationDesc && !/\{[^{}]+\}/.test(e.note))) {
          noteEdited = e.noteManuallyEdited || (sanitizeNoteForDisplay(e.note) !== generatedNote() && !/\{[^{}]+\}/.test(e.note));
          ta.value = noteEdited ? sanitizeNoteForDisplay(e.note) : generatedNote();
          previewTextEl.textContent = ta.value || "点击编辑打卡话术…";
        } else {
          syncTextareaFromTime();
        }
        notePreviewBar.addEventListener("click", function () {
          sharedNoteExpandedMap[e.entryId] = !sharedNoteExpandedMap[e.entryId];
          var exp = Boolean(sharedNoteExpandedMap[e.entryId]);
          ta.style.display = exp ? "" : "none";
          previewIcon.textContent = exp ? "收起 ▴" : "✎ 编辑";
          notePreviewBar.setAttribute("aria-expanded", exp ? "true" : "false");
          if (exp) {
            autoSizeTextarea(ta);
            try { ta.focus(); } catch (_) {}
          }
        });
        ta.addEventListener("input", function () {
          noteEdited = true;
          previewTextEl.textContent = ta.value || "点击编辑打卡话术…";
          autoSizeTextarea(ta);
        });
        ta.addEventListener("change", function () {
          if (App.PiiGuard?.blockSensitiveWrite(ta.value)) return;
          e.note = ta.value;
          e.noteManuallyEdited = true;
          previewTextEl.textContent = ta.value || "点击编辑打卡话术…";
          currentRun.updatedAt = Date.now();
          App.CustomDB.savePatrolRouteRun(currentRun);
        });
        card.appendChild(notePreviewBar);
        card.appendChild(ta);
        if (isNoteExpanded && global.requestAnimationFrame) global.requestAnimationFrame(function () { autoSizeTextarea(ta); });

        var isReturnBaseBtn = e.entryType === "base" && (e.baseRole === "end" || e.actionMode === "return_standby" || idx > 0);
        var ops = document.createElement("div"); ops.className = "pr-node-ops pr-node-ops-stack";
        var finishBtn = document.createElement("button"); finishBtn.type = "button";
        finishBtn.className = "btn btn-primary pr-confirm-full-btn";
        finishBtn.textContent = e.arrivedAt ? "保存并收起" : (isReturnBaseBtn ? "确认归队并复制" : "确认到达并复制");
        function isCurrentVmsStation(isClear) {
          if (!card.isConnected || token !== renderToken) return false;
          var fresh = loadRuns().find(function (run) { return run.id === currentRun.id; });
          if (!fresh || fresh.status !== "active" || fresh.updatedAt !== currentRun.updatedAt) return false;
          var freshNext = fresh.entries.find(function (entry) { return entry && !entry.skipped && !entry.arrivedAt; });
          var matchesEntry = freshNext ? freshNext.entryId === e.entryId : Boolean(e._virtualEngineStop);
          return matchesEntry && isClear();
        }
        function confirmStation(isVmsSegmentClear) {
          if (card.classList.contains("is-collapsing-to-dot")) return;
          if (isVmsSegmentClear && !isCurrentVmsStation(isVmsSegmentClear)) {
            if (card.isConnected && token === renderToken) rerender();
            return;
          }
          if (e.didUturn && e.uturnStake && readUturnStake(e.uturnStake) === null) {
            App.UI.showToast("掉头主线桩号无效，请核对后重新插入该站", "warning");
            return;
          }
          var targetIso = resolveCardCheckinIso();
          if (!targetIso) return;
          var isReturnBaseEntry = entryMode === "return_base" || (e.entryType === "base" && (e.baseRole === "end" || e.actionMode === "return_standby" || idx > 0));
          var doFinish = function () {
            var commitAndRender = function () {
              if (token !== renderToken) {
                if (card && card.classList) card.classList.remove("is-collapsing-to-dot");
                return;
              }
              if (isVmsSegmentClear && !isCurrentVmsStation(isVmsSegmentClear)) {
                if (card.isConnected && token === renderToken) rerender();
                return;
              }
              var previousRun = Object.assign({}, currentRun, { entries: currentRun.entries.slice() });
              var curPos = materializeVirtualEntryIfNeeded(currentRun, e);
              var targetEntry = curPos >= 0 ? currentRun.entries[curPos] : e;
              var previousEntry = Object.assign({}, targetEntry);
              if (!targetEntry.arrivedAt) {
                timeModel = applySlotTimeWithCascade(timeModel, actionTpl, "t1", targetIso, false);
                if (actionTpl.refreshDefaults) timeModel = refreshPatrolTimeDefaults(timeModel, actionTpl);
              }
              var synchronized = syncLegacyTimeFields(timeModel, actionTpl);
              targetEntry.times = synchronized.times;
              targetEntry.lockedTimeSlots = synchronized.lockedTimeSlots;
              targetEntry.arrivedAt = synchronized.arrivedAt;
              delete targetEntry.pinnedArrivedHHMM;
              if (actionTpl.timeSlots.length >= 2) targetEntry.leftAt = synchronized.leftAt;
              if (actionTpl.timeSlots.length >= 3) targetEntry.subLeftAt = synchronized.subLeftAt;
              targetEntry.note = noteEdited ? sanitizeNoteForDisplay(ta.value) : generatedNote();
              if (noteEdited && targetEntry.note !== previousEntry.note) targetEntry.noteManuallyEdited = true;
              Object.assign(e, targetEntry);

              storeReachedSegmentTasks(currentRun, tpls);
              if (isReturnBaseEntry) {
                currentRun.status = "finished";
                currentRun.finishedAt = targetIso;
              }
              var postBundle = null;
              if (!hasLaterCheckins(currentRun.entries, curPos)) {
                postBundle = syncNextPendingEntryFromEngine(currentRun, tpls);
              }
              if (postBundle && postBundle.state && postBundle.state.isEnded) {
                currentRun.status = "finished";
                if (!currentRun.finishedAt) currentRun.finishedAt = targetIso;
              }

              var nextTodo = currentRun.entries.find(function (x) { return x && !x.skipped && !x.arrivedAt; });
              currentRun.updatedAt = Date.now();
              if (!App.CustomDB.savePatrolRouteRun(currentRun)) {
                restorePatrolState(targetEntry, previousEntry);
                Object.assign(e, targetEntry);
                Object.assign(currentRun, previousRun);
                card.classList.remove("is-collapsing-to-dot");
                App.UI.showToast("打卡保存失败，请重试", "error");
                return;
              }
              sharedEditingCheckedId = "";
              delete sharedTimeDirtyMap[e.entryId];
              delete sharedTimeDraftMap[e.entryId];
              sharedExpandedEntryId = currentRun.status === "finished" ? "" : (nextTodo ? nextTodo.entryId : "");
              lastJustCheckedEntryId = targetEntry.entryId;
              updateSquadLiveStatusFromEntry(currentRun, targetEntry, isReturnBaseEntry ? "standby" : "passed", dir);
              App.Utils.copyText(targetEntry.note).then(function (ok) {
                var toastMsg = isReturnBaseEntry
                  ? (ok ? "已归队并结束本趟，已复制发群" : "已归队并结束本趟")
                  : (ok ? ("已打卡「" + targetEntry.name + "」并复制") : ("已打卡「" + targetEntry.name + "」"));
                App.UI.showToast(toastMsg, "success");
              });
              if (onChanged) onChanged();
              rerender();
            };
            if (!e.arrivedAt && card && card.classList) {
              card.classList.add("is-collapsing-to-dot");
              global.setTimeout(commitAndRender, 260);
              return;
            }
            commitAndRender();
          };
          var proceedWithGuard = function () {
            if (!e.arrivedAt) {
              runWithCheckinGuard(entries, idx, e, targetIso, doFinish);
              return;
            }
            doFinish();
          };
          function confirmSkippedAndArrive() {
            // 归队时保留现有跳过站点的确认。
            if (isReturnBaseEntry && !e.arrivedAt && e.recheckBadge !== "提前归队" && engineState?.skippedList?.length) {
              var missNames = engineState.skippedList.map(function (item) { return item.name; });
              App.UI.confirmDialog(
                "尚有跳过站点未补查，确认归队？",
                "本趟尚有 " + missNames.length + " 处跳过站点未补查（" + missNames.join("、") + "），确认直接归队吗？",
                { confirmText: "确认归队" }
              ).then(function (ok) {
                if (!ok) return;
                currentRun.earlyReturnAuthorized = true;
                currentRun.earlyReturnAt = formatIsoWithOffset(Date.now());
                proceedWithGuard();
              });
              return;
            }
            proceedWithGuard();
          }
          if (isReturnBaseEntry && !e.arrivedAt) afterSegmentCheck(confirmSkippedAndArrive, e);
          else confirmSkippedAndArrive();
        }
        finishBtn.addEventListener("click", function () { confirmStation(); });
        ops.appendChild(finishBtn);
        if (e.isTempStop || e.relocatedFromSkip) {
          var auxOps = document.createElement("div");
          auxOps.style.cssText = "display:flex;gap:8px;justify-content:flex-end;width:100%;";
          if (e.isTempStop) {
            var delTempBtn = document.createElement("button"); delTempBtn.type = "button";
            delTempBtn.className = "btn btn-sm btn-danger-outline pr-mini-btn"; delTempBtn.textContent = "删除临时站";
            delTempBtn.addEventListener("click", function () {
              App.UI.confirmDialog("删除临时下站", "确认删除临时添加的「" + (e.name || "收费站") + "」吗？", { confirmText: "确认删除", danger: true }).then(function (ok) {
                if (!ok) return;
                currentRun.entries = currentRun.entries.filter(function (x) { return x && x.entryId !== e.entryId; });
                sharedExpandedEntryId = "";
                currentRun.updatedAt = Date.now();
                App.CustomDB.savePatrolRouteRun(currentRun);
                rerender();
              });
            });
            auxOps.appendChild(delTempBtn);
          }
          if (e.relocatedFromSkip) {
            var undoMoveBtn = document.createElement("button"); undoMoveBtn.type = "button";
            undoMoveBtn.className = "btn btn-sm btn-outline pr-mini-btn"; undoMoveBtn.textContent = "放回原位";
            undoMoveBtn.addEventListener("click", function () {
              currentRun.entries = undoRelocatedEntry(currentRun.entries, e.entryId);
              currentRun.updatedAt = Date.now();
              App.CustomDB.savePatrolRouteRun(currentRun);
              rerender();
            });
            auxOps.appendChild(undoMoveBtn);
          }
          ops.appendChild(auxOps);
        }
        card.appendChild(ops);
        if (vmsPanel && currentRun.status === "active" && !e.arrivedAt && !e.skipped && idx === activeEntryIdx && isRealStationEntry(e)) {
          var prior = entries.slice(0, idx).reverse().find(function (entry) {
            return isRealStationEntry(entry) && entry.arrivedAt && !entry.skipped;
          });
          var template = tpls.find(function (item) { return item.id === currentRun.templateId; });
          function vmsStake(node) {
            if (!node) return null;
            var configured = template && template.nodes.find(function (item) {
              return node.nodeId ? item.nodeId === node.nodeId : item.name === node.name;
            });
            return resolveEntryStakeM(node, true) ?? resolveEntryStakeM(configured, true);
          }
          vmsPanel.mount(card, {
            prevStakeM: vmsStake(prior), nextStakeM: vmsStake(e),
            nextStation: e.name, direction: getPatrolIncomingDirection(currentRun, e)
          }, confirmStation);
        }
        root.appendChild(card);
      }

      entries.forEach(function (entry, idx) {
        try {
          renderTimelineEntry(entry, idx);
        } catch (error) {
          if (global.console && typeof global.console.error === "function") global.console.error("巡查卡片渲染失败", error);
          var fallbackCard = document.createElement("article");
          fallbackCard.className = "card pr-acc-expanded";
          var fallbackTitle = document.createElement("strong");
          fallbackTitle.textContent = ((entry && entry.name) || "节点") + " · 卡片加载失败";
          var retry = document.createElement("button");
          retry.type = "button";
          retry.className = "btn btn-sm btn-outline";
          retry.textContent = "重试";
          retry.addEventListener("click", rerender);
          fallbackCard.appendChild(fallbackTitle);
          fallbackCard.appendChild(retry);
          root.appendChild(fallbackCard);
        }
      });

      if (shift) {
        syncTopTripStatusBadge(shift);
        syncTopPatrolDirection(currentRun);
      }
      // 本趟已结束（isEnded === true）：动态读取项目配置方向提供 2 个大按钮快速开启下一趟
      if (isRunFinished) {
        var finSum = getShiftTripStatusSummary(shift || currentRun);
        var nextTripNo = Math.max(2, (finSum.tripNo || 1) + 1);
        var finBox = document.createElement("div");
        finBox.style.cssText = "display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--surface-2, rgba(148,163,184,0.06));";
        var finHint = document.createElement("div");
        finHint.className = "text-muted";
        finHint.style.cssText = "font-size:12px;text-align:center;";
        finHint.textContent = "本趟巡查已结束，可一键开始第" + nextTripNo + "趟巡查";
        var finGrid = document.createElement("div");
        finGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
        getDepartureOptions(currentRun).forEach(function (opt) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "btn btn-primary";
          b.style.cssText = "min-height:48px;font-size:13.5px;font-weight:700;border-radius:10px;justify-content:center;";
          b.textContent = "开始第" + nextTripNo + "趟 · " + opt.label + " " + opt.arrow;
          b.addEventListener("click", function () {
            var nextTpl = resolveDepartureTemplate(tpls, opt.kind);
            if (!nextTpl) return;
            selectDeparturePreset(opt.kind);
            var newRun = createRunFromTemplate(nextTpl, shift || currentRun);
            if (!saveNewPatrolRun(newRun)) return;
            sharedSelectedRunId = newRun.id;
            sharedExpandedEntryId = (newRun.entries[0] && newRun.entries[0].entryId) || "";
            if (onChanged) onChanged();
            rerender();
          });
          finGrid.appendChild(b);
        });
        finBox.appendChild(finHint);
        finBox.appendChild(finGrid);
        root.appendChild(finBox);
      }

      // 无中心站线性路线且全部待办已清空时的极简兜底卡（带 baseNodeId 的路线已由引擎直接输出 return_base 卡）
      if (!isRunFinished && patrolProg.nextPendingIdx < 0) {
        var emptyNextCard = document.createElement("div");
        emptyNextCard.className = "pr-inline-node-card is-empty-fallback";
        var enh = document.createElement("div");
        enh.className = "pr-inline-head";
        var ent = document.createElement("strong");
        ent.className = "pr-inline-title";
        ent.textContent = "当前方向待办已清空";
        if (moveSkipFocus === true) skipFocusTarget = ent;
        enh.appendChild(ent);
        emptyNextCard.appendChild(enh);

        var eOpsFb = document.createElement("div");
        eOpsFb.className = "pr-inline-ops pr-continue-actions";
        if (engineState && engineState.canReturnBase) {
          var baseInfoFb = resolveBaseStationMeta(currentRun, tpls);
          var retBtn = document.createElement("button");
          retBtn.type = "button";
          retBtn.className = "btn btn-sm btn-primary pr-mini-btn";
          retBtn.textContent = "回" + baseInfoFb.name;
          retBtn.addEventListener("click", function () {
            var retEntry = createReturnBaseEntry(engineState.currentDir, currentRun, tpls);
            currentRun.entries.push(retEntry);
            sharedExpandedEntryId = retEntry.entryId;
            currentRun.updatedAt = Date.now();
            App.CustomDB.savePatrolRouteRun(currentRun);
            rerender();
          });
          eOpsFb.appendChild(retBtn);
        }
        var tempStopBtn = document.createElement("button");
        tempStopBtn.type = "button";
        tempStopBtn.className = "btn btn-outline pr-continue-action";
        tempStopBtn.textContent = "+ 临时下收费站";
        tempStopBtn.addEventListener("click", function () {
          openInsertEntryModal(currentRun.entries.length, currentRun, rerender);
        });
        eOpsFb.appendChild(tempStopBtn);

        var handoverEndBtn = document.createElement("button");
        handoverEndBtn.type = "button";
        handoverEndBtn.className = "btn btn-outline pr-continue-action pr-continue-exit";
        handoverEndBtn.textContent = "现场交接结束本趟";
        handoverEndBtn.addEventListener("click", function () {
          afterSegmentCheck(function () {
            App.UI.confirmDialog(
              "现场交接结束本趟？",
              "确认在当前位置直接交接并闭环结束本趟巡查吗？",
              { confirmText: "确认结束" }
            ).then(function (ok) {
              if (!ok) return;
              if (handoverEndPatrolRun(currentRun, onChanged, rerender)) {
                App.UI.showToast("已完成现场交接并结束本趟巡查", "success");
              }
            });
          });
        });
        eOpsFb.appendChild(handoverEndBtn);
        emptyNextCard.appendChild(eOpsFb);
        root.appendChild(emptyNextCard);
      }

      if (trackIssuesOn && issueAssign.unassigned.length > 0) {
        details.push(renderUnassignedIssues);
      }
      function renderUnassignedIssues() {
        var unIssDet = document.createElement("details");
        unIssDet.className = "pr-rel-bar";
        var unIssSum = document.createElement("summary");
        unIssSum.textContent = "待定位事件（" + issueAssign.unassigned.length + "）· 点此查看/插入";
        unIssDet.appendChild(unIssSum);
        var unIssBody = document.createElement("div");
        unIssBody.className = "pr-rel-body";
        issueAssign.unassigned.slice(0, 12).forEach(function (ev) {
          var row = document.createElement("div"); row.className = "pr-inline-cons-row is-issue";
          var txt = document.createElement("span"); txt.className = "pr-inline-cons-txt";
          txt.textContent = (ev.stake ? (ev.stake + " · ") : "") + String(ev.description || "").slice(0, 32);
          var ops = document.createElement("div"); ops.className = "pr-inline-ops";
          var insB = document.createElement("button"); insB.type = "button"; insB.className = "btn btn-sm btn-outline pr-mini-btn"; insB.textContent = "插入记录";
          insB.addEventListener("click", function () { insertIssueEntry(currentRun, ev, activeEntryIdx, rerender); });
          ops.appendChild(insB);
          row.appendChild(txt); row.appendChild(ops);
          unIssBody.appendChild(row);
        });
        unIssDet.appendChild(unIssBody);
        root.appendChild(unIssDet);
      }
      details.push(renderPendingConstruction);
      function renderPendingConstruction() {
      // 本班待检与长期施工：兼容跨午夜班次日期。
      var realTodayStr = formatIsoWithOffset(nowScopeMs).slice(0, 10);
      var realTomorrowStr = formatIsoWithOffset(nowScopeMs + 86400000).slice(0, 10);
      var shiftPendingSites = allSites.filter(function (cs) {
        if (!cs) return false;
        if (constructionChecks?.getConstructionState?.(cs) === "pending") return true;
        if (cs.isLongTerm || /长期/.test(String(cs.termType || ""))) return true;
        if (cs.status === "待整改" || cs.entryStatus === "已进场" || cs.stage === "布设中" || cs.exitStatus === "正在撤场") return true;
        var sched = String(cs.schedule || "");
        if (!sched) return true;
        if (sched.indexOf(curShiftDate) !== -1 || sched.indexOf(realTodayStr) !== -1 || sched.indexOf(realTomorrowStr) !== -1) return true;
        return cs.entryStatus === "未进场" || !cs.entryStatus;
      });
      if (shiftPendingSites.length > 0) {
        var MID_STAKE_M = 2677790;
        var tripKindNow = detectRouteKindFromName(currentRun.templateName) || detectShiftRouteKind() || "gz_first";
        var isGzStart = tripKindNow !== "gx_first";
        var legs3 = isGzStart
          ? [
              { key: "l1", title: "第 1 段 · 广州↑（龙甫 → 云东海）", dir: "广州方向", asc: true, items: [] },
              { key: "l2", title: "第 2 段 · 广西↓（云东海 → 黄田）", dir: "广西方向", asc: false, items: [] },
              { key: "l3", title: "第 3 段 · 广州↑（黄田 → 龙甫）", dir: "广州方向", asc: true, items: [] }
            ]
          : [
              { key: "l1", title: "第 1 段 · 广西↓（龙甫 → 黄田）", dir: "广西方向", asc: false, items: [] },
              { key: "l2", title: "第 2 段 · 广州↑（黄田 → 云东海）", dir: "广州方向", asc: true, items: [] },
              { key: "l3", title: "第 3 段 · 广西↓（云东海 → 龙甫）", dir: "广西方向", asc: false, items: [] }
            ];
        var unknownBucket = [];
        var pCtxNow = deriveCurrentPatrolContext(currentRun, bounds);
        var nextActiveEntry = (activeEntryIdx >= 0 && entries[activeEntryIdx]) ? entries[activeEntryIdx] : null;
        var nextStationStakeM = nextActiveEntry ? resolveEntryStakeM(nextActiveEntry) : null;
        var pinnedUpNext = [];
        var pinnedIdSet = new Set();

        // 计算「当前巡查方向前方即将到达」的施工并按距当前站由近到远自动置顶
        if (pCtxNow && pCtxNow.currentDirection) {
          var curDirLbl = dirToLabel(pCtxNow.currentDirection);
          var isCurAsc = curDirLbl === "广州方向";
          var refStakeM = pCtxNow.prevStakeM !== null ? pCtxNow.prevStakeM : MID_STAKE_M;
          shiftPendingSites.forEach(function (cs) {
            var dLbl = dirToLabel(cs.direction || "");
            if (dLbl !== curDirLbl && dLbl !== "双向") return;
            var ps = parsedStakes.get(cs);
            if (ps.all.length === 0) return;
            var coneM = isCurAsc ? Math.min.apply(null, ps.all) : Math.max.apply(null, ps.all);
            var delta = isCurAsc ? (coneM - refStakeM) : (refStakeM - coneM);
            if (delta >= -500) {
              var inCurrentLeg = false;
              if (nextStationStakeM !== null) {
                var lo = Math.min(refStakeM, nextStationStakeM);
                var hi = Math.max(refStakeM, nextStationStakeM);
                inCurrentLeg = (coneM >= lo - 500 && coneM <= hi + 500);
              }
              pinnedUpNext.push({ cs: cs, distM: Math.max(0, delta), inCurrentLeg: inCurrentLeg, coneM: coneM });
            }
          });
          pinnedUpNext.sort(function (a, b) {
            if (a.inCurrentLeg !== b.inCurrentLeg) return a.inCurrentLeg ? -1 : 1;
            return a.distM - b.distM;
          });
          pinnedUpNext.forEach(function (x) { pinnedIdSet.add(String(x.cs.id)); });
        }

        shiftPendingSites.forEach(function (cs) {
          if (pinnedIdSet.has(String(cs.id))) return;
          var parsedS = parsedStakes.get(cs);
          var dLbl = dirToLabel(cs.direction || "");
          if (parsedS.all.length === 0 || (dLbl !== "广州方向" && dLbl !== "广西方向")) {
            unknownBucket.push(cs);
            return;
          }
          var sFirst = parsedS.all[0];
          var sLo = Math.min.apply(null, parsedS.all);
          var sHi = Math.max.apply(null, parsedS.all);
          var isCrossMid = sLo < MID_STAKE_M && sHi > MID_STAKE_M;
          var targetLeg = 0;
          if (isGzStart) {
            if (dLbl === "广西方向") targetLeg = 1;
            else targetLeg = sFirst >= MID_STAKE_M ? 0 : 2;
          } else {
            if (dLbl === "广州方向") targetLeg = 1;
            else targetLeg = sFirst <= MID_STAKE_M ? 0 : 2;
          }
          legs3[targetLeg].items.push({ cs: cs, startM: sFirst, crossMid: isCrossMid });
        });
        legs3.forEach(function (lg) {
          lg.items.sort(function (a, b) {
            return lg.asc ? (a.startM - b.startM) : (b.startM - a.startM);
          });
        });

        function resolveTrueStageLabel(cs) {
          var state = constructionChecks?.getConstructionState?.(cs);
          if (state) {
            var badge = constructionChecks.getDisplayStatusBadge(cs);
            var stateClasses = { pending: "is-setup", setup: "is-setup", rectify: "is-rectify", exiting: "is-exiting" };
            return { label: badge.label, cls: stateClasses[state] || "", tone: badge.tone };
          }
          if (cs.status === "已结束" || cs.exitStatus === "已撤场" || cs.stage === "已撤场") return { label: "已撤场", cls: "is-ended", tone: "neutral" };
          if (cs.status === "待整改" || cs.stage === "整改") return { label: "待整改", cls: "is-rectify", tone: "danger" };
          if (cs.exitStatus === "正在撤场" || cs.stage === "撤场中" || cs.stage === "正在撤场") return { label: "撤场中", cls: "is-exiting", tone: "warning" };
          if (cs.stage === "布设中") return { label: "布设中", cls: "is-setup", tone: "info" };
          if (cs.entryStatus === "未进场" && !cs.stage) return { label: "计划", cls: "is-setup", tone: "neutral" };
          return { label: cs.stage || cs.status || "在施", cls: "", tone: "primary" };
        }

        var pcModPend = App.Modules && App.Modules["patrol-checks"];
        var nextUpAssigned = false;

        function renderSiteCardV2(cs, crossMid, legDir, pinMeta) {
          var stInfo = resolveTrueStageLabel(cs);
          var cardEl = document.createElement("div");
          cardEl.className = "pr-site-card-v2 " + stInfo.cls + (pinMeta && pinMeta.inCurrentLeg ? " is-up-next" : "");
          var hR = document.createElement("div"); hR.className = "pr-leg-cons-head";
          var lR = document.createElement("div"); lR.className = "badge-row";
          if (pinMeta && pinMeta.inCurrentLeg) {
            lR.appendChild(App.UI.createBadge("轮到检查 · 置顶", "danger"));
            nextUpAssigned = true;
          } else if (pinMeta && !nextUpAssigned) {
            lR.appendChild(App.UI.createBadge("即将到达", "primary"));
            nextUpAssigned = true;
          }
          if (cs.stake) lR.appendChild(App.UI.createBadge(cs.stake, "primary"));
          var tS = document.createElement("strong"); tS.className = "pr-leg-cons-title";
          tS.textContent = String(cs.content || cs.title || cs.project || cs.name || "涉路施工");
          lR.appendChild(tS);
          hR.appendChild(lR);
          var rBadges = document.createElement("div"); rBadges.className = "badge-row";
          rBadges.appendChild(App.UI.createBadge(stInfo.label, stInfo.tone));
          if (cs.isLongTerm || /长期/.test(String(cs.termType || ""))) {
            rBadges.appendChild(App.UI.createBadge("长期", "warning"));
          }
          hR.appendChild(rBadges);
          cardEl.appendChild(hR);

          // 信息胶囊栏（方向、占用车道、施工时间、负责人/安全员、单位、跨段/越界提醒，空值自动隐藏）
          var pillBar = document.createElement("div"); pillBar.className = "pr-site-pills";
          function addPill(txt, cls, href) {
            if (!txt) return;
            var el = document.createElement(href ? "a" : "span");
            el.className = "pr-site-pill" + (cls ? (" " + cls) : "");
            el.textContent = txt;
            if (href) { el.href = href; el.style.textDecoration = "none"; }
            pillBar.appendChild(el);
          }
          var dTxt = dirToLabel(cs.direction || legDir || "");
          if (dTxt === "广州方向") addPill("往广州 ↑", "is-gz");
          else if (dTxt === "广西方向") addPill("往广西 ↓", "is-gx");
          pcModPend?.appendConstructionLanePills?.(pillBar, cs);
          var timeVal = String(cs.schedule || cs.timeRange || cs.workTime || "").trim();
          if (timeVal) addPill(timeVal.replace(curShiftDate, "今日").replace(/[—–]/g, "-").replace("今日-", "今日 "));
          pcModPend?.appendConstructionContact?.(pillBar, cs);
          if (crossMid) addPill("跨段", "is-warn");
          var oor = detectOutOfRangeStakeTag(cs.stake, bounds.minM, bounds.maxM, parsedStakes.get(cs));
          if (oor) addPill(oor, "is-warn");
          if (pillBar.childNodes.length > 0) cardEl.appendChild(pillBar);

          var barR = document.createElement("div");
          barR.className = "pr-leg-action-bar";
          pcModPend?.appendConstructionActionButtons?.(barR, cs, {
            afterEntryId: entries[activeEntryIdx - 1]?.entryId,
            onDone: rerender,
            moreActions: [
              ["复制明细", function () {
                var detail = [dTxt, cs.stake, cs.title || cs.content, cs.lanes, timeVal, cs.contractor].filter(Boolean).join(" · ");
                App.Utils.copyText(detail).then(function (ok) { App.UI.showToast(ok ? "已复制明细" : "复制失败", ok ? "success" : "warning"); });
              }],
              ["编辑", function () { pcModPend.openConstructionModal(cs); }],
              ["删除", function () {
                App.UI.confirmDialog("删除施工记录", "确认删除「" + (cs.stake || "") + " " + (cs.title || "") + "」？", { confirmText: "确认删除", danger: true }).then(function (ok) {
                  if (!ok) return;
                  var data = App.getData ? App.getData() : null;
                  if (data && Array.isArray(data.constructionSites)) {
                    data.constructionSites = data.constructionSites.filter(function (site) { return site && site.id !== cs.id; });
                    if (App.commitData()) rerender();
                  }
                });
              }]
            ]
          });
          cardEl.appendChild(barR);
          return cardEl;
        }

        var pendingBox = document.createElement("div");
        pendingBox.className = "section-stack pr-3leg-wrap";
        if (pinnedUpNext.length > 0) {
          var pinGroup = document.createElement("div");
          pinGroup.className = "pr-3leg-group is-pin-top";
          var pinHead = document.createElement("div");
          pinHead.className = "pr-3leg-head";
          var pinTitle = document.createElement("span");
          pinTitle.textContent = "前方即将到达 · 优先检查（按当前方向自动置顶）";
          pinHead.appendChild(pinTitle);
          pinHead.appendChild(App.UI.createBadge(pinnedUpNext.length + " 处", "danger"));
          pinGroup.appendChild(pinHead);
          pinnedUpNext.forEach(function (it) {
            details.push(function () {
              pinGroup.appendChild(renderSiteCardV2(it.cs, false, pCtxNow ? pCtxNow.currentDirection : "", it));
            });
          });
          pendingBox.appendChild(pinGroup);
        }
        legs3.forEach(function (lg) {
          if (lg.items.length === 0) return;
          var gEl = document.createElement("div");
          gEl.className = "pr-3leg-group";
          var gHead = document.createElement("div");
          gHead.className = "pr-3leg-head";
          var gTitle = document.createElement("span");
          gTitle.textContent = lg.title;
          var gCnt = App.UI.createBadge(lg.items.length + " 处", "primary");
          gHead.appendChild(gTitle);
          gHead.appendChild(gCnt);
          gEl.appendChild(gHead);
          lg.items.forEach(function (it) {
            details.push(function () { gEl.appendChild(renderSiteCardV2(it.cs, it.crossMid, lg.dir, null)); });
          });
          pendingBox.appendChild(gEl);
        });
        if (unknownBucket.length > 0) {
          var uEl = document.createElement("div");
          uEl.className = "pr-3leg-group";
          var uHead = document.createElement("div");
          uHead.className = "pr-3leg-head";
          var uTitle = document.createElement("span"); uTitle.textContent = "待补充方向/桩号";
          uHead.appendChild(uTitle);
          uHead.appendChild(App.UI.createBadge(unknownBucket.length + " 处", "warning"));
          uEl.appendChild(uHead);
          unknownBucket.forEach(function (cs) {
            details.push(function () { uEl.appendChild(renderSiteCardV2(cs, false, "")); });
          });
          pendingBox.appendChild(uEl);
        }
        root.appendChild(pendingBox);
      }
      }
      if (skipFocusTarget) {
        skipFocusTarget.tabIndex = -1;
        skipFocusTarget.focus();
      }
      if (details.length) nextFrame(function () { nextFrame(fillDetailBatch); });
    }

    rerender();
    container.appendChild(root);
  }

  function renderInlineTimeline(container, shift) {
    renderAccordionTimeline(container, { inModal: false, shift: shift });
  }

  function openPatrolRouteModal() {
    var activeView = "timeline";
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

    function renderTemplatesView() {
      contentBox.textContent = "";
      var tpls = loadTemplates();
      var topRow = document.createElement("div"); topRow.className = "pr-toolbar";
      var impGz = document.createElement("button"); impGz.type = "button"; impGz.className = "btn btn-sm btn-outline"; impGz.textContent = "导入：先往广州";
      impGz.addEventListener("click", function () {
        App.CustomDB.savePatrolRouteTemplate(buildExampleTemplate("gz_first"));
        App.UI.showToast("已导入「先往广州（云东海→黄田）」", "success");
        renderTemplatesView();
      });
      var impGx = document.createElement("button"); impGx.type = "button"; impGx.className = "btn btn-sm btn-outline"; impGx.textContent = "导入：先往广西";
      impGx.addEventListener("click", function () {
        App.CustomDB.savePatrolRouteTemplate(buildExampleTemplate("gx_first"));
        App.UI.showToast("已导入「先往广西（黄田→云东海）」", "success");
        renderTemplatesView();
      });
      topRow.appendChild(impGz); topRow.appendChild(impGx);
      contentBox.appendChild(topRow);

      var tplNote = document.createElement("div");
      tplNote.className = "text-muted";
      tplNote.style.cssText = "font-size:12px;line-height:1.45;";
      tplNote.textContent = "默认每趟各收费站 1 次、服务区每区 1 次；特殊情况请在当班手动添加临时下站";
      contentBox.appendChild(tplNote);

      if (tpls.length === 0) {
        contentBox.appendChild(App.UI.createEmptyState("暂无路线模板", "点击上方按钮导入「先往广州」或「先往广西」路线框架。"));
        return;
      }
      tpls.forEach(function (tpl) {
        var card = document.createElement("div"); card.className = "card pr-tpl-card";
        var head = document.createElement("div"); head.className = "card-header";
        var title = document.createElement("strong"); title.textContent = cleanTemplateDisplayName(tpl.name) + "（" + (tpl.nodes ? tpl.nodes.length : 0) + " 节点）";
        var ops = document.createElement("div"); ops.className = "badge-row";
        var dups = detectDuplicateTemplateStops(tpl);
        if (dups.length > 0) {
          var dupBtn = document.createElement("button"); dupBtn.type = "button";
          dupBtn.className = "btn btn-sm btn-outline pr-mini-btn";
          dupBtn.textContent = "含重复停靠站 · 一键去重";
          dupBtn.addEventListener("click", function () {
            App.CustomDB.savePatrolRouteTemplate(deduplicateTemplate(tpl));
            App.UI.showToast("已完成模板去重", "success");
            renderTemplatesView();
          });
          ops.appendChild(dupBtn);
        }
        var startBtn = document.createElement("button"); startBtn.type = "button"; startBtn.className = "btn btn-sm btn-primary pr-mini-btn"; startBtn.textContent = "以此开趟";
        startBtn.addEventListener("click", function () {
          var run = createRunFromTemplate(tpl, getActivePatrolShiftContext());
          if (!saveNewPatrolRun(run)) return;
          sharedSelectedRunId = run.id;
          sharedExpandedEntryId = (run.entries[0] && run.entries[0].entryId) || "";
          switchView("timeline");
        });
        var delBtn = document.createElement("button"); delBtn.type = "button"; delBtn.className = "btn btn-sm btn-danger-outline pr-mini-btn"; delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除路线模板", "确认删除「" + cleanTemplateDisplayName(tpl.name) + "」？", { confirmText: "确认删除", danger: true }).then(function (ok) {
            if (!ok) return;
            App.CustomDB.deletePatrolRouteTemplate(tpl.id);
            renderTemplatesView();
          });
        });
        ops.appendChild(startBtn); ops.appendChild(delBtn);
        head.appendChild(title); head.appendChild(ops);
        card.appendChild(head);
        var hdr = document.createElement("div"); hdr.className = "text-muted"; hdr.style.fontSize = "12px";
        hdr.textContent = "抬头：" + ((tpl.headerRouteLines || []).join(" / ") || "未填");
        card.appendChild(hdr);
        contentBox.appendChild(card);
      });
    }

    function renderContent() {
      contentBox.textContent = "";
      if (activeView === "templates") renderTemplatesView();
      else renderAccordionTimeline(contentBox, { inModal: true });
    }
    function switchView(v) {
      activeView = v;
      btnTl.classList.toggle("is-active", v === "timeline");
      btnTp.classList.toggle("is-active", v === "templates");
      renderContent();
    }
    btnTl.addEventListener("click", function () { switchView("timeline"); });
    btnTp.addEventListener("click", function () { switchView("templates"); });
    renderContent();

    App.UI.openModal({
      title: "巡查路线打卡与记录",
      subtitle: "《广东省公路路政巡查记录表》",
      bodyEl: body,
      fullscreen: true,
      onClose: function () {
        if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
      }
    });
  }

  function syncTopPatrolDirection(run) {
    var pill = document.querySelector(".shift-locked-main .shift-dir-pill");
    var direction = getActivePatrolDirection(run);
    if (!pill || !direction) return;
    var side = patrolDirectionSide(getPatrolDirectionConfig(run), direction);
    if (!side) return;
    var label = shortDirLabel(direction);
    pill.textContent = label + (side === 1 ? " ↑" : " ↓");
    pill.classList.toggle("is-gz", side === 1);
    pill.classList.toggle("is-gx", side === -1);
    pill.classList.toggle("is-switchable", !hasPatrolCheckins(run));
    pill.setAttribute("aria-label", "切换本趟出发方向，当前：" + label);
  }

  function syncTopTripStatusBadge(shift) {
    if (!global.document || !global.document.querySelector) return;
    var el = global.document.querySelector("[data-trip-status-badge='1']");
    if (!el) return;
    var sum = getShiftTripStatusSummary(shift);
    el.textContent = sum.label;
    el.className = "pr-status-tag " + (sum.statusKey === "active" ? "is-active" : "is-idle");
  }

  function getShiftTripStatusSummary(shiftId, shiftDate, shiftType, acceptedAt) {
    var shift = shiftId && typeof shiftId === "object" ? shiftId : {
      shiftId: shiftId, shiftDate: shiftDate, shiftType: shiftType, acceptedAt: acceptedAt
    };
    var matched = selectShiftRuns(loadRuns(), shift);
    if (matched.length === 0) {
      return { tripNo: 1, statusKey: "idle", label: "第1趟巡查未开始" };
    }
    var sorted = matched.slice().sort(comparePatrolRunStarts);
    var activeIdx = sorted.findIndex(function (run) { return run.status === "active" && run.id === sharedSelectedRunId; });
    if (activeIdx < 0) {
      for (var i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i].status === "active") { activeIdx = i; break; }
      }
    }
    if (activeIdx >= 0) {
      var actRun = sorted[activeIdx];
      var hasChecked = Array.isArray(actRun.entries) && actRun.entries.some(function (e) { return e && !e.skipped && e.arrivedAt; });
      return {
        tripNo: activeIdx + 1,
        statusKey: "active",
        label: "第" + (activeIdx + 1) + "趟巡查" + (hasChecked ? "进行中" : "未开始")
      };
    }
    return { tripNo: sorted.length, statusKey: "finished", label: "第" + sorted.length + "趟巡查已结束" };
  }

  App.PatrolRouteUI = {
    getPatrolStations: getPatrolStations,
    getPatrolStationId: getPatrolStationId,
    getSegmentDirectionOptions: getSegmentDirectionOptions,
    locatePatrolSegment: locatePatrolSegment,
    getPatrolStationSettings: getPatrolStationSettings,
    getShiftTripStatusSummary: getShiftTripStatusSummary,
    getActivePatrolDirection: getActivePatrolDirection,
    getDepartureOptions: getDepartureOptions,
    hasPatrolCheckins: hasPatrolCheckins,
    toggleUnstartedDeparture: toggleUnstartedDeparture,
    BASE_TEMPLATES: BASE_TEMPLATES,
    TOLL_GATE_MODES: TOLL_GATE_MODES,
    SERVICE_AREA_TPL: SERVICE_AREA_TPL,
    SPECIAL_CHECK_TEMPLATES: SPECIAL_CHECK_TEMPLATES,
    EXTRA_TEMPLATES: EXTRA_TEMPLATES,
    EQUIPMENT_FIELDS: EQUIPMENT_FIELDS,
    buildExampleTemplate: buildExampleTemplate,
    cleanTemplateDisplayName: cleanTemplateDisplayName,
    detectRouteKindFromName: detectRouteKindFromName,
    detectShiftRouteKind: detectShiftRouteKind,
    sortConstructionsByDirection: sortConstructionsByDirection,
    detectOutOfRangeStakeTag: detectOutOfRangeStakeTag,
    formatIsoWithOffset: formatIsoWithOffset,
    formatCNTime: formatCNTime,
    renderNodeNoteTemplate: renderNodeNoteTemplate,
    resolveActionTemplate: resolveActionTemplate,
    hydrateEntryTimes: hydrateEntryTimes,
    syncLegacyTimeFields: syncLegacyTimeFields,
    applySlotTimeWithCascade: applySlotTimeWithCascade,
    computeEffectiveDirections: computeEffectiveDirections,
    matchLegRecords: matchLegRecords,
    exportPatrolRunText: exportPatrolRunText,
    exportShiftReportText: exportShiftReportText,
    getActiveRun: getActiveRun,
    recordConstructionCheckForDuty: recordConstructionCheckForDuty,
    getActiveRunBadge: getActiveRunBadge,
    resolveEntryStakeM: resolveEntryStakeM,
    previewEntryNote: previewEntryNote,
    relocateSkippedEntry: relocateSkippedEntry,
    undoRelocatedEntry: undoRelocatedEntry,
    detectDuplicateTemplateStops: detectDuplicateTemplateStops,
    deduplicateTemplate: deduplicateTemplate,
    isRealUturnNode: isRealUturnNode,
    getShortStationLabel: getShortStationLabel,
    sanitizeNoteForDisplay: sanitizeNoteForDisplay,
    buildShiftTimeIso: buildShiftTimeIso,
    parseMonitorAlertText: parseMonitorAlertText,
    normalizeStopKey: normalizeStopKey,
    buildRequiredStopKeys: buildRequiredStopKeys,
    planRemainingPatrolNodes: planRemainingPatrolNodes,
    evaluateReturnToBaseGate: evaluateReturnToBaseGate,
    createReturnBaseEntry: createReturnBaseEntry,
    recomputeDynamicNextEntry: recomputeDynamicNextEntry,
    isRealStationEntry: isRealStationEntry,
    computePatrolProgress: computePatrolProgress,
    getActiveRunId: getActiveRunId,
    isIssueClosedStatus: isIssueClosedStatus,
    isIssueInRunScope: isIssueInRunScope,
    classifyIssueEventKind: classifyIssueEventKind,
    buildPatrolTimelineItems: buildPatrolTimelineItems,
    groupConstructionsInto3Legs: groupConstructionsInto3Legs,
    deriveSquadLiveStatus: deriveSquadLiveStatus,
    buildConstructionGroupMessage: buildConstructionGroupMessage,
    openConstructionStatusCopyDialog: openConstructionStatusCopyDialog,
    assignConstructionsToLegs: assignConstructionsToLegs,
    validatePatrolCheckinGuard: validatePatrolCheckinGuard,
    validateEndTimeGuard: validateEndTimeGuard,
    deriveCurrentPatrolContext: deriveCurrentPatrolContext,
    validateStakeAgainstLeg: validateStakeAgainstLeg,
    bindInlineStakeLegGuard: bindInlineStakeLegGuard,
    confirmStakeLegGuard: confirmStakeLegGuard,
    getAllowedTollGateModes: getAllowedTollGateModes,
    loadTollModesByShift: loadTollModesByShift,
    saveTollModesByShift: saveTollModesByShift,
    loadTimeRangeModes: loadTimeRangeModes,
    saveTimeRangeModes: saveTimeRangeModes,
    openTollModesByShiftModal: openTollModesByShiftModal,
    predictNextNode: predictNextNode,
    buildVisitedSets: buildVisitedSets,
    dedupeRedundantSkippedEntries: dedupeRedundantSkippedEntries,
    formatSquadLiveStatusInfo: formatSquadLiveStatusInfo,
    updateSquadLiveStatusFromEntry: updateSquadLiveStatusFromEntry,
    buildNodesSummary: buildNodesSummary,
    buildLeaderLiveSnapshot: buildLeaderLiveSnapshot,
    createRunFromTemplate: createRunFromTemplate,
    archiveActiveRunsForShift: archiveActiveRunsForShift,
    confirmShiftSegmentTasks: confirmShiftSegmentTasks,
    startFreshRunForShift: startFreshRunForShift,
    renderInlineTimeline: renderInlineTimeline,
    renderAccordionTimeline: renderAccordionTimeline,
    resolveBaseStationMeta: resolveBaseStationMeta,
    buildEngineRouteConfig: buildEngineRouteConfig,
    buildEngineLogsFromRun: buildEngineLogsFromRun,
    deriveRunPatrolEngineState: deriveRunPatrolEngineState,
    syncNextPendingEntryFromEngine: syncNextPendingEntryFromEngine,
    handoverEndPatrolRun: handoverEndPatrolRun,
    repairPatrolRunEntries: repairPatrolRunEntries,
    repairActiveRunOnLoad: repairActiveRunOnLoad,
    openPatrolRouteModal: openPatrolRouteModal
  };
})(window);
