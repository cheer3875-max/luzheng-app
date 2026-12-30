/**
 * 纯前端地理坐标转换、Haversine 测距、stakeAnchors 锚点插值与 CSV/GeoJSON 编解码（App.GeoUtils）。
 * - 零外部依赖、零 DOM 依赖、零地图 SDK 依赖，可独立在 Node 中单测
 * - 规范：库内 stakeAnchors 统一存储 WGS-84（lat/lng），仅在百度地图渲染时转 BD-09，拾点时反算回 WGS-84
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var PI = Math.PI;
  var X_PI = (PI * 3000.0) / 180.0;
  var A = 6378245.0;
  var EE = 0.00669342162296594323;

  function outOfChina(lat, lng) {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }

  function transformLat(x, y) {
    var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
    ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
    return ret;
  }

  function transformLng(x, y) {
    var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
    ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
    ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
    return ret;
  }

  function isValidLatLng(lat, lng) {
    return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
      Number(lat) >= -90 && Number(lat) <= 90 &&
      Number(lng) >= -180 && Number(lng) <= 180;
  }

  function wgs84ToGcj02(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    if (outOfChina(lat, lng)) return { lat: lat, lng: lng };
    var dLat = transformLat(lng - 105.0, lat - 35.0);
    var dLng = transformLng(lng - 105.0, lat - 35.0);
    var radLat = (lat / 180.0) * PI;
    var magic = Math.sin(radLat);
    magic = 1 - EE * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
    dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
    return { lat: lat + dLat, lng: lng + dLng };
  }

  function gcj02ToWgs84(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    if (outOfChina(lat, lng)) return { lat: lat, lng: lng };
    var g = wgs84ToGcj02(lat, lng);
    return { lat: lat * 2 - g.lat, lng: lng * 2 - g.lng };
  }

  function gcj02ToBd09(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    var z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
    var theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
    return { lat: z * Math.sin(theta) + 0.006, lng: z * Math.cos(theta) + 0.0065 };
  }

  function bd09ToGcj02(lat, lng) {
    lat = Number(lat); lng = Number(lng);
    var x = lng - 0.0065;
    var y = lat - 0.006;
    var z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
    var theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
    return { lat: z * Math.sin(theta), lng: z * Math.cos(theta) };
  }

  function wgs84ToBd09(lat, lng) {
    var g = wgs84ToGcj02(lat, lng);
    return gcj02ToBd09(g.lat, g.lng);
  }

  function bd09ToWgs84(lat, lng) {
    var g = bd09ToGcj02(lat, lng);
    return gcj02ToWgs84(g.lat, g.lng);
  }

  /**
   * WGS-84 球面距离（米），供第 5 步 GPS 电子围栏与播报复用。
   */
  function haversineMeters(lat1, lng1, lat2, lng2) {
    var R = 6371000.0;
    var dLat = ((Number(lat2) - Number(lat1)) * PI) / 180.0;
    var dLng = ((Number(lng2) - Number(lng1)) * PI) / 180.0;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((Number(lat1) * PI) / 180.0) *
      Math.cos((Number(lat2) * PI) / 180.0) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function formatMetersToStake(stakeM) {
    if (!Number.isFinite(Number(stakeM)) || Number(stakeM) < 0) return "";
    var total = Math.round(Number(stakeM));
    var km = Math.floor(total / 1000);
    var m = total % 1000;
    return "K" + km + "+" + String(m).padStart(3, "0");
  }

  function parseStakeM(stakeStr) {
    if (App.RoadFeatures && typeof App.RoadFeatures.parseStakeToMeters === "function") {
      return App.RoadFeatures.parseStakeToMeters(stakeStr);
    }
    var s = String(stakeStr || "").trim().replace(/[＋]/g, "+").replace(/\s+/g, "");
    var m = s.match(/^[kK]?(\d{1,5})\+(\d{1,3})$/);
    if (m) {
      var meter = Number(m[2]);
      if (meter >= 0 && meter < 1000) return Number(m[1]) * 1000 + meter;
    }
    var kmOnly = s.match(/^[kK](\d{1,5})$/);
    return kmOnly ? Number(kmOnly[1]) * 1000 : null;
  }

  function normalizeStakeAnchor(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    var id = String(raw.id || "").trim();
    if (!id) return null;
    var hasRawStakeM = raw.stakeM !== null && raw.stakeM !== undefined && raw.stakeM !== "" && Number.isFinite(Number(raw.stakeM));
    var stakeM = hasRawStakeM ? Math.round(Number(raw.stakeM)) : parseStakeM(raw.stake);
    var lat = Number(raw.lat);
    var lng = Number(raw.lng);
    if (stakeM === null || !isValidLatLng(lat, lng)) return null;
    var src = String(raw.source || "manual_map").trim();
    if (src !== "manual_map" && src !== "gps" && src !== "import") src = "manual_map";
    return {
      id: id,
      squadId: String(raw.squadId || "squad_3").trim(),
      stake: String(raw.stake || "").trim() || formatMetersToStake(stakeM),
      stakeM: stakeM,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      label: String(raw.label || "").trim(),
      source: src,
      updatedAt: Number(raw.updatedAt) || 0,
      deleted: Boolean(raw.deleted)
    };
  }

  function getSortedActiveAnchors(anchors, squadId) {
    return (Array.isArray(anchors) ? anchors : [])
      .map(function (a, i) { return normalizeStakeAnchor(a, i); })
      .filter(function (a) {
        if (!a || a.deleted) return false;
        if (squadId && a.squadId !== squadId) return false;
        return true;
      })
      .sort(function (a, b) { return a.stakeM - b.stakeM; });
  }

  /**
   * 分段线性插值：精确命中返回原坐标；位于两锚点之间按比例插值；
   * 超出已校准首尾锚点区间时严格返回 null（禁止强行外推到公路外山体）。
   */
  function interpolateStakeCoord(stakeM, anchors, squadId) {
    var m = typeof stakeM === "number" ? Math.round(stakeM) : parseStakeM(stakeM);
    if (m === null) return null;
    var sorted = getSortedActiveAnchors(anchors, squadId);
    if (sorted.length === 0) return null;
    if (sorted.length === 1) {
      return m === sorted[0].stakeM ? { lat: sorted[0].lat, lng: sorted[0].lng, stakeM: m, exact: true } : null;
    }
    if (m < sorted[0].stakeM || m > sorted[sorted.length - 1].stakeM) return null;

    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].stakeM === m) {
        return { lat: sorted[i].lat, lng: sorted[i].lng, stakeM: m, exact: true };
      }
      if (i < sorted.length - 1 && m > sorted[i].stakeM && m < sorted[i + 1].stakeM) {
        var a = sorted[i];
        var b = sorted[i + 1];
        var ratio = (m - a.stakeM) / (b.stakeM - a.stakeM);
        return {
          lat: a.lat + (b.lat - a.lat) * ratio,
          lng: a.lng + (b.lng - a.lng) * ratio,
          stakeM: m,
          exact: false
        };
      }
    }
    return null;
  }

  /**
   * 区间采样函数：串联起止桩号及区间内部所有经过的中间锚点，使折线尽量贴合真实高速弯道。
   */
  function sampleZoneCoords(zone, anchors, stepM, squadId) {
    if (!zone || !Number.isFinite(Number(zone.startM)) || !Number.isFinite(Number(zone.endM))) return [];
    var sM = Math.min(Math.round(Number(zone.startM)), Math.round(Number(zone.endM)));
    var eM = Math.max(Math.round(Number(zone.startM)), Math.round(Number(zone.endM)));
    var sorted = getSortedActiveAnchors(anchors, squadId || zone.squadId);
    var ms = [sM];
    sorted.forEach(function (a) {
      if (a.stakeM > sM && a.stakeM < eM) ms.push(a.stakeM);
    });
    if (stepM && Number(stepM) >= 100 && eM > sM) {
      var st = Math.round(Number(stepM));
      for (var cur = sM + st; cur < eM; cur += st) ms.push(cur);
    }
    if (eM !== sM) ms.push(eM);
    ms = Array.from(new Set(ms)).sort(function (x, y) { return x - y; });

    var pts = [];
    ms.forEach(function (mVal) {
      var c = interpolateStakeCoord(mVal, sorted, null);
      if (c) pts.push(c);
    });
    return pts;
  }

  function exportAnchorsCsv(anchors) {
    var rows = ["stake,lat,lng,label"];
    getSortedActiveAnchors(anchors, null).forEach(function (a) {
      var safeLbl = String(a.label || "").replace(/"/g, '""');
      rows.push([a.stake, a.lat, a.lng, '"' + safeLbl + '"'].join(","));
    });
    return rows.join("\r\n");
  }

  function parseAnchorsCsv(csvText, squadId) {
    var lines = String(csvText || "").replace(/\r\n/g, "\n").split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var anchors = [];
    var errors = [];
    lines.forEach(function (line, idx) {
      if (idx === 0 && /^stake\s*,/i.test(line)) return;
      var parts = line.split(",");
      if (parts.length < 3) {
        errors.push("第 " + (idx + 1) + " 行列数不足");
        return;
      }
      var stakeStr = parts[0].replace(/^"|"$/g, "").trim();
      var lat = Number(parts[1].trim());
      var lng = Number(parts[2].trim());
      var label = parts.slice(3).join(",").replace(/^"|"$/g, "").replace(/""/g, '"').trim();
      var sm = parseStakeM(stakeStr);
      if (sm === null || !isValidLatLng(lat, lng)) {
        errors.push("第 " + (idx + 1) + " 行桩号或经纬度无效");
        return;
      }
      anchors.push(normalizeStakeAnchor({
        id: "anc_imp_" + sm + "_" + Date.now().toString(36) + "_" + idx,
        squadId: squadId || "squad_3",
        stake: stakeStr || formatMetersToStake(sm),
        stakeM: sm,
        lat: lat,
        lng: lng,
        label: label,
        source: "import",
        updatedAt: Date.now(),
        deleted: false
      }, idx));
    });
    return { anchors: anchors.filter(Boolean), errors: errors };
  }

  function exportAnchorsGeoJson(anchors) {
    var features = getSortedActiveAnchors(anchors, null).map(function (a) {
      return {
        type: "Feature",
        id: a.id,
        geometry: { type: "Point", coordinates: [a.lng, a.lat] }, // RFC 7946: [lng, lat]
        properties: { stake: a.stake, stakeM: a.stakeM, label: a.label, squadId: a.squadId, source: a.source }
      };
    });
    return JSON.stringify({ type: "FeatureCollection", features: features }, null, 2);
  }

  function parseAnchorsGeoJson(jsonText, squadId) {
    var errors = [];
    var anchors = [];
    var parsed;
    try {
      parsed = typeof jsonText === "string" ? JSON.parse(jsonText) : jsonText;
    } catch (_) {
      return { anchors: [], errors: ["GeoJSON 格式解析失败"] };
    }
    var feats = parsed && parsed.type === "FeatureCollection" && Array.isArray(parsed.features) ? parsed.features : [];
    feats.forEach(function (f, idx) {
      if (!f || !f.geometry || f.geometry.type !== "Point" || !Array.isArray(f.geometry.coordinates) || f.geometry.coordinates.length < 2) {
        errors.push("第 " + (idx + 1) + " 个要素不是有效 Point");
        return;
      }
      var lng = Number(f.geometry.coordinates[0]); // RFC 7946: [lng, lat]
      var lat = Number(f.geometry.coordinates[1]);
      var props = f.properties || {};
      var sm = Number.isFinite(Number(props.stakeM)) ? Math.round(Number(props.stakeM)) : parseStakeM(props.stake);
      if (sm === null || !isValidLatLng(lat, lng)) {
        errors.push("第 " + (idx + 1) + " 个要素桩号或经纬度无效");
        return;
      }
      anchors.push(normalizeStakeAnchor({
        id: String(f.id || ("anc_geo_" + sm + "_" + Date.now().toString(36) + "_" + idx)),
        squadId: String(props.squadId || squadId || "squad_3"),
        stake: String(props.stake || formatMetersToStake(sm)),
        stakeM: sm,
        lat: lat,
        lng: lng,
        label: String(props.label || ""),
        source: "import",
        updatedAt: Date.now(),
        deleted: false
      }, idx));
    });
    return { anchors: anchors.filter(Boolean), errors: errors };
  }

  function bearingDeg(lat1, lng1, lat2, lng2) {
    var p1 = (Number(lat1) * PI) / 180.0;
    var p2 = (Number(lat2) * PI) / 180.0;
    var dl = ((Number(lng2) - Number(lng1)) * PI) / 180.0;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    var brng = (Math.atan2(y, x) * 180.0) / PI;
    return (brng + 360.0) % 360.0;
  }

  function angleDiffDeg(a, b) {
    var d = Math.abs(((a - b) % 360 + 540) % 360 - 180);
    return d;
  }

  /**
   * 反向投影引擎：将实时 WGS-84 GPS 坐标投影到当前中队 stakeAnchors 相邻锚点折线段。
   * 锚点少于 2 个返回 null；垂距 > 200m 标记 offMainline: true。
   */
  function projectCoordToStake(lat, lng, anchors, squadId) {
    if (!isValidLatLng(lat, lng)) return null;
    var sorted = getSortedActiveAnchors(anchors, squadId);
    if (sorted.length < 2) return null;

    var cosLat = Math.cos((Number(lat) * PI) / 180.0);
    var mPerLat = 111320.0;
    var mPerLng = 111320.0 * Math.max(0.1, cosLat);
    var px = Number(lng) * mPerLng;
    var py = Number(lat) * mPerLat;

    var best = null;
    for (var i = 0; i < sorted.length - 1; i++) {
      var a = sorted[i];
      var b = sorted[i + 1];
      var ax = a.lng * mPerLng, ay = a.lat * mPerLat;
      var bx = b.lng * mPerLng, by = b.lat * mPerLat;
      var abx = bx - ax, aby = by - ay;
      var lenSq = abx * abx + aby * aby;
      if (lenSq <= 1e-6) continue;
      var t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      var cx = ax + abx * t;
      var cy = ay + aby * t;
      var dist = Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
      if (!best || dist < best.offsetMeters) {
        var sm = Math.round(a.stakeM + (b.stakeM - a.stakeM) * t);
        best = {
          stakeM: sm,
          stake: formatMetersToStake(sm),
          offsetMeters: Math.round(dist * 10) / 10,
          segmentAzimuthDeg: Math.round(bearingDeg(a.lat, a.lng, b.lat, b.lng) * 10) / 10,
          offMainline: dist > 200
        };
      }
    }
    return best;
  }

  /**
   * 按位移 (>=50m) 与车速 (>=15km/h) 与主线切线方位角夹角判定行驶方向。
   */
  function detectTravelDirection(prevFix, currFix, segmentAzimuthDeg) {
    if (!prevFix || !currFix || !Number.isFinite(Number(segmentAzimuthDeg))) return null;
    if (!isValidLatLng(prevFix.lat, prevFix.lng) || !isValidLatLng(currFix.lat, currFix.lng)) return null;
    var disp = haversineMeters(prevFix.lat, prevFix.lng, currFix.lat, currFix.lng);
    if (disp < 50) return null;
    var speedKmh = Number.isFinite(Number(currFix.speedKmh))
      ? Number(currFix.speedKmh)
      : (Number.isFinite(Number(currFix.speed)) && currFix.speed !== null ? Number(currFix.speed) * 3.6 : null);
    if (speedKmh === null && prevFix.ts && currFix.ts && currFix.ts > prevFix.ts) {
      speedKmh = (disp / ((currFix.ts - prevFix.ts) / 1000)) * 3.6;
    }
    if (speedKmh === null || speedKmh < 15) return null;
    var moveAz = bearingDeg(prevFix.lat, prevFix.lng, currFix.lat, currFix.lng);
    var diff = angleDiffDeg(moveAz, Number(segmentAzimuthDeg));
    if (diff <= 70) return "up";
    if (diff >= 110) return "down";
    return null;
  }

  /**
   * 区间感知电子围栏评估纯函数（支持方向过滤、前方提前量、环境权重置顶与动态事件汇总）。
   */
  function evaluateApproachZones(fixState, zones, tagDefs, issues, options) {
    if (!fixState || fixState.offMainline || !Number.isFinite(Number(fixState.stakeM))) return [];
    var opts = options && typeof options === "object" ? options : {};
    var alertDist = Number.isFinite(Number(opts.alertDistanceM)) ? Number(opts.alertDistanceM) : 500;
    if (alertDist <= 0) return [];
    var envMode = String(opts.envMode || "normal");
    var manualDir = String(opts.manualDir || "auto");
    var effectiveDir = (manualDir === "up" || manualDir === "down" || manualDir === "both") ? manualDir : (fixState.direction || null);
    var stakeM = Math.round(Number(fixState.stakeM));
    var squadId = opts.squadId || null;

    var tagMap = {};
    (Array.isArray(tagDefs) ? tagDefs : []).forEach(function (t) {
      if (t && t.id && !t.deleted) tagMap[t.id] = t;
    });

    var rf = App.RoadFeatures || null;
    var hits = [];
    (Array.isArray(zones) ? zones : []).forEach(function (z) {
      if (!z || z.deleted || z.enabled === false) return;
      if (squadId && z.squadId && z.squadId !== squadId) return;
      if (!Number.isFinite(Number(z.startM)) || !Number.isFinite(Number(z.endM))) return;

      var zDir = z.direction || "both";
      if (effectiveDir === "up" || effectiveDir === "down") {
        if (zDir !== "both" && zDir !== effectiveDir) return;
      }

      var buf = Number.isFinite(Number(z.bufferM)) ? Math.max(0, Number(z.bufferM)) : 0;
      var sEdge = Math.min(Number(z.startM), Number(z.endM)) - buf;
      var eEdge = Math.max(Number(z.startM), Number(z.endM)) + buf;
      var status = "";
      var distM = 0;

      if (stakeM >= sEdge && stakeM <= eEdge) {
        status = "entered";
        distM = 0;
      } else if (effectiveDir === "up") {
        if (sEdge > stakeM && (sEdge - stakeM) <= alertDist) {
          status = "approaching";
          distM = Math.round(sEdge - stakeM);
        } else {
          return; // 已驶过后方或超出阈值
        }
      } else if (effectiveDir === "down") {
        if (stakeM > eEdge && (stakeM - eEdge) <= alertDist) {
          status = "approaching";
          distM = Math.round(stakeM - eEdge);
        } else {
          return; // 已驶过后方或超出阈值
        }
      } else {
        // 方向未知或手选「双向」时取最近端点距离
        var dNearest = stakeM < sEdge ? (sEdge - stakeM) : (stakeM - eEdge);
        if (dNearest <= alertDist) {
          status = "approaching";
          distM = Math.round(dNearest);
        } else {
          return;
        }
      }

      var envBoost = 0;
      var matchedTags = [];
      (z.tagIds || []).forEach(function (tid) {
        var td = tagMap[tid];
        if (!td) return;
        matchedTags.push(td);
        var ctxList = Array.isArray(td.contexts) ? td.contexts : [];
        if (envMode === "rain" && (ctxList.indexOf("rain") !== -1 || ctxList.indexOf("weather") !== -1 || /积水|渗水|边坡/.test(td.name))) {
          envBoost += 10;
        } else if (envMode === "night" && (ctxList.indexOf("night") !== -1 || ctxList.indexOf("weather") !== -1 || /弯|坡|雾|洞口/.test(td.name))) {
          envBoost += 10;
        }
      });

      var evSummary = rf && typeof rf.buildZoneEventSummary === "function"
        ? rf.buildZoneEventSummary(z, issues || [], tagDefs || [])
        : { totalCount: 0, openCount: 0, overdueCount: 0, closedCount: 0 };

      hits.push({
        zone: z,
        status: status,
        distM: distM,
        envBoost: envBoost,
        tags: matchedTags,
        eventSummary: evSummary,
        priority: (status === "entered" ? 100 : 0) + envBoost + (z.severity === "high" ? 5 : (z.severity === "medium" ? 2 : 0)) - distM / 1000
      });
    });

    hits.sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.distM - b.distM;
    });
    return hits;
  }

  /**
   * 校验待保存锚点是否存在「疑似重复坐标」或「里程严重失真」（纯函数）。
   * - 疑似重复：桩号差 >= 50m 且直线距离 < 15m
   * - 里程失真：与相邻前/后锚点相比，dist > stakeDiff * 1.5 + 300m，或 stakeDiff >= 1000m 且 dist < stakeDiff * 0.4
   */
  function checkAnchorAnomalies(candidate, anchors, squadId) {
    var warnings = [];
    if (!candidate || !isValidLatLng(candidate.lat, candidate.lng) || !Number.isFinite(Number(candidate.stakeM))) {
      return { warnings: warnings };
    }
    var sm = Math.round(Number(candidate.stakeM));
    var sorted = getSortedActiveAnchors(anchors, squadId || candidate.squadId);

    // 1. 重复坐标检测
    for (var i = 0; i < sorted.length; i++) {
      var a = sorted[i];
      if (candidate.id && a.id === candidate.id) continue;
      var sDiff = Math.abs(sm - a.stakeM);
      if (sDiff >= 50) {
        var d = haversineMeters(candidate.lat, candidate.lng, a.lat, a.lng);
        if (d < 15) {
          warnings.push({
            type: "duplicate",
            anchor: a,
            stakeDiff: sDiff,
            distM: Math.round(d * 10) / 10,
            message: "当前坐标与已有锚点 " + a.stake + " 几乎完全重合（相距 " + Math.round(d) + " m），疑似未刷新 GPS，仍要保存吗？"
          });
          break;
        }
      }
    }

    // 2. 与按桩号相邻的前/后最近锚点比较里程失真
    var prev = null, next = null;
    for (var j = 0; j < sorted.length; j++) {
      var item = sorted[j];
      if (candidate.id && item.id === candidate.id) continue;
      if (item.stakeM < sm) prev = item;
      else if (item.stakeM > sm && !next) { next = item; break; }
    }
    [prev, next].forEach(function (nb) {
      if (!nb) return;
      var sDiffNb = Math.abs(sm - nb.stakeM);
      if (sDiffNb <= 0) return;
      var dNb = haversineMeters(candidate.lat, candidate.lng, nb.lat, nb.lng);
      if (dNb > sDiffNb * 1.5 + 300) {
        warnings.push({
          type: "jump_far",
          anchor: nb,
          stakeDiff: sDiffNb,
          distM: Math.round(dNb),
          message: "与相邻锚点 " + nb.stake + " 桩号差 " + (sDiffNb >= 1000 ? (sDiffNb / 1000).toFixed(2) + " km" : sDiffNb + " m") +
            "，但直线距离达 " + (dNb >= 1000 ? (dNb / 1000).toFixed(2) + " km" : Math.round(dNb) + " m") + "，疑似 GPS 漂移或桩号输错。"
        });
      } else if (sDiffNb >= 1000 && dNb < sDiffNb * 0.4) {
        warnings.push({
          type: "too_short",
          anchor: nb,
          stakeDiff: sDiffNb,
          distM: Math.round(dNb),
          message: "与相邻锚点 " + nb.stake + " 桩号差 " + (sDiffNb / 1000).toFixed(2) +
            " km，但直线距离仅 " + (dNb >= 1000 ? (dNb / 1000).toFixed(2) + " km" : Math.round(dNb) + " m") + "，疑似未刷新 GPS。"
        });
      }
    });

    return { warnings: warnings };
  }

  App.GeoUtils = {
    isValidLatLng: isValidLatLng,
    checkAnchorAnomalies: checkAnchorAnomalies,
    wgs84ToGcj02: wgs84ToGcj02,
    gcj02ToWgs84: gcj02ToWgs84,
    gcj02ToBd09: gcj02ToBd09,
    bd09ToGcj02: bd09ToGcj02,
    wgs84ToBd09: wgs84ToBd09,
    bd09ToWgs84: bd09ToWgs84,
    haversineMeters: haversineMeters,
    bearingDeg: bearingDeg,
    projectCoordToStake: projectCoordToStake,
    detectTravelDirection: detectTravelDirection,
    evaluateApproachZones: evaluateApproachZones,
    formatMetersToStake: formatMetersToStake,
    normalizeStakeAnchor: normalizeStakeAnchor,
    getSortedActiveAnchors: getSortedActiveAnchors,
    interpolateStakeCoord: interpolateStakeCoord,
    sampleZoneCoords: sampleZoneCoords,
    exportAnchorsCsv: exportAnchorsCsv,
    parseAnchorsCsv: parseAnchorsCsv,
    exportAnchorsGeoJson: exportAnchorsGeoJson,
    parseAnchorsGeoJson: parseAnchorsGeoJson
  };
  App.Modules = App.Modules || {};
  App.Modules["geo-utils"] = App.GeoUtils;
})(window);
