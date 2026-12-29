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
  var BMAP_LOAD_TIMEOUT_MS = 9000;
  var bmapLoadPromise = null;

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

  function computeEventStakeM(ev) {
    if (!ev) return null;
    if (Number.isFinite(Number(ev.stakeM))) return Math.round(Number(ev.stakeM));
    var rf = _rf();
    if (!rf) return null;
    return rf.parseStakeToMeters(ev.stake || "");
  }

  function buildHeatPoints(heatMode, filterTagId, squadId, anchors, tagMap) {
    var geo = _geo();
    var data = App.getData ? App.getData() : {};
    var issues = Array.isArray(data.issues) ? data.issues : [];
    var sites = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var points = [];
    var skippedCount = 0;

    if (heatMode !== "features_only") {
      issues.forEach(function (ev) {
        if (!ev || ev.deleted) return;
        var closed = isClosedStatus(ev.status);
        var overdue = isOverdueEvent(ev);
        if (heatMode === "open_overdue" && closed) return;
        var evTags = [].concat(Array.isArray(ev.autoTagIds) ? ev.autoTagIds : [], Array.isArray(ev.manualTagIds) ? ev.manualTagIds : []);
        if (filterTagId && evTags.indexOf(filterTagId) === -1) return;

        var sm = computeEventStakeM(ev);
        if (sm === null) { skippedCount += 1; return; }
        var coord = geo ? geo.interpolateStakeCoord(sm, anchors, squadId) : null;
        if (!coord) { skippedCount += 1; return; }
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
        var rf = _rf();
        var sm = rf ? rf.parseStakeToMeters(s.stake || "") : null;
        if (sm === null) return;
        var coord = geo ? geo.interpolateStakeCoord(sm, anchors, squadId) : null;
        if (!coord) return;
        points.push({ lat: coord.lat, lng: coord.lng, stakeM: sm, weight: 1.4, type: "construction", item: s });
      });
    }
    return { points: points, skippedCount: skippedCount };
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

  /**
   * 锚点快速新增/编辑弹窗（BD-09 反算 WGS-84 落库）。
   */
  function openAnchorFormModal(prefill, onSaved) {
    var rf = _rf();
    var geo = _geo();
    var form = document.createElement("div");
    form.className = "section-stack";
    var stakeIn = document.createElement("input");
    stakeIn.type = "text"; stakeIn.className = "form-control"; stakeIn.placeholder = "如：K2658+639";
    stakeIn.value = (prefill && prefill.stake) || "";
    var rowLL = document.createElement("div"); rowLL.className = "form-row-2";
    var latIn = document.createElement("input"); latIn.type = "number"; latIn.step = "0.000001"; latIn.className = "form-control";
    latIn.value = prefill && prefill.lat !== undefined ? String(Math.round(prefill.lat * 1e6) / 1e6) : "";
    var lngIn = document.createElement("input"); lngIn.type = "number"; lngIn.step = "0.000001"; lngIn.className = "form-control";
    lngIn.value = prefill && prefill.lng !== undefined ? String(Math.round(prefill.lng * 1e6) / 1e6) : "";
    rowLL.appendChild(App.UI.createFormGroup("纬度 lat (WGS-84)", latIn));
    rowLL.appendChild(App.UI.createFormGroup("经度 lng (WGS-84)", lngIn));
    var lblIn = document.createElement("input"); lblIn.type = "text"; lblIn.className = "form-control";
    lblIn.placeholder = "如：龙甫服务区 / 黄田互通";
    lblIn.value = (prefill && prefill.label) || "";
    var errEl = document.createElement("div"); errEl.className = "rf-inline-error"; errEl.hidden = true;

    form.appendChild(App.UI.createFormGroup("桩号 *", stakeIn));
    form.appendChild(rowLL);
    form.appendChild(App.UI.createFormGroup("地标备注（选填）", lblIn));
    form.appendChild(errEl);

    var footer = document.createElement("div"); footer.style.cssText = "display:flex;gap:8px;width:100%;";
    var cancelBtn = document.createElement("button"); cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button"); saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存锚点";
    footer.appendChild(cancelBtn); footer.appendChild(saveBtn);
    var close = App.UI.openModal({ title: "新增桩号锚点", bodyEl: form, footerEl: footer, closeOnBackdrop: false });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      var sm = rf ? rf.parseStakeToMeters(stakeIn.value) : null;
      var lat = Number(latIn.value), lng = Number(lngIn.value);
      if (sm === null) { errEl.textContent = "桩号格式无效（如 K2658+639）"; errEl.hidden = false; return; }
      if (!geo || !geo.isValidLatLng(lat, lng)) { errEl.textContent = "经纬度无效"; errEl.hidden = false; return; }
      var all = readAnchorsAll();
      all.push(geo.normalizeStakeAnchor({
        id: "anc_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
        squadId: getCurrentSquadId(),
        stake: stakeIn.value.trim(),
        stakeM: sm,
        lat: lat,
        lng: lng,
        label: lblIn.value.trim(),
        source: (prefill && prefill.source) || "manual_map",
        updatedAt: Date.now(),
        deleted: false
      }, all.length));
      saveAnchorsAll(all);
      close();
      App.UI.showToast("已保存桩号锚点 " + stakeIn.value.trim(), "success");
      if (typeof onSaved === "function") onSaved();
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

    var body = document.createElement("div");
    body.className = "section-stack sat-root";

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
    fallbackHost.className = "section-stack";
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
      heatCanvas.width = w;
      heatCanvas.height = h;
      var ctx2d = heatCanvas.getContext("2d");
      if (!ctx2d) return;
      ctx2d.clearRect(0, 0, w, h);
      points.forEach(function (pt) {
        var bd = geo ? geo.wgs84ToBd09(pt.lat, pt.lng) : pt;
        var bpt = new bmapApi.Point(bd.lng, bd.lat);
        var px = typeof mapInst.pointToPixel === "function" ? mapInst.pointToPixel(bpt) : null;
        if (!px || px.x < -80 || px.x > w + 80 || px.y < -80 || px.y > h + 80) return;
        var r = Math.min(54, Math.max(24, 22 + pt.weight * 9));
        var grad = ctx2d.createRadialGradient(px.x, px.y, 2, px.x, px.y, r);
        var alpha = Math.min(0.62, 0.24 + pt.weight * 0.12);
        grad.addColorStop(0, "rgba(239, 68, 68, " + alpha.toFixed(2) + ")");
        grad.addColorStop(0.45, "rgba(245, 158, 11, " + (alpha * 0.65).toFixed(2) + ")");
        grad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx2d.fillStyle = grad;
        ctx2d.beginPath();
        ctx2d.arc(px.x, px.y, r, 0, Math.PI * 2);
        ctx2d.fill();
      });
    }

    function renderOverlaysAndHeat() {
      var c = getContext();
      var hp = buildHeatPoints(heatMode, filterTagId, squadId, c.anchors, c.tagMap);
      statusTip.textContent = "已校准锚点 " + c.anchors.length + " 个 · 落图热点 " + hp.points.length + " 个" +
        (hp.skippedCount > 0 ? (" · " + hp.skippedCount + " 条因缺少桩号/超出锚点范围未落图") : "");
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
      hint.textContent = "建议先在起终点、龙甫服务区、各互通及急弯/桥隧口标注约 15–25 个锚点，以贴合弯道线形。";
      anchorBody.appendChild(hint);

      var btnRow = document.createElement("div"); btnRow.className = "rf-chip-group";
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
            openAnchorFormModal({ lat: pos.coords.latitude, lng: pos.coords.longitude, source: "gps" }, function () {
              renderAnchorDrawer(); renderOverlaysAndHeat();
            });
          },
          function (err) {
            var code = err && err.code;
            var msg = code === 1 ? "定位权限被拒绝" : (code === 2 ? "无法获取当前位置" : "定位超时，请到开阔处重试");
            App.UI.showToast(msg, "warning");
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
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
        var initPt = c.anchors.length > 0 ? geo.wgs84ToBd09(c.anchors[0].lat, c.anchors[0].lng) : { lat: 23.35, lng: 112.45 };
        mapInst.centerAndZoom(new bmapApi.Point(initPt.lng, initPt.lat), c.anchors.length > 0 ? 13 : 11);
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
    body.appendChild(mapStage);
    body.appendChild(fallbackHost);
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
    closeBtn.addEventListener("click", close);
  }

  App.SatelliteMapUI = {
    LOCAL_AK_KEY: LOCAL_AK_KEY,
    getLocalAk: getLocalAk,
    setLocalAk: setLocalAk,
    createSettingsCard: createSettingsCard,
    openMapModal: openMapModal
  };
  App.Modules = App.Modules || {};
  App.Modules["satellite-map-ui"] = App.SatelliteMapUI;
})(window);
