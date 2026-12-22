(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 主业务数据与快捷标签按需求分开键名存储，均保持初始为空表
  const DATA_KEY = "luzheng_workbench_data_v1";
  const QUICK_TAGS_KEY = "luzheng_issue_quick_tags_v1";
  const SCHEMA_VERSION = 1;

  /** @type {Function | null} */
  let errorListener = null;

  /**
   * 创建全新的空业务数据结构，保证空表启动且无任何假数据。
   * @returns {object} 空业务数据对象
   */
  function createEmptyData() {
    return {
      version: SCHEMA_VERSION,
      issues: [],
      compensations: [],
      priceMemory: [],
      controlZone: {
        projects: [],
        villages: [],
        focusAreas: []
      },
      routine: {
        templates: [],
        months: {}
      },
      contacts: [],
      contactCategories: [],
      riskTypes: []
    };
  }

  /**
   * 注册存储异常回调，用于在界面顶部显式提醒用户。
   * @param {Function} callback - 接收中文错误文案的回调函数
   * @returns {void}
   */
  function setErrorListener(callback) {
    errorListener = typeof callback === "function" ? callback : null;
  }

  /**
   * 统一上报存储异常，避免静默失败。
   * @param {string} message - 展示给用户的简体中文错误提示
   * @param {unknown} error - 原始异常对象
   * @returns {void}
   */
  function reportError(message, error) {
    console.error("[luzheng-storage]", message, error);
    if (errorListener) {
      errorListener(message);
    }
  }

  /**
   * 规范化并兜底主业务数据结构，兼容旧备份或部分字段缺失情况。
   * @param {unknown} raw - 反序列化后的对象
   * @returns {object} 结构完整的业务数据对象
   */
  function normalizeData(raw) {
    const base = createEmptyData();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("数据结构无效，应为 JSON 对象");
    }

    const cz = raw.controlZone && typeof raw.controlZone === "object" ? raw.controlZone : {};
    const routine = raw.routine && typeof raw.routine === "object" ? raw.routine : {};

    return {
      version: SCHEMA_VERSION,
      issues: Array.isArray(raw.issues) ? raw.issues : base.issues,
      compensations: Array.isArray(raw.compensations) ? raw.compensations : base.compensations,
      priceMemory: Array.isArray(raw.priceMemory) ? raw.priceMemory : base.priceMemory,
      controlZone: {
        projects: Array.isArray(cz.projects) ? cz.projects : [],
        villages: Array.isArray(cz.villages) ? cz.villages : [],
        focusAreas: Array.isArray(cz.focusAreas) ? cz.focusAreas : []
      },
      routine: {
        templates: Array.isArray(routine.templates) ? routine.templates : [],
        months: routine.months && typeof routine.months === "object" && !Array.isArray(routine.months)
          ? routine.months
          : {}
      },
      contacts: Array.isArray(raw.contacts) ? raw.contacts : base.contacts,
      contactCategories: normalizeStringArray(raw.contactCategories),
      riskTypes: normalizeStringArray(raw.riskTypes)
    };
  }

  /**
   * 去重并清洗字符串数组（如自定义标签、分类）。
   * @param {unknown} list - 原始值
   * @returns {string[]} 清洗后的字符串数组
   */
  function normalizeStringArray(list) {
    if (!Array.isArray(list)) {
      return [];
    }
    const seen = new Set();
    const result = [];
    list.forEach(function (item) {
      if (typeof item === "string") {
        const text = item.trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          result.push(text);
        }
      }
    });
    return result;
  }

  /**
   * 读取全部主业务数据。
   * @returns {object} 业务数据对象
   */
  function loadData() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(DATA_KEY);
    } catch (error) {
      reportError("无法读取浏览器本地存储，当前数据仅在本次会话中暂存。", error);
      return createEmptyData();
    }

    if (!rawText) {
      return createEmptyData();
    }

    try {
      const parsed = JSON.parse(rawText);
      return normalizeData(parsed);
    } catch (error) {
      reportError("本地存储的数据已损坏，已暂按空表加载，建议从备份 JSON 恢复。", error);
      return createEmptyData();
    }
  }

  /**
   * 持久化主业务数据到 localStorage。
   * @param {object} data - 完整业务数据对象
   * @returns {boolean} 是否写入成功
   */
  function saveData(data) {
    try {
      global.localStorage.setItem(DATA_KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      const isQuota =
        error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
      const msg = isQuota
        ? "浏览器本地存储空间已满，本次修改未保存，请先导出 JSON 备份并清理历史数据。"
        : "写入浏览器本地存储失败，请检查隐私模式或存储权限设置。";
      reportError(msg, error);
      return false;
    }
  }

  /**
   * 读取问题录入的自定义快捷标签（独立 key 存储，初始为空）。
   * @returns {string[]} 快捷标签数组
   */
  function loadQuickTags() {
    let rawText = null;
    try {
      rawText = global.localStorage.getItem(QUICK_TAGS_KEY);
    } catch (error) {
      reportError("无法读取本地快捷标签，请检查浏览器存储权限。", error);
      return [];
    }

    if (!rawText) {
      return [];
    }

    try {
      return normalizeStringArray(JSON.parse(rawText));
    } catch (error) {
      reportError("本地快捷标签数据损坏，已暂按空列表展示。", error);
      return [];
    }
  }

  /**
   * 保存问题录入的自定义快捷标签。
   * @param {string[]} tags - 标签列表
   * @returns {boolean} 是否保存成功
   */
  function saveQuickTags(tags) {
    try {
      global.localStorage.setItem(QUICK_TAGS_KEY, JSON.stringify(normalizeStringArray(tags)));
      return true;
    } catch (error) {
      reportError("保存自定义快捷标签失败，请检查本地存储空间或权限。", error);
      return false;
    }
  }

  /**
   * 组装包含主业务数据与快捷标签的完整备份对象，用于导出 JSON。
   * @param {object} currentData - 当前内存中的主业务数据
   * @param {string[]} currentQuickTags - 当前内存中的快捷标签
   * @returns {object} 可序列化导出的备份包
   */
  function buildBackupPayload(currentData, currentQuickTags) {
    return {
      app: "luzheng-workbench",
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: normalizeData(currentData),
      quickTags: normalizeStringArray(currentQuickTags)
    };
  }

  /**
   * 解析并校验导入的 JSON 备份文本。
   * @param {string} jsonText - 用户选择的备份文件文本
   * @returns {{data: object, quickTags: string[]}} 校验通过后的全量数据
   */
  function parseBackupPayload(jsonText) {
    if (!jsonText || !jsonText.trim()) {
      throw new Error("导入文件内容为空");
    }
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("备份文件格式不正确");
    }

    // 同时兼容标准备份包结构与直接导出的主数据对象
    const rawData = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
    const normalizedData = normalizeData(rawData);
    const normalizedTags = Array.isArray(parsed.quickTags)
      ? normalizeStringArray(parsed.quickTags)
      : loadQuickTags();

    return {
      data: normalizedData,
      quickTags: normalizedTags
    };
  }

  App.Storage = {
    DATA_KEY: DATA_KEY,
    QUICK_TAGS_KEY: QUICK_TAGS_KEY,
    createEmptyData: createEmptyData,
    setErrorListener: setErrorListener,
    loadData: loadData,
    saveData: saveData,
    loadQuickTags: loadQuickTags,
    saveQuickTags: saveQuickTags,
    buildBackupPayload: buildBackupPayload,
    parseBackupPayload: parseBackupPayload
  };
})(window);
