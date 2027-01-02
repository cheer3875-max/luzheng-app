(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TAB_ORDER = ["issues", "routine", "shift-stats", "study", "contacts"];
  const THEME_MODE_KEY = "luzheng_theme_mode";
  const THEME_CYCLE = ["auto", "light", "dark"];
  const UI_SCALE_KEY = "luzheng_ui_scale_v1";
  const UI_SCALE_LOCK_KEY = "luzheng_ui_scale_locked_v1";
  const UI_SCALE_MIN = 0.8;
  const UI_SCALE_MAX = 1.2;
  const UI_SCALE_PRESETS = [
    { value: 0.85, label: "85% 紧凑" },
    { value: 0.9, label: "90% 偏小" },
    { value: 0.95, label: "95%" },
    { value: 1, label: "100% 标准" },
    { value: 1.1, label: "110% 偏大" },
    { value: 1.2, label: "120% 大字" }
  ];

  function normalizeUiScale(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < UI_SCALE_MIN || num > UI_SCALE_MAX) {
      return 1;
    }
    return Math.round(num * 20) / 20;
  }

  function loadUiScale() {
    try {
      return normalizeUiScale(global.localStorage.getItem(UI_SCALE_KEY));
    } catch (_) {
      return 1;
    }
  }

  function applyUiScale(scale) {
    const s = normalizeUiScale(scale);
    const root = document.documentElement;
    if (!root) return s;
    root.style.setProperty("--ui-scale", String(s));
    if (Math.abs(s - 1) > 0.001) {
      root.setAttribute("data-ui-scaled", "1");
    } else {
      root.removeAttribute("data-ui-scaled");
    }
    return s;
  }

  function setUiScale(scale) {
    const s = applyUiScale(scale);
    try {
      global.localStorage.setItem(UI_SCALE_KEY, String(s));
    } catch (_) {}
    return s;
  }

  function loadUiScaleLocked() {
    try {
      return global.localStorage.getItem(UI_SCALE_LOCK_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function setUiScaleLocked(locked) {
    const val = Boolean(locked);
    try {
      global.localStorage.setItem(UI_SCALE_LOCK_KEY, val ? "1" : "0");
    } catch (_) {}
    return val;
  }

  App.DisplayScale = {
    KEY: UI_SCALE_KEY,
    LOCK_KEY: UI_SCALE_LOCK_KEY,
    get: loadUiScale,
    set: setUiScale,
    apply: applyUiScale,
    isLocked: loadUiScaleLocked,
    setLocked: setUiScaleLocked
  };

  const TAB_SUBTITLES = {
    issues: "事件跟踪 · 进展闭环与交接导入",
    routine: "固定工作 · 外业清单、建控区与桥下空间",
    "shift-stats": "当班巡查 · 班次交接、施工与服务区",
    study: "文件通知 · 政策文件与 PDF 全文检索",
    contacts: "联系人 · 协作单位、公司通讯录与村委负责人"
  };

  // 定期备份提醒阈值（7 天，贴合值班手机单机流转安全留档节奏）
  const BACKUP_REMINDER_DAYS = 7;

  // 应用统一版本号（遵循语义化版本：大版本 X.0.0 / 中版本 X.Y.0 / 小版本 X.Y.Z，与 sw.js CACHE_NAME 保持同步）
  // major: true（或 type: "major"）= 大版本更新（首次升级后弹一次 What's New 提醒）；minor/patch 不弹窗
  const LAST_SEEN_VERSION_KEY = "luzheng_last_seen_version";
  const FULL_MODE_SESSION_KEY = "lz_full_mode_unlocked_v1";

  function isFullModeUnlocked() {
    try {
      return global.localStorage.getItem(FULL_MODE_SESSION_KEY) === "1";
    } catch (_) {
      return false;
    }
  }
  function isSilentSandbox() {
    return !isFullModeUnlocked();
  }
  function syncSandboxBodyClass() {
    if (global.document && global.document.body && global.document.body.classList) {
      global.document.body.classList.toggle("lz-silent-sandbox", isSilentSandbox());
    }
  }
  function runSilentCasePiiPurge() {
    if (isSilentSandbox()) return false;
    if (!App.Storage || typeof App.Storage.purgeExpiredCasePII !== "function") return false;
    if (!state || !state.data) return false;
    const res = App.Storage.purgeExpiredCasePII(state.data, Date.now());
    if (res && res.changed) {
      state.data = res.data;
      if (App.ImageStore && typeof App.ImageStore.deleteCaseDocImagesByCase === "function") {
        (res.purgedCompIds || []).forEach(function (cid) {
          App.ImageStore.deleteCaseDocImagesByCase(cid).catch(function () {});
        });
      }
      App.Storage.saveData(state.data);
      return true;
    }
    return false;
  }
  App.isFullModeUnlocked = isFullModeUnlocked;
  App.isSilentSandbox = isSilentSandbox;
  App.syncSandboxBodyClass = syncSandboxBodyClass;
  App.runSilentCasePiiPurge = runSilentCasePiiPurge;
  const changelogData = (App.Data && App.Data.Changelog) || {};
  const APP_VERSION = changelogData.APP_VERSION || App.APP_VERSION || "v2.2.3";
  const CHANGELOG = Array.isArray(changelogData.CHANGELOG) ? changelogData.CHANGELOG : (Array.isArray(App.CHANGELOG) ? App.CHANGELOG : []);
  App.APP_VERSION = APP_VERSION;
  App.CHANGELOG = CHANGELOG;

  let state = {
    activeTab: "shift-stats",
    data: null,
    quickTags: [],
    shiftReminders: null,
    vehicles: [],
    serviceAreas: [],
    weekdayReminders: null,
    themeMode: "auto",
    deferredInstallPrompt: null
  };

  /**
   * 读取用户保存的主题模式偏好（auto / light / dark），默认 auto。
   * @returns {"auto"|"light"|"dark"} 主题模式
   */
  function loadThemeMode() {
    try {
      const saved = global.localStorage.getItem(THEME_MODE_KEY);
      if (saved === "light" || saved === "dark" || saved === "auto") {
        return saved;
      }
    } catch (_) {
      // 忽略隐私模式读取异常
    }
    return "auto";
  }

  /**
   * 根据主题模式与当前时间计算实际应用的主题（auto 模式下 07:00-18:59 浅色，19:00-次日06:59 深色）。
   * @param {"auto"|"light"|"dark"} mode - 主题模式
   * @param {Date} [nowDate=new Date()] - 参考时间
   * @returns {"light"|"dark"} 实际主题
   */
  function resolveTheme(mode, nowDate) {
    if (mode === "light" || mode === "dark") {
      return mode;
    }
    const d = nowDate instanceof Date ? nowDate : new Date();
    const hour = d.getHours();
    return hour >= 7 && hour < 19 ? "light" : "dark";
  }

  /**
   * 渲染顶部圆形主题切换按钮的图标与提示文案。
   * @param {"auto"|"light"|"dark"} mode - 当前主题模式
   * @param {"light"|"dark"} resolved - 实际生效主题
   * @returns {void}
   */
  function updateThemeToggleButton(mode, resolved) {
    const btn = document.getElementById("theme-toggle-btn");
    if (!btn) {
      return;
    }
    if (mode === "light") {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="4"/>' +
        '<line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/>' +
        '<line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/>' +
        '<line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>' +
        '<line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/>' +
        "</svg>";
      btn.title = "主题：浅色模式（点击切换深色）";
      btn.setAttribute("aria-label", "当前浅色模式，点击切换深色模式");
    } else if (mode === "dark") {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>' +
        "</svg>";
      btn.title = "主题：深色模式（点击切换自动）";
      btn.setAttribute("aria-label", "当前深色模式，点击切换自动模式");
    } else {
      btn.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9"/>' +
        '<path d="M9 16l3-8 3 8"/>' +
        '<line x1="10.2" y1="13.2" x2="13.8" y2="13.2"/>' +
        "</svg>";
      btn.title = "主题：自动模式（当前" + (resolved === "dark" ? "深色" : "浅色") + "，07:00浅色/19:00深色）";
      btn.setAttribute("aria-label", "当前自动主题模式，点击切换浅色模式");
    }
  }

  /**
   * 应用主题至 documentElement[data-theme] 并同步浏览器状态栏 theme-color。
   * @param {Date} [nowDate=new Date()] - 可选参考时间
   * @returns {"light"|"dark"} 生效主题
   */
  function applyTheme(nowDate) {
    const resolved = resolveTheme(state.themeMode, nowDate);
    document.documentElement.setAttribute("data-theme", resolved);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", resolved === "dark" ? "#0F172A" : "#1D4ED8");
    }
    updateThemeToggleButton(state.themeMode, resolved);
    return resolved;
  }

  /**
   * 循环切换主题模式（auto -> light -> dark -> auto）并持久化至 localStorage。
   * @returns {void}
   */
  function cycleThemeMode() {
    const idx = THEME_CYCLE.indexOf(state.themeMode);
    const nextMode = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    state.themeMode = nextMode;
    try {
      global.localStorage.setItem(THEME_MODE_KEY, nextMode);
    } catch (_) {
      // 忽略写入异常
    }
    const resolved = applyTheme();
    const msgMap = {
      auto: "主题：自动模式（当前" + (resolved === "dark" ? "深色" : "浅色") + "）",
      light: "主题：强制浅色模式",
      dark: "主题：强制深色模式"
    };
    if (App.UI && typeof App.UI.showToast === "function") {
      App.UI.showToast(msgMap[nextMode], "info", { duration: 1600, key: "theme-mode-toast" });
    }
  }

  App.Theme = {
    THEME_MODE_KEY: THEME_MODE_KEY,
    resolveTheme: resolveTheme,
    applyTheme: applyTheme,
    cycleThemeMode: cycleThemeMode
  };

  /**
   * 获取当前内存中的全部业务数据。
   * @returns {object} 业务数据对象
   */
  App.getData = function () {
    return state.data;
  };

  /**
   * 获取当前自定义快捷标签列表。
   * @returns {string[]} 快捷标签数组
   */
  App.getQuickTags = function () {
    return state.quickTags;
  };

  /**
   * 更新并持久化自定义快捷标签（独立 localStorage 键）。
   * @param {string[]} nextTags - 新的标签列表
   * @returns {void}
   */
  App.setQuickTags = function (nextTags) {
    state.quickTags = nextTags;
    App.Storage.saveQuickTags(nextTags);
  };

  /**
   * 获取三班次自定义工作侧重点提醒。
   * @returns {{morning: string[], middle: string[], night: string[]}} 班次提醒对象
   */
  App.getShiftReminders = function () {
    if (!state.shiftReminders) {
      state.shiftReminders = App.Storage.createEmptyShiftReminders();
    }
    return state.shiftReminders;
  };

  /**
   * 更新并持久化三班次自定义工作侧重点提醒（独立 localStorage 键）。
   * @param {{morning: string[], middle: string[], night: string[]}} nextReminders - 新的提醒对象
   * @returns {void}
   */
  App.setShiftReminders = function (nextReminders) {
    state.shiftReminders = nextReminders;
    App.Storage.saveShiftReminders(nextReminders);
  };

  /**
   * 获取常用车辆列表（独立 localStorage 键 luzheng_vehicles）。
   * @returns {Array<{id: string, name: string}>} 常用车辆列表
   */
  App.getVehicles = function () {
    return Array.isArray(state.vehicles) ? state.vehicles : [];
  };
  App.getPiiWhitelistPlates = function () {
    const scope = App.ProjectConfig?.getScopeFilter?.();
    return App.getVehicles().filter(vehicle => vehicle && (!scope || !App.ProjectConfig?.matchesScope ||
      App.ProjectConfig.matchesScope(vehicle, scope))).map(vehicle => vehicle.plateNo || vehicle.plate || vehicle.name).filter(Boolean);
  };

  /**
   * 更新并持久化常用车辆列表。
   * @param {Array<{id: string, name: string}>} nextVehicles - 新的车辆列表
   * @returns {void}
   */
  App.setVehicles = function (nextVehicles) {
    state.vehicles = Array.isArray(nextVehicles) ? nextVehicles : [];
    App.Storage.saveVehicles(state.vehicles);
  };

  /**
   * 获取常用服务区/停车区列表（独立 localStorage 键 luzheng_service_areas）。
   * @returns {Array<{id: string, name: string, stake: string, direction: string}>} 服务区列表
   */
  App.getServiceAreas = function () {
    return Array.isArray(state.serviceAreas) ? state.serviceAreas : [];
  };

  /**
   * 更新并持久化常用服务区列表。
   * @param {Array<object>} nextAreas - 新的服务区列表
   * @returns {void}
   */
  App.setServiceAreas = function (nextAreas) {
    state.serviceAreas = Array.isArray(nextAreas) ? nextAreas : [];
    if (App.Storage && App.Storage.saveServiceAreas) {
      App.Storage.saveServiceAreas(state.serviceAreas);
    }
  };

  /**
   * 获取星期一至星期日固定日工作提醒（独立 localStorage 键 luzheng_weekday_reminders）。
   * @returns {Record<string, string[]>} 固定日提醒对象
   */
  App.getWeekdayReminders = function () {
    if (!state.weekdayReminders) {
      state.weekdayReminders = App.Storage.createEmptyWeekdayReminders();
    }
    return state.weekdayReminders;
  };

  /**
   * 更新并持久化星期一至星期日固定日工作提醒。
   * @param {Record<string, string[]>} nextMap - 新的固定日提醒对象
   * @returns {void}
   */
  App.setWeekdayReminders = function (nextMap) {
    state.weekdayReminders = nextMap;
    App.Storage.saveWeekdayReminders(nextMap);
  };

  /**
   * 切换主视图到指定模块并回到页面顶部。
   * @param {string} tabName - 模块键名（含底部 5 Tab 及 shift-stats）
   * @returns {void}
   */
  function isDutyGateLocked() {
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    if (!cfg || !cfg.dutyPhoneMode) {
      return false;
    }
    try {
      return global.localStorage.getItem("dutyStatus") !== "active";
    } catch (_) {
      return false;
    }
  }

  App.navigateTo = function (tabName) {
    if (!tabName) {
      return;
    }
    if (tabName !== "shift-stats" && isDutyGateLocked()) {
      App.UI.showToast("值班手机模式：请先完成接班并开始巡查后再使用其他功能", "warning");
      return;
    }
    if (tabName !== state.activeTab) {
      state.activeTab = tabName;
      App.renderCurrentTab();
    }
    global.scrollTo(0, 0);
  };

  /**
   * 持久化业务数据并刷新当前页面、紧急角标与备份提醒红点。
   * @returns {boolean} 主业务数据是否已保存
   */
  App.commitData = function (options) {
    // 存储层已显示失败原因，保留当前页面和内存中的编辑供重试。
    if (!App.Storage.saveData(state.data)) return false;
    if (viewStorageSnapshot) {
      const latest = readViewStorage([App.Storage.DATA_KEY]);
      if (latest) viewStorageSnapshot.set(App.Storage.DATA_KEY, latest.get(App.Storage.DATA_KEY));
    }
    updateUrgentBadge();
    updateBackupReminderDot();
    if (!options || !options.skipRender) App.renderCurrentTab();
    if (App.Sync && typeof App.Sync.notifyLocalMutation === "function") {
      App.Sync.notifyLocalMutation("commit");
    }
    return true;
  };

  let viewStorageSnapshot = null;
  let pendingStorageReload = false;
  let storageReloadTimer = null;

  function getViewStorageKeys() {
    const store = App.Storage;
    return [store.DATA_KEY, store.QUICK_TAGS_KEY, store.COMP_QUICK_TAGS_KEY, store.SHIFT_REMINDERS_KEY,
      store.VEHICLES_KEY, store.SERVICE_AREAS_KEY, store.WEEKDAY_REMINDERS_KEY, store.SQUAD_SETTINGS_KEY,
      store.SHIFT_DRAFT_KEY, "dutyStatus", "luzheng_obstacle_logs_v1", "luzheng_bridge_logs_v1",
      "luzheng_monitor_templates_v1", App.CustomDB && App.CustomDB.STORAGE_KEY].filter(Boolean);
  }

  function readViewStorage(keys) {
    try {
      const out = new Map();
      keys.forEach(function (key) {
        let raw = global.localStorage.getItem(key);
        if (raw && App.CustomDB && key === App.CustomDB.STORAGE_KEY) {
          // 自定义库包头时间会随合并刷新，页面只关心其业务内容。
          const header = /^\{"version":1,"updatedAt":\d+,/.exec(raw);
          if (header) raw = raw.slice(header[0].length);
        }
        out.set(key, raw);
      });
      return out;
    } catch (_) {
      return null;
    }
  }

  function hasProtectedEditor() {
    const modalRoot = document.getElementById("modal-root");
    const ae = document.activeElement;
    return Boolean((modalRoot && modalRoot.children.length) ||
      (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || "") || ae.isContentEditable)));
  }

  function repairPatrolOnLoad() {
    if (App.Storage.isMainDataProtected && App.Storage.isMainDataProtected()) return;
    if (App.PatrolRouteUI && typeof App.PatrolRouteUI.repairActiveRunOnLoad === "function") {
      App.PatrolRouteUI.repairActiveRunOnLoad();
    }
  }

  function checkHolidayModeExpiry(opts) {
    const o = opts || {};
    if (App.Storage.isMainDataProtected && App.Storage.isMainDataProtected()) return false;
    if (!o.skipEditorGuard && hasProtectedEditor()) return false;
    if (App.Storage && typeof App.Storage.expireHolidayModeIfNeeded === "function") {
      return App.Storage.expireHolidayModeIfNeeded();
    }
    return false;
  }

  App.queueStorageReload = function () {
    pendingStorageReload = true;
    if (storageReloadTimer !== null || hasProtectedEditor()) return;
    storageReloadTimer = global.setTimeout(function () {
      storageReloadTimer = null;
      App.reloadStateFromStorage({ skipIfEditingModal: true });
    }, 40);
  };

  // 合并结果已落盘。同步只替换内存数据，输入保护由后续页面刷新统一处理。
  App.adoptMergedSyncData = function (merged) {
    state.data = merged.data;
    ["quickTags", "shiftReminders", "vehicles", "serviceAreas", "weekdayReminders"].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) state[key] = merged[key];
    });
  };

  App.reloadStateFromStorage = function (opts) {
    const options = opts || {};
    if (options.skipIfEditingModal && hasProtectedEditor()) {
      pendingStorageReload = true;
      return false;
    }
    pendingStorageReload = false;
    const store = App.Storage;
    let snapshot = readViewStorage(getViewStorageKeys());
    const previous = viewStorageSnapshot;
    function changed(key) {
      return !options.skipIfEditingModal || !snapshot || !previous || snapshot.get(key) !== previous.get(key);
    }
    if (changed(store.DATA_KEY)) state.data = store.loadData();
    runOptionalStartupStep("节假日模式到期检查", function () {
      if (checkHolidayModeExpiry({ skipEditorGuard: true })) snapshot = readViewStorage(getViewStorageKeys());
    });
    if (snapshot && !Array.from(snapshot.keys()).some(changed)) return false;

    state.themeMode = loadThemeMode();
    applyTheme();
    applyUiScale(loadUiScale());
    if (changed(store.QUICK_TAGS_KEY)) state.quickTags = store.loadQuickTags();
    if (changed(store.SHIFT_REMINDERS_KEY)) state.shiftReminders = store.loadShiftReminders();
    if (changed(store.VEHICLES_KEY)) state.vehicles = store.loadVehicles();
    if (changed(store.SERVICE_AREAS_KEY)) state.serviceAreas = store.loadServiceAreas ? store.loadServiceAreas() : [];
    if (changed(store.WEEKDAY_REMINDERS_KEY)) state.weekdayReminders = store.loadWeekdayReminders();
    const sm = App.Modules && App.Modules["shift-stats"];
    const shiftChanged = changed(store.SHIFT_DRAFT_KEY) || changed("dutyStatus") || changed(store.SQUAD_SETTINGS_KEY);
    if (shiftChanged && sm && typeof sm.invalidateDraftCache === "function") {
      sm.invalidateDraftCache();
    }
    if (shiftChanged || (App.CustomDB && changed(App.CustomDB.STORAGE_KEY))) {
      runOptionalStartupStep("巡查加载校正", repairPatrolOnLoad);
      viewStorageSnapshot = readViewStorage(getViewStorageKeys());
    } else {
      viewStorageSnapshot = snapshot;
    }
    updateUrgentBadge();
    updateBackupReminderDot();
    App.renderCurrentTab();
    return true;
  };

  /**
   * 判断本机是否已有实质业务数据（空表启动时不打扰用户弹备份红点）。
   * @param {object} d - 主业务数据
   * @returns {boolean} 是否有实质数据
   */
  function hasSubstantialData(d) {
    if (!d || typeof d !== "object") {
      return false;
    }
    return (
      (Array.isArray(d.issues) && d.issues.length > 0) ||
      (Array.isArray(d.shiftHistory) && d.shiftHistory.length > 0) ||
      (Array.isArray(d.shiftLogs) && d.shiftLogs.length > 0) ||
      (Array.isArray(d.compensations) && d.compensations.length > 0) ||
      (Array.isArray(d.contacts) && d.contacts.length > 0) ||
      (d.controlZone && Array.isArray(d.controlZone.records) && d.controlZone.records.length > 0) ||
      (d.routine && Array.isArray(d.routine.items) && d.routine.items.length > 0) ||
      (Array.isArray(d.studyDocs) && d.studyDocs.length > 0) ||
      (Array.isArray(d.underBridgeSites) && d.underBridgeSites.length > 0) ||
      (Array.isArray(d.constructionSites) && d.constructionSites.length > 0) ||
      (Array.isArray(d.serviceAreaLogs) && d.serviceAreaLogs.length > 0)
    );
  }

  /**
   * 计算当前备份提醒状态（超过 14 天未导出备份，或已有实质数据且从未导出过备份）。
   * @returns {{needRemind: boolean, daysSince: number | null, lastBackupAt: number, label: string}} 备份状态
   */
  function getBackupReminderStatus() {
    const lastAt = App.Storage && App.Storage.loadLastBackupAt ? App.Storage.loadLastBackupAt() : 0;
    const hasData = hasSubstantialData(state.data);
    if (!hasData) {
      return {
        needRemind: false,
        daysSince: null,
        lastBackupAt: lastAt,
        label: lastAt ? "上次备份：" + App.Utils.formatDateTime(new Date(lastAt)) : "当前为空表，录入数据后建议定期导出 JSON 备份"
      };
    }
    if (!lastAt) {
      return {
        needRemind: true,
        daysSince: null,
        lastBackupAt: 0,
        label: "已有本地业务数据但尚未导出过备份，建议立即导出 JSON 留存"
      };
    }
    const days = Math.floor((Date.now() - lastAt) / (24 * 60 * 60 * 1000));
    if (days >= BACKUP_REMINDER_DAYS) {
      return {
        needRemind: true,
        daysSince: days,
        lastBackupAt: lastAt,
        label: "距离上次备份已过去 " + days + " 天（" + App.Utils.formatDateOnly(new Date(lastAt)) + "），建议立即导出备份防数据丢失"
      };
    }
    return {
      needRemind: false,
      daysSince: days,
      lastBackupAt: lastAt,
      label: "上次备份：" + App.Utils.formatDateTime(new Date(lastAt)) + "（" + days + " 天前，状态良好）"
    };
  }

  /**
   * 同步更新顶部「备份/恢复」按钮的 14 天备份提醒小红点。
   * @returns {void}
   */
  function updateBackupReminderDot() {
    const dot = document.getElementById("backup-reminder-dot");
    const btn = document.getElementById("data-backup-btn");
    const st = getBackupReminderStatus();
    if (dot) {
      dot.hidden = !st.needRemind;
    }
    if (btn) {
      btn.title = st.needRemind ? "建议导出备份：" + st.label : "设置与数据备份";
    }
  }

  /**
   * 刷新底部“事件跟踪”Tab 上的预警角标数量（逾期 + 24小时内到期）。
   * @returns {void}
   */
  function updateUrgentBadge() {
    const badge = document.getElementById("nav-issues-badge");
    if (!badge || !App.Modules || !App.Modules.issues) {
      return;
    }
    const urgent = App.Modules.issues.getUrgentIssues(state.data.issues);
    const count = urgent.overdue.length + urgent.soon.length;
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
    const rBadge = document.getElementById("nav-routine-badge");
    if (rBadge && App.Modules && App.Modules.routine && typeof App.Modules.routine.getRadarBadgeCount === "function") {
      const rCnt = Number(App.Modules.routine.getRadarBadgeCount()) || 0;
      if (rCnt > 0) {
        rBadge.textContent = rCnt > 99 ? "99+" : String(rCnt);
        rBadge.hidden = false;
      } else {
        rBadge.hidden = true;
      }
    }
  }

  /**
   * 获取当前页面（含子 Tab 与通讯稿灵感子视图）对应的右下角悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 标签与触发回调
   */
  function getActiveFabConfig() {
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.getFabConfig === "function") {
      return mod.getFabConfig();
    }
    return {
      label: "新增事件",
      action: function () {
        if (App.Modules && App.Modules.issues) {
          App.Modules.issues.openIssueModal(null);
        }
      }
    };
  }

  /**
   * 同步更新右下角悬浮 + 按钮的 title 与 aria-label，避免切换页面后误操作。
   * @returns {void}
   */
  App.updateFabState = function () {
    const fab = document.getElementById("global-fab");
    if (!fab) {
      return;
    }
    // 在「事件跟踪」与「当班巡查」页面显示右下角悬浮「+」按钮（分别承接新增事件/索赔与监控发群快报器）
    if (state.activeTab === "issues" || state.activeTab === "shift-stats") {
      const cfg = getActiveFabConfig();
      const hidden = Boolean(cfg && cfg.hidden);
      fab.hidden = hidden;
      fab.style.display = hidden ? "none" : "flex";
      fab.setAttribute("aria-label", (cfg && cfg.label) || "快捷操作");
      fab.title = (cfg && cfg.label) || "快捷操作";
    } else {
      fab.hidden = true;
      fab.style.display = "none";
    }
  };

  function renderMainDataRecovery(main) {
    const panel = document.createElement("section");
    panel.className = "card section-stack";
    panel.setAttribute("role", "alert");
    panel.style.border = "2px solid var(--danger, #dc2626)";
    const title = document.createElement("strong");
    title.textContent = "主业务数据无法读取，已进入只读恢复保护";
    const note = document.createElement("p");
    note.textContent = "本地原始记录已保留，自动写盘和云同步已暂停。";
    panel.append(title, note);
    const store = App.Storage;
    const raw = store.getDamagedMainDataText();
    function action(label, fn, target = panel) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-outline";
      button.textContent = label;
      button.addEventListener("click", function () {
        Promise.resolve().then(fn).catch(function (error) {
          note.textContent = error && error.message ? error.message : "操作失败，请重试";
        });
      });
      target.appendChild(button);
    }
    function restore(payload) {
      if (store.restoreMainData(payload, raw)) {
        global.location.reload();
      }
    }
    if (typeof raw === "string") {
      action("导出原始损坏文本备份", function () {
        App.Utils.triggerBlobDownload(raw, "luzheng-main-data-damaged.txt", "text/plain;charset=utf-8");
      });
      const recovery = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "尝试从云端/备份恢复";
      recovery.appendChild(summary);
      action("从云端拉取备份", async function () {
        if (!App.Sync || typeof App.Sync.fetchRecoverySnapshot !== "function") throw new Error("云恢复功能尚未就绪");
        const payload = await App.Sync.fetchRecoverySnapshot();
        if (!payload) throw new Error("云端没有可用备份");
        if (global.confirm("用这份云备份恢复本地主库？建议先导出原始损坏文本。")) restore(payload);
      }, recovery);
      const filePicker = document.createElement("input");
      filePicker.type = "file";
      filePicker.accept = ".json,application/json";
      filePicker.setAttribute("aria-label", "选择本地 JSON 备份");
      filePicker.addEventListener("change", function () {
        const file = filePicker.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const payload = JSON.parse(String(reader.result));
            if (global.confirm("用选中的备份恢复本地主库？建议先导出原始损坏文本。")) restore(payload);
          } catch (error) {
            note.textContent = error.message || "备份恢复失败";
          }
        };
        reader.onerror = function () { note.textContent = "无法读取所选文件，请重试。"; };
        reader.readAsText(file);
        filePicker.value = "";
      });
      recovery.appendChild(filePicker);
      panel.appendChild(recovery);
      action("确认风险后手动重置", function () {
        if (global.confirm("重置会清空当前设备的主业务数据。是否继续？") &&
            global.confirm("请确认已导出原始文本，并确定现在重置本地主库。")) restore(store.createEmptyData());
      });
    } else {
      action("重新读取本地数据", function () { App.reloadStateFromStorage(); });
    }
    main.replaceChildren(panel);
    const fab = document.getElementById("global-fab");
    if (fab) fab.hidden = true;
  }

  function showStartupFailure(message) {
    if (typeof global.showAppStartupRecovery === "function") {
      global.showAppStartupRecovery(message);
      return;
    }
    // 兼容已缓存的旧入口页。
    const main = document.getElementById("main-content");
    if (main) {
      main.textContent = message;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "重新加载页面";
      retry.addEventListener("click", function () { global.location.reload(); });
      main.appendChild(retry);
      const repair = document.createElement("button");
      repair.type = "button";
      repair.textContent = "仅清静态缓存重拉（不删本地业务数据）";
      repair.addEventListener("click", async function () {
        try {
          if (global.navigator && global.navigator.onLine === false) throw new Error("请联网后再重拉静态资源。");
          if (global.caches) {
            const keys = await global.caches.keys();
            await Promise.all(keys.filter(function (key) {
              return key.indexOf("luzheng-workbench-cache-v") === 0;
            }).map(function (key) { return global.caches.delete(key); }));
          }
          global.location.reload();
        } catch (error) {
          repair.textContent = error.message || "静态缓存清理失败，请重试";
        }
      });
      main.appendChild(repair);
    }
    if (typeof global.hideAppSplash === "function") global.hideAppSplash();
  }

  /**
   * 按当前选中的底部 Tab 渲染对应模块内容。
   * @returns {void}
   */
  App.renderCurrentTab = function () {
    const main = document.getElementById("main-content");
    const subtitle = document.getElementById("top-subtitle");
    if (!main) {
      return false;
    }
    if (App.Storage && typeof App.Storage.isMainDataProtected === "function" && App.Storage.isMainDataProtected()) {
      renderMainDataRecovery(main);
      if (typeof global.markAppRendered === "function") global.markAppRendered();
      return true;
    }

    if (subtitle) {
      subtitle.textContent = TAB_SUBTITLES[state.activeTab] || "外业巡查与日常协同";
    }

    const dutyLocked = isDutyGateLocked();
    if (dutyLocked && state.activeTab !== "shift-stats") {
      state.activeTab = "shift-stats";
    }
    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      const active = btn.dataset.tab === state.activeTab;
      const lockedOther = dutyLocked && btn.dataset.tab !== "shift-stats";
      btn.classList.toggle("is-active", active);
      btn.style.opacity = lockedOther ? "0.4" : "";
      if (lockedOther) {
        btn.title = "值班手机模式：请先完成接班";
      } else {
        btn.removeAttribute("title");
      }
      if (active) {
        btn.setAttribute("aria-current", "page");
        if (typeof btn.scrollIntoView === "function") {
          btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
        }
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    const mod = App.Modules && App.Modules[state.activeTab];
    if (!mod || typeof mod.render !== "function") {
      showStartupFailure("当前页面的核心模块未加载，请重新加载页面。");
      return false;
    }
    main.textContent = "";
    try {
      mod.render(main);
    } catch (err) {
      console.error("[renderCurrentTab]", state.activeTab, err);
      showStartupFailure("页面渲染异常（" + state.activeTab + " · " + APP_VERSION + "）：" + (err && err.message ? err.message : String(err)));
      return false;
    }

    runOptionalStartupStep("快捷操作", App.updateFabState);
    if (typeof global.markAppRendered === "function") global.markAppRendered();
    return true;
  };

  /**
   * 打开顶部“数据备份与恢复”弹窗，支持导出全部数据为 JSON 及从 JSON 导入恢复。
   * @returns {void}
   */
  function openDataBackupModal(opts) {
    const body = document.createElement("div");
    body.className = "section-stack";

    // 顶部 3 段式 Tab 栏（业务与显示 / 同步与备份 / 系统与关于）
    const tabBar = document.createElement("div");
    tabBar.style.cssText = "display:flex;gap:6px;padding:4px;border-radius:12px;background:var(--bg-soft, rgba(148,163,184,0.12));margin-bottom:4px;";
    const tabBiz = document.createElement("div");
    tabBiz.className = "section-stack";
    const tabSync = document.createElement("div");
    tabSync.className = "section-stack";
    tabSync.hidden = true;
    const tabSys = document.createElement("div");
    tabSys.className = "section-stack";
    tabSys.hidden = true;

    const tabDefs = [
      { key: "biz", label: "业务与显示", panel: tabBiz },
      { key: "sync", label: "同步与备份", panel: tabSync },
      { key: "sys", label: "系统与关于", panel: tabSys }
    ];
    const tabButtons = {};
    function activateSettingsTab(activeKey) {
      tabDefs.forEach(function (def) {
        const isAct = def.key === activeKey;
        def.panel.hidden = !isAct;
        const btn = tabButtons[def.key];
        if (btn) {
          btn.className = isAct ? "btn btn-sm btn-primary" : "btn btn-sm btn-ghost";
          btn.setAttribute("aria-selected", isAct ? "true" : "false");
        }
      });
    }
    tabDefs.forEach(function (def) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = def.label;
      b.style.cssText = "flex:1;min-height:36px;padding:0 6px;font-size:13px;white-space:nowrap;";
      b.setAttribute("role", "tab");
      b.addEventListener("click", function () { activateSettingsTab(def.key); });
      tabButtons[def.key] = b;
      tabBar.appendChild(b);
    });
    body.appendChild(tabBar);
    body.appendChild(tabBiz);
    body.appendChild(tabSync);
    body.appendChild(tabSys);
    activateSettingsTab("biz");

    // 底部版本信息栏 + 可折叠更新记录（稍后挂载到「系统与关于」Tab，保留 versionBadge 5连点解锁）
    const versionCard = document.createElement("div");
    versionCard.className = "card version-bar-card";
    const latestEntry = CHANGELOG[0] || { version: APP_VERSION, date: "" };

    const versionHead = document.createElement("div");
    versionHead.className = "version-bar-head";

    const versionLeft = document.createElement("div");
    versionLeft.className = "version-bar-left";
    const versionBadge = document.createElement("span");
    versionBadge.className = "version-badge";
    versionBadge.textContent = "当前版本：" + APP_VERSION;
    let verTapTimes = [];
    versionBadge.addEventListener("click", function () {
      const nowTap = Date.now();
      verTapTimes = verTapTimes.filter(function (t) { return nowTap - t <= 3000; });
      verTapTimes.push(nowTap);
      if (verTapTimes.length >= 5) {
        verTapTimes = [];
        try {
          if (isFullModeUnlocked()) {
            global.localStorage.removeItem(FULL_MODE_SESSION_KEY);
          } else {
            global.localStorage.setItem(FULL_MODE_SESSION_KEY, "1");
          }
        } catch (_) {}
        syncSandboxBodyClass();
        if (!isSilentSandbox()) {
          runSilentCasePiiPurge();
        }
        renderCurrentTab();
      }
    });
    versionLeft.appendChild(versionBadge);
    if (latestEntry.date) {
      const versionDate = document.createElement("span");
      versionDate.className = "version-date";
      versionDate.textContent = latestEntry.date;
      versionLeft.appendChild(versionDate);
    }

    const changelogBtn = document.createElement("button");
    changelogBtn.type = "button";
    changelogBtn.className = "btn btn-sm btn-outline changelog-toggle-btn";
    changelogBtn.textContent = "更新记录 ▼";
    changelogBtn.setAttribute("aria-expanded", "false");

    versionHead.appendChild(versionLeft);
    versionHead.appendChild(changelogBtn);
    versionCard.appendChild(versionHead);

    const changelogPanel = document.createElement("div");
    changelogPanel.className = "changelog-panel";
    changelogPanel.hidden = true;
    changelogPanel.style.display = "none";

    CHANGELOG.forEach(function (entry, idx) {
      const itemEl = document.createElement("div");
      itemEl.className = "changelog-entry" + (idx === 0 ? " is-latest" : "");

      const entryHead = document.createElement("div");
      entryHead.className = "changelog-entry-head";
      const verSpan = document.createElement("strong");
      verSpan.className = "changelog-entry-ver";
      verSpan.textContent = entry.version;
      entryHead.appendChild(verSpan);
      if (idx === 0) {
        const latestTag = document.createElement("span");
        latestTag.className = "changelog-latest-badge";
        latestTag.textContent = "最新";
        entryHead.appendChild(latestTag);
      }
      if (entry.type === "major" || entry.type === "minor") {
        const typeTag = document.createElement("span");
        typeTag.className = "changelog-type-badge " + (entry.type === "major" ? "is-major" : "is-minor");
        typeTag.textContent = entry.type === "major" ? "大版本" : "小版本";
        entryHead.appendChild(typeTag);
      }
      if (entry.date) {
        const dateSpan = document.createElement("span");
        dateSpan.className = "changelog-entry-date";
        dateSpan.textContent = entry.date;
        entryHead.appendChild(dateSpan);
      }
      itemEl.appendChild(entryHead);

      if (Array.isArray(entry.items) && entry.items.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "changelog-list";
        entry.items.forEach(function (txt) {
          const li = document.createElement("li");
          li.textContent = txt;
          ul.appendChild(li);
        });
        itemEl.appendChild(ul);
      }
      changelogPanel.appendChild(itemEl);
    });

    let changelogExpanded = Boolean(opts && opts.expandChangelog);
    changelogPanel.hidden = !changelogExpanded;
    changelogPanel.style.display = changelogExpanded ? "flex" : "none";
    changelogBtn.textContent = changelogExpanded ? "收起 ▲" : "更新记录 ▼";
    changelogBtn.setAttribute("aria-expanded", changelogExpanded ? "true" : "false");
    changelogBtn.addEventListener("click", function () {
      changelogExpanded = !changelogExpanded;
      changelogPanel.hidden = !changelogExpanded;
      changelogPanel.style.display = changelogExpanded ? "flex" : "none";
      changelogBtn.textContent = changelogExpanded ? "收起 ▲" : "更新记录 ▼";
      changelogBtn.setAttribute("aria-expanded", changelogExpanded ? "true" : "false");
      if (changelogExpanded && typeof changelogPanel.scrollIntoView === "function") {
        global.requestAnimationFrame(function () {
          changelogPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    });

    versionCard.appendChild(changelogPanel);

    // 紧凑「显示比例」调节卡（约 72px 高，5 档单行预设）
    const scaleCard = document.createElement("div");
    scaleCard.className = "card ui-scale-compact-card";
    scaleCard.title = "仅缩放页面内容与弹窗，顶栏和底部导航保持固定贴边";
    const scaleHead = document.createElement("div");
    scaleHead.className = "ui-scale-compact-head";
    const scaleLeft = document.createElement("div");
    scaleLeft.className = "ui-scale-compact-left";
    const scaleTitle = document.createElement("span");
    scaleTitle.className = "ui-scale-compact-title";
    scaleTitle.textContent = "显示比例";
    let currentScale = loadUiScale();
    let scaleLocked = loadUiScaleLocked();
    const scaleBadge = App.UI.createBadge(Math.round(currentScale * 100) + "%", currentScale === 1 ? "neutral" : "primary");
    scaleLeft.appendChild(scaleTitle);
    scaleLeft.appendChild(scaleBadge);

    const scaleLockBtn = document.createElement("button");
    scaleLockBtn.type = "button";
    scaleLockBtn.className = "btn btn-sm ui-scale-lock-btn " + (scaleLocked ? "btn-primary" : "btn-outline");
    scaleLockBtn.textContent = scaleLocked ? "已锁定" : "锁定";
    scaleHead.appendChild(scaleLeft);
    scaleHead.appendChild(scaleLockBtn);

    const sliderRow = document.createElement("div");
    sliderRow.className = "ui-scale-slider-row ui-scale-compact-slider";
    const minLbl = document.createElement("span");
    minLbl.className = "ui-scale-edge";
    minLbl.textContent = "80%";
    const scaleSlider = document.createElement("input");
    scaleSlider.type = "range";
    scaleSlider.min = String(Math.round(UI_SCALE_MIN * 100));
    scaleSlider.max = String(Math.round(UI_SCALE_MAX * 100));
    scaleSlider.step = "5";
    scaleSlider.value = String(Math.round(currentScale * 100));
    const maxLbl = document.createElement("span");
    maxLbl.className = "ui-scale-edge";
    maxLbl.textContent = "120%";
    sliderRow.appendChild(minLbl);
    sliderRow.appendChild(scaleSlider);
    sliderRow.appendChild(maxLbl);

    const chipRow = document.createElement("div");
    chipRow.className = "ui-scale-chips-compact";
    const presetButtons = [];
    const COMPACT_SCALE_PRESETS = [0.85, 0.9, 1.0, 1.1, 1.2];

    function syncScaleUi(val) {
      const pct = Math.round(val * 100);
      scaleSlider.value = String(pct);
      scaleSlider.disabled = scaleLocked;
      scaleSlider.style.opacity = scaleLocked ? "0.45" : "";
      scaleBadge.textContent = pct + "%";
      scaleBadge.className = "badge badge-" + (Math.abs(val - 1) < 0.001 ? "neutral" : "primary");
      scaleLockBtn.className = "btn btn-sm ui-scale-lock-btn " + (scaleLocked ? "btn-primary" : "btn-outline");
      scaleLockBtn.textContent = scaleLocked ? "已锁定" : "锁定";
      presetButtons.forEach(function (entry) {
        entry.btn.classList.toggle("is-active", Math.abs(entry.value - val) < 0.001);
        entry.btn.disabled = scaleLocked;
        entry.btn.style.opacity = scaleLocked ? "0.5" : "";
      });
    }

    scaleLockBtn.addEventListener("click", function () {
      scaleLocked = setUiScaleLocked(!scaleLocked);
      syncScaleUi(currentScale);
      App.UI.showToast(scaleLocked ? "已锁定当前显示比例（防误触）" : "已解锁显示比例，可自由调节", "info");
    });

    COMPACT_SCALE_PRESETS.forEach(function (val) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn ui-scale-chip-mini" + (Math.abs(val - currentScale) < 0.001 ? " is-active" : "");
      b.textContent = Math.round(val * 100) + "%";
      b.addEventListener("click", function () {
        if (scaleLocked) return;
        currentScale = setUiScale(val);
        syncScaleUi(currentScale);
      });
      presetButtons.push({ value: val, btn: b });
      chipRow.appendChild(b);
    });

    scaleSlider.addEventListener("input", function () {
      if (scaleLocked) return;
      const next = setUiScale(Number(scaleSlider.value) / 100);
      currentScale = next;
      syncScaleUi(next);
    });
    syncScaleUi(currentScale);

    scaleCard.appendChild(scaleHead);
    scaleCard.appendChild(sliderRow);
    scaleCard.appendChild(chipRow);
    tabBiz.appendChild(scaleCard);

    // 紧凑型列表行辅助函数（左标题+副标题，右箭头，减少大按钮堆砌）
    function makeCompactSettingsRow(titleText, subText, onClickFn) {
      const row = document.createElement("div");
      row.className = "card";
      row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;cursor:pointer;";
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      const left = document.createElement("div");
      left.style.cssText = "min-width:0;flex:1;";
      const t = document.createElement("div");
      t.style.cssText = "font-size:14px;font-weight:600;line-height:1.35;";
      t.textContent = titleText;
      const s = document.createElement("div");
      s.className = "text-muted";
      s.style.cssText = "font-size:12px;margin-top:2px;line-height:1.35;";
      s.textContent = subText;
      left.appendChild(t);
      left.appendChild(s);
      const arrow = document.createElement("span");
      arrow.className = "text-muted";
      arrow.style.cssText = "font-size:18px;line-height:1;flex-shrink:0;";
      arrow.textContent = "›";
      row.appendChild(left);
      row.appendChild(arrow);
      row.addEventListener("click", onClickFn);
      row.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onClickFn(); }
      });
      return row;
    }

    // 中队与路段自定义设置入口（紧凑列表行）
    const sCfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : { squadName: "", speedLimit: 120, jurisdictionMin: "K2658+639", jurisdictionMax: "K2706+000" };
    const squadSubText =
      (sCfg.squadName ? sCfg.squadName + " · " : "") +
      "限速 " +
      (sCfg.speedLimit || 120) +
      " km/h · " +
      sCfg.jurisdictionMin +
      " ～ " +
      sCfg.jurisdictionMax;
    tabBiz.appendChild(makeCompactSettingsRow("中队与路段设置", squadSubText, function () {
      const ss = App.Modules && App.Modules["squad-settings"];
      if (ss && typeof ss.openSquadSettingsModal === "function") {
        ss.openSquadSettingsModal();
      }
    }));

    // 自定义数据库与全局动态标签中心（紧凑列表行）
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      const dbStats = App.CustomDB.getSummaryStats();
      const dbSubText =
        dbStats.schemaCount + " 类动态标签（" + dbStats.totalTags + " 词条） · " +
        "速查表 " + dbStats.tableCount + " 张（" + dbStats.tableRowCount + " 条）";
      tabBiz.appendChild(makeCompactSettingsRow("自定义数据库与标签中心", dbSubText, function () {
        App.CustomDB.openManagerModal();
      }));
    }

    if (App.CustomDB?.openPatrolStationLibrary && App.PatrolRouteUI?.getPatrolStations) {
      tabBiz.appendChild(makeCompactSettingsRow("巡查站点与专项库", "统一检查时长、站点动作与按桩号归属的区间专项", function () {
        App.CustomDB.openPatrolStationLibrary();
      }));
    }

    // 路段特征库入口（紧凑列表行）
    if (App.RoadFeaturesUI && typeof App.RoadFeaturesUI.openManagerModal === "function") {
      tabBiz.appendChild(makeCompactSettingsRow("路段特征库", "弯道 · 下坡 · 积水与重点观察区间", function () {
        App.RoadFeaturesUI.openManagerModal();
      }));
    }

    // 卫星地图配置（改为可折叠区块，百度 AK 严格仅存本机）
    if (App.SatelliteMapUI && typeof App.SatelliteMapUI.createSettingsCard === "function") {
      const satDetails = document.createElement("details");
      satDetails.className = "card";
      satDetails.style.cssText = "padding:10px 14px;";
      const satSum = document.createElement("summary");
      satSum.style.cssText = "font-size:14px;font-weight:600;cursor:pointer;list-style:none;";
      satSum.textContent = "卫星地图配置（仅存本机）";
      satDetails.appendChild(satSum);
      const satInner = App.SatelliteMapUI.createSettingsCard();
      satInner.style.marginTop = "8px";
      satDetails.appendChild(satInner);
      tabBiz.appendChild(satDetails);
    }

    // 施工「已撤场」开关节点与系统离线状态节点（按分组挂载到对应 Tab）
    let sysOffNode = null;
    let sysAuNode = null;
    let cleanImgNode = null;

    // 多端实时同步中心 + AI 多源智能研判快捷卡
    if (App.Sync && typeof App.Sync.openSyncModal === "function") {
      const syncCard = document.createElement("div");
      syncCard.className = "card";
      const sConf = App.Sync.loadConfig();
      const sState = App.Sync.loadSyncState();
      const syncHead = document.createElement("div");
      syncHead.className = "card-header";
      syncHead.style.marginBottom = "4px";
      const syncTitle = document.createElement("h3");
      syncTitle.className = "card-title";
      syncTitle.textContent = "多端实时数据同步与智能研判";
      syncHead.appendChild(syncTitle);
      syncHead.appendChild(
        App.UI.createBadge(
          sConf.enabled ? (sState.lastError ? "待重试" : "云同步开启") : "本机实时 / 微信增量",
          sConf.enabled ? (sState.lastError ? "warning" : "success") : "neutral"
        )
      );
      const syncSub = document.createElement("p");
      syncSub.className = "text-muted";
      syncSub.style.margin = "0 0 10px";
      syncSub.textContent = sConf.enabled
        ? ("库：" + sConf.roomName + (sState.lastSyncAt ? " · 上次同步 " + App.Utils.formatDateTime(new Date(sState.lastSyncAt)) : " · 尚未首次同步"))
        : "支持免建服云端自动双向增量同步（防覆盖/带离线队列），或免配置一键微信分享 24h 增量包。";
      const syncRow = document.createElement("div");
      syncRow.className = "form-row-2";
      const openSyncBtn = document.createElement("button");
      openSyncBtn.type = "button";
      openSyncBtn.className = "btn btn-secondary btn-block";
      openSyncBtn.textContent = "实时同步中心";
      openSyncBtn.addEventListener("click", function () {
        App.Sync.openSyncModal();
      });
      const shareDeltaBtn = document.createElement("button");
      shareDeltaBtn.type = "button";
      shareDeltaBtn.className = "btn btn-outline btn-block";
      shareDeltaBtn.textContent = "分享 24h 增量包";
      shareDeltaBtn.addEventListener("click", function () {
        App.Sync.shareDeltaPackage(24);
      });
      syncRow.appendChild(openSyncBtn);
      syncRow.appendChild(shareDeltaBtn);

      syncCard.appendChild(syncHead);
      syncCard.appendChild(syncSub);
      syncCard.appendChild(syncRow);
      if (App.RealtimeDashboard && typeof App.RealtimeDashboard.openDashboardModal === "function") {
        const dashBtn = document.createElement("button");
        dashBtn.type = "button";
        dashBtn.className = "btn btn-primary btn-block";
        dashBtn.style.marginTop = "8px";
        dashBtn.textContent = "实时看板（只读试点）";
        dashBtn.addEventListener("click", function () {
          close();
          App.RealtimeDashboard.openDashboardModal();
        });
        syncCard.appendChild(dashBtn);

        const rdCfg = App.RealtimeDashboard.loadConfig();
        const autoDashRow = document.createElement("label");
        autoDashRow.className = "inline-check-row";
        autoDashRow.style.marginTop = "8px";
        const autoDashCb = document.createElement("input");
        autoDashCb.type = "checkbox";
        autoDashCb.className = "routine-checkbox";
        autoDashCb.style.marginTop = "0";
        autoDashCb.checked = Boolean(rdCfg.autoOpenOnStart);
        autoDashCb.addEventListener("change", function () {
          const cur = App.RealtimeDashboard.loadConfig();
          App.RealtimeDashboard.saveConfig(Object.assign({}, cur, { autoOpenOnStart: Boolean(autoDashCb.checked) }));
          App.UI.showToast(autoDashCb.checked ? "已开启：启动时默认打开实时看板" : "已关闭启动默认打开实时看板", "info");
        });
        const autoDashTxt = document.createElement("span");
        autoDashTxt.style.fontSize = "12px";
        autoDashTxt.textContent = "启动时默认打开实时看板（领导端一键直达）";
        autoDashRow.appendChild(autoDashCb);
        autoDashRow.appendChild(autoDashTxt);
        syncCard.appendChild(autoDashRow);
      }
      // 施工撤场是否计入当班检查次数开关（统一收归设置，移除施工列表上的外露按钮）
      {
        const pcMod = App.Modules && App.Modules["patrol-checks"];
        const exitCfgRow = document.createElement("label");
        exitCfgRow.className = "inline-check-row";
        exitCfgRow.style.marginTop = "8px";
        const exitCb = document.createElement("input");
        exitCb.type = "checkbox";
        exitCb.className = "routine-checkbox";
        exitCb.style.marginTop = "0";
        const getExitOn = function () {
          if (pcMod && typeof pcMod.loadExitCountsAsCheck === "function") return Boolean(pcMod.loadExitCountsAsCheck());
          try { return global.localStorage.getItem("luzheng_construction_exit_counts_v1") !== "false"; } catch (_) { return true; }
        };
        exitCb.checked = getExitOn();
        exitCb.addEventListener("change", function () {
          const next = Boolean(exitCb.checked);
          if (pcMod && typeof pcMod.saveExitCountsAsCheck === "function") pcMod.saveExitCountsAsCheck(next);
          else { try { global.localStorage.setItem("luzheng_construction_exit_counts_v1", next ? "true" : "false"); } catch (_) {} }
          App.UI.showToast(next ? "已开启：施工已撤场计入当班检查次数" : "已关闭：仅进场检查计入当班检查次数", "info");
        });
        const exitTxt = document.createElement("span");
        exitTxt.style.fontSize = "12px";
        exitTxt.textContent = "施工「已撤场」计入当班检查次数";
        exitCfgRow.appendChild(exitCb);
        exitCfgRow.appendChild(exitTxt);
        const exitWrapCard = document.createElement("div");
        exitWrapCard.className = "card";
        exitWrapCard.style.padding = "10px 14px";
        exitCfgRow.style.marginTop = "0";
        exitWrapCard.appendChild(exitCfgRow);
        tabBiz.appendChild(exitWrapCard);
      }
      // 自动更新开关（归入「系统与关于」Tab）
      {
        const auRow = document.createElement("label");
        auRow.className = "inline-check-row";
        auRow.style.marginTop = "8px";
        const auCb = document.createElement("input");
        auCb.type = "checkbox";
        auCb.className = "routine-checkbox";
        auCb.style.marginTop = "0";
        auCb.checked = loadAutoUpdateEnabled();
        auCb.addEventListener("change", function () {
          const next = Boolean(auCb.checked);
          saveAutoUpdateEnabled(next);
          App.UI.showToast(next ? "已开启：自动检测并更新至新版本" : "已关闭：保留在当前版本，不再自动更新", "info");
        });
        const auTxt = document.createElement("span");
        auTxt.style.fontSize = "12px";
        auTxt.textContent = "自动更新新版本（关闭则保留当前版本）";
        auRow.appendChild(auCb);
        auRow.appendChild(auTxt);
        sysAuNode = auRow;
      }
      // 本地离线就绪状态卡片（仅操作静态 CacheStorage，严禁清空 IndexedDB/localStorage 业务数据）
      {
        const offCard = document.createElement("div");
        offCard.style.cssText = "margin-top:10px;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-soft, rgba(148,163,184,0.08));display:flex;flex-direction:column;gap:8px;";
        const offHead = document.createElement("div");
        offHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
        const offTitle = document.createElement("strong");
        offTitle.style.fontSize = "13px";
        offTitle.textContent = "本地离线就绪状态";
        const offStatus = document.createElement("span");
        offStatus.style.cssText = "font-size:12px;font-weight:700;color:var(--primary);";
        offStatus.textContent = ("serviceWorker" in navigator && "caches" in global) ? "正在检测本地缓存…" : "未安装或不支持离线缓存";
        offHead.appendChild(offTitle);
        offHead.appendChild(offStatus);
        offCard.appendChild(offHead);

        const offMeta = document.createElement("div");
        offMeta.className = "text-muted";
        offMeta.style.fontSize = "12px";
        offMeta.textContent = "当前版本：" + APP_VERSION;
        offCard.appendChild(offMeta);

        function refreshOfflineCardStatus() {
          if (!("serviceWorker" in navigator) || !("caches" in global)) {
            offStatus.textContent = "未安装或不支持离线缓存";
            return;
          }
          global.caches.keys().then(function (names) {
            const curName = names.find(function (n) { return n.indexOf("luzheng-workbench-cache-") === 0; });
            if (!curName) {
              offStatus.textContent = "正在后台缓存组件…";
              return;
            }
            return global.caches.open(curName).then(function (c) { return c.keys(); }).then(function (keys) {
              if (keys.length >= 60) {
                offStatus.textContent = "已离线就绪（本地秒开）";
                offMeta.textContent = "当前版本：" + APP_VERSION + " · 已缓存静态资源 " + keys.length + " 项";
              } else {
                offStatus.textContent = "正在后台缓存组件…";
                offMeta.textContent = "当前版本：" + APP_VERSION + " · 已缓存 " + keys.length + " 项";
              }
            });
          }).catch(function () {
            offStatus.textContent = "未安装或不支持离线缓存";
          });
        }
        refreshOfflineCardStatus();

        const offBtns = document.createElement("div");
        offBtns.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
        const chkUpdBtn = document.createElement("button");
        chkUpdBtn.type = "button";
        chkUpdBtn.className = "btn btn-sm btn-outline";
        chkUpdBtn.textContent = "检查更新";
        chkUpdBtn.addEventListener("click", function () {
          if (!("serviceWorker" in navigator)) {
            App.UI.showToast("当前浏览器不支持离线更新", "info");
            return;
          }
          navigator.serviceWorker.getRegistration().then(function (reg) {
            if (!reg) { App.UI.showToast("离线组件尚未注册", "info"); return; }
            return reg.update().then(function () {
              App.UI.showToast("已完成检查（如有新版本将在后台缓存）", "success");
              refreshOfflineCardStatus();
            });
          }).catch(function () {
            App.UI.showToast("当前网络不可用，已保留本地版本", "info");
          });
        });

        const rebuildBtn = document.createElement("button");
        rebuildBtn.type = "button";
        rebuildBtn.className = "btn btn-sm btn-outline";
        rebuildBtn.textContent = "重建本地缓存";
        rebuildBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "重建本地静态缓存？",
            "仅清理并重拉网页静态资源缓存，绝不删除 IndexedDB 与本地任何业务/巡查数据。",
            { confirmText: "确认重建" }
          ).then(function (ok) {
            if (!ok || !("caches" in global)) return;
            global.caches.keys().then(function (keys) {
              return Promise.all(keys.filter(function (k) { return k.indexOf("luzheng-workbench-cache-") === 0; }).map(function (k) { return global.caches.delete(k); }));
            }).then(function () {
              if ("serviceWorker" in navigator) {
                return navigator.serviceWorker.getRegistration().then(function (reg) { if (reg) return reg.update(); });
              }
            }).then(function () {
              App.UI.showToast("静态缓存已清理并开始后台重建", "success");
              global.setTimeout(refreshOfflineCardStatus, 800);
            }).catch(function () {
              App.UI.showToast("重建缓存失败，请稍后重试", "warning");
            });
          });
        });
        offBtns.appendChild(chkUpdBtn);
        offBtns.appendChild(rebuildBtn);
        offCard.appendChild(offBtns);
        sysOffNode = offCard;
      }
      if (App.ActionBus && typeof App.ActionBus.openAnalytics === "function") {
        const aiAnalyticsBtn = document.createElement("button");
        aiAnalyticsBtn.type = "button";
        aiAnalyticsBtn.className = "btn btn-outline btn-block";
        aiAnalyticsBtn.style.marginTop = "8px";
        aiAnalyticsBtn.textContent = "AI 多源智能数据分析与研判看板";
        aiAnalyticsBtn.addEventListener("click", function () {
          close();
          App.ActionBus.openAnalytics();
        });
        syncCard.appendChild(aiAnalyticsBtn);
      }
      // 一次性清理残留图片缓存（仅删除历史图片库与图片大字段，不动任何文字记录）
      const cleanImgBtn = document.createElement("button");
      cleanImgBtn.type = "button";
      cleanImgBtn.className = "btn btn-sm btn-danger-outline btn-block";
      cleanImgBtn.style.marginTop = "8px";
      cleanImgBtn.textContent = "清理残留图片缓存（不影响文字）";
      cleanImgBtn.addEventListener("click", function () {
        App.UI.confirmDialog(
          "清理残留图片缓存",
          "将清理历史残留的本地图片缓存库（IndexedDB）与业务记录中的图片大字段（images/photos/photoData/imgBase64/imageIds/data:image/ 等）。所有核心文字记录完全保留。",
          { confirmText: "确认清理", danger: true }
        ).then(function (ok) {
          if (!ok) return;
          if (App.Storage && typeof App.Storage.stripImageFieldsDeep === "function" && App.getData) {
            const cleaned = App.Storage.stripImageFieldsDeep(App.getData());
            Object.assign(state.data, cleaned);
            if (!App.commitData()) return;
          }
          const p = (App.ImageStore && typeof App.ImageStore.clearAllImages === "function")
            ? App.ImageStore.clearAllImages()
            : Promise.resolve(false);
          p.then(function () {
            App.UI.showToast("已清理残留图片缓存，文字记录完整保留", "success");
          });
        });
      });
      cleanImgNode = cleanImgBtn;
      tabSync.appendChild(syncCard);
    }

    // 定期备份状态提示条（超过 14 天或从未备份时高亮提示）
    const backupStatus = getBackupReminderStatus();
    const backupNotice = document.createElement("div");
    backupNotice.className = backupStatus.needRemind ? "alert-banner is-warning" : "backup-status-ok";
    backupNotice.textContent = backupStatus.label;
    tabSync.appendChild(backupNotice);

    // 按模块选择导出范围（全部 / 事件跟踪 / 当班情况 / 通讯录）
    let exportScope = "all";
    const cLocalCountObj = readLocalJsonSafe("luzheng_company_contacts_local_v1");
    const cLocalCount = cLocalCountObj && Array.isArray(cLocalCountObj.members) ? cLocalCountObj.members.length : 0;
    const issuesCount = Array.isArray(state.data.issues) ? state.data.issues.length : 0;
    const shiftCount =
      (Array.isArray(state.data.shiftHistory) ? state.data.shiftHistory.length : 0) +
      (Array.isArray(state.data.constructionSites) ? state.data.constructionSites.length : 0) +
      (Array.isArray(state.data.compensations) ? state.data.compensations.length : 0);
    const contactsCount = (Array.isArray(state.data.contacts) ? state.data.contacts.length : 0) + cLocalCount;

    const EXPORT_SCOPES = [
      { key: "all", label: "全部数据", btnText: "导出全部数据为 JSON", fileTag: "备份" },
      { key: "issues", label: "事件跟踪" + (issuesCount > 0 ? " (" + issuesCount + ")" : ""), btnText: "仅导出「事件跟踪」为 JSON", fileTag: "事件跟踪" },
      { key: "shift", label: "当班巡查" + (shiftCount > 0 ? " (" + shiftCount + ")" : ""), btnText: "仅导出「当班巡查」为 JSON", fileTag: "当班巡查" },
      { key: "contacts", label: "通讯录" + (contactsCount > 0 ? " (" + contactsCount + ")" : ""), btnText: "仅导出「通讯录」为 JSON", fileTag: "通讯录" }
    ];

    const scopeWrap = document.createElement("div");
    scopeWrap.style.display = "flex";
    scopeWrap.style.flexWrap = "wrap";
    scopeWrap.style.gap = "6px";
    scopeWrap.style.alignItems = "center";

    const scopeLabel = document.createElement("span");
    scopeLabel.className = "text-muted";
    scopeLabel.style.fontSize = "12px";
    scopeLabel.style.fontWeight = "600";
    scopeLabel.style.width = "100%";
    scopeLabel.textContent = "选择导出范围：";
    scopeWrap.appendChild(scopeLabel);

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn btn-primary btn-block";
    exportBtn.textContent = EXPORT_SCOPES[0].btnText;

    function renderScopePills() {
      Array.from(scopeWrap.querySelectorAll("button[data-scope]")).forEach(function (b) {
        b.remove();
      });
      EXPORT_SCOPES.forEach(function (sc) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.scope = sc.key;
        b.className = "btn btn-sm " + (exportScope === sc.key ? "btn-primary" : "btn-outline");
        b.style.flex = "1";
        b.style.minWidth = "72px";
        b.textContent = sc.label;
        b.addEventListener("click", function () {
          exportScope = sc.key;
          exportBtn.textContent = sc.btnText;
          renderScopePills();
        });
        scopeWrap.appendChild(b);
      });
    }
    renderScopePills();

    function readLocalJsonSafe(key) {
      try {
        const raw = global.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    exportBtn.addEventListener("click", function () {
      const scMeta = EXPORT_SCOPES.find(function (x) { return x.key === exportScope; }) || EXPORT_SCOPES[0];
      let payload;
      if (exportScope === "all") {
        payload = App.Storage.buildBackupPayload(
          state.data,
          state.quickTags,
          App.getShiftReminders(),
          App.getVehicles(),
          App.getWeekdayReminders(),
          App.getServiceAreas()
        );
        payload.exportScope = "all";
        const cLocal = readLocalJsonSafe("luzheng_company_contacts_local_v1");
        const cOver = readLocalJsonSafe("luzheng_company_contact_overrides_v1");
        const cTeams = readLocalJsonSafe("luzheng_team_groups_v1");
        if (cLocal || cOver || cTeams) {
          payload.contactsExtras = {
            companyContactsLocal: cLocal,
            companyContactOverrides: cOver,
            teamGroups: cTeams
          };
        }
        const oLogs = readLocalJsonSafe("luzheng_obstacle_logs_v1");
        const bLogs = readLocalJsonSafe("luzheng_bridge_logs_v1");
        const mTpls = readLocalJsonSafe("luzheng_monitor_templates_v1");
        if (oLogs || bLogs || mTpls) {
          payload.dutyExtras = {
            obstacleLogs: Array.isArray(oLogs) ? oLogs : [],
            bridgeLogs: Array.isArray(bLogs) ? bLogs : [],
            monitorTemplates: (mTpls && typeof mTpls === "object") ? mTpls : {}
          };
        }
        if (App.CustomDB && typeof App.CustomDB.exportPayload === "function") {
          payload.customDb = App.CustomDB.exportPayload();
        }
      } else {
        const emptyData = App.Storage.createEmptyData();
        if (exportScope === "issues") {
          emptyData.issues = Array.isArray(state.data.issues) ? state.data.issues : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "issues",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            quickTags: state.quickTags || []
          };
        } else if (exportScope === "shift") {
          emptyData.shiftHistory = Array.isArray(state.data.shiftHistory) ? state.data.shiftHistory : [];
          emptyData.shiftLogs = Array.isArray(state.data.shiftLogs) ? state.data.shiftLogs : [];
          emptyData.constructionSites = Array.isArray(state.data.constructionSites) ? state.data.constructionSites : [];
          emptyData.serviceAreaLogs = Array.isArray(state.data.serviceAreaLogs) ? state.data.serviceAreaLogs : [];
          emptyData.compensations = Array.isArray(state.data.compensations) ? state.data.compensations : [];
          emptyData.priceMemory = Array.isArray(state.data.priceMemory) ? state.data.priceMemory : [];
          emptyData.lastCompensationPlate = state.data.lastCompensationPlate || "";
          emptyData.vehicleMemory = Array.isArray(state.data.vehicleMemory) ? state.data.vehicleMemory : [];
          emptyData.tunnelChecks = Array.isArray(state.data.tunnelChecks) ? state.data.tunnelChecks : [];
          emptyData.newsIdeas = Array.isArray(state.data.newsIdeas) ? state.data.newsIdeas : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "shift",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            shiftReminders: App.getShiftReminders(),
            vehicles: App.getVehicles(),
            serviceAreas: App.getServiceAreas(),
            compQuickTags: App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : [],
            dutyExtras: {
              obstacleLogs: readLocalJsonSafe("luzheng_obstacle_logs_v1") || [],
              bridgeLogs: readLocalJsonSafe("luzheng_bridge_logs_v1") || [],
              monitorTemplates: readLocalJsonSafe("luzheng_monitor_templates_v1") || {}
            }
          };
        } else {
          // contacts
          emptyData.contacts = Array.isArray(state.data.contacts) ? state.data.contacts : [];
          emptyData.contactCategories = Array.isArray(state.data.contactCategories) ? state.data.contactCategories : [];
          payload = {
            app: "luzheng-workbench",
            version: 1,
            exportScope: "contacts",
            exportedAt: new Date().toISOString(),
            data: emptyData,
            contactsExtras: {
              companyContactsLocal: readLocalJsonSafe("luzheng_company_contacts_local_v1"),
              companyContactOverrides: readLocalJsonSafe("luzheng_company_contact_overrides_v1"),
              teamGroups: readLocalJsonSafe("luzheng_team_groups_v1")
            }
          };
        }
      }
      const filename = "路政工作台-" + scMeta.fileTag + "-" + App.Utils.formatDateOnly(new Date()) + ".json";
      App.Utils.triggerBlobDownload(JSON.stringify(payload, null, 2), filename, "application/json;charset=utf-8");
      if (exportScope === "all" && App.Storage && App.Storage.saveLastBackupAt) {
        App.Storage.saveLastBackupAt(Date.now());
      }
      updateBackupReminderDot();
      const latestSt = getBackupReminderStatus();
      backupNotice.className = latestSt.needRemind ? "alert-banner is-warning" : "backup-status-ok";
      backupNotice.textContent = latestSt.label;
      App.UI.showToast("已导出「" + scMeta.label + "」JSON 文件", "success");
    });

    const importModeGroup = document.createElement("div");
    importModeGroup.className = "backup-mode-group";
    importModeGroup.setAttribute("role", "radiogroup");
    importModeGroup.setAttribute("aria-label", "导入恢复模式");

    let importMode = "merge"; // 默认增量合并恢复
    const modeOptions = [
      { value: "merge", label: "增量合并恢复（推荐，默认）", hint: "仅新增缺失项、保留较新修改，不删除本地多出的记录" },
      { value: "overwrite", label: "全量覆盖恢复", hint: "清空并替换当前全部本地数据（需二次确认）" }
    ];
    modeOptions.forEach(function (opt) {
      const lbl = document.createElement("label");
      lbl.className = "backup-mode-option" + (opt.value === importMode ? " is-selected" : "");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "backup-import-mode";
      radio.value = opt.value;
      radio.checked = opt.value === importMode;
      const textWrap = document.createElement("div");
      textWrap.className = "backup-mode-text";
      const mainLine = document.createElement("strong");
      mainLine.textContent = opt.label;
      const subLine = document.createElement("span");
      subLine.textContent = opt.hint;
      textWrap.appendChild(mainLine);
      textWrap.appendChild(subLine);
      lbl.appendChild(radio);
      lbl.appendChild(textWrap);
      radio.addEventListener("change", function () {
        if (!radio.checked) return;
        importMode = opt.value;
        Array.from(importModeGroup.querySelectorAll(".backup-mode-option")).forEach(function (el) {
          el.classList.remove("is-selected");
        });
        lbl.classList.add("is-selected");
      });
      importModeGroup.appendChild(lbl);
    });

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-secondary btn-block";
    importBtn.textContent = "从 JSON 导入恢复";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "说明：JSON 备份仅导出纯文字数据（体积小、秒导出），建议定期备份至手机或电脑。";

    tabSync.appendChild(scopeWrap);
    tabSync.appendChild(exportBtn);
    tabSync.appendChild(importModeGroup);
    tabSync.appendChild(importBtn);
    tabSync.appendChild(tip);

    // 本地图片存储空间估算与已闭环清理区
    const imgCard = document.createElement("div");
    imgCard.className = "card";
    const imgTitle = document.createElement("h3");
    imgTitle.className = "card-title";
    imgTitle.style.marginBottom = "6px";
    imgTitle.textContent = "本地图片存储（IndexedDB）";
    imgCard.appendChild(imgTitle);

    const imgStatsEl = document.createElement("p");
    imgStatsEl.className = "card-note";
    imgStatsEl.style.marginTop = "0";
    imgStatsEl.textContent = "正在统计本机图片占用空间...";
    imgCard.appendChild(imgStatsEl);

    const imgNotice = document.createElement("p");
    imgNotice.className = "text-muted";
    imgNotice.style.margin = "6px 0 10px";
    imgNotice.textContent =
      "提示：图片存储在当前设备 IndexedDB 中，清理浏览器数据或换手机前请先保存重要原图。";
    imgCard.appendChild(imgNotice);

    const cleanClosedBtn = document.createElement("button");
    cleanClosedBtn.type = "button";
    cleanClosedBtn.className = "btn btn-outline btn-block";
    cleanClosedBtn.textContent = "清空已闭环记录的图片";
    imgCard.appendChild(cleanClosedBtn);

    function refreshImageStorageStats() {
      if (!App.ImageStore) {
        imgStatsEl.textContent = "图片存储模块未加载。";
        return;
      }
      Promise.all([App.ImageStore.getImageStats(), App.ImageStore.getStorageEstimate()]).then(function (results) {
        const imgStat = results[0] || { count: 0, totalBytes: 0 };
        const est = results[1] || { usage: 0, quota: 0, persisted: false, supported: false };
        const lines = [
          "本机已存现场照片：" + imgStat.count + " 张（约 " + App.ImageStore.formatBytes(imgStat.totalBytes) + "）"
        ];
        if (est.supported) {
          lines.push(
            "浏览器存储占用估算：" +
              App.ImageStore.formatBytes(est.usage) +
              (est.quota > 0 ? " / 可用配额 " + App.ImageStore.formatBytes(est.quota) : "")
          );
          lines.push("持久化存储保护：" + (est.persisted ? "已开启" : "系统自动管理"));
        }
        imgStatsEl.textContent = lines.join("\n");
      });
    }

    cleanClosedBtn.addEventListener("click", function () {
      const closedIssues = (state.data.issues || []).filter(function (item) {
        return (
          item &&
          (item.status === "已闭环" || item.status === "已销号") &&
          Array.isArray(item.imageIds) &&
          item.imageIds.length > 0
        );
      });
      if (closedIssues.length === 0) {
        App.UI.showToast("当前没有需要清理的已闭环记录图片", "info");
        return;
      }
      const idsToDelete = [];
      closedIssues.forEach(function (item) {
        item.imageIds.forEach(function (id) {
          if (idsToDelete.indexOf(id) === -1) {
            idsToDelete.push(id);
          }
        });
      });

      App.UI.confirmDialog(
        "清空已闭环记录的图片",
        "将从本机删除 " +
          closedIssues.length +
          " 条已闭环事件关联的 " +
          idsToDelete.length +
          " 张现场照片（文字记录不受影响），是否继续？",
        { confirmText: "确认清理", danger: true }
      ).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const delPromise = App.ImageStore ? App.ImageStore.deleteImages(idsToDelete) : Promise.resolve(0);
        delPromise.then(function () {
          closedIssues.forEach(function (item) {
            item.imageIds = [];
          });
          if (!App.commitData()) return;
          refreshImageStorageStats();
          App.UI.showToast("已清理 " + idsToDelete.length + " 张已闭环记录照片", "success");
        });
      });
    });

    refreshImageStorageStats();
    if (cleanImgNode) {
      imgCard.appendChild(cleanImgNode);
    }
    tabSync.appendChild(imgCard);

    // 系统与关于：离线就绪状态 + 自动更新开关
    if (sysOffNode) {
      if (sysAuNode) {
        sysOffNode.appendChild(sysAuNode);
      }
      sysOffNode.style.marginTop = "0";
      tabSys.appendChild(sysOffNode);
    } else if (sysAuNode) {
      const auWrap = document.createElement("div");
      auWrap.className = "card";
      auWrap.style.padding = "10px 14px";
      auWrap.appendChild(sysAuNode);
      tabSys.appendChild(auWrap);
    }

    // 手机安装为桌面 App（PWA）指引区
    const pwaCard = document.createElement("div");
    pwaCard.className = "card";
    const pwaTitle = document.createElement("h3");
    pwaTitle.className = "card-title";
    pwaTitle.style.marginBottom = "6px";
    pwaTitle.textContent = "手机桌面安装（支持离线使用）";
    pwaCard.appendChild(pwaTitle);

    if (state.deferredInstallPrompt) {
      const installBtn = document.createElement("button");
      installBtn.type = "button";
      installBtn.className = "btn btn-primary btn-block";
      installBtn.style.marginBottom = "8px";
      installBtn.textContent = "一键安装到手机桌面";
      installBtn.addEventListener("click", function () {
        const promptEvent = state.deferredInstallPrompt;
        state.deferredInstallPrompt = null;
        promptEvent.prompt();
        promptEvent.userChoice.then(function () {
          close();
        });
      });
      pwaCard.appendChild(installBtn);
    }

    const pwaGuide = document.createElement("p");
    pwaGuide.className = "card-note";
    pwaGuide.style.marginTop = "0";
    pwaGuide.textContent =
      "• 苹果手机（Safari）：点击底部“分享”按钮 → 选择“添加到主屏幕”。\n" +
      "• 安卓手机（Chrome/Edge/系统浏览器）：点击右上角菜单 → 选择“添加到主屏幕”或“安装应用”。\n" +
      "• 离线生效前提：通过 HTTPS 网址或局域网 HTTP 首次打开后，页面与两份赔偿标准将自动缓存在本机。";
    pwaCard.appendChild(pwaGuide);

    tabSys.appendChild(pwaCard);
    // 将「版本与更新记录」卡片统一置于「系统与关于」底部（保留 versionBadge 5连点解锁）
    tabSys.appendChild(versionCard);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "设置",
      bodyEl: body,
      footerEl: footer
    });

    importBtn.addEventListener("click", function () {
      const fileInput = document.getElementById("json-import-input");
      if (!fileInput) {
        return;
      }
      fileInput.value = "";
      fileInput.onchange = function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const rawText = String(reader.result || "");
            let rawObj = null;
            try { rawObj = JSON.parse(rawText); } catch (_) {}
            const parsed = App.Storage.parseBackupPayload(rawText);
            const restoreContactsExtras = function () {
              const ex = rawObj && rawObj.contactsExtras;
              if (ex && typeof ex === "object") {
                try {
                  if (ex.companyContactsLocal && typeof ex.companyContactsLocal === "object") {
                    global.localStorage.setItem("luzheng_company_contacts_local_v1", JSON.stringify(ex.companyContactsLocal));
                  }
                  if (ex.companyContactOverrides && typeof ex.companyContactOverrides === "object") {
                    global.localStorage.setItem("luzheng_company_contact_overrides_v1", JSON.stringify(ex.companyContactOverrides));
                  }
                  if (Array.isArray(ex.teamGroups) && ex.teamGroups.length > 0) {
                    global.localStorage.setItem("luzheng_team_groups_v1", JSON.stringify(ex.teamGroups));
                  }
                } catch (_) {}
              }
              // 同步恢复障碍物明细、桥涵明细及监控群自定义话术模板（增量模式按 id 去重合并，覆盖模式直接替换）
              const dex = rawObj && rawObj.dutyExtras;
              if (dex && typeof dex === "object") {
                try {
                  const mergeById = function (key, incoming) {
                    if (!Array.isArray(incoming)) return;
                    if (importMode !== "merge") {
                      global.localStorage.setItem(key, JSON.stringify(incoming));
                      return;
                    }
                    const loc = readLocalJsonSafe(key);
                    const base = Array.isArray(loc) ? loc.slice() : [];
                    const seen = new Set(base.map(function (x) { return x && x.id; }).filter(Boolean));
                    incoming.forEach(function (it) {
                      if (it && (!it.id || !seen.has(it.id))) {
                        if (it.id) seen.add(it.id);
                        base.push(it);
                      }
                    });
                    global.localStorage.setItem(key, JSON.stringify(base));
                  };
                  mergeById("luzheng_obstacle_logs_v1", dex.obstacleLogs);
                  mergeById("luzheng_bridge_logs_v1", dex.bridgeLogs);
                  if (dex.monitorTemplates && typeof dex.monitorTemplates === "object") {
                    if (importMode === "merge") {
                      const locTpls = readLocalJsonSafe("luzheng_monitor_templates_v1");
                      const mergedTpls = (locTpls && typeof locTpls === "object") ? Object.assign({}, locTpls) : {};
                      Object.keys(dex.monitorTemplates).forEach(function (tk) {
                        const inArr = Array.isArray(dex.monitorTemplates[tk]) ? dex.monitorTemplates[tk] : [];
                        const baseArr = Array.isArray(mergedTpls[tk]) ? mergedTpls[tk].slice() : [];
                        const seenT = new Set(baseArr.map(function (x) { return x && x.id; }).filter(Boolean));
                        inArr.forEach(function (t) {
                          if (t && (!t.id || !seenT.has(t.id))) {
                            if (t.id) seenT.add(t.id);
                            baseArr.push(t);
                          }
                        });
                        mergedTpls[tk] = baseArr;
                      });
                      global.localStorage.setItem("luzheng_monitor_templates_v1", JSON.stringify(mergedTpls));
                    } else {
                      global.localStorage.setItem("luzheng_monitor_templates_v1", JSON.stringify(dex.monitorTemplates));
                    }
                  }
                } catch (_) {}
              }
              if (rawObj && rawObj.customDb && App.CustomDB && typeof App.CustomDB.mergePayload === "function") {
                App.CustomDB.mergePayload(rawObj.customDb, importMode === "merge" ? "merge" : "overwrite");
              }
            };
            if (importMode === "merge" && typeof App.Storage.mergeBackupPayload === "function") {
              const merged = App.Storage.mergeBackupPayload(
                {
                  data: state.data,
                  quickTags: state.quickTags,
                  shiftReminders: state.shiftReminders,
                  vehicles: state.vehicles,
                  serviceAreas: state.serviceAreas,
                  weekdayReminders: state.weekdayReminders,
                  compQuickTags: App.Storage.loadCompQuickTags ? App.Storage.loadCompQuickTags() : [],
                  squadSettings: App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : null
                },
                parsed
              );
              if (!App.Storage.saveData(merged.data)) return;
              state.data = merged.data;
              state.quickTags = merged.quickTags;
              state.shiftReminders = merged.shiftReminders;
              state.vehicles = merged.vehicles || [];
              state.serviceAreas = merged.serviceAreas || [];
              state.weekdayReminders = merged.weekdayReminders || App.Storage.createEmptyWeekdayReminders();
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
              App.Storage.saveVehicles(state.vehicles);
              if (App.Storage.saveServiceAreas) {
                App.Storage.saveServiceAreas(state.serviceAreas);
              }
              if (App.Storage.saveCompQuickTags && Array.isArray(merged.compQuickTags)) {
                App.Storage.saveCompQuickTags(merged.compQuickTags);
              }
              if (App.Storage.saveSquadSettings && merged.squadSettings) {
                App.Storage.saveSquadSettings(merged.squadSettings);
              }
              App.Storage.saveWeekdayReminders(state.weekdayReminders);
              restoreContactsExtras();
              updateUrgentBadge();
              updateBackupReminderDot();
              App.renderCurrentTab();
              close();
              const st = merged.stats || { added: 0, updated: 0, skipped: 0 };
              App.UI.showToast(
                "增量恢复完成：新增 " + st.added + " 条、跳过重复 " + st.skipped + " 条、更新 " + st.updated + " 条",
                "success"
              );
              return;
            }
            App.UI.confirmDialog(
              "确认全量覆盖恢复",
              (rawObj && rawObj.exportScope && rawObj.exportScope !== "all"
                ? "检测到该文件为单模块导出包，建议改用「增量合并恢复」。全量覆盖将清空当前全部本地数据，是否继续？"
                : "全量覆盖将清空当前全部本地数据并替换为所选 JSON 文件内容，是否继续？"),
              { confirmText: "确认覆盖恢复", danger: true }
            ).then(function (confirmed) {
              if (!confirmed) {
                return;
              }
              if (!App.Storage.saveData(parsed.data)) return;
              state.data = parsed.data;
              state.quickTags = parsed.quickTags;
              state.shiftReminders = parsed.shiftReminders;
              state.vehicles = parsed.vehicles || [];
              state.serviceAreas = parsed.serviceAreas || [];
              state.weekdayReminders = parsed.weekdayReminders || App.Storage.createEmptyWeekdayReminders();
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
              App.Storage.saveVehicles(state.vehicles);
              if (App.Storage.saveServiceAreas) {
                App.Storage.saveServiceAreas(state.serviceAreas);
              }
              if (App.Storage.saveCompQuickTags && Array.isArray(parsed.compQuickTags)) {
                App.Storage.saveCompQuickTags(parsed.compQuickTags);
              }
              if (App.Storage.saveSquadSettings && parsed.squadSettings) {
                App.Storage.saveSquadSettings(parsed.squadSettings);
              }
              restoreContactsExtras();
              App.Storage.saveWeekdayReminders(state.weekdayReminders);
              updateUrgentBadge();
              updateBackupReminderDot();
              App.renderCurrentTab();
              close();
              App.UI.showToast("已成功从 JSON 全量覆盖恢复全部数据", "success");
            });
          } catch (error) {
            console.error("[luzheng-import] 解析备份文件失败:", error);
            App.UI.showToast("导入失败：JSON 文件格式无效或已损坏", "error");
          }
        };
        reader.onerror = function () {
          App.UI.showToast("读取本地文件失败，请重试", "error");
        };
        reader.readAsText(file, "utf-8");
      };
      fileInput.click();
    });

    footer.addEventListener("click", close);
  }

  /**
   * 绑定全局导航、悬浮 + 按钮、备份入口及定时刷新器。
   * @returns {void}
   */
  function bindGlobalEvents() {
    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        App.navigateTo(btn.dataset.tab);
      });
    });

    const fab = document.getElementById("global-fab");
    if (fab) {
      fab.addEventListener("click", function () {
        const cfg = getActiveFabConfig();
        if (cfg && typeof cfg.action === "function") {
          cfg.action();
        }
      });
    }

    const themeBtn = document.getElementById("theme-toggle-btn");
    if (themeBtn) {
      themeBtn.addEventListener("click", cycleThemeMode);
    }

    // 点击顶部「路政工作台」标题返回默认首页（当班情况），已在首页时平滑回顶；长按 1500ms 静默切换完整/沙箱模式
    const brandTitleEl = document.querySelector(".brand-title");
    if (brandTitleEl) {
      brandTitleEl.style.userSelect = "none";
      brandTitleEl.style.webkitUserSelect = "none";
      let longPressTimer = null;
      const clearLongPress = function () {
        if (longPressTimer) {
          global.clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };
      brandTitleEl.addEventListener("pointerdown", function () {
        clearLongPress();
        longPressTimer = global.setTimeout(function () {
          longPressTimer = null;
          try {
            if (isFullModeUnlocked()) {
              global.localStorage.removeItem(FULL_MODE_SESSION_KEY);
            } else {
              global.localStorage.setItem(FULL_MODE_SESSION_KEY, "1");
            }
          } catch (_) {}
          if (global.navigator && typeof global.navigator.vibrate === "function") {
            try { global.navigator.vibrate(30); } catch (_) {}
          }
          syncSandboxBodyClass();
          if (!isSilentSandbox()) {
            runSilentCasePiiPurge();
          }
          renderCurrentTab();
        }, 1500);
      });
      brandTitleEl.addEventListener("pointerup", clearLongPress);
      brandTitleEl.addEventListener("pointercancel", clearLongPress);
      brandTitleEl.addEventListener("pointerleave", clearLongPress);
    }
    const brandHomeBtn = document.getElementById("brand-home-btn");
    if (brandHomeBtn) {
      brandHomeBtn.addEventListener("click", function () {
        if (state.activeTab !== "shift-stats") {
          App.navigateTo("shift-stats");
        } else if (typeof global.scrollTo === "function") {
          global.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    }

    // 桌面端鼠标悬停实现 macOS Dock 磁吸放大效果；手机/触屏端不挂载悬停监听，防误触
    const bottomNavForDock = document.querySelector(".bottom-nav");
    const isFineHoverDevice =
      typeof global.matchMedia === "function" &&
      global.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (bottomNavForDock && isFineHoverDevice) {
      const dockTabs = Array.from(bottomNavForDock.querySelectorAll(".nav-tab"));
      function clearDockClasses() {
        dockTabs.forEach(function (t) {
          t.classList.remove("is-dock-hover", "is-dock-neighbor");
        });
      }
      dockTabs.forEach(function (tab, idx) {
        tab.addEventListener("mouseenter", function () {
          clearDockClasses();
          tab.classList.add("is-dock-hover");
          if (dockTabs[idx - 1]) {
            dockTabs[idx - 1].classList.add("is-dock-neighbor");
          }
          if (dockTabs[idx + 1]) {
            dockTabs[idx + 1].classList.add("is-dock-neighbor");
          }
        });
      });
      bottomNavForDock.addEventListener("mouseleave", clearDockClasses);
    }

    const backupBtn = document.getElementById("data-backup-btn");
    if (backupBtn) {
      backupBtn.addEventListener("click", openDataBackupModal);
    }

    const alertClose = document.getElementById("global-alert-close");
    if (alertClose) {
      alertClose.addEventListener("click", App.UI.hideGlobalAlert);
    }

    // 多标签页打开时同步最新本地数据
    global.addEventListener("storage", function (event) {
      if (event.key === THEME_MODE_KEY) {
        state.themeMode = loadThemeMode();
        applyTheme();
      }
      if (event.key === UI_SCALE_KEY) {
        applyUiScale(loadUiScale());
      }
      if (event.key === null || getViewStorageKeys().indexOf(event.key) !== -1) {
        App.queueStorageReload();
      }
    });
    function resumeStorageReload() {
      if (pendingStorageReload) App.queueStorageReload();
    }
    document.addEventListener("focusout", function () {
      if (pendingStorageReload) global.setTimeout(resumeStorageReload, 0);
    });
    const modalRoot = document.getElementById("modal-root");
    if (modalRoot && typeof global.MutationObserver === "function") {
      new global.MutationObserver(resumeStorageReload).observe(modalRoot, { childList: true });
    }

    // 每分钟刷新一次逾期时长、角标、自动深色主题及固定工作跨周期自动重置，弹窗打开时不打断用户输入
    global.setInterval(function () {
      applyTheme();
      updateUrgentBadge();
      const modalRoot = document.getElementById("modal-root");
      const hasOpenModal = modalRoot && modalRoot.children.length > 0;
      const routineMod = App.Modules && App.Modules.routine;
      let routineReset = [];
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        routineReset = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
      }
      if (!hasOpenModal && (state.activeTab === "issues" || (state.activeTab === "routine" && routineReset.length > 0))) {
        App.renderCurrentTab();
      }
    }, 60 * 1000);

    // 手机从后台切回前台时检查自动深色主题与固定工作是否跨日/跨周/跨月
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") {
        return;
      }
      resumeStorageReload();
      const holidayExpiredNow = checkHolidayModeExpiry();
      if (holidayExpiredNow && !hasProtectedEditor()) {
        App.renderCurrentTab();
      }
      applyTheme();
      const routineMod = App.Modules && App.Modules.routine;
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        const resetCycles = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
        const modalRoot = document.getElementById("modal-root");
        const hasOpenModal = modalRoot && modalRoot.children.length > 0;
        if (resetCycles.length > 0 && state.activeTab === "routine" && !hasOpenModal) {
          App.renderCurrentTab();
        }
      }
    });
  }

  /**
   * 手动检查 Service Worker 更新并清理旧缓存后重载，解决极端情况下手机卡旧版的问题。
   * @returns {void}
   */
  function forceCheckUpdate() {
    if (!("serviceWorker" in navigator)) {
      global.location.reload();
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      global.location.reload();
      return;
    }
    App.UI.showToast("正在检查最新版本...", "info");
    navigator.serviceWorker
      .getRegistration()
      .then(function (reg) {
        if (reg) {
          return reg.update();
        }
        return null;
      })
      .then(function () {
        if (global.caches && typeof global.caches.keys === "function") {
          return global.caches.keys().then(function (keys) {
            return Promise.all(
              keys.map(function (k) {
                return global.caches.delete(k);
              })
            );
          });
        }
        return null;
      })
      .then(function () {
        global.location.reload();
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] 手动刷新缓存失败:", error);
        App.UI.showToast("当前可能处于离线状态，暂无法拉取更新", "warning");
      });
  }

  /**
   * 在 http/https 环境下注册 Service Worker，实现手机端离线缓存与平滑自动更新。
   * 本地 file:// 直接双击打开时自动跳过，避免控制台报错。
   * @returns {void}
   */
  const AUTO_UPDATE_KEY = "luzheng_auto_update_enabled_v1";

  function loadAutoUpdateEnabled() {
    try {
      return global.localStorage && global.localStorage.getItem(AUTO_UPDATE_KEY) === "true";
    } catch (_) {
      return false;
    }
  }

  function saveAutoUpdateEnabled(enabled) {
    try {
      global.localStorage && global.localStorage.setItem(AUTO_UPDATE_KEY, enabled ? "true" : "false");
    } catch (_) {}
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      return;
    }

    // 发现新版本 SW 时严禁自动强刷（避免打断正在填写的表单或隧道内刷成白屏）
    let updateBannerShown = false;
    function showSwUpdateBanner() {
      if (updateBannerShown || !global.document || !global.document.body) return;
      updateBannerShown = true;
      const bar = global.document.createElement("div");
      bar.id = "sw-update-banner";
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(74px + env(safe-area-inset-bottom, 0px));z-index:8500;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:10px;background:#1E3A8A;color:#FFFFFF;font-size:12.5px;box-shadow:0 6px 18px rgba(15,23,42,0.28);";
      const txt = global.document.createElement("span");
      txt.textContent = "发现新版本，空闲时点此刷新";
      const ops = global.document.createElement("div");
      ops.style.cssText = "display:flex;gap:6px;flex-shrink:0;";
      const relBtn = global.document.createElement("button");
      relBtn.type = "button";
      relBtn.style.cssText = "border:0;border-radius:6px;padding:4px 10px;background:#38BDF8;color:#0F172A;font-size:12px;font-weight:700;cursor:pointer;";
      relBtn.textContent = "刷新";
      relBtn.addEventListener("click", function () {
        global.location.reload();
      });
      const dismissBtn = global.document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.style.cssText = "border:1px solid rgba(255,255,255,0.4);border-radius:6px;padding:4px 8px;background:transparent;color:#FFFFFF;font-size:12px;cursor:pointer;";
      dismissBtn.textContent = "稍后";
      dismissBtn.addEventListener("click", function () {
        bar.remove();
      });
      ops.appendChild(relBtn);
      ops.appendChild(dismissBtn);
      bar.appendChild(txt);
      bar.appendChild(ops);
      global.document.body.appendChild(bar);
    }

    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!loadAutoUpdateEnabled()) {
        return;
      }
      const modalRoot = global.document && global.document.getElementById("modal-root");
      const hasOpenModal = Boolean(modalRoot && modalRoot.children && modalRoot.children.length > 0);
      const ae = global.document && global.document.activeElement;
      const isTyping = Boolean(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ""));
      if (!hasOpenModal && !isTyping) {
        global.location.reload();
        return;
      }
      showSwUpdateBanner();
    });

    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then(function (registration) {
        // 仅当用户开启「自动更新」且处于联网状态时，切回前台才主动检测新版本
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible" && loadAutoUpdateEnabled() && navigator.onLine !== false) {
            registration.update().catch(function () {});
          }
        });
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] Service Worker 注册失败:", error);
      });
  }

  /**
   * 仅在大版本（major: true）升级且并非全新设备首次打开时，弹出一次 What's New 更新提醒。
   * @returns {void}
   */
  function maybeShowWhatsNewModal() {
    let lastSeen = "";
    try {
      lastSeen = String(global.localStorage.getItem(LAST_SEEN_VERSION_KEY) || "").trim();
    } catch (_) {
      return;
    }

    // 全新设备首次打开：静默写入当前版本号，不弹更新窗
    if (!lastSeen) {
      try {
        global.localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
      } catch (_) {}
      return;
    }

    if (lastSeen === APP_VERSION) {
      return;
    }

    const curEntry = CHANGELOG.find(function (item) {
      return item && item.version === APP_VERSION;
    });
    if (!curEntry || !(curEntry.major === true || curEntry.type === "major")) {
      return;
    }

    function markSeen() {
      try {
        global.localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
      } catch (_) {}
    }

    const body = document.createElement("div");
    body.className = "section-stack";

    const card = document.createElement("div");
    card.className = "changelog-entry is-latest";
    card.style.margin = "0";

    const ul = document.createElement("ul");
    ul.className = "changelog-list";
    ul.style.fontSize = "13.5px";
    (Array.isArray(curEntry.items) ? curEntry.items.slice(0, 5) : []).forEach(function (txt) {
      const li = document.createElement("li");
      li.textContent = txt;
      ul.appendChild(li);
    });
    card.appendChild(ul);
    body.appendChild(card);

    const hint = document.createElement("p");
    hint.className = "text-muted";
    hint.style.margin = "0";
    hint.style.fontSize = "12px";
    hint.textContent = "后续可在右上角「备份/恢复 → 更新记录」中随时回看历次更新。";
    body.appendChild(hint);

    const footer = document.createDocumentFragment();
    const viewAllBtn = document.createElement("button");
    viewAllBtn.type = "button";
    viewAllBtn.className = "btn btn-outline";
    viewAllBtn.textContent = "查看完整更新记录";

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "知道了";

    footer.appendChild(viewAllBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "工作台已更新至 " + APP_VERSION,
      bodyEl: body,
      footerEl: footer
    });

    okBtn.addEventListener("click", function () {
      markSeen();
      close();
    });
    viewAllBtn.addEventListener("click", function () {
      markSeen();
      close();
      openDataBackupModal({ expandChangelog: true });
    });
  }

  // 全局共享班组筛选状态（ALL | CURRENT），联动「当班情况」路线分段与「事件跟踪」Tab
  const TEAM_FILTER_KEY = "luzheng_team_filter_v1";
  const LAST_CREW_KEY = "luzheng_last_crew_name_v1";

  App.getCurrentShiftTeam = function () {
    try {
      return String(global.localStorage.getItem(LAST_CREW_KEY) || "").trim() || "A班";
    } catch (_) {
      return "A班";
    }
  };

  App.getGlobalTeamFilter = function () {
    try {
      const v = String(global.localStorage.getItem(TEAM_FILTER_KEY) || "CURRENT").trim();
      return v === "CURRENT" ? "CURRENT" : "ALL";
    } catch (_) {
      return "ALL";
    }
  };

  App.setGlobalTeamFilter = function (mode) {
    const next = mode === "CURRENT" ? "CURRENT" : "ALL";
    try {
      global.localStorage.setItem(TEAM_FILTER_KEY, next);
    } catch (_) {}
    return next;
  };

  /**
   * 应用启动入口。
   * @returns {void}
   */
  function init() {
    try {
      initWorkBench();
    } catch (error) {
      console.error("[init]", error);
      showStartupFailure("启动异常：" + (error && error.message ? error.message : String(error)));
    }
  }

  function runOptionalStartupStep(label, fn) {
    try { fn(); } catch (error) { console.error("[init] " + label, error); }
  }

  function initWorkBench() {
    App.Storage.setErrorListener(function (message) {
      if (App.UI && typeof App.UI.showGlobalAlert === "function") App.UI.showGlobalAlert(message);
    });

    runOptionalStartupStep("安装提示", function () {
      global.addEventListener("beforeinstallprompt", function (event) {
        event.preventDefault();
        state.deferredInstallPrompt = event;
      });
    });
    runOptionalStartupStep("主题与显示缩放", function () {
      state.themeMode = loadThemeMode();
      applyTheme();
      applyUiScale(loadUiScale());
    });
    state.data = App.Storage.loadData();
    runOptionalStartupStep("快捷标签", function () { state.quickTags = App.Storage.loadQuickTags(); });
    runOptionalStartupStep("班次提醒", function () { state.shiftReminders = App.Storage.loadShiftReminders(); });
    runOptionalStartupStep("车辆配置", function () { state.vehicles = App.Storage.loadVehicles(); });
    runOptionalStartupStep("服务区配置", function () {
      state.serviceAreas = App.Storage.loadServiceAreas ? App.Storage.loadServiceAreas() : [];
    });
    runOptionalStartupStep("固定日提醒", function () { state.weekdayReminders = App.Storage.loadWeekdayReminders(); });

    const protectedData = App.Storage.isMainDataProtected && App.Storage.isMainDataProtected();
    if (!protectedData) runOptionalStartupStep("固定工作周期检查", function () {
      if (App.Modules && App.Modules.routine && typeof App.Modules.routine.checkAndResetCycles === "function") {
        App.Modules.routine.checkAndResetCycles({ silent: true });
      }
    });

    runOptionalStartupStep("巡查加载校正", repairPatrolOnLoad);
    if (!protectedData) runOptionalStartupStep("节假日模式到期检查", function () {
      checkHolidayModeExpiry({ skipEditorGuard: true });
    });
    viewStorageSnapshot = readViewStorage(getViewStorageKeys());
    runOptionalStartupStep("全局事件", bindGlobalEvents);
    if (!protectedData) runOptionalStartupStep("底部角标", updateUrgentBadge);
    runOptionalStartupStep("备份提醒", updateBackupReminderDot);
    syncSandboxBodyClass();
    if (!protectedData) runOptionalStartupStep("自动消去敏感信息", runSilentCasePiiPurge);
    App.renderCurrentTab();
    if (typeof global.hideAppSplash === "function") global.hideAppSplash();
    // 延后启动云同步与只读看板后台轮询，避免与首屏资源抢占带宽
    global.setTimeout(function () {
      if (protectedData) return;
      runOptionalStartupStep("云同步", function () {
        if (App.Sync && typeof App.Sync.init === "function") App.Sync.init();
      });
      runOptionalStartupStep("实时看板", function () {
        if (App.RealtimeDashboard && typeof App.RealtimeDashboard.init === "function") App.RealtimeDashboard.init();
      });
    }, 1500);
    runOptionalStartupStep("存储持久化", function () {
      if (App.ImageStore && typeof App.ImageStore.requestPersistence === "function") App.ImageStore.requestPersistence();
      if (navigator && navigator.storage && typeof navigator.storage.persist === "function") {
        navigator.storage.persist().catch(function () {});
      }
    });
    // 首屏后浏览器空闲期后台静默预热静态数据（兼容 iOS Safari setTimeout 兜底）
    const scheduleIdleWarm = function (fn) {
      if (typeof global.requestIdleCallback === "function") {
        global.requestIdleCallback(fn, { timeout: 2000 });
      } else {
        global.setTimeout(fn, 300);
      }
    };
    scheduleIdleWarm(function () {
      try {
        if ("caches" in global && typeof global.fetch === "function") {
          global.fetch("./data/postcodes.json", { cache: "force-cache" }).catch(function () {});
        }
      } catch (_) {}
    });
    runOptionalStartupStep("离线服务", registerServiceWorker);
    if (!protectedData) global.setTimeout(function () {
      runOptionalStartupStep("版本提示", maybeShowWhatsNewModal);
    }, 450);
  }

  App.openDataBackupModal = openDataBackupModal;
  App.getBackupReminderStatus = getBackupReminderStatus;
  init();
})(window);
