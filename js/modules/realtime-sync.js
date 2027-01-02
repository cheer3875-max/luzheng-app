/**
 * 实时 / 准实时多端数据同步引擎（App.Sync）。
 * 三层互补架构（离线优先，绝不阻塞本地录入）：
 * 1) 同设备多窗口毫秒级实时同步（BroadcastChannel + storage 事件）
 * 2) 跨设备云端双向增量合并同步（支持 GitHub Gist 私有库一键建库 / 通用 REST KV 接口，带删除墓碑防复活、1.8s 防抖自动推送、前台唤醒即拉取、30s 心跳轮询、断网待同步离线队列）
 * 3) 免配置当面 / 微信群极速增量同步包（Web Share API 一键分享近 24h/3d 增量 JSON 或剪贴板同步码）
 */
(function (global) {
  "use strict";

  var App = (global.LuzhengApp = global.LuzhengApp || {});
  var SYNC_CFG_KEY = "luzheng_realtime_sync_cfg_v1";
  var SYNC_STATE_KEY = "luzheng_realtime_sync_state_v1";
  var SYNC_DIRTY_KEY = "luzheng_sync_dirty_local";
  var TOMBSTONE_KEY = "luzheng_sync_tombstones_v1";
  var DRAFT_CLEARED_AT_KEY = "luzheng_shift_draft_cleared_at_v1";
  var CHANNEL_NAME = "luzheng_realtime_bus_v1";
  var GIST_FILENAME = "luzheng-workbench-sync-v1.json";
  var SYNC_FETCH_TIMEOUT_MS = 5500;
  var BACKOFF_BASE_MS = 10000;
  var BACKOFF_MAX_MS = 120000;

  var TAB_ID = "tab_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
  var bc = null;
  var pushTimer = null;
  var pollTimer = null;
  var isSyncingNow = false;
  var localChangeSeq = 0;
  var suppressMutationHook = false;
  var consecutiveFailures = 0;
  var nextRetryAllowedAt = 0;

  function fetchWithTimeout(url, options, timeoutMs) {
    if (!global.fetch) return Promise.reject(new Error("当前环境不支持网络请求"));
    var ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : SYNC_FETCH_TIMEOUT_MS;
    if (typeof global.AbortController !== "function") {
      return global.fetch(url, options);
    }
    var ctrl = new global.AbortController();
    var opts = Object.assign({}, options || {}, { signal: ctrl.signal });
    var timer = global.setTimeout(function () {
      try { ctrl.abort(); } catch (_) {}
    }, ms);
    return global.fetch(url, opts).then(function (resp) {
      global.clearTimeout(timer);
      return resp;
    }, function (err) {
      global.clearTimeout(timer);
      if (err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")))) {
        var te = new Error("网络超时，已存本机（稍后自动同步）");
        te.name = "TimeoutError";
        throw te;
      }
      throw err;
    });
  }

  function setDirtyFlag(val) {
    try {
      if (global.localStorage) {
        if (val) global.localStorage.setItem(SYNC_DIRTY_KEY, String(Date.now()));
        else global.localStorage.removeItem(SYNC_DIRTY_KEY);
      }
    } catch (_) {}
  }

  function hasDirtyFlag() {
    try {
      return Boolean(global.localStorage && global.localStorage.getItem(SYNC_DIRTY_KEY));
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

  var READONLY_TIP = "当前为只读模式（未填 GitHub Token），仅支持「仅从云端拉取合并」";
  var VALID_POLL_SECONDS = [0, 15, 30, 60, 120];

  function loadConfig() {
    var raw = readJsonSafe(SYNC_CFG_KEY, {});
    return {
      enabled: Boolean(raw.enabled),
      provider: raw.provider === "rest" ? "rest" : "gist", // "gist" | "rest"
      gistToken: String(raw.gistToken || "").trim(),
      gistId: String(raw.gistId || "").trim(),
      restUrl: String(raw.restUrl || "").trim(),
      restToken: String(raw.restToken || "").trim(),
      roomName: String(raw.roomName || "默认中队同步库").trim(),
      deviceLabel: String(raw.deviceLabel || "").trim(),
      pollSeconds: VALID_POLL_SECONDS.indexOf(Number(raw.pollSeconds)) !== -1 ? Number(raw.pollSeconds) : 30,
      syncShiftDraft: raw.syncShiftDraft !== false
    };
  }

  function saveConfig(nextCfg) {
    var prov = nextCfg.provider === "rest" ? "rest" : "gist";
    var gToken = String(nextCfg.gistToken || "").trim();
    var gId = String(nextCfg.gistId || "").trim();
    var rawPoll = VALID_POLL_SECONDS.indexOf(Number(nextCfg.pollSeconds)) !== -1 ? Number(nextCfg.pollSeconds) : 30;
    var ro = Boolean(nextCfg.enabled) && prov === "gist" && Boolean(gId) && !gToken;
    // 只读模式自动防限流：GitHub 未认证 API 约 60 次/小时/IP，低于 120s 时自动降级为「仅切回前台拉取」
    if (ro && rawPoll > 0 && rawPoll < 120) {
      rawPoll = 0;
    }
    var clean = {
      enabled: Boolean(nextCfg.enabled),
      provider: prov,
      gistToken: gToken,
      gistId: gId,
      restUrl: String(nextCfg.restUrl || "").trim(),
      restToken: String(nextCfg.restToken || "").trim(),
      roomName: String(nextCfg.roomName || "默认中队同步库").trim(),
      deviceLabel: String(nextCfg.deviceLabel || "").trim(),
      pollSeconds: rawPoll,
      syncShiftDraft: nextCfg.syncShiftDraft !== false
    };
    writeJsonSafe(SYNC_CFG_KEY, clean);
    if (ro) {
      if (pushTimer) {
        global.clearTimeout(pushTimer);
        pushTimer = null;
      }
      saveSyncState({ pendingPush: false });
    }
    restartPolling();
    updateTopBarSyncIndicator();
    return clean;
  }

  function loadSyncState() {
    var raw = readJsonSafe(SYNC_STATE_KEY, {});
    return {
      lastSyncAt: Number(raw.lastSyncAt) || 0,
      lastPushAt: Number(raw.lastPushAt) || 0,
      lastPullAt: Number(raw.lastPullAt) || 0,
      pendingPush: Boolean(raw.pendingPush),
      lastError: String(raw.lastError || ""),
      lastDevice: String(raw.lastDevice || "")
    };
  }

  function saveSyncState(patch) {
    var cur = loadSyncState();
    var next = Object.assign({}, cur, patch || {});
    writeJsonSafe(SYNC_STATE_KEY, next);
    updateTopBarSyncIndicator();
    return next;
  }

  function loadTombstones() {
    var arr = readJsonSafe(TOMBSTONE_KEY, []);
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (x) { return x && typeof x.id === "string" && x.id; });
  }

  function recordTombstone(id) {
    var cleanId = String(id || "").trim();
    if (!cleanId) return;
    var list = loadTombstones().filter(function (x) { return x.id !== cleanId; });
    list.unshift({ id: cleanId, deletedAt: Date.now() });
    if (list.length > 400) list = list.slice(0, 400);
    writeJsonSafe(TOMBSTONE_KEY, list);
    notifyLocalMutation("delete");
  }

  function mergeTombstones(a, b) {
    var map = {};
    (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).forEach(function (item) {
      if (!item || !item.id) return;
      var ts = Number(item.deletedAt) || 0;
      if (!map[item.id] || ts > map[item.id].deletedAt) {
        map[item.id] = { id: item.id, deletedAt: ts };
      }
    });
    return Object.keys(map)
      .map(function (k) { return map[k]; })
      .sort(function (x, y) { return y.deletedAt - x.deletedAt; })
      .slice(0, 400);
  }

  function stripTombstonedRecords(dataObj, tombstones) {
    if (!dataObj || typeof dataObj !== "object" || !Array.isArray(tombstones) || tombstones.length === 0) {
      return;
    }
    var deadMap = {};
    tombstones.forEach(function (t) {
      if (t && t.id) deadMap[t.id] = Number(t.deletedAt) || 0;
    });
    var filterArr = function (arr) {
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (item) {
        if (!item || !item.id || !deadMap[item.id]) return true;
        var itemTs = Number(item.updatedAt) || Number(item.createdAt) || 0;
        return itemTs > deadMap[item.id];
      });
    };
    dataObj.issues = filterArr(dataObj.issues);
    dataObj.compensations = filterArr(dataObj.compensations);
    dataObj.shiftHistory = filterArr(dataObj.shiftHistory);
    dataObj.shiftLogs = filterArr(dataObj.shiftLogs);
    dataObj.constructionSites = filterArr(dataObj.constructionSites);
    if (Array.isArray(dataObj.constructionActionLogs)) {
      dataObj.constructionActionLogs = filterArr(dataObj.constructionActionLogs);
    }
    dataObj.serviceAreaLogs = filterArr(dataObj.serviceAreaLogs);
    dataObj.underBridgeSites = filterArr(dataObj.underBridgeSites);
    dataObj.contacts = filterArr(dataObj.contacts);
    dataObj.studyDocs = filterArr(dataObj.studyDocs);
    dataObj.newsIdeas = filterArr(dataObj.newsIdeas);
    dataObj.tunnelChecks = filterArr(dataObj.tunnelChecks);
    dataObj.emergencyAssets = filterArr(dataObj.emergencyAssets);
    if (dataObj.controlZone && Array.isArray(dataObj.controlZone.records)) {
      dataObj.controlZone.records = filterArr(dataObj.controlZone.records);
    }
  }

  /**
   * 构建当前本机完整可同步快照（支持 sinceMs 增量裁剪用于微信极速分享）。
   * @param {{sinceMs?: number}} [opts]
   */
  function buildLocalSyncSnapshot(opts) {
    var sinceMs = opts && Number(opts.sinceMs) > 0 ? Number(opts.sinceMs) : 0;
    var cfg = loadConfig();
    var data = App.getData ? App.getData() : App.Storage.loadData();
    var payload = App.Storage.buildBackupPayload(
      data,
      App.getQuickTags ? App.getQuickTags() : App.Storage.loadQuickTags(),
      App.getShiftReminders ? App.getShiftReminders() : App.Storage.loadShiftReminders(),
      App.getVehicles ? App.getVehicles() : App.Storage.loadVehicles(),
      App.getWeekdayReminders ? App.getWeekdayReminders() : App.Storage.loadWeekdayReminders(),
      App.getServiceAreas ? App.getServiceAreas() : (App.Storage.loadServiceAreas ? App.Storage.loadServiceAreas() : [])
    );

    if (sinceMs > 0 && payload.data) {
      var recentOnly = function (arr) {
        if (!Array.isArray(arr)) return [];
        return arr.filter(function (x) {
          var ts = Number(x && (x.updatedAt || x.createdAt)) || 0;
          return !ts || ts >= sinceMs;
        });
      };
      payload.data = Object.assign({}, payload.data, {
        issues: recentOnly(payload.data.issues),
        compensations: recentOnly(payload.data.compensations),
        shiftHistory: recentOnly(payload.data.shiftHistory),
        shiftLogs: recentOnly(payload.data.shiftLogs),
        constructionSites: recentOnly(payload.data.constructionSites),
        constructionActionLogs: recentOnly(payload.data.constructionActionLogs),
        serviceAreaLogs: recentOnly(payload.data.serviceAreaLogs),
        underBridgeSites: recentOnly(payload.data.underBridgeSites),
        newsIdeas: recentOnly(payload.data.newsIdeas),
        tunnelChecks: recentOnly(payload.data.tunnelChecks)
      });
    }

    // 静默沙箱态下定向剔除事故/赔补偿数据，避免将示例推上云端或覆盖远端真实数据
    if (App && typeof App.isSilentSandbox === "function" && App.isSilentSandbox() && payload.data) {
      payload.data = Object.assign({}, payload.data, {
        issues: [],
        compensations: [],
        lastCompensationPlate: ""
      });
    }

    payload.syncProtocol = "luzheng-realtime-v1";
    payload.syncedAt = Date.now();
    payload.roomName = cfg.roomName;
    payload.deviceLabel = cfg.deviceLabel || (typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "终端");
    payload.tombstones = loadTombstones();
    payload.customDb = App.CustomDB && typeof App.CustomDB.exportPayload === "function" ? App.CustomDB.exportPayload() : null;
    payload.dutyExtras = {
      obstacleLogs: readJsonSafe("luzheng_obstacle_logs_v1", []),
      bridgeLogs: readJsonSafe("luzheng_bridge_logs_v1", []),
      monitorTemplates: readJsonSafe("luzheng_monitor_templates_v1", {})
    };
    payload.contactsExtras = {
      companyContactsLocal: readJsonSafe("luzheng_company_contacts_local_v1", null),
      companyContactOverrides: readJsonSafe("luzheng_company_contact_overrides_v1", null),
      teamGroups: readJsonSafe("luzheng_team_groups_v1", null)
    };
    if (cfg.syncShiftDraft) {
      var draft = readJsonSafe("luzheng_shift_draft", null);
      var dutySt = "";
      var clearedAt = 0;
      try {
        dutySt = String(global.localStorage.getItem("dutyStatus") || "");
        clearedAt = Number(global.localStorage.getItem(DRAFT_CLEARED_AT_KEY) || 0) || 0;
      } catch (_) {}
      if (draft && typeof draft === "object") {
        payload.liveShiftDraft = {
          dutyStatus: dutySt || "active",
          updatedAt: Number(draft._updatedAt) || Date.now(),
          clearedAt: clearedAt,
          draft: draft
        };
      } else if (dutySt === "idle" || clearedAt > 0) {
        // 明确上报「已归档/待接班」状态，防止云端残留的旧草稿覆盖本机或其它终端
        payload.liveShiftDraft = {
          dutyStatus: dutySt || "idle",
          updatedAt: clearedAt || Date.now(),
          clearedAt: clearedAt || Date.now(),
          draft: null
        };
      }
    }
    return (App.Storage && typeof App.Storage.stripImageFieldsDeep === "function")
      ? App.Storage.stripImageFieldsDeep(payload)
      : payload;
  }

  /**
   * 将远端或增量包快照无损合并至本机，绝不粗暴覆盖未同步新增项。
   * @param {object|string} incomingRaw
   * @returns {{added: number, updated: number, skipped: number}}
   */
  function applyIncomingSyncSnapshot(incomingRaw) {
    if (isMainDataProtected()) throw new Error("本机处于只读恢复保护，请从恢复横幅手动拉取云备份");
    var rawText = typeof incomingRaw === "string" ? incomingRaw : JSON.stringify(incomingRaw);
    var rawObj = typeof incomingRaw === "object" && incomingRaw ? incomingRaw : JSON.parse(rawText);
    if (!rawObj || typeof rawObj !== "object") {
      throw new Error("同步数据包格式无效");
    }

    suppressMutationHook = true;
    try {
      var parsed = App.Storage.parseBackupPayload(rawText);
      var localData = App.getData ? App.getData() : App.Storage.loadData();
      var merged = App.Storage.mergeBackupPayload(
        {
          data: localData,
          quickTags: App.getQuickTags ? App.getQuickTags() : App.Storage.loadQuickTags(),
          shiftReminders: App.getShiftReminders ? App.getShiftReminders() : App.Storage.loadShiftReminders(),
          vehicles: App.getVehicles ? App.getVehicles() : App.Storage.loadVehicles(),
          serviceAreas: App.getServiceAreas ? App.getServiceAreas() : (App.Storage.loadServiceAreas ? App.Storage.loadServiceAreas() : []),
          weekdayReminders: App.getWeekdayReminders ? App.getWeekdayReminders() : App.Storage.loadWeekdayReminders(),
          compQuickTags: App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : [],
          squadSettings: App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : null
        },
        parsed
      );

      // 合并墓碑并剔除已删除记录
      var mergedTombs = mergeTombstones(loadTombstones(), rawObj.tombstones);
      stripTombstonedRecords(merged.data, mergedTombs);

      // 静默沙箱态下定向保留本机已有真实事故/赔补偿数据，不向视图或云端暴露
      if (App && typeof App.isSilentSandbox === "function" && App.isSilentSandbox() && merged.data) {
        var localPersisted = App.Storage.loadData();
        merged.data.issues = Array.isArray(localPersisted.issues) ? localPersisted.issues : [];
        merged.data.compensations = Array.isArray(localPersisted.compensations) ? localPersisted.compensations : [];
        merged.data.lastCompensationPlate = localPersisted.lastCompensationPlate || "";
      }

      // 核心数据落盘后才更新墓碑和附属数据，写入失败由同步流程统一处理。
      if (!App.Storage.saveData(merged.data)) {
        throw new Error("云端数据未能保存到本机，请检查存储空间或权限后重试同步");
      }
      writeJsonSafe(TOMBSTONE_KEY, mergedTombs);
      var applied = { data: merged.data };
      if (App.Storage.saveQuickTags(merged.quickTags)) applied.quickTags = merged.quickTags;
      if (App.Storage.saveShiftReminders(merged.shiftReminders)) applied.shiftReminders = merged.shiftReminders;
      if (App.Storage.saveVehicles(merged.vehicles || [])) applied.vehicles = merged.vehicles || [];
      if (App.Storage.saveServiceAreas && App.Storage.saveServiceAreas(merged.serviceAreas || [])) applied.serviceAreas = merged.serviceAreas || [];
      if (App.Storage.saveCompQuickTags && Array.isArray(merged.compQuickTags)) {
        App.Storage.saveCompQuickTags(merged.compQuickTags);
      }
      if (App.Storage.saveSquadSettings && merged.squadSettings) {
        // 保留本机设备级值班模式锁定与密码不被外机覆盖，除非本机未配置
        var localSq = App.Storage.loadSquadSettings();
        if (localSq && localSq.dutyPhoneMode) {
          merged.squadSettings.dutyPhoneMode = localSq.dutyPhoneMode;
          merged.squadSettings.dutyPhonePassword = localSq.dutyPhonePassword;
        }
        App.Storage.saveSquadSettings(merged.squadSettings);
      }
      if (App.Storage.saveWeekdayReminders(merged.weekdayReminders)) applied.weekdayReminders = merged.weekdayReminders;

      // 合并自定义数据库
      if (rawObj.customDb && App.CustomDB && typeof App.CustomDB.mergePayload === "function") {
        var customDb = App.CustomDB.mergePayload(rawObj.customDb, "merge");
        if (customDb && customDb.lists && Array.isArray(customDb.lists.issueQuickTags)) {
          applied.quickTags = customDb.lists.issueQuickTags.slice();
        }
      }

      // 合并清障/桥涵明细与监控模板
      var dex = rawObj.dutyExtras;
      if (dex && typeof dex === "object") {
        var mergeExtraArr = function (key, inc) {
          if (!Array.isArray(inc)) return;
          var loc = readJsonSafe(key, []);
          var base = Array.isArray(loc) ? loc.slice() : [];
          var seen = new Set(base.map(function (x) { return x && x.id; }).filter(Boolean));
          inc.forEach(function (it) {
            if (it && (!it.id || !seen.has(it.id))) {
              if (it.id) seen.add(it.id);
              base.push(it);
            }
          });
          writeJsonSafe(key, base);
        };
        mergeExtraArr("luzheng_obstacle_logs_v1", dex.obstacleLogs);
        mergeExtraArr("luzheng_bridge_logs_v1", dex.bridgeLogs);
        if (dex.monitorTemplates && typeof dex.monitorTemplates === "object") {
          var locTpls = readJsonSafe("luzheng_monitor_templates_v1", {});
          var outTpls = Object.assign({}, locTpls);
          Object.keys(dex.monitorTemplates).forEach(function (tk) {
            var inList = Array.isArray(dex.monitorTemplates[tk]) ? dex.monitorTemplates[tk] : [];
            var bList = Array.isArray(outTpls[tk]) ? outTpls[tk].slice() : [];
            var seenT = new Set(bList.map(function (x) { return x && x.id; }).filter(Boolean));
            inList.forEach(function (t) {
              if (t && (!t.id || !seenT.has(t.id))) {
                if (t.id) seenT.add(t.id);
                bList.push(t);
              }
            });
            outTpls[tk] = bList;
          });
          writeJsonSafe("luzheng_monitor_templates_v1", outTpls);
        }
      }

      // 可选合并当班草稿（严格防归档复活：已归档清空的班次绝不被云端旧草稿写回）
      var cfg = loadConfig();
      if (cfg.syncShiftDraft && rawObj.liveShiftDraft) {
        var locDraft = readJsonSafe("luzheng_shift_draft", null);
        var locTs = locDraft ? (Number(locDraft._updatedAt) || 0) : 0;
        var locClearedAt = 0;
        var locDutySt = "";
        try {
          locClearedAt = Number(global.localStorage.getItem(DRAFT_CLEARED_AT_KEY) || 0) || 0;
          locDutySt = String(global.localStorage.getItem("dutyStatus") || "");
        } catch (_) {}
        var remLive = rawObj.liveShiftDraft;
        var remTs = Number(remLive.updatedAt) || 0;
        var remClearedAt = Number(remLive.clearedAt) || 0;

        if (!remLive.draft && (remLive.dutyStatus === "idle" || remClearedAt > 0)) {
          // 远端已归档待接班：若远端归档时间晚于本机草稿更新时间，同步回到待接班
          var effClear = remClearedAt || remTs;
          if (effClear > locTs && effClear >= locClearedAt) {
            try {
              global.localStorage.removeItem("luzheng_shift_draft");
              global.localStorage.setItem("dutyStatus", "idle");
              global.localStorage.setItem(DRAFT_CLEARED_AT_KEY, String(effClear));
            } catch (_) {}
          }
        } else if (remLive.draft) {
          // 仅当远端草稿明确晚于「本机草稿更新时间」且晚于「本机最近归档清空时间」时才允许合并
          var localGuardTs = Math.max(locTs, locClearedAt);
          var allowApply = remTs > localGuardTs && !(locDutySt === "idle" && !locDraft && locClearedAt >= remTs);
          if (allowApply) {
            writeJsonSafe("luzheng_shift_draft", remLive.draft);
            if (remLive.dutyStatus) {
              try { global.localStorage.setItem("dutyStatus", remLive.dutyStatus); } catch (_) {}
            }
          }
        }
      }

      if (typeof App.adoptMergedSyncData === "function") App.adoptMergedSyncData(applied);
      if (typeof App.queueStorageReload === "function") {
        App.queueStorageReload();
      } else if (typeof App.reloadStateFromStorage === "function") {
        App.reloadStateFromStorage({ skipIfEditingModal: true });
      }
      broadcastLocalBus("CLOUD_SYNCED");
      return merged.stats || { added: 0, updated: 0, skipped: 0 };
    } finally {
      suppressMutationHook = false;
    }
  }

  function canPull(cfg) {
    var c = cfg || loadConfig();
    if (!c.enabled) return false;
    if (c.provider === "gist") return Boolean(c.gistId);
    return Boolean(c.restUrl);
  }

  function canWrite(cfg) {
    var c = cfg || loadConfig();
    if (!c.enabled) return false;
    if (c.provider === "gist") return Boolean(c.gistId && c.gistToken);
    return Boolean(c.restUrl);
  }

  function isReadOnly(cfg) {
    var c = cfg || loadConfig();
    return canPull(c) && !canWrite(c);
  }

  function isConfigured(cfg) {
    return canPull(cfg);
  }

  function createPrivateGist(token, roomName) {
    if (isMainDataProtected()) return Promise.reject(new Error("本机处于只读恢复保护，无法用本机数据创建同步库"));
    if (!global.fetch) return Promise.reject(new Error("当前环境不支持网络请求"));
    var initSnap = buildLocalSyncSnapshot();
    var filesObj = {};
    filesObj[GIST_FILENAME] = { content: JSON.stringify(initSnap) };
    return fetchWithTimeout("https://api.github.com/gists", {
      method: "POST",
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        description: "路政工作台实时云同步私有库 - " + (roomName || "默认中队"),
        public: false,
        files: filesObj
      })
    }, SYNC_FETCH_TIMEOUT_MS).then(function (resp) {
      if (!resp.ok) {
        throw new Error("创建 Gist 失败（HTTP " + resp.status + "），请检查 Token 是否勾选 gist 权限");
      }
      return resp.json();
    }).then(function (data) {
      if (!data || !data.id) throw new Error("未获取到新建 Gist ID");
      return String(data.id);
    });
  }

  function fetchRemoteSnapshot(cfg) {
    if (!global.fetch) return Promise.reject(new Error("当前环境不支持 fetch"));
    if (cfg.provider === "gist") {
      var url = "https://api.github.com/gists/" + encodeURIComponent(cfg.gistId) + "?_t=" + Date.now();
      var gHeaders = { "Accept": "application/vnd.github+json" };
      if (cfg.gistToken) {
        gHeaders["Authorization"] = "Bearer " + cfg.gistToken;
      }
      return fetchWithTimeout(url, {
        method: "GET",
        cache: "no-store",
        headers: gHeaders
      }, SYNC_FETCH_TIMEOUT_MS).then(function (resp) {
        if (!resp.ok) {
          if (resp.status === 403) {
            throw new Error("拉取受限（HTTP 403，可能触发 GitHub 未认证频率限制，请稍后重试或切回前台手动拉取）");
          }
          if (resp.status === 404) {
            throw new Error("未找到对应 Gist（HTTP 404），请核对 Gist ID");
          }
          throw new Error("云端拉取失败（HTTP " + resp.status + "）");
        }
        return resp.json();
      }).then(function (gist) {
        var file = gist && gist.files && (gist.files[GIST_FILENAME] || gist.files[Object.keys(gist.files)[0]]);
        if (!file) return null;
        if (file.truncated && file.raw_url) {
          return fetchWithTimeout(file.raw_url, { method: "GET", cache: "no-store" }, SYNC_FETCH_TIMEOUT_MS)
            .then(function (rawResp) {
              if (!rawResp.ok) throw new Error("拉取完整 raw_url 失败（HTTP " + rawResp.status + "）");
              return rawResp.text();
            })
            .then(function (rawTxt) {
              return rawTxt && rawTxt.trim() ? JSON.parse(rawTxt) : null;
            });
        }
        if (!file.content) return null;
        return JSON.parse(file.content);
      });
    }

    var headers = { "Accept": "application/json" };
    if (cfg.restToken) headers["Authorization"] = "Bearer " + cfg.restToken;
    var sep = cfg.restUrl.indexOf("?") === -1 ? "?" : "&";
    return fetchWithTimeout(cfg.restUrl + sep + "_t=" + Date.now(), {
      method: "GET",
      cache: "no-store",
      headers: headers
    }, SYNC_FETCH_TIMEOUT_MS).then(function (resp) {
      if (resp.status === 404) return null;
      if (!resp.ok) throw new Error("接口拉取失败（HTTP " + resp.status + "）");
      return resp.text();
    }).then(function (txt) {
      if (!txt || !txt.trim() || txt.trim() === "null") return null;
      return JSON.parse(txt);
    });
  }

  function isMainDataProtected() {
    return App.Storage && typeof App.Storage.isMainDataProtected === "function" && App.Storage.isMainDataProtected();
  }

  function fetchRecoverySnapshot() {
    var cfg = loadConfig();
    if (!isMainDataProtected() || !canPull(cfg)) return Promise.reject(new Error("请先配置云同步来源，或选择本地备份"));
    return fetchRemoteSnapshot(cfg);
  }

  function pushRemoteSnapshot(cfg, snapshot) {
    if (isMainDataProtected()) return Promise.reject(new Error("本机处于只读恢复保护，已暂停云同步"));
    if (!global.fetch) return Promise.reject(new Error("当前环境不支持 fetch"));
    if (cfg.provider === "gist" && !cfg.gistToken) {
      return Promise.reject(new Error(READONLY_TIP));
    }
    var bodyStr = JSON.stringify(snapshot);
    if (cfg.provider === "gist") {
      var filesObj = {};
      filesObj[GIST_FILENAME] = { content: bodyStr };
      return fetchWithTimeout("https://api.github.com/gists/" + encodeURIComponent(cfg.gistId), {
        method: "PATCH",
        headers: {
          "Accept": "application/vnd.github+json",
          "Authorization": "Bearer " + cfg.gistToken,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ files: filesObj })
      }, SYNC_FETCH_TIMEOUT_MS).then(function (resp) {
        if (!resp.ok) {
          var e = new Error("云端推送失败（HTTP " + resp.status + "）");
          e.status = resp.status;
          throw e;
        }
        return true;
      });
    }

    var headers = { "Content-Type": "application/json", "Accept": "application/json" };
    if (cfg.restToken) headers["Authorization"] = "Bearer " + cfg.restToken;
    return fetchWithTimeout(cfg.restUrl, {
      method: "PUT",
      headers: headers,
      body: bodyStr
    }, SYNC_FETCH_TIMEOUT_MS).then(function (resp) {
      if (!resp.ok) {
        var e2 = new Error("接口推送失败（HTTP " + resp.status + "）");
        e2.status = resp.status;
        throw e2;
      }
      return true;
    });
  }

  /**
   * 执行一次完整的「先拉取增量合并 → 再推送最新全集」双向同步事务。
   * @param {{direction?: "both"|"pull", silent?: boolean}} [opts]
   */
  function syncNow(opts) {
    if (isMainDataProtected()) return Promise.resolve({ ok: false, recoveryRequired: true, error: "本机处于只读恢复保护，已暂停云同步" });
    var options = opts || {};
    var cfg = loadConfig();
    if (!canPull(cfg)) {
      return Promise.resolve({ ok: false, skipped: true });
    }
    var readOnly = isReadOnly(cfg);
    if (readOnly && options.direction !== "pull") {
      if (!options.silent && App.UI) {
        App.UI.showToast(READONLY_TIP, "warning");
      }
      return Promise.resolve({ ok: false, readOnly: true, error: READONLY_TIP });
    }
    if (isSyncingNow) {
      return Promise.resolve({ ok: false, busy: true });
    }
    // 后台静默同步遵守指数退避冷却，防止隧道边缘弱网反复重发耗电卡顿；手动触发不受冷却限制
    if (options.silent && nextRetryAllowedAt > Date.now()) {
      return Promise.resolve({ ok: false, backoff: true });
    }
    if (global.navigator && global.navigator.onLine === false) {
      if (!readOnly && options.direction !== "pull") setDirtyFlag(true);
      saveSyncState({
        pendingPush: loadSyncState().pendingPush || (!readOnly && options.direction !== "pull"),
        lastError: "当前处于离线状态，恢复网络后将自动同步"
      });
      if (!options.silent && App.UI) App.UI.showToast(readOnly ? "当前离线，暂无法拉取云端数据" : "当前离线，改动已进入待同步队列", "warning");
      return Promise.resolve({ ok: false, offline: true });
    }

    isSyncingNow = true;
    updateTopBarSyncIndicator();

    var mergeStats = { added: 0, updated: 0, skipped: 0 };
    var remoteDevice = "";
    var syncStartSeq = localChangeSeq;
    var uploadSeq;

    function pushCurrentSnapshot() {
      // 遇并发冲突时会重建快照，确认序号必须对应实际上传的版本。
      uploadSeq = localChangeSeq;
      return pushRemoteSnapshot(cfg, buildLocalSyncSnapshot());
    }

    return fetchRemoteSnapshot(cfg)
      .then(function (remoteSnap) {
        if (remoteSnap && typeof remoteSnap === "object") {
          remoteDevice = String(remoteSnap.deviceLabel || "");
          mergeStats = applyIncomingSyncSnapshot(remoteSnap);
        }
        if (readOnly || (options.direction === "pull" && !loadSyncState().pendingPush)) {
          return false;
        }
        return pushCurrentSnapshot().catch(function (pushErr) {
          var st = pushErr && Number(pushErr.status);
          // 遇 409 / 412 / SHA 并发冲突时，自动执行 1 次 pull -> 按 slotKey LWW 合并 -> push
          if (st === 409 || st === 412) {
            return fetchRemoteSnapshot(cfg).then(function (retrySnap) {
              if (retrySnap && typeof retrySnap === "object") {
                mergeStats = applyIncomingSyncSnapshot(retrySnap);
              }
              return pushCurrentSnapshot();
            });
          }
          throw pushErr;
        });
      })
      .then(function (pushed) {
        isSyncingNow = false;
        consecutiveFailures = 0;
        nextRetryAllowedAt = 0;
        var currentState = loadSyncState();
        var hasNewerChanges = pushed && uploadSeq !== localChangeSeq;
        if (pushed && !hasNewerChanges) setDirtyFlag(false);
        var now = Date.now();
        saveSyncState({
          lastSyncAt: now,
          lastPullAt: now,
          lastPushAt: pushed ? now : currentState.lastPushAt,
          pendingPush: pushed ? hasNewerChanges : currentState.pendingPush,
          lastError: "",
          lastDevice: remoteDevice || loadSyncState().lastDevice
        });
        if (hasNewerChanges) schedulePendingPush();
        if (!options.silent && App.UI) {
          var changeTxt = (mergeStats.added + mergeStats.updated) > 0
            ? "（拉取新增 " + mergeStats.added + " / 更新 " + mergeStats.updated + "）"
            : "";
          App.UI.showToast((readOnly ? "只读拉取合并成功" : "云端实时同步成功") + changeTxt +
            (hasNewerChanges ? "，新改动待同步" : ""), "success");
        }
        return { ok: true, readOnly: readOnly, stats: mergeStats };
      })
      .catch(function (err) {
        isSyncingNow = false;
        consecutiveFailures = Math.min(6, consecutiveFailures + 1);
        var delayMs = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * Math.pow(2, consecutiveFailures - 1));
        nextRetryAllowedAt = Date.now() + delayMs;
        var msg = (err && err.message) ? String(err.message) : "网络同步异常";
        if (!readOnly && options.direction !== "pull") setDirtyFlag(true);
        saveSyncState({
          pendingPush: loadSyncState().pendingPush || (!readOnly && options.direction !== "pull"),
          lastError: msg
        });
        if (localChangeSeq !== syncStartSeq) schedulePendingPush();
        if (!options.silent && App.UI) {
          App.UI.showToast(msg, "warning");
        }
        return { ok: false, error: msg, backoffMs: delayMs };
      });
  }

  function broadcastLocalBus(reason) {
    if (!bc) return;
    try {
      bc.postMessage({ tabId: TAB_ID, ts: Date.now(), reason: reason || "MUTATION" });
    } catch (_) {}
  }

  function schedulePendingPush() {
    if (pushTimer) global.clearTimeout(pushTimer);
    pushTimer = global.setTimeout(function () {
      pushTimer = null;
      if (canWrite(loadConfig()) && loadSyncState().pendingPush) {
        syncNow({ direction: "both", silent: true });
      }
    }, Math.max(1800, nextRetryAllowedAt - Date.now()));
  }

  /**
   * 任意业务写操作后调用：同机多标签页立即广播 + 云端防抖 1.8 秒自动增量同步。
   * @param {string} [source]
   */
  function notifyLocalMutation(source) {
    if (suppressMutationHook || isMainDataProtected()) return;
    broadcastLocalBus(source || "MUTATION");

    var cfg = loadConfig();
    if (!canWrite(cfg)) return;

    localChangeSeq += 1;
    setDirtyFlag(true);
    saveSyncState({ pendingPush: true });
    schedulePendingPush();
  }

  function restartPolling() {
    if (pollTimer) {
      global.clearInterval(pollTimer);
      pollTimer = null;
    }
    var cfg = loadConfig();
    if (!canPull(cfg) || cfg.pollSeconds <= 0) return;
    var ro = isReadOnly(cfg);
    if (ro && cfg.pollSeconds < 120) return;
    pollTimer = global.setInterval(function () {
      if (global.document && global.document.visibilityState && global.document.visibilityState !== "visible") {
        return;
      }
      var st = loadSyncState();
      syncNow({ direction: (!ro && st.pendingPush) ? "both" : "pull", silent: true });
    }, cfg.pollSeconds * 1000);
  }

  function formatShortTime(ts) {
    if (!ts) return "未同步";
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function updateTopBarSyncIndicator() {
    if (!global.document) return;
    var actionsBar = global.document.querySelector(".top-bar-actions");
    if (!actionsBar) return;
    var cfg = loadConfig();
    var existing = global.document.getElementById("sync-status-btn");
    if (!cfg.enabled) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    if (!existing) {
      existing = global.document.createElement("button");
      existing.id = "sync-status-btn";
      existing.type = "button";
      existing.className = "sync-top-pill";
      existing.addEventListener("click", function () {
        openSyncModal();
      });
      actionsBar.insertBefore(existing, actionsBar.firstChild);
    }
    var st = loadSyncState();
    var ro = isReadOnly(cfg);
    existing.textContent = "";
    var dot = global.document.createElement("span");
    var txt = global.document.createElement("span");
    if (isSyncingNow) {
      dot.className = "sync-dot is-syncing";
      txt.textContent = ro ? "拉取中" : "同步中";
    } else if (st.lastError) {
      dot.className = "sync-dot is-error";
      txt.textContent = ro ? "只读异常" : (st.pendingPush ? "待重传" : "同步异常");
    } else if (ro) {
      dot.className = "sync-dot is-syncing";
      txt.textContent = st.lastSyncAt ? "只读 " + formatShortTime(st.lastSyncAt) : "只读模式";
    } else if (st.pendingPush) {
      dot.className = "sync-dot is-pending";
      txt.textContent = "待同步";
    } else {
      dot.className = "sync-dot";
      txt.textContent = st.lastSyncAt ? formatShortTime(st.lastSyncAt) : "云同步";
    }
    existing.title = st.lastError || (
      (ro ? "只读模式（未填 Token，仅支持拉取）" : "云同步已开启") +
      " · 上次同步：" + (st.lastSyncAt ? App.Utils.formatDateTime(new Date(st.lastSyncAt)) : "尚未同步")
    );
    existing.appendChild(dot);
    existing.appendChild(txt);
  }

  /**
   * 免配置一键分享近期增量包（优先调用系统原生 Web Share API 直发微信/隔空投送，不支持则下载 JSON）。
   * @param {number} hoursWindow - 24 | 72 | 0(全量)
   */
  function shareDeltaPackage(hoursWindow) {
    var sinceMs = hoursWindow > 0 ? Date.now() - hoursWindow * 3600 * 1000 : 0;
    var snap = buildLocalSyncSnapshot({ sinceMs: sinceMs });
    var jsonStr = JSON.stringify(snap, null, 2);
    var tag = hoursWindow === 24 ? "24h增量" : (hoursWindow === 72 ? "3天增量" : "全量同步包");
    var fileName = "路政同步-" + tag + "-" + App.Utils.formatDateOnly(new Date()) + ".json";

    if (
      global.navigator &&
      typeof global.navigator.share === "function" &&
      typeof global.File === "function"
    ) {
      try {
        var file = new global.File([jsonStr], fileName, { type: "application/json" });
        if (!global.navigator.canShare || global.navigator.canShare({ files: [file] })) {
          return global.navigator.share({
            title: "路政工作台 · " + tag,
            text: "导入此文件可自动增量合并最新巡查与事件数据（不覆盖已有记录）",
            files: [file]
          }).then(function () {
            if (App.UI) App.UI.showToast("已唤起系统分享发送增量包", "success");
          }).catch(function () {});
        }
      } catch (_) {}
    }

    App.Utils.triggerBlobDownload(jsonStr, fileName, "application/json;charset=utf-8");
    if (App.UI) App.UI.showToast("已下载「" + tag + "」文件，可发微信供队友一键合并", "success");
    return Promise.resolve();
  }

  /**
   * 打开「实时数据同步中心」弹窗。
   */
  function openSyncModal() {
    var cfg = loadConfig();
    var st = loadSyncState();

    var body = document.createElement("div");
    body.className = "section-stack";

    // 1. 当前同步健康状态卡
    var statusCard = document.createElement("div");
    statusCard.className = "card";
    var stHead = document.createElement("div");
    stHead.className = "card-header";
    stHead.style.marginBottom = "6px";
    var stTitle = document.createElement("h3");
    stTitle.className = "card-title";
    stTitle.textContent = "多端实时同步状态";
    var curRo = isReadOnly(cfg);
    var badgeTone = !cfg.enabled ? "neutral" : (st.lastError ? "danger" : (curRo ? "info" : (st.pendingPush ? "warning" : "success")));
    var badgeText = !cfg.enabled ? "仅本机多窗口实时同步" : (isSyncingNow ? (curRo ? "拉取中…" : "同步中…") : (st.lastError ? "待重试" : (curRo ? "只读模式" : (st.pendingPush ? "有离线改动待传" : "云端实时在线"))));
    stHead.appendChild(stTitle);
    stHead.appendChild(App.UI.createBadge(badgeText, badgeTone));
    statusCard.appendChild(stHead);

    var stDesc = document.createElement("div");
    stDesc.className = "card-note";
    stDesc.style.margin = "0 0 8px";
    stDesc.textContent = curRo
      ? (
        "• 当前处于「只读模式」（已填 Gist ID、未填 GitHub Token），仅允许从云端拉取合并，不会向远端发起写入。\n" +
        "• 为避免触发 GitHub 未认证 REST API 限流（约 60 次/小时/IP），已停用 1.8 秒自动上云并建议仅在切回前台或每 120 秒拉取。" +
        (st.lastSyncAt ? ("\n• 最近拉取：" + App.Utils.formatDateTime(new Date(st.lastSyncAt)) + (st.lastDevice ? "（来源：" + st.lastDevice + "）" : "")) : "") +
        (st.lastError ? ("\n• 最近提示：" + st.lastError) : "")
      )
      : (
        "• 同设备多标签页已默认开启毫秒级 BroadcastChannel 实时同步。\n" +
        "• 开启下方「跨设备云端实时同步」后，带 Token 主控端将在 1.8 秒内自动增量上云；查看端只填 Gist ID 留空 Token 即可免密只读拉取。" +
        (st.lastSyncAt ? ("\n• 最近同步：" + App.Utils.formatDateTime(new Date(st.lastSyncAt)) + (st.lastDevice ? "（来源：" + st.lastDevice + "）" : "")) : "") +
        (st.lastError ? ("\n• 最近提示：" + st.lastError) : "")
      );
    statusCard.appendChild(stDesc);

    var syncBtnRow = document.createElement("div");
    syncBtnRow.className = "form-row-2";
    var syncNowBtn = document.createElement("button");
    syncNowBtn.type = "button";
    syncNowBtn.className = "btn btn-sm btn-primary btn-block";
    syncNowBtn.textContent = "立即双向同步一次";
    var pullOnlyBtn = document.createElement("button");
    pullOnlyBtn.type = "button";
    pullOnlyBtn.className = "btn btn-sm btn-outline btn-block";
    pullOnlyBtn.textContent = "仅从云端拉取合并";
    syncBtnRow.appendChild(syncNowBtn);
    syncBtnRow.appendChild(pullOnlyBtn);
    statusCard.appendChild(syncBtnRow);
    if (App.RealtimeDashboard && typeof App.RealtimeDashboard.openDashboardModal === "function") {
      var dashBtn = document.createElement("button");
      dashBtn.type = "button";
      dashBtn.className = "btn btn-sm btn-secondary btn-block";
      dashBtn.style.marginTop = "8px";
      dashBtn.textContent = "打开实时看板（只读试点）";
      dashBtn.addEventListener("click", function () {
        App.RealtimeDashboard.openDashboardModal();
      });
      statusCard.appendChild(dashBtn);
    }
    body.appendChild(statusCard);

    // 2. 免配置极速微信增量共享（无需配任何服务器即可秒同步）
    var quickCard = document.createElement("div");
    quickCard.className = "card";
    var qTitle = document.createElement("h3");
    qTitle.className = "card-title";
    qTitle.style.marginBottom = "4px";
    qTitle.textContent = "免配置 · 微信群 / 当面一键增量同步";
    var qSub = document.createElement("p");
    qSub.className = "text-muted";
    qSub.style.cssText = "margin:0 0 8px;font-size:12px;";
    qSub.textContent = "无需配置云密钥，直接提取近 24 小时增量变更发给微信群队友，对方点下方「导入增量包 / 粘贴同步码」自动无损合并。";
    quickCard.appendChild(qTitle);
    quickCard.appendChild(qSub);

    var qGrid = document.createElement("div");
    qGrid.className = "form-row-3";
    var share24Btn = document.createElement("button");
    share24Btn.type = "button";
    share24Btn.className = "btn btn-sm btn-secondary";
    share24Btn.textContent = "分享24h增量";
    share24Btn.addEventListener("click", function () { shareDeltaPackage(24); });

    var copyCodeBtn = document.createElement("button");
    copyCodeBtn.type = "button";
    copyCodeBtn.className = "btn btn-sm btn-outline";
    copyCodeBtn.textContent = "复制24h同步码";
    copyCodeBtn.addEventListener("click", function () {
      var snap = buildLocalSyncSnapshot({ sinceMs: Date.now() - 24 * 3600 * 1000 });
      App.Utils.copyText(JSON.stringify(snap)).then(function (ok) {
        App.UI.showToast(ok ? "已复制近 24 小时增量同步码，可微信发给队友粘贴合并" : "复制失败", ok ? "success" : "warning");
      });
    });

    var pasteCodeBtn = document.createElement("button");
    pasteCodeBtn.type = "button";
    pasteCodeBtn.className = "btn btn-sm btn-outline";
    pasteCodeBtn.textContent = "粘贴同步码合并";
    pasteCodeBtn.addEventListener("click", function () {
      openPasteSyncCodeDialog(function () {
        close();
      });
    });
    qGrid.appendChild(share24Btn);
    qGrid.appendChild(copyCodeBtn);
    qGrid.appendChild(pasteCodeBtn);
    quickCard.appendChild(qGrid);
    body.appendChild(quickCard);

    // 3. 跨设备云端实时同步配置卡
    var cloudCard = document.createElement("div");
    cloudCard.className = "card";
    var cTitle = document.createElement("h3");
    cTitle.className = "card-title";
    cTitle.style.marginBottom = "8px";
    cTitle.textContent = "跨设备云端实时同步配置（支持多手机 + 电脑）";
    cloudCard.appendChild(cTitle);

    var enableCb = document.createElement("input");
    enableCb.type = "checkbox";
    enableCb.className = "routine-checkbox";
    enableCb.style.marginTop = "0";
    enableCb.checked = cfg.enabled;
    var enableRow = document.createElement("label");
    enableRow.className = "inline-check-row";
    enableRow.style.marginBottom = "10px";
    var enableTxt = document.createElement("span");
    enableTxt.style.fontWeight = "700";
    enableTxt.textContent = "启用跨设备云端自动实时同步（顶栏显示实时同步状态胶囊）";
    enableRow.appendChild(enableCb);
    enableRow.appendChild(enableTxt);
    cloudCard.appendChild(enableRow);

    var provSwitch = document.createElement("div");
    provSwitch.className = "comp-mode-switch";
    provSwitch.style.marginBottom = "10px";
    var activeProv = cfg.provider;
    var gistBox = document.createElement("div");
    gistBox.className = "section-stack";
    var restBox = document.createElement("div");
    restBox.className = "section-stack";

    function syncProvTabs() {
      provSwitch.textContent = "";
      [
        { key: "gist", label: "GitHub 私有云（免费免建服）" },
        { key: "rest", label: "通用云接口（REST / Firebase / KV）" }
      ].forEach(function (p) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (activeProv === p.key ? " is-active" : "");
        b.textContent = p.label;
        b.addEventListener("click", function () {
          activeProv = p.key;
          syncProvTabs();
        });
        provSwitch.appendChild(b);
      });
      gistBox.style.display = activeProv === "gist" ? "" : "none";
      restBox.style.display = activeProv === "rest" ? "" : "none";
    }
    cloudCard.appendChild(provSwitch);

    // Gist 模式表单
    var gistTokenIn = document.createElement("input");
    gistTokenIn.type = "password";
    gistTokenIn.className = "form-control";
    gistTokenIn.autocomplete = "off";
    gistTokenIn.placeholder = "填入勾选了 gist 权限的 GitHub Token (ghp_...)";
    gistTokenIn.value = cfg.gistToken;

    var gistIdRow = document.createElement("div");
    gistIdRow.className = "search-row";
    var gistIdIn = document.createElement("input");
    gistIdIn.type = "text";
    gistIdIn.className = "form-control";
    gistIdIn.placeholder = "已有同步库 Gist ID，或点右侧一键创建";
    gistIdIn.value = cfg.gistId;
    var createGistBtn = document.createElement("button");
    createGistBtn.type = "button";
    createGistBtn.className = "btn btn-sm btn-secondary";
    createGistBtn.style.cssText = "flex-shrink:0;min-height:44px;";
    createGistBtn.textContent = "一键建私有库";
    createGistBtn.addEventListener("click", function () {
      var tk = gistTokenIn.value.trim();
      if (!tk) {
        App.UI.showToast("请先填写 GitHub Personal Access Token", "warning");
        gistTokenIn.focus();
        return;
      }
      createGistBtn.disabled = true;
      createGistBtn.textContent = "创建中…";
      createPrivateGist(tk, roomIn.value.trim())
        .then(function (newId) {
          gistIdIn.value = newId;
          enableCb.checked = true;
          App.UI.showToast("已创建私有同步库！把此 Gist ID 复制到其他设备即可实时互通", "success");
        })
        .catch(function (err) {
          App.UI.showToast((err && err.message) || "创建失败", "error");
        })
        .finally(function () {
          createGistBtn.disabled = false;
          createGistBtn.textContent = "一键建私有库";
        });
    });
    gistIdRow.appendChild(gistIdIn);
    gistIdRow.appendChild(createGistBtn);

    gistBox.appendChild(App.UI.createFormGroup("GitHub Token（仅存本机浏览器）", gistTokenIn));
    gistBox.appendChild(App.UI.createFormGroup("中队共享同步库 Gist ID（多机填同一个 ID）", gistIdRow));
    cloudCard.appendChild(gistBox);

    // REST 模式表单
    var restUrlIn = document.createElement("input");
    restUrlIn.type = "url";
    restUrlIn.className = "form-control";
    restUrlIn.placeholder = "如 https://xxx.firebaseio.com/squad3.json 或自建 KV 接口";
    restUrlIn.value = cfg.restUrl;
    var restTokenIn = document.createElement("input");
    restTokenIn.type = "password";
    restTokenIn.className = "form-control";
    restTokenIn.autocomplete = "off";
    restTokenIn.placeholder = "选填：Authorization Bearer 密钥";
    restTokenIn.value = cfg.restToken;
    restBox.appendChild(App.UI.createFormGroup("云端 JSON 读写地址（支持 GET 拉取 / PUT 写入）", restUrlIn));
    restBox.appendChild(App.UI.createFormGroup("接口访问令牌（选填）", restTokenIn));
    cloudCard.appendChild(restBox);

    syncProvTabs();

    // 公共房间名、终端名、心跳频率、当班草稿同步开关
    var metaRow = document.createElement("div");
    metaRow.className = "form-row-2";
    metaRow.style.marginTop = "10px";
    var roomIn = document.createElement("input");
    roomIn.type = "text";
    roomIn.className = "form-control";
    roomIn.placeholder = "如：三中队实时库";
    roomIn.value = cfg.roomName;
    var devIn = document.createElement("input");
    devIn.type = "text";
    devIn.className = "form-control";
    devIn.placeholder = "如：三中队值班手机 / 办公室电脑";
    devIn.value = cfg.deviceLabel;
    metaRow.appendChild(App.UI.createFormGroup("同步库名称", roomIn));
    metaRow.appendChild(App.UI.createFormGroup("本机终端标识", devIn));
    cloudCard.appendChild(metaRow);

    var pollSelect = document.createElement("select");
    pollSelect.className = "form-control";
    [
      { v: 15, l: "每 15 秒自动轮询（主控端高频准实时）" },
      { v: 30, l: "每 30 秒自动轮询（主控端推荐·省电均衡）" },
      { v: 60, l: "每 60 秒自动轮询（低功耗）" },
      { v: 120, l: "每 120 秒自动轮询（只读防限流推荐）" },
      { v: 0, l: "仅切回前台拉取（只读推荐·最省流量）" }
    ].forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = String(o.v);
      opt.textContent = o.l;
      pollSelect.appendChild(opt);
    });
    pollSelect.value = String(cfg.pollSeconds);
    var pollGroup = App.UI.createFormGroup("后台自动拉取频率", pollSelect);
    pollGroup.style.marginTop = "8px";
    cloudCard.appendChild(pollGroup);

    function syncAuthModeUi() {
      var isGist = activeProv === "gist";
      var hasTok = Boolean(gistTokenIn.value.trim());
      var roUi = isGist && !hasTok;
      createGistBtn.disabled = roUi;
      createGistBtn.style.opacity = roUi ? "0.48" : "";
      createGistBtn.title = roUi ? "只读模式（未填 Token）不支持建库" : "创建新的 GitHub 私有同步库";
      syncNowBtn.style.opacity = (roUi && enableCb.checked) ? "0.62" : "";
      syncNowBtn.title = roUi ? READONLY_TIP : "先拉取合并，再推送最新数据";
    }
    gistTokenIn.addEventListener("input", syncAuthModeUi);
    enableCb.addEventListener("change", syncAuthModeUi);
    syncAuthModeUi();

    var draftSyncCb = document.createElement("input");
    draftSyncCb.type = "checkbox";
    draftSyncCb.className = "routine-checkbox";
    draftSyncCb.style.marginTop = "0";
    draftSyncCb.checked = cfg.syncShiftDraft;
    var draftSyncRow = document.createElement("label");
    draftSyncRow.className = "inline-check-row";
    draftSyncRow.style.marginTop = "8px";
    var draftSyncTxt = document.createElement("span");
    draftSyncTxt.textContent = "同步当前未归档「当班执勤草稿」（方便中队电脑实时查看在途班次动态）";
    draftSyncRow.appendChild(draftSyncCb);
    draftSyncRow.appendChild(draftSyncTxt);
    cloudCard.appendChild(draftSyncRow);

    body.appendChild(cloudCard);

    function collectFormCfg() {
      return {
        enabled: Boolean(enableCb.checked),
        provider: activeProv,
        gistToken: gistTokenIn.value.trim(),
        gistId: gistIdIn.value.trim(),
        restUrl: restUrlIn.value.trim(),
        restToken: restTokenIn.value.trim(),
        roomName: roomIn.value.trim() || "默认中队同步库",
        deviceLabel: devIn.value.trim(),
        pollSeconds: Number(pollSelect.value),
        syncShiftDraft: Boolean(draftSyncCb.checked)
      };
    }

    syncNowBtn.addEventListener("click", function () {
      var saved = saveConfig(collectFormCfg());
      if (!canPull(saved)) {
        App.UI.showToast("请先勾选启用云同步并填写 Gist ID 或接口地址", "warning");
        return;
      }
      if (isReadOnly(saved)) {
        App.UI.showToast(READONLY_TIP, "warning");
        return;
      }
      syncNowBtn.disabled = true;
      syncNowBtn.textContent = "正在同步…";
      syncNow({ direction: "both", silent: false }).finally(function () {
        syncNowBtn.disabled = false;
        syncNowBtn.textContent = "立即双向同步一次";
      });
    });

    pullOnlyBtn.addEventListener("click", function () {
      var saved = saveConfig(collectFormCfg());
      if (!canPull(saved)) {
        App.UI.showToast("请先勾选启用云同步并填写 Gist ID 或接口地址", "warning");
        return;
      }
      pullOnlyBtn.disabled = true;
      pullOnlyBtn.textContent = "拉取中…";
      syncNow({ direction: "pull", silent: false }).finally(function () {
        pullOnlyBtn.disabled = false;
        pullOnlyBtn.textContent = "仅从云端拉取合并";
      });
    });

    var footer = document.createDocumentFragment();
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "取消";
    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "保存同步设置";
    footer.appendChild(closeBtn);
    footer.appendChild(saveBtn);

    var close = App.UI.openModal({
      title: "实时数据同步中心",
      bodyEl: body,
      footerEl: footer,
      closeOnBackdrop: false
    });
    closeBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      var next = saveConfig(collectFormCfg());
      close();
      if (isReadOnly(next)) {
        App.UI.showToast("已保存为只读查看模式（仅支持拉取，防限流已设为切回前台拉取）", "success");
        syncNow({ direction: "pull", silent: true });
      } else if (canWrite(next)) {
        syncNow({ direction: "both", silent: false });
      } else {
        App.UI.showToast("同步设置已保存", "success");
      }
    });
  }

  function openPasteSyncCodeDialog(onSuccess) {
    var box = document.createElement("div");
    box.className = "section-stack";
    var ta = document.createElement("textarea");
    ta.className = "form-control";
    ta.rows = 5;
    ta.placeholder = "在此粘贴队友发来的「24h 增量同步码」JSON 文本…";
    box.appendChild(App.UI.createFormGroup("粘贴增量同步码", ta, { required: true }));
    var f = document.createDocumentFragment();
    var cB = document.createElement("button");
    cB.type = "button";
    cB.className = "btn btn-outline";
    cB.textContent = "取消";
    var mB = document.createElement("button");
    mB.type = "button";
    mB.className = "btn btn-primary";
    mB.textContent = "立即增量合并";
    f.appendChild(cB);
    f.appendChild(mB);
    var closeSub = App.UI.openModal({ title: "粘贴增量同步码合并", bodyEl: box, footerEl: f });
    cB.addEventListener("click", closeSub);
    mB.addEventListener("click", function () {
      var txt = ta.value.trim();
      if (!txt) {
        App.UI.showToast("请先粘贴同步码", "warning");
        return;
      }
      try {
        var stats = applyIncomingSyncSnapshot(txt);
        closeSub();
        if (typeof onSuccess === "function") onSuccess();
        App.UI.showToast("增量合并成功：新增 " + stats.added + " 条，更新 " + stats.updated + " 条", "success");
      } catch (err) {
        App.UI.showToast((err && err.message) || "同步码格式无效", "error");
      }
    });
  }

  function init() {
    if (typeof global.BroadcastChannel === "function") {
      try {
        bc = new global.BroadcastChannel(CHANNEL_NAME);
        bc.onmessage = function (ev) {
          var msg = ev && ev.data;
          if (!msg || msg.tabId === TAB_ID) return;
          if (typeof App.queueStorageReload === "function") {
            App.queueStorageReload();
          } else if (typeof App.reloadStateFromStorage === "function") {
            App.reloadStateFromStorage({ skipIfEditingModal: true });
          }
        };
      } catch (_) {
        bc = null;
      }
    }

    if (global.addEventListener) {
      global.addEventListener("online", function () {
        // 恢复联网时重置退避冷却，若有待同步脏改动则立即静默补传
        consecutiveFailures = 0;
        nextRetryAllowedAt = 0;
        var cfg = loadConfig();
        var st = loadSyncState();
        if (canWrite(cfg) && (st.pendingPush || hasDirtyFlag())) {
          syncNow({ direction: "both", silent: true });
        }
      });
    }

    if (global.document && global.document.addEventListener) {
      global.document.addEventListener("visibilitychange", function () {
        if (global.document.visibilityState === "visible") {
          var cfg = loadConfig();
          if (canPull(cfg)) {
            var st = loadSyncState();
            syncNow({ direction: (!isReadOnly(cfg) && st.pendingPush) ? "both" : "pull", silent: true });
          }
        }
      });
    }

    updateTopBarSyncIndicator();
    restartPolling();
    var initCfg = loadConfig();
    if (canPull(initCfg)) {
      global.setTimeout(function () {
        var st = loadSyncState();
        syncNow({ direction: (!isReadOnly(initCfg) && st.pendingPush) ? "both" : "pull", silent: true });
      }, 900);
    }
  }

  App.Sync = {
    SYNC_CFG_KEY: SYNC_CFG_KEY,
    SYNC_DIRTY_KEY: SYNC_DIRTY_KEY,
    SYNC_FETCH_TIMEOUT_MS: SYNC_FETCH_TIMEOUT_MS,
    TOMBSTONE_KEY: TOMBSTONE_KEY,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    loadSyncState: loadSyncState,
    hasDirtyFlag: hasDirtyFlag,
    canPull: canPull,
    canWrite: canWrite,
    isReadOnly: isReadOnly,
    recordTombstone: recordTombstone,
    buildLocalSyncSnapshot: buildLocalSyncSnapshot,
    applyIncomingSyncSnapshot: applyIncomingSyncSnapshot,
    notifyLocalMutation: notifyLocalMutation,
    syncNow: syncNow,
    fetchRecoverySnapshot: fetchRecoverySnapshot,
    shareDeltaPackage: shareDeltaPackage,
    updateTopBarSyncIndicator: updateTopBarSyncIndicator,
    openSyncModal: openSyncModal,
    init: init
  };
})(window);
