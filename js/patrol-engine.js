/**
 * 巡查路线核心状态推导引擎（纯函数模块，零 DOM 依赖，零本地存储读写）。
 *
 * 设计目标：
 * 1. 所有巡查状态仅由中队路线配置（routeConfig）与本趟原子事件日志（logs）唯一确定性推导；
 * 2. 跳过不豁免：跳过后继续前进，返程顺路补查优先按行驶顺序安排，剩余点位在常规站清空后补查；
 * 3. 中心站兜底归队：depart 仅代表出发，无论中途掉头多少次，只要未触发 return_base 或 handover_end，清空常规与待补查站后必输出归队兜底卡（mode: "return_base"）；
 * 4. 事故现场交接班：支持从非 baseNodeId 锚点或任意桩号序位出发顺延后续站点，并支持 handover_end 现场直接闭环；
 * 5. 多中队配置驱动：零硬编码任何真实站名、方向名、桩号或中队参数。
 */
(function (global, factory) {
  "use strict";

  var exported = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (global) {
    var App = (global.LuzhengApp = global.LuzhengApp || {});
    App.PatrolEngine = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var DEFAULT_LINE_ID = "main";

  /**
   * 规范化方向映射表，兼容以下配置写法：
   * 1) { asc: "往甲", desc: "往乙" }
   * 2) ["往甲", "往乙"]
   * 3) { "往甲": { step: 1, opposite: "往乙", lineId: "main" }, ... }
   * 另支持 routeConfig.lineDirections 按走廊/支线分别定义方向对。
   *
   * @param {object} routeConfig - 路线配置对象
   * @returns {Object<string, { step: number, opposite: string | null, lineId: string | null }>} 方向元数据表
   */
  function buildDirectionMetaMap(routeConfig) {
    var map = Object.create(null);

    function registerPair(pair, lineId) {
      if (!pair) return;
      if (Array.isArray(pair) && pair.length >= 2) {
        var ascArr = String(pair[0] || "").trim();
        var descArr = String(pair[1] || "").trim();
        if (ascArr && descArr) {
          map[ascArr] = { step: 1, opposite: descArr, lineId: lineId || null };
          map[descArr] = { step: -1, opposite: ascArr, lineId: lineId || null };
        }
        return;
      }
      if (typeof pair === "object") {
        if (typeof pair.asc === "string" && typeof pair.desc === "string") {
          var ascName = pair.asc.trim();
          var descName = pair.desc.trim();
          if (ascName && descName) {
            map[ascName] = { step: 1, opposite: descName, lineId: lineId || null };
            map[descName] = { step: -1, opposite: ascName, lineId: lineId || null };
          }
          return;
        }
        Object.keys(pair).forEach(function (dirKey) {
          var item = pair[dirKey];
          var cleanKey = String(dirKey || "").trim();
          if (!cleanKey || !item || typeof item !== "object") return;
          var stepVal = item.step === -1 || item.order === "desc" ? -1 : 1;
          var opp = typeof item.opposite === "string" && item.opposite.trim() ? item.opposite.trim() : null;
          var ln = typeof item.lineId === "string" && item.lineId.trim() ? item.lineId.trim() : lineId || null;
          map[cleanKey] = { step: stepVal, opposite: opp, lineId: ln };
        });
      }
    }

    registerPair(routeConfig && routeConfig.directions, null);

    var lineDirs = routeConfig && routeConfig.lineDirections;
    if (lineDirs && typeof lineDirs === "object") {
      Object.keys(lineDirs).forEach(function (lineId) {
        registerPair(lineDirs[lineId], String(lineId || "").trim() || DEFAULT_LINE_ID);
      });
    }

    return map;
  }

  /**
   * 规范化节点列表：补齐默认 lineId、order（兼容 stakeM 或数组下标）、方向约束等字段。
   *
   * @param {object} routeConfig - 路线配置对象
   * @returns {{ nodes: Array<object>, nodeById: Object<string, object>, baseNodeId: string | null }} 规范化节点集合
   */
  function normalizeNodes(routeConfig) {
    var rawNodes = [];
    if (routeConfig && Array.isArray(routeConfig.nodes)) {
      rawNodes = routeConfig.nodes;
    } else if (routeConfig && Array.isArray(routeConfig.corridors)) {
      routeConfig.corridors.forEach(function (corridor) {
        if (!corridor || !Array.isArray(corridor.nodes)) return;
        var cid = String(corridor.id || corridor.lineId || DEFAULT_LINE_ID).trim() || DEFAULT_LINE_ID;
        corridor.nodes.forEach(function (n) {
          rawNodes.push(Object.assign({ lineId: cid }, n));
        });
      });
    }

    var explicitBaseId =
      routeConfig && typeof routeConfig.baseNodeId === "string" && routeConfig.baseNodeId.trim()
        ? routeConfig.baseNodeId.trim()
        : null;

    var nodes = [];
    var nodeById = Object.create(null);

    rawNodes.forEach(function (raw, idx) {
      if (!raw || typeof raw !== "object") return;
      var id = String(raw.id || raw.nodeId || "").trim();
      if (!id || nodeById[id]) return;

      var lineId = String(raw.lineId || DEFAULT_LINE_ID).trim() || DEFAULT_LINE_ID;
      var order =
        typeof raw.order === "number" && Number.isFinite(raw.order)
          ? raw.order
          : typeof raw.stakeM === "number" && Number.isFinite(raw.stakeM)
          ? raw.stakeM
          : idx * 10;

      var allowedDirs = null;
      if (Array.isArray(raw.directions) && raw.directions.length > 0) {
        allowedDirs = raw.directions
          .map(function (d) {
            return String(d || "").trim();
          })
          .filter(Boolean);
      } else if (typeof raw.onlyDir === "string" && raw.onlyDir.trim()) {
        allowedDirs = [raw.onlyDir.trim()];
      } else if (typeof raw.direction === "string" && raw.direction.trim()) {
        allowedDirs = [raw.direction.trim()];
      }

      var isBase = explicitBaseId ? id === explicitBaseId : raw.type === "base";
      var type = isBase ? "base" : String(raw.type || raw.nodeType || "toll_gate").trim();

      var norm = {
        id: id,
        stationId: String(raw.stationId || "").trim(),
        name: String(raw.name || id).trim(),
        type: type,
        isBase: isBase,
        lineId: lineId,
        order: order,
        seqIndex: idx,
        stake: typeof raw.stake === "string" && raw.stake.trim() ? raw.stake.trim() : null,
        allowedDirs: allowedDirs && allowedDirs.length > 0 ? allowedDirs : null,
        isBoundary: Boolean(raw.isBoundary),
        transfer: raw.transfer && typeof raw.transfer === "object" ? raw.transfer : null
      };

      nodes.push(norm);
      nodeById[id] = norm;
      if (isBase && !explicitBaseId) {
        explicitBaseId = id;
      }
    });

    return {
      nodes: nodes,
      nodeById: nodeById,
      baseNodeId: explicitBaseId
    };
  }

  /**
   * 判断节点是否适用于当前行驶方向。
   *
   * @param {object} node - 规范化节点
   * @param {string | null} dir - 当前方向
   * @returns {boolean} 是否匹配方向
   */
  function nodeMatchesDir(node, dir) {
    if (!node.allowedDirs) return true;
    if (!dir) return true;
    return node.allowedDirs.indexOf(dir) !== -1;
  }

  /**
   * 获取指定方向对应的推进步长（+1 升序 / -1 降序）与反向名称。
   *
   * @param {Object<string, object>} dirMap - 方向元数据映射
   * @param {string | null} dir - 当前方向
   * @returns {{ step: number, opposite: string | null, lineId: string | null }} 方向步进参数
   */
  function getDirInfo(dirMap, dir) {
    if (dir && dirMap[dir]) {
      return dirMap[dir];
    }
    return { step: 1, opposite: null, lineId: null };
  }

  /**
   * 构造对外输出的 nextStop 结构。
   *
   * @param {object} node - 规范化节点
   * @param {"normal" | "resume_skip" | "return_base"} mode - 站点推送模式
   * @param {string | null} currentDir - 当前巡查方向
   * @returns {object} nextStop 描述对象
   */
  function toStopDescriptor(node, mode, currentDir) {
    return {
      nodeId: node.id,
      name: node.name,
      type: node.type,
      lineId: node.lineId,
      dir: currentDir,
      mode: mode,
      stake: node.stake,
      order: node.order
    };
  }

  /**
   * 在当前走廊与当前方向上，从游标位置向前查找下一处常规待办站点。
   * 已打卡（checked）、已跳过（skipped）以及中心站（isBase）均被严格过滤，
   * 确保常规巡段与掉头/枢纽转线后绝不重复回显已查或已跳过站点。
   *
   * @param {Array<object>} nodes - 全部规范化节点
   * @param {Object<string, object>} nodeStates - 节点实时状态表
   * @param {object} cursor - 当前游标状态
   * @param {number} step - 方向推进步长（1 或 -1）
   * @param {Array} [skippedQueue] - 可参与返程排序的待补查记录
   * @param {string} [oppositeDir] - 当前行驶方向的反向
   * @returns {object | null} 顺路的下一个常规或补查节点
   */
  function findNextRegularNode(nodes, nodeStates, cursor, step, skippedQueue, oppositeDir) {
    if (!cursor.dir || !cursor.lineId) return null;

    var candidates = nodes.filter(function (node) {
      if (node.isBase) return false;
      if (node.lineId !== cursor.lineId) return false;
      if (!nodeMatchesDir(node, cursor.dir)) return false;

      var st = nodeStates[node.id];
      if (!st || st.status === "checked") return false;
      if (st.status === "skipped" && !skippedQueue?.some(function (item) {
        return item.nodeId === node.id && item.lineId === cursor.lineId &&
          item.dir === oppositeDir;
      })) return false;

      if (cursor.order === null) return true;

      if (step > 0) {
        if (node.order > cursor.order) return true;
        if (node.order === cursor.order && cursor.allowCoLocated && node.id !== cursor.nodeId) return true;
        return false;
      }
      if (node.order < cursor.order) return true;
      if (node.order === cursor.order && cursor.allowCoLocated && node.id !== cursor.nodeId) return true;
      return false;
    });

    if (candidates.length === 0) return null;

    candidates.sort(function (a, b) {
      if (a.order !== b.order) {
        return step > 0 ? a.order - b.order : b.order - a.order;
      }
      return step > 0 ? a.seqIndex - b.seqIndex : b.seqIndex - a.seqIndex;
    });

    return candidates[0];
  }

  /**
   * 根据路线配置与本趟原子事件日志实时推导巡查状态。
   *
   * 支持的原子事件类型（log.type）：
   * - depart: 出发（支持中心站出发，或指定 anchorNodeId / nodeId / order / stakeM 从事故现场出发续巡）
   * - checkin: 站点正常打卡或补查打卡
   * - skip: 跳过站点（常规站首次跳过进入待补查队列；在 resume_skip 阶段再次手动跳过则解除待补查阻塞）
   * - uturn: 掉头或枢纽互通转线掉头（uturnType: "normal" | "hub_transfer"）
   * - return_base: 回到中心站归队闭环
   * - handover_end: 事故现场或中途交接班直接闭环结束本趟
   *
   * @param {object} routeConfig - 中队巡查路线配置
   * @param {Array<object>} logs - 本趟原子事件日志数组
   * @returns {{
   *   currentDir: string | null,
   *   nextStop: object | null,
   *   nodeStates: Object<string, object>,
   *   skippedList: Array<{ nodeId: string, name: string, dir: string | null, lineId: string, timestamp: string | number | null }>,
   *   canReturnBase: boolean,
   *   isEnded: boolean
   * }} 实时推导出的完整巡查状态
   */
  function derivePatrolState(routeConfig, logs) {
    if (!routeConfig || typeof routeConfig !== "object") {
      return {
        currentDir: null,
        nextStop: null,
        nodeStates: {},
        skippedList: [],
        canReturnBase: false,
        isEnded: false
      };
    }

    var dirMap = buildDirectionMetaMap(routeConfig);
    var norm = normalizeNodes(routeConfig);
    var nodes = norm.nodes;
    var nodeById = norm.nodeById;
    var baseNodeId = norm.baseNodeId;
    var baseNode = baseNodeId ? nodeById[baseNodeId] || null : null;

    var nodeStates = {};
    nodes.forEach(function (node) {
      nodeStates[node.id] = {
        nodeId: node.id,
        name: node.name,
        type: node.type,
        status: "pending",
        mode: node.isBase ? null : "normal",
        checkinCount: 0,
        skipCount: 0,
        uturnCount: 0,
        lastDir: null,
        lastEventType: null,
        lastTimestamp: null,
        resumeDismissed: false
      };
    });

    var eventList = Array.isArray(logs) ? logs : [];
    var hasDeparted = false;
    var departedFromNonBase = false;
    var hasPostDepartAction = false;
    var isEnded = false;

    var cursor = {
      lineId: baseNode ? baseNode.lineId : nodes[0] ? nodes[0].lineId : DEFAULT_LINE_ID,
      dir: null,
      order: baseNode ? baseNode.order : null,
      nodeId: baseNodeId,
      allowCoLocated: true
    };

    var skippedQueue = [];

    function removeFromSkippedQueue(targetId) {
      for (var i = skippedQueue.length - 1; i >= 0; i -= 1) {
        if (skippedQueue[i].nodeId === targetId) {
          skippedQueue.splice(i, 1);
        }
      }
    }

    function isInSkippedQueue(targetId) {
      for (var i = 0; i < skippedQueue.length; i += 1) {
        if (skippedQueue[i].nodeId === targetId) return true;
      }
      return false;
    }

    for (var i = 0; i < eventList.length; i += 1) {
      if (isEnded) break;
      var ev = eventList[i];
      if (!ev || typeof ev !== "object") continue;

      var evType = String(ev.type || "").trim();
      var ts = ev.timestamp !== undefined ? ev.timestamp : ev.time !== undefined ? ev.time : null;

      if (evType === "depart") {
        hasDeparted = true;
        var depDir = String(ev.dir || ev.direction || "").trim() || cursor.dir;
        var depDirInfo = getDirInfo(dirMap, depDir);

        var anchorId = String(ev.anchorNodeId || ev.nodeId || "").trim();
        var anchorNode = anchorId && nodeById[anchorId] ? nodeById[anchorId] : null;
        var explicitOrder =
          typeof ev.order === "number" && Number.isFinite(ev.order)
            ? ev.order
            : typeof ev.stakeM === "number" && Number.isFinite(ev.stakeM)
            ? ev.stakeM
            : null;

        if (anchorNode) {
          cursor.lineId = String(ev.lineId || anchorNode.lineId || DEFAULT_LINE_ID).trim() || DEFAULT_LINE_ID;
          cursor.dir = depDir;
          cursor.order = explicitOrder !== null ? explicitOrder : anchorNode.order;
          cursor.nodeId = anchorNode.id;
          // 中心站出发时允许检视同桩号服务区；非中心站（事故锚点）出发时默认直接顺延后续站点
          cursor.allowCoLocated = anchorNode.isBase ? true : Boolean(ev.includeAnchor);

          var depState = nodeStates[anchorNode.id];
          if (depState) {
            if (anchorNode.isBase) {
              depState.status = "departed";
            } else {
              departedFromNonBase = true;
            }
            depState.lastDir = depDir;
            depState.lastEventType = "depart";
            depState.lastTimestamp = ts;
          }
        } else if (explicitOrder !== null) {
          departedFromNonBase = true;
          cursor.lineId =
            String(ev.lineId || depDirInfo.lineId || cursor.lineId || DEFAULT_LINE_ID).trim() || DEFAULT_LINE_ID;
          cursor.dir = depDir;
          cursor.order = explicitOrder;
          cursor.nodeId = null;
          cursor.allowCoLocated = true;
        } else if (baseNode) {
          cursor.lineId = baseNode.lineId;
          cursor.dir = depDir;
          cursor.order = baseNode.order;
          cursor.nodeId = baseNode.id;
          cursor.allowCoLocated = true;
          nodeStates[baseNode.id].status = "departed";
          nodeStates[baseNode.id].lastDir = depDir;
          nodeStates[baseNode.id].lastEventType = "depart";
          nodeStates[baseNode.id].lastTimestamp = ts;
        } else {
          cursor.lineId = String(ev.lineId || depDirInfo.lineId || DEFAULT_LINE_ID).trim() || DEFAULT_LINE_ID;
          cursor.dir = depDir;
          cursor.order = null;
          cursor.nodeId = null;
          cursor.allowCoLocated = true;
        }
        continue;
      }

      // 若未显式记录 depart 但已有后续动作日志，按首个事件携带方向或中心站安全兜底激活行程
      if (!hasDeparted && (evType === "checkin" || evType === "skip" || evType === "uturn")) {
        hasDeparted = true;
        if (!cursor.dir) {
          var inferredDir = String(ev.dir || ev.direction || "").trim();
          if (inferredDir) cursor.dir = inferredDir;
        }
      }

      if (evType === "checkin") {
        var chkId = String(ev.nodeId || "").trim();
        var chkNode = chkId ? nodeById[chkId] : null;
        if (!chkNode) continue;

        hasPostDepartAction = true;

        // 若为中心站且显式标记归队，等价于 return_base；否则常规站点标记为已打卡
        if (chkNode.isBase && ev.isReturnBase) {
          nodeStates[chkNode.id].status = "returned";
          nodeStates[chkNode.id].mode = "return_base";
          nodeStates[chkNode.id].checkinCount += 1;
          nodeStates[chkNode.id].lastDir = cursor.dir;
          nodeStates[chkNode.id].lastEventType = "return_base";
          nodeStates[chkNode.id].lastTimestamp = ts;
          isEnded = true;
          continue;
        }

        var wasSkipped = isInSkippedQueue(chkNode.id);
        var onPath = wasSkipped && findNextRegularNode([chkNode], nodeStates, cursor,
          getDirInfo(dirMap, cursor.dir).step, skippedQueue, getDirInfo(dirMap, cursor.dir).opposite);
        removeFromSkippedQueue(chkNode.id);

        var chkState = nodeStates[chkNode.id];
        chkState.status = "checked";
        chkState.mode = wasSkipped ? "resume_skip" : "normal";
        chkState.checkinCount += 1;
        chkState.lastDir = String(ev.dir || ev.direction || cursor.dir || "").trim() || cursor.dir;
        chkState.lastEventType = "checkin";
        chkState.lastTimestamp = ts;

        // 顺路补查推进游标，队尾补查保留原走廊游标，避免把后方站点误判为前方站点。
        if (!wasSkipped || onPath) {
          if (ev.dir || ev.direction) {
            cursor.dir = String(ev.dir || ev.direction).trim();
          }
          cursor.lineId = chkNode.lineId;
          cursor.order = chkNode.order;
          cursor.nodeId = chkNode.id;
          cursor.allowCoLocated = true;
        }
        continue;
      }

      if (evType === "skip") {
        var skpId = String(ev.nodeId || "").trim();
        var skpNode = skpId ? nodeById[skpId] : null;
        if (!skpNode || skpNode.isBase) continue;

        hasPostDepartAction = true;
        var skpState = nodeStates[skpNode.id];
        var curStepForSkip = getDirInfo(dirMap, cursor.dir).step;
        var upcoming = findNextRegularNode(nodes, nodeStates, cursor, curStepForSkip, skippedQueue,
          getDirInfo(dirMap, cursor.dir).opposite);

        if (isInSkippedQueue(skpNode.id) && (ev.confirmSkip || !upcoming || upcoming.id === skpNode.id)) {
          // 已处于 resume_skip 待补查队列中，用户再次手动跳过：解除待补查阻塞，允许推进到下一待补查站或归队兜底站
          removeFromSkippedQueue(skpNode.id);
          skpState.skipCount += 1;
          skpState.resumeDismissed = true;
          skpState.lastEventType = "skip";
          skpState.lastTimestamp = ts;
        } else {
          skpState.status = "skipped";
          skpState.mode = "normal";
          skpState.skipCount += 1;
          skpState.lastDir = cursor.dir;
          skpState.lastEventType = "skip";
          skpState.lastTimestamp = ts;

          if (ev.confirmSkip) {
            skpState.resumeDismissed = true;
          } else if (!isInSkippedQueue(skpNode.id)) {
            skippedQueue.push({
              nodeId: skpNode.id,
              name: skpNode.name,
              dir: cursor.dir,
              lineId: skpNode.lineId,
              timestamp: ts
            });
          }

          cursor.lineId = skpNode.lineId;
          cursor.order = skpNode.order;
          cursor.nodeId = skpNode.id;
          cursor.allowCoLocated = true;
        }
        continue;
      }

      if (evType === "uturn") {
        hasPostDepartAction = true;
        var uturnType = ev.uturnType === "hub_transfer" ? "hub_transfer" : "normal";
        var uNodeId = String(ev.nodeId || "").trim();
        var uNode = uNodeId && nodeById[uNodeId] ? nodeById[uNodeId] : null;
        var curDirInfo = getDirInfo(dirMap, cursor.dir);

        if (uNode && nodeStates[uNode.id]) {
          nodeStates[uNode.id].uturnCount += 1;
          nodeStates[uNode.id].lastEventType = "uturn";
          nodeStates[uNode.id].lastTimestamp = ts;
        }

        var transferCfg = uturnType === "hub_transfer" && uNode && uNode.transfer ? uNode.transfer : null;
        var nextDir =
          String(ev.toDir || ev.newDir || ev.dir || ev.direction || (transferCfg && transferCfg.toDir) || "").trim() ||
          curDirInfo.opposite ||
          cursor.dir;
        var nextDirInfo = getDirInfo(dirMap, nextDir);

        var nextLineId =
          String(
            ev.toLineId ||
              (transferCfg && transferCfg.toLineId) ||
              (uturnType === "hub_transfer" && nextDirInfo.lineId) ||
              ""
          ).trim() || cursor.lineId;

        var switchedLine = nextLineId !== cursor.lineId;
        cursor.dir = nextDir;
        cursor.lineId = nextLineId;

        var targetAnchorId = String(ev.anchorNodeId || (transferCfg && transferCfg.anchorNodeId) || "").trim();
        var targetAnchorNode = targetAnchorId && nodeById[targetAnchorId] ? nodeById[targetAnchorId] : null;
        var targetOrder =
          typeof ev.anchorOrder === "number" && Number.isFinite(ev.anchorOrder)
            ? ev.anchorOrder
            : typeof ev.order === "number" && Number.isFinite(ev.order)
            ? ev.order
            : transferCfg && typeof transferCfg.anchorOrder === "number"
            ? transferCfg.anchorOrder
            : null;

        if (targetAnchorNode) {
          cursor.order = targetAnchorNode.order;
          cursor.nodeId = targetAnchorNode.id;
          cursor.allowCoLocated = true;
        } else if (targetOrder !== null) {
          cursor.order = targetOrder;
          cursor.nodeId = null;
          cursor.allowCoLocated = true;
        } else if (switchedLine) {
          // 枢纽互通转入新线路且未指定锚点时，从新线路该方向的起点开始顺延整段待办站点
          cursor.order = null;
          cursor.nodeId = null;
          cursor.allowCoLocated = true;
        } else if (uNode) {
          cursor.order = uNode.order;
          cursor.nodeId = uNode.id;
          cursor.allowCoLocated = true;
        }
        continue;
      }

      if (evType === "return_base") {
        var retId = String(ev.nodeId || baseNodeId || "").trim();
        var retNode = retId && nodeById[retId] ? nodeById[retId] : baseNode;
        if (retNode && nodeStates[retNode.id]) {
          nodeStates[retNode.id].status = "returned";
          nodeStates[retNode.id].mode = "return_base";
          nodeStates[retNode.id].checkinCount += 1;
          nodeStates[retNode.id].lastDir = cursor.dir;
          nodeStates[retNode.id].lastEventType = "return_base";
          nodeStates[retNode.id].lastTimestamp = ts;
        }
        isEnded = true;
        continue;
      }

      if (evType === "handover_end") {
        isEnded = true;
        continue;
      }
    }

    var skippedList = skippedQueue.map(function (item) {
      return {
        nodeId: item.nodeId,
        name: item.name,
        dir: item.dir,
        lineId: item.lineId,
        timestamp: item.timestamp
      };
    });

    if (!hasDeparted || isEnded) {
      return {
        currentDir: isEnded ? cursor.dir : null,
        nextStop: null,
        nodeStates: nodeStates,
        skippedList: skippedList,
        canReturnBase: false,
        isEnded: isEnded
      };
    }

    var nextStop = null;
    var activeStep = getDirInfo(dirMap, cursor.dir).step;

    // 顺路补查与常规待办共用当前方向的桩号排序。
    var regularNext = findNextRegularNode(nodes, nodeStates, cursor, activeStep, skippedQueue,
      getDirInfo(dirMap, cursor.dir).opposite);
    if (regularNext) {
      var nextMode = isInSkippedQueue(regularNext.id) ? "resume_skip" : "normal";
      nextStop = toStopDescriptor(regularNext, nextMode, cursor.dir);
      nodeStates[regularNext.id].mode = nextMode;
    } else if (skippedQueue.length > 0) {
      // 阶段 2：常规待办清空后，按跳过先后顺序进入待补查阶段（mode: "resume_skip"）
      var resumeEntry = skippedQueue[0];
      var resumeNode = nodeById[resumeEntry.nodeId];
      if (resumeNode) {
        nextStop = toStopDescriptor(resumeNode, "resume_skip", cursor.dir);
        nodeStates[resumeNode.id].mode = "resume_skip";
      }
    } else if (baseNode) {
      // 阶段 3：常规站与待补查站全部清空且尚未闭环，强制输出中心站归队兜底卡（mode: "return_base"）
      nextStop = toStopDescriptor(baseNode, "return_base", cursor.dir);
      nodeStates[baseNode.id].mode = "return_base";
    }

    var canReturnBase = Boolean(
      baseNode &&
        hasDeparted &&
        !isEnded &&
        (hasPostDepartAction || departedFromNonBase || (nextStop && nextStop.mode === "return_base"))
    );

    return {
      currentDir: cursor.dir,
      nextStop: nextStop,
      nodeStates: nodeStates,
      skippedList: skippedList,
      canReturnBase: canReturnBase,
      isEnded: isEnded
    };
  }

  /**
   * 从确认到达和掉头锚点推导实际经过的专项。跳过仅影响待办，后续到达才能证实走过该段。
   * 同线按方向与站序匹配，可跨越未打卡站；每个专项保留首次命中的到达记录。
   */
  function matchSegmentTasks(routeConfig, logs, tasks) {
    if (!routeConfig || !Array.isArray(tasks) || !tasks.length) return [];
    var norm = normalizeNodes(routeConfig);
    var dirs = buildDirectionMetaMap(routeConfig);
    var byStation = new Map();
    norm.nodes.forEach(function (node) {
      var id = node.stationId || node.id;
      if (!byStation.has(id)) byStation.set(id, []);
      byStation.get(id).push(node);
    });
    var pairs = tasks.filter(function (task) {
      return task && task.enabled !== false && byStation.has(task.fromStationId) && byStation.has(task.toStationId);
    });
    var found = new Map();
    var confirmed = new Set();
    var previous = null;
    var legStart = null;
    var legStep = 0;

    function point(node, order, lineId, dir) {
      if (!node && !Number.isFinite(order)) return null;
      return { node: node, order: Number.isFinite(order) ? order : node.order, lineId: lineId || node?.lineId, dir: dir || "" };
    }

    function reset(anchor) {
      previous = legStart = anchor;
      legStep = 0;
    }

    function travel(target, entryId) {
      if (!target) return;
      if (!previous) {
        if (target.node) confirmed.add(target.node.id);
        reset(target);
        return;
      }
      var sameLine = previous.lineId && previous.lineId === target.lineId;
      var step = sameLine ? Math.sign(target.order - previous.order) : 0;
      if (step && legStep && step !== legStep) legStart = previous;
      if (step) legStep = step;
      var travelDirection = target.dir || previous.dir;
      var dir = travelDirection;
      var info = getDirInfo(dirs, dir);
      if (step && info.step !== step && info.opposite) dir = info.opposite;
      var origin = legStart;
      function reaches(from, to, allowOppositeSide) {
        if (from.id === to.id) return false;
        if (target.node?.id === to.id &&
            (previous.node?.id === from.id || (from.lineId !== to.lineId && confirmed.has(from.id)))) return true;
        return sameLine && step && from.lineId === target.lineId && to.lineId === target.lineId &&
          (allowOppositeSide || (nodeMatchesDir(from, dir) && nodeMatchesDir(to, dir))) &&
          (from.order - origin.order) * step >= 0 && (to.order - from.order) * step > 0 &&
          (to.order - previous.order) * step >= 0 && (target.order - to.order) * step >= 0;
      }
      pairs.forEach(function (task) {
        if (found.has(task.id)) return;
        if (task.bidirectional === false && task.direction && task.direction !== travelDirection) return;
        var fromNodes = byStation.get(task.fromStationId);
        var toNodes = byStation.get(task.toStationId);
        fromNodes.some(function (from) {
          return toNodes.some(function (to) {
            var forward = reaches(from, to);
            if (!forward && (task.bidirectional === false || !reaches(to, from, Boolean(task.direction)))) return false;
            found.set(task.id, {
              id: task.id, arrivalEntryId: entryId || "",
              fromName: forward ? from.name : to.name, toName: forward ? to.name : from.name
            });
            return true;
          });
        });
      });
      if (target.node) confirmed.add(target.node.id);
      if (!sameLine) reset(target);
      else previous = target;
    }

    for (var event of (Array.isArray(logs) ? logs : [])) {
      if (!event) continue;
      if (event.type === "handover_end") break;
      var node = norm.nodeById[event.anchorNodeId || event.nodeId];
      if (event.type === "depart") {
        confirmed.clear();
        if (node) confirmed.add(node.id);
        reset(point(node, event.order, event.lineId || node?.lineId || norm.nodes[0]?.lineId, event.dir));
      } else if (event.type === "checkin" || event.type === "return_base") {
        var arrival = node || (event.type === "return_base" ? norm.nodeById[norm.baseNodeId] : null);
        travel(point(arrival, event.order, event.lineId, event.dir), event.entryId);
        if (event.type === "return_base") break;
      } else if (event.type === "uturn") {
        var turnNode = node || norm.nodeById[event.traversalNodeId];
        var turn = point(turnNode, event.traversalOrder ?? event.anchorOrder,
          event.lineId || turnNode?.lineId || previous?.lineId, event.dir || previous?.dir);
        if (turn) travel(turn, event.entryId);
        if (turn && (!event.toLineId || event.toLineId === turn.lineId)) {
          reset(Object.assign({}, turn, { dir: event.toDir || getDirInfo(dirs, turn.dir).opposite || "" }));
        } else reset(null);
      }
    }
    return Array.from(found.values());
  }

  /**
   * 在方向过滤后的同一条线路上取相邻站。多线路或同桩号重叠时交给用户选择。
   */
  function locateSegmentByStake(stations, stakeM, step) {
    if (!Number.isFinite(stakeM) || (step !== 1 && step !== -1)) return null;
    var lines = new Map();
    stations.forEach(function (station) {
      var line = station.lineCode || DEFAULT_LINE_ID;
      if (!lines.has(line)) lines.set(line, []);
      lines.get(line).push(station);
    });
    var candidates = [];
    for (var lineStations of lines.values()) {
      if (lineStations.some(function (station) { return !Number.isFinite(station.stakeM); })) continue;
      var sorted = lineStations.slice().sort(function (a, b) { return (a.stakeM - b.stakeM) * step; });
      var index = sorted.findIndex(function (station, i) {
        return i > 0 && (stakeM - sorted[i - 1].stakeM) * step >= 0 &&
          ((station.stakeM - stakeM) * step > 0 || (i === sorted.length - 1 && station.stakeM === stakeM));
      });
      if (index < 1) continue;
      var from = sorted[index - 1];
      var to = sorted[index];
      if (sorted.filter(function (station) { return station.stakeM === from.stakeM || station.stakeM === to.stakeM; }).length !== 2) return null;
      candidates.push({ from: from, to: to });
    }
    return candidates.length === 1 ? candidates[0] : null;
  }

  return {
    derivePatrolState: derivePatrolState,
    locateSegmentByStake: locateSegmentByStake,
    matchSegmentTasks: matchSegmentTasks
  };
});
