/**
 * 中队实时看板（只读试点版 · 默认仅启用三中队，底层支持多中队扩展）。
 * 核心特性：
 * - 独立配置 luzheng_realtime_dashboard_cfg_v1（squadSources 数组）
 * - 独立只读缓存 dashboardOverviewCache（luzheng_dashboard_overview_cache_v1），绝不写入/覆盖单中队业务数据
 * - 免 Token 只读拉取：GitHub Gist ID（truncated 自动改读 raw_url）/ Raw URL / 通用只读 REST
 * - Promise.allSettled 并发 + 7s 超时 + cache: "no-store" + 弱网沿用上次缓存
 * - 自适应单队/多队 UI：1 队直显「三中队实时看板」；≥2 队自动显示汇总条、筛选栏与纯 CSS 横向对比条形图
 * - 严格只读：不渲染任何新建/编辑/删除/归档/闭环按钮；缺失字段显示「暂无数据」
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

  var DEFAULT_SQUAD_SOURCES = [
    { id: "squad_1", name: "一中队", enabled: false, sourceType: "gist", gistIdOrUrl: "", readKey: "" },
    { id: "squad_2", name: "二中队", enabled: false, sourceType: "gist", gistIdOrUrl: "", readKey: "" },
    { id: "squad_3", name: "三中队", enabled: true, sourceType: "gist", gistIdOrUrl: "", readKey: "" }
  ];

  var pollTimer = null;
  var isRefreshing = false;
  var lastRefreshAttemptMs = 0;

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
    if (!raw || typeof raw !== "object") {
      return { updatedAt: 0, squads: {} };
    }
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

  // ==================== 脱敏与解析辅助 ====================

  function maskSensitiveText(text, enabled) {
    var s = String(text || "");
    if (!enabled) return s;
    // 脱敏 11 位手机号：138****5678
    s = s.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, "$1****$2");
    // 脱敏常见中国车牌：粤H****8 / 粤H***80
    s = s.replace(/([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z])[A-Z0-9]{3,4}([A-Z0-9挂学警港澳])/g, "$1***$2");
    return s;
  }

  function formatRelativeMinutes(tsMs) {
    if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return "暂无数据";
    var diffMin = Math.floor((Date.now() - tsMs) / 60000);
    if (diffMin < 1) return "刚刚";
    if (diffMin < 60) return diffMin + " 分钟前";
    var h = Math.floor(diffMin / 60);
    if (h < 24) return h + " 小时前";
    return Math.floor(h / 24) + " 天前";
  }

  function getFreshnessMeta(tsMs) {
    if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) {
      return { tone: "neutral", label: "最后同步：暂无数据", warn: "" };
    }
    var diffMin = Math.max(0, Math.floor((Date.now() - tsMs) / 60000));
    var rel = formatRelativeMinutes(tsMs);
    if (diffMin <= 15) {
      return { tone: "success", label: "最后同步：" + rel, warn: "" };
    }
    if (diffMin > 30) {
      return { tone: "warning", label: "最后同步：" + rel, warn: "可能弱网/待同步" };
    }
    return { tone: "info", label: "最后同步：" + rel, warn: "" };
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

  function matchDeptFilter(issue, filterKey) {
    if (filterKey === "all") return true;
    var text = [
      issue.responsibleDept || "",
      issue.department || "",
      issue.note || "",
      issue.title || "",
      (Array.isArray(issue.autoTags) ? issue.autoTags.join(" ") : "")
    ].join(" ");
    if (filterKey === "maintenance") return /养护|日养|专养|路基|路面/.test(text);
    if (filterKey === "me") return /机电|监控|通信|照明|情报板/.test(text);
    if (filterKey === "contractor") return /施工|项目部|中交|中铁|交工|单位/.test(text);
    return true;
  }

  function extractSiteFlags(site) {
    var txt = [
      site.title || "",
      site.lanes || "",
      site.schedule || "",
      site.status || "",
      site.note || "",
      site.workType || "",
      site.rectifyStatus || ""
    ].join(" ");
    var flags = [];
    if (/超车道|第一车道|一车道|1车道/.test(txt)) flags.push({ label: "超车道", tone: "danger" });
    if (/夜间|2[0-3]:|0[0-5]:|晚班|通宵/.test(txt)) flags.push({ label: "夜间", tone: "warning" });
    if (/隧道/.test(txt)) flags.push({ label: "涉隧道", tone: "warning" });
    if (/停工整改|停工/.test(txt)) flags.push({ label: "停工整改", tone: "danger" });
    return flags;
  }

  /**
   * 将原始同步快照规范化为只读看板视图对象（缺失字段一律留空/标示暂无，严禁捏造）。
   */
  function normalizeSnapshotToSummary(source, rawPayload, fetchedAt) {
    var p = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
    var data = (p.data && typeof p.data === "object") ? p.data : p;
    var draftWrap = p.liveShiftDraft && typeof p.liveShiftDraft === "object" ? p.liveShiftDraft : null;
    var draft = draftWrap && draftWrap.draft && typeof draftWrap.draft === "object" ? draftWrap.draft : null;

    var hist = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
    var latestShift = hist.length > 0 ? hist[0] : null;

    var team = (draft && (draft.team || draft.shiftTeam)) || (latestShift && (latestShift.team || latestShift.shiftTeam)) || p.deviceLabel || "";
    var shiftName = (draft && (draft.shiftName || draft.shift)) || (latestShift && (latestShift.shiftName || latestShift.shift)) || "";
    var vehicle = (draft && (draft.patrolVehicle || draft.vehicle)) || (latestShift && (latestShift.patrolVehicle || latestShift.vehicle)) || "";
    var kmVal = null;
    if (draft && Number(draft.totalDistance) > 0) kmVal = Number(draft.totalDistance);
    else if (draft && Number(draft.endKm) > 0 && Number(draft.startKm) >= 0 && Number(draft.endKm) >= Number(draft.startKm)) {
      kmVal = Number(draft.endKm) - Number(draft.startKm);
    } else if (latestShift && Number(latestShift.totalDistance) > 0) {
      kmVal = Number(latestShift.totalDistance);
    }

    var sitesRaw = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    var activeSites = sitesRaw.filter(function (s) {
      if (!s) return false;
      var nonLane = /不占道|移动作业|红线外/.test(String(s.workCategory || s.lanes || ""));
      if (nonLane) return false;
      return s.status !== "已结束" && s.exitStatus !== "已撤场";
    }).map(function (s) {
      return {
        id: s.id || "",
        stake: String(s.stake || "").trim(),
        direction: String(s.direction || "").trim(),
        title: String(s.title || s.content || "涉路施工").trim(),
        lanes: String(s.lanes || "").trim(),
        schedule: String(s.schedule || "").trim(),
        status: String(s.status || "").trim(),
        entryStatus: String(s.entryStatus || "").trim(),
        lastCheckShiftDate: String(s.lastCheckShiftDate || "").trim(),
        flags: extractSiteFlags(s)
      };
    }).sort(function (a, b) {
      return parseStakeSortVal(a.stake) - parseStakeSortVal(b.stake);
    });

    var issuesRaw = Array.isArray(data.issues) ? data.issues : [];
    var openIssues = issuesRaw.filter(function (it) {
      return it && !isIssueClosed(it);
    }).map(function (it) {
      var days = calcDaysSince(it.createdAt || it.updatedAt || it.date);
      return {
        id: it.id || "",
        title: String(it.title || it.content || "未命名事件").trim(),
        stake: String(it.stake || "").trim(),
        direction: String(it.direction || "").trim(),
        responsibleDept: String(it.responsibleDept || it.department || "").trim(),
        status: String(it.status || "跟进中").trim(),
        note: String(it.note || "").trim(),
        autoTags: Array.isArray(it.autoTags) ? it.autoTags.slice() : [],
        createdAt: it.createdAt || it.updatedAt || "",
        daysPending: days,
        overdue: isIssueOverdue(it)
      };
    }).sort(function (a, b) {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return b.daysPending - a.daysPending;
    });

    var overdueCount = openIssues.filter(function (it) { return it.overdue; }).length;

    // 服务区本班打卡状态（从 configured serviceAreas + serviceAreaLogs 提取）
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
      activeSites: activeSites,
      openIssues: openIssues,
      overdueCount: overdueCount,
      serviceAreas: saStatusList,
      error: ""
    };
  }

  // ==================== 无 Token 只读并发拉取（7s 超时） ====================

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
        if (!done) {
          done = true;
          reject(new Error("请求超时（" + Math.round(ms / 1000) + " 秒）"));
        }
      }, ms);
      global.fetch(url, options || {}).then(function (res) {
        if (!done) {
          done = true;
          global.clearTimeout(timer);
          resolve(res);
        }
      }, function (err) {
        if (!done) {
          done = true;
          global.clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  function fetchSourcePayload(source) {
    var target = String((source && source.gistIdOrUrl) || "").trim();
    if (!target) {
      return Promise.reject(new Error("未配置只读数据源地址"));
    }
    var reqOpts = { method: "GET", cache: "no-store" };

    // 1. 直接填写 Raw URL（包括 gist.githubusercontent.com/.../raw/...）
    var isFullUrl = /^https?:\/\//i.test(target);
    if (source.sourceType === "raw" || (source.sourceType === "gist" && isFullUrl)) {
      return fetchWithTimeout(target, reqOpts).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }

    // 2. 通用只读 REST 接口（可选 readKey）
    if (source.sourceType === "rest") {
      var headers = {};
      if (source.readKey) headers["Authorization"] = "Bearer " + source.readKey;
      return fetchWithTimeout(target, { method: "GET", cache: "no-store", headers: headers }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }

    // 3. GitHub Gist ID 无认证只读拉取（truncated: true 自动改读 raw_url）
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
    if (enabled.length === 0) {
      return Promise.resolve({ ok: false, empty: true, errors: [] });
    }
    if (isRefreshing) {
      return Promise.resolve({ ok: false, busy: true, errors: [] });
    }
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
              squadId: src.id,
              squadName: src.name,
              syncedAt: 0,
              fetchedAt: 0,
              lastError: reason,
              activeSites: [],
              openIssues: [],
              overdueCount: 0,
              serviceAreas: []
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
        } else if (okCount > 0) {
          App.UI.showToast("部分中队拉取失败（沿用上次缓存）", "warning");
        } else {
          App.UI.showToast("本次拉取失败（沿用上次缓存）", "warning");
        }
      }
      return { ok: okCount > 0, okCount: okCount, errors: errors, cache: cache };
    });
  }

  // ==================== 定时低频轮询 & 切回前台自动刷新 ====================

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

  // ==================== 弹窗 UI：数据源配置 & 只读实时看板 ====================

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

    // 刷新策略 & 启动直达设置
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

  function buildUrgeText(squadName, issues, maskOn) {
    if (!issues || issues.length === 0) return "";
    var lines = [
      "【" + squadName + " · 未闭环事件催办单（共 " + issues.length + " 条）】"
    ];
    issues.forEach(function (it, idx) {
      var loc = [it.direction || "", it.stake || ""].filter(Boolean).join("");
      var dept = it.responsibleDept ? "（" + it.responsibleDept + "）" : "";
      var tag = it.overdue ? "[逾期/超7天] " : "";
      var head = (idx + 1) + ". " + tag + (loc ? loc + " " : "") + maskSensitiveText(it.title, maskOn) + dept;
      lines.push(head + " · 滞留 " + it.daysPending + " 天");
    });
    lines.push("请相关单位核查反馈处置进度。");
    return lines.join("\n");
  }

  function renderMultiSquadBarChart(summaries) {
    var card = document.createElement("div");
    card.className = "card";
    card.style.padding = "10px 12px";
    var title = document.createElement("div");
    title.style.cssText = "font-size:13px;font-weight:700;margin-bottom:8px;";
    title.textContent = "中队横向对比（在施施工 / 未闭环事件）";
    card.appendChild(title);

    var maxVal = 1;
    summaries.forEach(function (s) {
      var total = (s.activeSites ? s.activeSites.length : 0) + (s.openIssues ? s.openIssues.length : 0);
      if (total > maxVal) maxVal = total;
    });

    summaries.forEach(function (s) {
      var row = document.createElement("div");
      row.className = "rd-bar-row";
      var label = document.createElement("div");
      label.className = "rd-bar-label";
      label.textContent = s.squadName;
      var track = document.createElement("div");
      track.className = "rd-bar-track";
      var siteCnt = s.activeSites ? s.activeSites.length : 0;
      var issCnt = s.openIssues ? s.openIssues.length : 0;

      var barSite = document.createElement("span");
      barSite.className = "rd-bar-seg is-site";
      barSite.style.width = Math.round((siteCnt / maxVal) * 100) + "%";
      var barIss = document.createElement("span");
      barIss.className = "rd-bar-seg is-issue";
      barIss.style.width = Math.round((issCnt / maxVal) * 100) + "%";
      track.appendChild(barSite);
      track.appendChild(barIss);

      var val = document.createElement("div");
      val.className = "rd-bar-val";
      val.textContent = siteCnt + " / " + issCnt;

      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(val);
      card.appendChild(row);
    });
    return card;
  }

  function openDashboardModal() {
    var activeSquadFilter = "all"; // 仅当启用中队 >= 2 时生效
    var activeTab = "urge"; // "urge" | "sites"
    var deptFilter = "all"; // "all" | "maintenance" | "me" | "contractor"
    var maskOn = true;

    var body = document.createElement("div");
    body.className = "section-stack";

    var footer = document.createDocumentFragment();
    var cfgBtn = document.createElement("button");
    cfgBtn.type = "button";
    cfgBtn.className = "btn btn-outline";
    cfgBtn.textContent = "数据源设置";
    var refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "btn btn-primary";
    refreshBtn.textContent = "刷新数据";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-ghost-subtle";
    closeBtn.textContent = "关闭";
    footer.appendChild(cfgBtn);
    footer.appendChild(refreshBtn);
    footer.appendChild(closeBtn);

    var closeFn = null;

    function render() {
      body.textContent = "";
      var cfg = loadConfig();
      var enabled = getEnabledSources(cfg);
      var cache = loadOverviewCache();
      var isSingleMode = enabled.length <= 1;

      if (enabled.length === 0) {
        body.appendChild(App.UI.createEmptyState("暂无启用中队", "请点击下方「数据源设置」启用至少一个中队（默认试点三中队）。"));
        return;
      }

      var summaries = enabled.map(function (src) {
        var cached = cache.squads[src.id];
        if (cached) return Object.assign({ squadId: src.id, squadName: src.name }, cached);
        return {
          squadId: src.id,
          squadName: src.name,
          syncedAt: 0,
          activeSites: [],
          openIssues: [],
          overdueCount: 0,
          serviceAreas: [],
          notConfigured: !src.gistIdOrUrl
        };
      });

      var missingUrlCount = enabled.filter(function (s) { return !s.gistIdOrUrl; }).length;
      if (missingUrlCount > 0) {
        var warnBanner = document.createElement("div");
        warnBanner.className = "rd-warn-banner";
        warnBanner.textContent = "尚未填写只读数据源（Gist ID / Raw URL），请点下方「数据源设置」配置后即可免 Token 只读拉取。";
        body.appendChild(warnBanner);
      }

      // 多中队模式（>=2 队）：汇总条 + 横向对比条形图 + 中队筛选胶囊
      if (!isSingleMode) {
        var sumRow = document.createElement("div");
        sumRow.className = "rd-kpi-grid";
        var tSites = summaries.reduce(function (a, s) { return a + (s.activeSites ? s.activeSites.length : 0); }, 0);
        var tIss = summaries.reduce(function (a, s) { return a + (s.openIssues ? s.openIssues.length : 0); }, 0);
        var tOver = summaries.reduce(function (a, s) { return a + (Number(s.overdueCount) || 0); }, 0);
        [
          { l: "已启用中队", v: enabled.length + " 队" },
          { l: "在施施工合计", v: tSites + " 处" },
          { l: "未闭环事件", v: tIss + " 条" },
          { l: "逾期/超7天", v: tOver + " 条", warn: tOver > 0 }
        ].forEach(function (k) {
          var box = document.createElement("div");
          box.className = "rd-kpi-card";
          var kl = document.createElement("div");
          kl.className = "rd-kpi-label";
          kl.textContent = k.l;
          var kv = document.createElement("div");
          kv.className = "rd-kpi-val" + (k.warn ? " is-danger" : "");
          kv.textContent = k.v;
          box.appendChild(kl);
          box.appendChild(kv);
          sumRow.appendChild(box);
        });
        body.appendChild(sumRow);
        body.appendChild(renderMultiSquadBarChart(summaries));

        var sqBar = document.createElement("div");
        sqBar.className = "chip-scroll-x";
        [{ id: "all", name: "全部中队" }].concat(enabled).forEach(function (item) {
          var chip = document.createElement("button");
          chip.type = "button";
          chip.className = "chip-btn" + (activeSquadFilter === item.id ? " is-active" : "");
          chip.textContent = item.name;
          chip.addEventListener("click", function () {
            activeSquadFilter = item.id;
            render();
          });
          sqBar.appendChild(chip);
        });
        body.appendChild(sqBar);
      }

      var targetSummaries = isSingleMode
        ? [summaries[0]]
        : (activeSquadFilter === "all" ? summaries : summaries.filter(function (s) { return s.squadId === activeSquadFilter; }));
      var focus = targetSummaries[0] || summaries[0];

      // 1. 顶栏状态与新鲜度
      var statusCard = document.createElement("div");
      statusCard.className = "card";
      statusCard.style.padding = "12px";
      var fresh = getFreshnessMeta(focus.syncedAt);
      var stHead = document.createElement("div");
      stHead.className = "card-header";
      stHead.style.marginBottom = "6px";
      var stTitle = document.createElement("h3");
      stTitle.className = "card-title";
      stTitle.textContent = isSingleMode ? (focus.squadName + "实时看板") : (activeSquadFilter === "all" ? "全队只读总览" : (focus.squadName + "实时看板"));
      var badgeRow = document.createElement("div");
      badgeRow.className = "badge-row";
      badgeRow.appendChild(App.UI.createBadge("只读", "info"));
      badgeRow.appendChild(App.UI.createBadge(fresh.label, fresh.tone));
      stHead.appendChild(stTitle);
      stHead.appendChild(badgeRow);
      statusCard.appendChild(stHead);

      var dutyLine = document.createElement("div");
      dutyLine.className = "text-muted";
      dutyLine.style.cssText = "font-size:13px;line-height:1.55;";
      var teamTxt = focus.team || "暂无数据";
      var shiftTxt = focus.shiftName || "暂无数据";
      var vehTxt = focus.vehicle || "暂无数据";
      var kmTxt = (focus.totalKm !== null && focus.totalKm !== undefined) ? (focus.totalKm + " km") : "暂无数据";
      dutyLine.textContent = "班组：" + teamTxt + " ｜ 班次：" + shiftTxt + " ｜ 车辆：" + vehTxt + " ｜ 里程：" + kmTxt;
      statusCard.appendChild(dutyLine);

      if (fresh.warn) {
        var fw = document.createElement("div");
        fw.className = "rd-fresh-warn";
        fw.textContent = "⚠ " + fresh.warn;
        statusCard.appendChild(fw);
      }
      if (focus.lastError) {
        var fe = document.createElement("div");
        fe.className = "rd-fresh-warn";
        fe.textContent = "本次拉取失败（沿用上次缓存）：" + focus.lastError;
        statusCard.appendChild(fe);
      }
      body.appendChild(statusCard);

      // 2. 4 张 KPI 卡片（2×2 网格）
      var aggSites = [];
      var aggIssues = [];
      var aggOverdue = 0;
      var aggSa = [];
      targetSummaries.forEach(function (s) {
        if (Array.isArray(s.activeSites)) aggSites = aggSites.concat(s.activeSites);
        if (Array.isArray(s.openIssues)) aggIssues = aggIssues.concat(s.openIssues);
        aggOverdue += Number(s.overdueCount) || 0;
        if (Array.isArray(s.serviceAreas)) aggSa = aggSa.concat(s.serviceAreas);
      });
      var saTxt = aggSa.length > 0
        ? aggSa.map(function (a) { return a.name + (a.checked ? (a.hasIssue ? "⚠" : "✓") : "待查"); }).join(" · ")
        : "暂无数据";

      var kpiGrid = document.createElement("div");
      kpiGrid.className = "rd-kpi-grid";
      [
        { label: "在施施工数", value: focus.syncedAt ? (aggSites.length + " 处") : "暂无数据", cls: "" },
        { label: "未闭环事件/病害", value: focus.syncedAt ? (aggIssues.length + " 条") : "暂无数据", cls: "" },
        { label: "已逾期 / 超 7 天", value: focus.syncedAt ? (aggOverdue + " 条") : "暂无数据", cls: aggOverdue > 0 ? " is-danger" : "" },
        { label: "服务区本班打卡", value: saTxt, cls: " is-sm" }
      ].forEach(function (k) {
        var c = document.createElement("div");
        c.className = "rd-kpi-card";
        var l = document.createElement("div");
        l.className = "rd-kpi-label";
        l.textContent = k.label;
        var v = document.createElement("div");
        v.className = "rd-kpi-val" + k.cls;
        v.textContent = k.value;
        c.appendChild(l);
        c.appendChild(v);
        kpiGrid.appendChild(c);
      });
      body.appendChild(kpiGrid);

      // 3. 双 Tab 切换：部门催办（默认） / 在施施工
      var tabSwitch = document.createElement("div");
      tabSwitch.className = "comp-mode-switch";
      [
        { key: "urge", label: "部门催办 (" + aggIssues.length + ")" },
        { key: "sites", label: "在施施工 (" + aggSites.length + ")" }
      ].forEach(function (t) {
        var tb = document.createElement("button");
        tb.type = "button";
        tb.className = "comp-mode-btn" + (activeTab === t.key ? " is-active" : "");
        tb.textContent = t.label;
        tb.addEventListener("click", function () {
          activeTab = t.key;
          render();
        });
        tabSwitch.appendChild(tb);
      });
      body.appendChild(tabSwitch);

      if (activeTab === "urge") {
        var deptRow = document.createElement("div");
        deptRow.className = "chip-scroll-x";
        [
          { key: "all", label: "全部" },
          { key: "maintenance", label: "养护" },
          { key: "me", label: "机电" },
          { key: "contractor", label: "施工单位" }
        ].forEach(function (d) {
          var cb = document.createElement("button");
          cb.type = "button";
          cb.className = "chip-btn" + (deptFilter === d.key ? " is-active" : "");
          cb.textContent = d.label;
          cb.addEventListener("click", function () {
            deptFilter = d.key;
            render();
          });
          deptRow.appendChild(cb);
        });
        body.appendChild(deptRow);

        var filteredIssues = aggIssues.filter(function (it) { return matchDeptFilter(it, deptFilter); });
        filteredIssues.sort(function (a, b) {
          if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
          return b.daysPending - a.daysPending;
        });

        var urgeOps = document.createElement("div");
        urgeOps.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
        var maskLbl = document.createElement("label");
        maskLbl.className = "inline-check-row";
        maskLbl.style.fontSize = "12px";
        var maskCb = document.createElement("input");
        maskCb.type = "checkbox";
        maskCb.className = "routine-checkbox";
        maskCb.style.marginTop = "0";
        maskCb.checked = maskOn;
        maskCb.addEventListener("change", function () { maskOn = Boolean(maskCb.checked); render(); });
        var maskTxt = document.createElement("span");
        maskTxt.textContent = "手机号/车牌脱敏";
        maskLbl.appendChild(maskCb);
        maskLbl.appendChild(maskTxt);

        var copyUrgeBtn = document.createElement("button");
        copyUrgeBtn.type = "button";
        copyUrgeBtn.className = "btn btn-sm btn-secondary";
        copyUrgeBtn.textContent = "一键复制催办单";
        copyUrgeBtn.disabled = filteredIssues.length === 0;
        copyUrgeBtn.addEventListener("click", function () {
          var labelName = isSingleMode ? focus.squadName : (activeSquadFilter === "all" ? "多中队" : focus.squadName);
          var txt = buildUrgeText(labelName, filteredIssues, maskOn);
          App.Utils.copyText(txt).then(function (ok) {
            App.UI.showToast(ok ? "已复制催办单（共 " + filteredIssues.length + " 条）" : "复制失败", ok ? "success" : "warning");
          });
        });
        urgeOps.appendChild(maskLbl);
        urgeOps.appendChild(copyUrgeBtn);
        body.appendChild(urgeOps);

        if (filteredIssues.length === 0) {
          body.appendChild(App.UI.createEmptyState("暂无未闭环事件", focus.syncedAt ? "当前筛选下无待催办事件/病害。" : "尚未同步到远端数据。"));
        } else {
          filteredIssues.forEach(function (it) {
            var card = document.createElement("div");
            card.className = "card rd-item-card";
            var top = document.createElement("div");
            top.className = "badge-row";
            top.style.marginBottom = "4px";
            if (it.overdue) top.appendChild(App.UI.createBadge("逾期/超7天", "danger"));
            if (it.responsibleDept) top.appendChild(App.UI.createBadge(it.responsibleDept, "neutral"));
            top.appendChild(App.UI.createBadge("滞留 " + it.daysPending + " 天", it.daysPending >= 7 ? "warning" : "info"));
            var title = document.createElement("div");
            title.style.cssText = "font-size:14px;font-weight:600;line-height:1.45;";
            title.textContent = maskSensitiveText([it.direction, it.stake, it.title].filter(Boolean).join(" "), maskOn);
            card.appendChild(top);
            card.appendChild(title);
            body.appendChild(card);
          });
        }
      } else {
        if (aggSites.length === 0) {
          body.appendChild(App.UI.createEmptyState("暂无在施施工", focus.syncedAt ? "当前无占道在施施工点。" : "尚未同步到远端数据。"));
        } else {
          aggSites.forEach(function (s) {
            var card = document.createElement("div");
            card.className = "card rd-item-card";
            var top = document.createElement("div");
            top.className = "badge-row";
            top.style.marginBottom = "4px";
            if (s.stake) top.appendChild(App.UI.createBadge(s.stake, "info"));
            if (s.direction) top.appendChild(App.UI.createBadge(s.direction, "neutral"));
            (s.flags || []).forEach(function (f) {
              top.appendChild(App.UI.createBadge(f.label, f.tone));
            });
            var title = document.createElement("div");
            title.style.cssText = "font-size:14px;font-weight:600;line-height:1.45;";
            title.textContent = s.title;
            var meta = document.createElement("div");
            meta.className = "text-muted";
            meta.style.cssText = "font-size:12px;margin-top:4px;";
            var checkTxt = s.lastCheckShiftDate ? ("最近检查：" + s.lastCheckShiftDate) : "本班检查：暂无数据";
            meta.textContent = [s.lanes ? ("占道：" + s.lanes) : "", s.schedule ? ("时段：" + s.schedule) : "", checkTxt].filter(Boolean).join(" ｜ ");
            card.appendChild(top);
            card.appendChild(title);
            card.appendChild(meta);
            body.appendChild(card);
          });
        }
      }
    }

    cfgBtn.addEventListener("click", function () {
      openSourceConfigModal(function () {
        render();
      });
    });

    refreshBtn.addEventListener("click", function () {
      refreshBtn.disabled = true;
      refreshBtn.textContent = "刷新中…";
      refreshAll({ silent: false }).finally(function () {
        refreshBtn.disabled = false;
        refreshBtn.textContent = "刷新数据";
        render();
      });
    });

    render();

    var initCfg = loadConfig();
    var initEnabled = getEnabledSources(initCfg);
    var modalTitle = initEnabled.length === 1 ? (initEnabled[0].name + "实时看板（只读）") : "中队实时看板（只读）";

    closeFn = App.UI.openModal({
      title: modalTitle,
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", closeFn);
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
    init: init
  };
  App.Modules = App.Modules || {};
  App.Modules["realtime-dashboard"] = App.RealtimeDashboard;
})(window);
