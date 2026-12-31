/**
 * 中队实时看板（高密度精密遥测 Bento 驾驶舱 · 只读试点版）。
 * - 100% 纯内联 SVG + CSS 实现全部图表（零第三方图表库）
 * - 宽屏 >=1024px 为 12 栅格 Bento 驾驶舱；手机端 <768px 单列流畅滑动
 * - 深岩蓝暗底精密仪表美学（同时完整兼容浅色模式）
 * - 严禁编造假数据：全部指标源自真实同步缓存 dashboardOverviewCache，样本不足显式标示「样本积累中」
 * - 严格只读：纯查看视图，保留无 Token 拉取与导出剔除凭据逻辑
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
    var squads = Object.create(null);
    var cachedSquads = raw.squads && typeof raw.squads === "object" ? raw.squads : {};
    Object.keys(cachedSquads).forEach(function (id) {
      var summary = normalizeCachedSummary(cachedSquads[id]);
      if (summary) squads[id] = summary;
    });
    return {
      updatedAt: Number(raw.updatedAt) || 0,
      squads: squads
    };
  }

  function normalizeCachedSummary(summary) {
    if (!summary || typeof summary !== "object" || Array.isArray(summary)) return null;
    var normalized = Object.assign({}, summary);
    ["allIssues", "openIssues", "activeSites", "serviceAreas", "stakeSamples"].forEach(function (key) {
      if (Array.isArray(normalized[key])) {
        normalized[key] = normalized[key].filter(function (row) {
          return row && typeof row === "object" && !Array.isArray(row);
        });
      } else {
        delete normalized[key];
      }
    });
    return normalized;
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
      statRuleSummary: (draft && draft.statRuleSummary) || (latestShift && latestShift.statRuleSummary) || "",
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
    // 计算每日待处理积压趋势（严格基于真实 createdAt / closedAt 自然日推算）
    var maxBacklog = 0;
    buckets.forEach(function (b) {
      var dayEndMs = toMs(b.date + "T23:59:59");
      var openOnDay = 0;
      (allIssues || []).forEach(function (it) {
        var cms = toMs(it.createdAt);
        if (cms <= 0 || cms > dayEndMs) return;
        if (it.closed) {
          var ems = toMs(it.closedAt || it.createdAt);
          if (ems > 0 && ems <= dayEndMs) return;
        }
        openOnDay += 1;
      });
      b.backlog = openOnDay;
      if (openOnDay > maxBacklog) maxBacklog = openOnDay;
    });
    if (maxBacklog > maxV) maxV = Math.ceil(maxBacklog * 1.1);
    var addPts = ptsFor("added");
    var clsPts = ptsFor("closed");
    var bklPts = ptsFor("backlog");
    var addD = smoothPath(addPts);
    var clsD = smoothPath(clsPts);
    var bklD = smoothPath(bklPts);
    if (addPts.length > 1) {
      svg.appendChild(svgEl("path", { d: addD + " L" + addPts[addPts.length - 1].x.toFixed(1) + "," + (PT + CH) + " L" + addPts[0].x.toFixed(1) + "," + (PT + CH) + " Z", fill: "url(#rdGradAdd)" }));
      svg.appendChild(svgEl("path", { d: clsD + " L" + clsPts[clsPts.length - 1].x.toFixed(1) + "," + (PT + CH) + " L" + clsPts[0].x.toFixed(1) + "," + (PT + CH) + " Z", fill: "url(#rdGradCls)" }));
    }
    var bklLine = svgEl("path", { d: bklD, fill: "none", stroke: "#A78BFA", "stroke-width": "1.6", "stroke-dasharray": "4 3", "stroke-linecap": "round", opacity: "0.85" });
    var addLine = svgEl("path", { d: addD, fill: "none", stroke: "#F59E0B", "stroke-width": "2.4", "stroke-linecap": "round" });
    var clsLine = svgEl("path", { d: clsD, fill: "none", stroke: "#38BDF8", "stroke-width": "2.4", "stroke-linecap": "round" });
    svg.appendChild(bklLine);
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
      tip.textContent = b.label + " · 新增 " + b.added + " / 办结 " + b.closed + " / 积压 " + (b.backlog || 0);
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
      { c: "#F59E0B", l: "每日新增" },
      { c: "#38BDF8", l: "每日办结" },
      { c: "#A78BFA", l: "待处理积压" }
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
    if (mode === "shift") {
      var hasCounts = Boolean(agg.hasShiftCounts) || ((agg.shiftCounts.morning || 0) + (agg.shiftCounts.mid || 0) + (agg.shiftCounts.night || 0)) > 0;
      foot.textContent = hasCounts
        ? ("口径：历史归档+在途累计（早 " + (agg.shiftCounts.morning || 0) + " / 中 " + (agg.shiftCounts.mid || 0) + " / 晚 " + (agg.shiftCounts.night || 0) + " 班）")
        : "口径：历史归档+在途累计（点右上角刷新可显示各班次计数）";
    } else {
      foot.textContent = "均值：" + Math.round(avg) + " km / 日（黄线为趋势）";
    }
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

  // ==================== V2.0 业务域聚合与钻取组件（零地图、纯真实数据） ====================

  var RISK_META = {
    high: { key: "high", label: "高风险", color: "#EF4444", pillCls: "is-risk-high", weight: 3 },
    medium: { key: "medium", label: "中风险", color: "#F97316", pillCls: "is-risk-med", weight: 2 },
    low: { key: "low", label: "低风险", color: "#EAB308", pillCls: "is-risk-low", weight: 1 },
    normal: { key: "normal", label: "正常", color: "#22C55E", pillCls: "is-risk-normal", weight: 0 }
  };

  var LIFECYCLE_STAGES = [
    { key: "discovered", label: "发现", color: "#38BDF8" },
    { key: "dispatched", label: "已派单", color: "#818CF8" },
    { key: "processing", label: "处理中", color: "#F59E0B" },
    { key: "review", label: "待复核", color: "#A78BFA" },
    { key: "closed", label: "已办结", color: "#22C55E" }
  ];

  function classifyIssueRisk(it) {
    if (!it || it.closed) return "normal";
    var txt = [it.title || "", it.note || "", it.status || ""].join(" ");
    if (it.overdue || it.daysPending >= 7 || /事故|塌方|滑坡|严重|中断|险情|隧道|停工整改|火灾|危化/.test(txt)) return "high";
    if (it.daysPending >= 3 || /爆胎|障碍物|占道|损坏|故障|积水|隐患|边坡|裂缝|护栏/.test(txt)) return "medium";
    return "low";
  }

  function mapIssueLifecycleStage(it) {
    if (!it) return "discovered";
    if (it.closed) return "closed";
    var st = String(it.status || "").trim();
    if (/复核|验收|待核/.test(st)) return "review";
    if (/处理中|跟进中|整改中|处置中|在办/.test(st)) return "processing";
    if (/派单|通知|已转|已报/.test(st)) return "dispatched";
    return "discovered";
  }

  function formatDateTimeShort(val) {
    var ms = toMs(val);
    if (!ms) return "—";
    var d = new Date(ms);
    return String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + " " +
      String(d.getHours()).padStart(2, "0") + ":" +
      String(d.getMinutes()).padStart(2, "0");
  }

  function extractRoadKey(item) {
    if (!item) return "";
    var explicit = String(item.roadName || item.section || item.direction || "").trim();
    var stakeKm = parseStakeKm((item.stake || "") + " " + (item.title || ""));
    if (stakeKm !== null) {
      return "K" + stakeKm + " 路段";
    }
    if (explicit) return explicit;
    return "未标注桩号";
  }

  function buildRoadSegments(agg) {
    var map = {};
    function ensure(name) {
      if (!map[name]) {
        map[name] = {
          name: name,
          total: 0,
          open: 0,
          closed: 0,
          overdue: 0,
          highRisk: 0,
          hasTunnelSite: false,
          hasFastlaneSite: false,
          siteCount: 0,
          latestEvent: "",
          latestMs: 0,
          items: [],
          sites: []
        };
      }
      return map[name];
    }

    (agg.allIssues || []).forEach(function (it) {
      if (!it) return;
      var rk = extractRoadKey(it);
      var seg = ensure(rk);
      seg.total += 1;
      seg.items.push(it);
      if (it.closed) seg.closed += 1;
      else seg.open += 1;
      if (it.overdue) seg.overdue += 1;
      if (classifyIssueRisk(it) === "high") seg.highRisk += 1;
      var ms = toMs(it.createdAt || it.closedAt);
      if (ms >= seg.latestMs) {
        seg.latestMs = ms;
        seg.latestEvent = it.title || "事件记录";
      }
    });

    (agg.activeSites || []).forEach(function (s) {
      if (!s) return;
      var rk = extractRoadKey(s);
      var seg = ensure(rk);
      seg.siteCount += 1;
      seg.sites.push(s);
      if (s.riskKey === "tunnel") seg.hasTunnelSite = true;
      if (s.riskKey === "fastlane") seg.hasFastlaneSite = true;
      if (!seg.latestEvent) seg.latestEvent = s.title || "在施施工";
    });

    var list = Object.keys(map).map(function (k) {
      var seg = map[k];
      if (seg.overdue > 0 || seg.highRisk > 0 || seg.open >= 2 || seg.hasTunnelSite) seg.riskLevel = "high";
      else if (seg.open === 1 || seg.hasFastlaneSite) seg.riskLevel = "medium";
      else if (seg.total > 0 || seg.siteCount > 0) seg.riskLevel = "low";
      else seg.riskLevel = "normal";
      seg.riskMeta = RISK_META[seg.riskLevel] || RISK_META.normal;
      return seg;
    });

    list.sort(function (a, b) {
      var dw = (b.riskMeta.weight || 0) - (a.riskMeta.weight || 0);
      if (dw !== 0) return dw;
      if (b.overdue !== a.overdue) return b.overdue - a.overdue;
      if (b.open !== a.open) return b.open - a.open;
      return b.total - a.total;
    });
    return list;
  }

  function computePeriodTrends(allIssues) {
    var now = Date.now();
    var d7 = now - 7 * 86400000;
    var d14 = now - 14 * 86400000;
    var curAdded = 0, prevAdded = 0, curClosed = 0, prevClosed = 0;
    (allIssues || []).forEach(function (it) {
      var cms = toMs(it.createdAt);
      if (cms >= d7 && cms <= now) curAdded += 1;
      else if (cms >= d14 && cms < d7) prevAdded += 1;
      if (it.closed) {
        var ems = toMs(it.closedAt || it.createdAt);
        if (ems >= d7 && ems <= now) curClosed += 1;
        else if (ems >= d14 && ems < d7) prevClosed += 1;
      }
    });
    var hasPrev = prevAdded > 0 || prevClosed > 0;
    return {
      hasPrev: hasPrev,
      addedDelta: hasPrev ? (curAdded - prevAdded) : null,
      closedDelta: hasPrev ? (curClosed - prevClosed) : null
    };
  }

  function createRingProgressSvg(pct, centerText, subText, strokeColor) {
    var p = Math.max(0, Math.min(100, Number(pct) || 0));
    var size = 96, r = 38, c = 2 * Math.PI * r;
    var wrap = document.createElement("div");
    wrap.className = "rd-ring-wrap";
    var svg = svgEl("svg", { width: String(size), height: String(size), viewBox: "0 0 " + size + " " + size });
    svg.appendChild(svgEl("circle", { cx: "48", cy: "48", r: String(r), fill: "none", stroke: "var(--rd-track, rgba(148,163,184,0.18))", "stroke-width": "8" }));
    svg.appendChild(svgEl("circle", {
      cx: "48", cy: "48", r: String(r), fill: "none", stroke: strokeColor || "#22C55E",
      "stroke-width": "8", "stroke-linecap": "round",
      "stroke-dasharray": ((p / 100) * c).toFixed(1) + " " + c.toFixed(1),
      transform: "rotate(-90 48 48)"
    }));
    var t1 = svgEl("text", { x: "48", y: "47", "text-anchor": "middle", fill: "var(--rd-text, #F8FAFC)", "font-size": "20", "font-weight": "800" });
    t1.textContent = centerText;
    svg.appendChild(t1);
    var t2 = svgEl("text", { x: "48", y: "62", "text-anchor": "middle", fill: "var(--rd-muted, #94A3B8)", "font-size": "10" });
    t2.textContent = subText;
    svg.appendChild(t2);
    wrap.appendChild(svg);
    return wrap;
  }

  function openDetailListModal(title, items, extraSites) {
    if (!App.UI || typeof App.UI.openModal !== "function") return;
    var body = document.createElement("div");
    body.className = "section-stack";
    body.style.gap = "8px";

    var list = Array.isArray(items) ? items : [];
    var sites = Array.isArray(extraSites) ? extraSites : [];
    if (list.length === 0 && sites.length === 0) {
      var empty = document.createElement("div");
      empty.className = "card-note";
      empty.style.cssText = "text-align:center;padding:18px 12px;";
      empty.textContent = "当前分类下暂无真实记录。";
      body.appendChild(empty);
    }

    list.forEach(function (it) {
      var rk = classifyIssueRisk(it);
      var rm = RISK_META[rk] || RISK_META.normal;
      var card = document.createElement("div");
      card.className = "card";
      card.style.cssText = "padding:10px 12px;gap:4px;";
      var head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
      var t = document.createElement("strong");
      t.style.fontSize = "13.5px";
      t.textContent = maskSensitiveText(it.title || "未命名事件", true);
      var bWrap = document.createElement("div");
      bWrap.style.cssText = "display:inline-flex;gap:5px;flex-wrap:wrap;";
      if (it.overdue) {
        var ob = document.createElement("span");
        ob.className = "badge badge-danger";
        ob.textContent = "超期 " + it.daysPending + "天";
        bWrap.appendChild(ob);
      }
      var rb = document.createElement("span");
      rb.className = "badge";
      rb.style.cssText = "border:1px solid " + rm.color + ";color:" + rm.color + ";";
      rb.textContent = rm.label;
      bWrap.appendChild(rb);
      head.appendChild(t);
      head.appendChild(bWrap);

      var meta = document.createElement("div");
      meta.className = "text-muted";
      meta.style.cssText = "font-size:12px;line-height:1.5;";
      meta.textContent = [
        it.stake ? ("桩号：" + it.stake) : "",
        it.direction || "",
        "状态：" + (it.status || "—"),
        "责任：" + (it.responsibleDept || "未分派"),
        "发现：" + formatDateTimeShort(it.createdAt)
      ].filter(Boolean).join(" · ");

      card.appendChild(head);
      card.appendChild(meta);
      if (it.note) {
        var nt = document.createElement("div");
        nt.className = "text-muted";
        nt.style.cssText = "font-size:12px;margin-top:2px;";
        nt.textContent = maskSensitiveText(it.note, true);
        card.appendChild(nt);
      }
      body.appendChild(card);
    });

    sites.forEach(function (s) {
      var sc = document.createElement("div");
      sc.className = "card";
      sc.style.cssText = "padding:10px 12px;";
      sc.textContent = "在施施工 · " + [s.stake, s.direction, s.title].filter(Boolean).join(" · ");
      body.appendChild(sc);
    });

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline btn-block";
    closeBtn.textContent = "关闭";
    var close = App.UI.openModal({ title: title, bodyEl: body, footerEl: closeBtn });
    closeBtn.addEventListener("click", close);
  }

  function exportDashboardCsv(squadName, roadSegments, agg) {
    try {
      var rows = [
        ["路段名称", "风险等级", "事件总数", "待处理", "超期", "高风险", "已办结", "在施施工", "最新事件"]
      ];
      (roadSegments || []).forEach(function (seg) {
        rows.push([
          seg.name, seg.riskMeta.label, seg.total, seg.open, seg.overdue, seg.highRisk, seg.closed, seg.siteCount,
          String(seg.latestEvent || "").replace(/"/g, '""')
        ]);
      });
      var csv = "\uFEFF" + rows.map(function (r) {
        return r.map(function (cell) { return '"' + String(cell == null ? "" : cell) + '"'; }).join(",");
      }).join("\r\n");
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      var url = global.URL && global.URL.createObjectURL ? global.URL.createObjectURL(blob) : "";
      if (url) {
        var a = document.createElement("a");
        a.href = url;
        a.download = (squadName || "三中队") + "_实时看板报表_" + formatDateKey(Date.now()) + ".csv";
        document.body.appendChild(a);
        a.click();
        if (a.parentNode) a.parentNode.removeChild(a);
        global.setTimeout(function () { global.URL.revokeObjectURL(url); }, 1000);
      }
      if (App.UI && App.UI.showToast) App.UI.showToast("已导出实时看板 CSV 报表（共 " + roadSegments.length + " 条路段）", "success");
    } catch (err) {
      if (App.UI && App.UI.showToast) App.UI.showToast("导出失败：" + ((err && err.message) || "浏览器不支持"), "error");
    }
  }

  function computeCockpitAnalyticsV2(agg, roadSegments) {
    var hasData = agg.totalCount > 0 || agg.activeSites.length > 0 || ((agg.shiftMileage.morning || 0) + (agg.shiftMileage.mid || 0) + (agg.shiftMileage.night || 0)) > 0;
    if (!hasData) {
      return { hasData: false, healthScore: 0, healthGrade: "", gradeKey: "empty", blocks: [] };
    }
    var closeRate = agg.totalCount > 0 ? Math.round((agg.closedCount / agg.totalCount) * 100) : 100;
    var over7 = agg.openIssues.filter(function (it) { return it.daysPending >= 7; }).length;
    var mid37 = agg.openIssues.filter(function (it) { return it.daysPending >= 3 && it.daysPending < 7; }).length;
    var highRiskSites = agg.activeSites.filter(function (s) { return s.riskKey === "tunnel" || s.riskKey === "fastlane"; });
    var score = 100;
    if (agg.totalCount > 0) score -= Math.round(Math.max(0, (85 - closeRate) * 0.35));
    score -= Math.min(25, over7 * 5 + mid37 * 2);
    score -= Math.min(12, highRiskSites.length * 3);
    score = Math.max(35, Math.min(100, score));
    var grade = score >= 88 ? "优秀" : (score >= 72 ? "稳健" : "需重点关注");
    var gradeKey = score >= 88 ? "good" : (score >= 72 ? "mid" : "warn");

    var blocks = [];
    // 【高风险预警】
    var topRiskSeg = (roadSegments || []).find(function (s) { return s.riskLevel === "high"; });
    if (topRiskSeg) {
      blocks.push({
        tag: "【高风险预警】",
        tone: "danger",
        text: topRiskSeg.name + " 当前存在 " + topRiskSeg.highRisk + " 起高风险事件、" + topRiskSeg.open + " 起待处理" +
          (topRiskSeg.hasTunnelSite ? "（含涉隧道施工）" : "") + "，需要重点关注。"
      });
    } else if (highRiskSites.length > 0) {
      blocks.push({
        tag: "【高风险预警】",
        tone: "danger",
        text: "当前有 " + highRiskSites.length + " 处涉隧道/超车道高风险占道施工，请重点关注现场围蔽与缓冲区规范。"
      });
    } else {
      blocks.push({
        tag: "【高风险预警】",
        tone: "good",
        text: "当前暂无集中高风险事件路段，继续保持常态化巡查防控。"
      });
    }

    // 【超期督办】
    var deptOverdue = {};
    agg.openIssues.filter(function (it) { return it.overdue; }).forEach(function (it) {
      var dDef = DEPT_DEFS.find(function (x) { return x.key === it.deptKey; });
      var label = dDef ? dDef.label : "未分派";
      deptOverdue[label] = (deptOverdue[label] || 0) + 1;
    });
    var topOdDept = "", topOdCnt = 0;
    Object.keys(deptOverdue).forEach(function (k) { if (deptOverdue[k] > topOdCnt) { topOdCnt = deptOverdue[k]; topOdDept = k; } });
    if (topOdCnt > 0) {
      blocks.push({
        tag: "【超期督办】",
        tone: "warning",
        text: "「" + topOdDept + "」存在 " + topOdCnt + " 起超期事件（全队共超期 " + agg.overdueCount + " 起），建议及时跟进督办。"
      });
    } else {
      blocks.push({
        tag: "【超期督办】",
        tone: "good",
        text: "当前无超期未办结事件，各责任单位流转时效正常。"
      });
    }

    // 【管理建议】
    var oldest = agg.openIssues.slice().sort(function (a, b) { return b.daysPending - a.daysPending; })[0];
    var trendInfo = computePeriodTrends(agg.allIssues);
    var advParts = [];
    if (oldest && oldest.daysPending > 0) {
      advParts.push("最长未处理事件为「" + (oldest.title || "未命名") + "」（已滞留 " + oldest.daysPending + " 天）");
    }
    if (trendInfo.hasPrev && trendInfo.addedDelta !== null) {
      advParts.push("近 7 天新增较上一周期 " + (trendInfo.addedDelta >= 0 ? "+" : "") + trendInfo.addedDelta + " 条");
    }
    if (topRiskSeg) advParts.push("建议优先安排 " + topRiskSeg.name + " 巡查与隐患复核");
    else advParts.push("建议保持重点桥隧路段巡查密度与服务区打卡");
    blocks.push({ tag: "【管理建议】", tone: "info", text: advParts.join("；") + "。" });

    return { hasData: true, healthScore: score, healthGrade: grade, gradeKey: gradeKey, blocks: blocks };
  }

  function openDashboardModal() {
    var existing = global.document.getElementById("rd-cockpit-overlay");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var activeSquadFilter = "all";
    var deptScope = "all"; // "all" | "open"
    var activeDeptHover = "";
    var trendWindow = 14;
    var mileageMode = "shift"; // "shift" | "daily"
    var taskWindow = "all"; // "all" | "7" | "30"
    var roadRiskFilter = "all"; // "all" | "high" | "medium" | "low" | "normal"
    var roadSearch = "";
    var rankSortKey = "total"; // "total" | "overdue" | "highRisk"
    var showAllAlerts = false;
    var errExpanded = false;

    var overlay = document.createElement("div");
    overlay.id = "rd-cockpit-overlay";
    overlay.className = "rd-cockpit-overlay";
    var fixedHeader = document.createElement("div");
    fixedHeader.className = "rd-cockpit-fixed-header";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "rd-icon-btn";
    closeBtn.title = "关闭看板";
    closeBtn.setAttribute("aria-label", "关闭看板");
    closeBtn.appendChild(createIconSvg("close"));
    closeBtn.addEventListener("click", closeCockpit);
    fixedHeader.appendChild(closeBtn);
    overlay.appendChild(fixedHeader);
    var renderError = document.createElement("div");
    renderError.className = "rd-warn-banner";
    renderError.setAttribute("role", "alert");
    renderError.style.display = "none";
    var renderErrorText = document.createElement("span");
    renderErrorText.textContent = "看板内容加载失败。";
    var retryRender = document.createElement("button");
    retryRender.type = "button";
    retryRender.className = "btn btn-sm btn-outline";
    retryRender.textContent = "重试";
    retryRender.addEventListener("click", render);
    renderError.append(renderErrorText, retryRender);
    overlay.appendChild(renderError);
    var scroller = document.createElement("div");
    scroller.className = "rd-cockpit-scroll";
    overlay.appendChild(scroller);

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
      var hasShiftCounts = false;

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
        if (Array.isArray(s.stakeSamples) && s.stakeSamples.length > 0) {
          stakeSamples = stakeSamples.concat(s.stakeSamples);
        } else {
          // 兼容旧版缓存：实时从已缓存的 allIssues / activeSites / topHotspot 回填桩号密度样本
          (Array.isArray(s.allIssues) ? s.allIssues : (Array.isArray(s.openIssues) ? s.openIssues : [])).forEach(function (it) {
            if (!it) return;
            var ikm = parseStakeKm((it.stake || "") + " " + (it.title || ""));
            if (ikm !== null) stakeSamples.push({ km: ikm, cat: it.responsibleDept || "事件" });
          });
          (Array.isArray(s.activeSites) ? s.activeSites : []).forEach(function (cs) {
            if (!cs) return;
            var ckm = parseStakeKm(cs.stake);
            if (ckm !== null) stakeSamples.push({ km: ckm, cat: "施工" });
          });
          if (stakeSamples.length === 0 && s.topHotspot) {
            var hkm = parseStakeKm(s.topHotspot);
            if (hkm !== null) stakeSamples.push({ km: hkm, cat: "热点" });
          }
        }
        overdueCount += Number(s.overdueCount) || 0;
        if (s.shiftMileage) {
          shiftMileage.morning += Number(s.shiftMileage.morning) || 0;
          shiftMileage.mid += Number(s.shiftMileage.mid) || 0;
          shiftMileage.night += Number(s.shiftMileage.night) || 0;
        }
        if (s.shiftCounts && typeof s.shiftCounts === "object") {
          hasShiftCounts = true;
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
        shiftMileage: shiftMileage, shiftCounts: shiftCounts, hasShiftCounts: hasShiftCounts, dailyMileage: dailyMileage,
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
        if (over7 > 0) directives.push("重点关注「" + topDept + "」及超 7 天滞留项（" + over7 + " 条）。");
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
      try {
        var next = document.createDocumentFragment();
        buildContent(next);
        scroller.replaceChildren(next);
        renderError.style.display = "none";
      } catch (error) {
        console.error("[realtime-dashboard] 看板渲染失败", error);
        renderError.style.display = "";
      }
    }

    function buildContent(next) {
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

      var closeRate = safePct(agg.closedCount, agg.totalCount);
      var assignedCnt = agg.allIssues.filter(function (it) { return it.deptKey !== "unassigned"; }).length;
      var assignRate = agg.totalCount > 0 ? safePct(assignedCnt, agg.totalCount) : 0;
      var onTimeRate = agg.openIssues.length > 0 ? safePct(agg.openIssues.length - agg.overdueCount, agg.openIssues.length) : (agg.totalCount > 0 ? 100 : 0);
      var roadSegments = buildRoadSegments(agg);
      var normalSegCount = roadSegments.filter(function (s) { return s.riskLevel === "normal"; }).length;
      var roadNormalRate = roadSegments.length > 0 ? safePct(normalSegCount, roadSegments.length) : null;
      var trends = computePeriodTrends(agg.allIssues);

      // ===== Hero 渐变弧形头图（V2.0 标题 + 刷新周期配置 + 三环仪表） =====
      var hero = document.createElement("header");
      hero.className = "rd-hero";
      var heroInner = document.createElement("div");
      heroInner.className = "rd-hero-inner";

      var topTools = document.createElement("div");
      topTools.className = "rd-hero-tools";

      var pollSel = document.createElement("select");
      pollSel.className = "rd-poll-select";
      pollSel.title = "自动刷新间隔";
      pollSel.setAttribute("aria-label", "自动刷新间隔");
      [
        { v: 0, l: "手动刷新" },
        { v: 5, l: "5分钟刷新" },
        { v: 10, l: "10分钟刷新" }
      ].forEach(function (optCfg) {
        var op = document.createElement("option");
        op.value = String(optCfg.v);
        op.textContent = optCfg.l;
        pollSel.appendChild(op);
      });
      pollSel.value = String(cfg.pollMinutes || 0);
      pollSel.addEventListener("change", function () {
        var nextCfg = loadConfig();
        nextCfg.pollMinutes = Number(pollSel.value) || 0;
        saveConfig(nextCfg);
        restartPolling();
        if (App.UI && App.UI.showToast) {
          App.UI.showToast(nextCfg.pollMinutes > 0 ? ("已开启每 " + nextCfg.pollMinutes + " 分钟自动刷新") : "已切换为手动刷新", "info");
        }
      });
      topTools.appendChild(pollSel);

      var refreshBtn = document.createElement("button");
      refreshBtn.type = "button"; refreshBtn.className = "rd-icon-btn" + (isRefreshing ? " is-spin" : "");
      refreshBtn.title = "立即刷新数据"; refreshBtn.setAttribute("aria-label", "立即刷新数据");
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
      topTools.appendChild(refreshBtn); topTools.appendChild(cfgBtn);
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
      hTitle.textContent = isSingle ? (focus.squadName + "路政实时看板 V2.0") : (activeSquadFilter === "all" ? "多中队路政实时看板 V2.0" : (focus.squadName + "路政实时看板 V2.0"));
      heroLeft.appendChild(hTitle);

      var fresh = getFreshnessMeta(focus.syncedAt);
      var pills = document.createElement("div");
      pills.className = "rd-hero-pills";
      var roPill = document.createElement("span");
      roPill.className = "rd-glass-pill"; roPill.textContent = "只读驾驶舱 · 无地图";
      var syncPill = document.createElement("span");
      syncPill.className = "rd-glass-pill";
      var dot = document.createElement("span");
      dot.className = "rd-fresh-dot " + fresh.dot;
      syncPill.appendChild(dot); syncPill.appendChild(document.createTextNode("最后更新：" + fresh.label));
      pills.appendChild(roPill); pills.appendChild(syncPill);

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
      subLine.textContent = [focus.team || "暂无班组", focus.shiftName || "暂无班次", totalShiftKm > 0 ? ("累计巡查 " + totalShiftKm + " km") : "里程暂无"].join(" · ");
      heroLeft.appendChild(subLine);

      heroMain.appendChild(heroLeft);
      heroMain.appendChild(createTripleGaugeSvg(closeRate, assignRate, onTimeRate));
      heroInner.appendChild(heroMain);
      hero.appendChild(heroInner);

      var curveSvg = svgEl("svg", { class: "rd-hero-curve", viewBox: "0 0 390 36", preserveAspectRatio: "none" });
      curveSvg.appendChild(svgEl("path", { d: "M0,0 Q195,44 390,0 L390,36 L0,36 Z", fill: "var(--rd-canvas)" }));
      hero.appendChild(curveSvg);
      next.appendChild(hero);

      // ===== 12 栅格 Bento 主体容器（V2.0 全部 11 模块 + 闭环漏斗） =====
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

      // ===== 模块 1：顶部核心 5 指标卡 =====
      var kpiStrip = document.createElement("div");
      kpiStrip.className = "rd-kpi5-grid rd-bento-full rd-anim-in";
      [
        {
          label: "路段总数", val: roadSegments.length, suffix: "", cls: "is-blue",
          sub: "按桩号归口去重",
          onClick: function () { openDetailListModal("路段汇总（" + roadSegments.length + " 段）", agg.allIssues, agg.activeSites); }
        },
        {
          label: "待处理事件", val: agg.openIssues.length, suffix: "", cls: "is-amber",
          sub: trends.hasPrev && trends.addedDelta !== null ? ("近7日新增 " + (trends.addedDelta >= 0 ? "+" : "") + trends.addedDelta) : "含处理中/待复核",
          onClick: function () { openDetailListModal("待处理事件（" + agg.openIssues.length + " 条）", agg.openIssues, []); }
        },
        {
          label: "超期事件", val: agg.overdueCount, suffix: "", cls: "is-red",
          sub: "待处理子集(不重复计)",
          onClick: function () {
            var od = agg.openIssues.filter(function (it) { return it.overdue; });
            openDetailListModal("超期事件（" + od.length + " 条）", od, []);
          }
        },
        {
          label: "已办结事件", val: agg.closedCount, suffix: "", cls: "is-green",
          sub: trends.hasPrev && trends.closedDelta !== null ? ("近7日办结 " + (trends.closedDelta >= 0 ? "+" : "") + trends.closedDelta) : "按办结时间统计",
          onClick: function () {
            var cl = agg.allIssues.filter(function (it) { return it.closed; });
            openDetailListModal("已办结事件（" + cl.length + " 条）", cl, []);
          }
        },
        {
          label: "路段正常率", val: roadNormalRate === null ? -1 : roadNormalRate, suffix: "%", cls: "is-cyan",
          sub: roadSegments.length > 0 ? ("正常 " + normalSegCount + " / " + roadSegments.length) : "暂无路段数据",
          onClick: function () { roadRiskFilter = "normal"; render(); }
        }
      ].forEach(function (k) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "rd-kpi5-card " + k.cls;
        var lb = document.createElement("span"); lb.className = "rd-kpi5-label"; lb.textContent = k.label;
        var vl = document.createElement("span"); vl.className = "rd-kpi5-val " + k.cls;
        if (k.val < 0) vl.textContent = "—";
        else animateCountUp(vl, k.val, k.suffix, 650);
        var sb = document.createElement("span"); sb.className = "rd-kpi5-sub"; sb.textContent = k.sub;
        btn.appendChild(lb); btn.appendChild(vl); btn.appendChild(sb);
        btn.addEventListener("click", k.onClick);
        kpiStrip.appendChild(btn);
      });
      content.appendChild(kpiStrip);

      // ===== 模块 1.5：只读「车辆巡查路段」（KPI 下方、事件业务闭环进度上方，无地图、零操作按钮） =====
      var patrolCard = document.createElement("section");
      patrolCard.className = "rd-card rd-bento-full rd-anim-in rd-patrol-rail-card";
      var prHead = document.createElement("div"); prHead.className = "rd-card-head";
      var prTw = document.createElement("div"); prTw.className = "rd-card-title-wrap";
      prTw.appendChild(createIconSvg("pulse"));
      var prTitle = document.createElement("span"); prTitle.className = "rd-card-title"; prTitle.textContent = "车辆巡查路段";
      prTw.appendChild(prTitle);
      var prSub = document.createElement("span"); prSub.className = "rd-radar-tip"; prSub.textContent = "按打卡节点更新 · 无地图";
      prTw.appendChild(prSub);

      var prToggle = document.createElement("div");
      prToggle.className = "comp-mode-switch rd-patrol-scope-switch";
      var scopeVal = (render._patrolScope === "all") ? "all" : "squad_3";
      [{ k: "squad_3", l: "三中队" }, { k: "all", l: "全部中队" }].forEach(function (sc) {
        var sb = document.createElement("button");
        sb.type = "button";
        sb.className = "comp-mode-btn" + (scopeVal === sc.k ? " is-active" : "");
        sb.style.cssText = "min-height:26px;padding:2px 8px;font-size:11.5px;";
        sb.textContent = sc.l;
        sb.addEventListener("click", function () {
          render._patrolScope = sc.k;
          render();
        });
        prToggle.appendChild(sb);
      });
      prHead.appendChild(prTw);
      prHead.appendChild(prToggle);
      patrolCard.appendChild(prHead);

      if (focus.lastError) {
        var localHint = document.createElement("div");
        localHint.className = "rd-radar-tip";
        localHint.textContent = "当前显示本机最近状态";
        patrolCard.appendChild(localHint);
      }

      var localLive = (App.CustomDB && typeof App.CustomDB.getSquadLiveStatus === "function")
        ? App.CustomDB.getSquadLiveStatus()
        : null;
      var slotDefs = scopeVal === "all"
        ? [
            { squadId: "squad_1", label: "一中队" },
            { squadId: "squad_2", label: "二中队" },
            { squadId: "squad_3", label: "三中队" }
          ]
        : [{ squadId: "squad_3", label: "三中队" }];

      var nowForFresh = Date.now();
      slotDefs.forEach(function (sd) {
        var slotWrap = document.createElement("div");
        slotWrap.className = "rd-patrol-slot";
        var stObj = (localLive && (localLive.squadId === sd.squadId || (sd.squadId === "squad_3" && !localLive.squadId)))
          ? localLive
          : null;
        if (!stObj) {
          var emptyLine = document.createElement("div");
          emptyLine.className = "rd-patrol-empty";
          emptyLine.textContent = sd.label + "：暂无本班上报";
          slotWrap.appendChild(emptyLine);
          patrolCard.appendChild(slotWrap);
          return;
        }
        var tsMs = stObj.updatedAt ? Date.parse(stObj.updatedAt) : 0;
        var minAgo = tsMs > 0 ? Math.max(0, Math.floor((nowForFresh - tsMs) / 60000)) : 999;
        var freshCls = minAgo <= 15 ? "is-fresh" : (minAgo <= 30 ? "is-warm" : "is-stale");
        var freshLabel = tsMs <= 0 ? "时间未知" : (minAgo > 30 ? ("超时 " + minAgo + " 分钟") : (minAgo + " 分钟前"));

        var sumRow = document.createElement("div");
        sumRow.className = "rd-patrol-summary-row";
        var dotF = document.createElement("span");
        dotF.className = "rd-fresh-dot " + freshCls;
        var mainTxt = document.createElement("strong");
        mainTxt.style.fontSize = "12.5px";
        var lastNm = stObj.lastNodeName || stObj.nodeName || "—";
        var nextNm = stObj.nextNodeName || "";
        var dirShort = String(stObj.direction || "").replace(/方向$/, "");
        var legMain = stObj.state === "checking"
          ? ("停留检查：" + lastNm + (dirShort ? ("（" + dirShort + "）") : ""))
          : stObj.state === "standby"
            ? ("归队待命：" + lastNm)
            : (nextNm ? (lastNm + " → " + nextNm + (dirShort ? ("（" + dirShort + "）") : "")) : (lastNm + "（接近本趟终点）"));
        mainTxt.textContent = sd.label + " · " + legMain;
        var timeEl = document.createElement("span");
        timeEl.className = "rd-radar-tip";
        timeEl.textContent = freshLabel;
        sumRow.appendChild(dotF);
        sumRow.appendChild(mainTxt);
        sumRow.appendChild(timeEl);
        slotWrap.appendChild(sumRow);

        var nodes = Array.isArray(stObj.nodesSummary) ? stObj.nodesSummary : [];
        if (nodes.length === 0) {
          var fallbackLine = document.createElement("div");
          fallbackLine.className = "rd-patrol-empty";
          fallbackLine.textContent = stObj.legLabel || (lastNm + (nextNm ? (" → " + nextNm) : ""));
          slotWrap.appendChild(fallbackLine);
        } else {
          var track = document.createElement("div");
          track.className = "patrol-dot-track";
          var roDetail = document.createElement("div");
          var lastDoneIdx = -1;
          for (var li = nodes.length - 1; li >= 0; li--) {
            if (nodes[li].state === "done" || nodes[li].state === "checking") { lastDoneIdx = li; break; }
          }
          var nextPendIdx = nodes.findIndex(function (n, ni) { return ni > lastDoneIdx && n.state === "pending"; });

          nodes.forEach(function (nd, ni) {
            if (ni > 0) {
              var lnk = document.createElement("span");
              var isCurLeg = (ni - 1 === lastDoneIdx && ni === nextPendIdx);
              lnk.className = "patrol-dot-link" + (isCurLeg ? " rd-dot-link-active" : "");
              lnk.setAttribute("aria-hidden", "true");
              track.appendChild(lnk);
            }
            var dBtn = document.createElement("button");
            dBtn.type = "button";
            var kd = nd.kind || "station";
            var kdCls = kd !== "station" ? (" is-ev-" + kd) : "";
            var stCls = nd.state === "checking" ? " is-checking" : (nd.state === "skipped" ? " is-skipped" : (nd.state === "pending" ? " is-pending" : ""));
            dBtn.className = "patrol-dot-btn" + kdCls + stCls + (nd.isUturn ? " is-uturn" : "");
            var stZh = nd.state === "done" ? "已通过" : (nd.state === "checking" ? "检查中" : (nd.state === "skipped" ? "已跳过" : "待通过"));
            var labelShow = nd.label || nd.name || "";
            dBtn.setAttribute("aria-label", (nd.order ? ("（" + nd.order + "）") : "") + labelShow + " " + (nd.dir || "") + " " + (nd.timeLabel || "") + " " + stZh);
            var dc = document.createElement("span"); dc.className = "patrol-dot-circle";
            var dl = document.createElement("span"); dl.className = "patrol-dot-lbl"; dl.textContent = nd.short || nd.name.slice(0, 1);
            dBtn.appendChild(dc); dBtn.appendChild(dl);
            dBtn.addEventListener("click", function () {
              var key = sd.squadId + ":" + ni;
              if (roDetail.getAttribute("data-key") === key) {
                roDetail.textContent = "";
                roDetail.setAttribute("data-key", "");
                return;
              }
              roDetail.setAttribute("data-key", key);
              roDetail.textContent = "";
              var line = document.createElement("div");
              line.className = "patrol-dot-detail";
              line.textContent = (nd.order ? ("（" + nd.order + "）") : "") + nd.name + " · " + (nd.dir || "") + (nd.timeLabel ? (" · " + nd.timeLabel) : "") + " · " + stZh;
              roDetail.appendChild(line);
            });
            track.appendChild(dBtn);
          });
          slotWrap.appendChild(track);
          slotWrap.appendChild(roDetail);
        }
        patrolCard.appendChild(slotWrap);
      });
      content.appendChild(patrolCard);

      // ===== 事件业务闭环：发现 → 已派单 → 处理中 → 待复核 → 已办结 =====
      var lcCard = document.createElement("section");
      lcCard.className = "rd-card rd-bento-full rd-anim-in";
      var lcHead = document.createElement("div"); lcHead.className = "rd-card-head";
      var lcTw = document.createElement("div"); lcTw.className = "rd-card-title-wrap";
      lcTw.appendChild(createIconSvg("pulse"));
      var lcTitle = document.createElement("span"); lcTitle.className = "rd-card-title"; lcTitle.textContent = "事件业务闭环进度";
      lcTw.appendChild(lcTitle);
      var lcNote = document.createElement("span"); lcNote.className = "rd-radar-tip"; lcNote.textContent = "兼容现有状态字段映射，点击查看明细";
      lcHead.appendChild(lcTw); lcHead.appendChild(lcNote); lcCard.appendChild(lcHead);

      var stageBuckets = { discovered: [], dispatched: [], processing: [], review: [], closed: [] };
      agg.allIssues.forEach(function (it) {
        var sk = mapIssueLifecycleStage(it);
        if (stageBuckets[sk]) stageBuckets[sk].push(it);
      });
      var lcRow = document.createElement("div");
      lcRow.className = "rd-lifecycle-row";
      LIFECYCLE_STAGES.forEach(function (st, idx) {
        var sItems = stageBuckets[st.key] || [];
        var sBtn = document.createElement("button");
        sBtn.type = "button";
        sBtn.className = "rd-lifecycle-step";
        var sDot = document.createElement("span"); sDot.className = "rd-lc-dot"; sDot.style.background = st.color;
        var sName = document.createElement("span"); sName.className = "rd-lc-label"; sName.textContent = st.label;
        var sCnt = document.createElement("strong"); sCnt.className = "rd-lc-val"; sCnt.style.color = st.color; sCnt.textContent = String(sItems.length);
        sBtn.appendChild(sDot); sBtn.appendChild(sName); sBtn.appendChild(sCnt);
        sBtn.addEventListener("click", function () {
          openDetailListModal("闭环阶段 · " + st.label + "（" + sItems.length + " 条）", sItems, []);
        });
        lcRow.appendChild(sBtn);
        if (idx < LIFECYCLE_STAGES.length - 1) {
          var arr = document.createElement("span"); arr.className = "rd-lc-arrow"; arr.textContent = "›";
          lcRow.appendChild(arr);
        }
      });
      lcCard.appendChild(lcRow);
      content.appendChild(lcCard);

      // ===== Row 3：左 8 列（事件趋势 + 路段健康分布 + 养护任务完成率） | 右 4 列（最新预警面板） =====
      var mainCol = document.createElement("div");
      mainCol.className = "rd-bento-8 rd-v2-stack";

      // 模块 2：事件趋势分析
      var trendEl = createTrendChart(agg.allIssues, trendWindow, function (w) { trendWindow = w; render(); });
      trendEl.classList.remove("rd-bento-trend");
      mainCol.appendChild(trendEl);

      // 嵌套双列：模块 3（路段健康分布） + 模块 5（养护任务完成率）
      var subGrid2 = document.createElement("div");
      subGrid2.className = "rd-v2-subgrid2";

      // 模块 3：路段健康分布
      var healthCard = document.createElement("section");
      healthCard.className = "rd-card rd-anim-in";
      var hHead = document.createElement("div"); hHead.className = "rd-card-head";
      var hTw = document.createElement("div"); hTw.className = "rd-card-title-wrap";
      hTw.appendChild(createIconSvg("shield"));
      var hTitle2 = document.createElement("span"); hTitle2.className = "rd-card-title"; hTitle2.textContent = "路段健康分布";
      hTw.appendChild(hTitle2); hHead.appendChild(hTw); healthCard.appendChild(hHead);
      var riskCounts = { normal: 0, low: 0, medium: 0, high: 0 };
      roadSegments.forEach(function (seg) { riskCounts[seg.riskLevel] = (riskCounts[seg.riskLevel] || 0) + 1; });
      var hKeys = ["normal", "low", "medium", "high"];
      var hPcts = distributePercentages(hKeys.map(function (k) { return riskCounts[k]; }));
      var hSegs = hKeys.map(function (k, idx) {
        return { key: k, label: RISK_META[k].label, color: RISK_META[k].color, count: riskCounts[k], pct: hPcts[idx] };
      });
      var hBody = document.createElement("div"); hBody.className = "rd-donut-layout";
      hBody.appendChild(createDonutSvg(hSegs.filter(function (x) { return x.count > 0; }), roadSegments.length, roadRiskFilter === "all" ? "" : roadRiskFilter, function (k) {
        roadRiskFilter = roadRiskFilter === k ? "all" : k; render();
      }));
      var hLeg = document.createElement("div"); hLeg.className = "rd-dept-legend";
      hSegs.forEach(function (x) {
        var r = document.createElement("button"); r.type = "button";
        r.className = "rd-dept-row" + (roadRiskFilter !== "all" && roadRiskFilter !== x.key ? " is-dim" : "");
        var pl = document.createElement("span"); pl.className = "rd-risk-dot-lbl";
        var dt = document.createElement("span"); dt.className = "rd-dept-dot"; dt.style.background = x.color;
        pl.appendChild(dt); pl.appendChild(document.createTextNode(x.label));
        var ct = document.createElement("span"); ct.className = "rd-dept-pct"; ct.textContent = x.count + " 段";
        var pv = document.createElement("span"); pv.className = "rd-radar-tip"; pv.textContent = x.pct + "%";
        r.appendChild(pl); r.appendChild(ct); r.appendChild(pv);
        r.addEventListener("click", function () { roadRiskFilter = roadRiskFilter === x.key ? "all" : x.key; render(); });
        hLeg.appendChild(r);
      });
      hBody.appendChild(hLeg); healthCard.appendChild(hBody); subGrid2.appendChild(healthCard);

      // 模块 5：养护任务完成率（复用真实养护类事件 + 在施施工口径，绝不虚构）
      var taskCard = document.createElement("section");
      taskCard.className = "rd-card rd-anim-in";
      var tHead = document.createElement("div"); tHead.className = "rd-card-head";
      var tTw = document.createElement("div"); tTw.className = "rd-card-title-wrap";
      tTw.appendChild(createIconSvg("pie"));
      var tTitle = document.createElement("span"); tTitle.className = "rd-card-title"; tTitle.textContent = "养护任务完成率";
      tTw.appendChild(tTitle);
      var tSw = document.createElement("div"); tSw.className = "rd-mini-switch";
      [{ k: "all", l: "全部" }, { k: "7", l: "7日" }, { k: "30", l: "30日" }].forEach(function (twOpt) {
        var tb = document.createElement("button"); tb.type = "button";
        tb.className = "rd-mini-switch-btn" + (taskWindow === twOpt.k ? " is-active" : "");
        tb.textContent = twOpt.l;
        tb.addEventListener("click", function () { taskWindow = twOpt.k; render(); });
        tSw.appendChild(tb);
      });
      tHead.appendChild(tTw); tHead.appendChild(tSw); taskCard.appendChild(tHead);

      var taskCutoff = taskWindow === "all" ? 0 : (Date.now() - Number(taskWindow) * 86400000);
      var maintIssues = agg.allIssues.filter(function (it) {
        if (it.deptKey !== "maintenance") return false;
        if (taskCutoff > 0 && toMs(it.createdAt) < taskCutoff) return false;
        return true;
      });
      var mDone = maintIssues.filter(function (it) { return it.closed; }).length;
      var mDoing = maintIssues.filter(function (it) { return !it.closed && mapIssueLifecycleStage(it) !== "discovered"; }).length;
      var mTodo = maintIssues.filter(function (it) { return !it.closed && mapIssueLifecycleStage(it) === "discovered"; }).length;
      var mTotal = maintIssues.length;
      var mRate = mTotal > 0 ? safePct(mDone, mTotal) : 0;

      var tBody = document.createElement("div"); tBody.className = "rd-donut-layout";
      tBody.appendChild(createRingProgressSvg(mRate, mTotal > 0 ? (mRate + "%") : "—", "完成率", "#22C55E"));
      var tStats = document.createElement("div"); tStats.className = "rd-task-stats";
      [
        { l: "计划任务", v: mTotal, c: "#38BDF8" },
        { l: "已完成", v: mDone, c: "#22C55E" },
        { l: "进行中", v: mDoing, c: "#F59E0B" },
        { l: "未开始", v: mTodo, c: "#94A3B8" }
      ].forEach(function (st) {
        var r = document.createElement("div"); r.className = "rd-task-row";
        var lb = document.createElement("span"); lb.textContent = st.l;
        var vl = document.createElement("strong"); vl.style.color = st.c; vl.textContent = String(st.v);
        r.appendChild(lb); r.appendChild(vl); tStats.appendChild(r);
      });
      tBody.appendChild(tStats);
      taskCard.appendChild(tBody);
      var tNote = document.createElement("div"); tNote.className = "rd-radar-tip"; tNote.style.textAlign = "left";
      tNote.textContent = "口径：按真实「养护」责任部门事件统计（无独立养护计划表时不虚构）";
      taskCard.appendChild(tNote);
      subGrid2.appendChild(taskCard);
      mainCol.appendChild(subGrid2);
      content.appendChild(mainCol);

      // ===== 模块 4：右侧独立「最新预警」面板 =====
      var alertCard = document.createElement("section");
      alertCard.className = "rd-card rd-bento-4 rd-alert-panel rd-anim-in";
      var alHead = document.createElement("div"); alHead.className = "rd-card-head";
      var alTw = document.createElement("div"); alTw.className = "rd-card-title-wrap";
      alTw.appendChild(createIconSvg("shield"));
      var alTitle = document.createElement("span"); alTitle.className = "rd-card-title"; alTitle.textContent = "最新预警";
      alTw.appendChild(alTitle);
      var alBadge = document.createElement("span"); alBadge.className = "rd-sample-badge";
      var alertItems = agg.openIssues.slice().sort(function (a, b) {
        var rw = (RISK_META[classifyIssueRisk(b)].weight || 0) - (RISK_META[classifyIssueRisk(a)].weight || 0);
        if (rw !== 0) return rw;
        if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
        return toMs(b.createdAt) - toMs(a.createdAt);
      });
      alBadge.textContent = alertItems.length + " 条";
      alHead.appendChild(alTw); alHead.appendChild(alBadge); alertCard.appendChild(alHead);

      var alList = document.createElement("div"); alList.className = "rd-alert-list";
      var visibleAlerts = showAllAlerts ? alertItems : alertItems.slice(0, 6);
      if (visibleAlerts.length === 0) {
        var alEmpty = document.createElement("div"); alEmpty.className = "rd-empty-inline";
        alEmpty.textContent = "当前暂无未办结预警事件";
        alList.appendChild(alEmpty);
      } else {
        visibleAlerts.forEach(function (it) {
          var rk = classifyIssueRisk(it);
          var rm = RISK_META[rk] || RISK_META.low;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "rd-alert-item " + rm.pillCls + (it.overdue ? " is-overdue" : "");
          var top = document.createElement("div"); top.className = "rd-alert-top";
          var tag = document.createElement("span"); tag.className = "rd-alert-tag"; tag.style.background = rm.color;
          tag.textContent = rm.label;
          top.appendChild(tag);
          if (it.overdue) {
            var od = document.createElement("span"); od.className = "rd-alert-od"; od.textContent = "超期 " + it.daysPending + "天";
            top.appendChild(od);
          }
          var tm = document.createElement("span"); tm.className = "rd-alert-time"; tm.textContent = formatDateTimeShort(it.createdAt);
          top.appendChild(tm);
          var nm = document.createElement("div"); nm.className = "rd-alert-title"; nm.textContent = maskSensitiveText(it.title, true);
          var mt = document.createElement("div"); mt.className = "rd-alert-meta";
          mt.textContent = [extractRoadKey(it), it.stake || "", it.status || "跟进中"].filter(Boolean).join(" · ");
          btn.appendChild(top); btn.appendChild(nm); btn.appendChild(mt);
          btn.addEventListener("click", function () { openDetailListModal("预警详情", [it], []); });
          alList.appendChild(btn);
        });
      }
      alertCard.appendChild(alList);
      if (alertItems.length > 6) {
        var alMore = document.createElement("button"); alMore.type = "button";
        alMore.className = "rd-link-btn";
        alMore.textContent = showAllAlerts ? "收起预警 ▲" : ("查看全部预警（" + alertItems.length + "）▾");
        alMore.addEventListener("click", function () { showAllAlerts = !showAllAlerts; render(); });
        alertCard.appendChild(alMore);
      }
      content.appendChild(alertCard);

      // ===== Row 4：模块 6（路段风险等级分布） | 模块 7（三班巡查统计） | 责任部门占比 =====
      var riskBarCard = document.createElement("section");
      riskBarCard.className = "rd-card rd-bento-4 rd-anim-in";
      var rbHead = document.createElement("div"); rbHead.className = "rd-card-title-wrap"; rbHead.style.marginBottom = "12px";
      rbHead.appendChild(createIconSvg("shield"));
      var rbTitle = document.createElement("span"); rbTitle.className = "rd-card-title"; rbTitle.textContent = "路段风险等级分布";
      rbHead.appendChild(rbTitle); riskBarCard.appendChild(rbHead);
      ["high", "medium", "low", "normal"].forEach(function (k) {
        var meta = RISK_META[k];
        var cnt = riskCounts[k] || 0;
        var pct = roadSegments.length > 0 ? safePct(cnt, roadSegments.length) : 0;
        var row = document.createElement("button"); row.type = "button";
        row.className = "rd-risk-row rd-risk-click-row" + (roadRiskFilter === k ? " is-selected" : "");
        var rl = document.createElement("span"); rl.className = "rd-risk-label"; rl.textContent = meta.label;
        var rt = document.createElement("span"); rt.className = "rd-thin-track";
        var rf = document.createElement("span"); rf.className = "rd-thin-fill"; rf.style.width = pct + "%"; rf.style.background = meta.color;
        rt.appendChild(rf);
        var rp = document.createElement("span"); rp.className = "rd-risk-pct"; rp.textContent = cnt + " (" + pct + "%)";
        row.appendChild(rl); row.appendChild(rt); row.appendChild(rp);
        row.addEventListener("click", function () { roadRiskFilter = roadRiskFilter === k ? "all" : k; render(); });
        riskBarCard.appendChild(row);
      });
      content.appendChild(riskBarCard);

      // 模块 7：三班巡查统计（保留真实里程 + 诚实标注无计划里程）
      var comboCard = createMileageComboCard(agg, mileageMode, function (m) { mileageMode = m; render(); });
      comboCard.classList.add("rd-bento-4");
      var planNote = document.createElement("div"); planNote.className = "rd-radar-tip"; planNote.style.textAlign = "left";
      planNote.textContent = "计划巡查里程：未配置（实际累计 " + totalShiftKm + " km，完成率 —）";
      comboCard.appendChild(planNote);
      content.appendChild(comboCard);

      // 责任部门占比 Donut（保留原有优势）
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
      deptBody.appendChild(createDonutSvg(deptRows, deptPool.length, activeDeptHover, function (k) { activeDeptHover = k; render(); }));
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

      // ===== Row 5：模块 8（重点路段实时监控表格 · 替代地图） | 模块 9（风险事件排行榜） =====
      var tableCard = document.createElement("section");
      tableCard.className = "rd-card rd-bento-7 rd-anim-in";
      var tbHead = document.createElement("div"); tbHead.className = "rd-card-head"; tbHead.style.flexWrap = "wrap";
      var tbTw = document.createElement("div"); tbTw.className = "rd-card-title-wrap";
      tbTw.appendChild(createIconSvg("pulse"));
      var tbTitle = document.createElement("span"); tbTitle.className = "rd-card-title"; tbTitle.textContent = "重点路段实时监控";
      tbTw.appendChild(tbTitle);
      var tbOps = document.createElement("div"); tbOps.className = "rd-table-tools";
      var sIn = document.createElement("input"); sIn.type = "search"; sIn.className = "rd-search-input";
      sIn.placeholder = "搜索路段…"; sIn.value = roadSearch;
      var roadSearchComposing = false;
      function applyRoadSearch() {
        var nextSearch = sIn.value.trim();
        if (nextSearch === roadSearch) return;
        roadSearch = nextSearch;
        renderRoadResults();
      }
      sIn.addEventListener("compositionstart", function () { roadSearchComposing = true; });
      sIn.addEventListener("compositionend", function () {
        roadSearchComposing = false;
        applyRoadSearch();
      });
      sIn.addEventListener("input", function (event) {
        if (!roadSearchComposing && !event.isComposing) applyRoadSearch();
      });
      var rSel = document.createElement("select"); rSel.className = "rd-poll-select";
      [{ k: "all", l: "全部等级" }, { k: "high", l: "高风险" }, { k: "medium", l: "中风险" }, { k: "low", l: "低风险" }, { k: "normal", l: "正常" }].forEach(function (o) {
        var op = document.createElement("option"); op.value = o.k; op.textContent = o.l; rSel.appendChild(op);
      });
      rSel.value = roadRiskFilter;
      rSel.addEventListener("change", function () { roadRiskFilter = rSel.value; render(); });
      tbOps.appendChild(sIn); tbOps.appendChild(rSel);
      tbHead.appendChild(tbTw); tbHead.appendChild(tbOps); tableCard.appendChild(tbHead);

      var tbWrap = document.createElement("div"); tbWrap.className = "rd-table-wrap";
      var tbl = document.createElement("table"); tbl.className = "rd-road-table";
      var thead = document.createElement("thead");
      var hTr = document.createElement("tr");
      ["路段名称", "风险等级", "待处理", "超期", "最新事件"].forEach(function (colName) {
        var th = document.createElement("th"); th.textContent = colName; hTr.appendChild(th);
      });
      thead.appendChild(hTr); tbl.appendChild(thead);
      var tbody = document.createElement("tbody");
      function renderRoadResults() {
        var keyword = roadSearch.toLowerCase();
        var filteredSegs = roadSegments.filter(function (seg) {
          return (roadRiskFilter === "all" || seg.riskLevel === roadRiskFilter) &&
            (!keyword || seg.name.toLowerCase().indexOf(keyword) !== -1);
        });
        tbody.textContent = "";
        if (filteredSegs.length === 0) {
          var eTr = document.createElement("tr");
          var eTd = document.createElement("td"); eTd.colSpan = 5; eTd.className = "rd-table-empty";
          eTd.textContent = roadSegments.length === 0 ? "暂无同步路段数据" : "没有匹配筛选条件的路段";
          eTr.appendChild(eTd); tbody.appendChild(eTr);
        } else {
          filteredSegs.slice(0, 12).forEach(function (seg) {
            var tr = document.createElement("tr");
            tr.className = "rd-road-tr";
            var tdN = document.createElement("td"); tdN.textContent = seg.name;
            var tdR = document.createElement("td");
            var rPill = document.createElement("span"); rPill.className = "rd-risk-pill " + seg.riskMeta.pillCls;
            rPill.textContent = seg.riskMeta.label; tdR.appendChild(rPill);
            var tdO = document.createElement("td"); tdO.textContent = String(seg.open);
            var tdOd = document.createElement("td"); tdOd.textContent = String(seg.overdue);
            if (seg.overdue > 0) tdOd.className = "is-overdue-cell";
            var tdL = document.createElement("td"); tdL.className = "rd-latest-cell";
            tdL.textContent = maskSensitiveText(seg.latestEvent || "—", true);
            tr.appendChild(tdN); tr.appendChild(tdR); tr.appendChild(tdO); tr.appendChild(tdOd); tr.appendChild(tdL);
            tr.addEventListener("click", function () {
              openDetailListModal(seg.name + " · 明细（事件 " + seg.total + " / 施工 " + seg.siteCount + "）", seg.items, seg.sites);
            });
            tbody.appendChild(tr);
          });
        }
      }
      renderRoadResults();
      tbl.appendChild(tbody); tbWrap.appendChild(tbl); tableCard.appendChild(tbWrap);
      content.appendChild(tableCard);

      // 模块 9：风险事件排行榜
      var rankCard = document.createElement("section");
      rankCard.className = "rd-card rd-bento-5 rd-anim-in";
      var rkH = document.createElement("div"); rkH.className = "rd-card-head";
      var rkTw = document.createElement("div"); rkTw.className = "rd-card-title-wrap";
      rkTw.appendChild(createIconSvg("spark"));
      var rkT = document.createElement("span"); rkT.className = "rd-card-title"; rkT.textContent = "风险事件排行榜";
      rkTw.appendChild(rkT);
      var rkSw = document.createElement("div"); rkSw.className = "rd-mini-switch";
      [{ k: "total", l: "总数" }, { k: "overdue", l: "超期" }, { k: "highRisk", l: "高风险" }].forEach(function (opt) {
        var b = document.createElement("button"); b.type = "button";
        b.className = "rd-mini-switch-btn" + (rankSortKey === opt.k ? " is-active" : "");
        b.textContent = opt.l;
        b.addEventListener("click", function () { rankSortKey = opt.k; render(); });
        rkSw.appendChild(b);
      });
      rkH.appendChild(rkTw); rkH.appendChild(rkSw); rankCard.appendChild(rkH);
      var ranked = roadSegments.slice().sort(function (a, b) { return (b[rankSortKey] || 0) - (a[rankSortKey] || 0) || b.total - a.total; }).slice(0, 6);
      if (ranked.length === 0) {
        var rEmpty = document.createElement("div"); rEmpty.className = "rd-empty-inline"; rEmpty.textContent = "暂无排行数据"; rankCard.appendChild(rEmpty);
      } else {
        var maxRk = Math.max(1, ranked[0][rankSortKey] || 1);
        ranked.forEach(function (seg, idx) {
          var rr = document.createElement("div"); rr.className = "rd-rank-item";
          var no = document.createElement("span"); no.className = "rd-rank-no" + (idx < 3 ? " is-top" : ""); no.textContent = String(idx + 1);
          var info = document.createElement("div"); info.className = "rd-rank-info";
          var nm = document.createElement("div"); nm.className = "rd-rank-name";
          nm.textContent = seg.name + " · 总" + seg.total + " / 待" + seg.open + " / 超" + seg.overdue + " / 高" + seg.highRisk;
          var bar = document.createElement("div"); bar.className = "rd-thin-track";
          var fill = document.createElement("span"); fill.className = "rd-thin-fill";
          fill.style.width = Math.max(6, Math.round(((seg[rankSortKey] || 0) / maxRk) * 100)) + "%";
          fill.style.background = rankSortKey === "overdue" ? "#EF4444" : (rankSortKey === "highRisk" ? "#F97316" : "#38BDF8");
          bar.appendChild(fill); info.appendChild(nm); info.appendChild(bar);
          var valEl = document.createElement("strong"); valEl.className = "rd-rank-val"; valEl.textContent = String(seg[rankSortKey] || 0);
          rr.appendChild(no); rr.appendChild(info); rr.appendChild(valEl);
          rankCard.appendChild(rr);
        });
      }
      content.appendChild(rankCard);

      // ===== Row 6：模块 11（智能分析引擎 V2.0） =====
      var aiCard = document.createElement("section");
      aiCard.className = "rd-card rd-bento-full rd-anim-in";
      var aiHead = document.createElement("div"); aiHead.className = "rd-card-head"; aiHead.style.marginBottom = "10px";
      var aiTw = document.createElement("div"); aiTw.className = "rd-card-title-wrap"; aiTw.appendChild(createIconSvg("spark"));
      var aiTitle = document.createElement("span"); aiTitle.className = "rd-card-title"; aiTitle.textContent = "智能分析引擎";
      aiTw.appendChild(aiTitle);
      var aiRep = computeCockpitAnalyticsV2(agg, roadSegments);
      var aiBadge = document.createElement("span");
      aiBadge.className = "rd-ai-score-badge " + (aiRep.hasData ? ("is-" + aiRep.gradeKey) : "is-empty");
      aiBadge.textContent = aiRep.hasData ? ("健康度 " + aiRep.healthScore + "分 · " + aiRep.healthGrade) : "待同步";
      aiHead.appendChild(aiTw); aiHead.appendChild(aiBadge); aiCard.appendChild(aiHead);
      if (!aiRep.hasData) {
        var aiE = document.createElement("div"); aiE.className = "rd-empty-inline";
        aiE.textContent = "同步数据不足，暂不生成分析结论。请在数据源同步后查看高风险预警、超期督办与管理建议。";
        aiCard.appendChild(aiE);
      } else {
        var bGrid = document.createElement("div"); bGrid.className = "rd-ai-v2-grid";
        aiRep.blocks.forEach(function (blk) {
          var box = document.createElement("div"); box.className = "rd-ai-v2-box is-" + blk.tone;
          var tg = document.createElement("div"); tg.className = "rd-ai-v2-tag"; tg.textContent = blk.tag;
          var tx = document.createElement("div"); tx.className = "rd-ai-v2-text"; tx.textContent = blk.text;
          box.appendChild(tg); box.appendChild(tx); bGrid.appendChild(box);
        });
        aiCard.appendChild(bGrid);
      }
      content.appendChild(aiCard);

      // ===== Row 7：模块 10（待办事项与快捷操作） =====
      var qCard = document.createElement("section");
      qCard.className = "rd-card rd-bento-full rd-anim-in";
      var qHead = document.createElement("div"); qHead.className = "rd-card-title-wrap"; qHead.style.marginBottom = "10px";
      qHead.appendChild(createIconSvg("pie"));
      var qTitle = document.createElement("span"); qTitle.className = "rd-card-title"; qTitle.textContent = "待办事项与快捷操作";
      qHead.appendChild(qTitle); qCard.appendChild(qHead);
      var qBar = document.createElement("div"); qBar.className = "rd-quick-bar";
      [
        {
          label: "待处理工单 (" + agg.openIssues.length + ")", cls: "is-blue",
          fn: function () { openDetailListModal("待处理工单（" + agg.openIssues.length + " 条）", agg.openIssues, []); }
        },
        {
          label: "超期工单 (" + agg.overdueCount + ")", cls: "is-red",
          fn: function () {
            var od = agg.openIssues.filter(function (it) { return it.overdue; });
            openDetailListModal("超期工单（" + od.length + " 条）", od, []);
          }
        },
        {
          label: "新增养护任务", cls: "is-outline",
          fn: function () {
            closeCockpit();
            if (App && typeof App.switchTab === "function") App.switchTab("issues");
            if (App.UI && App.UI.showToast) App.UI.showToast("已切换至「事件跟踪」工作台，可新增养护/事件记录", "info");
          }
        },
        {
          label: "巡查记录", cls: "is-outline",
          fn: function () {
            closeCockpit();
            if (App && typeof App.switchTab === "function") App.switchTab("shift-stats");
          }
        },
        {
          label: "数据报表导出 (CSV)", cls: "is-green",
          fn: function () { exportDashboardCsv(focus.squadName, roadSegments, agg); }
        }
      ].forEach(function (act) {
        var b = document.createElement("button"); b.type = "button";
        b.className = "rd-quick-btn " + act.cls;
        b.textContent = act.label;
        b.addEventListener("click", act.fn);
        qBar.appendChild(b);
      });
      qCard.appendChild(qBar);
      content.appendChild(qCard);

      // 错峰入场延迟（60ms 间隔）
      var animCards = content.querySelectorAll ? content.querySelectorAll(".rd-anim-in") : [];
      for (var ai = 0; ai < animCards.length; ai++) {
        if (animCards[ai] && animCards[ai].style) {
          animCards[ai].style.animationDelay = (ai * 60) + "ms";
        }
      }
      next.appendChild(content);
    }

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
