/**
 * 中队实时看板（渐变蓝政企驾驶舱 · 只读试点版）。
 * - 默认仅启用三中队试点，底层按 squadSources 多中队扩展架构实现
 * - 独立配置 luzheng_realtime_dashboard_cfg_v1 与只读缓存 dashboardOverviewCache
 * - 100% 纯内联 SVG + CSS 实现全部图表（零第三方图表库），蓝白/深色双主题适配
 * - 严格只读：不提供写 Token、不写入/覆盖单中队业务数据、无任何写操作按钮
 * - 严禁硬编码演示假数据：全部指标源自真实同步缓存，空态/分母为 0 安全降级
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
    { key: "maintenance", label: "养护", color: "#2563EB", pillCls: "is-maint" },
    { key: "me", label: "机电", color: "#0EA5E9", pillCls: "is-me" },
    { key: "contractor", label: "施工", color: "#F59E0B", pillCls: "is-contr" },
    { key: "other", label: "其他", color: "#8B5CF6", pillCls: "is-other" },
    { key: "unassigned", label: "未分派", color: "#94A3B8", pillCls: "is-none" }
  ];

  var pollTimer = null;
  var isRefreshing = false;
  var lastRefreshAttemptMs = 0;

  // ==================== 通用安全工具 ====================

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    return el;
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

  /**
   * 计算各分项整数百分比（采用最大余数法，确保分母 > 0 时各行加总恒为 100%）。
   */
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
      if (remain > 0 && x.cnt > 0) {
        raw[x.i].base += 1;
        remain -= 1;
      }
    });
    return raw.map(function (x) { return x.base; });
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
    var rawList = Array.isArray(raw.squadSources) && raw.squadSources.length > 0
      ? raw.squadSources
      : DEFAULT_SQUAD_SOURCES;
    var byId = {};
    rawList.forEach(function (item) {
      if (item && item.id) byId[String(item.id)] = item;
    });
    var merged = DEFAULT_SQUAD_SOURCES.map(function (def) {
      return normalizeSourceItem(byId[def.id], def);
    });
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

  // ==================== 业务口径与脱敏 ====================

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
    if (diffMin < 60) return diffMin + "分钟前同步";
    var h = Math.floor(diffMin / 60);
    if (h < 24) return h + "小时前同步";
    return Math.floor(h / 24) + "天前同步";
  }

  function getFreshnessMeta(tsMs) {
    if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) {
      return { dot: "is-none", label: "待同步" };
    }
    var diffMin = Math.max(0, Math.floor((Date.now() - tsMs) / 60000));
    if (diffMin <= 15) return { dot: "is-fresh", label: formatRelativeMinutes(tsMs) };
    if (diffMin > 30) return { dot: "is-stale", label: "可能弱网/待同步" };
    return { dot: "is-mid", label: formatRelativeMinutes(tsMs) };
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

  function isIssueClosed(issue) {
    var st = String((issue && issue.status) || "");
    return st === "已闭环" || st === "已完结" || st === "已完成" || st === "已关闭";
  }

  function isIssueOverdue(issue) {
    if (!issue || isIssueClosed(issue)) return false;
    var days = calcDaysSince(issue.createdAt || issue.updatedAt || issue.date);
    if (days >= 7) return true;
    var remind = issue.remindAt || issue.deadline || issue.dueDate;
    if (remind) {
      var rts = Date.parse(String(remind));
      if (Number.isFinite(rts) && rts < Date.now()) return true;
    }
    return false;
  }

  function classifyDept(issue) {
    var rawDept = String((issue && (issue.responsibleDept || issue.department)) || "").trim();
    var text = [rawDept, issue && issue.note || "", issue && issue.title || ""].join(" ");
    if (/养护|日养|专养|路基|路面/.test(text)) return "maintenance";
    if (/机电|监控|通信|照明|情报板/.test(text)) return "me";
    if (/施工|项目部|中交|中铁|交工|单位/.test(text)) return "contractor";
    if (rawDept) return "other";
    return "unassigned";
  }

  /**
   * 施工风险互斥归类（优先级：涉隧道 > 超车道 > 常规），确保 3 类占比加总恒为 100%。
   */
  function classifySiteRisk(site) {
    var txt = [
      site && site.title || "",
      site && site.lanes || "",
      site && site.schedule || "",
      site && site.note || "",
      site && site.workType || ""
    ].join(" ");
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
    var recheckCount = Array.isArray(it.progressLogs) ? it.progressLogs.length : (Number(it.recheckCount) || 0);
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
      daysPending: days,
      recheckCount: recheckCount,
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

    // 三班巡查里程汇总（真实归档 + 当前在途草稿）
    var shiftMileage = { morning: 0, mid: 0, night: 0 };
    hist.forEach(function (h) {
      if (!h) return;
      var bk = normalizeShiftBucket(h.shiftKey, h.shiftName || h.shift);
      var dist = Number(h.totalDistance) || Number((h.stats23 && h.stats23["巡查里程（公里）"])) || 0;
      if (bk && dist > 0) shiftMileage[bk] += Math.round(dist);
    });
    if (draft) {
      var dbk = normalizeShiftBucket(draft.shiftKey, draft.shiftName || draft.shift);
      if (dbk && kmVal && kmVal > 0) shiftMileage[dbk] += Math.round(kmVal);
    }

    // 占道在施施工
    var sitesRaw = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var activeSites = sitesRaw.filter(function (s) {
      if (!s) return false;
      var nonLane = /不占道|移动作业|红线外/.test(String(s.workCategory || s.lanes || ""));
      if (nonLane || s.isNonLane || s.category === "不占道备查") return false;
      return s.status !== "已结束" && s.exitStatus !== "已撤场";
    }).map(function (s) {
      var riskKey = classifySiteRisk(s);
      var flags = [];
      if (/隧道/.test([s.title, s.lanes, s.note].join(" "))) flags.push({ label: "涉隧道", tone: "info" });
      if (/超车道|第一车道|一车道|1车道/.test([s.title, s.lanes, s.note].join(" "))) flags.push({ label: "超车道", tone: "info" });
      if (/夜间|2[0-3]:|0[0-5]:|晚班|通宵/.test([s.schedule, s.note].join(" "))) flags.push({ label: "夜间", tone: "warning" });
      if (/停工整改|停工/.test([s.status, s.rectifyStatus, s.note].join(" "))) flags.push({ label: "停工整改", tone: "danger" });
      return {
        id: s.id || "",
        stake: String(s.stake || "").trim(),
        direction: String(s.direction || "").trim(),
        title: String(s.title || s.content || "涉路施工").trim(),
        lanes: String(s.lanes || "").trim(),
        schedule: String(s.schedule || "").trim(),
        status: String(s.status || "").trim(),
        riskKey: riskKey,
        lastCheckShiftDate: String(s.lastCheckShiftDate || "").trim(),
        flags: flags
      };
    }).sort(function (a, b) {
      return parseStakeSortVal(a.stake) - parseStakeSortVal(b.stake);
    });

    // 全量事件（用于计算闭环率、已闭环、待闭环、逾期、部门占比、滞留账龄）
    var issuesRaw = Array.isArray(data.issues) ? data.issues : [];
    var allIssues = issuesRaw.filter(Boolean).map(normalizeIssueItem);
    var closedIssues = allIssues.filter(function (it) { return it.closed; });
    var openIssues = allIssues.filter(function (it) { return !it.closed; }).sort(function (a, b) {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return b.daysPending - a.daysPending;
    });
    var overdueCount = openIssues.filter(function (it) { return it.overdue; }).length;

    // 1km 热点桩号聚合（事件 + 障碍物日志）
    var hotspotMap = {};
    var addHotspot = function (rawStake) {
      var m = String(rawStake || "").match(/K(\d+)/i);
      if (m) {
        var k = "K" + m[1];
        hotspotMap[k] = (hotspotMap[k] || 0) + 1;
      }
    };
    issuesRaw.forEach(function (it) { if (it) addHotspot((it.stake || "") + " " + (it.title || "") + " " + (it.description || "")); });
    var obsLogs = (p.dutyExtras && Array.isArray(p.dutyExtras.obstacleLogs)) ? p.dutyExtras.obstacleLogs : [];
    obsLogs.forEach(function (o) { if (o) addHotspot((o.stake || "") + " " + (o.text || "") + " " + (o.location || "")); });
    var topHotspot = "";
    var topHotCnt = 0;
    Object.keys(hotspotMap).forEach(function (k) {
      if (hotspotMap[k] > topHotCnt) {
        topHotCnt = hotspotMap[k];
        topHotspot = k;
      }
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
      dutyStatus: draftWrap ? String(draftWrap.dutyStatus || "") : "",
      team: team,
      shiftName: shiftName,
      shiftDate: targetDate,
      vehicle: vehicle,
      totalKm: kmVal,
      shiftMileage: shiftMileage,
      activeSites: activeSites,
      allIssues: allIssues,
      closedCount: closedIssues.length,
      openIssues: openIssues,
      overdueCount: overdueCount,
      serviceAreas: saStatusList,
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
        }).then(function (rawText) {
          return JSON.parse(rawText);
        });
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
      return fetchSourcePayload(src).then(function (payload) {
        return { source: src, payload: payload };
      });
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
              squadId: src.id, squadName: src.name, syncedAt: 0, fetchedAt: 0,
              lastError: reason, activeSites: [], allIssues: [], closedCount: 0,
              openIssues: [], overdueCount: 0, serviceAreas: [],
              shiftMileage: { morning: 0, mid: 0, night: 0 }, topHotspot: ""
            };
          }
        }
      });
      if (okCount > 0) cache.updatedAt = now;
      saveOverviewCache(cache);
      isRefreshing = false;

      if (!opts.silent && App.UI && typeof App.UI.showToast === "function") {
        if (errors.length === 0) {
          App.UI.showToast("已刷新实时看板（" + okCount + " 个中队）", "success");
        } else {
          App.UI.showToast("本次拉取失败（沿用上次缓存）", "warning");
        }
      }
      return { ok: okCount > 0, okCount: okCount, errors: errors, cache: cache };
    });
  }

  function restartPolling() {
    if (pollTimer) {
      global.clearInterval(pollTimer);
      pollTimer = null;
    }
    var cfg = loadConfig();
    if (!cfg.pollMinutes || VALID_POLL_MINUTES.indexOf(cfg.pollMinutes) === -1) return;
    pollTimer = global.setInterval(function () {
      if (global.document && global.document.visibilityState === "hidden") return;
      refreshAll({ silent: true });
    }, cfg.pollMinutes * 60 * 1000);
  }

  // ==================== 纯内联 SVG 图表组件 ====================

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
      svg.appendChild(svgEl("line", { x1: "12", y1: "8", x2: "12", y2: "12" }));
      svg.appendChild(svgEl("line", { x1: "12", y1: "16", x2: "12.01", y2: "16" }));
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
    }
    return svg;
  }

  /**
   * 顶部 Hero 右侧圆形进度环仪表（纯 SVG）。
   */
  function createHeroGaugeSvg(pct) {
    var safe = Math.max(0, Math.min(100, Number(pct) || 0));
    var r = 42;
    var c = 2 * Math.PI * r;
    var offset = c * (1 - safe / 100);
    var wrap = document.createElement("div");
    wrap.className = "rd-hero-gauge";
    var svg = svgEl("svg", { width: "100", height: "100", viewBox: "0 0 100 100" });
    svg.appendChild(svgEl("circle", { cx: "50", cy: "50", r: r, fill: "none", stroke: "rgba(255,255,255,0.22)", "stroke-width": "8" }));
    if (safe > 0) {
      svg.appendChild(svgEl("circle", {
        cx: "50", cy: "50", r: r, fill: "none", stroke: "#FFFFFF", "stroke-width": "8",
        "stroke-linecap": "round",
        "stroke-dasharray": c.toFixed(2),
        "stroke-dashoffset": offset.toFixed(2),
        transform: "rotate(-90 50 50)"
      }));
    }
    wrap.appendChild(svg);
    var center = document.createElement("div");
    center.className = "rd-hero-gauge-center";
    var num = document.createElement("div");
    num.className = "rd-hero-gauge-num";
    num.textContent = safe + "%";
    var lbl = document.createElement("div");
    lbl.className = "rd-hero-gauge-lbl";
    lbl.textContent = "闭环率";
    center.appendChild(num);
    center.appendChild(lbl);
    wrap.appendChild(center);
    return wrap;
  }

  /**
   * 责任部门占比 Donut 圆环图（分段间留 2px 白缝，无数据时渲染灰色空环）。
   */
  function createDonutSvg(segments, totalCount, onSelectDept) {
    var r = 36;
    var c = 2 * Math.PI * r;
    var wrap = document.createElement("div");
    wrap.className = "rd-donut-wrap";
    var svg = svgEl("svg", { width: "104", height: "104", viewBox: "0 0 104 104" });
    if (totalCount <= 0 || segments.length === 0) {
      svg.appendChild(svgEl("circle", { cx: "52", cy: "52", r: r, fill: "none", stroke: "var(--rd-track, #E2E8F0)", "stroke-width": "14" }));
    } else {
      var gap = segments.length > 1 ? 2.4 : 0;
      var cursor = 0;
      segments.forEach(function (seg) {
        var frac = seg.count / totalCount;
        var arcLen = Math.max(0, c * frac - gap);
        var circle = svgEl("circle", {
          cx: "52", cy: "52", r: r, fill: "none",
          stroke: seg.color, "stroke-width": "14",
          "stroke-dasharray": arcLen.toFixed(2) + " " + (c - arcLen).toFixed(2),
          "stroke-dashoffset": (-cursor).toFixed(2),
          transform: "rotate(-90 52 52)",
          style: "cursor:pointer;"
        });
        circle.addEventListener("click", function () {
          if (typeof onSelectDept === "function") onSelectDept(seg.key);
        });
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

  // ==================== 数据源配置弹窗（无写 Token） ====================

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
      left.appendChild(cb);
      left.appendChild(nameSpan);
      head.appendChild(left);
      head.appendChild(App.UI.createBadge("只读", "info"));
      card.appendChild(head);

      var typeSel = document.createElement("select");
      typeSel.className = "form-control";
      [
        { v: "gist", l: "GitHub Gist（填 ID 或 Raw URL）" },
        { v: "raw", l: "Raw URL（直连 JSON 地址）" },
        { v: "rest", l: "通用只读 REST 接口" }
      ].forEach(function (o) {
        var opt = document.createElement("option");
        opt.value = o.v;
        opt.textContent = o.l;
        typeSel.appendChild(opt);
      });
      typeSel.value = src.sourceType;

      var addrIn = document.createElement("input");
      addrIn.type = "text";
      addrIn.className = "form-control";
      addrIn.placeholder = "填 Gist ID 或 https://gist.githubusercontent.com/...";
      addrIn.value = src.gistIdOrUrl;
      addrIn.addEventListener("input", function () { src.gistIdOrUrl = addrIn.value.trim(); });

      var keyIn = document.createElement("input");
      keyIn.type = "password";
      keyIn.className = "form-control";
      keyIn.autocomplete = "off";
      keyIn.placeholder = "选填：仅通用 REST 接口使用的只读密钥";
      keyIn.value = src.readKey;
      keyIn.addEventListener("input", function () { src.readKey = keyIn.value.trim(); });
      var keyGroup = App.UI.createFormGroup("只读 readKey（选填，绝不随备份导出）", keyIn);
      keyGroup.style.display = src.sourceType === "rest" ? "" : "none";

      typeSel.addEventListener("change", function () {
        src.sourceType = normalizeSourceType(typeSel.value);
        keyGroup.style.display = src.sourceType === "rest" ? "" : "none";
      });

      card.appendChild(App.UI.createFormGroup("数据源类型", typeSel));
      card.appendChild(App.UI.createFormGroup("Gist ID / 只读 URL", addrIn));
      card.appendChild(keyGroup);
      body.appendChild(card);
    });

    var optCard = document.createElement("div");
    optCard.className = "card";
    optCard.style.padding = "10px 12px";

    var pollSel = document.createElement("select");
    pollSel.className = "form-control";
    [
      { v: 0, l: "手动刷新 + 切回前台自动刷新（推荐·防限流）" },
      { v: 5, l: "低频自动刷新：每 5 分钟" },
      { v: 10, l: "低频自动刷新：每 10 分钟" }
    ].forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = String(o.v);
      opt.textContent = o.l;
      pollSel.appendChild(opt);
    });
    pollSel.value = String(cfg.pollMinutes);
    optCard.appendChild(App.UI.createFormGroup("刷新频率", pollSel));

    var autoStartRow = document.createElement("label");
    autoStartRow.className = "inline-check-row";
    autoStartRow.style.marginTop = "6px";
    var autoStartCb = document.createElement("input");
    autoStartCb.type = "checkbox";
    autoStartCb.className = "routine-checkbox";
    autoStartCb.style.marginTop = "0";
    autoStartCb.checked = cfg.autoOpenOnStart;
    var autoStartTxt = document.createElement("span");
    autoStartTxt.textContent = "启动时默认打开实时看板（领导端一键直达）";
    autoStartRow.appendChild(autoStartCb);
    autoStartRow.appendChild(autoStartTxt);
    optCard.appendChild(autoStartRow);
    body.appendChild(optCard);

    var footer = document.createDocumentFragment();
    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存只读配置";
    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    var close = App.UI.openModal({
      title: "实时看板 · 多中队只读数据源",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      saveConfig({
        squadSources: draftSources,
        autoOpenOnStart: Boolean(autoStartCb.checked),
        pollMinutes: Number(pollSel.value)
      });
      close();
      App.UI.showToast("已保存实时看板只读配置", "success");
      if (typeof onSaved === "function") onSaved();
    });
  }

  // ==================== 全屏渐变蓝政企驾驶舱（只读） ====================

  function openDashboardModal() {
    var existing = global.document.getElementById("rd-cockpit-overlay");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var activeSquadFilter = "all";
    var deptScope = "all"; // "all"（在管全部） | "open"（仅未闭环）
    var detailTab = "urge"; // "urge" | "sites"
    var issueFilter = "open"; // "open" | "closed" | "overdue"
    var deptFilter = "all"; // "all" | "maintenance" | "me" | "contractor" | "other" | "unassigned"
    var agingFilter = "all"; // "all" | "d3" | "d7" | "over7"
    var maskOn = true;

    var overlay = document.createElement("div");
    overlay.id = "rd-cockpit-overlay";
    overlay.className = "rd-cockpit-overlay";

    var scroller = document.createElement("div");
    scroller.className = "rd-cockpit-scroll";
    overlay.appendChild(scroller);

    // 底部固定悬浮主操作栏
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

    var detailAnchor = null;
    var currentOpenForCopy = [];
    var currentSquadLabel = "三中队";

    function closeCockpit() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (global.document && global.document.body) {
        global.document.body.classList.remove("rd-lock-scroll");
      }
    }

    function scrollToDetail() {
      if (detailAnchor && typeof detailAnchor.scrollIntoView === "function") {
        detailAnchor.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }

    function aggregateSummaries(targetList) {
      var allIssues = [];
      var openIssues = [];
      var activeSites = [];
      var saList = [];
      var shiftMileage = { morning: 0, mid: 0, night: 0 };
      var closedCount = 0;
      var overdueCount = 0;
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
        overdueCount += Number(s.overdueCount) || 0;
        if (s.shiftMileage) {
          shiftMileage.morning += Number(s.shiftMileage.morning) || 0;
          shiftMileage.mid += Number(s.shiftMileage.mid) || 0;
          shiftMileage.night += Number(s.shiftMileage.night) || 0;
        }
        if (s.topHotspot) hotspotMap[s.topHotspot] = (hotspotMap[s.topHotspot] || 0) + (Number(s.topHotspotCount) || 1);
      });
      if (allIssues.length === 0 && openIssues.length > 0) {
        allIssues = openIssues.slice();
      }
      var totalCount = allIssues.length > 0 ? allIssues.length : (closedCount + openIssues.length);
      var topHotspot = "";
      var topHotCnt = 0;
      Object.keys(hotspotMap).forEach(function (k) {
        if (hotspotMap[k] > topHotCnt) { topHotCnt = hotspotMap[k]; topHotspot = k; }
      });

      return {
        allIssues: allIssues,
        openIssues: openIssues,
        closedCount: closedCount,
        totalCount: totalCount,
        overdueCount: overdueCount,
        activeSites: activeSites,
        serviceAreas: saList,
        shiftMileage: shiftMileage,
        topHotspot: topHotspot
      };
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
          activeSites: [], allIssues: [], closedCount: 0,
          openIssues: [], overdueCount: 0, serviceAreas: [],
          shiftMileage: { morning: 0, mid: 0, night: 0 }, topHotspot: ""
        };
      });

      var targetList = isSingle
        ? (summaries.length > 0 ? [summaries[0]] : [])
        : (activeSquadFilter === "all" ? summaries : summaries.filter(function (s) { return s.squadId === activeSquadFilter; }));
      var focus = targetList[0] || { squadName: "三中队", syncedAt: 0, team: "", shiftName: "", totalKm: null };
      var agg = aggregateSummaries(targetList);
      currentOpenForCopy = agg.openIssues;
      currentSquadLabel = isSingle ? (focus.squadName || "三中队") : (activeSquadFilter === "all" ? "全队" : focus.squadName);
      urgeBtn.disabled = agg.openIssues.length === 0;

      // ===== 1. 顶部渐变曲线 Hero 头图（绝无假手机状态栏） =====
      var hero = document.createElement("header");
      hero.className = "rd-hero";

      var topTools = document.createElement("div");
      topTools.className = "rd-hero-tools";

      var refreshIconBtn = document.createElement("button");
      refreshIconBtn.type = "button";
      refreshIconBtn.className = "rd-icon-btn" + (isRefreshing ? " is-spin" : "");
      refreshIconBtn.title = "刷新数据";
      refreshIconBtn.setAttribute("aria-label", "刷新数据");
      refreshIconBtn.appendChild(createIconSvg("refresh"));
      refreshIconBtn.addEventListener("click", function () {
        refreshIconBtn.classList.add("is-spin");
        refreshAll({ silent: false }).finally(function () {
          refreshIconBtn.classList.remove("is-spin");
          render();
        });
      });

      var cfgIconBtn = document.createElement("button");
      cfgIconBtn.type = "button";
      cfgIconBtn.className = "rd-icon-btn";
      cfgIconBtn.title = "数据源设置";
      cfgIconBtn.setAttribute("aria-label", "数据源设置");
      cfgIconBtn.appendChild(createIconSvg("settings"));
      cfgIconBtn.addEventListener("click", function () {
        openSourceConfigModal(function () { render(); });
      });

      var closeIconBtn = document.createElement("button");
      closeIconBtn.type = "button";
      closeIconBtn.className = "rd-icon-btn";
      closeIconBtn.title = "关闭看板";
      closeIconBtn.setAttribute("aria-label", "关闭看板");
      closeIconBtn.appendChild(createIconSvg("close"));
      closeIconBtn.addEventListener("click", closeCockpit);

      topTools.appendChild(refreshIconBtn);
      topTools.appendChild(cfgIconBtn);
      topTools.appendChild(closeIconBtn);
      hero.appendChild(topTools);

      // 多中队模式（>=2 队）：紧凑切换胶囊
      if (!isSingle) {
        var sqStrip = document.createElement("div");
        sqStrip.className = "rd-hero-squad-strip";
        [{ id: "all", name: "全部中队" }].concat(enabled).forEach(function (it) {
          var pill = document.createElement("button");
          pill.type = "button";
          pill.className = "rd-hero-squad-pill" + (activeSquadFilter === it.id ? " is-active" : "");
          pill.textContent = it.name;
          pill.addEventListener("click", function () {
            activeSquadFilter = it.id;
            render();
          });
          sqStrip.appendChild(pill);
        });
        hero.appendChild(sqStrip);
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
      roPill.className = "rd-glass-pill";
      roPill.textContent = "只读";
      var syncPill = document.createElement("span");
      syncPill.className = "rd-glass-pill";
      var dot = document.createElement("span");
      dot.className = "rd-fresh-dot " + fresh.dot;
      syncPill.appendChild(dot);
      syncPill.appendChild(document.createTextNode(fresh.label));
      pills.appendChild(roPill);
      pills.appendChild(syncPill);
      heroLeft.appendChild(pills);

      var totalShiftKm = (agg.shiftMileage.morning || 0) + (agg.shiftMileage.mid || 0) + (agg.shiftMileage.night || 0);
      var showKm = totalShiftKm > 0 ? totalShiftKm : (focus.totalKm !== null && focus.totalKm !== undefined ? focus.totalKm : null);
      var subParts = [
        focus.team || "暂无班组",
        focus.shiftName || "暂无班次",
        showKm !== null ? (showKm + " km") : "里程暂无"
      ];
      var subLine = document.createElement("div");
      subLine.className = "rd-hero-sub";
      subLine.textContent = subParts.join(" · ");
      heroLeft.appendChild(subLine);

      var closeRate = safePct(agg.closedCount, agg.totalCount);
      heroMain.appendChild(heroLeft);
      heroMain.appendChild(createHeroGaugeSvg(closeRate));
      hero.appendChild(heroMain);

      // 柔和弧线底边 SVG 遮罩
      var curveSvg = svgEl("svg", { class: "rd-hero-curve", viewBox: "0 0 390 36", preserveAspectRatio: "none" });
      curveSvg.appendChild(svgEl("path", { d: "M0,0 Q195,44 390,0 L390,36 L0,36 Z", fill: "var(--rd-canvas, #F2F6FC)" }));
      hero.appendChild(curveSvg);
      scroller.appendChild(hero);

      // ===== 主体内容区 =====
      var content = document.createElement("div");
      content.className = "rd-content";

      // 2. 跨缝悬浮汇总卡（3 等列：已闭环 / 待闭环 / 逾期）
      var floatCard = document.createElement("div");
      floatCard.className = "rd-float-card";
      [
        { key: "closed", label: "已闭环", val: agg.closedCount, cls: "is-green" },
        { key: "open", label: "待闭环", val: agg.openIssues.length, cls: "is-blue" },
        { key: "overdue", label: "逾期", val: agg.overdueCount, cls: "is-red" }
      ].forEach(function (col) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "rd-float-col";
        var l = document.createElement("div");
        l.className = "rd-float-label";
        l.textContent = col.label;
        var v = document.createElement("div");
        v.className = "rd-float-val " + col.cls;
        v.textContent = String(col.val);
        btn.appendChild(l);
        btn.appendChild(v);
        btn.addEventListener("click", function () {
          detailTab = "urge";
          issueFilter = col.key;
          agingFilter = "all";
          render();
          scrollToDetail();
        });
        floatCard.appendChild(btn);
      });
      content.appendChild(floatCard);

      // 未配置或弱网提示条
      if (enabled.some(function (s) { return !s.gistIdOrUrl; })) {
        var tipBar = document.createElement("div");
        tipBar.className = "rd-warn-banner";
        tipBar.textContent = "尚未配置只读数据源（Gist ID / Raw URL），请点击右上角齿轮图标填写后即可自动拉取真实数据。";
        content.appendChild(tipBar);
      } else if (focus.lastError) {
        var errBar = document.createElement("div");
        errBar.className = "rd-warn-banner";
        errBar.textContent = "本次拉取失败（沿用上次缓存）：" + focus.lastError;
        content.appendChild(errBar);
      }

      // 3. 「责任部门占比」卡片（左 SVG Donut + 右侧圆角进度条图例）
      var deptCard = document.createElement("section");
      deptCard.className = "rd-card";
      var deptHead = document.createElement("div");
      deptHead.className = "rd-card-head";
      var deptTitleWrap = document.createElement("div");
      deptTitleWrap.className = "rd-card-title-wrap";
      deptTitleWrap.appendChild(createIconSvg("pie"));
      var deptTitle = document.createElement("span");
      deptTitle.className = "rd-card-title";
      deptTitle.textContent = "责任部门占比";
      deptTitleWrap.appendChild(deptTitle);

      var scopeSwitch = document.createElement("div");
      scopeSwitch.className = "rd-mini-switch";
      [{ k: "all", l: "全部" }, { k: "open", l: "未闭环" }].forEach(function (sc) {
        var sb = document.createElement("button");
        sb.type = "button";
        sb.className = "rd-mini-switch-btn" + (deptScope === sc.k ? " is-active" : "");
        sb.textContent = sc.l;
        sb.addEventListener("click", function () {
          deptScope = sc.k;
          render();
        });
        scopeSwitch.appendChild(sb);
      });
      deptHead.appendChild(deptTitleWrap);
      deptHead.appendChild(scopeSwitch);
      deptCard.appendChild(deptHead);

      var deptPool = deptScope === "open" ? agg.openIssues : agg.allIssues;
      var deptCountsMap = {};
      deptPool.forEach(function (it) {
        var k = it.deptKey || "unassigned";
        deptCountsMap[k] = (deptCountsMap[k] || 0) + 1;
      });
      var deptRows = DEPT_DEFS.filter(function (d) { return (deptCountsMap[d.key] || 0) > 0; }).map(function (d) {
        return { key: d.key, label: d.label, color: d.color, pillCls: d.pillCls, count: deptCountsMap[d.key] };
      });
      var deptPcts = distributePercentages(deptRows.map(function (r) { return r.count; }));
      deptRows.forEach(function (r, idx) { r.pct = deptPcts[idx]; });

      var deptBody = document.createElement("div");
      deptBody.className = "rd-donut-layout";
      deptBody.appendChild(createDonutSvg(deptRows, deptPool.length, function (dKey) {
        detailTab = "urge";
        deptFilter = dKey;
        issueFilter = deptScope === "open" ? "open" : issueFilter;
        render();
        scrollToDetail();
      }));

      var legendCol = document.createElement("div");
      legendCol.className = "rd-dept-legend";
      if (deptRows.length === 0) {
        var emptyDept = document.createElement("div");
        emptyDept.className = "rd-empty-inline";
        emptyDept.textContent = "暂无事件数据";
        legendCol.appendChild(emptyDept);
      } else {
        deptRows.forEach(function (r) {
          var row = document.createElement("button");
          row.type = "button";
          row.className = "rd-dept-row";
          var pill = document.createElement("span");
          pill.className = "rd-dept-pill " + r.pillCls;
          var dotEl = document.createElement("span");
          dotEl.className = "rd-dept-dot";
          dotEl.style.background = r.color;
          pill.appendChild(dotEl);
          pill.appendChild(document.createTextNode(r.label));
          var pct = document.createElement("span");
          pct.className = "rd-dept-pct";
          pct.textContent = r.pct + "%";
          var track = document.createElement("span");
          track.className = "rd-thin-track";
          var fill = document.createElement("span");
          fill.className = "rd-thin-fill";
          fill.style.width = r.pct + "%";
          fill.style.background = r.color;
          track.appendChild(fill);
          row.appendChild(pill);
          row.appendChild(pct);
          row.appendChild(track);
          row.addEventListener("click", function () {
            detailTab = "urge";
            deptFilter = r.key;
            render();
            scrollToDetail();
          });
          legendCol.appendChild(row);
        });
      }
      deptBody.appendChild(legendCol);
      deptCard.appendChild(deptBody);
      content.appendChild(deptCard);

      // 4. 「滞留账龄分布」卡片（100% 横向堆叠条）
      var ageCard = document.createElement("section");
      ageCard.className = "rd-card";
      var ageHead = document.createElement("div");
      ageHead.className = "rd-card-title-wrap";
      ageHead.style.marginBottom = "12px";
      ageHead.appendChild(createIconSvg("pulse"));
      var ageTitle = document.createElement("span");
      ageTitle.className = "rd-card-title";
      ageTitle.textContent = "滞留账龄分布";
      ageHead.appendChild(ageTitle);
      ageCard.appendChild(ageHead);

      var d3 = 0, d7 = 0, over7 = 0;
      agg.openIssues.forEach(function (it) {
        if (it.daysPending > 7) over7 += 1;
        else if (it.daysPending > 3) d7 += 1;
        else d3 += 1;
      });
      var agePcts = distributePercentages([d3, d7, over7]);
      var ageItems = [
        { key: "d3", label: "3天内", color: "#22C55E", count: d3, pct: agePcts[0] },
        { key: "d7", label: "3–7天", color: "#F59E0B", count: d7, pct: agePcts[1] },
        { key: "over7", label: "超7天", color: "#EF4444", count: over7, pct: agePcts[2] }
      ];

      var stackTrack = document.createElement("div");
      stackTrack.className = "rd-stack-bar";
      if (agg.openIssues.length === 0) {
        var emptyBar = document.createElement("div");
        emptyBar.className = "rd-empty-inline";
        emptyBar.style.cssText = "width:100%;text-align:center;font-size:12px;line-height:14px;";
        emptyBar.textContent = "当前无滞留项";
        stackTrack.appendChild(emptyBar);
      } else {
        ageItems.filter(function (x) { return x.pct > 0; }).forEach(function (x) {
          var seg = document.createElement("button");
          seg.type = "button";
          seg.className = "rd-stack-seg";
          seg.style.width = x.pct + "%";
          seg.style.background = x.color;
          seg.title = x.label + " " + x.pct + "%";
          seg.addEventListener("click", function () {
            detailTab = "urge";
            issueFilter = "open";
            agingFilter = x.key;
            render();
            scrollToDetail();
          });
          stackTrack.appendChild(seg);
        });
      }
      ageCard.appendChild(stackTrack);

      var ageLegend = document.createElement("div");
      ageLegend.className = "rd-age-legend";
      ageItems.forEach(function (x) {
        var lb = document.createElement("button");
        lb.type = "button";
        lb.className = "rd-age-item";
        var dotA = document.createElement("span");
        dotA.className = "rd-dept-dot";
        dotA.style.background = x.color;
        var nm = document.createElement("span");
        nm.textContent = x.label;
        var pv = document.createElement("strong");
        pv.textContent = x.pct + "%";
        lb.appendChild(dotA);
        lb.appendChild(nm);
        lb.appendChild(pv);
        lb.addEventListener("click", function () {
          detailTab = "urge";
          issueFilter = "open";
          agingFilter = x.key;
          render();
          scrollToDetail();
        });
        ageLegend.appendChild(lb);
      });
      ageCard.appendChild(ageLegend);
      content.appendChild(ageCard);

      // 5. 双列迷你图表行：施工风险占比（左） + 三班巡查里程（右）
      var dualRow = document.createElement("div");
      dualRow.className = "rd-dual-grid";

      // 左卡：施工风险占比（互斥：涉隧道 > 超车道 > 常规）
      var riskCard = document.createElement("section");
      riskCard.className = "rd-card";
      var rkHead = document.createElement("div");
      rkHead.className = "rd-card-title-wrap";
      rkHead.style.marginBottom = "12px";
      rkHead.appendChild(createIconSvg("shield"));
      var rkTitle = document.createElement("span");
      rkTitle.className = "rd-card-title";
      rkTitle.textContent = "施工风险占比";
      rkHead.appendChild(rkTitle);
      riskCard.appendChild(rkHead);

      var rTunnel = 0, rFast = 0, rNorm = 0;
      agg.activeSites.forEach(function (s) {
        if (s.riskKey === "tunnel") rTunnel += 1;
        else if (s.riskKey === "fastlane") rFast += 1;
        else rNorm += 1;
      });
      var rPcts = distributePercentages([rTunnel, rFast, rNorm]);
      [
        { label: "涉隧道", color: "#2563EB", pct: rPcts[0] },
        { label: "超车道", color: "#0EA5E9", pct: rPcts[1] },
        { label: "常规", color: "#94A3B8", pct: rPcts[2] }
      ].forEach(function (rk) {
        var rRow = document.createElement("div");
        rRow.className = "rd-risk-row";
        var rl = document.createElement("span");
        rl.className = "rd-risk-label";
        rl.textContent = rk.label;
        var rt = document.createElement("span");
        rt.className = "rd-thin-track";
        var rf = document.createElement("span");
        rf.className = "rd-thin-fill";
        rf.style.width = rk.pct + "%";
        rf.style.background = rk.color;
        rt.appendChild(rf);
        var rp = document.createElement("span");
        rp.className = "rd-risk-pct";
        rp.textContent = rk.pct + "%";
        rRow.appendChild(rl);
        rRow.appendChild(rt);
        rRow.appendChild(rp);
        riskCard.appendChild(rRow);
      });
      dualRow.appendChild(riskCard);

      // 右卡：三班巡查里程（早 / 中 / 晚 圆角渐变蓝竖柱）
      var kmCard = document.createElement("section");
      kmCard.className = "rd-card";
      var kmHead = document.createElement("div");
      kmHead.className = "rd-card-title-wrap";
      kmHead.style.marginBottom = "10px";
      kmHead.appendChild(createIconSvg("calendar"));
      var kmTitle = document.createElement("span");
      kmTitle.className = "rd-card-title";
      kmTitle.textContent = "三班巡查里程";
      kmHead.appendChild(kmTitle);
      kmCard.appendChild(kmHead);

      var mVals = [
        { label: "早", val: Math.round(agg.shiftMileage.morning || 0) },
        { label: "中", val: Math.round(agg.shiftMileage.mid || 0) },
        { label: "晚", val: Math.round(agg.shiftMileage.night || 0) }
      ];
      var maxKm = Math.max(1, mVals[0].val, mVals[1].val, mVals[2].val);
      var colWrap = document.createElement("div");
      colWrap.className = "rd-vbar-grid";
      mVals.forEach(function (mv) {
        var col = document.createElement("div");
        col.className = "rd-vbar-col";
        var barArea = document.createElement("div");
        barArea.className = "rd-vbar-area";
        var pctH = mv.val > 0 ? Math.max(14, Math.round((mv.val / maxKm) * 100)) : 0;
        var isTall = pctH >= 38;
        if (!isTall) {
          var topNum = document.createElement("span");
          topNum.className = "rd-vbar-num is-outside";
          topNum.textContent = String(mv.val);
          barArea.appendChild(topNum);
        }
        var bar = document.createElement("div");
        bar.className = "rd-vbar-bar";
        bar.style.height = (pctH || 4) + "%";
        if (mv.val === 0) bar.classList.add("is-zero");
        if (isTall) {
          var inNum = document.createElement("span");
          inNum.className = "rd-vbar-num is-inside";
          inNum.textContent = String(mv.val);
          bar.appendChild(inNum);
        }
        barArea.appendChild(bar);
        var lbl = document.createElement("div");
        lbl.className = "rd-vbar-lbl";
        lbl.textContent = mv.label;
        col.appendChild(barArea);
        col.appendChild(lbl);
        colWrap.appendChild(col);
      });
      kmCard.appendChild(colWrap);
      dualRow.appendChild(kmCard);
      content.appendChild(dualRow);

      // 6. 辖区节点与热点单行状态条
      var strip = document.createElement("div");
      strip.className = "rd-node-strip";
      var saWrap = document.createElement("div");
      saWrap.className = "rd-node-sa";
      if (agg.serviceAreas.length === 0) {
        saWrap.textContent = "服务区：暂无数据";
      } else {
        var saFirst = agg.serviceAreas[0].fullName || agg.serviceAreas[0].name;
        var baseName = String(saFirst).replace(/（.*?）|\(.*?\)|南区|北区|南|北/g, "").trim() || "服务区";
        var bTitle = document.createElement("strong");
        bTitle.textContent = baseName + " ";
        saWrap.appendChild(bTitle);
        agg.serviceAreas.forEach(function (a) {
          var shortTag = /南/.test(a.fullName || a.name) ? "南" : (/北/.test(a.fullName || a.name) ? "北" : a.name);
          var sp = document.createElement("span");
          sp.className = "rd-sa-flag " + (a.checked ? (a.hasIssue ? "is-warn" : "is-done") : "is-pending");
          sp.textContent = shortTag + (a.checked ? (a.hasIssue ? "⚠" : "✓") : "待");
          saWrap.appendChild(sp);
        });
      }
      var hotPill = document.createElement("span");
      hotPill.className = "rd-hotspot-pill";
      hotPill.textContent = agg.topHotspot ? ("高发 " + agg.topHotspot) : "暂无热点";
      strip.appendChild(saWrap);
      strip.appendChild(hotPill);
      content.appendChild(strip);

      // 7. 智能分析引擎卡片（基于当前只读同步缓存实时研判，已移除未闭环具体事件明细列表）
      detailAnchor = document.createElement("section");
      detailAnchor.className = "rd-card rd-ai-card";

      var aiHead = document.createElement("div");
      aiHead.className = "rd-card-head";
      aiHead.style.marginBottom = "10px";
      var aiTitleWrap = document.createElement("div");
      aiTitleWrap.className = "rd-card-title-wrap";
      aiTitleWrap.appendChild(createIconSvg("spark"));
      var aiTitle = document.createElement("span");
      aiTitle.className = "rd-card-title";
      aiTitle.textContent = "智能分析引擎";
      aiTitleWrap.appendChild(aiTitle);

      var aiReport = computeCockpitAnalytics(agg);
      var aiBadge = document.createElement("span");
      aiBadge.className = "rd-ai-score-badge " + (aiReport.hasData ? ("is-" + aiReport.gradeKey) : "is-empty");
      aiBadge.textContent = aiReport.hasData ? ("健康度 " + aiReport.healthScore + "分 · " + aiReport.healthGrade) : "待同步";
      aiHead.appendChild(aiTitleWrap);
      aiHead.appendChild(aiBadge);
      detailAnchor.appendChild(aiHead);

      if (!aiReport.hasData) {
        var aiEmpty = document.createElement("div");
        aiEmpty.className = "rd-empty-inline";
        aiEmpty.textContent = "同步数据后自动生成综合健康度评分、交叉研判发现与调度建议。";
        detailAnchor.appendChild(aiEmpty);
      } else {
        if (aiReport.correlations.length > 0) {
          var cSub = document.createElement("div");
          cSub.className = "rd-ai-sub";
          cSub.textContent = "交叉研判发现";
          detailAnchor.appendChild(cSub);
          aiReport.correlations.forEach(function (c) {
            var row = document.createElement("div");
            row.className = "rd-ai-row";
            var dotC = document.createElement("span");
            dotC.className = "rd-dept-dot";
            dotC.style.background = c.tone === "danger" ? "#EF4444" : (c.tone === "warning" ? "#F59E0B" : "#2563EB");
            var txtC = document.createElement("span");
            txtC.textContent = c.text;
            row.appendChild(dotC);
            row.appendChild(txtC);
            detailAnchor.appendChild(row);
          });
        }
        if (aiReport.directives.length > 0) {
          var dSub = document.createElement("div");
          dSub.className = "rd-ai-sub";
          dSub.style.marginTop = "10px";
          dSub.textContent = "智能调度建议";
          detailAnchor.appendChild(dSub);
          aiReport.directives.forEach(function (d, idx) {
            var rowD = document.createElement("div");
            rowD.className = "rd-ai-directive";
            rowD.textContent = (idx + 1) + ". " + d;
            detailAnchor.appendChild(rowD);
          });
        }
      }
      content.appendChild(detailAnchor);
      scroller.appendChild(content);
    }

    function computeCockpitAnalytics(agg) {
      var hasData = agg.totalCount > 0 || agg.activeSites.length > 0 ||
        ((agg.shiftMileage.morning || 0) + (agg.shiftMileage.mid || 0) + (agg.shiftMileage.night || 0)) > 0;
      if (!hasData) {
        return { hasData: false, healthScore: 0, healthGrade: "", gradeKey: "empty", correlations: [], directives: [] };
      }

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

      var correlations = [];
      var directives = [];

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
      var topDept = "";
      var topDeptCnt = 0;
      Object.keys(deptOpenMap).forEach(function (k) {
        if (deptOpenMap[k] > topDeptCnt) { topDeptCnt = deptOpenMap[k]; topDept = k; }
      });
      if (topDept && topDeptCnt > 0) {
        var deptShare = agg.openIssues.length > 0 ? Math.round((topDeptCnt / agg.openIssues.length) * 100) : 0;
        correlations.push({
          tone: over7 > 0 ? "warning" : "info",
          text: "待闭环压力最集中在「" + topDept + "」（" + topDeptCnt + " 条，占未闭环 " + deptShare + "%）。"
        });
        if (over7 > 0) {
          directives.push("优先一键复制催办单，重点督办「" + topDept + "」及超 7 天滞留项（" + over7 + " 条）。");
        }
      }

      if (highRiskSites.length > 0) {
        correlations.push({
          tone: "warning",
          text: "当前有 " + highRiskSites.length + " 处涉隧道/超车道高风险占道施工，占在施总量 " + safePct(highRiskSites.length, agg.activeSites.length) + "%。"
        });
        directives.push("重点核查涉隧道、超车道施工上游缓冲区布控及反光锥桶规范。");
      }

      var kmArr = [
        { k: "早班", v: Math.round(agg.shiftMileage.morning || 0) },
        { k: "中班", v: Math.round(agg.shiftMileage.mid || 0) },
        { k: "晚班", v: Math.round(agg.shiftMileage.night || 0) }
      ];
      var zeroShifts = kmArr.filter(function (x) { return x.v === 0; });
      if (zeroShifts.length > 0 && zeroShifts.length < 3) {
        correlations.push({
          tone: "info",
          text: "三班巡查里程存在空档：" + zeroShifts.map(function (x) { return x.k; }).join("、") + "暂无归档/在途里程记录。"
        });
      }

      if (uncheckedSa.length > 0) {
        directives.push("提醒当班跟进未打卡服务区：" + uncheckedSa.map(function (a) { return a.name; }).join("、") + "。");
      }
      if (directives.length === 0) {
        directives.push("各项指标整体稳健，保持常态化均衡巡查与服务区打卡即可。");
      }

      return {
        hasData: true,
        healthScore: score,
        healthGrade: grade,
        gradeKey: gradeKey,
        correlations: correlations.slice(0, 4),
        directives: directives.slice(0, 3)
      };
    }

    urgeBtn.addEventListener("click", function () {
      if (!currentOpenForCopy || currentOpenForCopy.length === 0) {
        App.UI.showToast("当前暂无待催办事件", "info");
        return;
      }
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
            if (Date.now() - lastRefreshAttemptMs >= VISIBILITY_DEBOUNCE_MS) {
              refreshAll({ silent: true });
            }
          }
        }
      });
    }
    var cfg = loadConfig();
    if (cfg.autoOpenOnStart) {
      global.setTimeout(openDashboardModal, 350);
    }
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
