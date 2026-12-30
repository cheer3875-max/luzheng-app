/**
 * 卫星地图热力图 + 桩号锚点校准面板 + 离线线性热力降级（App.SatelliteMapUI）。
 * - 百度地图 AK 仅存本机独立键 luzheng_bmap_ak_local，绝不写入备份/Gist/sync payload
 * - 首页启动零百度网络请求；仅用户打开本视图且填妥 AK 时按需动态注入 JSAPI（9s 超时保护）
 * - 无 AK / 断网 / 超时 / Referer 校验失败时自动降级展示「离线线性桩号热力条」
 * - 零外部 MapVGL / BMapLib 依赖：自研轻量 <canvas> 高斯径向热斑叠加层
 * - 无连续 GPS watchPosition 监听与语音播报（留第 5 步）
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var LOCAL_AK_KEY = "luzheng_bmap_ak_local";
  var LOCAL_RADAR_CFG_KEY = "luzheng_patrol_radar_cfg_local";
  var LOCAL_OBS_KEY = "luzheng_patrol_observations_local";
  var BMAP_LOAD_TIMEOUT_MS = 9000;
  var bmapLoadPromise = null;

  function loadRadarCfg() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(LOCAL_RADAR_CFG_KEY) : null;
      var p = raw ? JSON.parse(raw) : {};
      var dist = Number(p.alertDistanceM);
      return {
        alertDistanceM: [0, 300, 500, 800].indexOf(dist) !== -1 ? dist : 500,
        voiceEnabled: p.voiceEnabled === undefined ? true : Boolean(p.voiceEnabled),
        cooldownMinutes: Number.isFinite(Number(p.cooldownMinutes)) && Number(p.cooldownMinutes) >= 1 ? Math.round(Number(p.cooldownMinutes)) : 10
      };
    } catch (_) {
      return { alertDistanceM: 500, voiceEnabled: true, cooldownMinutes: 10 };
    }
  }

  function saveRadarCfg(next) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(LOCAL_RADAR_CFG_KEY, JSON.stringify(next));
      }
    } catch (_) {}
  }

  function recordLocalObservation(zone, stakeStr) {
    try {
      if (!global.localStorage) return;
      var raw = global.localStorage.getItem(LOCAL_OBS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      list.unshift({
        id: "obs_" + Date.now().toString(36),
        zoneId: zone ? zone.id : "",
        zoneTitle: zone ? zone.title : "",
        stake: stakeStr || (zone ? zone.stakeStart : ""),
        ts: Date.now()
      });
      if (list.length > 50) list = list.slice(0, 50);
      global.localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function speakText(text, enabled) {
    if (!enabled || !text) return;
    try {
      if (global.speechSynthesis && typeof global.SpeechSynthesisUtterance === "function") {
        global.speechSynthesis.cancel();
        var utter = new global.SpeechSynthesisUtterance(String(text));
        utter.lang = "zh-CN";
        utter.rate = 1.02;
        global.speechSynthesis.speak(utter);
      }
    } catch (_) {}
  }

  function _geo() { return App.GeoUtils || null; }
  function _rf() { return App.RoadFeatures || null; }
  function _cdb() { return App.CustomDB || null; }

  function getLocalAk() {
    try {
      return global.localStorage ? String(global.localStorage.getItem(LOCAL_AK_KEY) || "").trim() : "";
    } catch (_) {
      return "";
    }
  }

  function setLocalAk(ak) {
    try {
      if (!global.localStorage) return;
      var v = String(ak || "").trim();
      if (v) global.localStorage.setItem(LOCAL_AK_KEY, v);
      else global.localStorage.removeItem(LOCAL_AK_KEY);
      bmapLoadPromise = null;
    } catch (_) {}
  }

  function getCurrentSquadId() {
    try {
      if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.squadId) return String(cfg.squadId);
        if (cfg && /一中队/.test(cfg.squadName || "")) return "squad_1";
        if (cfg && /二中队/.test(cfg.squadName || "")) return "squad_2";
      }
    } catch (_) {}
    return "squad_3";
  }

  function getSquadRangeMeters() {
    var rf = _rf();
    try {
      if (rf && App.Storage && typeof App.Storage.loadSquadSettings === "function") {
        var cfg = App.Storage.loadSquadSettings();
        if (cfg && cfg.jurisdictionStart && cfg.jurisdictionEnd) {
          var rng = rf.parseStakeRangeToMeters(cfg.jurisdictionStart, cfg.jurisdictionEnd);
          if (rng) return rng;
        }
      }
    } catch (_) {}
    return { startM: 2658639, endM: 2706000 };
  }

  function triggerSyncSoon() {
    if (App.Sync && typeof App.Sync.scheduleAutoPush === "function") {
      App.Sync.scheduleAutoPush();
    }
  }

  function readAnchorsAll() {
    var cdb = _cdb();
    var geo = _geo();
    var raw = cdb && typeof cdb.getStakeAnchors === "function" ? cdb.getStakeAnchors() : [];
    return geo ? raw.map(geo.normalizeStakeAnchor).filter(Boolean) : raw;
  }

  function saveAnchorsAll(list) {
    var cdb = _cdb();
    if (cdb && typeof cdb.saveStakeAnchors === "function") {
      cdb.saveStakeAnchors(list);
      triggerSyncSoon();
    }
  }

  /**
   * 创建「卫星地图配置」卡片（挂载于「设置」弹窗，AK 严格存本机）。
   */
  function createSettingsCard() {
    var card = document.createElement("div");
    card.className = "card";
    var title = document.createElement("h3");
    title.className = "card-title";
    title.style.marginBottom = "4px";
    title.textContent = "卫星地图配置";
    var hint = document.createElement("p");
    hint.className = "text-muted";
    hint.style.cssText = "margin:0 0 8px;font-size:12px;line-height:1.45;";
    hint.textContent = "AK 仅存本机，请在百度控制台启用「Javascript API」与「jsapi底图」并配置 Referer 白名单。";

    var row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:8px;";
    var akIn = document.createElement("input");
    akIn.type = "password";
    akIn.className = "form-control";
    akIn.placeholder = "输入百度地图 AK（浏览器端）";
    akIn.value = getLocalAk();
    akIn.style.flex = "1";
    var eyeBtn = document.createElement("button");
    eyeBtn.type = "button";
    eyeBtn.className = "btn btn-sm btn-outline";
    eyeBtn.textContent = "显示";
    eyeBtn.addEventListener("click", function () {
      var show = akIn.type === "password";
      akIn.type = show ? "text" : "password";
      eyeBtn.textContent = show ? "隐藏" : "显示";
    });
    row.appendChild(akIn);
    row.appendChild(eyeBtn);

    var ops = document.createElement("div");
    ops.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button"; saveBtn.className = "btn btn-sm btn-primary"; saveBtn.textContent = "保存 AK";
    saveBtn.addEventListener("click", function () {
      setLocalAk(akIn.value);
      App.UI.showToast(getLocalAk() ? "AK 已保存至本机（不会同步或导出）" : "已清空本机 AK", "success");
    });
    var clearBtn = document.createElement("button");
    clearBtn.type = "button"; clearBtn.className = "btn btn-sm btn-ghost-subtle"; clearBtn.textContent = "清空";
    clearBtn.addEventListener("click", function () {
      akIn.value = "";
      setLocalAk("");
      App.UI.showToast("已清空本机百度 AK", "info");
    });
    var openBtn = document.createElement("button");
    openBtn.type = "button"; openBtn.className = "btn btn-sm btn-secondary"; openBtn.style.marginLeft = "auto";
    openBtn.textContent = "打开卫星热力图";
    openBtn.addEventListener("click", openMapModal);
    ops.appendChild(saveBtn); ops.appendChild(clearBtn); ops.appendChild(openBtn);

    card.appendChild(title);
    card.appendChild(hint);
    card.appendChild(row);
    card.appendChild(ops);

    // 巡查监测与语音提醒偏好（独立本机键 luzheng_patrol_radar_cfg_local，绝不写入备份/Gist）
    var rCfg = loadRadarCfg();
    var rRow = document.createElement("div");
    rRow.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);font-size:12px;";
    var distSel = document.createElement("select");
    distSel.className = "form-control";
    distSel.style.cssText = "height:30px;width:auto;font-size:12px;padding:2px 8px;";
    [
      { v: 300, l: "提醒 300m" },
      { v: 500, l: "提醒 500m" },
      { v: 800, l: "提醒 800m" },
      { v: 0, l: "关闭提醒" }
    ].forEach(function (o) {
      var op = document.createElement("option"); op.value = String(o.v); op.textContent = o.l; distSel.appendChild(op);
    });
    distSel.value = String(rCfg.alertDistanceM);
    distSel.addEventListener("change", function () {
      var c = loadRadarCfg(); c.alertDistanceM = Number(distSel.value); saveRadarCfg(c);
    });

    var voiceLbl = document.createElement("label");
    voiceLbl.style.cssText = "display:inline-flex;align-items:center;gap:4px;cursor:pointer;";
    var voiceCb = document.createElement("input");
    voiceCb.type = "checkbox"; voiceCb.checked = rCfg.voiceEnabled;
    voiceCb.addEventListener("change", function () {
      var c = loadRadarCfg(); c.voiceEnabled = voiceCb.checked; saveRadarCfg(c);
    });
    voiceLbl.appendChild(voiceCb);
    voiceLbl.appendChild(document.createTextNode("语音播报"));

    var cdLbl = document.createElement("span");
    cdLbl.className = "text-muted";
    cdLbl.textContent = "冷却 " + rCfg.cooldownMinutes + " 分钟";
    rRow.appendChild(distSel);
    rRow.appendChild(voiceLbl);
    rRow.appendChild(cdLbl);
    card.appendChild(rRow);
    return card;
  }

  /**
   * 按需动态加载百度地图 JSAPI（仅在主动打开地图且 AK 非空时调用，带超时保护）。
   */
  function loadBaiduMapApi(ak) {
    if (!ak) return Promise.reject(new Error("未配置本机百度地图 AK"));
    if (global.BMapGL && typeof global.BMapGL.Map === "function") {
      return Promise.resolve({ api: global.BMapGL, isGL: true });
    }
    if (global.BMap && typeof global.BMap.Map === "function") {
      return Promise.resolve({ api: global.BMap, isGL: false });
    }
    if (bmapLoadPromise) return bmapLoadPromise;

    bmapLoadPromise = new Promise(function (resolve, reject) {
      var done = false;
      var cbName = "__lzBmapCb_" + Date.now();
      var timer = global.setTimeout(function () {
        if (done) return;
        done = true;
        bmapLoadPromise = null;
        try { delete global[cbName]; } catch (_) {}
        reject(new Error("卫星地图脚本加载超时（可能是弱网或隧道信号中断）"));
      }, BMAP_LOAD_TIMEOUT_MS);

      global[cbName] = function () {
        if (done) return;
        done = true;
        global.clearTimeout(timer);
        try { delete global[cbName]; } catch (_) {}
        if (global.BMapGL && typeof global.BMapGL.Map === "function") {
          resolve({ api: global.BMapGL, isGL: true });
        } else if (global.BMap && typeof global.BMap.Map === "function") {
          resolve({ api: global.BMap, isGL: false });
        } else {
          bmapLoadPromise = null;
          reject(new Error("百度地图对象未就绪，请检查 AK 与 Referer 白名单"));
        }
      };

      var sc = global.document.createElement("script");
      sc.type = "text/javascript";
      sc.async = true;
      sc.src = "https://api.map.baidu.com/api?v=1.0&type=webgl&ak=" + encodeURIComponent(ak) + "&callback=" + cbName;
      sc.onerror = function () {
        if (done) return;
        done = true;
        global.clearTimeout(timer);
        bmapLoadPromise = null;
        try { delete global[cbName]; } catch (_) {}
        reject(new Error("百度地图脚本加载失败（请检查网络或 AK 白名单）"));
      };
      global.document.head.appendChild(sc);
    });
    return bmapLoadPromise;
  }

  function isClosedStatus(st) {
    var s = String(st || "");
    return s === "已闭环" || s === "已完结" || s === "已完成" || s === "已关闭" || s === "已销号";
  }

  function isOverdueEvent(ev) {
    if (!ev || isClosedStatus(ev.status)) return false;
    var c = Number(ev.createdAt) || Date.parse(String(ev.createdAt || ev.date || "")) || 0;
    return c > 0 && (Date.now() - c) >= 7 * 86400000;
  }

  function extractStakeFromText(rawText) {
    var rf = _rf();
    var s = String(rawText || "").trim();
    if (!s || !rf) return null;
    // 1. 优先尝试直接解析区间桩号（如 K2659+600-K2659+050）
    if (/[~\-–—至到]/.test(s) && typeof rf.parseStakeRangeToMeters === "function") {
      var rng = rf.parseStakeRangeToMeters(s, "");
      if (rng && Number.isFinite(rng.startM) && Number.isFinite(rng.endM)) {
        return Math.round((rng.startM + rng.endM) / 2);
      }
    }
    // 2. 直接单桩号解析
    var direct = rf.parseStakeToMeters(s);
    if (direct !== null && Number.isFinite(direct)) return Math.round(direct);
    // 3. 从含方向/括号/备注文本中提取桩号区间或单桩号
    var rngMatch = s.match(/([kK]\d{3,4}(?:\+\d{1,3})?)\s*[~\-–—至到]+\s*([kK]?\d{3,4}(?:\+\d{1,3})?)/);
    if (rngMatch && typeof rf.parseStakeRangeToMeters === "function") {
      var r2 = rf.parseStakeRangeToMeters(rngMatch[1], rngMatch[2]);
      if (r2 && Number.isFinite(r2.startM) && Number.isFinite(r2.endM)) {
        return Math.round((r2.startM + r2.endM) / 2);
      }
    }
    var singleMatch = s.match(/[kK]\d{3,4}(?:\+\d{1,3})?/);
    if (singleMatch) {
      var p1 = rf.parseStakeToMeters(singleMatch[0]);
      if (p1 !== null && Number.isFinite(p1)) return Math.round(p1);
    }
    return null;
  }

  /**
   * 统一解析事件桩号（米）：
   * - 严禁将 null / "" / 0 误判为合法 stakeM（修复 Number(null) === 0 导致旧事件全部落至 K0+000 的根因）
   * - 缺失 stakeM 时回退解析 stake / pileNo，区间桩号取中点供热力落图（不篡改原记录）
   */
  function resolveIssueStakeMeters(ev) {
    if (!ev) return null;
    if (ev.stakeM !== null && ev.stakeM !== undefined && ev.stakeM !== "") {
      var num = Number(ev.stakeM);
      if (Number.isFinite(num) && num > 0) return Math.round(num);
    }
    var fromStake = extractStakeFromText(ev.stake || ev.pileNo || "");
    if (fromStake !== null) return fromStake;
    var fromLoc = extractStakeFromText(ev.location || ev.description || "");
    return fromLoc;
  }

  function computeEventStakeM(ev) {
    return resolveIssueStakeMeters(ev);
  }

  function medianNum(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * 计算卫星图默认居中点与缩放级别（优先按落图热点/有效锚点中位数居中，避免被单一端点或离群错点拉偏）。
   */
  function computeMapViewport(anchors, heatPoints) {
    var src = Array.isArray(heatPoints) && heatPoints.length > 0 ? heatPoints : (Array.isArray(anchors) ? anchors : []);
    if (src.length === 0) return { lat: 23.35, lng: 112.45, zoom: 11 };
    var lats = src.map(function (p) { return Number(p.lat); }).filter(Number.isFinite);
    var lngs = src.map(function (p) { return Number(p.lng); }).filter(Number.isFinite);
    if (lats.length === 0 || lngs.length === 0) return { lat: 23.35, lng: 112.45, zoom: 11 };
    var medLat = medianNum(lats);
    var medLng = medianNum(lngs);
    if (src.length === 1) return { lat: medLat, lng: medLng, zoom: 14 };
    var span = Math.max(Math.max.apply(null, lats) - Math.min.apply(null, lats), Math.max.apply(null, lngs) - Math.min.apply(null, lngs));
    var zoom = span > 0.35 ? 10 : (span > 0.18 ? 11 : (span > 0.08 ? 12 : (span > 0.03 ? 13 : 14)));
    return { lat: medLat, lng: medLng, zoom: zoom };
  }

  function countDuplicateAnchorCoords(anchors) {
    var geo = _geo();
    if (!geo || typeof geo.haversineMeters !== "function") return 0;
    var list = Array.isArray(anchors) ? anchors : [];
    var dupPairs = 0;
    for (var i = 0; i < list.length; i++) {
      for (var j = i + 1; j < list.length; j++) {
        if (Math.abs((list[i].stakeM || 0) - (list[j].stakeM || 0)) < 50) continue;
        var d = geo.haversineMeters(list[i].lat, list[i].lng, list[j].lat, list[j].lng);
        if (d < 15) dupPairs += 1;
      }
    }
    return dupPairs;
  }

  function buildHeatPoints(heatMode, filterTagId, squadId, anchors, tagMap) {
    var geo = _geo();
    var data = App.getData ? App.getData() : {};
    var issues = Array.isArray(data.issues) ? data.issues : [];
    var sites = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var points = [];
    var noStakeItems = [];
    var outOfRangeItems = [];

    if (heatMode !== "features_only") {
      issues.forEach(function (ev) {
        if (!ev || ev.deleted) return;
        var closed = isClosedStatus(ev.status);
        var overdue = isOverdueEvent(ev);
        if (heatMode === "open_overdue" && closed) return;
        var evTags = [].concat(Array.isArray(ev.autoTagIds) ? ev.autoTagIds : [], Array.isArray(ev.manualTagIds) ? ev.manualTagIds : []);
        if (filterTagId && evTags.indexOf(filterTagId) === -1) return;

        var sm = resolveIssueStakeMeters(ev);
        if (sm === null) { noStakeItems.push(ev); return; }
        var coord = geo ? geo.interpolateStakeCoord(sm, anchors, squadId) : null;
        if (!coord) {
          outOfRangeItems.push({ item: ev, stakeM: sm });
          return;
        }
        var maxW = 1;
        evTags.forEach(function (tid) {
          var td = tagMap[tid];
          if (td && Number(td.heatWeight) > maxW) maxW = Number(td.heatWeight);
        });
        var w = (1 + (closed ? 0 : 0.6) + (overdue ? 0.9 : 0)) * maxW;
        points.push({ lat: coord.lat, lng: coord.lng, stakeM: sm, weight: w, type: "event", item: ev });
      });
    }

    if (heatMode === "with_construction") {
      sites.forEach(function (s) {
        if (!s || s.status === "已结束" || s.exitStatus === "已撤场") return;
        var sm = extractStakeFromText(s.stake || "");
        if (sm === null) return;
        var coord = geo ? geo.interpolateStakeCoord(sm, anchors, squadId) : null;
        if (!coord) return;
        points.push({ lat: coord.lat, lng: coord.lng, stakeM: sm, weight: 1.4, type: "construction", item: s });
      });
    }
    return {
      points: points,
      noStakeCount: noStakeItems.length,
      outOfRangeCount: outOfRangeItems.length,
      noStakeItems: noStakeItems,
      outOfRangeItems: outOfRangeItems,
      skippedCount: noStakeItems.length + outOfRangeItems.length
    };
  }

  /**
   * 离线线性桩号热力条（无 AK、断网或锚点不足 2 个时自动展示且始终可用）。
   */
  function renderOfflineLinearHeatmap(host, ctx) {
    host.textContent = "";
    var rf = _rf();
    var squadRange = getSquadRangeMeters();
    var minM = squadRange.startM;
    var maxM = squadRange.endM;
    var bucketSize = 1000;
    var bucketCount = Math.max(1, Math.ceil((maxM - minM) / bucketSize));
    var buckets = [];
    for (var i = 0; i < bucketCount; i++) {
      buckets.push({
        idx: i,
        startM: minM + i * bucketSize,
        endM: minM + (i + 1) * bucketSize,
        events: [],
        zones: [],
        weight: 0
      });
    }

    ctx.zones.forEach(function (z) {
      if (ctx.filterTagId && (z.tagIds || []).indexOf(ctx.filterTagId) === -1) return;
      if (z.startM === null || z.endM === null) return;
      buckets.forEach(function (b) {
        if (z.startM <= b.endM && z.endM >= b.startM) b.zones.push(z);
      });
    });

    if (ctx.heatMode !== "features_only") {
      ctx.issues.forEach(function (ev) {
        if (!ev || ev.deleted) return;
        var closed = isClosedStatus(ev.status);
        if (ctx.heatMode === "open_overdue" && closed) return;
        var evTags = [].concat(Array.isArray(ev.autoTagIds) ? ev.autoTagIds : [], Array.isArray(ev.manualTagIds) ? ev.manualTagIds : []);
        if (ctx.filterTagId && evTags.indexOf(ctx.filterTagId) === -1) return;
        var sm = computeEventStakeM(ev);
        if (sm === null || sm < minM || sm > maxM) return;
        var bIdx = Math.min(bucketCount - 1, Math.max(0, Math.floor((sm - minM) / bucketSize)));
        buckets[bIdx].events.push(ev);
        buckets[bIdx].weight += closed ? 1 : (isOverdueEvent(ev) ? 2.5 : 1.6);
      });
    }

    var maxW = 1;
    buckets.forEach(function (b) { if (b.weight > maxW) maxW = b.weight; });

    var wrap = document.createElement("div");
    wrap.className = "card sat-linear-card";
    var hdr = document.createElement("div");
    hdr.className = "sat-linear-head";
    var ht = document.createElement("strong");
    ht.textContent = "离线线性桩号热力条（" + Math.floor(minM / 1000) + "K – " + Math.ceil(maxM / 1000) + "K · 每格 1km）";
    var hs = document.createElement("span");
    hs.className = "text-muted";
    hs.style.fontSize = "11.5px";
    hs.textContent = "点击任意公里柱查看关联事件与路段特征";
    hdr.appendChild(ht); hdr.appendChild(hs);
    wrap.appendChild(hdr);

    var scroller = document.createElement("div");
    scroller.className = "sat-linear-scroll";
    var strip = document.createElement("div");
    strip.className = "sat-linear-strip";
    var detailBox = document.createElement("div");
    detailBox.className = "sat-linear-detail";
    detailBox.hidden = true;

    buckets.forEach(function (b) {
      var col = document.createElement("button");
      col.type = "button";
      col.className = "sat-bucket-col";
      var hPct = b.weight > 0 ? Math.max(12, Math.round((b.weight / maxW) * 100)) : 4;
      var bar = document.createElement("span");
      bar.className = "sat-bucket-bar";
      bar.style.height = hPct + "%";
      if (b.weight / maxW >= 0.7) bar.style.background = "#EF4444";
      else if (b.weight / maxW >= 0.35) bar.style.background = "#F59E0B";
      else if (b.weight > 0) bar.style.background = "#38BDF8";
      else bar.style.background = "rgba(148,163,184,0.22)";

      var zStrip = document.createElement("span");
      zStrip.className = "sat-bucket-zone-dot";
      if (b.zones.length > 0) {
        var firstTag = (b.zones[0].tagIds || [])[0];
        zStrip.style.background = (ctx.tagMap[firstTag] && ctx.tagMap[firstTag].color) || "#A78BFA";
      }

      var lbl = document.createElement("span");
      lbl.className = "sat-bucket-lbl";
      lbl.textContent = (Math.floor(b.startM / 1000) % 100) + "";
      col.title = "K" + Math.floor(b.startM / 1000) + "–K" + Math.floor(b.endM / 1000) + " · 事件 " + b.events.length + " · 特征 " + b.zones.length;
      col.appendChild(bar);
      col.appendChild(zStrip);
      col.appendChild(lbl);
      col.addEventListener("click", function () {
        detailBox.hidden = false;
        detailBox.textContent = "";
        var dt = document.createElement("div");
        dt.style.cssText = "font-weight:700;font-size:13px;margin-bottom:4px;";
        dt.textContent = "K" + Math.floor(b.startM / 1000) + "–K" + Math.floor(b.endM / 1000) + " 公里段（事件 " + b.events.length + " · 特征区间 " + b.zones.length + "）";
        detailBox.appendChild(dt);
        b.zones.forEach(function (z) {
          var zp = document.createElement("div");
          zp.className = "text-muted"; zp.style.fontSize = "12px";
          zp.textContent = "特征 · " + z.title + (z.inspectTip ? "（" + z.inspectTip + "）" : "");
          detailBox.appendChild(zp);
        });
        b.events.slice(0, 8).forEach(function (ev) {
          var ep = document.createElement("div");
          ep.style.cssText = "font-size:12px;margin-top:2px;";
          ep.textContent = "事件 · " + (ev.stake || "") + " " + String(ev.description || ev.title || "");
          detailBox.appendChild(ep);
        });
        if (b.zones.length === 0 && b.events.length === 0) {
          var em = document.createElement("div"); em.className = "text-muted"; em.style.fontSize = "12px";
          em.textContent = "该公里段暂无关联事件或路段特征。";
          detailBox.appendChild(em);
        }
      });
      strip.appendChild(col);
    });
    scroller.appendChild(strip);
    wrap.appendChild(scroller);
    wrap.appendChild(detailBox);
    host.appendChild(wrap);
  }

  function formatTimeHMS(ts) {
    var d = new Date(ts || Date.now());
    return String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0") + ":" +
      String(d.getSeconds()).padStart(2, "0");
  }

  /**
   * 锚点快速新增/编辑弹窗（BD-09 反算 WGS-84 落库；含实时精度/时间戳、重复与里程失真防呆、保存后清空防复用）。
   */
  function openAnchorFormModal(prefill, onSaved) {
    var rf = _rf();
    var geo = _geo();
    var formWatchId = null;
    var form = document.createElement("div");
    form.className = "section-stack";
    var stakeIn = document.createElement("input");
    stakeIn.type = "text"; stakeIn.className = "form-control"; stakeIn.placeholder = "如 2658639 → K2658+639";
    stakeIn.value = (prefill && prefill.stake) || "";
    if (rf && typeof rf.bindStakeAutoFormat === "function") rf.bindStakeAutoFormat(stakeIn, { mode: "single" });
    var rowLL = document.createElement("div"); rowLL.className = "form-row-2";
    var latIn = document.createElement("input"); latIn.type = "number"; latIn.step = "0.000001"; latIn.className = "form-control";
    latIn.value = prefill && Number.isFinite(Number(prefill.lat)) ? Number(prefill.lat).toFixed(6) : "";
    var lngIn = document.createElement("input"); lngIn.type = "number"; lngIn.step = "0.000001"; lngIn.className = "form-control";
    lngIn.value = prefill && Number.isFinite(Number(prefill.lng)) ? Number(prefill.lng).toFixed(6) : "";
    rowLL.appendChild(App.UI.createFormGroup("纬度 lat (WGS-84)", latIn));
    rowLL.appendChild(App.UI.createFormGroup("经度 lng (WGS-84)", lngIn));

    // 可观测 GPS 状态条（精度 ±XX m + 秒级更新时间戳）
    var gpsStatus = document.createElement("div");
    gpsStatus.className = "text-muted";
    gpsStatus.style.cssText = "font-size:12px;line-height:1.45;font-variant-numeric:tabular-nums;";
    function setGpsStatus(acc, ts, note) {
      var parts = [];
      if (Number.isFinite(Number(acc))) parts.push("精度 ±" + Math.round(Number(acc)) + " m" + (Number(acc) > 50 ? "（偏大，建议到开阔处重试）" : ""));
      if (ts) parts.push(formatTimeHMS(ts) + " 更新");
      if (note) parts.push(note);
      gpsStatus.textContent = parts.join(" · ") || "尚未获取实时 GPS 时间戳";
    }
    if (prefill && prefill.lat !== undefined) {
      setGpsStatus(prefill.accuracy, prefill.ts || Date.now(), prefill.source === "gps" ? "来自单次 GPS" : "来自地图拾取");
    } else {
      setGpsStatus(null, 0, "请先获取 GPS 或在地图拾取坐标");
    }

    // 弹窗内 GPS 刷新按钮 + 仅本弹窗生效的「实时刷新 GPS」开关
    var gpsToolRow = document.createElement("div");
    gpsToolRow.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
    var refreshGpsBtn = document.createElement("button");
    refreshGpsBtn.type = "button";
    refreshGpsBtn.className = "btn btn-sm btn-outline";
    refreshGpsBtn.textContent = "重新获取 GPS";
    var liveToggleBtn = document.createElement("button");
    liveToggleBtn.type = "button";
    liveToggleBtn.className = "btn btn-sm btn-ghost-subtle";
    liveToggleBtn.textContent = "实时刷新 GPS：关";

    function stopFormWatch() {
      if (formWatchId !== null && global.navigator && global.navigator.geolocation) {
        try { global.navigator.geolocation.clearWatch(formWatchId); } catch (_) {}
      }
      formWatchId = null;
      liveToggleBtn.textContent = "实时刷新 GPS：关";
      liveToggleBtn.className = "btn btn-sm btn-ghost-subtle";
    }

    function applyPosToInputs(pos) {
      latIn.value = Number(pos.coords.latitude).toFixed(6);
      lngIn.value = Number(pos.coords.longitude).toFixed(6);
      setGpsStatus(pos.coords.accuracy, pos.timestamp || Date.now(), "");
    }

    refreshGpsBtn.addEventListener("click", function () {
      if (!global.isSecureContext) { errEl.textContent = "当前非 HTTPS 安全环境，浏览器禁止调用 GPS"; errEl.hidden = false; return; }
      if (!global.navigator || !global.navigator.geolocation) { errEl.textContent = "当前设备不支持定位功能"; errEl.hidden = false; return; }
      errEl.hidden = true;
      gpsStatus.textContent = "正在获取最新高精度 GPS…";
      global.navigator.geolocation.getCurrentPosition(
        function (pos) { applyPosToInputs(pos); },
        function (err) {
          var code = err && err.code;
          errEl.textContent = code === 1 ? "定位权限被拒绝" : (code === 2 ? "无法获取当前位置" : "定位超时，请到开阔处重试");
          errEl.hidden = false;
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    });

    liveToggleBtn.addEventListener("click", function () {
      if (formWatchId !== null) { stopFormWatch(); return; }
      if (!global.isSecureContext) { errEl.textContent = "当前非 HTTPS 安全环境，浏览器禁止调用 GPS"; errEl.hidden = false; return; }
      if (!global.navigator || !global.navigator.geolocation) { errEl.textContent = "当前设备不支持定位功能"; errEl.hidden = false; return; }
      errEl.hidden = true;
      liveToggleBtn.textContent = "实时刷新 GPS：开";
      liveToggleBtn.className = "btn btn-sm btn-secondary";
      formWatchId = global.navigator.geolocation.watchPosition(
        function (pos) { applyPosToInputs(pos); },
        function (err) {
          var code = err && err.code;
          if (code === 1) { stopFormWatch(); errEl.textContent = "定位权限被拒绝"; errEl.hidden = false; }
          else { setGpsStatus(null, 0, code === 2 ? "GPS 信号弱" : "定位超时等待重试"); }
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    });
    gpsToolRow.appendChild(refreshGpsBtn);
    gpsToolRow.appendChild(liveToggleBtn);

    var lblIn = document.createElement("input"); lblIn.type = "text"; lblIn.className = "form-control";
    lblIn.placeholder = "如：龙甫服务区 / 黄田互通";
    lblIn.value = (prefill && prefill.label) || "";
    var errEl = document.createElement("div"); errEl.className = "rf-inline-error"; errEl.hidden = true;

    form.appendChild(App.UI.createFormGroup("桩号 *", stakeIn));
    form.appendChild(rowLL);
    form.appendChild(gpsStatus);
    form.appendChild(gpsToolRow);
    form.appendChild(App.UI.createFormGroup("地标备注（选填）", lblIn));
    form.appendChild(errEl);

    var footer = document.createElement("div"); footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var cancelBtn = document.createElement("button"); cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "关闭";
    var saveBtn = document.createElement("button"); saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存锚点";
    footer.appendChild(cancelBtn); footer.appendChild(saveBtn);
    var close = App.UI.openModal({
      title: "新增桩号锚点",
      bodyEl: form,
      footerEl: footer,
      closeOnBackdrop: false,
      onClose: stopFormWatch
    });
    cancelBtn.addEventListener("click", function () { stopFormWatch(); close(); });

    function doPersistAnchor(formattedStake, sm, lat, lng, all) {
      all.push(geo.normalizeStakeAnchor({
        id: "anc_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
        squadId: getCurrentSquadId(),
        stake: formattedStake,
        stakeM: sm,
        lat: lat,
        lng: lng,
        label: lblIn.value.trim(),
        source: (prefill && prefill.source) || "manual_map",
        updatedAt: Date.now(),
        deleted: false
      }, all.length));
      saveAnchorsAll(all);
      // 立即清空旧坐标/精度/时间戳，严防连点复用旧 GPS 坐标
      latIn.value = "";
      lngIn.value = "";
      stakeIn.value = "";
      lblIn.value = "";
      setGpsStatus(null, 0, "已保存，请重新获取 GPS 或在地图拾取下一个点");
      App.UI.showToast("已保存 " + formattedStake + "，请重新获取 GPS 或在地图拾取下一个点", "success");
      if (typeof onSaved === "function") onSaved();
    }

    saveBtn.addEventListener("click", function () {
      errEl.hidden = true;
      var formattedStake = (rf && typeof rf.formatStakeInput === "function")
        ? rf.formatStakeInput(stakeIn.value, { mode: "single", stage: "blur" })
        : stakeIn.value.trim();
      if (formattedStake) stakeIn.value = formattedStake;
      var sm = rf ? rf.parseStakeToMeters(formattedStake) : null;
      var lat = Number(latIn.value), lng = Number(lngIn.value);
      if (sm === null) { errEl.textContent = "桩号格式无效（如 K2658+639）"; errEl.hidden = false; return; }
      if (!geo || !geo.isValidLatLng(lat, lng) || !latIn.value.trim() || !lngIn.value.trim()) {
        errEl.textContent = "经纬度无效，请先获取最新 GPS 或在地图拾取";
        errEl.hidden = false;
        return;
      }
      var all = readAnchorsAll();
      var anomaly = geo.checkAnchorAnomalies ? geo.checkAnchorAnomalies({ stakeM: sm, lat: lat, lng: lng, squadId: getCurrentSquadId() }, all, getCurrentSquadId()) : { warnings: [] };
      if (anomaly.warnings.length > 0 && App.UI && typeof App.UI.confirmDialog === "function") {
        var warnText = anomaly.warnings.map(function (w) { return "• " + w.message; }).join("\n");
        App.UI.confirmDialog("坐标异常核对", warnText, { confirmText: "确认仍要保存", danger: true }).then(function (ok) {
          if (ok) doPersistAnchor(formattedStake, sm, lat, lng, all);
        });
        return;
      }
      doPersistAnchor(formattedStake, sm, lat, lng, all);
    });
  }

  /**
   * 打开「卫星热力图」全屏视图（无 AK 或加载失败自动降级离线线性热力条）。
   */
  function openMapModal() {
    var rf = _rf();
    var geo = _geo();
    var squadId = getCurrentSquadId();
    var heatMode = "all"; // all | open_overdue | with_construction | features_only
    var filterTagId = "";
    var baseLayer = "hybrid"; // satellite | hybrid
    var pickMode = false;
    var mapInst = null;
    var bmapApi = null;
    var isGL = true;
    var heatCanvas = null;
    var isFullscreen = false;
    var resizeObserver = null;
    var lastHeatRedrawRaf = 0;

    // 实时 GPS 巡查监测状态（仅在内存运行，关闭视图立即释放 watchPosition 与 WakeLock）
    var watchId = null;
    var wakeLockSentinel = null;
    var monitoringActive = false;
    var manualDirMode = "auto"; // auto | up | down | both
    var envMode = "normal"; // normal | rain | night
    var prevFix = null;
    var lastAlertState = { text: "未开启巡查监测", warn: false };
    var activeAlertHit = null;
    var cooldownMap = {}; // zoneId -> { ts, stakeM }

    function releaseWakeLock() {
      try {
        if (wakeLockSentinel && typeof wakeLockSentinel.release === "function") {
          wakeLockSentinel.release().catch(function () {});
        }
      } catch (_) {}
      wakeLockSentinel = null;
    }

    function requestWakeLock() {
      try {
        if (global.navigator && global.navigator.wakeLock && typeof global.navigator.wakeLock.request === "function") {
          global.navigator.wakeLock.request("screen").then(function (s) {
            wakeLockSentinel = s;
          }).catch(function () {});
        }
      } catch (_) {}
    }

    function stopMonitoring(silent) {
      monitoringActive = false;
      if (watchId !== null && global.navigator && global.navigator.geolocation) {
        try { global.navigator.geolocation.clearWatch(watchId); } catch (_) {}
      }
      watchId = null;
      releaseWakeLock();
      lastAlertState = { text: "已停止巡查监测", warn: false };
      renderRadarBar();
      if (!silent && App.UI && App.UI.showToast) App.UI.showToast("已停止 GPS 巡查监测并释放常亮", "info");
    }

    var onVisChange = function () {
      if (monitoringActive && global.document && global.document.visibilityState === "visible") {
        requestWakeLock();
      }
    };
    var onBeforeUnload = function () { stopMonitoring(true); };
    if (global.document) global.document.addEventListener("visibilitychange", onVisChange);
    if (global.addEventListener) global.addEventListener("beforeunload", onBeforeUnload);

    var body = document.createElement("div");
    body.className = "section-stack sat-root";

    // 实时 GPS 巡查监测栏 + 接近提示卡
    var radarCard = document.createElement("div");
    radarCard.className = "card sat-radar-card";
    var alertBannerHost = document.createElement("div");
    alertBannerHost.className = "sat-alert-host";
    body.appendChild(radarCard);
    body.appendChild(alertBannerHost);

    function getDirName(k) {
      if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
        if (k === "up") return App.Utils.normalizeDirection("广州方向") || "升序";
        if (k === "down") return App.Utils.normalizeDirection("广西方向") || "降序";
      }
      return k === "up" ? "升序方向" : (k === "down" ? "降序方向" : "双向");
    }

    function isInCooldown(zoneId, curStakeM, cfg) {
      var rec = cooldownMap[zoneId];
      if (!rec) return false;
      var cdMs = (cfg.cooldownMinutes || 10) * 60 * 1000;
      if (Date.now() - rec.ts >= cdMs) return false;
      if (Number.isFinite(rec.stakeM) && Number.isFinite(curStakeM)) {
        if (Math.abs(curStakeM - rec.stakeM) > ((cfg.alertDistanceM || 500) + 500)) return false;
      }
      return true;
    }

    function renderAlertCard(hit, stakeLabel) {
      alertBannerHost.textContent = "";
      if (!hit) return;
      var card = document.createElement("div");
      card.className = "sat-approach-card is-" + (hit.zone.severity || "medium");
      var top = document.createElement("div");
      top.className = "sat-approach-top";
      var distTxt = hit.status === "entered" ? "已进入区间" : ("前方 " + hit.distM + " m");
      var badge = document.createElement("strong");
      badge.textContent = distTxt + " · " + (hit.zone.stakeStart || "");
      var sev = document.createElement("span");
      sev.className = "badge badge-" + (hit.zone.severity === "high" ? "danger" : (hit.zone.severity === "low" ? "primary" : "warning"));
      sev.textContent = hit.zone.severity === "high" ? "高重点" : (hit.zone.severity === "low" ? "低重点" : "中重点");
      top.appendChild(badge); top.appendChild(sev);
      card.appendChild(top);

      var title = document.createElement("div");
      title.className = "sat-approach-title";
      title.textContent = hit.zone.title || "重点观察区间";
      card.appendChild(title);

      if (hit.tags && hit.tags.length > 0) {
        var tgRow = document.createElement("div"); tgRow.className = "rf-chip-group";
        hit.tags.forEach(function (t) {
          var sp = document.createElement("span"); sp.className = "rf-tag-badge";
          var dt = document.createElement("span"); dt.className = "rf-tag-dot"; dt.style.background = t.color || "#38BDF8";
          sp.appendChild(dt); sp.appendChild(document.createTextNode(t.name));
          tgRow.appendChild(sp);
        });
        card.appendChild(tgRow);
      }

      if (hit.zone.inspectTip) {
        var tip = document.createElement("div"); tip.className = "text-muted"; tip.style.fontSize = "12px";
        tip.textContent = "观察要点：" + hit.zone.inspectTip;
        card.appendChild(tip);
      }
      if (hit.eventSummary && hit.eventSummary.openCount > 0) {
        var es = document.createElement("div"); es.className = "sat-approach-ev";
        es.textContent = "当前关联 " + hit.eventSummary.openCount + " 条未闭环事件（逾期 " + (hit.eventSummary.overdueCount || 0) + " 条）";
        card.appendChild(es);
      }

      var ops = document.createElement("div"); ops.className = "sat-approach-ops";
      var okBtn = document.createElement("button"); okBtn.type = "button"; okBtn.className = "btn btn-sm btn-outline";
      okBtn.style.minHeight = "42px"; okBtn.textContent = "正常已观察";
      okBtn.addEventListener("click", function () {
        recordLocalObservation(hit.zone, stakeLabel || hit.zone.stakeStart);
        cooldownMap[hit.zone.id] = { ts: Date.now(), stakeM: hit.zone.startM };
        activeAlertHit = null;
        alertBannerHost.textContent = "";
        App.UI.showToast("已记录观察留痕并进入冷却（不计入事件统计）", "success");
      });
      var issueBtn = document.createElement("button"); issueBtn.type = "button"; issueBtn.className = "btn btn-sm btn-danger-outline";
      issueBtn.style.minHeight = "42px"; issueBtn.textContent = "发现问题登记";
      issueBtn.addEventListener("click", function () {
        if (App.Modules && App.Modules.issues && typeof App.Modules.issues.openIssueModal === "function") {
          App.Modules.issues.openIssueModal(null, {
            stake: stakeLabel || hit.zone.stakeStart || "",
            direction: hit.zone.direction === "up" ? getDirName("up") : (hit.zone.direction === "down" ? getDirName("down") : "")
          });
        }
      });
      ops.appendChild(okBtn); ops.appendChild(issueBtn);
      card.appendChild(ops);
      alertBannerHost.appendChild(card);
    }

    function processFix(lat, lng, accuracy, speedMs, isSim) {
      var c = getContext();
      var rCfg = loadRadarCfg();
      if (!geo || typeof geo.projectCoordToStake !== "function") return;
      var proj = geo.projectCoordToStake(lat, lng, c.anchors, squadId);
      if (!proj) {
        lastAlertState = { text: "锚点不足 2 个，暂无法反算桩号", warn: true };
        renderRadarBar();
        return;
      }
      var speedKmh = Number.isFinite(Number(speedMs)) && speedMs !== null ? Math.round(Number(speedMs) * 3.6) : null;
      var dirDetected = geo.detectTravelDirection(prevFix, { lat: lat, lng: lng, speedKmh: speedKmh, ts: Date.now() }, proj.segmentAzimuthDeg);
      prevFix = { lat: lat, lng: lng, speedKmh: speedKmh, ts: Date.now() };

      var parts = [
        (isSim ? "[模拟] " : "") + "桩号 " + proj.stake,
        "车速 " + (speedKmh !== null ? (speedKmh + " km/h") : "--"),
        "精度 ±" + Math.round(accuracy || 0) + "m"
      ];
      if (proj.offMainline) parts.push("疑似偏离主线(" + Math.round(proj.offsetMeters) + "m)");
      lastAlertState = { text: parts.join(" · "), warn: Boolean(proj.offMainline) };

      if (accuracy > 100 && !isSim) {
        lastAlertState = { text: "定位精度较差 ±" + Math.round(accuracy) + "m，暂不触发提醒", warn: true };
        renderRadarBar();
        return;
      }

      var hits = geo.evaluateApproachZones(
        { stakeM: proj.stakeM, direction: dirDetected, offMainline: proj.offMainline },
        c.zones, c.tags, c.issues,
        { alertDistanceM: rCfg.alertDistanceM, manualDir: manualDirMode, envMode: envMode, squadId: squadId }
      );
      var freshHit = hits.find(function (h) { return isSim || !isInCooldown(h.zone.id, proj.stakeM, rCfg); });
      if (freshHit) {
        activeAlertHit = freshHit;
        cooldownMap[freshHit.zone.id] = { ts: Date.now(), stakeM: proj.stakeM };
        renderAlertCard(freshHit, proj.stake);
        var speechMsg = (freshHit.status === "entered" ? "已进入" : ("前方" + freshHit.distM + "米，")) +
          freshHit.zone.title +
          (freshHit.eventSummary && freshHit.eventSummary.openCount > 0 ? ("，当前存在" + freshHit.eventSummary.openCount + "条未闭环事件") : "");
        speakText(speechMsg, rCfg.voiceEnabled);
      } else if (hits.length > 0 && !activeAlertHit) {
        lastAlertState.text += " · 前方 " + hits[0].distM + "m " + hits[0].zone.title;
      }
      renderRadarBar();
    }

    function openSimModal() {
      var c = getContext();
      var simBody = document.createElement("div"); simBody.className = "section-stack";
      var note = document.createElement("p"); note.className = "text-muted"; note.style.cssText = "margin:0;font-size:12px;";
      note.textContent = "仅在内存模拟一次接近触发提醒卡与语音，严禁向正式库写入任何假数据。";
      var targetSel = document.createElement("select"); targetSel.className = "form-control";
      c.zones.forEach(function (z) {
        var op = document.createElement("option"); op.value = z.id; op.textContent = (z.stakeStart || "") + " · " + z.title;
        targetSel.appendChild(op);
      });
      var stakeIn = document.createElement("input"); stakeIn.type = "text"; stakeIn.className = "form-control";
      stakeIn.placeholder = "或直接输入目标桩号（如 2674200 → K2674+200）";
      if (rf && typeof rf.bindStakeAutoFormat === "function") rf.bindStakeAutoFormat(stakeIn, { mode: "single" });
      simBody.appendChild(note);
      if (c.zones.length > 0) simBody.appendChild(App.UI.createFormGroup("选择已有观察区间", targetSel));
      simBody.appendChild(App.UI.createFormGroup("目标桩号（留空则用上方选中区间）", stakeIn));
      var goBtn = document.createElement("button"); goBtn.type = "button"; goBtn.className = "btn btn-primary btn-block";
      goBtn.textContent = "模拟在前方 450m 接近";
      var closeS = App.UI.openModal({ title: "模拟接近提醒测试（内存）", bodyEl: simBody, footerEl: goBtn });
      goBtn.addEventListener("click", function () {
        var z = c.zones.find(function (x) { return x.id === targetSel.value; }) || null;
        var formattedSimStake = (rf && typeof rf.formatStakeInput === "function" && stakeIn.value.trim())
          ? rf.formatStakeInput(stakeIn.value, { mode: "single", stage: "blur" })
          : stakeIn.value.trim();
        if (formattedSimStake) stakeIn.value = formattedSimStake;
        var targetM = formattedSimStake ? (rf ? rf.parseStakeToMeters(formattedSimStake) : null) : (z ? z.startM : null);
        if (targetM === null) { App.UI.showToast("请先选择区间或输入有效桩号", "warning"); return; }
        var simStakeM = Math.max(0, targetM - 450);
        var rCfg = loadRadarCfg();
        var hits = geo.evaluateApproachZones(
          { stakeM: simStakeM, direction: "up", offMainline: false },
          c.zones, c.tags, c.issues,
          { alertDistanceM: Math.max(500, rCfg.alertDistanceM || 500), manualDir: "up", envMode: envMode, squadId: squadId }
        );
        closeS();
        if (hits.length > 0) {
          renderAlertCard(hits[0], geo.formatMetersToStake(simStakeM));
          speakText("前方" + hits[0].distM + "米，" + hits[0].zone.title +
            (hits[0].eventSummary && hits[0].eventSummary.openCount > 0 ? ("，当前存在" + hits[0].eventSummary.openCount + "条未闭环事件") : ""), rCfg.voiceEnabled);
          App.UI.showToast("模拟触发成功（未写入任何正式数据）", "success");
        } else {
          App.UI.showToast("模拟位置 " + geo.formatMetersToStake(simStakeM) + " 未命中区间", "info");
        }
      });
    }

    function renderRadarBar() {
      radarCard.textContent = "";
      var row = document.createElement("div"); row.className = "sat-radar-row";
      var mainBtn = document.createElement("button"); mainBtn.type = "button";
      mainBtn.className = "btn btn-sm " + (monitoringActive ? "btn-danger-outline" : "btn-primary");
      mainBtn.textContent = monitoringActive ? "停止监测" : "开始巡查监测";
      mainBtn.addEventListener("click", function () {
        if (monitoringActive) { stopMonitoring(false); return; }
        if (!global.isSecureContext) {
          App.UI.showToast("当前非 HTTPS 环境，浏览器禁止调用 GPS", "warning");
          return;
        }
        if (!global.navigator || !global.navigator.geolocation) {
          App.UI.showToast("当前设备不支持 GPS 定位", "warning");
          return;
        }
        var rCfg = loadRadarCfg();
        // iOS Safari 音频手势解锁
        speakText("已开启巡查监测", rCfg.voiceEnabled);
        monitoringActive = true;
        requestWakeLock();
        watchId = global.navigator.geolocation.watchPosition(
          function (pos) {
            processFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, pos.coords.speed, false);
          },
          function (err) {
            var code = err && err.code;
            if (code === 1) {
              stopMonitoring(true);
              App.UI.showToast("定位权限被拒绝，请前往浏览器/系统设置开启位置权限", "warning");
            } else if (code === 2) {
              lastAlertState = { text: "GPS 信号弱（可能在隧道内），等待自动恢复", warn: true };
              renderRadarBar();
            } else {
              lastAlertState = { text: "定位超时，等待下一次刷新", warn: true };
              renderRadarBar();
            }
          },
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
        );
        lastAlertState = { text: "正在获取 GPS 信号…", warn: false };
        renderRadarBar();
      });

      var dirSel = document.createElement("select"); dirSel.className = "form-control sat-mini-sel";
      [
        { v: "auto", l: "方向:自动" },
        { v: "up", l: getDirName("up") },
        { v: "down", l: getDirName("down") },
        { v: "both", l: "双向" }
      ].forEach(function (d) {
        var op = document.createElement("option"); op.value = d.v; op.textContent = d.l; dirSel.appendChild(op);
      });
      dirSel.value = manualDirMode;
      dirSel.addEventListener("change", function () { manualDirMode = dirSel.value; });

      var envSel = document.createElement("select"); envSel.className = "form-control sat-mini-sel";
      [{ v: "normal", l: "常规" }, { v: "rain", l: "雨天" }, { v: "night", l: "夜间" }].forEach(function (e) {
        var op = document.createElement("option"); op.value = e.v; op.textContent = e.l; envSel.appendChild(op);
      });
      envSel.value = envMode;
      envSel.addEventListener("change", function () { envMode = envSel.value; });

      var simBtn = document.createElement("button"); simBtn.type = "button";
      simBtn.className = "btn btn-sm btn-ghost-subtle";
      simBtn.textContent = "模拟测试";
      simBtn.addEventListener("click", openSimModal);

      row.appendChild(mainBtn); row.appendChild(dirSel); row.appendChild(envSel); row.appendChild(simBtn);
      radarCard.appendChild(row);

      var stLine = document.createElement("div");
      stLine.className = "sat-radar-status" + (lastAlertState.warn ? " is-warn" : "");
      stLine.textContent = lastAlertState.text;
      radarCard.appendChild(stLine);

      var pwaNote = document.createElement("div");
      pwaNote.className = "text-muted";
      pwaNote.style.fontSize = "11px";
      pwaNote.textContent = "纯 PWA 模式下切后台或锁屏可能暂停提醒，巡查时请保持前台亮屏";
      radarCard.appendChild(pwaNote);
    }
    renderRadarBar();

    // 控制栏：口径切换 + 标签筛选 + 底图切换
    var ctrl = document.createElement("div");
    ctrl.className = "card rf-ctrl-card";
    var modeRow = document.createElement("div");
    modeRow.className = "rf-chip-group";
    var statusTip = document.createElement("div");
    statusTip.className = "text-muted";
    statusTip.style.fontSize = "12px";

    var mapStage = document.createElement("div");
    mapStage.className = "sat-map-stage";
    var fallbackHost = document.createElement("div");
    fallbackHost.className = "section-stack sat-linear-host";

    // 全屏可铺满视口外壳（包裹卫星画布 + 离线线性热力条 + 悬浮控制条）
    var viewportShell = document.createElement("div");
    viewportShell.className = "sat-viewport-shell";
    var fsBar = document.createElement("div");
    fsBar.className = "sat-fs-bar";
    var fsToggleBtn = document.createElement("button");
    fsToggleBtn.type = "button";
    fsToggleBtn.className = "btn btn-sm btn-secondary sat-fs-btn";
    fsToggleBtn.textContent = "全屏展开";
    var layerToggleBtn = document.createElement("button");
    layerToggleBtn.type = "button";
    layerToggleBtn.className = "btn btn-sm btn-outline sat-fs-btn";
    layerToggleBtn.textContent = "纯卫星";
    layerToggleBtn.addEventListener("click", function () {
      baseLayer = baseLayer === "hybrid" ? "satellite" : "hybrid";
      layerToggleBtn.textContent = baseLayer === "hybrid" ? "纯卫星" : "混合路网";
      if (mapInst) {
        if (isGL && global.BMAP_EARTH_MAP && global.BMAP_SATELLITE_MAP) {
          mapInst.setMapType(baseLayer === "satellite" ? global.BMAP_EARTH_MAP : global.BMAP_SATELLITE_MAP);
        } else if (global.BMAP_HYBRID_MAP && global.BMAP_SATELLITE_MAP) {
          mapInst.setMapType(baseLayer === "satellite" ? global.BMAP_SATELLITE_MAP : global.BMAP_HYBRID_MAP);
        }
      }
    });
    fsBar.appendChild(layerToggleBtn);
    fsBar.appendChild(fsToggleBtn);
    viewportShell.appendChild(fsBar);
    viewportShell.appendChild(mapStage);
    viewportShell.appendChild(fallbackHost);

    var anchorDrawer = document.createElement("details");
    anchorDrawer.className = "card sat-anchor-drawer";
    var anchorSummary = document.createElement("summary");
    anchorDrawer.appendChild(anchorSummary);
    var anchorBody = document.createElement("div");
    anchorBody.className = "section-stack";
    anchorBody.style.marginTop = "8px";
    anchorDrawer.appendChild(anchorBody);

    function getContext() {
      var tags = rf ? rf.getTagDefs().filter(function (t) { return t && !t.deleted; }) : [];
      var tagMap = {};
      tags.forEach(function (t) { tagMap[t.id] = t; });
      var zones = rf ? rf.getZones({ squadId: squadId }).filter(function (z) { return z.enabled !== false && !z.deleted; }) : [];
      var anchors = geo ? geo.getSortedActiveAnchors(readAnchorsAll(), squadId) : [];
      var issues = (App.getData && App.getData().issues) ? App.getData().issues : [];
      return { tags: tags, tagMap: tagMap, zones: zones, anchors: anchors, issues: issues };
    }

    function drawCanvasHeat(points) {
      if (!mapInst || !bmapApi || !heatCanvas) return;
      var w = mapStage.clientWidth || 600;
      var h = mapStage.clientHeight || 360;
      var dpr = Math.max(1, Math.min(3, Number(global.devicePixelRatio) || 1));
      heatCanvas.width = Math.round(w * dpr);
      heatCanvas.height = Math.round(h * dpr);
      heatCanvas.style.width = w + "px";
      heatCanvas.style.height = h + "px";
      var ctx2d = heatCanvas.getContext("2d");
      if (!ctx2d) return;
      if (typeof ctx2d.setTransform === "function") ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, w, h);
      points.forEach(function (pt) {
        var bd = geo ? geo.wgs84ToBd09(pt.lat, pt.lng) : pt;
        var bpt = new bmapApi.Point(bd.lng, bd.lat);
        var px = typeof mapInst.pointToPixel === "function" ? mapInst.pointToPixel(bpt) : null;
        if (!px || px.x < -80 || px.x > w + 80 || px.y < -80 || px.y > h + 80) return;
        var r = Math.min(56, Math.max(18, 22 + pt.weight * 9));
        var grad = ctx2d.createRadialGradient(px.x, px.y, 2, px.x, px.y, r);
        var alpha = Math.min(0.72, 0.30 + pt.weight * 0.14);
        grad.addColorStop(0, "rgba(239, 68, 68, " + alpha.toFixed(2) + ")");
        grad.addColorStop(0.45, "rgba(245, 158, 11, " + (alpha * 0.68).toFixed(2) + ")");
        grad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx2d.fillStyle = grad;
        ctx2d.beginPath();
        ctx2d.arc(px.x, px.y, r, 0, Math.PI * 2);
        ctx2d.fill();
        // 单点核心微亮点，防止低缩放倍率下热斑不易察觉
        ctx2d.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx2d.beginPath();
        ctx2d.arc(px.x, px.y, 3.2, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.strokeStyle = "rgba(220, 38, 38, 0.9)";
        ctx2d.lineWidth = 1.5;
        ctx2d.stroke();
      });
      if (showAnchorDots && Array.isArray(lastAnchorList)) {
        lastAnchorList.forEach(function (a) {
          var bdA = geo ? geo.wgs84ToBd09(a.lat, a.lng) : a;
          var pxA = typeof mapInst.pointToPixel === "function" ? mapInst.pointToPixel(new bmapApi.Point(bdA.lng, bdA.lat)) : null;
          if (!pxA || pxA.x < -20 || pxA.x > w + 20 || pxA.y < -20 || pxA.y > h + 20) return;
          ctx2d.fillStyle = a.source === "gps" ? "#22C55E" : "#38BDF8";
          ctx2d.beginPath();
          ctx2d.arc(pxA.x, pxA.y, 3.5, 0, Math.PI * 2);
          ctx2d.fill();
          ctx2d.strokeStyle = "#0F172A";
          ctx2d.lineWidth = 1;
          ctx2d.stroke();
        });
      }
    }

    function scheduleViewportRedraw() {
      if (lastHeatRedrawRaf && global.cancelAnimationFrame) {
        global.cancelAnimationFrame(lastHeatRedrawRaf);
      }
      var run = function () {
        lastHeatRedrawRaf = 0;
        if (mapInst && typeof mapInst.checkResize === "function") {
          try { mapInst.checkResize(); } catch (_) {}
        }
        if (mapInst && bmapApi) {
          var cNow = getContext();
          drawCanvasHeat(buildHeatPoints(heatMode, filterTagId, squadId, cNow.anchors, cNow.tagMap).points);
        }
      };
      if (global.requestAnimationFrame) lastHeatRedrawRaf = global.requestAnimationFrame(run);
      else run();
    }

    function setFullscreen(next) {
      isFullscreen = Boolean(next);
      viewportShell.classList.toggle("is-css-fullscreen", isFullscreen);
      fsToggleBtn.textContent = isFullscreen ? "退出全屏" : "全屏展开";
      if (global.document && global.document.body) {
        global.document.body.classList.toggle("sat-body-lock", isFullscreen);
      }
      scheduleViewportRedraw();
    }
    fsToggleBtn.addEventListener("click", function () { setFullscreen(!isFullscreen); });

    var onEscKey = function (ev) {
      if (isFullscreen && ev && ev.key === "Escape") {
        ev.stopPropagation();
        ev.preventDefault();
        setFullscreen(false);
      }
    };
    if (global.document) global.document.addEventListener("keydown", onEscKey, true);

    var onWinResize = function () { scheduleViewportRedraw(); };
    if (typeof global.ResizeObserver === "function") {
      try {
        resizeObserver = new global.ResizeObserver(function () { scheduleViewportRedraw(); });
        resizeObserver.observe(mapStage);
      } catch (_) {
        resizeObserver = null;
      }
    }
    if (!resizeObserver && global.addEventListener) {
      global.addEventListener("resize", onWinResize);
    }

    var showAnchorDots = true;
    var lastAnchorList = [];

    function openUnmappedDetailModal(hp, anchors) {
      var box = document.createElement("div");
      box.className = "section-stack";
      var minS = anchors.length > 0 ? geo.formatMetersToStake(anchors[0].stakeM) : "—";
      var maxS = anchors.length > 0 ? geo.formatMetersToStake(anchors[anchors.length - 1].stakeM) : "—";
      var head = document.createElement("div");
      head.className = "text-muted";
      head.style.fontSize = "12.5px";
      head.textContent = "当前锚点范围：" + minS + " ～ " + maxS + "（共 " + anchors.length + " 个）· 疑似重复坐标对：" + countDuplicateAnchorCoords(anchors);
      box.appendChild(head);

      var oorTitle = document.createElement("strong");
      oorTitle.textContent = "超出锚点范围（" + hp.outOfRangeCount + " 条，抽样前 20 条）";
      box.appendChild(oorTitle);
      if (hp.outOfRangeCount === 0) {
        var none1 = document.createElement("div"); none1.className = "text-muted"; none1.style.fontSize = "12px"; none1.textContent = "无超范围事件";
        box.appendChild(none1);
      } else {
        hp.outOfRangeItems.slice(0, 20).forEach(function (x) {
          var row = document.createElement("div"); row.style.cssText = "font-size:12px;padding:4px 0;border-bottom:1px dashed var(--border);";
          row.textContent = (x.item.stake || geo.formatMetersToStake(x.stakeM)) + " · " + String(x.item.description || "").slice(0, 36);
          box.appendChild(row);
        });
      }

      var nsTitle = document.createElement("strong");
      nsTitle.textContent = "无有效桩号（" + hp.noStakeCount + " 条，抽样前 20 条）";
      box.appendChild(nsTitle);
      if (hp.noStakeCount === 0) {
        var none2 = document.createElement("div"); none2.className = "text-muted"; none2.style.fontSize = "12px"; none2.textContent = "无缺少桩号事件";
        box.appendChild(none2);
      } else {
        hp.noStakeItems.slice(0, 20).forEach(function (ev) {
          var row = document.createElement("div"); row.style.cssText = "font-size:12px;padding:4px 0;border-bottom:1px dashed var(--border);";
          row.textContent = (ev.stake ? ("[" + ev.stake + "] ") : "[无桩号] ") + String(ev.description || "").slice(0, 36);
          box.appendChild(row);
        });
      }
      var closeB = document.createElement("button"); closeB.type = "button"; closeB.className = "btn btn-outline btn-block"; closeB.textContent = "关闭";
      var cl = App.UI.openModal({ title: "未落图事件明细（只读排查）", bodyEl: box, footerEl: closeB });
      closeB.addEventListener("click", cl);
    }

    function renderOverlaysAndHeat() {
      var c = getContext();
      lastAnchorList = c.anchors;
      var hp = buildHeatPoints(heatMode, filterTagId, squadId, c.anchors, c.tagMap);
      var rangeHint = "";
      if (c.anchors.length > 0 && geo && typeof geo.formatMetersToStake === "function") {
        rangeHint = "（" + geo.formatMetersToStake(c.anchors[0].stakeM) + "–" + geo.formatMetersToStake(c.anchors[c.anchors.length - 1].stakeM) + "）";
      }
      statusTip.textContent = "";
      var summarySpan = document.createElement("span");
      summarySpan.textContent = "已校准锚点 " + c.anchors.length + " 个" + rangeHint +
        " · 落图热点 " + hp.points.length + " 个" +
        " · 无桩号 " + hp.noStakeCount + " 条" +
        " · 超锚点范围 " + hp.outOfRangeCount + " 条";
      statusTip.appendChild(summarySpan);
      if (hp.skippedCount > 0) {
        var detBtn = document.createElement("button");
        detBtn.type = "button";
        detBtn.className = "btn btn-sm btn-ghost-subtle";
        detBtn.style.cssText = "margin-left:6px;min-height:24px;padding:1px 7px;font-size:11.5px;";
        detBtn.textContent = "查看明细";
        detBtn.addEventListener("click", function () { openUnmappedDetailModal(hp, c.anchors); });
        statusTip.appendChild(detBtn);
      }
      renderOfflineLinearHeatmap(fallbackHost, Object.assign({}, c, { heatMode: heatMode, filterTagId: filterTagId }));
      if (!mapInst || !bmapApi) return;
      if (typeof mapInst.clearOverlays === "function") mapInst.clearOverlays();
      c.zones.forEach(function (z) {
        if (filterTagId && (z.tagIds || []).indexOf(filterTagId) === -1) return;
        var pts = geo ? geo.sampleZoneCoords(z, c.anchors, 500, squadId) : [];
        if (pts.length === 0) return;
        var firstTag = (z.tagIds || [])[0];
        var col = (c.tagMap[firstTag] && c.tagMap[firstTag].color) || "#38BDF8";
        var bPts = pts.map(function (p) {
          var bd = geo.wgs84ToBd09(p.lat, p.lng);
          return new bmapApi.Point(bd.lng, bd.lat);
        });
        if (bPts.length >= 2 && typeof bmapApi.Polyline === "function") {
          var poly = new bmapApi.Polyline(bPts, { strokeColor: col, strokeWeight: 6, strokeOpacity: 0.78 });
          mapInst.addOverlay(poly);
        } else if (typeof bmapApi.Marker === "function") {
          mapInst.addOverlay(new bmapApi.Marker(bPts[0]));
        }
      });
      drawCanvasHeat(hp.points);
    }

    function renderAnchorDrawer() {
      var c = getContext();
      anchorSummary.textContent = "桩号锚点管理（" + c.anchors.length + " 个）";
      anchorBody.textContent = "";
      var hint = document.createElement("p");
      hint.className = "text-muted"; hint.style.cssText = "margin:0;font-size:12px;";
      var dupCnt = countDuplicateAnchorCoords(c.anchors);
      var covTxt = c.anchors.length > 0 && geo
        ? ("覆盖 " + geo.formatMetersToStake(c.anchors[0].stakeM) + "–" + geo.formatMetersToStake(c.anchors[c.anchors.length - 1].stakeM) + " · 疑似重复坐标对 " + dupCnt)
        : "尚未录入锚点";
      hint.textContent = "只读排查：" + covTxt + "。建议在起终点、服务区、互通及急弯/桥隧口标注 15–25 个锚点。";
      anchorBody.appendChild(hint);

      var btnRow = document.createElement("div"); btnRow.className = "rf-chip-group";
      var dotsBtn = document.createElement("button"); dotsBtn.type = "button";
      dotsBtn.className = "btn btn-sm " + (showAnchorDots ? "btn-primary" : "btn-outline");
      dotsBtn.textContent = showAnchorDots ? "隐藏锚点圆点" : "显示锚点圆点";
      dotsBtn.addEventListener("click", function () {
        showAnchorDots = !showAnchorDots;
        renderAnchorDrawer();
        renderOverlaysAndHeat();
      });
      btnRow.appendChild(dotsBtn);
      var pickBtn = document.createElement("button"); pickBtn.type = "button";
      pickBtn.className = "btn btn-sm " + (pickMode ? "btn-primary" : "btn-outline");
      pickBtn.textContent = pickMode ? "正在拾点（点卫星图）" : "地图点击拾取";
      pickBtn.addEventListener("click", function () {
        pickMode = !pickMode;
        renderAnchorDrawer();
      });
      var gpsBtn = document.createElement("button"); gpsBtn.type = "button"; gpsBtn.className = "btn btn-sm btn-outline";
      gpsBtn.textContent = "单次 GPS 校准";
      gpsBtn.addEventListener("click", function () {
        if (!global.isSecureContext) {
          App.UI.showToast("当前环境非 HTTPS 安全上下文，浏览器可能拦截定位", "warning");
        }
        if (!global.navigator || !global.navigator.geolocation) {
          App.UI.showToast("当前设备不支持定位功能", "warning");
          return;
        }
        global.navigator.geolocation.getCurrentPosition(
          function (pos) {
            openAnchorFormModal({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              ts: pos.timestamp || Date.now(),
              source: "gps"
            }, function () {
              renderAnchorDrawer(); renderOverlaysAndHeat();
            });
          },
          function (err) {
            var code = err && err.code;
            var msg = code === 1 ? "定位权限被拒绝" : (code === 2 ? "无法获取当前位置" : "定位超时，请到开阔处重试");
            App.UI.showToast(msg, "warning");
          },
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
      });
      var expCsvBtn = document.createElement("button"); expCsvBtn.type = "button"; expCsvBtn.className = "btn btn-sm btn-ghost-subtle";
      expCsvBtn.textContent = "导出 CSV";
      expCsvBtn.addEventListener("click", function () {
        if (App.Utils && App.Utils.triggerBlobDownload) {
          App.Utils.triggerBlobDownload("\uFEFF" + geo.exportAnchorsCsv(c.anchors), "桩号锚点-" + squadId + ".csv", "text/csv;charset=utf-8;");
        }
      });
      var expGeoBtn = document.createElement("button"); expGeoBtn.type = "button"; expGeoBtn.className = "btn btn-sm btn-ghost-subtle";
      expGeoBtn.textContent = "导出 GeoJSON";
      expGeoBtn.addEventListener("click", function () {
        if (App.Utils && App.Utils.triggerBlobDownload) {
          App.Utils.triggerBlobDownload(geo.exportAnchorsGeoJson(c.anchors), "桩号锚点-" + squadId + ".geojson", "application/json;charset=utf-8;");
        }
      });
      var impBtn = document.createElement("button"); impBtn.type = "button"; impBtn.className = "btn btn-sm btn-ghost-subtle";
      impBtn.textContent = "导入 CSV/GeoJSON";
      impBtn.addEventListener("click", function () {
        var ta = document.createElement("textarea"); ta.className = "form-control"; ta.rows = 6;
        ta.placeholder = "粘贴 CSV（stake,lat,lng,label）或 GeoJSON FeatureCollection…";
        var okB = document.createElement("button"); okB.type = "button"; okB.className = "btn btn-primary btn-block"; okB.textContent = "解析并导入";
        var closeI = App.UI.openModal({ title: "导入桩号锚点", bodyEl: ta, footerEl: okB });
        okB.addEventListener("click", function () {
          var txt = ta.value.trim();
          var parsed = txt.startsWith("{") ? geo.parseAnchorsGeoJson(txt, squadId) : geo.parseAnchorsCsv(txt, squadId);
          if (parsed.anchors.length === 0) {
            App.UI.showToast(parsed.errors[0] || "未解析到有效锚点", "warning");
            return;
          }
          var merged = readAnchorsAll().concat(parsed.anchors);
          saveAnchorsAll(merged);
          closeI();
          App.UI.showToast("已导入 " + parsed.anchors.length + " 个锚点" + (parsed.errors.length > 0 ? ("（忽略 " + parsed.errors.length + " 行异常）") : ""), "success");
          renderAnchorDrawer(); renderOverlaysAndHeat();
        });
      });
      btnRow.appendChild(pickBtn); btnRow.appendChild(gpsBtn); btnRow.appendChild(expCsvBtn); btnRow.appendChild(expGeoBtn); btnRow.appendChild(impBtn);
      anchorBody.appendChild(btnRow);

      c.anchors.forEach(function (a) {
        var row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px dashed var(--border);font-size:12px;";
        var info = document.createElement("span");
        info.textContent = a.stake + (a.label ? (" · " + a.label) : "") + " (" + a.lat + ", " + a.lng + ")";
        var delB = document.createElement("button"); delB.type = "button"; delB.className = "btn btn-sm btn-danger-outline";
        delB.textContent = "删除";
        delB.addEventListener("click", function () {
          App.UI.confirmDialog("删除锚点", "确认删除锚点「" + a.stake + "」？", { confirmText: "删除", danger: true }).then(function (ok) {
            if (!ok) return;
            var next = readAnchorsAll().map(function (x) { return x.id === a.id ? Object.assign({}, x, { deleted: true, updatedAt: Date.now() }) : x; });
            saveAnchorsAll(next);
            renderAnchorDrawer(); renderOverlaysAndHeat();
          });
        });
        row.appendChild(info); row.appendChild(delB);
        anchorBody.appendChild(row);
      });
    }

    function renderFilterBar() {
      modeRow.textContent = "";
      [
        { k: "all", l: "全部事件热度" },
        { k: "open_overdue", l: "仅未闭环与逾期" },
        { k: "with_construction", l: "含在施施工" },
        { k: "features_only", l: "仅路段特征" }
      ].forEach(function (m) {
        var b = document.createElement("button"); b.type = "button";
        b.className = "rf-select-pill" + (heatMode === m.k ? " is-selected" : "");
        b.textContent = m.l;
        b.addEventListener("click", function () { heatMode = m.k; renderFilterBar(); renderOverlaysAndHeat(); });
        modeRow.appendChild(b);
      });
      var c = getContext();
      c.tags.filter(function (t) { return t.enabled; }).forEach(function (t) {
        var tb = document.createElement("button"); tb.type = "button";
        tb.className = "rf-select-pill" + (filterTagId === t.id ? " is-selected" : "");
        var dt = document.createElement("span"); dt.className = "rf-tag-dot"; dt.style.background = t.color || "#38BDF8";
        tb.appendChild(dt); tb.appendChild(document.createTextNode(t.name));
        tb.addEventListener("click", function () { filterTagId = filterTagId === t.id ? "" : t.id; renderFilterBar(); renderOverlaysAndHeat(); });
        modeRow.appendChild(tb);
      });
    }

    function mountMapOrFallback() {
      mapStage.textContent = "";
      var ak = getLocalAk();
      if (!ak) {
        var noAk = document.createElement("div"); noAk.className = "sat-fallback-banner";
        noAk.textContent = "未配置本机百度地图 AK，已自动切换至离线线性桩号热力条（可在「设置 → 卫星地图配置」填写 AK）。";
        mapStage.appendChild(noAk);
        renderOverlaysAndHeat();
        return;
      }
      var loading = document.createElement("div"); loading.className = "sat-fallback-banner";
      loading.textContent = "正在按需加载百度卫星地图…";
      mapStage.appendChild(loading);
      loadBaiduMapApi(ak).then(function (res) {
        bmapApi = res.api; isGL = res.isGL;
        mapStage.textContent = "";
        var mapDiv = document.createElement("div"); mapDiv.className = "sat-bmap-canvas";
        heatCanvas = document.createElement("canvas"); heatCanvas.className = "sat-heat-overlay";
        mapStage.appendChild(mapDiv);
        mapStage.appendChild(heatCanvas);

        mapInst = new bmapApi.Map(mapDiv);
        var c = getContext();
        lastAnchorList = c.anchors;
        var initHp = buildHeatPoints(heatMode, filterTagId, squadId, c.anchors, c.tagMap);
        var vp = computeMapViewport(c.anchors, initHp.points);
        var initPt = geo.wgs84ToBd09(vp.lat, vp.lng);
        mapInst.centerAndZoom(new bmapApi.Point(initPt.lng, initPt.lat), vp.zoom);
        if (typeof mapInst.enableScrollWheelZoom === "function") mapInst.enableScrollWheelZoom(true);
        if (isGL && global.BMAP_EARTH_MAP) mapInst.setMapType(baseLayer === "satellite" ? global.BMAP_EARTH_MAP : global.BMAP_SATELLITE_MAP);
        else if (global.BMAP_HYBRID_MAP && global.BMAP_SATELLITE_MAP) mapInst.setMapType(baseLayer === "satellite" ? global.BMAP_SATELLITE_MAP : global.BMAP_HYBRID_MAP);

        ["moveend", "zoomend", "dragend"].forEach(function (evName) {
          if (typeof mapInst.addEventListener === "function") {
            mapInst.addEventListener(evName, function () {
              var cNow = getContext();
              drawCanvasHeat(buildHeatPoints(heatMode, filterTagId, squadId, cNow.anchors, cNow.tagMap).points);
            });
          }
        });
        if (typeof mapInst.addEventListener === "function") {
          mapInst.addEventListener("click", function (ev) {
            if (!pickMode || !ev || !ev.latlng) return;
            var wgs = geo.bd09ToWgs84(ev.latlng.lat, ev.latlng.lng);
            pickMode = false;
            openAnchorFormModal({ lat: wgs.lat, lng: wgs.lng, source: "manual_map" }, function () {
              renderAnchorDrawer(); renderOverlaysAndHeat();
            });
          });
        }
        renderOverlaysAndHeat();
      }).catch(function (err) {
        mapStage.textContent = "";
        var banner = document.createElement("div"); banner.className = "sat-fallback-banner is-error";
        var msg = document.createElement("span"); msg.textContent = (err && err.message) || "卫星图加载失败，已降级为离线线性热力条";
        var retry = document.createElement("button"); retry.type = "button"; retry.className = "btn btn-sm btn-outline"; retry.textContent = "重试加载卫星图";
        retry.addEventListener("click", mountMapOrFallback);
        banner.appendChild(msg); banner.appendChild(retry);
        mapStage.appendChild(banner);
        renderOverlaysAndHeat();
      });
    }

    ctrl.appendChild(modeRow);
    ctrl.appendChild(statusTip);
    body.appendChild(ctrl);
    body.appendChild(viewportShell);
    body.appendChild(anchorDrawer);

    renderFilterBar();
    renderAnchorDrawer();
    mountMapOrFallback();

    var closeBtn = document.createElement("button");
    closeBtn.type = "button"; closeBtn.className = "btn btn-outline modal-return-btn"; closeBtn.textContent = "返回";
    var close = App.UI.openModal({
      title: "卫星热力图",
      subtitle: "路段特征叠加 · 桩号锚点插值 · 离线线性降级",
      bodyEl: body,
      footerEl: closeBtn,
      fullscreen: true
    });
    // 解除宽屏 760px 窄栏限制，仅作用于本卫星热力图弹窗
    var mRoot = global.document && global.document.getElementById("modal-root");
    if (mRoot) {
      var panels = mRoot.querySelectorAll(".modal-panel.is-fullscreen");
      if (panels.length > 0) panels[panels.length - 1].classList.add("is-sat-wide");
    }
    closeBtn.addEventListener("click", function () {
      setFullscreen(false);
      stopMonitoring(true);
      if (resizeObserver) { try { resizeObserver.disconnect(); } catch (_) {} resizeObserver = null; }
      if (global.removeEventListener) global.removeEventListener("resize", onWinResize);
      if (global.document) global.document.removeEventListener("keydown", onEscKey, true);
      if (global.document) global.document.removeEventListener("visibilitychange", onVisChange);
      if (global.removeEventListener) global.removeEventListener("beforeunload", onBeforeUnload);
      if (global.document && global.document.body) global.document.body.classList.remove("sat-body-lock");
      close();
    });
  }

  App.SatelliteMapUI = {
    LOCAL_AK_KEY: LOCAL_AK_KEY,
    getLocalAk: getLocalAk,
    setLocalAk: setLocalAk,
    resolveIssueStakeMeters: resolveIssueStakeMeters,
    buildHeatPoints: buildHeatPoints,
    computeMapViewport: computeMapViewport,
    countDuplicateAnchorCoords: countDuplicateAnchorCoords,
    createSettingsCard: createSettingsCard,
    openMapModal: openMapModal
  };
  App.Modules = App.Modules || {};
  App.Modules["satellite-map-ui"] = App.SatelliteMapUI;
})(window);
