/**
 * 中队实时看板（高密度精密遥测 Bento 驾驶舱 · 只读试点版）。
 * - 100% 纯内联 SVG + CSS 实现全部图表（零第三方图表库）
 * - 宽屏 >=1024px 为 12 栅格 Bento 驾驶舱；手机端 <768px 单列流畅滑动
 * - 深岩蓝暗底精密仪表美学（同时完整兼容浅色模式）
 * - 严禁编造假数据：全部指标源自真实同步缓存 dashboardOverviewCache，样本不足显式标示「样本积累中」
 * - 严格只读：保留无 Token 拉取、一键复制脱敏催办单与导出剔除凭据逻辑
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var CFG_KEY = "luzheng_realtime_dashboard_cfg_v1";
  var CACHE_KEY = "luzheng_dashboard_overview_cache_v1";
  var GIST_FILENAME = "luzheng-workbench-sync-v1.json";
  var REQUEST_TIMEOUT_MS = 7000;
  var VISIBILITY_DEBOUNCE_MS = 10000;
  var VALID_POLL_MINUTES = [0, 5, 10];
  var SVG_NS = "http://www.w3.org/2000/svg";

  var DEFAULT_SQUAD_SOURCES = [
    { id: "squad_1", name: "一中队", enabled: false, sourceType: "gist", gistIdOrUrl: "", readKey: "" },
    { id: "squad_2", name: "二中队", enabled: false, sourceType: "gist", gistIdOrUrl: "", readKey: "" },
    { id: "squad_3", name: "三中队", enabled: true, sourceType: "gist", gistIdOrUrl: "", readKey: "" }
  ];

  var DEPT_DEFS = [
    { key: "maintenance", label: "养护", color: "#38BDF8", pillCls: "is-maint" },
    { key: "me", label: "机电", color: "#818CF8", pillCls: "is-me" },
    { key: "contractor", label: "施工", color: "#F59E0B", pillCls: "is-contr" },
    { key: "other", label: "其他", color: "#A78BFA", pillCls: "is-other" },
    { key: "unassigned", label: "未分派", color: "#64748B", pillCls: "is-none" }
  ];

  var pollTimer = null;
  var isRefreshing = false;
  var lastRefreshAttemptMs = 0;

  // ==================== 基础工具 ====================

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    return el;
  }

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_) {
      return false;
    }
  }

  function readJsonSafe(key, fallback) {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(key) : null;
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJsonSafe(key, val) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, JSON.stringify(val));
        return true;
      }
    } catch (_) {}
    return false;
  }

  function safePct(part, total) {
    var p = Number(part) || 0;
    var t = Number(total) || 0;
    if (t <= 0 || p <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((p / t) * 100)));
  }

  function distributePercentages(counts) {
    var total = counts.reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
    if (total <= 0) return counts.map(function () { return 0; });
    var raw = counts.map(function (c, i) {
      var exact = ((Number(c) || 0) / total) * 100;
      return { i: i, base: Math.floor(exact), rem: exact - Math.floor(exact), cnt: Number(c) || 0 };
    });
    var sumBase = raw.reduce(function (a, x) { return a + x.base; }, 0);
    var remain = Math.max(0, 100 - sumBase);
    raw.slice().sort(function (a, b) { return b.rem - a.rem; }).forEach(function (x) {
      if (remain > 0 && x.cnt > 0) { raw[x.i].base += 1; remain -= 1; }
    });
    return raw.map(function (x) { return x.base; });
  }

  function animateCountUp(el, targetVal, suffix, durationMs) {
    var target = Math.round(Number(targetVal) || 0);
    var suf = suffix || "";
    if (!el) return;
    if (prefersReducedMotion() || typeof global.requestAnimationFrame !== "function" || target === 0) {
      el.textContent = target + suf;
      return;
    }
    var dur = durationMs || 750;
    var start = null;
    function tick(now) {
      if (!start) start = now;
      var t = Math.min(1, (now - start) / dur);
      var ease = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * ease) + suf;
      if (t < 1) global.requestAnimationFrame(tick);
      else el.textContent = target + suf;
    }
    global.requestAnimationFrame(tick);
  }

  function animateStrokeDraw(pathEl) {
    if (!pathEl || prefersReducedMotion() || typeof pathEl.getTotalLength !== "function") return;
    try {
      var len = pathEl.getTotalLength();
      if (!Number.isFinite(len) || len <= 0) return;
      pathEl.style.strokeDasharray = len.toFixed(1);
      pathEl.style.strokeDashoffset = len.toFixed(1);
      global.requestAnimationFrame(function () {
        global.requestAnimationFrame(function () {
          pathEl.style.transition = "stroke-dashoffset 0.9s cubic-bezier(0.22, 1, 0.36, 1)";
          pathEl.style.strokeDashoffset = "0";
        });
      });
    } catch (_) {}
  }

  function formatDateKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function formatShortMD(dateStr) {
    var m = String(dateStr || "").match(/\d{4}-(\d{2})-(\d{2})/);
    return m ? (Number(m[1]) + "/" + Number(m[2])) : String(dateStr || "");
  }

  // ==================== 配置与缓存 ====================

  function normalizeSourceType(rawType) {
    if (rawType === "raw" || rawType === "rest") return rawType;
    return "gist";
  }

  function normalizeSourceItem(raw, fallback) {
    var src = raw && typeof raw === "object" ? raw : {};
    var fb = fallback || {};
    return {
      id: String(src.id || fb.id || ("squad_" + Date.now())).trim(),
      name: String(src.name || fb.name || "未命名中队").trim(),
      enabled: typeof src.enabled === "boolean" ? src.enabled : Boolean(fb.enabled),
      sourceType: normalizeSourceType(src.sourceType || fb.sourceType),
      gistIdOrUrl: String(src.gistIdOrUrl || fb.gistIdOrUrl || "").trim(),
      readKey: String(src.readKey || "").trim()
    };
  }

  function loadConfig() {
    var raw = readJsonSafe(CFG_KEY, {}) || {};
    var rawList = Array.isArray(raw.squadSources) && raw.squadSources.length > 0 ? raw.squadSources : DEFAULT_SQUAD_SOURCES;
    var byId = {};
    rawList.forEach(function (item) { if (item && item.id) byId[String(item.id)] = item; });
    var merged = DEFAULT_SQUAD_SOURCES.map(function (def) { return normalizeSourceItem(byId[def.id], def); });
    rawList.forEach(function (item) {
      if (!item || !item.id) return;
      var sid = String(item.id);
      if (DEFAULT_SQUAD_SOURCES.some(function (d) { return d.id === sid; })) return;
      merged.push(normalizeSourceItem(item, null));
    });
    var pm = Number(raw.pollMinutes);
    return {
      squadSources: merged,
      autoOpenOnStart: Boolean(raw.autoOpenOnStart),
      pollMinutes: VALID_POLL_MINUTES.indexOf(pm) !== -1 ? pm : 0
    };
  }

  function saveConfig(nextCfg) {
    var raw = nextCfg && typeof nextCfg === "object" ? nextCfg : {};
    var list = Array.isArray(raw.squadSources) && raw.squadSources.length > 0
      ? raw.squadSources.map(function (it) { return normalizeSourceItem(it, null); })
      : DEFAULT_SQUAD_SOURCES.map(function (it) { return normalizeSourceItem(it, null); });
    var pm = Number(raw.pollMinutes);
    var clean = {
      squadSources: list,
      autoOpenOnStart: Boolean(raw.autoOpenOnStart),
      pollMinutes: VALID_POLL_MINUTES.indexOf(pm) !== -1 ? pm : 0
    };
    writeJsonSafe(CFG_KEY, clean);
    restartPolling();
    return clean;
  }

  function getEnabledSources(cfg) {
    var c = cfg || loadConfig();
    return c.squadSources.filter(function (s) { return s && s.enabled; });
  }

  function loadOverviewCache() {
    var raw = readJsonSafe(CACHE_KEY, null);
    if (!raw || typeof raw !== "object") return { updatedAt: 0, squads: {} };
    return {
      updatedAt: Number(raw.updatedAt) || 0,
      squads: raw.squads && typeof raw.squads === "object" ? raw.squads : {}
    };
  }

  function saveOverviewCache(cache) {
    writeJsonSafe(CACHE_KEY, {
      updatedAt: Number(cache && cache.updatedAt) || Date.now(),
      squads: (cache && cache.squads && typeof cache.squads === "object") ? cache.squads : {}
    });
  }

  // ==================== 业务统计与脱敏 ====================

  function maskSensitiveText(text, enabled) {
    var s = String(text || "");
    if (!enabled) return s;
    s = s.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, "$1****$2");
    s = s.replace(/([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z])[A-Z0-9]{3,4}([A-Z0-9挂学警港澳])/g, "$1***$2");
    return s;
  }

  function formatRelativeMinutes(tsMs) {
    if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return "暂无数据";
    var diffMin = Math.floor((Date.now() - tsMs) / 60000);
    if (diffMin < 1) return "刚刚同步";
    if (diffMin < 60) return diffMin + "分钟前";
    var h = Math.floor(diffMin / 60);
    if (h < 24) return h + "小时前";
    return Math.floor(h / 24) + "天前";
  }

  function getFreshnessMeta(tsMs) {
    if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return { dot: "is-none", label: "待同步" };
    var diffMin = Math.max(0, Math.floor((Date.now() - tsMs) / 60000));
    if (diffMin <= 15) return { dot: "is-fresh", label: formatRelativeMinutes(tsMs) + "同步" };
    if (diffMin > 30) return { dot: "is-stale", label: "可能弱网/待同步" };
    return { dot: "is-mid", label: formatRelativeMinutes(tsMs) + "同步" };
  }

  function parseStakeKm(raw) {
    var m = String(raw || "").match(/K(\d+)/i);
    return m ? Number(m[1]) : null;
  }

  function parseStakeSortVal(raw) {
    var m = String(raw || "").match(/K(\d+)(?:\+(\d+))?/i);
    if (!m) return Number.MAX_SAFE_INTEGER;
    return Number(m[1]) * 1000 + (m[2] ? Number(m[2]) : 0);
  }

  function calcDaysSince(dateStrOrMs) {
    if (!dateStrOrMs) return 0;
    var ts = typeof dateStrOrMs === "number" ? dateStrOrMs : Date.parse(String(dateStrOrMs));
    if (!Number.isFinite(ts) || ts <= 0) return 0;
    return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
  }

  function toMs(val) {
    if (!val) return 0;
    if (typeof val === "number" && Number.isFinite(val)) return val;
    var parsed = Date.parse(String(val));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function isIssueClosed(issue) {
    var st = String((issue && issue.status) || "");
    return st === "已闭环" || st === "已完结" || st === "已完成" || st === "已关闭";
  }

  function isIssueOverdue(issue) {
    if (!issue || isIssueClosed(issue)) return false;
    if (calcDaysSince(issue.createdAt || issue.updatedAt || issue.date) >= 7) return true;
    var remind = issue.remindAt || issue.deadline || issue.dueDate;
    if (remind) {
      var rts = Date.parse(String(remind));
      if (Number.isFinite(rts) && rts < Date.now()) return true;
    }
    return false;
  }

  function classifyDept(issue) {
    var rawDept = String((issue && (issue.responsibleDept || issue.department)) || "").trim();
    var text = [rawDept, (issue && issue.note) || "", (issue && issue.title) || ""].join(" ");
    if (/养护|日养|专养|路基|路面/.test(text)) return "maintenance";
    if (/机电|监控|通信|照明|情报板/.test(text)) return "me";
    if (/施工|项目部|中交|中铁|交工|单位/.test(text)) return "contractor";
    if (rawDept) return "other";
    return "unassigned";
  }

  function classifySiteRisk(site) {
    var txt = [site && site.title || "", site && site.lanes || "", site && site.schedule || "", site && site.note || "", site && site.workType || ""].join(" ");
    if (/隧道/.test(txt)) return "tunnel";
    if (/超车道|第一车道|一车道|1车道/.test(txt)) return "fastlane";
    return "normal";
  }

  function normalizeShiftBucket(rawKey, rawName) {
    var k = String(rawKey || "").toLowerCase();
    var n = String(rawName || "");
    if (k === "morning" || k === "am" || /早/.test(n)) return "morning";
    if (k === "mid" || k === "middle" || k === "afternoon" || k === "pm" || /中/.test(n)) return "mid";
    if (k === "night" || k === "evening" || /晚|夜/.test(n)) return "night";
    return "";
  }

  function normalizeIssueItem(it) {
    var closed = isIssueClosed(it);
    var days = closed ? 0 : calcDaysSince(it.createdAt || it.updatedAt || it.date);
    return {
      id: it.id || "",
      title: String(it.title || it.content || it.description || "未命名事件").trim(),
      stake: String(it.stake || "").trim(),
      direction: String(it.direction || "").trim(),
      responsibleDept: String(it.responsibleDept || it.department || "").trim(),
      deptKey: classifyDept(it),
      status: String(it.status || (closed ? "已闭环" : "跟进中")).trim(),
      closed: closed,
      note: String(it.note || "").trim(),
      createdAt: it.createdAt || it.updatedAt || "",
      closedAt: it.closedAt || (closed ? (it.updatedAt || it.createdAt || "") : ""),
      daysPending: days,
      overdue: closed ? false : isIssueOverdue(it)
    };
  }

  function normalizeSnapshotToSummary(source, rawPayload, fetchedAt) {
    var p = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
    var data = (p.data && typeof p.data === "object") ? p.data : p;
    var draftWrap = p.liveShiftDraft && typeof p.liveShiftDraft === "object" ? p.liveShiftDraft : null;
    var draft = draftWrap && draftWrap.draft && typeof draftWrap.draft === "object" ? draftWrap.draft : null;

    var hist = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
    var latestShift = hist.length > 0 ? hist[0] : null;
    var team = (draft && (draft.team || draft.crewName || draft.shiftTeam)) || (latestShift && (latestShift.crewName || latestShift.team || latestShift.shiftTeam)) || p.deviceLabel || "";
    var shiftName = (draft && (draft.shiftName || draft.shift)) || (latestShift && (latestShift.shiftName || latestShift.shift)) || "";
    var vehicle = (draft && (draft.patrolVehicle || draft.vehicle)) || (latestShift && (latestShift.patrolVehicle || latestShift.vehicle)) || "";

    var kmVal = null;
    if (draft && Number(draft.totalDistance) > 0) kmVal = Number(draft.totalDistance);
    else if (draft && Number(draft.endKm) > 0 && Number(draft.startKm) >= 0 && Number(draft.endKm) >= Number(draft.startKm)) {
      kmVal = Number(draft.endKm) - Number(draft.startKm);
    } else if (latestShift && Number(latestShift.totalDistance) > 0) {
      kmVal = Number(latestShift.totalDistance);
    }

    // 累计三班里程（归档 + 当前在途）与班次数（用于向用户说明「中班 1004 km」属于历史多班次累计）
    var shiftMileage = { morning: 0, mid: 0, night: 0 };
    var shiftCounts = { morning: 0, mid: 0, night: 0 };
    var dailyMileage = {};
    hist.forEach(function (h) {
      if (!h) return;
      var bk = normalizeShiftBucket(h.shiftKey, h.shiftName || h.shift);
      var dist = Number(h.totalDistance) || Number((h.stats23 && h.stats23["巡查里程（公里）"])) || 0;
      if (bk && dist > 0) {
        shiftMileage[bk] += Math.round(dist);
        shiftCounts[bk] += 1;
      }
      var dk = String(h.date || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk) && dist > 0) {
        dailyMileage[dk] = (dailyMileage[dk] || 0) + Math.round(dist);
      }
    });
    if (draft) {
      var dbk = normalizeShiftBucket(draft.shiftKey, draft.shiftName || draft.shift);
      if (dbk && kmVal && kmVal > 0) {
        shiftMileage[dbk] += Math.round(kmVal);
        shiftCounts[dbk] += 1;
      }
      var ddk = String(draft.date || formatDateKey(Date.now())).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ddk) && kmVal && kmVal > 0) {
        dailyMileage[ddk] = (dailyMileage[ddk] || 0) + Math.round(kmVal);
      }
    }

    // 占道在施施工
    var sitesRaw = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var activeSites = sitesRaw.filter(function (s) {
      if (!s) return false;
      var nonLane = /不占道|移动作业|红线外/.test(String(s.workCategory || s.lanes || ""));
      if (nonLane || s.isNonLane || s.category === "不占道备查") return false;
      return s.status !== "已结束" && s.exitStatus !== "已撤场";
    }).map(function (s) {
      return {
        id: s.id || "",
        stake: String(s.stake || "").trim(),
        direction: String(s.direction || "").trim(),
        title: String(s.title || s.content || "涉路施工").trim(),
        riskKey: classifySiteRisk(s)
      };
    }).sort(function (a, b) {
      return parseStakeSortVal(a.stake) - parseStakeSortVal(b.stake);
    });

    // 全量事件
    var issuesRaw = Array.isArray(data.issues) ? data.issues : [];
    var allIssues = issuesRaw.filter(Boolean).map(normalizeIssueItem);
    var closedIssues = allIssues.filter(function (it) { return it.closed; });
    var openIssues = allIssues.filter(function (it) { return !it.closed; }).sort(function (a, b) {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return b.daysPending - a.daysPending;
    });

    // 桩号原始样本（用于矩阵热点条）
    var stakeSamples = [];
    issuesRaw.forEach(function (it) {
      if (!it) return;
      var km = parseStakeKm((it.stake || "") + " " + (it.title || "") + " " + (it.description || ""));
      if (km !== null) stakeSamples.push({ km: km, cat: it.responsibleDept || "事件" });
    });
    var obsLogs = (p.dutyExtras && Array.isArray(p.dutyExtras.obstacleLogs)) ? p.dutyExtras.obstacleLogs : [];
    obsLogs.forEach(function (o) {
      if (!o) return;
      var km = parseStakeKm((o.stake || "") + " " + (o.text || "") + " " + (o.location || ""));
      if (km !== null) stakeSamples.push({ km: km, cat: "障碍物" });
    });
    activeSites.forEach(function (s) {
      var km = parseStakeKm(s.stake);
      if (km !== null) stakeSamples.push({ km: km, cat: "施工" });
    });

    var hotspotMap = {};
    stakeSamples.forEach(function (sp) {
      var k = "K" + sp.km;
      hotspotMap[k] = (hotspotMap[k] || 0) + 1;
    });
    var topHotspot = "";
    var topHotCnt = 0;
    Object.keys(hotspotMap).forEach(function (k) {
      if (hotspotMap[k] > topHotCnt) { topHotCnt = hotspotMap[k]; topHotspot = k; }
    });

    // 服务区本班打卡状态
    var saConfigs = Array.isArray(p.serviceAreas) ? p.serviceAreas : [];
    var saLogs = Array.isArray(data.serviceAreaLogs) ? data.serviceAreaLogs : [];
    var targetDate = (draft && draft.date) || (latestShift && latestShift.date) || "";
    var targetShiftKey = (draft && draft.shiftKey) || (latestShift && latestShift.shiftKey) || "";
    var saStatusList = saConfigs.filter(function (a) { return a && a.name && a.enabled !== false; }).map(function (a) {
      var matched = saLogs.find(function (l) {
        if (!l || l.areaName !== a.name) return false;
        if (targetDate && l.shiftDate && l.shiftDate !== targetDate) return false;
        if (targetShiftKey && l.shiftKey && l.shiftKey !== targetShiftKey) return false;
        return true;
      });
      return {
        name: String(a.name).replace(/服务区|停车区/g, "") || a.name,
        fullName: a.name,
        checked: Boolean(matched),
        hasIssue: Boolean(matched && matched.hasIssue)
      };
    });

    var syncedAt = Number(p.syncedAt) || (draftWrap && Number(draftWrap.updatedAt)) || fetchedAt;

    return {
      squadId: source.id,
      squadName: source.name,
      syncedAt: syncedAt,
      fetchedAt: fetchedAt,
      team: team,
      shiftName: shiftName,
      vehicle: vehicle,
      totalKm: kmVal,
      shiftMileage: shiftMileage,
      shiftCounts: shiftCounts,
      dailyMileage: dailyMileage,
      activeSites: activeSites,
      allIssues: allIssues,
      closedCount: closedIssues.length,
      openIssues: openIssues,
      overdueCount: openIssues.filter(function (it) { return it.overdue; }).length,
      serviceAreas: saStatusList,
      stakeSamples: stakeSamples,
      topHotspot: topHotspot,
      topHotspotCount: topHotCnt,
      error: ""
    };
  }

  // ==================== 只读并发拉取（7s 超时） ====================

  function fetchWithTimeout(url, options, timeoutMs) {
    var ms = timeoutMs || REQUEST_TIMEOUT_MS;
    if (typeof global.AbortController === "function") {
      var ctrl = new global.AbortController();
      var timer = global.setTimeout(function () { ctrl.abort(); }, ms);
      return global.fetch(url, Object.assign({}, options || {}, { signal: ctrl.signal }))
        .finally(function () { global.clearTimeout(timer); });
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = global.setTimeout(function () {
        if (!done) { done = true; reject(new Error("请求超时（" + Math.round(ms / 1000) + " 秒）")); }
      }, ms);
      global.fetch(url, options || {}).then(function (res) {
        if (!done) { done = true; global.clearTimeout(timer); resolve(res); }
      }, function (err) {
        if (!done) { done = true; global.clearTimeout(timer); reject(err); }
      });
    });
  }

  function fetchSourcePayload(source) {
    var target = String((source && source.gistIdOrUrl) || "").trim();
    if (!target) return Promise.reject(new Error("未配置只读数据源地址"));
    var reqOpts = { method: "GET", cache: "no-store" };
    var isFullUrl = /^https?:\/\//i.test(target);
    if (source.sourceType === "raw" || (source.sourceType === "gist" && isFullUrl)) {
      return fetchWithTimeout(target, reqOpts).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }
    if (source.sourceType === "rest") {
      var headers = {};
      if (source.readKey) headers["Authorization"] = "Bearer " + source.readKey;
      return fetchWithTimeout(target, { method: "GET", cache: "no-store", headers: headers }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }
    var apiUrl = "https://api.github.com/gists/" + encodeURIComponent(target);
    return fetchWithTimeout(apiUrl, reqOpts).then(function (res) {
      if (res.status === 403) throw new Error("触发 GitHub 匿名限流（60次/小时）");
      if (res.status === 404) throw new Error("未找到该 Gist（404）");
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (json) {
      var files = json && json.files ? json.files : {};
      var fileObj = files[GIST_FILENAME] || files[Object.keys(files)[0]];
      if (!fileObj) throw new Error("Gist 中未找到同步 JSON 文件");
      if (fileObj.truncated && fileObj.raw_url) {
        return fetchWithTimeout(fileObj.raw_url, reqOpts).then(function (rawRes) {
          if (!rawRes.ok) throw new Error("读取 raw_url 失败（HTTP " + rawRes.status + "）");
          return rawRes.text();
        }).then(function (rawText) { return JSON.parse(rawText); });
      }
      if (!fileObj.content) throw new Error("Gist 文件内容为空");
      return typeof fileObj.content === "string" ? JSON.parse(fileObj.content) : fileObj.content;
    });
  }

  function refreshAll(options) {
    var opts = options || {};
    var cfg = loadConfig();
    var enabled = getEnabledSources(cfg).filter(function (s) { return Boolean(s.gistIdOrUrl); });
    if (enabled.length === 0) return Promise.resolve({ ok: false, empty: true, errors: [] });
    if (isRefreshing) return Promise.resolve({ ok: false, busy: true, errors: [] });
    isRefreshing = true;
    lastRefreshAttemptMs = Date.now();

    var cache = loadOverviewCache();
    var tasks = enabled.map(function (src) {
      return fetchSourcePayload(src).then(function (payload) { return { source: src, payload: payload }; });
    });

    return Promise.allSettled(tasks).then(function (results) {
      var now = Date.now();
      var okCount = 0;
      var errors = [];
      results.forEach(function (res, idx) {
        var src = enabled[idx];
        if (res.status === "fulfilled") {
          okCount += 1;
          cache.squads[src.id] = normalizeSnapshotToSummary(src, res.value.payload, now);
        } else {
          var reason = (res.reason && res.reason.message) ? String(res.reason.message) : "网络异常";
          errors.push(src.name + "：" + reason);
          if (cache.squads[src.id]) {
            cache.squads[src.id] = Object.assign({}, cache.squads[src.id], { lastError: reason });
          } else {
            cache.squads[src.id] = {
              squadId: src.id, squadName: src.name, syncedAt: 0, fetchedAt: 0, lastError: reason,
              activeSites: [], allIssues: [], closedCount: 0, openIssues: [], overdueCount: 0,
              serviceAreas: [], shiftMileage: { morning: 0, mid: 0, night: 0 }, shiftCounts: { morning: 0, mid: 0, night: 0 },
              dailyMileage: {}, stakeSamples: [], topHotspot: ""
            };
          }
        }
      });
      if (okCount > 0) cache.updatedAt = now;
      saveOverviewCache(cache);
      isRefreshing = false;

      if (!opts.silent && App.UI && typeof App.UI.showToast === "function") {
        App.UI.showToast(errors.length === 0 ? ("已刷新遥测看板（" + okCount + " 队）") : "离线缓存 · 本次拉取失败", errors.length === 0 ? "success" : "warning");
      }
      return { ok: okCount > 0, okCount: okCount, errors: errors, cache: cache };
    });
  }

  function restartPolling() {
    if (pollTimer) { global.clearInterval(pollTimer); pollTimer = null; }
    var cfg = loadConfig();
    if (!cfg.pollMinutes || VALID_POLL_MINUTES.indexOf(cfg.pollMinutes) === -1) return;
    pollTimer = global.setInterval(function () {
      if (global.document && global.document.visibilityState === "hidden") return;
      refreshAll({ silent: true });
    }, cfg.pollMinutes * 60 * 1000);
  }

  // ==================== 纯内联 SVG 精密图表组件 ====================

  function createIconSvg(kind) {
    var svg = svgEl("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "class": "rd-sec-icon" });
    if (kind === "pie") {
      svg.appendChild(svgEl("path", { d: "M21.21 15.89A10 10 0 1 1 8 2.83" }));
      svg.appendChild(svgEl("path", { d: "M22 12A10 10 0 0 0 12 2v10z" }));
    } else if (kind === "pulse") {
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "10" }));
      svg.appendChild(svgEl("polyline", { points: "7 12 9.5 12 11 9 13 15 14.5 12 17 12" }));
    } else if (kind === "shield") {
      svg.appendChild(svgEl("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }));
    } else if (kind === "calendar") {
      svg.appendChild(svgEl("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2" }));
      svg.appendChild(svgEl("line", { x1: "16", y1: "2", x2: "16", y2: "6" }));
      svg.appendChild(svgEl("line", { x1: "8", y1: "2", x2: "8", y2: "6" }));
      svg.appendChild(svgEl("line", { x1: "3", y1: "10", x2: "21", y2: "10" }));
    } else if (kind === "refresh") {
      svg.appendChild(svgEl("polyline", { points: "23 4 23 10 17 10" }));
      svg.appendChild(svgEl("path", { d: "M20.49 15a9 9 0 1 1-2.12-9.36L23 10" }));
    } else if (kind === "settings") {
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "3" }));
      svg.appendChild(svgEl("path", { d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" }));
    } else if (kind === "copy") {
      svg.appendChild(svgEl("rect", { x: "9", y: "9", width: "13", height: "13", rx: "2" }));
      svg.appendChild(svgEl("path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }));
    } else if (kind === "close") {
      svg.appendChild(svgEl("line", { x1: "18", y1: "6", x2: "6", y2: "18" }));
      svg.appendChild(svgEl("line", { x1: "6", y1: "6", x2: "18", y2: "18" }));
    } else if (kind === "spark") {
      svg.appendChild(svgEl("path", { d: "M12 2l2.2 6.2L20 10.5l-5.8 2.3L12 19l-2.2-6.2L4 10.5l5.8-2.3L12 2z" }));
    } else if (kind === "trend") {
      svg.appendChild(svgEl("polyline", { points: "22 12 18 12 15 21 9 3 6 12 2 12" }));
    } else if (kind === "radar") {
      svg.appendChild(svgEl("polygon", { points: "12 2 21 7 21 17 12 22 3 17 3 7 12 2" }));
      svg.appendChild(svgEl("circle", { cx: "12", cy: "12", r: "3" }));
    } else if (kind === "grid") {
      svg.appendChild(svgEl("rect", { x: "3", y: "3", width: "7", height: "7", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "14", y: "3", width: "7", height: "7", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "3", y: "14", width: "7", height: "7", rx: "1" }));
      svg.appendChild(svgEl("rect", { x: "14", y: "14", width: "7", height: "7", rx: "1" }));
    }
    return svg;
  }

  /**
   * 1) 右上角精密三环同心仪表盘（48 道刻度线 + 闭环率/分派完整率/按期率）。
   */
  function createTripleGaugeSvg(closePct, assignPct, onTimePct) {
    var wrap = document.createElement("div");
    wrap.className = "rd-hero-gauge";
    var svg = svgEl("svg", { width: "124", height: "124", viewBox: "0 0 124 124" });

    // 外圈 48 道精密表盘刻度线
    var ticks = svgEl("g", { opacity: "0.42" });
    for (var i = 0; i < 48; i++) {
      var ang = (i * 7.5 * Math.PI) / 180;
      var major = i % 6 === 0;
      var r1 = major ? 56 : 58;
      var r2 = 61;
      ticks.appendChild(svgEl("line", {
        x1: (62 + Math.cos(ang) * r1).toFixed(2), y1: (62 + Math.sin(ang) * r1).toFixed(2),
        x2: (62 + Math.cos(ang) * r2).toFixed(2), y2: (62 + Math.sin(ang) * r2).toFixed(2),
        stroke: "#FFFFFF", "stroke-width": major ? "1.6" : "0.9"
      }));
    }
    svg.appendChild(ticks);

    var center = document.createElement("div");
    center.className = "rd-hero-gauge-center";
    var numEl = document.createElement("div");
    numEl.className = "rd-hero-gauge-num";
    var lblEl = document.createElement("div");
    lblEl.className = "rd-hero-gauge-lbl";
    lblEl.textContent = "闭环率";
    center.appendChild(numEl);
    center.appendChild(lblEl);

    var rings = [
      { r: 49, w: 6, pct: closePct, color: "#38BDF8", label: "闭环率" },
      { r: 40, w: 5.5, pct: assignPct, color: "#A78BFA", label: "分派率" },
      { r: 31.5, w: 5, pct: onTimePct, color: "#34D399", label: "按期率" }
    ];
    rings.forEach(function (rg) {
      var c = 2 * Math.PI * rg.r;
      var val = Math.max(0, Math.min(100, Number(rg.pct) || 0));
      var offset = c * (1 - val / 100);
      svg.appendChild(svgEl("circle", { cx: "62", cy: "62", r: rg.r, fill: "none", stroke: "rgba(255,255,255,0.16)", "stroke-width": rg.w }));
      var arc = svgEl("circle", {
        cx: "62", cy: "62", r: rg.r, fill: "none", stroke: rg.color, "stroke-width": rg.w,
        "stroke-linecap": "round",
        "stroke-dasharray": c.toFixed(2),
        "stroke-dashoffset": c.toFixed(2),
        transform: "rotate(-90 62 62)",
        style: "cursor:pointer;transition:stroke-dashoffset 0.85s cubic-bezier(0.22,1,0.36,1);"
      });
      arc.addEventListener("mouseenter", function () { numEl.textContent = val + "%"; lblEl.textContent = rg.label; });
      arc.addEventListener("mouseleave", function () { numEl.textContent = Math.round(closePct) + "%"; lblEl.textContent = "闭环率"; });
      svg.appendChild(arc);
      if (prefersReducedMotion()) {
        arc.setAttribute("stroke-dashoffset", offset.toFixed(2));
      } else {
        global.requestAnimationFrame(function () {
          global.requestAnimationFrame(function () { arc.setAttribute("stroke-dashoffset", offset.toFixed(2)); });
        });
      }
    });

    wrap.appendChild(svg);
    wrap.appendChild(center);
    animateCountUp(numEl, closePct, "%", 750);
    return wrap;
  }

  /**
   * 2) 事件趋势双折线发光面积图（7日 / 14日 / 30日 + 三次贝塞尔 + 十字准星 Tooltip）。
   */
  function createTrendChart(allIssues, daysWindow, onSelectWindow) {
    var card = document.createElement("section");
    card.className = "rd-card rd-bento-trend rd-anim-in";

    var head = document.createElement("div");
    head.className = "rd-card-head";
    var tw = document.createElement("div");
    tw.className = "rd-card-title-wrap";
    tw.appendChild(createIconSvg("trend"));
    var title = document.createElement("span");
    title.className = "rd-card-title";
    title.textContent = "事件趋势曲线";
    tw.appendChild(title);

    var rightHead = document.createElement("div");
    rightHead.className = "rd-head-actions";
    var sw = document.createElement("div");
    sw.className = "rd-mini-switch";
    [7, 14, 30].forEach(function (w) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "rd-mini-switch-btn" + (daysWindow === w ? " is-active" : "");
      b.textContent = w + "日";
      b.addEventListener("click", function () { if (typeof onSelectWindow === "function") onSelectWindow(w); });
      sw.appendChild(b);
    });
    rightHead.appendChild(sw);
    head.appendChild(tw);
    head.appendChild(rightHead);
    card.appendChild(head);

    var now = Date.now();
    var buckets = [];
    var bucketMap = {};
    for (var i = daysWindow - 1; i >= 0; i--) {
      var dk = formatDateKey(now - i * 86400000);
      var obj = { date: dk, label: formatShortMD(dk), added: 0, closed: 0 };
      buckets.push(obj);
      bucketMap[dk] = obj;
    }
    var sampleCount = 0;
    (allIssues || []).forEach(function (it) {
      var cms = toMs(it.createdAt);
      if (cms > 0) {
        var ck = formatDateKey(cms);
        if (bucketMap[ck]) { bucketMap[ck].added += 1; sampleCount += 1; }
      }
      if (it.closed) {
        var ems = toMs(it.closedAt || it.createdAt);
        if (ems > 0) {
          var ek = formatDateKey(ems);
          if (bucketMap[ek]) bucketMap[ek].closed += 1;
        }
      }
    });

    if (sampleCount <= 1) {
      var spBadge = document.createElement("span");
      spBadge.className = "rd-sample-badge";
      spBadge.textContent = "样本积累中";
      tw.appendChild(spBadge);
    }

    var chartBox = document.createElement("div");
    chartBox.className = "rd-trend-box";
    var W = 520, H = 160, PL = 28, PR = 12, PT = 14, PB = 24;
    var CW = W - PL - PR, CH = H - PT - PB;
    var maxV = 2;
    buckets.forEach(function (b) { if (b.added > maxV) maxV = b.added; if (b.closed > maxV) maxV = b.closed; });
    maxV = Math.ceil(maxV * 1.15);

    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, class: "rd-trend-svg", preserveAspectRatio: "none" });
    var defs = svgEl("defs");
    var gAdd = svgEl("linearGradient", { id: "rdGradAdd", x1: "0", y1: "0", x2: "0", y2: "1" });
    gAdd.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#F59E0B", "stop-opacity": "0.34" }));
    gAdd.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#F59E0B", "stop-opacity": "0" }));
    var gCls = svgEl("linearGradient", { id: "rdGradCls", x1: "0", y1: "0", x2: "0", y2: "1" });
    gCls.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#38BDF8", "stop-opacity": "0.36" }));
    gCls.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#38BDF8", "stop-opacity": "0" }));
    defs.appendChild(gAdd);
    defs.appendChild(gCls);
    svg.appendChild(defs);

    // 水平虚线网格 + 均值线
    for (var gi = 0; gi <= 3; gi++) {
      var gy = PT + (CH * gi) / 3;
      svg.appendChild(svgEl("line", { x1: PL, y1: gy.toFixed(1), x2: W - PR, y2: gy.toFixed(1), stroke: "var(--rd-grid, rgba(148,163,184,0.16))", "stroke-dasharray": "3 3", "stroke-width": "1" }));
      var tickVal = Math.round(maxV * (1 - gi / 3));
      var tl = svgEl("text", { x: PL - 6, y: (gy + 3.5).toFixed(1), "text-anchor": "end", fill: "var(--rd-muted)", "font-size": "10" });
      tl.textContent = String(tickVal);
      svg.appendChild(tl);
    }

    function ptsFor(key) {
      return buckets.map(function (b, idx) {
        var x = PL + (buckets.length > 1 ? (idx / (buckets.length - 1)) * CW : CW / 2);
        var y = PT + CH - (b[key] / maxV) * CH;
        return { x: x, y: y, v: b[key], label: b.label };
      });
    }
    function smoothPath(pts) {
      if (!pts.length) return "";
      if (pts.length === 1) return "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1);
      var d = "M" + pts[0].x.toFixed(1) + "," + pts[0].y.toFixed(1);
      for (var k = 0; k < pts.length - 1; k++) {
        var p0 = pts[k], p1 = pts[k + 1];
        var mx = ((p0.x + p1.x) / 2).toFixed(1);
        d += " C" + mx + "," + p0.y.toFixed(1) + " " + mx + "," + p1.y.toFixed(1) + " " + p1.x.toFixed(1) + "," + p1.y.toFixed(1);
      }
      return d;
    }

    var addPts = ptsFor("added");
    var clsPts = ptsFor("closed");
    var addD = smoothPath(addPts);
    var clsD = smoothPath(clsPts);
    if (addPts.length > 1) {
      svg.appendChild(svgEl("path", { d: addD + " L" + addPts[addPts.length - 1].x.toFixed(1) + "," + (PT + CH) + " L" + addPts[0].x.toFixed(1) + "," + (PT + CH) + " Z", fill: "url(#rdGradAdd)" }));
      svg.appendChild(svgEl("path", { d: clsD + " L" + clsPts[clsPts.length - 1].x.toFixed(1) + "," + (PT + CH) + " L" + clsPts[0].x.toFixed(1) + "," + (PT + CH) + " Z", fill: "url(#rdGradCls)" }));
    }
    var addLine = svgEl("path", { d: addD, fill: "none", stroke: "#F59E0B", "stroke-width": "2.4", "stroke-linecap": "round" });
    var clsLine = svgEl("path", { d: clsD, fill: "none", stroke: "#38BDF8", "stroke-width": "2.4", "stroke-linecap": "round" });
    svg.appendChild(addLine);
    svg.appendChild(clsLine);
    animateStrokeDraw(addLine);
    animateStrokeDraw(clsLine);

    // X 轴稀疏标签
    var step = Math.max(1, Math.floor((buckets.length - 1) / 5));
    buckets.forEach(function (b, idx) {
      if (idx === 0 || idx === buckets.length - 1 || idx % step === 0) {
        var tx = svgEl("text", { x: addPts[idx].x.toFixed(1), y: H - 6, "text-anchor": "middle", fill: "var(--rd-muted)", "font-size": "10" });
        tx.textContent = b.label;
        svg.appendChild(tx);
      }
    });

    // 最新节点呼吸光点
    if (clsPts.length > 0) {
      var lastC = clsPts[clsPts.length - 1];
      svg.appendChild(svgEl("circle", { cx: lastC.x.toFixed(1), cy: lastC.y.toFixed(1), r: "6", fill: "rgba(56,189,248,0.28)", "class": "rd-pulse-node" }));
      svg.appendChild(svgEl("circle", { cx: lastC.x.toFixed(1), cy: lastC.y.toFixed(1), r: "3", fill: "#38BDF8" }));
    }

    // 十字准星 Tooltip
    var cross = svgEl("line", { x1: 0, y1: PT, x2: 0, y2: PT + CH, stroke: "rgba(148,163,184,0.65)", "stroke-dasharray": "3 3", "stroke-width": "1", visibility: "hidden" });
    svg.appendChild(cross);
    var tip = document.createElement("div");
    tip.className = "rd-tooltip";
    tip.style.display = "none";

    function showAt(clientX) {
      var rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
      if (!rect || rect.width <= 0) return;
      var rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      var idx = Math.max(0, Math.min(buckets.length - 1, Math.round(rx * (buckets.length - 1))));
      var b = buckets[idx];
      cross.setAttribute("x1", addPts[idx].x.toFixed(1));
      cross.setAttribute("x2", addPts[idx].x.toFixed(1));
      cross.setAttribute("visibility", "visible");
      tip.textContent = b.label + " · 新增 " + b.added + " / 闭环 " + b.closed;
      tip.style.display = "block";
      var leftPct = Math.max(12, Math.min(82, (addPts[idx].x / W) * 100));
      tip.style.left = leftPct + "%";
    }
    svg.addEventListener("mousemove", function (e) { showAt(e.clientX); });
    svg.addEventListener("touchmove", function (e) { if (e.touches && e.touches[0]) showAt(e.touches[0].clientX); }, { passive: true });
    svg.addEventListener("mouseleave", function () { cross.setAttribute("visibility", "hidden"); tip.style.display = "none"; });

    chartBox.appendChild(svg);
    chartBox.appendChild(tip);
    card.appendChild(chartBox);

    var leg = document.createElement("div");
    leg.className = "rd-inline-legend";
    [
      { c: "#F59E0B", l: "新增事件" },
      { c: "#38BDF8", l: "已闭环" }
    ].forEach(function (x) {
      var sp = document.createElement("span");
      sp.className = "rd-leg-item";
      var dot = document.createElement("i");
      dot.style.background = x.c;
      sp.appendChild(dot);
      sp.appendChild(document.createTextNode(x.l));
      leg.appendChild(sp);
    });
    card.appendChild(leg);
    return card;
  }

  /**
   * 3) 运行态势六维雷达图（真实 0–100 维度，无数据维度显式标 0）。
   */
  function createRadarCard(metrics) {
    var card = document.createElement("section");
    card.className = "rd-card rd-anim-in";
    var head = document.createElement("div");
    head.className = "rd-card-title-wrap";
    head.style.marginBottom = "6px";
    head.appendChild(createIconSvg("radar"));
    var title = document.createElement("span");
    title.className = "rd-card-title";
    title.textContent = "运行态势雷达";
    head.appendChild(title);
    card.appendChild(head);

    var cx = 110, cy = 96, R = 64;
    var svg = svgEl("svg", { viewBox: "0 0 220 192", class: "rd-radar-svg" });
    var n = metrics.length;
    function pt(idx, ratio) {
      var a = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
      return { x: cx + Math.cos(a) * R * ratio, y: cy + Math.sin(a) * R * ratio };
    }
    function poly(ratios) {
      return ratios.map(function (r, i) { var p = pt(i, r); return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ");
    }

    // 同心六边形细网格
    [0.25, 0.5, 0.75, 1].forEach(function (lv) {
      svg.appendChild(svgEl("polygon", { points: poly(metrics.map(function () { return lv; })), fill: "none", stroke: "var(--rd-grid, rgba(148,163,184,0.18))", "stroke-width": "1" }));
    });
    // 80 分参考虚线
    svg.appendChild(svgEl("polygon", { points: poly(metrics.map(function () { return 0.8; })), fill: "none", stroke: "rgba(56,189,248,0.45)", "stroke-dasharray": "3 3", "stroke-width": "1" }));
    // 辐射轴线 & 标签
    metrics.forEach(function (m, i) {
      var end = pt(i, 1);
      svg.appendChild(svgEl("line", { x1: cx, y1: cy, x2: end.x.toFixed(1), y2: end.y.toFixed(1), stroke: "var(--rd-grid, rgba(148,163,184,0.16))", "stroke-width": "1" }));
      var lp = pt(i, 1.24);
      var tx = svgEl("text", { x: lp.x.toFixed(1), y: (lp.y + 3).toFixed(1), "text-anchor": "middle", fill: "var(--rd-muted)", "font-size": "10.5" });
      tx.textContent = m.label;
      svg.appendChild(tx);
    });

    // 实测多边形
    var vals = metrics.map(function (m) { return Math.max(0, Math.min(1, (Number(m.val) || 0) / 100)); });
    var dataPoly = svgEl("polygon", { points: poly(vals), fill: "rgba(56,189,248,0.22)", stroke: "#38BDF8", "stroke-width": "2" });
    svg.appendChild(dataPoly);
    var tip = document.createElement("div");
    tip.className = "rd-radar-tip";
    tip.textContent = "悬停或点选节点查看指标";

    metrics.forEach(function (m, i) {
      var p = pt(i, vals[i]);
      var dot = svgEl("circle", { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: "4", fill: m.hasSample ? "#38BDF8" : "#64748B", style: "cursor:pointer;" });
      var show = function () {
        tip.textContent = m.label + "：" + (m.hasSample ? (m.val + " 分") : "0 分（暂无样本）");
      };
      dot.addEventListener("mouseenter", show);
      dot.addEventListener("click", show);
      svg.appendChild(dot);
    });

    card.appendChild(svg);
    card.appendChild(tip);
    return card;
  }

  /**
   * 4) 柱线复合图（支持「按班次累计（早/中/晚）」与「近 7 日」切换）。
   */
  function createMileageComboCard(agg, mode, onSwitchMode) {
    var card = document.createElement("section");
    card.className = "rd-card rd-anim-in";
    var head = document.createElement("div");
    head.className = "rd-card-head";
    var tw = document.createElement("div");
    tw.className = "rd-card-title-wrap";
    tw.appendChild(createIconSvg("calendar"));
    var title = document.createElement("span");
    title.className = "rd-card-title";
    title.textContent = mode === "shift" ? "三班累计里程" : "近7日巡查里程";
    tw.appendChild(title);

    var sw = document.createElement("div");
    sw.className = "rd-mini-switch";
    [{ k: "shift", l: "班次" }, { k: "daily", l: "7日" }].forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "rd-mini-switch-btn" + (mode === o.k ? " is-active" : "");
      b.textContent = o.l;
      b.addEventListener("click", function () { if (typeof onSwitchMode === "function") onSwitchMode(o.k); });
      sw.appendChild(b);
    });
    head.appendChild(tw);
    head.appendChild(sw);
    card.appendChild(head);

    var items = [];
    if (mode === "shift") {
      items = [
        { label: "早班", val: Math.round(agg.shiftMileage.morning || 0), note: (agg.shiftCounts.morning || 0) + "班累计" },
        { label: "中班", val: Math.round(agg.shiftMileage.mid || 0), note: (agg.shiftCounts.mid || 0) + "班累计" },
        { label: "晚班", val: Math.round(agg.shiftMileage.night || 0), note: (agg.shiftCounts.night || 0) + "班累计" }
      ];
    } else {
      var now = Date.now();
      for (var i = 6; i >= 0; i--) {
        var dk = formatDateKey(now - i * 86400000);
        items.push({ label: formatShortMD(dk), val: Math.round((agg.dailyMileage && agg.dailyMileage[dk]) || 0), note: dk });
      }
    }

    var W = 280, H = 148, PL = 12, PR = 12, PT = 20, PB = 26;
    var CW = W - PL - PR, CH = H - PT - PB;
    var maxV = Math.max(10, Math.max.apply(null, items.map(function (x) { return x.val; })));
    var avg = items.reduce(function (a, x) { return a + x.val; }, 0) / Math.max(1, items.length);
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, class: "rd-combo-svg" });
    var defs = svgEl("defs");
    var bg = svgEl("linearGradient", { id: "rdBarGrad", x1: "0", y1: "0", x2: "0", y2: "1" });
    bg.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#38BDF8" }));
    bg.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#2563EB" }));
    defs.appendChild(bg);
    svg.appendChild(defs);

    // 均值参考虚线
    if (avg > 0) {
      var ay = PT + CH - (avg / maxV) * CH;
      svg.appendChild(svgEl("line", { x1: PL, y1: ay.toFixed(1), x2: W - PR, y2: ay.toFixed(1), stroke: "rgba(250,204,21,0.5)", "stroke-dasharray": "3 3", "stroke-width": "1" }));
    }

    var slotW = CW / items.length;
    var barW = Math.min(34, slotW * 0.54);
    var linePts = [];
    items.forEach(function (it, idx) {
      var cx = PL + slotW * idx + slotW / 2;
      var bh = it.val > 0 ? Math.max(6, (it.val / maxV) * CH) : 0;
      var y = PT + CH - bh;
      svg.appendChild(svgEl("rect", { x: (cx - barW / 2).toFixed(1), y: PT, width: barW.toFixed(1), height: CH, rx: "5", fill: "var(--rd-track)" }));
      if (bh > 0) {
        svg.appendChild(svgEl("rect", { x: (cx - barW / 2).toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: bh.toFixed(1), rx: "5", fill: "url(#rdBarGrad)" }));
      }
      var nv = svgEl("text", { x: cx.toFixed(1), y: (y - 4).toFixed(1), "text-anchor": "middle", fill: "var(--rd-text)", "font-size": "9.5", "font-weight": "700" });
      nv.textContent = String(it.val);
      svg.appendChild(nv);
      var lx = svgEl("text", { x: cx.toFixed(1), y: H - 7, "text-anchor": "middle", fill: "var(--rd-muted)", "font-size": "10" });
      lx.textContent = it.label;
      svg.appendChild(lx);
      linePts.push({ x: cx, y: y });
    });

    if (linePts.length > 1) {
      var pd = linePts.map(function (p, i) { return (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ");
      var trendLine = svgEl("path", { d: pd, fill: "none", stroke: "#FACC15", "stroke-width": "1.8", "stroke-linecap": "round" });
      svg.appendChild(trendLine);
      animateStrokeDraw(trendLine);
      linePts.forEach(function (p) { svg.appendChild(svgEl("circle", { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: "2.5", fill: "#FACC15" })); });
    }

    card.appendChild(svg);
    var foot = document.createElement("div");
    foot.className = "rd-radar-tip";
    foot.textContent = mode === "shift"
      ? ("口径：历史归档+在途累计（早 " + (agg.shiftCounts.morning || 0) + " / 中 " + (agg.shiftCounts.mid || 0) + " / 晚 " + (agg.shiftCounts.night || 0) + " 班）")
      : ("均值：" + Math.round(avg) + " km / 日（黄线为趋势）");
    card.appendChild(foot);
    return card;
  }

  /**
   * 5) 辖区桩号热点密度矩阵条（24–32 格发光方格矩阵）。
   */
  function createHotspotMatrixCard(stakeSamples) {
    var card = document.createElement("section");
    card.className = "rd-card rd-anim-in";
    var head = document.createElement("div");
    head.className = "rd-card-title-wrap";
    head.style.marginBottom = "10px";
    head.appendChild(createIconSvg("grid"));
    var title = document.createElement("span");
    title.className = "rd-card-title";
    title.textContent = "桩号热点密度矩阵";
    head.appendChild(title);
    card.appendChild(head);

    var samples = Array.isArray(stakeSamples) ? stakeSamples : [];
    var tip = document.createElement("div");
    tip.className = "rd-radar-tip";

    if (samples.length === 0) {
      var empty = document.createElement("div");
      empty.className = "rd-empty-inline";
      empty.textContent = "暂无桩号密度样本";
      card.appendChild(empty);
      return card;
    }

    var kms = samples.map(function (s) { return s.km; });
    var minK = Math.min.apply(null, kms);
    var maxK = Math.max.apply(null, kms);
    if (minK === maxK) { minK = Math.max(0, minK - 12); maxK = maxK + 12; }
    var cells = Math.min(32, Math.max(24, maxK - minK + 1));
    var span = Math.max(1, (maxK - minK + 1) / cells);

    var bins = [];
    for (var i = 0; i < cells; i++) {
      var sK = Math.floor(minK + i * span);
      var eK = Math.floor(minK + (i + 1) * span) - 1;
      if (eK < sK) eK = sK;
      bins.push({ sK: sK, eK: eK, count: 0, lastCat: "" });
    }
    samples.forEach(function (sp) {
      var idx = Math.max(0, Math.min(cells - 1, Math.floor((sp.km - minK) / span)));
      bins[idx].count += 1;
      bins[idx].lastCat = sp.cat || "事件";
    });
    var maxBin = Math.max(1, Math.max.apply(null, bins.map(function (b) { return b.count; })));
    var topIdx = 0;
    bins.forEach(function (b, idx) { if (b.count > bins[topIdx].count) topIdx = idx; });

    var grid = document.createElement("div");
    grid.className = "rd-matrix-grid";
    bins.forEach(function (b, idx) {
      var cell = document.createElement("button");
      cell.type = "button";
      cell.className = "rd-matrix-cell";
      var ratio = b.count / maxBin;
      if (b.count === 0) cell.classList.add("lv0");
      else if (ratio < 0.35) cell.classList.add("lv1");
      else if (ratio < 0.7) cell.classList.add("lv2");
      else cell.classList.add("lv3");
      if (idx === topIdx && b.count > 0) cell.classList.add("is-top");
      var show = function () {
        var rLbl = b.sK === b.eK ? ("K" + b.sK) : ("K" + b.sK + "–K" + b.eK);
        tip.textContent = rLbl + "：" + b.count + " 条" + (b.lastCat ? (" · 最近：" + b.lastCat) : "");
      };
      cell.addEventListener("mouseenter", show);
      cell.addEventListener("click", show);
      grid.appendChild(cell);
    });
    card.appendChild(grid);
    var tb = bins[topIdx];
    tip.textContent = "热点：" + (tb.sK === tb.eK ? ("K" + tb.sK) : ("K" + tb.sK + "–K" + tb.eK)) + "（" + tb.count + " 条）";
    card.appendChild(tip);
    return card;
  }

  function createDonutSvg(segments, totalCount, activeDept, onHoverDept) {
    var r = 36, c = 2 * Math.PI * r;
    var wrap = document.createElement("div");
    wrap.className = "rd-donut-wrap";
    var svg = svgEl("svg", { width: "104", height: "104", viewBox: "0 0 104 104" });
    if (totalCount <= 0 || segments.length === 0) {
      svg.appendChild(svgEl("circle", { cx: "52", cy: "52", r: r, fill: "none", stroke: "var(--rd-track)", "stroke-width": "14" }));
    } else {
      var gap = segments.length > 1 ? 2.4 : 0;
      var cursor = 0;
      segments.forEach(function (seg) {
        var frac = seg.count / totalCount;
        var arcLen = Math.max(0, c * frac - gap);
        var dimmed = activeDept && activeDept !== seg.key;
        var circle = svgEl("circle", {
          cx: "52", cy: "52", r: r, fill: "none",
          stroke: seg.color, "stroke-width": activeDept === seg.key ? "16" : "14",
          "stroke-dasharray": arcLen.toFixed(2) + " " + (c - arcLen).toFixed(2),
          "stroke-dashoffset": (-cursor).toFixed(2),
          opacity: dimmed ? "0.3" : "1",
          transform: "rotate(-90 52 52)",
          style: "cursor:pointer;transition:opacity 0.25s,stroke-width 0.25s,stroke-dasharray 0.55s cubic-bezier(0.22,1,0.36,1);"
        });
        circle.addEventListener("mouseenter", function () { if (onHoverDept) onHoverDept(seg.key); });
        circle.addEventListener("mouseleave", function () { if (onHoverDept) onHoverDept(""); });
        circle.addEventListener("click", function () { if (onHoverDept) onHoverDept(activeDept === seg.key ? "" : seg.key); });
        svg.appendChild(circle);
        cursor += c * frac;
      });
    }
    wrap.appendChild(svg);
    var center = document.createElement("div");
    center.className = "rd-donut-center";
    center.textContent = totalCount > 0 ? (totalCount + "条") : "0条";
    wrap.appendChild(center);
    return wrap;
  }

  function buildUrgeText(squadName, issues, maskOn) {
    if (!issues || issues.length === 0) return "";
    var grouped = {};
    issues.forEach(function (it) {
      var dName = it.responsibleDept || "未分派";
      if (!grouped[dName]) grouped[dName] = [];
      grouped[dName].push(it);
    });
    var lines = ["【" + squadName + " · 未闭环事件催办单（共 " + issues.length + " 条）】"];
    Object.keys(grouped).forEach(function (dept) {
      lines.push("");
      lines.push("▶ " + dept + "（" + grouped[dept].length + " 条）");
      grouped[dept].forEach(function (it, idx) {
        var loc = [it.direction || "", it.stake || ""].filter(Boolean).join("");
        var tag = it.overdue ? "[逾期] " : "";
        lines.push((idx + 1) + ". " + tag + (loc ? loc + " " : "") + maskSensitiveText(it.title, maskOn) + " · 滞留 " + it.daysPending + " 天");
      });
    });
    lines.push("");
    lines.push("请相关单位核查反馈处置进度。");
    return lines.join("\n");
  }

  // ==================== 数据源配置弹窗 ====================

  function openSourceConfigModal(onSaved) {
    var cfg = loadConfig();
    var body = document.createElement("div");
    body.className = "section-stack";
    var tip = document.createElement("div");
    tip.className = "card-note";
    tip.textContent = "仅用于领导端/查看端「只读拉取」，不提供任何写 Token 输入框，绝不会覆盖本机业务数据。";
    body.appendChild(tip);

    var draftSources = cfg.squadSources.map(function (s) { return Object.assign({}, s); });
    draftSources.forEach(function (src) {
      var card = document.createElement("div");
      card.className = "card";
      card.style.padding = "10px 12px";
      var head = document.createElement("label");
      head.className = "inline-check-row";
      head.style.cssText = "margin-bottom:8px;justify-content:space-between;";
      var left = document.createElement("span");
      left.style.cssText = "display:flex;align-items:center;gap:8px;font-weight:700;";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "routine-checkbox";
      cb.style.marginTop = "0";
      cb.checked = src.enabled;
      cb.addEventListener("change", function () { src.enabled = Boolean(cb.checked); });
      var nameSpan = document.createElement("span");
      nameSpan.textContent = src.name;
      left.appendChild(cb); left.appendChild(nameSpan);
      head.appendChild(left); head.appendChild(App.UI.createBadge("只读", "info"));
      card.appendChild(head);

      var typeSel = document.createElement("select");
      typeSel.className = "form-control";
      [{ v: "gist", l: "GitHub Gist（ID 或 Raw URL）" }, { v: "raw", l: "Raw URL（直连 JSON）" }, { v: "rest", l: "通用只读 REST" }].forEach(function (o) {
        var opt = document.createElement("option"); opt.value = o.v; opt.textContent = o.l; typeSel.appendChild(opt);
      });
      typeSel.value = src.sourceType;
      var addrIn = document.createElement("input");
      addrIn.type = "text"; addrIn.className = "form-control"; addrIn.placeholder = "填 Gist ID 或 https://gist.githubusercontent.com/..."; addrIn.value = src.gistIdOrUrl;
      addrIn.addEventListener("input", function () { src.gistIdOrUrl = addrIn.value.trim(); });
      var keyIn = document.createElement("input");
      keyIn.type = "password"; keyIn.className = "form-control"; keyIn.autocomplete = "off"; keyIn.placeholder = "选填：仅 REST 接口使用的只读密钥"; keyIn.value = src.readKey;
      keyIn.addEventListener("input", function () { src.readKey = keyIn.value.trim(); });
      var keyGroup = App.UI.createFormGroup("只读 readKey（选填，绝不导出）", keyIn);
      keyGroup.style.display = src.sourceType === "rest" ? "" : "none";
      typeSel.addEventListener("change", function () { src.sourceType = normalizeSourceType(typeSel.value); keyGroup.style.display = src.sourceType === "rest" ? "" : "none"; });
      card.appendChild(App.UI.createFormGroup("数据源类型", typeSel));
      card.appendChild(App.UI.createFormGroup("Gist ID / 只读 URL", addrIn));
      card.appendChild(keyGroup);
      body.appendChild(card);
    });

    var optCard = document.createElement("div");
    optCard.className = "card"; optCard.style.padding = "10px 12px";
    var pollSel = document.createElement("select");
    pollSel.className = "form-control";
    [{ v: 0, l: "手动刷新 + 切回前台自动刷新（防限流推荐）" }, { v: 5, l: "每 5 分钟" }, { v: 10, l: "每 10 分钟" }].forEach(function (o) {
      var opt = document.createElement("option"); opt.value = String(o.v); opt.textContent = o.l; pollSel.appendChild(opt);
    });
    pollSel.value = String(cfg.pollMinutes);
    optCard.appendChild(App.UI.createFormGroup("刷新频率", pollSel));
    var autoStartRow = document.createElement("label");
    autoStartRow.className = "inline-check-row"; autoStartRow.style.marginTop = "6px";
    var autoStartCb = document.createElement("input");
    autoStartCb.type = "checkbox"; autoStartCb.className = "routine-checkbox"; autoStartCb.style.marginTop = "0"; autoStartCb.checked = cfg.autoOpenOnStart;
    var autoStartTxt = document.createElement("span"); autoStartTxt.textContent = "启动时默认打开实时看板（领导端直达）";
    autoStartRow.appendChild(autoStartCb); autoStartRow.appendChild(autoStartTxt);
    optCard.appendChild(autoStartRow);
    body.appendChild(optCard);

    var footer = document.createDocumentFragment();
    var cancelBtn = document.createElement("button"); cancelBtn.type = "button"; cancelBtn.className = "btn btn-outline"; cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button"); saveBtn.type = "button"; saveBtn.className = "btn btn-primary"; saveBtn.textContent = "保存只读配置";
    footer.appendChild(cancelBtn); footer.appendChild(saveBtn);
    var close = App.UI.openModal({ title: "实时看板 · 多中队只读数据源", bodyEl: body, footerEl: footer });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      saveConfig({ squadSources: draftSources, autoOpenOnStart: Boolean(autoStartCb.checked), pollMinutes: Number(pollSel.value) });
      close(); App.UI.showToast("已保存实时看板只读配置", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  // ==================== 全屏精密遥测 Bento 驾驶舱 ====================

  function openDashboardModal() {
    var existing = global.document.getElementById("rd-cockpit-overlay");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var activeSquadFilter = "all";
    var deptScope = "all"; // "all" | "open"
    var activeDeptHover = "";
    var trendWindow = 14;
    var mileageMode = "shift"; // "shift" | "daily"
    var errExpanded = false;
    var maskOn = true;

    var overlay = document.createElement("div");
    overlay.id = "rd-cockpit-overlay";
    overlay.className = "rd-cockpit-overlay";
    var scroller = document.createElement("div");
    scroller.className = "rd-cockpit-scroll";
    overlay.appendChild(scroller);

    var bottomBar = document.createElement("div");
    bottomBar.className = "rd-bottom-bar";
    var urgeBtn = document.createElement("button");
    urgeBtn.type = "button";
    urgeBtn.className = "rd-urge-btn";
    urgeBtn.appendChild(createIconSvg("copy"));
    var urgeBtnText = document.createElement("span");
    urgeBtnText.textContent = "一键复制催办单";
    urgeBtn.appendChild(urgeBtnText);
    bottomBar.appendChild(urgeBtn);
    overlay.appendChild(bottomBar);

    var currentOpenForCopy = [];
    var currentSquadLabel = "三中队";

    function closeCockpit() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (global.document && global.document.body) global.document.body.classList.remove("rd-lock-scroll");
    }

    function aggregateSummaries(targetList) {
      var allIssues = [], openIssues = [], activeSites = [], saList = [], stakeSamples = [];
      var shiftMileage = { morning: 0, mid: 0, night: 0 };
      var shiftCounts = { morning: 0, mid: 0, night: 0 };
      var dailyMileage = {};
      var closedCount = 0, overdueCount = 0;
      var hotspotMap = {};

      targetList.forEach(function (s) {
        if (Array.isArray(s.allIssues)) {
          allIssues = allIssues.concat(s.allIssues);
          closedCount += s.allIssues.filter(function (x) { return x && x.closed; }).length;
        } else {
          closedCount += Number(s.closedCount) || 0;
        }
        if (Array.isArray(s.openIssues)) openIssues = openIssues.concat(s.openIssues);
        if (Array.isArray(s.activeSites)) activeSites = activeSites.concat(s.activeSites);
        if (Array.isArray(s.serviceAreas)) saList = saList.concat(s.serviceAreas);
        if (Array.isArray(s.stakeSamples)) stakeSamples = stakeSamples.concat(s.stakeSamples);
        overdueCount += Number(s.overdueCount) || 0;
        if (s.shiftMileage) {
          shiftMileage.morning += Number(s.shiftMileage.morning) || 0;
          shiftMileage.mid += Number(s.shiftMileage.mid) || 0;
          shiftMileage.night += Number(s.shiftMileage.night) || 0;
        }
        if (s.shiftCounts) {
          shiftCounts.morning += Number(s.shiftCounts.morning) || 0;
          shiftCounts.mid += Number(s.shiftCounts.mid) || 0;
          shiftCounts.night += Number(s.shiftCounts.night) || 0;
        }
        if (s.dailyMileage && typeof s.dailyMileage === "object") {
          Object.keys(s.dailyMileage).forEach(function (dk) {
            dailyMileage[dk] = (dailyMileage[dk] || 0) + (Number(s.dailyMileage[dk]) || 0);
          });
        }
        if (s.topHotspot) hotspotMap[s.topHotspot] = (hotspotMap[s.topHotspot] || 0) + (Number(s.topHotspotCount) || 1);
      });
      if (allIssues.length === 0 && openIssues.length > 0) allIssues = openIssues.slice();
      var totalCount = allIssues.length > 0 ? allIssues.length : (closedCount + openIssues.length);
      var topHotspot = "", topHotCnt = 0;
      Object.keys(hotspotMap).forEach(function (k) { if (hotspotMap[k] > topHotCnt) { topHotCnt = hotspotMap[k]; topHotspot = k; } });

      return {
        allIssues: allIssues, openIssues: openIssues, closedCount: closedCount, totalCount: totalCount,
        overdueCount: overdueCount, activeSites: activeSites, serviceAreas: saList,
        shiftMileage: shiftMileage, shiftCounts: shiftCounts, dailyMileage: dailyMileage,
        stakeSamples: stakeSamples, topHotspot: topHotspot
      };
    }

    function computeCockpitAnalytics(agg) {
      var hasData = agg.totalCount > 0 || agg.activeSites.length > 0 || ((agg.shiftMileage.morning || 0) + (agg.shiftMileage.mid || 0) + (agg.shiftMileage.night || 0)) > 0;
      if (!hasData) return { hasData: false, healthScore: 0, healthGrade: "", gradeKey: "empty", correlations: [], directives: [] };

      var closeRate = agg.totalCount > 0 ? Math.round((agg.closedCount / agg.totalCount) * 100) : 100;
      var over7 = agg.openIssues.filter(function (it) { return it.daysPending > 7; }).length;
      var mid37 = agg.openIssues.filter(function (it) { return it.daysPending > 3 && it.daysPending <= 7; }).length;
      var highRiskSites = agg.activeSites.filter(function (s) { return s.riskKey === "tunnel" || s.riskKey === "fastlane"; });
      var uncheckedSa = agg.serviceAreas.filter(function (a) { return !a.checked; });

      var score = 100;
      if (agg.totalCount > 0) score -= Math.round(Math.max(0, (85 - closeRate) * 0.35));
      score -= Math.min(25, over7 * 5 + mid37 * 2);
      score -= Math.min(12, highRiskSites.length * 3);
      score -= Math.min(8, uncheckedSa.length * 2);
      score = Math.max(35, Math.min(100, score));
      var grade = score >= 88 ? "优秀" : (score >= 72 ? "稳健" : "需重点关注");
      var gradeKey = score >= 88 ? "good" : (score >= 72 ? "mid" : "warn");

      var correlations = [], directives = [];
      if (agg.topHotspot) {
        correlations.push({ tone: "danger", text: "高发热点集中在 " + agg.topHotspot + " 公里段，建议结合在施施工与历史障碍物交叉复盘。" });
        directives.push("加密巡查高发路段 " + agg.topHotspot + "，途经重点桥隧降速观察。");
      }
      var deptOpenMap = {};
      agg.openIssues.forEach(function (it) {
        var dDef = DEPT_DEFS.find(function (x) { return x.key === it.deptKey; });
        var label = dDef ? dDef.label : "未分派";
        deptOpenMap[label] = (deptOpenMap[label] || 0) + 1;
      });
      var topDept = "", topDeptCnt = 0;
      Object.keys(deptOpenMap).forEach(function (k) { if (deptOpenMap[k] > topDeptCnt) { topDeptCnt = deptOpenMap[k]; topDept = k; } });
      if (topDept && topDeptCnt > 0) {
        var share = agg.openIssues.length > 0 ? Math.round((topDeptCnt / agg.openIssues.length) * 100) : 0;
        correlations.push({ tone: over7 > 0 ? "warning" : "info", text: "待闭环压力最集中在「" + topDept + "」（" + topDeptCnt + " 条，占未闭环 " + share + "%）。" });
        if (over7 > 0) directives.push("优先一键复制催办单，督办「" + topDept + "」及超 7 天滞留项（" + over7 + " 条）。");
      }
      if (highRiskSites.length > 0) {
        correlations.push({ tone: "warning", text: "当前有 " + highRiskSites.length + " 处涉隧道/超车道高风险占道施工，占在施总量 " + safePct(highRiskSites.length, agg.activeSites.length) + "%。" });
        directives.push("重点核查涉隧道、超车道施工上游缓冲区布控及反光锥桶规范。");
      }
      if (uncheckedSa.length > 0) directives.push("提醒当班跟进未打卡服务区：" + uncheckedSa.map(function (a) { return a.name; }).join("、") + "。");
      if (directives.length === 0) directives.push("各项指标整体稳健，保持常态化均衡巡查与服务区打卡即可。");

      return { hasData: true, healthScore: score, healthGrade: grade, gradeKey: gradeKey, correlations: correlations.slice(0, 4), directives: directives.slice(0, 3) };
    }

    function render() {
      scroller.textContent = "";
      var cfg = loadConfig();
      var enabled = getEnabledSources(cfg);
      var cache = loadOverviewCache();
      var isSingle = enabled.length <= 1;

      var summaries = enabled.map(function (src) {
        var cached = cache.squads[src.id];
        if (cached) return Object.assign({ squadId: src.id, squadName: src.name }, cached);
        return {
          squadId: src.id, squadName: src.name, syncedAt: 0,
          activeSites: [], allIssues: [], closedCount: 0, openIssues: [], overdueCount: 0,
          serviceAreas: [], shiftMileage: { morning: 0, mid: 0, night: 0 }, shiftCounts: { morning: 0, mid: 0, night: 0 },
          dailyMileage: {}, stakeSamples: [], topHotspot: ""
        };
      });
      var targetList = isSingle ? (summaries.length > 0 ? [summaries[0]] : []) : (activeSquadFilter === "all" ? summaries : summaries.filter(function (s) { return s.squadId === activeSquadFilter; }));
      var focus = targetList[0] || { squadName: "三中队", syncedAt: 0, team: "", shiftName: "", totalKm: null };
      var agg = aggregateSummaries(targetList);
      currentOpenForCopy = agg.openIssues;
      currentSquadLabel = isSingle ? (focus.squadName || "三中队") : (activeSquadFilter === "all" ? "全队" : focus.squadName);
      urgeBtn.disabled = agg.openIssues.length === 0;

      // 三环指标：闭环率 / 分派完整率 / 按期率
      var closeRate = safePct(agg.closedCount, agg.totalCount);
      var assignedCnt = agg.allIssues.filter(function (it) { return it.deptKey !== "unassigned"; }).length;
      var assignRate = agg.totalCount > 0 ? safePct(assignedCnt, agg.totalCount) : 0;
      var onTimeRate = agg.openIssues.length > 0 ? safePct(agg.openIssues.length - agg.overdueCount, agg.openIssues.length) : (agg.totalCount > 0 ? 100 : 0);

      // ===== Hero 渐变弧形头图（无假状态栏 + 细光线扫过） =====
      var hero = document.createElement("header");
      hero.className = "rd-hero";
      var heroInner = document.createElement("div");
      heroInner.className = "rd-hero-inner";

      var topTools = document.createElement("div");
      topTools.className = "rd-hero-tools";
      var refreshBtn = document.createElement("button");
      refreshBtn.type = "button"; refreshBtn.className = "rd-icon-btn" + (isRefreshing ? " is-spin" : "");
      refreshBtn.title = "刷新数据"; refreshBtn.setAttribute("aria-label", "刷新数据");
      refreshBtn.appendChild(createIconSvg("refresh"));
      refreshBtn.addEventListener("click", function () {
        refreshBtn.classList.add("is-spin");
        refreshAll({ silent: false }).finally(function () { refreshBtn.classList.remove("is-spin"); render(); });
      });
      var cfgBtn = document.createElement("button");
      cfgBtn.type = "button"; cfgBtn.className = "rd-icon-btn";
      cfgBtn.title = "数据源设置"; cfgBtn.setAttribute("aria-label", "数据源设置");
      cfgBtn.appendChild(createIconSvg("settings"));
      cfgBtn.addEventListener("click", function () { openSourceConfigModal(function () { render(); }); });
      var closeBtn = document.createElement("button");
      closeBtn.type = "button"; closeBtn.className = "rd-icon-btn";
      closeBtn.title = "关闭看板"; closeBtn.setAttribute("aria-label", "关闭看板");
      closeBtn.appendChild(createIconSvg("close"));
      closeBtn.addEventListener("click", closeCockpit);
      topTools.appendChild(refreshBtn); topTools.appendChild(cfgBtn); topTools.appendChild(closeBtn);
      heroInner.appendChild(topTools);

      if (!isSingle) {
        var sqStrip = document.createElement("div");
        sqStrip.className = "rd-hero-squad-strip";
        [{ id: "all", name: "全部中队" }].concat(enabled).forEach(function (it) {
          var pill = document.createElement("button");
          pill.type = "button"; pill.className = "rd-hero-squad-pill" + (activeSquadFilter === it.id ? " is-active" : "");
          pill.textContent = it.name;
          pill.addEventListener("click", function () { activeSquadFilter = it.id; render(); });
          sqStrip.appendChild(pill);
        });
        heroInner.appendChild(sqStrip);
      }

      var heroMain = document.createElement("div");
      heroMain.className = "rd-hero-main";
      var heroLeft = document.createElement("div");
      heroLeft.className = "rd-hero-left";
      var hTitle = document.createElement("h1");
      hTitle.className = "rd-hero-title";
      hTitle.textContent = isSingle ? (focus.squadName + "数据看板") : (activeSquadFilter === "all" ? "多中队数据看板" : (focus.squadName + "数据看板"));
      heroLeft.appendChild(hTitle);

      var fresh = getFreshnessMeta(focus.syncedAt);
      var pills = document.createElement("div");
      pills.className = "rd-hero-pills";
      var roPill = document.createElement("span");
      roPill.className = "rd-glass-pill"; roPill.textContent = "只读";
      var syncPill = document.createElement("span");
      syncPill.className = "rd-glass-pill";
      var dot = document.createElement("span");
      dot.className = "rd-fresh-dot " + fresh.dot;
      syncPill.appendChild(dot); syncPill.appendChild(document.createTextNode(fresh.label));
      pills.appendChild(roPill); pills.appendChild(syncPill);

      // 降噪紧凑报错微胶囊（点击展开原因 + 重试）
      if (focus.lastError) {
        var errPill = document.createElement("button");
        errPill.type = "button";
        errPill.className = "rd-glass-pill rd-err-pill";
        var ed = document.createElement("span"); ed.className = "rd-fresh-dot is-stale";
        errPill.appendChild(ed);
        errPill.appendChild(document.createTextNode("离线缓存 · " + formatRelativeMinutes(focus.syncedAt)));
        errPill.addEventListener("click", function () { errExpanded = !errExpanded; render(); });
        pills.appendChild(errPill);
      }
      heroLeft.appendChild(pills);

      var totalShiftKm = (agg.shiftMileage.morning || 0) + (agg.shiftMileage.mid || 0) + (agg.shiftMileage.night || 0);
      var subLine = document.createElement("div");
      subLine.className = "rd-hero-sub";
      subLine.textContent = [focus.team || "暂无班组", focus.shiftName || "暂无班次", totalShiftKm > 0 ? ("累计 " + totalShiftKm + " km") : "里程暂无"].join(" · ");
      heroLeft.appendChild(subLine);

      heroMain.appendChild(heroLeft);
      heroMain.appendChild(createTripleGaugeSvg(closeRate, assignRate, onTimeRate));
      heroInner.appendChild(heroMain);
      hero.appendChild(heroInner);

      var curveSvg = svgEl("svg", { class: "rd-hero-curve", viewBox: "0 0 390 36", preserveAspectRatio: "none" });
      curveSvg.appendChild(svgEl("path", { d: "M0,0 Q195,44 390,0 L390,36 L0,36 Z", fill: "var(--rd-canvas)" }));
      hero.appendChild(curveSvg);
      scroller.appendChild(hero);

      // ===== 12 栅格 Bento 主体容器 =====
      var content = document.createElement("div");
      content.className = "rd-bento-grid";

      if (errExpanded && focus.lastError) {
        var errPop = document.createElement("div");
        errPop.className = "rd-warn-banner rd-bento-full";
        errPop.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
        var errTxt = document.createElement("span");
        errTxt.textContent = "拉取失败（沿用缓存）：" + focus.lastError;
        var retryB = document.createElement("button");
        retryB.type = "button"; retryB.className = "btn btn-sm btn-outline"; retryB.textContent = "重试";
        retryB.addEventListener("click", function () {
          errExpanded = false;
          refreshAll({ silent: false }).finally(render);
        });
        errPop.appendChild(errTxt); errPop.appendChild(retryB);
        content.appendChild(errPop);
      }

      // Row 1 左：悬浮 3 列汇总卡（已闭环 / 待闭环 / 逾期）
      var floatCard = document.createElement("div");
      floatCard.className = "rd-float-card rd-bento-kpi rd-anim-in";
      [
        { label: "已闭环", val: agg.closedCount, cls: "is-green" },
        { label: "待闭环", val: agg.openIssues.length, cls: "is-blue" },
        { label: "逾期", val: agg.overdueCount, cls: "is-red" }
      ].forEach(function (col) {
        var box = document.createElement("div");
        box.className = "rd-float-col";
        var l = document.createElement("div"); l.className = "rd-float-label"; l.textContent = col.label;
        var v = document.createElement("div"); v.className = "rd-float-val " + col.cls;
        animateCountUp(v, col.val, "", 750);
        box.appendChild(l); box.appendChild(v);
        floatCard.appendChild(box);
      });
      content.appendChild(floatCard);

      // Row 1 右：事件趋势双折线发光面积图
      content.appendChild(createTrendChart(agg.allIssues, trendWindow, function (w) { trendWindow = w; render(); }));

      // Row 2 左：责任部门占比 Donut
      var deptCard = document.createElement("section");
      deptCard.className = "rd-card rd-bento-4 rd-anim-in";
      var deptHead = document.createElement("div"); deptHead.className = "rd-card-head";
      var deptTw = document.createElement("div"); deptTw.className = "rd-card-title-wrap";
      deptTw.appendChild(createIconSvg("pie"));
      var deptTitle = document.createElement("span"); deptTitle.className = "rd-card-title"; deptTitle.textContent = "责任部门占比";
      deptTw.appendChild(deptTitle);
      var scopeSw = document.createElement("div"); scopeSw.className = "rd-mini-switch";
      [{ k: "all", l: "全部" }, { k: "open", l: "未闭环" }].forEach(function (sc) {
        var sb = document.createElement("button"); sb.type = "button";
        sb.className = "rd-mini-switch-btn" + (deptScope === sc.k ? " is-active" : "");
        sb.textContent = sc.l;
        sb.addEventListener("click", function () { deptScope = sc.k; activeDeptHover = ""; render(); });
        scopeSw.appendChild(sb);
      });
      deptHead.appendChild(deptTw); deptHead.appendChild(scopeSw); deptCard.appendChild(deptHead);

      var deptPool = deptScope === "open" ? agg.openIssues : agg.allIssues;
      var deptCountsMap = {};
      deptPool.forEach(function (it) { var k = it.deptKey || "unassigned"; deptCountsMap[k] = (deptCountsMap[k] || 0) + 1; });
      var deptRows = DEPT_DEFS.filter(function (d) { return (deptCountsMap[d.key] || 0) > 0; }).map(function (d) {
        return { key: d.key, label: d.label, color: d.color, pillCls: d.pillCls, count: deptCountsMap[d.key] };
      });
      var deptPcts = distributePercentages(deptRows.map(function (r) { return r.count; }));
      deptRows.forEach(function (r, idx) { r.pct = deptPcts[idx]; });

      var deptBody = document.createElement("div"); deptBody.className = "rd-donut-layout";
      var donutWrap = createDonutSvg(deptRows, deptPool.length, activeDeptHover, function (k) { activeDeptHover = k; render(); });
      deptBody.appendChild(donutWrap);
      var legendCol = document.createElement("div"); legendCol.className = "rd-dept-legend";
      if (deptRows.length === 0) {
        var edEmpty = document.createElement("div"); edEmpty.className = "rd-empty-inline"; edEmpty.textContent = "暂无事件数据"; legendCol.appendChild(edEmpty);
      } else {
        deptRows.forEach(function (r) {
          var row = document.createElement("button"); row.type = "button";
          row.className = "rd-dept-row" + (activeDeptHover && activeDeptHover !== r.key ? " is-dim" : "");
          var pill = document.createElement("span"); pill.className = "rd-dept-pill " + r.pillCls;
          var dotEl = document.createElement("span"); dotEl.className = "rd-dept-dot"; dotEl.style.background = r.color;
          pill.appendChild(dotEl); pill.appendChild(document.createTextNode(r.label));
          var pct = document.createElement("span"); pct.className = "rd-dept-pct"; pct.textContent = r.pct + "%";
          var track = document.createElement("span"); track.className = "rd-thin-track";
          var fill = document.createElement("span"); fill.className = "rd-thin-fill"; fill.style.width = r.pct + "%"; fill.style.background = r.color;
          track.appendChild(fill);
          row.appendChild(pill); row.appendChild(pct); row.appendChild(track);
          row.addEventListener("mouseenter", function () { activeDeptHover = r.key; render(); });
          row.addEventListener("mouseleave", function () { activeDeptHover = ""; render(); });
          legendCol.appendChild(row);
        });
      }
      deptBody.appendChild(legendCol); deptCard.appendChild(deptBody); content.appendChild(deptCard);

      // Row 2 中：运行态势六维雷达图
      var highRiskCnt = agg.activeSites.filter(function (s) { return s.riskKey === "tunnel" || s.riskKey === "fastlane"; }).length;
      var riskCtrlPct = agg.activeSites.length > 0 ? Math.max(0, 100 - Math.round((highRiskCnt / agg.activeSites.length) * 100)) : 0;
      var saCheckedCnt = agg.serviceAreas.filter(function (a) { return a.checked; }).length;
      var saRate = agg.serviceAreas.length > 0 ? safePct(saCheckedCnt, agg.serviceAreas.length) : 0;
      var mArr = [agg.shiftMileage.morning || 0, agg.shiftMileage.mid || 0, agg.shiftMileage.night || 0];
      var mSum = mArr[0] + mArr[1] + mArr[2];
      var mMax = Math.max(mArr[0], mArr[1], mArr[2]);
      var mMin = Math.min(mArr[0], mArr[1], mArr[2]);
      var balancePct = mSum > 0 ? Math.max(0, Math.round((1 - (mMax - mMin) / mMax) * 100)) : 0;
      var radarCard = createRadarCard([
        { label: "闭环率", val: closeRate, hasSample: agg.totalCount > 0 },
        { label: "分派率", val: assignRate, hasSample: agg.totalCount > 0 },
        { label: "按期率", val: onTimeRate, hasSample: agg.totalCount > 0 },
        { label: "风险管控", val: riskCtrlPct, hasSample: agg.activeSites.length > 0 },
        { label: "服务区", val: saRate, hasSample: agg.serviceAreas.length > 0 },
        { label: "里程均衡", val: balancePct, hasSample: mSum > 0 }
      ]);
      radarCard.classList.add("rd-bento-4");
      content.appendChild(radarCard);

      // Row 2 右：三班巡查里程 / 近7日柱线复合图
      var comboCard = createMileageComboCard(agg, mileageMode, function (m) { mileageMode = m; render(); });
      comboCard.classList.add("rd-bento-4");
      content.appendChild(comboCard);

      // Row 3 左：滞留账龄分布
      var ageCard = document.createElement("section");
      ageCard.className = "rd-card rd-bento-4 rd-anim-in";
      var ageHead = document.createElement("div"); ageHead.className = "rd-card-title-wrap"; ageHead.style.marginBottom = "12px";
      ageHead.appendChild(createIconSvg("pulse"));
      var ageTitle = document.createElement("span"); ageTitle.className = "rd-card-title"; ageTitle.textContent = "滞留账龄分布";
      ageHead.appendChild(ageTitle); ageCard.appendChild(ageHead);
      var d3 = 0, d7 = 0, over7 = 0;
      agg.openIssues.forEach(function (it) { if (it.daysPending > 7) over7 += 1; else if (it.daysPending > 3) d7 += 1; else d3 += 1; });
      var agePcts = distributePercentages([d3, d7, over7]);
      var ageItems = [
        { label: "3天内", color: "#22C55E", pct: agePcts[0] },
        { label: "3–7天", color: "#F59E0B", pct: agePcts[1] },
        { label: "超7天", color: "#EF4444", pct: agePcts[2] }
      ];
      var stackTrack = document.createElement("div"); stackTrack.className = "rd-stack-bar rd-gloss";
      if (agg.openIssues.length === 0) {
        var eb = document.createElement("div"); eb.className = "rd-empty-inline"; eb.style.cssText = "width:100%;text-align:center;font-size:12px;line-height:14px;"; eb.textContent = "当前无滞留项"; stackTrack.appendChild(eb);
      } else {
        ageItems.filter(function (x) { return x.pct > 0; }).forEach(function (x) {
          var seg = document.createElement("span"); seg.className = "rd-stack-seg"; seg.style.width = x.pct + "%"; seg.style.background = x.color; stackTrack.appendChild(seg);
        });
      }
      ageCard.appendChild(stackTrack);
      var ageLeg = document.createElement("div"); ageLeg.className = "rd-age-legend";
      ageItems.forEach(function (x) {
        var lb = document.createElement("span"); lb.className = "rd-age-item";
        var dt = document.createElement("span"); dt.className = "rd-dept-dot"; dt.style.background = x.color;
        var nm = document.createElement("span"); nm.textContent = x.label;
        var pv = document.createElement("strong"); pv.textContent = x.pct + "%";
        lb.appendChild(dt); lb.appendChild(nm); lb.appendChild(pv); ageLeg.appendChild(lb);
      });
      ageCard.appendChild(ageLeg); content.appendChild(ageCard);

      // Row 3 中：施工风险占比
      var riskCard = document.createElement("section");
      riskCard.className = "rd-card rd-bento-4 rd-anim-in";
      var rkHead = document.createElement("div"); rkHead.className = "rd-card-title-wrap"; rkHead.style.marginBottom = "12px";
      rkHead.appendChild(createIconSvg("shield"));
      var rkTitle = document.createElement("span"); rkTitle.className = "rd-card-title"; rkTitle.textContent = "施工风险占比";
      rkHead.appendChild(rkTitle); riskCard.appendChild(rkHead);
      var rTunnel = 0, rFast = 0, rNorm = 0;
      agg.activeSites.forEach(function (s) { if (s.riskKey === "tunnel") rTunnel += 1; else if (s.riskKey === "fastlane") rFast += 1; else rNorm += 1; });
      var rPcts = distributePercentages([rTunnel, rFast, rNorm]);
      [{ label: "涉隧道", color: "#38BDF8", pct: rPcts[0] }, { label: "超车道", color: "#818CF8", pct: rPcts[1] }, { label: "常规", color: "#64748B", pct: rPcts[2] }].forEach(function (rk) {
        var rr = document.createElement("div"); rr.className = "rd-risk-row";
        var rl = document.createElement("span"); rl.className = "rd-risk-label"; rl.textContent = rk.label;
        var rt = document.createElement("span"); rt.className = "rd-thin-track";
        var rf = document.createElement("span"); rf.className = "rd-thin-fill"; rf.style.width = rk.pct + "%"; rf.style.background = rk.color;
        rt.appendChild(rf);
        var rp = document.createElement("span"); rp.className = "rd-risk-pct"; rp.textContent = rk.pct + "%";
        rr.appendChild(rl); rr.appendChild(rt); rr.appendChild(rp); riskCard.appendChild(rr);
      });
      content.appendChild(riskCard);

      // Row 3 右：辖区桩号热点密度矩阵
      var matrixCard = createHotspotMatrixCard(agg.stakeSamples);
      matrixCard.classList.add("rd-bento-4");
      content.appendChild(matrixCard);

      // Row 4 左：服务区节点状态条
      var strip = document.createElement("div");
      strip.className = "rd-node-strip rd-bento-4 rd-anim-in";
      var saWrap = document.createElement("div"); saWrap.className = "rd-node-sa";
      if (agg.serviceAreas.length === 0) {
        saWrap.textContent = "服务区：暂无数据";
      } else {
        var saFirst = agg.serviceAreas[0].fullName || agg.serviceAreas[0].name;
        var baseName = String(saFirst).replace(/（.*?）|\(.*?\)|南区|北区|南|北/g, "").trim() || "服务区";
        var bTitle = document.createElement("strong"); bTitle.textContent = baseName + " "; saWrap.appendChild(bTitle);
        agg.serviceAreas.forEach(function (a) {
          var shortTag = /南/.test(a.fullName || a.name) ? "南" : (/北/.test(a.fullName || a.name) ? "北" : a.name);
          var sp = document.createElement("span");
          sp.className = "rd-sa-flag " + (a.checked ? (a.hasIssue ? "is-warn" : "is-done") : "is-pending");
          sp.textContent = shortTag + (a.checked ? (a.hasIssue ? "⚠" : "✓") : "待");
          saWrap.appendChild(sp);
        });
      }
      var hotPill = document.createElement("span"); hotPill.className = "rd-hotspot-pill";
      hotPill.textContent = agg.topHotspot ? ("高发 " + agg.topHotspot) : "暂无热点";
      strip.appendChild(saWrap); strip.appendChild(hotPill); content.appendChild(strip);

      // Row 4 右：智能分析引擎卡片
      var aiCard = document.createElement("section");
      aiCard.className = "rd-card rd-bento-8 rd-anim-in";
      var aiHead = document.createElement("div"); aiHead.className = "rd-card-head"; aiHead.style.marginBottom = "10px";
      var aiTw = document.createElement("div"); aiTw.className = "rd-card-title-wrap"; aiTw.appendChild(createIconSvg("spark"));
      var aiTitle = document.createElement("span"); aiTitle.className = "rd-card-title"; aiTitle.textContent = "智能分析引擎";
      aiTw.appendChild(aiTitle);
      var aiRep = computeCockpitAnalytics(agg);
      var aiBadge = document.createElement("span");
      aiBadge.className = "rd-ai-score-badge " + (aiRep.hasData ? ("is-" + aiRep.gradeKey) : "is-empty");
      aiBadge.textContent = aiRep.hasData ? ("健康度 " + aiRep.healthScore + "分 · " + aiRep.healthGrade) : "待同步";
      aiHead.appendChild(aiTw); aiHead.appendChild(aiBadge); aiCard.appendChild(aiHead);
      if (!aiRep.hasData) {
        var aiE = document.createElement("div"); aiE.className = "rd-empty-inline";
        aiE.textContent = "同步数据后自动生成综合健康度评分、交叉研判发现与调度建议。"; aiCard.appendChild(aiE);
      } else {
        if (aiRep.correlations.length > 0) {
          var cs = document.createElement("div"); cs.className = "rd-ai-sub"; cs.textContent = "交叉研判发现"; aiCard.appendChild(cs);
          aiRep.correlations.forEach(function (c) {
            var r = document.createElement("div"); r.className = "rd-ai-row";
            var d = document.createElement("span"); d.className = "rd-dept-dot";
            d.style.background = c.tone === "danger" ? "#EF4444" : (c.tone === "warning" ? "#F59E0B" : "#38BDF8");
            var t = document.createElement("span"); t.textContent = c.text;
            r.appendChild(d); r.appendChild(t); aiCard.appendChild(r);
          });
        }
        if (aiRep.directives.length > 0) {
          var ds = document.createElement("div"); ds.className = "rd-ai-sub"; ds.style.marginTop = "8px"; ds.textContent = "智能调度建议"; aiCard.appendChild(ds);
          aiRep.directives.forEach(function (d, idx) {
            var rd = document.createElement("div"); rd.className = "rd-ai-directive";
            rd.textContent = (idx + 1) + ". " + d; aiCard.appendChild(rd);
          });
        }
      }
      content.appendChild(aiCard);

      // 错峰入场延迟（60ms 间隔）
      var animCards = content.querySelectorAll ? content.querySelectorAll(".rd-anim-in") : [];
      for (var ai = 0; ai < animCards.length; ai++) {
        if (animCards[ai] && animCards[ai].style) {
          animCards[ai].style.animationDelay = (ai * 60) + "ms";
        }
      }
      scroller.appendChild(content);
    }

    urgeBtn.addEventListener("click", function () {
      if (!currentOpenForCopy || currentOpenForCopy.length === 0) { App.UI.showToast("当前暂无待催办事件", "info"); return; }
      var txt = buildUrgeText(currentSquadLabel, currentOpenForCopy, maskOn);
      App.Utils.copyText(txt).then(function (ok) {
        App.UI.showToast(ok ? "已复制催办单（共 " + currentOpenForCopy.length + " 条）" : "复制失败", ok ? "success" : "warning");
      });
    });

    render();
    if (global.document && global.document.body) {
      global.document.body.classList.add("rd-lock-scroll");
      global.document.body.appendChild(overlay);
    }
  }

  function init() {
    restartPolling();
    if (global.document) {
      global.document.addEventListener("visibilitychange", function () {
        if (global.document.visibilityState === "visible") {
          var cfg = loadConfig();
          if (getEnabledSources(cfg).some(function (s) { return Boolean(s.gistIdOrUrl); })) {
            if (Date.now() - lastRefreshAttemptMs >= VISIBILITY_DEBOUNCE_MS) refreshAll({ silent: true });
          }
        }
      });
    }
    var cfg = loadConfig();
    if (cfg.autoOpenOnStart) global.setTimeout(openDashboardModal, 350);
  }

  App.RealtimeDashboard = {
    CFG_KEY: CFG_KEY,
    CACHE_KEY: CACHE_KEY,
    DEFAULT_SQUAD_SOURCES: DEFAULT_SQUAD_SOURCES,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    getEnabledSources: getEnabledSources,
    loadOverviewCache: loadOverviewCache,
    refreshAll: refreshAll,
    openSourceConfigModal: openSourceConfigModal,
    openDashboardModal: openDashboardModal,
    maskSensitiveText: maskSensitiveText,
    distributePercentages: distributePercentages,
    init: init
  };
  App.Modules = App.Modules || {};
  App.Modules["realtime-dashboard"] = App.RealtimeDashboard;
})(window);
