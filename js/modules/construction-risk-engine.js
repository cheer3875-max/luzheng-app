/**
 * 施工审核：字段归一化、四维正交视觉模型与六类本地确定性体检引擎（App.ConstructionRiskEngine）
 * - 纯离线确定性逻辑，零新依赖，派生分析仅在内存计算，绝不污染历史归档或云同步数据。
 * - 可扩展 laneCountZones 配置（默认兜底 3 车道），预留 riskTagIds[] 供第 3 步动态勾选清单扩展。
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});

  var DEFAULT_RISK_CONFIG = {
    defaultLaneCount: 3,
    expiringSoonDays: 2,
    conflictMinGapM: 0,
    maxSegmentLengthKm: 5,
    tunnelBufferM: 300,
    contractorLookbackDays: 30,
    laneCountZones: [
      {
        id: "zone_g55_after_tangjia",
        lineCode: "G55",
        label: "唐家收费站后四车道段（待核实精确起点）",
        minM: 2705942,
        maxM: 2706000,
        laneCount: 4
      }
    ],
    weights: {
      lane1: 30,
      multiLane: 25,
      closure: 40,
      tunnel: 30,
      bridge: 20,
      interchange: 20,
      overnight: 15,
      overdue: 20,
      conflict: 25,
      emergencyOnly: 10
    }
  };

  function getRiskConfig(override) {
    var base = DEFAULT_RISK_CONFIG;
    var o = override || {};
    return Object.assign({}, base, o, {
      weights: Object.assign({}, base.weights, o.weights || {}),
      laneCountZones: Array.isArray(o.laneCountZones) ? o.laneCountZones : base.laneCountZones
    });
  }

  function parseStakeM(str) {
    var m = String(str || "").toUpperCase().replace(/ｋ/g, "K").replace(/＋/g, "+").match(/K\s*(\d+)(?:\s*\+\s*(\d{1,3}))?/);
    if (!m) return null;
    return parseInt(m[1], 10) * 1000 + (m[2] ? parseInt(m[2], 10) : 0);
  }

  function parseStakeInfo(rawStake) {
    var s = String(rawStake || "").replace(/ｋ/gi, "K").replace(/＋/g, "+").replace(/[－—–~～至]/g, "-").toUpperCase();
    var hits = s.match(/K\s*\d+(?:\s*\+\s*\d{1,3})?/g) || [];
    if (hits.length >= 2) {
      var m1 = parseStakeM(hits[0]);
      var m2 = parseStakeM(hits[1]);
      if (m1 !== null && m2 !== null) {
        return {
          firstM: m1, secondM: m2, minM: Math.min(m1, m2), maxM: Math.max(m1, m2),
          lengthKm: Math.round((Math.abs(m2 - m1) / 1000) * 100) / 100,
          isReversed: m1 > m2,
          valid: true
        };
      }
    }
    if (hits.length === 1) {
      var m0 = parseStakeM(hits[0]);
      if (m0 !== null) {
        return { firstM: m0, secondM: m0, minM: m0, maxM: m0, lengthKm: 0, isReversed: false, valid: true };
      }
    }
    return { firstM: null, secondM: null, minM: null, maxM: null, lengthKm: 0, isReversed: false, valid: false };
  }

  function resolveLaneCount(minM, maxM, cfg, lineCode) {
    var rc = getRiskConfig(cfg);
    var defCount = rc.defaultLaneCount || 3;
    if (minM === null || maxM === null) return { laneCount: defCount, spansTransition: false, transitionLabel: "" };
    var lc = String(lineCode || "").toUpperCase();
    var hit4 = rc.laneCountZones.find(function (z) {
      if (!z || !Number.isFinite(z.laneCount) || z.laneCount <= 0) return false;
      if (z.lineCode && String(z.lineCode).toUpperCase() !== lc) return false;
      return maxM >= z.minM && minM <= z.maxM;
    });
    if (!hit4) return { laneCount: defCount, spansTransition: false, transitionLabel: "" };
    var fullyInside = minM >= hit4.minM && maxM <= hit4.maxM;
    return {
      laneCount: hit4.laneCount,
      spansTransition: !fullyInside,
      transitionLabel: !fullyInside ? ("跨" + defCount + "→" + hit4.laneCount + "车道") : ""
    };
  }

  function parseLaneOccupancy(rawLanes) {
    var s = String(rawLanes || "").trim();
    if (!s) return { occupied: [], emergency: false, closure: false, multiLane: false, unparsed: false, raw: "" };
    var closure = /半幅封闭|全幅封闭|全封闭|导改/.test(s);
    var emergency = /紧急停车带|硬路肩|应急车道|应急/.test(s);
    var occ = [];
    if (/超车道|第一车道|第1车道|1车道|快车道|左侧车道|一车道|一、/.test(s)) occ.push(1);
    if (/第二车道|第2车道|2车道|中间车道|二车道|、二|主车道/.test(s) && occ.indexOf(2) === -1) occ.push(2);
    if (/第三车道|第3车道|3车道|三车道|慢车道/.test(s) && occ.indexOf(3) === -1) occ.push(3);
    if (/第四车道|第4车道|4车道|四车道|最右侧行车道/.test(s) && occ.indexOf(4) === -1) occ.push(4);
    var multiLane = closure || occ.length >= 2 || /双车道|两条车道|多车道/.test(s);
    var unparsed = !closure && !emergency && occ.length === 0 && !multiLane;
    return { occupied: occ.sort(function (a, b) { return a - b; }), emergency: emergency, closure: closure, multiLane: multiLane, unparsed: unparsed, raw: s };
  }

  function parseConstructionTime(schedule, site, nowMs, cfg) {
    var rc = getRiskConfig(cfg);
    var s = schedule.text;
    var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now();
    var isExplicitLong = Boolean(site && (site.isLongTerm || /长期|过夜|不撤除|跨日/.test(String(site.termType || "") + " " + s)));

    var dates = schedule.dates;
    var normDates = dates.map(function (d) {
      var p = d.split(/[.\/\-]/);
      return p[0] + "-" + String(p[1]).padStart(2, "0") + "-" + String(p[2]).padStart(2, "0");
    });
    var startDate = normDates[0] || "";
    var endDate = normDates.length >= 2 ? normDates[normDates.length - 1] : startDate;
    var isCrossDate = Boolean(startDate && endDate && startDate !== endDate);

    var tm = s.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
    var startMin = tm ? (parseInt(tm[1], 10) * 60 + parseInt(tm[2], 10)) : null;
    var endMin = tm ? (parseInt(tm[3], 10) * 60 + parseInt(tm[4], 10)) : null;
    var crossMidnight = Boolean(startMin !== null && endMin !== null && endMin <= startMin);
    var isOvernight = isCrossDate || crossMidnight || isExplicitLong;
    var durationHours = (startMin !== null && endMin !== null)
      ? Math.round((((crossMidnight ? (endMin + 1440) : endMin) - startMin) / 60) * 10) / 10
      : null;

    var totalDays = 0;
    var currentDay = 0;
    var daysLeft = null;
    if (startDate && endDate) {
      var stMs = Date.parse(startDate + "T00:00:00+08:00");
      var edMs = Date.parse(endDate + "T23:59:59+08:00");
      if (isFinite(stMs) && isFinite(edMs) && edMs >= stMs) {
        totalDays = Math.floor((edMs - stMs) / 86400000) + 1;
        currentDay = Math.min(totalDays, Math.max(1, Math.floor((now - stMs) / 86400000) + 1));
        daysLeft = Math.max(0, Math.ceil((edMs - now) / 86400000));
      }
    }
    var isExpiringSoon = Boolean(isOvernight && daysLeft !== null && daysLeft <= rc.expiringSoonDays);
    var overdueHours = 0;
    var isOverdueOvernight = false;
    var isEarlyEntry = false;
    var isActiveNow = Boolean(site && site.status === "在施");
    if (isActiveNow && endDate && endMin !== null) {
      var endDayBase = Date.parse(endDate + "T00:00:00+08:00");
      var endIsoMs = endDayBase + (crossMidnight ? 86400000 : 0) + endMin * 60000;
      if (now > endIsoMs + 10 * 60000) {
        overdueHours = Math.round(((now - endIsoMs) / 3600000) * 10) / 10;
        var endDayStr = new Date(endIsoMs + 8 * 3600000).toISOString().slice(0, 10);
        var nowDayStr = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
        if (!crossMidnight && nowDayStr > endDayStr) isOverdueOvernight = true;
      }
    }
    if (isActiveNow && startDate && startMin !== null) {
      var startIsoMs = Date.parse(startDate + "T00:00:00+08:00") + startMin * 60000;
      if (now < startIsoMs - 30 * 60000) isEarlyEntry = true;
    }

    return {
      startDate: startDate, endDate: endDate, startMin: startMin, endMin: endMin,
      isCrossDate: isCrossDate, crossMidnight: crossMidnight, isOvernight: isOvernight,
      durationHours: durationHours, totalDays: totalDays, currentDay: currentDay,
      daysLeft: daysLeft, isExpiringSoon: isExpiringSoon,
      overdueHours: overdueHours, isOverdueOvernight: isOverdueOvernight, isEarlyEntry: isEarlyEntry
    };
  }

  function loadFeatureZones() {
    try {
      var db = App.CustomDB;
      var zones = db && typeof db.getRoadFeatureZones === "function" ? db.getRoadFeatureZones() : null;
      return Array.isArray(zones) ? zones : [];
    } catch (_) {
      return [];
    }
  }

  function detectFeatureTags(site, stakeInfo, zones) {
    var tags = [];
    var titleTxt = String((site && (site.title || site.content)) || "");
    if (/隧道|洞口/.test(titleTxt)) tags.push({ kind: "tunnel", label: "标题含:隧道", weak: true });
    if (/桥面|伸缩缝|桥梁|立交桥|大桥/.test(titleTxt)) tags.push({ kind: "bridge", label: "标题含:桥梁", weak: true });
    if (/互通|匝道/.test(titleTxt)) tags.push({ kind: "interchange", label: "标题含:互通", weak: true });
    if (/长下坡/.test(titleTxt)) tags.push({ kind: "downgrade", label: "标题含:长下坡", weak: true });
    // 叠加道路特征区段命中（如仓库已挂载 App.CustomDB.getRoadFeatureZones）
    if (stakeInfo && stakeInfo.valid) {
      zones.forEach(function (z) {
        if (!z || z.deleted || z.enabled === false) return;
        if (typeof z.startM === "number" && typeof z.endM === "number" && stakeInfo.maxM >= z.startM && stakeInfo.minM <= z.endM) {
          tags.push({ kind: "zone", label: z.title || "特征区段", weak: false });
        }
      });
    }
    return tags;
  }

  function prepareConstruction(site) {
    var text = String((site && site.schedule) || "").replace(/：/g, ":").replace(/－/g, "-").trim();
    var dates = Array.from(text.matchAll(/\d{4}[./-]\d{1,2}[./-]\d{1,2}/g));
    return {
      stake: parseStakeInfo(site && site.stake),
      lanes: parseLaneOccupancy(site && site.lanes),
      schedule: { text: text, dates: dates.map(function (match) { return match[0]; }), dateHits: dates }
    };
  }

  function analyzeConstruction(site, context) {
    var prepared = prepareConstruction(site);
    return analyzePreparedConstruction(site, context, prepared, prepared.stake.valid ? loadFeatureZones() : []);
  }

  function analyzePreparedConstruction(site, context, prepared, zones) {
    var ctx = context || {};
    var cfg = getRiskConfig(ctx.config);
    var stake = prepared.stake;
    var laneCountInfo = resolveLaneCount(stake.minM, stake.maxM, cfg, site && site.lineCode);
    var lanesRaw = prepared.lanes;
    var lanes = Object.assign({}, lanesRaw, laneCountInfo, {
      laneOverflow: lanesRaw.occupied.some(function (lane) { return lane > laneCountInfo.laneCount; })
    });
    var time = parseConstructionTime(prepared.schedule, site, ctx.nowMs, cfg);
    var features = detectFeatureTags(site, stake, zones);
    var w = cfg.weights;

    var score = 0;
    var breakdown = [];
    var riskTagIds = [];
    var warnings = [];
    var highFactors = 0;
    function addScore(id, label, pts) {
      score += pts;
      breakdown.push({ id: id, label: label, pts: pts });
      if (riskTagIds.indexOf(id) === -1) riskTagIds.push(id);
    }

    if (lanes.closure) { addScore("closure", "半/全幅封闭", w.closure); highFactors += 1; }
    if (lanes.occupied.indexOf(1) !== -1) { addScore("lane1", "占用第1车道(超车道)", w.lane1); highFactors += 1; }
    if (lanes.multiLane && !lanes.closure) { addScore("multiLane", "占用≥2条行车道", w.multiLane); highFactors += 1; }
    if (features.some(function (f) { return f.kind === "tunnel"; })) { addScore("tunnel", "涉及隧道/洞口", w.tunnel); highFactors += 1; }
    if (features.some(function (f) { return f.kind === "bridge"; })) { addScore("bridge", "涉及桥梁/伸缩缝", w.bridge); highFactors += 1; }
    if (features.some(function (f) { return f.kind === "interchange"; })) { addScore("interchange", "涉及互通/匝道", w.interchange); highFactors += 1; }
    if (time.isOvernight) { addScore("overnight", "长期·过夜施工", w.overnight); highFactors += 1; }
    if (time.overdueHours > 0) {
      addScore("overdue", "超时未撤 " + time.overdueHours + "h", w.overdue);
      warnings.push(time.isOverdueOvernight ? ("超时已过夜 " + time.overdueHours + "h") : ("超时未撤 " + time.overdueHours + "h"));
    }
    if (time.isEarlyEntry) warnings.push("疑似提前进场");
    if (lanes.emergency && lanes.occupied.length === 0 && !lanes.closure && score === 0) addScore("emergencyOnly", "仅占应急车道", w.emergencyOnly);

    if (stake.isReversed) warnings.push("起止桩号反向");
    if (lanes.laneOverflow) warnings.push("车道数异常（填写的车道超出本路段车道数）");
    if (lanes.unparsed && site && site.lanes) warnings.push("未解析车道");
    if (stake.lengthKm > cfg.maxSegmentLengthKm) warnings.push("作业段超长（" + stake.lengthKm + "km）");
    if (!site || !site.direction) warnings.push("缺方向");
    if (!site || !/\d{7,11}/.test(String(site.contractor || "") + String(site.ownerPhone || ""))) warnings.push("缺联系电话");

    var isRecordOnly = site && (site.entryStatus === "" || site.entryStatus === "未进场") && site.status === "未进场";
    if (isRecordOnly && (score >= 30 || time.isOvernight)) warnings.push("高风险/过夜仍为仅记录");
    if (highFactors >= 2) warnings.push("极高危叠加");

    var clamped = Math.min(100, score);
    var riskLevel = clamped >= 30 || lanes.occupied.indexOf(1) !== -1 || lanes.multiLane || lanes.closure ? "P1"
      : (clamped >= 15 || time.isOvernight || lanes.occupied.length > 0 ? "P2"
        : (lanes.emergency ? "P3" : "P4"));

    var cycleLabel = time.isOvernight
      ? ("长期·过夜" + (time.totalDays > 1 ? (" · 第" + time.currentDay + "/" + time.totalDays + "天") : "") + (time.isExpiringSoon ? " · 临期" : ""))
      : (/临时|抢修/.test(String((site && (site.termType || site.title)) || "")) ? "临时/抢修" : "日间");

    return {
      siteId: (site && site.id) || "",
      stake: stake,
      lanes: lanes,
      time: time,
      features: features,
      riskLevel: riskLevel,
      riskScore: clamped,
      scoreBreakdown: breakdown,
      riskTagIds: riskTagIds,
      cycleLabel: cycleLabel,
      warnings: warnings,
      isHighCombo: highFactors >= 2
    };
  }

  /**
   * 将明确日期和作业时间整理成半开区间。日期范围加时段表示每天作业；
   * 两端分别给出日期和时间时表示连续施工。
   */
  function parseConflictSchedule(site, schedule) {
    var dateSize = 1440;
    var datePattern = "\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}";
    var clockPattern = "\\d{1,2}:\\d{2}(?:[:：]\\d{2})?";
    var separator = "\\s*[-–—~～至到]\\s*";
    var source = schedule ? schedule.text : String(site.schedule || "").replace(/：/g, ":").replace(/－/g, "-");
    var text = source.replace(/年|月/g, "-").replace(/日/g, " ");
    function day(value) {
      var parts = value.split(/[./-]/).map(Number);
      var iso = parts[0] + "-" + String(parts[1]).padStart(2, "0") + "-" + String(parts[2]).padStart(2, "0");
      var ms = Date.parse(iso + "T00:00:00Z");
      return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso ? ms / 86400000 : null;
    }
    function minute(value, end) {
      var parts = value.split(":").map(Number);
      var h = parts[0], m = parts[1], seconds = parts[2] || 0;
      if (end && h === 24 && m === 0 && seconds === 0) return dateSize;
      return h < 24 && m < 60 && seconds < 60 ? 60 * h + m + seconds / 60 : null;
    }
    var explicit = text.trim().match(new RegExp("^(" + datePattern + ")[T\\s]+(" + clockPattern + ")" +
      separator + "(" + datePattern + ")[T\\s]+(" + clockPattern + ")$"));
    if (explicit) {
      var startDay = day(explicit[1]), endDay = day(explicit[3]);
      var start = minute(explicit[2], false), end = minute(explicit[4], true);
      if (startDay === null || endDay === null || start === null || end === null) return [];
      var to = (endDay - startDay) * dateSize + end;
      return to > start ? [{ first: startDay, last: startDay, from: start, to: to }] : [];
    }

    var dateHits = schedule && text === source ? schedule.dateHits : Array.from(text.matchAll(new RegExp(datePattern, "g")));
    var clockIndex = text.search(new RegExp(clockPattern));
    if (dateHits.length > 1 && clockIndex >= 0 && clockIndex < dateHits[1].index) {
      if (clockIndex < dateHits[0].index) return [];
      var byDate = [];
      for (var i = 0; i < dateHits.length; i += 1) {
        var endIndex = i + 1 < dateHits.length ? dateHits[i + 1].index : text.length;
        var daySchedule = parseConflictSchedule({ schedule: text.slice(dateHits[i].index, endIndex) });
        if (!daySchedule.length) return [];
        byDate = byDate.concat(daySchedule);
      }
      return byDate;
    }
    var dates = dateHits.map(function (hit) { return hit[0]; });
    if (!dates.length) dates = String(site.date || "").match(new RegExp(datePattern, "g")) || [];
    if (!dates.length || dates.length > 2) return [];
    var first = day(dates[0]), last = day(dates[dates.length - 1]);
    if (first === null || last === null || last < first) return [];
    var clocks = text.match(new RegExp(clockPattern, "g")) || [];
    var intervals = [];
    var pair = new RegExp("(" + clockPattern + ")" + separator + "(" + clockPattern + ")", "g");
    var match;
    while ((match = pair.exec(text)) !== null) {
      var lo = minute(match[1], false), hi = minute(match[2], true);
      if (lo === null || hi === null || lo === hi) return [];
      intervals.push({ first: first, last: last, from: lo, to: hi < lo ? hi + dateSize : hi });
    }
    return intervals.length * 2 === clocks.length ? intervals : [];
  }

  function schedulesOverlap(left, right) {
    return left.some(function (a) {
      return right.some(function (b) {
        // 对跨夜和重复作业，求两个日期窗内可产生交集的整数日偏移。
        var earliest = Math.max(b.first - a.last, Math.floor((a.from - b.to) / 1440) + 1);
        var latest = Math.min(b.last - a.first, Math.ceil((a.to - b.from) / 1440) - 1);
        return earliest <= latest;
      });
    });
  }

  function collectConstructionConflicts(sites, context, preparedSites) {
    var ctx = context || {};
    var project = App.ProjectConfig;
    var active = project && typeof project.getActiveProjectContext === "function"
      ? project.getActiveProjectContext(ctx.projectConfig) : null;
    var config = ctx.projectConfig || (active && active.config);
    var scope = ctx.scope || (active && { orgId: active.orgId, projectId: active.projectId, squadId: active.activeSquadId }) || {};
    var groups = new Map();
    var conflicts = [];
    var confirmed = new Set();
    var pending = new Set();
    (Array.isArray(sites) ? sites : []).forEach(function (site, index) {
      if (!site || site.deleted || site.deletedAt) return;
      var hasScopeConfig = (!site.orgId || site.orgId === scope.orgId) &&
        (!site.projectId || site.projectId === scope.projectId);
      var line = project && hasScopeConfig && typeof project.resolveConstructionLine === "function"
        ? project.resolveConstructionLine(site.lineCode, site.stake, config)
        : String(site.lineCode || "").trim().toUpperCase();
      var explicitDirection = String(site.directionCode || "").trim().toLowerCase();
      var direction = project && hasScopeConfig && typeof project.resolveConstructionDirection === "function"
        ? (project.resolveConstructionDirection(site.directionCode, config) ||
        project.resolveConstructionDirection(site.direction, config))
        : (explicitDirection ? { code: explicitDirection, both: false } : null);
      var prepared = preparedSites ? preparedSites[index] : prepareConstruction(site);
      var stake = prepared.stake;
      if (!line || !direction || !stake.valid) return;
      var key = JSON.stringify([site.orgId || scope.orgId, site.projectId || scope.projectId,
        site.squadId || scope.squadId, line]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ site: site, direction: direction, stake: stake, lanes: prepared.lanes,
        time: parseConflictSchedule(site, prepared.schedule), index: index });
    });
    groups.forEach(function (group) {
      var byDirection = new Map();
      var both = [];
      var matches = [];
      group.sort(function (a, b) { return a.stake.minM - b.stake.minM || a.index - b.index; });
      group.forEach(function (item) {
        if (item.direction.both) {
          both.push(item);
        } else {
          if (!byDirection.has(item.direction.code)) byDirection.set(item.direction.code, []);
          byDirection.get(item.direction.code).push(item);
        }
      });
      function checkPair(a, b) {
        var overlapStart = Math.max(a.stake.minM, b.stake.minM);
        var overlapEnd = Math.min(a.stake.maxM, b.stake.maxM);
        if (overlapStart > overlapEnd) return;
        if (!a.time.length || !b.time.length) {
          pending.add(a.site);
          pending.add(b.site);
          return;
        }
        if (!schedulesOverlap(a.time, b.time)) return;
        var first = a.index < b.index ? a : b;
        var second = first === a ? b : a;
        confirmed.add(first.site);
        confirmed.add(second.site);
        matches.push({ first: first, second: second, overlapKm: Math.round((overlapEnd - overlapStart) / 10) / 100 });
      }
      function scanBucket(bucket) {
        for (var i = 0; i < bucket.length; i++) {
          var a = bucket[i];
          for (var j = i + 1; j < bucket.length; j++) {
            // 原判定只接受区间重叠，检测间距为 0 米。
            if (bucket[j].stake.minM > a.stake.maxM) break;
            checkPair(a, bucket[j]);
          }
        }
      }
      scanBucket(both);
      byDirection.forEach(scanBucket);

      // 双向是通配方向，同方向桶内已计算的配对不再重复。
      if (both.length && byDirection.size) {
        var activeBoth = new Set();
        var activeOneWay = new Set();
        group.forEach(function (item) {
          var other = item.direction.both ? activeOneWay : activeBoth;
          other.forEach(function (candidate) {
            if (candidate.stake.maxM < item.stake.minM) other.delete(candidate);
            else checkPair(candidate, item);
          });
          (item.direction.both ? activeBoth : activeOneWay).add(item);
        });
      }

      // 对外维持旧版按输入顺序输出的配对顺序。
      matches.sort(function (a, b) {
        return a.first.index - b.first.index || a.second.index - b.second.index;
      }).forEach(function (pair) {
        var a = pair.first, b = pair.second;
        conflicts.push({
          idA: a.site.id, idB: b.site.id, stakeA: a.site.stake, stakeB: b.site.stake,
          type: "overlap", overlapKm: pair.overlapKm, gapM: 0,
          sameLane: a.lanes.occupied.some(function (lane) { return b.lanes.occupied.indexOf(lane) !== -1; })
        });
      });
    });
    return { conflicts: conflicts, confirmed: confirmed, pending: pending };
  }

  function detectConstructionConflicts(sites, cfg) {
    return collectConstructionConflicts(sites, cfg).conflicts;
  }

  function analyzeConstructionBatch(sites, context) {
    var list = Array.isArray(sites) ? sites : [];
    var byId = {};
    var prepared = list.map(prepareConstruction);
    var zones = prepared.some(function (item) { return item.stake.valid; }) ? loadFeatureZones() : [];
    var pairs = collectConstructionConflicts(list, context, prepared);
    var conflicts = pairs.conflicts;
    var conflictWeight = getRiskConfig(context && context.config).weights.conflict;
    var summary = { total: list.length, p1: 0, conflicts: conflicts.length, overnight: 0, overdue: 0, warnings: 0, recordOnlyHigh: 0 };
    list.forEach(function (s, index) {
      if (!s) return;
      var an = analyzePreparedConstruction(s, context, prepared[index], zones);
      if (pairs.pending.has(s)) an.warnings.push("时段缺失，冲突待核实");
      if (pairs.confirmed.has(s)) {
        an.warnings.push("存在时空冲突");
        an.riskScore = Math.min(100, an.riskScore + conflictWeight);
        an.riskLevel = "P1";
        an.scoreBreakdown.push({ id: "conflict", label: "存在时空冲突", pts: conflictWeight });
        if (an.riskTagIds.indexOf("conflict") === -1) an.riskTagIds.push("conflict");
      }
      if (an.riskLevel === "P1") summary.p1 += 1;
      if (an.time.isOvernight) summary.overnight += 1;
      if (an.time.overdueHours > 0) summary.overdue += 1;
      if (an.warnings.length > 0) summary.warnings += 1;
      if (an.warnings.indexOf("高风险/过夜仍为仅记录") !== -1) summary.recordOnlyHigh += 1;
      byId[s.id] = an;
    });
    return { analysesById: byId, conflicts: conflicts, summary: summary };
  }

  function renderLaneSlotStrip(lanesInfo) {
    var box = document.createElement("span");
    box.className = "cre-lane-strip";
    var cnt = (lanesInfo && lanesInfo.laneCount) || 3;
    for (var i = 1; i <= cnt; i++) {
      var slot = document.createElement("span");
      var occ = lanesInfo && (lanesInfo.closure || lanesInfo.occupied.indexOf(i) !== -1);
      slot.className = "cre-lane-slot" + (occ ? (i === 1 || lanesInfo.closure ? " is-red" : " is-orange") : "");
      slot.textContent = i === 1 ? "①超" : String(i);
      box.appendChild(slot);
    }
    var emSlot = document.createElement("span");
    emSlot.className = "cre-lane-slot is-em" + (lanesInfo && (lanesInfo.emergency || lanesInfo.closure) ? " is-yellow" : "");
    emSlot.textContent = "应";
    box.appendChild(emSlot);
    if (lanesInfo && lanesInfo.spansTransition && lanesInfo.transitionLabel) {
      var tr = document.createElement("span");
      tr.className = "cre-trans-tag";
      tr.textContent = lanesInfo.transitionLabel;
      box.appendChild(tr);
    }
    return box;
  }

  App.ConstructionRiskEngine = {
    DEFAULT_RISK_CONFIG: DEFAULT_RISK_CONFIG,
    getRiskConfig: getRiskConfig,
    parseStakeInfo: parseStakeInfo,
    resolveLaneCount: resolveLaneCount,
    parseLaneOccupancy: parseLaneOccupancy,
    parseConstructionTime: parseConstructionTime,
    analyzeConstruction: analyzeConstruction,
    detectConstructionConflicts: detectConstructionConflicts,
    analyzeConstructionBatch: analyzeConstructionBatch,
    renderLaneSlotStrip: renderLaneSlotStrip
  };
})(window);
