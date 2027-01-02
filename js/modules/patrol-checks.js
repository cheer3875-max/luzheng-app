(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DIRECTIONS = ["广州方向", "广西方向", "双向"];
  let activeView = "construction";
  let siteFilter = "active"; // "active"（待查） | "ended"（已撤场）
  let siteDirFilter = "all"; // "all" | "up"（往广州） | "down"（往广西）
  let siteKeyword = "";
  let quickCapsuleFilter = ""; // "p1" | "high_lane" | "overnight" | "special" | "morning" | "record_high"
  let onlyMySquad = true; // 默认仅看本中队辖区桩号范围内的施工点
  let nonLaneExpanded = false; // 「不占道 / 移动作业（备查）」默认折叠
  let nonLaneKeyword = "";
  // 全局小设置：撤场核查是否计入当班「检查施工点」次数（默认开启，贴合三中队；其他中队可关闭）
  const EXIT_COUNT_STORAGE_KEY = "luzheng_construction_exit_counts_v1";

  function loadExitCountsAsCheck() {
    try {
      const val = global.localStorage.getItem(EXIT_COUNT_STORAGE_KEY);
      if (val === "false") {
        return false;
      }
    } catch (_) {
      // 忽略异常
    }
    return true;
  }

  function saveExitCountsAsCheck(enabled) {
    try {
      global.localStorage.setItem(EXIT_COUNT_STORAGE_KEY, enabled ? "true" : "false");
    } catch (_) {
      // 忽略异常
    }
  }

  /**
   * 从施工点 schedule / date 字段提取标准日期字符串 YYYY-MM-DD（支持 2026/12/27、2026-12-27、12月27日 等）。
   * @param {object} site - 施工点对象
   * @returns {string} YYYY-MM-DD 或空串
   */
  function extractConstructionDateStr(site) {
    if (!site || typeof site !== "object") return "";
    const text = String(site.date || site.schedule || "").trim();
    if (!text) return "";
    const full = /(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/.exec(text);
    if (full) {
      return full[1] + "-" + String(full[2]).padStart(2, "0") + "-" + String(full[3]).padStart(2, "0");
    }
    return "";
  }

  /**
   * 判断施工点日期是否严格大于今天（即未来日期报备计划，如明日 2026/12/27）。
   * @param {object} site - 施工点对象
   * @returns {"none"|"tomorrow"|"future"}
   */
  function getFuturePlanKind(site) {
    const siteDate = extractConstructionDateStr(site);
    if (!siteDate) return "none";
    const today = App.Utils.formatDateOnly(new Date());
    if (siteDate <= today) return "none";
    const tDate = new Date(today + "T00:00:00");
    const sDate = new Date(siteDate + "T00:00:00");
    const diffDays = Math.round((sDate - tDate) / 86400000);
    return diffDays === 1 ? "tomorrow" : "future";
  }

  function isFutureConstructionSite(site) {
    return getFuturePlanKind(site) !== "none";
  }

  /**
   * 判断施工点报备日期是否严格早于今天（过期计划）。
   * 仅用于自动归档「从未进场」的过期报备；已进场未撤场的施工必须保留移交跟进。
   * @param {object} site - 施工点对象
   * @returns {boolean}
   */
  function isPastConstructionSite(site) {
    const siteDate = extractConstructionDateStr(site);
    if (!siteDate) return false;
    const today = App.Utils.formatDateOnly(new Date());
    return siteDate < today;
  }

  function getEntryStatus(site) {
    if (!site) return "未进场";
    if (site.entryStatus === "不进场") return "不进场";
    return site.entryStatus === "已进场" ? "已进场" : "未进场";
  }

  function getExitStatus(site) {
    if (!site) return "未撤场";
    if (site.status === "已结束" || site.exitStatus === "已撤场") return "已撤场";
    if (site.exitStatus === "正在撤场") return "正在撤场";
    return "未撤场";
  }

  function getConstructionArchiveState(site) {
    if (site.entryStatus === "不进场" || site.status === "不进场" || site.status === "未进场（已归档）" ||
        site.exitStatus === "未进场" || site.exitStatus === "未进场（已归档）") return "no-entry";
    if (site.status === "已撤场" || site.stage === "已撤场" || getExitStatus(site) === "已撤场") return "withdrawn";
    return "";
  }

  /**
   * 统一列表分栏、徽章、操作和统计。历史记录的「未进场」默认值仍表示待确认，显式归档字段优先。
   * @param {object} site - 施工台账记录
   * @returns {string} 卡片业务状态
   */
  function getConstructionState(site) {
    const archive = getConstructionArchiveState(site);
    if (archive) return archive;
    if (site.status === "待整改" || site.stage === "整改") return "rectify";
    if (getExitStatus(site) === "正在撤场" || [site.stage, site.status].some(function (value) {
      return value === "撤场中" || value === "正在撤场";
    })) return "exiting";
    if (site.stage === "布设中" || site.status === "布设中") return "setup";
    // 手动恢复的报备可以重新确认，即使原计划日期已经过去。
    if (site.stage === "待进场") return "pending";
    if (site.manualEnteredAt) return "active";
    if (isFutureConstructionSite(site)) return "pending";
    if (site.status !== "待进场" && site.status !== "计划" &&
        (getEntryStatus(site) === "已进场" || (site.status === "在施" && !site.entryStatus))) return "active";
    if (isPastConstructionSite(site)) return "no-entry";
    return "pending";
  }

  function isConstructionArchived(site) {
    const state = getConstructionState(site);
    return state === "no-entry" || state === "withdrawn";
  }

  // ==================== 出发前速览与 4 行信息胶囊纯函数（复用 App.ConstructionRiskEngine） ====================
  function getShiftDefs() {
    const cfgShifts = (App.ProjectConfig && App.ProjectConfig.getActiveProjectContext && (App.ProjectConfig.getActiveProjectContext().config || {}).shifts) || null;
    if (Array.isArray(cfgShifts) && cfgShifts.length > 0) return cfgShifts;
    return [
      { key: "night", name: "晚班", startMin: 0, endMin: 480 },
      { key: "morning", name: "早班", startMin: 480, endMin: 960 },
      { key: "middle", name: "中班", startMin: 960, endMin: 1440 }
    ];
  }

  function parseScheduleWindowMin(scheduleStr) {
    const s = String(scheduleStr || "").replace(/：/g, ":").replace(/[–—~至到]/g, "-");
    const m = s.match(/(\d{1,2}):(\d{2})\s*-\s*(?:次日)?\s*(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const sm = Number(m[1]) * 60 + Number(m[2]);
    let em = Number(m[3]) * 60 + Number(m[4]);
    if (!Number.isFinite(sm) || !Number.isFinite(em)) return null;
    const cross = /次日/.test(s) || em <= sm;
    if (cross) em += 1440;
    return { startMin: sm, endMin: em, durationMin: em - sm, startLabel: m[1].padStart(2, "0") + ":" + m[2], endLabel: m[3].padStart(2, "0") + ":" + m[4], cross: cross };
  }

  function computeShiftOverlapInfo(scheduleStr) {
    const win = parseScheduleWindowMin(scheduleStr);
    if (!win) return { label: "", hasMorning: false, durationText: "" };
    const defs = getShiftDefs();
    const hit = [];
    defs.forEach(function (df) {
      const overlaps = [0, 1440].some(function (off) {
        const s = Math.max(win.startMin, df.startMin + off);
        const e = Math.min(win.endMin, df.endMin + off);
        return e > s;
      });
      if (overlaps && hit.indexOf(df.name) === -1) hit.push(df.name);
    });
    const hrs = Math.round((win.durationMin / 60) * 10) / 10;
    const label = hit.length === 0 ? "" : (hit.length === 1 ? hit[0] : ("跨" + hit.map(function (n) { return n.replace(/班$/, ""); }).join("/") + "班"));
    return { label: label, hasMorning: hit.indexOf("早班") !== -1, durationText: hrs > 0 ? (hrs + "h") : "" };
  }

  function computeDynamicPlanStatus(site, nowMs) {
    const state = getConstructionState(site);
    if (state === "no-entry") return { label: "未进场", tone: "warning" };
    if (state === "withdrawn") return { label: "已撤场", tone: "neutral" };
    if (state === "rectify") return { label: "待整改", tone: "danger" };
    if (state === "exiting") return { label: "撤场中", tone: "warning" };
    if (state === "setup") return { label: "布设中", tone: "primary" };
    if (state === "active") return { label: "在施", tone: "primary" };

    const now = new Date(nowMs || Date.now());
    const sched = String(site.schedule || "").replace(/：/g, ":");
    const dm = sched.match(/(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})/);
    const mdm = !dm ? sched.match(/(?:^|\s)(\d{1,2})[/\-](\d{1,2})(?:\s|$)/) : null;
    const tm = sched.match(/(\d{1,2}):(\d{2})/);
    const hhmm = tm ? (tm[1].padStart(2, "0") + ":" + tm[2]) : "";

    let planStart = null;
    if (dm) {
      planStart = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), tm ? Number(tm[1]) : 8, tm ? Number(tm[2]) : 0, 0);
    } else if (mdm) {
      planStart = new Date(now.getFullYear(), Number(mdm[1]) - 1, Number(mdm[2]), tm ? Number(tm[1]) : 8, tm ? Number(tm[2]) : 0, 0);
    } else {
      const fKind = getFuturePlanKind(site);
      if (fKind === "tomorrow") return { label: "明日 " + (hhmm || "计划"), tone: "info" };
      if (fKind === "future") return { label: hhmm ? ("计划 " + hhmm) : "待进场计划", tone: "neutral" };
      return { label: "待进场", tone: "neutral" };
    }

    const diffMin = Math.round((planStart.getTime() - now.getTime()) / 60000);
    const sameDay = planStart.getFullYear() === now.getFullYear() && planStart.getMonth() === now.getMonth() && planStart.getDate() === now.getDate();
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const isTmr = planStart.getFullYear() === tmr.getFullYear() && planStart.getMonth() === tmr.getMonth() && planStart.getDate() === tmr.getDate();

    if (diffMin <= 0) {
      return { label: "已到点待确认", tone: diffMin <= -60 ? "danger" : "warning" };
    }
    if (sameDay) {
      const h = Math.floor(diffMin / 60);
      const m = diffMin % 60;
      const dist = h > 0 ? (h + "h" + (m > 0 ? (m + "m") : "")) : (m + "m");
      return { label: "今日 " + (hhmm || "") + " · 距进场 " + dist, tone: "info" };
    }
    if (isTmr) {
      return { label: "明日 " + (hhmm || "计划"), tone: "info" };
    }
    const mmdd = String(planStart.getMonth() + 1).padStart(2, "0") + "-" + String(planStart.getDate()).padStart(2, "0");
    return { label: mmdd + (hhmm ? (" " + hhmm) : ""), tone: "neutral" };
  }

  function parseContractorPhone(site) {
    const raw = [site.unit, site.company, site.contractor, site.ownerName, site.safetyOfficer, site.ownerPhone].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const phoneMatch = raw.match(/(1\d{10}|0\d{2,3}-?\d{7,8})/);
    const phone = phoneMatch ? phoneMatch[1] : "";
    let unit = String(site.unit || site.company || "").trim();
    let officer = String(site.ownerName || "").trim();
    const cStr = String(site.contractor || "").trim();
    if (!unit && cStr) {
      unit = cStr.replace(/安全员\s*[:：]?\s*/g, "").replace(/(1\d{10}|0\d{2,3}-?\d{7,8})/g, "").trim().split(/\s+/)[0] || "";
    }
    if (!officer && phone && cStr) {
      const parts = cStr.replace(/安全员\s*[:：]?\s*/g, "").replace(phone, "").trim().split(/\s+/).filter(Boolean);
      if (parts.length > 0 && parts[parts.length - 1] !== unit) {
        officer = parts[parts.length - 1];
      }
    }
    return { unit: unit || cStr.replace(phone, "").trim(), officer: officer, phone: phone };
  }

  function countContractorRecentRectifies(allSites, unitName, lookbackDays) {
    const u = String(unitName || "").trim();
    if (!u) return 0;
    const cutoff = Date.now() - (lookbackDays || 30) * 86400000;
    let cnt = 0;
    (allSites || []).forEach(function (s) {
      if (!s || !Array.isArray(s.rectifyLogs) || s.rectifyLogs.length === 0) return;
      const su = String(s.unit || s.company || s.contractor || "");
      if (su.indexOf(u) === -1) return;
      s.rectifyLogs.forEach(function (lg) {
        if (!lg) return;
        const ts = lg.createdAt || s.updatedAt || 0;
        if (!ts || ts >= cutoff) cnt += 1;
      });
    });
    return cnt;
  }

  function getDisplayStatusBadge(site) {
    return computeDynamicPlanStatus(site, Date.now());
  }

  // 施工日/月统计汇总已独立拆至 js/modules/patrol-construction-summary.js
  function _pcs() { return (App.Modules && App.Modules["patrol-construction-summary"]) || {}; }
  function toDateOnlyStr() { return _pcs().toDateOnlyStr ? _pcs().toDateOnlyStr.apply(null, arguments) : ""; }
  function computeDailyConstructionSummary() { return _pcs().computeDailyConstructionSummary ? _pcs().computeDailyConstructionSummary.apply(null, arguments) : null; }
  function computeMonthlyConstructionSummary() { return _pcs().computeMonthlyConstructionSummary ? _pcs().computeMonthlyConstructionSummary.apply(null, arguments) : null; }
  function openConstructionSummaryModal() { return _pcs().openConstructionSummaryModal ? _pcs().openConstructionSummaryModal.apply(null, arguments) : undefined; }


  function isNonLaneWork(site) {
    if (!site || typeof site !== "object") {
      return false;
    }
    if (site.isNonLane === true || site.jobCategory === "nonLane") {
      return true;
    }
    const lanesText = String(site.lanes || "");
    if (lanesText.indexOf("不占道") !== -1) {
      return true;
    }
    const typeText = String(site.termType || "") + " " + String(site.workType || "");
    if (typeText.indexOf("移动") !== -1) {
      return true;
    }
    const titleText = String(site.title || "");
    return /移动保洁|扫路车|日常巡查|临时清障|喷洒农药|绿化修剪/.test(titleText);
  }

  /**
   * 将单桩号或区间桩号（如 K2659+600-K2659+050、K2593+000-2592+350）解析为升序米数区间 [min, max]。
   * @param {string} stakeStr - 桩号文本
   * @returns {[number, number] | null}
   */
  function parseStakeRangeMeters(stakeStr) {
    const raw = String(stakeStr || "").trim();
    const matches = [];
    const re = /[kK]?\s*(\d+)(?:\s*\+\s*(\d{1,4}))?/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const km = parseInt(m[1], 10);
      const meters = m[2] ? parseInt(m[2], 10) : 0;
      if (Number.isFinite(km) && Number.isFinite(meters)) {
        matches.push(km * 1000 + meters);
      }
      if (matches.length >= 2) break;
    }
    if (matches.length === 0) return null;
    if (matches.length === 1) return [matches[0], matches[0]];
    return [Math.min(matches[0], matches[1]), Math.max(matches[0], matches[1])];
  }

  /**
   * 读取「中队与路段自定义设置」中的管辖起止桩号并转换为 [minMeters, maxMeters]。
   * @returns {[number, number]}
   */
  function getJurisdictionRangeMeters() {
    let minStr = "K2658+639";
    let maxStr = "K2706+000";
    if (App.Storage && typeof App.Storage.loadSquadSettings === "function") {
      const cfg = App.Storage.loadSquadSettings();
      if (cfg) {
        if (cfg.jurisdictionMin) minStr = cfg.jurisdictionMin;
        if (cfg.jurisdictionMax) maxStr = cfg.jurisdictionMax;
      }
    }
    const rMin = parseStakeRangeMeters(minStr);
    const rMax = parseStakeRangeMeters(maxStr);
    const a = rMin ? rMin[0] : 2658639;
    const b = rMax ? rMax[1] : 2706000;
    return [Math.min(a, b), Math.max(a, b)];
  }

  /**
   * 判断施工点桩号是否与本中队管辖桩号区间存在交集（跨界施工也视为本中队）。
   * 若桩号无法解析（空或纯文字），默认返回 true 避免误隐藏。
   * @param {string} stakeStr - 施工桩号或区间
   * @returns {boolean}
   */
  function isStakeInJurisdiction(stakeStr) {
    const range = parseStakeRangeMeters(stakeStr);
    if (!range) return true;
    const jRange = getJurisdictionRangeMeters();
    return range[0] <= jRange[1] && range[1] >= jRange[0];
  }
  let siteSort = "stake_asc"; // "stake_asc" | "stake_desc" | "updated"
  let saFilter = "all"; // "all" | "pending"（待整改） | "shift"（本班记录）
  let routeOrder = "asc"; // "asc"（广州方向：从小到大） | "desc"（广西方向：从大到小）
  let routeDirFilter = "全部"; // "全部" | "广州方向" | "广西方向"
  let routeIncludeNormalCz = false;
  // 巡查路线特殊场景开关（平时关闭不占空间，雨天防汛或节假日一键点亮顺路提醒高危点位）
  let routeRainMode = false;
  let routeHolidayMode = false;

  /**
   * 规范化方向文案，向后兼容历史数据中的“上行/下行/两侧”。
   * 广州方向对应桩号从小到大，广西方向对应桩号从大到小。
   * @param {string} raw - 原始方向文本
   * @returns {"广州方向"|"广西方向"|"双向"} 规范化方向
   */
  function normalizeDirection(raw) {
    if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
      const normalized = App.Utils.normalizeDirection(raw);
      if (normalized) {
        return normalized;
      }
      const dm = typeof App.Utils.getDirectionMapping === "function" ? App.Utils.getDirectionMapping() : null;
      return dm ? dm.ascLabel : "广州方向";
    }
    const s = String(raw || "").trim();
    if (s === "下行" || s === "广西方向" || s === "往广西" || s === "往广西方向") {
      return "广西方向";
    }
    if (s === "上行" || s === "广州方向" || s === "往广州" || s === "往广州方向") {
      return "广州方向";
    }
    if (s === "两侧" || s === "双向" || s === "双幅") {
      return "双向";
    }
    return s || "广州方向";
  }

  /**
   * 兜底获取动态施工点数组。
   * @returns {Array<object>} 施工点列表
   */
  function getConstructionSites() {
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }
    if (!Array.isArray(data.constructionSites)) {
      data.constructionSites = [];
    }
    // 自动纠偏：
    // 1）未来日期（如明日）且无用户手动确认进场标记 → 强制恢复为「未进场」
    // 2）已过期日期（严格早于今天）且从未进场 → 自动归档为「不进场（已过期自动归档）」，不干扰今日施工与巡查路线
    const visibleSites = App.PiiGuard?.filterVisibleRecords(data.constructionSites) || data.constructionSites;
    visibleSites.forEach(function (s) {
      if (!s || typeof s !== "object") return;
      if (getConstructionArchiveState(s)) return;
      const state = getConstructionState(s);
      if (state === "pending" && isFutureConstructionSite(s)) {
        s.entryStatus = "未进场";
        if (s.status === "在施") {
          s.status = "未进场";
        }
      } else if (state === "no-entry") {
        s.entryStatus = "不进场";
        s.status = "已结束";
        s.noEntryReason = "已过期自动归档";
        s.updatedAt = Date.now();
      }
    });
    // 纠偏沿用内存中的施工台账，随下一次显式提交一起持久化。
    return data.constructionSites;
  }

  /**
   * 兜底获取服务区检查记录数组。
   * @returns {Array<object>} 服务区检查记录列表
   */
  function getServiceAreaLogs() {
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }
    if (!Array.isArray(data.serviceAreaLogs)) {
      data.serviceAreaLogs = [];
    }
    return data.serviceAreaLogs;
  }

  /**
   * 获取当前当班日期与班次上下文。
   * @returns {{date: string, shiftKey: string, token: string}} 当班上下文与唯一班次标识
   */
  function getShiftCtx() {
    const sm = App.Modules && App.Modules["shift-stats"];
    const ctx =
      sm && typeof sm.getCurrentShiftContext === "function"
        ? sm.getCurrentShiftContext()
        : { date: App.Utils.formatDateOnly(new Date()), shiftKey: "morning" };
    return {
      date: ctx.date,
      shiftKey: ctx.shiftKey,
      token: ctx.date + "_" + ctx.shiftKey
    };
  }

  /**
   * 生成简短“MM-DD HH:mm”时间字符串。
   * @param {Date} [d=new Date()] - 时间对象
   * @returns {string} 格式化时间
   */
  function shortNow(d) {
    return App.Utils.formatMonthDayTime ? App.Utils.formatMonthDayTime(d || new Date()) : App.Utils.formatDateTime(d || new Date());
  }

  /**
   * 解析文本或对象中的主桩号数值（复用 issues.parseStakeValue 保证全站排序一致）。
   * @param {string | object} raw - 文本或对象
   * @returns {number | null} 公里数值或 null
   */
  function parseStakeNum(raw) {
    if (App.Modules && App.Modules.issues && typeof App.Modules.issues.parseStakeValue === "function") {
      if (typeof raw === "string") {
        return App.Modules.issues.parseStakeValue(raw);
      }
      if (raw && typeof raw === "object") {
        return App.Modules.issues.parseStakeValue({
          stake: raw.stake,
          description: raw.title || raw.description || raw.areaName || "",
          note: raw.schedule || raw.note || ""
        });
      }
    }
    const text = typeof raw === "string" ? raw : (raw && raw.stake) || "";
    const m = String(text).match(/[kK]\s*(\d+(?:\.\d+)?)\s*(?:\+\s*(\d{1,4}))?/);
    if (m) {
      return Number(m[1]) + (m[2] ? Number(m[2]) / 1000 : 0);
    }
    return null;
  }

  // WPS 18/19 列施工报备表与微信纯文本解析已独立拆至 js/modules/wps-parser.js
  function parseTsvRows(rawText) {
    return App.Modules && App.Modules["wps-parser"] ? App.Modules["wps-parser"].parseTsvRows(rawText) : [];
  }
  function cleanCellText(val) {
    return App.Modules && App.Modules["wps-parser"] ? App.Modules["wps-parser"].cleanCellText(val) : String(val || "").trim();
  }
  function cleanPhoneBreaks(val) {
    return App.Modules && App.Modules["wps-parser"] ? App.Modules["wps-parser"].cleanPhoneBreaks(val) : String(val || "").trim();
  }
  function parseConstructionPlanText(rawText) {
    return App.Modules && App.Modules["wps-parser"] ? App.Modules["wps-parser"].parseConstructionPlanText(rawText) : [];
  }


  /**
   * 格式化单条施工点为易发群的报备信息文本。
   * @param {object} site - 施工点对象
   * @returns {string}
   */
  /**
   * 推算当前班次的下一班名称：早班 → 中班，中班 → 晚班，晚班 → 早班。
   * @param {string} shiftKey - 当前班次键
   * @returns {string} 下一班名称
   */
  function getNextShiftName(shiftKey) {
    if (shiftKey === "morning") return "中班";
    if (shiftKey === "middle") return "晚班";
    if (shiftKey === "night") return "早班";
    return "中班";
  }

  /**
   * 扫描全部「已进场但未撤场（在施 / 正在撤场 / 待整改）」的施工点，
   * 自动生成移交下一班跟进撤场的标准交接文案。
   * 若施工点已标记「已撤场」或「不进场（已归档）」，则自动排除避免重复移交。
   * @param {string} [shiftKey="morning"] - 当前班次键
   * @returns {string[]} 移交文案数组
   */
  function buildConstructionHandoverLines(shiftKey) {
    const nextShift = getNextShiftName(shiftKey);
    const sites = getConstructionSites();
    const lines = [];
    sites.forEach(function (s) {
      if (!s) return;
      if (isNonLaneWork(s)) return;
      if (getEntryStatus(s) !== "已进场") return;
      if (s.status === "已结束") return;
      if (getExitStatus(s) === "已撤场") return;
      const dir = normalizeDirection(s.direction || "");
      const stake = pickUpstreamConeStake(s.stake, dir);
      const title = String(s.title || "涉路施工作业").trim();
      lines.push("移交" + nextShift + "跟进" + dir + stake + title + "路面占道施工撤场情况");
    });
    return lines;
  }

  /**
   * 打开「标记不进场并归档」轻量弹窗（支持快捷标签：天气原因 / 临时取消 / 其他）。
   * @param {object} site - 施工点对象
   * @param {Function} onDone - 归档成功后刷新发起操作的视图
   * @returns {void}
   */
  function openNoEntryModal(site, onDone) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const tip = document.createElement("div");
    tip.className = "text-muted";
    tip.style.fontSize = "13px";
    tip.textContent = "确认将「" + [site.direction, site.stake, site.title].filter(Boolean).join(" ") + "」标记为未进场并归档？";
    body.appendChild(tip);

    let selectedReason = "";
    const reasonInput = document.createElement("input");
    reasonInput.type = "text";
    reasonInput.className = "form-control";
    reasonInput.placeholder = "原因备注（选填，也可直接点上方快捷标签）";

    const chipRow = document.createElement("div");
    chipRow.style.display = "flex";
    chipRow.style.flexWrap = "wrap";
    chipRow.style.gap = "8px";
    const chipBtns = [];
    ["天气原因", "临时取消", "其他"].forEach(function (r) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn";
      b.textContent = r;
      b.addEventListener("click", function () {
        selectedReason = r;
        reasonInput.value = r;
        chipBtns.forEach(function (x) {
          x.el.classList.toggle("is-active", x.label === r);
        });
      });
      chipBtns.push({ label: r, el: b });
      chipRow.appendChild(b);
    });
    body.appendChild(chipRow);
    body.appendChild(App.UI.createFormGroup("不进场原因（选填）", reasonInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";
    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn btn-primary";
    okBtn.textContent = "确认归档";
    footer.appendChild(cancelBtn);
    footer.appendChild(okBtn);

    const close = App.UI.openModal({
      title: "标记不进场（归档）",
      bodyEl: body,
      footerEl: footer
    });
    cancelBtn.addEventListener("click", close);
    okBtn.addEventListener("click", function () {
      const reason = reasonInput.value.trim() || selectedReason || "";
      const { entryStatus, status, exitStatus, noEntryReason, updatedAt } = site;
      site.entryStatus = "不进场";
      site.status = "已结束";
      site.exitStatus = "未进场（已归档）";
      site.noEntryReason = reason;
      site.updatedAt = Date.now();
      if (!App.commitData({ skipRender: true })) {
        Object.assign(site, { entryStatus, status, exitStatus, noEntryReason, updatedAt });
        return;
      }
      close();
      onDone();
      App.UI.showToast(
        reason ? "已标记为未进场归档（" + reason + "）" : "已标记为未进场并归档",
        "info"
      );
    });
  }

  function parseStartStakeMeters(stakeStr) {
    const raw = String(stakeStr || "").trim();
    const m = /[kK]?\s*(\d+)(?:\s*\+\s*(\d{1,4}))?/.exec(raw);
    if (!m) {
      return null;
    }
    const km = parseInt(m[1], 10);
    const meters = m[2] ? parseInt(m[2], 10) : 0;
    if (!Number.isFinite(km) || !Number.isFinite(meters)) {
      return null;
    }
    return km * 1000 + meters;
  }

  function formatSingleConstructionText(site) {
    const s = site || {};
    const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
    const lines = ["【涉路施工报备信息】" + (isLt ? " [长期]" : "")];
    lines.push("位置：" + [s.direction ? normalizeDirection(s.direction) : "", s.stake || ""].filter(Boolean).join(" "));
    lines.push("内容：" + (s.title || "涉路施工作业"));
    if (s.schedule) {
      lines.push("时段：" + s.schedule);
    }
    if (s.contractor) {
      lines.push("施工单位/安全员：" + s.contractor);
    }
    return lines.join("\n");
  }

  /**
   * 按方向分组并按起始桩号数值排序批量格式化施工报备汇总（不含「当前状态」）：
   * - 升序方向（默认广州方向）：从小到大升序
   * - 降序方向（默认广西方向）：从大到小降序
   * @param {Array<object>} sites - 当前筛选后的施工点数组
   * @param {string} [filterLabel] - 当前筛选范围文案（如：在施/待查、待进场/计划）
   * @returns {string}
   */
  function formatFilteredConstructionSummary(sites, filterLabel) {
    const list = Array.isArray(sites) ? sites : [];
    const ctx = getShiftCtx();
    const dm =
      App.Utils && typeof App.Utils.getDirectionMapping === "function"
        ? App.Utils.getDirectionMapping()
        : { ascLabel: "广州方向", descLabel: "广西方向" };
    const ascGroup = [];
    const descGroup = [];
    const other = [];

    list.forEach(function (s) {
      if (!s) return;
      const dir = s.direction ? normalizeDirection(s.direction) : "";
      if (dir === dm.ascLabel) {
        ascGroup.push(s);
      } else if (dir === dm.descLabel) {
        descGroup.push(s);
      } else {
        other.push(s);
      }
    });

    function sortByStake(arr, asc) {
      return arr.slice().sort(function (a, b) {
        const va = parseStartStakeMeters(a.stake);
        const vb = parseStartStakeMeters(b.stake);
        if (va === null && vb === null) return 0;
        if (va === null) return 1;
        if (vb === null) return -1;
        return asc ? va - vb : vb - va;
      });
    }

    function formatRow(s, idx) {
      const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
      const head = (idx + 1) + ". " + (isLt ? "[长期] " : "") + [s.stake || "", s.title || "涉路施工作业"].filter(Boolean).join(" ");
      const details = [];
      if (s.lanes) details.push("占道：" + s.lanes);
      if (s.schedule) details.push("时段：" + s.schedule);
      if (details.length > 0) {
        return head + "\n   " + details.join(" ｜ ");
      }
      return head;
    }

    const titleMeta = [ctx.date || "", ctx.shiftName || ""].filter(Boolean).join(" ");
    const sections = [
      "【涉路施工汇总" + (titleMeta ? " · " + titleMeta : "") + "】",
      filterLabel ? "范围：" + filterLabel + "（共 " + list.length + " 处）" : "共 " + list.length + " 处"
    ];
    const sortedAsc = sortByStake(ascGroup, true);
    const sortedDesc = sortByStake(descGroup, false);
    const sortedOther = sortByStake(other, true);

    if (sortedAsc.length > 0) {
      sections.push("");
      sections.push("▶ " + dm.ascLabel + "（" + sortedAsc.length + " 处）");
      sortedAsc.forEach(function (s, idx) {
        sections.push(formatRow(s, idx));
      });
    }
    if (sortedDesc.length > 0) {
      sections.push("");
      sections.push("▶ " + dm.descLabel + "（" + sortedDesc.length + " 处）");
      sortedDesc.forEach(function (s, idx) {
        sections.push(formatRow(s, idx));
      });
    }
    if (sortedOther.length > 0) {
      sections.push("");
      sections.push("▶ 双向/其他（" + sortedOther.length + " 处）");
      sortedOther.forEach(function (s, idx) {
        sections.push(formatRow(s, idx));
      });
    }

    return sections.join("\n");
  }

  /**
   * 联动当班统计中的「检查施工点（个）」与「纠正违规（次）」（不触碰 26 项外业清单）。
   * 同一施工点在同一班次内仅首次检查时 +1 个施工点，防止重复点击多记点位数；每次问题整改均累加纠正违规次数。
   * @param {object} site - 施工点对象
   * @param {number} correctedDelta - 本次纠正违规增量（0 或 1）
   * @returns {{checkedAdded: number, correctedAdded: number}} 实际联动增量
   */
  function getConstructionActionLogs() {
    const d = App.getData ? App.getData() : null;
    if (!d) return [];
    if (!Array.isArray(d.constructionActionLogs)) d.constructionActionLogs = [];
    return d.constructionActionLogs;
  }

  function recomputeShiftConstructionStat(dateStr, shiftKey, options) {
    const opts = options || {};
    const csr = App.ConstructionStatRules;
    const sm = App.Modules && App.Modules["shift-stats"];
    if (!csr || !sm || typeof sm.setConstructionCheckedCount !== "function") return 0;
    const shiftId = dateStr + "_" + shiftKey;
    const rule = csr.getActiveRule();
    const allLogs = opts.data ? (opts.data.constructionActionLogs || []) : getConstructionActionLogs();
    const allShiftLogs = allLogs.filter(function (l) { return l && l.shiftId === shiftId; });
    const shiftLogs = allShiftLogs.filter(function (l) { return !l.revoked; });
    // 防误清零：若本班完全没有任何动作流水（如旧版迁移/同步未携带），除非明确要求强制清零，否则保留既有统计数
    if (allShiftLogs.length === 0 && !opts.allowZeroWhenNoLogs) {
      return 0;
    }
    const evalRes = countConstructionActions(shiftLogs, rule, opts.data);
    const countedSet = {};
    evalRes.countedIds.forEach(function (id) { countedSet[id] = true; });
    shiftLogs.forEach(function (l) { l.isCounted = Boolean(countedSet[l.id]); });
    sm.setConstructionCheckedCount(dateStr, shiftKey, evalRes.count);
    return evalRes.count;
  }

  function countConstructionActions(logs, rule, data) {
    const csr = App.ConstructionStatRules;
    const state = data || (App.getData && App.getData()) || {};
    const sites = new Map((Array.isArray(state.constructionSites) ? state.constructionSites : []).filter(Boolean).map(function (site) {
      return [site.id, site];
    }));
    return csr.evaluateConstructionCount(logs.map(function (log) {
      if (csr.readConstructionWorkType(log) !== "unclassified") return log;
      const type = csr.readConstructionWorkType(sites.get(log.siteId));
      return type === "unclassified" ? log : Object.assign({}, log, { workType: type });
    }), rule);
  }

  function recomputeCurrentShiftConstructionStat() {
    const ctx = getShiftCtx();
    if (!ctx || !ctx.date || !ctx.shiftKey) return 0;
    return recomputeShiftConstructionStat(ctx.date, ctx.shiftKey);
  }

  /**
   * 保存纠错删除，保留撤销流水并重算受影响班次。写盘失败时恢复施工、流水和班次草稿。
   * @returns {boolean} 业务数据是否已保存
   */
  function commitConstructionCorrection(data, nextSites, siteIds, reason, save) {
    const originalSites = data.constructionSites;
    const originalActions = data.constructionActionLogs;
    const originalLogs = data.shiftLogs;
    const originalHistory = data.shiftHistory;
    const sm = App.Modules && App.Modules["shift-stats"];
    const oldDraft = sm && sm.getActiveDraft ? sm.getActiveDraft() : null;
    const oldDraftSummary = oldDraft && oldDraft.dailySummary;
    const oldDraftUpdatedAt = oldDraft && oldDraft._updatedAt;
    const storage = App.Storage;
    const ids = new Set(siteIds);
    const affected = new Map();
    const now = Date.now();
    const actions = Array.isArray(originalActions) ? originalActions : [];
    const nextActions = actions.map(function (action) {
      if (!action || action.revoked || !ids.has(action.siteId)) return action;
      const key = String(action.shiftId || "").match(/^(\d{4}-\d{2}-\d{2})_(.+)$/);
      if (key) affected.set(action.shiftId, { date: key[1], shiftKey: key[2] });
      return Object.assign({}, action, {
        revoked: true, revokedAt: now, revokeReason: reason, isCounted: false,
        updatedAt: Math.max(now, (Number(action.updatedAt) || 0) + 1)
      });
    });
    if (affected.size && (!App.ConstructionStatRules || !sm ||
        typeof sm.setConstructionCheckedCount !== "function" || (App.getData && App.getData() !== data))) {
      if (App.UI) App.UI.showToast("无法重算关联班次，请刷新后重试", "warning");
      return false;
    }
    const savedDraft = affected.size && storage && storage.loadShiftDraft ? storage.loadShiftDraft() : null;
    const draftBefore = oldDraft || savedDraft;
    const draftWasAffected = draftBefore && affected.has(draftBefore.date + "_" + draftBefore.shiftKey);
    const copyAffected = function (item) {
      return item && affected.has(item.date + "_" + item.shiftKey) ? Object.assign({}, item) : item;
    };
    const nextLogs = Array.isArray(originalLogs) ? originalLogs.map(copyAffected) : [];
    const nextHistory = Array.isArray(originalHistory) ? originalHistory.map(copyAffected) : [];
    const archiveTargets = nextHistory.filter(function (item, index) { return item !== originalHistory[index]; });
    let ok = false;
    try {
      data.constructionSites = nextSites;
      if (ids.size) data.constructionActionLogs = nextActions.map(function (action, index) {
        return action && action === actions[index] && affected.has(action.shiftId)
          ? Object.assign({}, action) : action;
      });
      if (affected.size) {
        // 归档班次也交由统一统计入口计算，仍保留各记录自己的补录量。
        data.shiftLogs = nextLogs.concat(archiveTargets);
        affected.forEach(function (shift) {
          recomputeShiftConstructionStat(shift.date, shift.shiftKey, { data: data });
        });
        archiveTargets.forEach(function (item) {
          if (item.dailySummary) item.stats23 = Object.assign({}, item.stats23, {
            检查施工点个: item.dailySummary.constructionChecked
          });
        });
        data.shiftLogs = originalLogs === undefined ? originalLogs : nextLogs;
        if (Array.isArray(originalHistory)) data.shiftHistory = nextHistory;
      }
      ok = save() === true;
      return ok;
    } finally {
      if (!ok) {
        data.constructionSites = originalSites;
        data.constructionActionLogs = originalActions;
        data.shiftLogs = originalLogs;
        data.shiftHistory = originalHistory;
        if (draftWasAffected && oldDraft) {
          oldDraft.dailySummary = oldDraftSummary;
          oldDraft._updatedAt = oldDraftUpdatedAt;
        } else if (!oldDraft && affected.size && sm && sm.invalidateDraftCache) {
          sm.invalidateDraftCache();
        }
        if (draftWasAffected && storage) {
          const restored = savedDraft ? storage.saveShiftDraft(savedDraft) : storage.clearShiftDraft();
          if (restored === false && App.UI) App.UI.showToast("恢复原班次草稿失败，请核对暂存数据", "error");
        }
      }
    }
  }

  function deleteConstructionSite(site) {
    const data = App.getData();
    const sites = data && data.constructionSites;
    if (!site.id || !Array.isArray(sites) || sites.filter(function (x) { return x && x.id === site.id; }).length !== 1) {
      App.UI.showToast("施工记录不存在或编号重复，请刷新后重试", "warning");
      return false;
    }
    const nextSites = sites.filter(function (x) { return !x || x.id !== site.id; });
    if (!commitConstructionCorrection(data, nextSites, [site.id], "删除施工记录", App.commitData)) return false;
    if (App.Sync && typeof App.Sync.recordTombstone === "function") App.Sync.recordTombstone(site.id);
    return true;
  }

  function recordConstructionAction(site, actionName) {
    if (!site || isNonLaneWork(site)) return { counted: false, feedback: "" };
    const csr = App.ConstructionStatRules;
    const ctx = getShiftCtx();
    const shiftId = ctx.date + "_" + ctx.shiftKey;
    const rule = csr ? csr.getActiveRule() : null;
    const logs = getConstructionActionLogs();
    const prevCount = csr ? countConstructionActions(logs.filter(function (l) {
      return l && l.shiftId === shiftId && !l.revoked;
    }), rule).count : 0;
    const entry = {
      id: (App.Utils && App.Utils.generateId ? App.Utils.generateId("cal") : ("cal_" + Date.now() + "_" + Math.floor(Math.random() * 999))),
      siteId: String(site.id || ""),
      shiftId: shiftId,
      workType: csr ? csr.readConstructionWorkType(site) : "unclassified",
      action: actionName,
      timestamp: Date.now(),
      isCounted: false,
      revoked: false
    };
    logs.push(entry);
    const nextCount = recomputeShiftConstructionStat(ctx.date, ctx.shiftKey);
    const counted = nextCount > prevCount;
    const feedback = csr ? csr.getActionFeedbackText(entry, rule, counted) : "";
    return { counted: counted, feedback: feedback, entry: entry, count: nextCount };
  }

  function syncConstructionCheckToShift(site, correctedDelta) {
    if (isNonLaneWork(site)) {
      return { checkedAdded: 0, correctedAdded: 0 };
    }
    const ctx = getShiftCtx();
    const prevCount = (App.ConstructionStatRules ? recomputeShiftConstructionStat(ctx.date, ctx.shiftKey) : 0);
    let checkedAdd = 0;
    if (getEntryStatus(site) === "已进场") {
      const rec = recordConstructionAction(site, "check");
      checkedAdd = rec.counted ? 1 : 0;
    }
    const corrAdd = Number(correctedDelta) > 0 ? Math.floor(Number(correctedDelta)) : 0;
    const sm = App.Modules && App.Modules["shift-stats"];
    if (corrAdd > 0 && sm && typeof sm.adjustConstructionStats === "function") {
      sm.adjustConstructionStats(ctx.date, ctx.shiftKey, 0, corrAdd);
    }
    if (App.ConstructionStatRules) {
      recomputeShiftConstructionStat(ctx.date, ctx.shiftKey);
    }
    return { checkedAdded: checkedAdd, correctedAdded: corrAdd, prevCount: prevCount };
  }

  function syncConstructionExitToShift(site) {
    if (isNonLaneWork(site) || !loadExitCountsAsCheck()) return 0;
    const rec = recordConstructionAction(site, "withdraw");
    return rec.counted ? 1 : 0;
  }

  function extractUnitNameOnly(site) {
    const u = String(site.unit || site.company || "").trim();
    if (u) return u;
    const raw = String(site.contractor || "").replace(/安全员\s*[:：]?\s*/g, "").replace(/(1\d{10}|0\d{2,3}-?\d{7,8})/g, "").trim();
    return raw.split(/\s+/)[0] || "";
  }

  function extractConeHeadStake(stakeStr, direction) {
    const raw = String(stakeStr || "").trim();
    const ms = raw.match(/[Kk]?\d{3,4}(?:\+\d{1,3})?/g);
    if (!ms || ms.length === 0) return raw;
    if (ms.length === 1) return ms[0].toUpperCase();
    const toM = function (tok) {
      const m = tok.match(/[Kk]?(\d{3,4})(?:\+(\d{1,3}))?/);
      return m ? (Number(m[1]) * 1000 + Number(m[2] || 0)) : NaN;
    };
    const isDesc = /广西|down/.test(String(direction || ""));
    let picked = ms[0];
    let pickedM = toM(ms[0]);
    for (let i = 1; i < ms.length; i += 1) {
      const cm = toM(ms[i]);
      if (!Number.isFinite(cm)) continue;
      if (!Number.isFinite(pickedM) || (isDesc ? cm > pickedM : cm < pickedM)) {
        picked = ms[i];
        pickedM = cm;
      }
    }
    return picked.toUpperCase();
  }

  function buildStageGroupMsg(site, stageKey) {
    const bj = new Date(Date.now() + 8 * 3600 * 1000);
    const timeLabel = String(bj.getUTCHours()).padStart(2, "0") + "时" + String(bj.getUTCMinutes()).padStart(2, "0") + "分";
    const dir = normalizeDirection(site.direction || "");
    const dirTxt = (dir === "广州方向" || dir === "广西方向") ? dir : "";
    const stake = extractConeHeadStake(site.stake || "", dir);
    const unit = extractUnitNameOnly(site);
    const lanes = String(site.lanes || "").trim();
    const laneTxt = lanes ? ("封闭" + lanes.replace(/^封闭/, "")) : "";
    const content = String(site.content || site.title || "").trim();

    if (stageKey === "布设中") {
      return "巡查至" + dirTxt + stake + "，" + unit + laneTxt + content + "施工，正在布设交安设施中。";
    }
    if (stageKey === "正在撤场" || stageKey === "撤场中") {
      return timeLabel + "巡查至" + dirTxt + stake + unit + content + "施工现场，已施工完毕，正在回收交安设施。";
    }
    if (stageKey === "已撤场") {
      return timeLabel + "巡查至" + dirTxt + stake + unit + content + "施工现场，已撤场。";
    }
    return timeLabel + "巡查至" + dirTxt + stake + unit + content + "施工现场。";
  }

  function promptCopyStageGroupMsg(site, stageKey) {
    const msg = buildStageGroupMsg(site, stageKey);
    App.UI.confirmDialog(
      "是否复制发群（" + stageKey + "）？",
      msg,
      { confirmText: "复制发群", cancelText: "暂不复制" }
    ).then(function (ok) {
      if (!ok) return;
      App.Utils.copyText(msg).then(function (copied) {
        App.UI.showToast(copied ? "已复制发群文案" : "复制失败", copied ? "success" : "warning");
      });
    });
  }

  function confirmConstructionEntry(site) {
    site.entryStatus = "已进场";
    site.status = "在施";
    site.stage = "";
    site.exitStatus = "未撤场";
    site.manualEnteredAt = Date.now();
    site.enteredAt = shortNow();
    site.updatedAt = Date.now();
    // 撤销可能存在的本班撤场动作并按当前口径重算
    const ctx = getShiftCtx();
    const shiftId = ctx.date + "_" + ctx.shiftKey;
    getConstructionActionLogs().forEach(function (l) {
      if (l && l.siteId === site.id && l.shiftId === shiftId && l.action === "withdraw" && !l.revoked) {
        l.revoked = true;
      }
    });
    const rec = recordConstructionAction(site, "enter");
    if (!App.commitData({ skipRender: true })) return false;
    App.UI.showToast(rec.feedback || "已确认进场", rec.counted ? "success" : "info");
    return true;
  }

  function openWithdrawConfirmDialog(site, onDone) {
    const msg = buildStageGroupMsg(site, "已撤场");
    const body = document.createElement("div");
    body.className = "section-stack";

    const msgBox = document.createElement("div");
    msgBox.style.cssText = "padding:8px 10px;border-radius:8px;border:1px solid var(--border-color,rgba(148,163,184,0.35));background:rgba(15,23,42,0.3);font-size:13px;line-height:1.5;";
    msgBox.textContent = msg;
    body.appendChild(msgBox);

    const countRow = document.createElement("label");
    countRow.className = "inline-check-row";
    countRow.style.marginTop = "6px";
    const countCb = document.createElement("input");
    countCb.type = "checkbox";
    countCb.className = "routine-checkbox";
    countCb.style.marginTop = "0";
    countCb.checked = loadExitCountsAsCheck();
    const countTxt = document.createElement("span");
    countTxt.style.fontSize = "13px";
    countTxt.textContent = "计入当班检查次数（可在「设置」修改默认）";
    countRow.appendChild(countCb);
    countRow.appendChild(countTxt);
    body.appendChild(countRow);

    const footer = document.createElement("div");
    footer.style.cssText = "display:flex;gap:8px;width:100%;flex-wrap:wrap;";
    let closeFn = null;

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-sm btn-ghost-subtle";
    cancelBtn.textContent = "取消";
    cancelBtn.addEventListener("click", function () { if (closeFn) closeFn(); });

    const onlyBtn = document.createElement("button");
    onlyBtn.type = "button";
    onlyBtn.className = "btn btn-sm btn-outline";
    onlyBtn.style.flex = "1";
    onlyBtn.textContent = "仅确认撤场";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-sm btn-primary";
    copyBtn.style.flex = "1.3";
    copyBtn.textContent = "撤场并复制发群";

    function applyWithdraw(shouldCopy) {
      const shouldCount = Boolean(countCb.checked);
      if (closeFn) closeFn();
      const nowText = shortNow();
      site.exitStatus = "已撤场";
      site.exitedAt = nowText;
      site.status = "已结束";
      const ctx = getShiftCtx();
      const shiftId = ctx.date + "_" + ctx.shiftKey;
      if (shouldCount) {
        recordConstructionAction(site, "withdraw");
      } else {
        getConstructionActionLogs().forEach(function (l) {
          if (l && l.siteId === site.id && l.shiftId === shiftId && l.action === "withdraw" && !l.revoked) {
            l.revoked = true;
          }
        });
        recomputeShiftConstructionStat(ctx.date, ctx.shiftKey, { allowZeroWhenNoLogs: true });
      }
      site.updatedAt = Date.now();
      if (!App.commitData()) return;
      if (shouldCopy) {
        App.Utils.copyText(msg).then(function (copied) {
          App.UI.showToast(copied ? "已撤场并复制发群文案" : "已撤场（复制失败）", copied ? "success" : "warning");
        });
      } else {
        App.UI.showToast(shouldCount ? "已标记「已撤场」（已计入检查次数）" : "已标记「已撤场」（未计入检查次数）", "info");
      }
      if (typeof onDone === "function") onDone();
    }

    onlyBtn.addEventListener("click", function () { applyWithdraw(false); });
    copyBtn.addEventListener("click", function () { applyWithdraw(true); });

    footer.appendChild(cancelBtn);
    footer.appendChild(onlyBtn);
    footer.appendChild(copyBtn);
    closeFn = App.UI.openModal({ title: "确认已撤场", bodyEl: body, footerEl: footer });
  }

  function setConstructionExitStatus(site, nextExit) {
    site.exitStatus = nextExit;
    const nowText = shortNow();
    const ctx = getShiftCtx();
    const shiftId = ctx.date + "_" + ctx.shiftKey;
    if (nextExit === "正在撤场") {
      site.exitingAt = nowText;
      if (site.status === "已结束") site.status = "在施";
      getConstructionActionLogs().forEach(function (l) {
        if (l && l.siteId === site.id && l.shiftId === shiftId && l.action === "withdraw" && !l.revoked) {
          l.revoked = true;
        }
      });
      recomputeShiftConstructionStat(ctx.date, ctx.shiftKey);
      site.updatedAt = Date.now();
      if (!App.commitData()) return;
      promptCopyStageGroupMsg(site, "正在撤场");
      return;
    }
    if (nextExit === "已撤场") {
      openWithdrawConfirmDialog(site);
      return;
    }
    // 撤销撤场恢复为在施
    getConstructionActionLogs().forEach(function (l) {
      if (l && l.siteId === site.id && l.shiftId === shiftId && l.action === "withdraw" && !l.revoked) {
        l.revoked = true;
      }
    });
    recomputeShiftConstructionStat(ctx.date, ctx.shiftKey);
    site.updatedAt = Date.now();
    if (!App.commitData()) return;
  }

  /**
   * 打开「新增 / 编辑施工点」弹窗。
   * @param {object | null} [existing=null] - 编辑时传入原对象
   * @param {object | null} [prefill=null] - 粘贴识别后的预填对象
   * @returns {void}
   */
  function openConstructionModal(existing, prefill) {
    const isEdit = Boolean(existing);
    const pre = !isEdit && prefill && typeof prefill === "object" ? prefill : null;
    const form = document.createElement("div");

    const stakeInput = document.createElement("input");
    stakeInput.type = "text";
    stakeInput.className = "form-control";
    stakeInput.placeholder = "输 688 / K2668+800 或区间";
    stakeInput.value = isEdit ? existing.stake || "" : (pre && pre.stake) || "";
    if (App.RoadFeatures && typeof App.RoadFeatures.bindStakeAutoFormat === "function") {
      App.RoadFeatures.bindStakeAutoFormat(stakeInput, { mode: "hybrid" });
    } else if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(stakeInput);
    }
    form.appendChild(App.UI.createFormGroup("施工桩号 / 区间", stakeInput, { required: true }));

    let selectedDir = isEdit
      ? normalizeDirection(existing.direction)
      : pre && pre.direction
        ? normalizeDirection(pre.direction)
        : "广州方向";
    const dirRow = document.createElement("div");
    dirRow.className = "cz-dir-grid";
    function renderDirs() {
      dirRow.textContent = "";
      DIRECTIONS.forEach(function (d) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-dir-btn" + (selectedDir === d ? " is-active" : "");
        btn.textContent = d;
        btn.addEventListener("click", function () {
          selectedDir = d;
          renderDirs();
        });
        dirRow.appendChild(btn);
      });
    }
    renderDirs();
    form.appendChild(App.UI.createFormGroup("方向 / 幅别", dirRow));

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "如：路面坑槽修补、交安护栏更换、绿化修剪";
    titleInput.value = isEdit ? existing.title || "" : (pre && pre.title) || "";
    form.appendChild(App.UI.createFormGroup("施工内容 / 类型", titleInput, { required: true }));

    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const scheduleInput = document.createElement("input");
    scheduleInput.type = "text";
    scheduleInput.className = "form-control";
    scheduleInput.placeholder = "选填，如：08:00-17:30";
    scheduleInput.value = isEdit ? existing.schedule || "" : (pre && pre.schedule) || "";

    const contractorInput = document.createElement("input");
    contractorInput.type = "text";
    contractorInput.className = "form-control";
    contractorInput.placeholder = "选填，单位或现场负责人电话";
    contractorInput.value = isEdit ? existing.contractor || "" : (pre && pre.contractor) || "";

    row2.appendChild(App.UI.createFormGroup("计划作业时段（选填）", scheduleInput));
    row2.appendChild(App.UI.createFormGroup("施工单位/负责人（选填）", contractorInput));
    form.appendChild(row2);

    const row3 = document.createElement("div");
    row3.className = "form-row-2";

    const lanesInput = document.createElement("input");
    lanesInput.type = "text";
    lanesInput.className = "form-control";
    lanesInput.placeholder = "选填，如：超车道 / 慢车道、应急车道";
    lanesInput.value = isEdit ? existing.lanes || "" : (pre && pre.lanes) || "";

    const termSelect = document.createElement("select");
    termSelect.className = "form-control";
    ["临时", "短期", "长期"].forEach(function (t) {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t + (t === "长期" ? "（挂起，中班提醒询问进度/转场）" : "");
      termSelect.appendChild(opt);
    });
    const initTerm = isEdit
      ? existing.isLongTerm || /长期/.test(String(existing.termType || ""))
        ? "长期"
        : /临时/.test(String(existing.termType || ""))
          ? "临时"
          : "短期"
      : pre && /长期/.test(String(pre.termType || ""))
        ? "长期"
        : pre && /临时/.test(String(pre.termType || ""))
          ? "临时"
          : "短期";
    termSelect.value = initTerm;

    row3.appendChild(App.UI.createFormGroup("占用车道（选填）", lanesInput));
    row3.appendChild(App.UI.createFormGroup("施工周期", termSelect));
    form.appendChild(row3);

    // 显式的「长期施工」标记开关，与「施工周期」下拉框双向联动
    const longTermWrap = document.createElement("label");
    longTermWrap.className = "inline-check-row";
    longTermWrap.style.margin = "2px 0 6px";
    const longTermCb = document.createElement("input");
    longTermCb.type = "checkbox";
    longTermCb.className = "routine-checkbox";
    longTermCb.style.marginTop = "0";
    longTermCb.checked = initTerm === "长期";
    const longTermSpan = document.createElement("span");
    longTermSpan.textContent = "标记为长期施工（卡片显示「长期」徽章，跨日交接/清理默认保留）";
    longTermWrap.appendChild(longTermCb);
    longTermWrap.appendChild(longTermSpan);
    form.appendChild(longTermWrap);

    let prevNonLongTerm = initTerm === "长期" ? "短期" : initTerm;
    termSelect.addEventListener("change", function () {
      if (termSelect.value === "长期") {
        longTermCb.checked = true;
      } else {
        prevNonLongTerm = termSelect.value || "短期";
        longTermCb.checked = false;
      }
    });
    longTermCb.addEventListener("change", function () {
      termSelect.value = longTermCb.checked ? "长期" : prevNonLongTerm;
    });

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存施工点";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑施工点信息" : "登记在施 / 计划施工点",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      const stake = stakeInput.value.trim();
      const title = titleInput.value.trim();
      if (!stake) {
        App.UI.showToast("请填写施工桩号或区间", "warning");
        stakeInput.focus();
        return;
      }
      if (!title) {
        App.UI.showToast("请填写施工内容", "warning");
        titleInput.focus();
        return;
      }

      if (App.PiiGuard?.blockSensitiveWrite([existing, { title, schedule: scheduleInput.value,
        contractor: contractorInput.value, lanes: lanesInput.value }])) return;
      const sites = getConstructionSites();
      const now = Date.now();
      const selectedTerm = termSelect.value || "短期";
      const isLongTerm = selectedTerm === "长期";
      if (isEdit) {
        existing.stake = stake;
        existing.direction = selectedDir;
        existing.title = title;
        existing.schedule = scheduleInput.value.trim();
        existing.contractor = contractorInput.value.trim();
        existing.lanes = lanesInput.value.trim();
        existing.termType = selectedTerm;
        existing.isLongTerm = isLongTerm;
        existing.updatedAt = now;
      } else {
        sites.unshift({
          id: App.Utils.generateId("csite"),
          stake: stake,
          direction: selectedDir,
          title: title,
          schedule: scheduleInput.value.trim(),
          contractor: contractorInput.value.trim(),
          lanes: lanesInput.value.trim(),
          termType: selectedTerm,
          isLongTerm: isLongTerm,
          relocationHistory: [],
          status: "未进场",
          entryStatus: "未进场",
          exitStatus: "未撤场",
          lastCheckedAt: "",
          lastCheckShiftDate: "",
          lastCheckShiftKey: "",
          lastCheckResult: "",
          countedShiftTokens: [],
          countedExitShiftTokens: [],
          rectifyLogs: [],
          createdAt: now,
          updatedAt: now
        });
      }

      if (!App.commitData()) return;
      close();
      // 单条新增/编辑占道施工后自动校验同方向间距与重叠冲突（常规 ≥5km，抢修 ≥3km）
      const savedSite = isEdit ? existing : sites[0];
      const conflictLines = [];
      if (savedSite && !isNonLaneWork(savedSite) && savedSite.status !== "已结束" && savedSite.entryStatus !== "不进场") {
        const cfg =
          App.Storage && typeof App.Storage.loadSquadSettings === "function"
            ? App.Storage.loadSquadSettings()
            : {};
        const normalGap = Number.isFinite(Number(cfg.gapNormalKm)) ? Number(cfg.gapNormalKm) : 5;
        const emergencyGap = Number.isFinite(Number(cfg.gapEmergencyKm)) ? Number(cfg.gapEmergencyKm) : 3;
        const rA = parseStakeRangeMeters(savedSite.stake);
        const dirA = normalizeDirection(savedSite.direction || "");
        const isEmergA = /抢修|应急/.test(String(savedSite.termType || "") + " " + String(savedSite.title || ""));
        if (rA) {
          sites.forEach(function (other) {
            if (!other || other.id === savedSite.id) return;
            if (other.status === "已结束" || other.entryStatus === "不进场" || isNonLaneWork(other)) return;
            if (!other.manualEnteredAt && isFutureConstructionSite(other) && !isFutureConstructionSite(savedSite)) return;
            if (!other.manualEnteredAt && isFutureConstructionSite(savedSite) && !isFutureConstructionSite(other)) return;
            const dirB = normalizeDirection(other.direction || "");
            if (dirA !== dirB && dirA !== "双向" && dirB !== "双向") return;
            const rB = parseStakeRangeMeters(other.stake);
            if (!rB) return;
            const gapM = rA.endM < rB.startM ? rB.startM - rA.endM : rB.endM < rA.startM ? rA.startM - rB.endM : 0;
            const gapKm = gapM / 1000;
            const isEmergB = /抢修|应急/.test(String(other.termType || "") + " " + String(other.title || ""));
            const reqKm = isEmergA || isEmergB ? emergencyGap : normalGap;
            if (gapKm < reqKm) {
              const gapDesc = gapKm === 0 ? "区间重叠" : "仅隔 " + gapKm.toFixed(2) + " km";
              conflictLines.push("• " + dirB + " " + other.stake + " " + (other.title || "涉路施工") + "（" + gapDesc + "，要求≥" + reqKm + "km）");
            }
          });
        }
      }
      if (conflictLines.length > 0 && App.UI && typeof App.UI.confirmDialog === "function") {
        App.UI.confirmDialog(
          "施工间距 / 重叠冲突提醒",
          "已保存该施工点，但检测到与以下同方向占道施工存在冲突：\n\n" + conflictLines.join("\n"),
          { confirmText: "知道了", cancelText: "关闭", danger: true }
        );
      } else {
        App.UI.showToast(isEdit ? "施工点已更新" : "已登记施工点（默认未进场，确认进场后可计入检查）", "success");
      }
    });

    global.requestAnimationFrame(function () {
      if (!stakeInput.value) {
        stakeInput.focus();
      }
    });
  }

  /**
   * 规范化单个施工点的转场历史记录数组，兼容旧数据缺失该字段的情况。
   * @param {object} site - 施工点对象
   * @returns {Array<{time: string, oldDirection: string, oldStake: string, newDirection: string, newStake: string, note: string}>}
   */
  function getRelocationHistory(site) {
    if (!site || !Array.isArray(site.relocationHistory)) {
      return [];
    }
    return site.relocationHistory.filter(function (x) {
      return x && typeof x === "object";
    });
  }

  /**
   * 打开「施工一键转场」弹窗：更新施工方向与桩号，保留原轨迹写入 relocationHistory，
   * 并触发全局重新渲染使「当班情况 → 巡查路线分段视图」自动重新归属路段。
   * @param {object} site - 待转场的施工点对象
   * @returns {void}
   */
  function openRelocateConstructionModal(site) {
    if (!site) return;
    if (!(site.isLongTerm || /长期/.test(String(site.termType || "")))) {
      App.UI.showToast("仅长期施工支持转场，请先在编辑中标记为长期施工", "warning");
      return;
    }
    const oldDir = normalizeDirection(site.direction);
    const oldStake = String(site.stake || "").trim();

    const body = document.createElement("div");
    body.className = "section-stack";

    // 只读对照：当前方向与桩号
    const curBox = document.createElement("div");
    curBox.className = "card";
    curBox.style.padding = "10px 12px";
    curBox.style.background = "var(--surface-muted, var(--bg-page))";
    const curTitle = document.createElement("div");
    curTitle.className = "text-muted";
    curTitle.style.fontSize = "12px";
    curTitle.textContent = "当前位置（转场前 · 只读对照）";
    const curVal = document.createElement("div");
    curVal.style.fontWeight = "700";
    curVal.style.marginTop = "4px";
    curVal.textContent = oldDir + " · " + (oldStake || "未填桩号") + (site.title ? "（" + site.title + "）" : "");
    curBox.appendChild(curTitle);
    curBox.appendChild(curVal);
    body.appendChild(curBox);

    // 新方向（默认同当前，可选 广州方向 / 广西方向 / 双向）
    let newDir = oldDir;
    const dirRow = document.createElement("div");
    dirRow.className = "cz-dir-grid";
    function renderRelocDirs() {
      dirRow.textContent = "";
      DIRECTIONS.forEach(function (d) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cz-dir-btn" + (newDir === d ? " is-active" : "");
        btn.textContent = d;
        btn.addEventListener("click", function () {
          newDir = d;
          renderRelocDirs();
        });
        dirRow.appendChild(btn);
      });
    }
    renderRelocDirs();
    body.appendChild(App.UI.createFormGroup("新方向", dirRow));

    // 新起止桩号（必填）
    const newStakeInput = document.createElement("input");
    newStakeInput.type = "text";
    newStakeInput.className = "form-control";
    newStakeInput.placeholder = "输 6852-6865 或 K2685+200";
    newStakeInput.value = "";
    if (App.Utils && typeof App.Utils.bindQuickStakeInput === "function") {
      App.Utils.bindQuickStakeInput(newStakeInput);
    }
    body.appendChild(App.UI.createFormGroup("新起止桩号", newStakeInput, { required: true }));

    // 转场备注（选填）
    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.className = "form-control";
    noteInput.placeholder = "选填，如：推进至下一作业段、移至对幅";
    body.appendChild(App.UI.createFormGroup("转场备注（选填）", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-primary";
    confirmBtn.textContent = "确认转场";

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const close = App.UI.openModal({
      title: "施工一键转场",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    confirmBtn.addEventListener("click", function () {
      const nextStake = newStakeInput.value.trim();
      if (!nextStake) {
        App.UI.showToast("请填写新起止桩号", "warning");
        newStakeInput.focus();
        return;
      }
      if (newDir === oldDir && nextStake === oldStake) {
        App.UI.showToast("新方向和新桩号与当前完全相同，请修改后再转场", "warning");
        newStakeInput.focus();
        return;
      }

      if (App.PiiGuard?.blockSensitiveWrite([site, noteInput.value])) return;
      if (!Array.isArray(site.relocationHistory)) {
        site.relocationHistory = [];
      }
      site.relocationHistory.push({
        time: shortNow(),
        oldDirection: oldDir,
        oldStake: oldStake,
        newDirection: newDir,
        newStake: nextStake,
        note: noteInput.value.trim()
      });
      site.direction = newDir;
      site.stake = nextStake;
      site.updatedAt = Date.now();

      // commitData 会持久化至 localStorage 并触发当前视图（含巡查路线分段视图）自动重新计算与刷新
      if (!App.commitData()) return;
      close();
      App.UI.showToast("已完成转场，已更新为 " + newDir + " " + nextStake, "success");
    });

    global.requestAnimationFrame(function () {
      newStakeInput.focus();
    });
  }

  // WPS 施工报备表粘贴预览弹窗已独立拆至 js/modules/patrol-paste-modal.js
  function _ppm() { return (App.Modules && App.Modules["patrol-paste-modal"]) || {}; }
  function openPasteConstructionModal() { return _ppm().openPasteConstructionModal ? _ppm().openPasteConstructionModal.apply(null, arguments) : undefined; }


  function formatConstructionCheckTime(value) {
    return String(value || "").replace(/^\d{4}-(\d{2}-\d{2})T(\d{2}:\d{2}).*$/, "$1 $2");
  }

  /**
   * 打开现场检查面板，确认后同步记录本班巡查。
   * 保存本班检查时间并联动当班统计「检查施工点 +1 个」（可选一键复制发群信息）。
   * @param {object} site - 施工点对象
   * @param {{afterEntryId?: string, onDone?: Function}} [options] - 巡查时间线的插入位置及刷新回调
   * @returns {void}
   */
  function markConstructionNormal(site, options) {
    const state = getConstructionState(site);
    if (state === "pending" || state === "no-entry" || state === "withdrawn") {
      App.UI.showToast("请先确认施工已进场", "warning");
      return;
    }

    const now = new Date(Date.now() + 8 * 3600 * 1000);
    const today = now.toISOString().slice(0, 10);
    const numeric = App.NumericInputs;
    const lifecycle = new AbortController();
    const status = document.createElement("p");
    status.className = "card-note";
    const checked = isConstructionCheckedThisShift(site);
    status.textContent = checked ? "本班已查 ✓ · " + formatConstructionCheckTime(site.lastCheckedAt) : "本班待确认正常检查";
    const defaultTime = String(now.getUTCHours()).padStart(2, "0") + ":" + String(now.getUTCMinutes()).padStart(2, "0");
    const form = document.createElement("div");
    form.className = "section-stack";

    const row = document.createElement("div");
    row.className = "construction-check-fields";

    const timeInput = document.createElement("input");
    timeInput.type = "text";
    timeInput.className = "form-control";
    timeInput.value = defaultTime;
    const timeBinding = numeric.bindTimeField(timeInput, {
      getBaseDate: () => timeBinding.getIso().slice(0, 10) || today,
      signal: lifecycle.signal,
      onChange: updateHint
    });

    const durInput = document.createElement("input");
    durInput.type = "text";
    durInput.inputMode = "numeric";
    durInput.className = "form-control";
    durInput.value = String(site.lastCheckDuration || 15);
    durInput.addEventListener("wheel", event => event.preventDefault(), { passive: false });

    const timeGroup = App.UI.createFormGroup("检查开始时间", timeInput);
    const nudges = document.createElement("div");
    nudges.className = "construction-check-nudges";
    for (const minutes of [-5, -1, 1, 5]) {
      const nudge = createConstructionAction((minutes > 0 ? "+" : "") + minutes, () => timeBinding.nudgeMinutes(minutes));
      nudge.setAttribute("aria-label", (minutes > 0 ? "推迟" : "提前") + Math.abs(minutes) + "分钟");
      nudges.appendChild(nudge);
    }
    timeGroup.appendChild(nudges);
    row.appendChild(timeGroup);
    row.appendChild(App.UI.createFormGroup("检查时长（分钟）", durInput));
    form.append(status, row);

    const hint = document.createElement("div");
    hint.className = "text-muted";
    hint.style.fontSize = "12px";
    function updateHint() {
      const st = numeric.parseCompactTime(timeInput.value) || defaultTime;
      const dur = getDuration();
      const et = addMinutesToHHMM(st, dur);
      hint.textContent = "结束时间将按检查时长自动计算：" + formatTimeToZhCN(st) + " ～ " + formatTimeToZhCN(et);
    }
    timeInput.addEventListener("input", updateHint);
    timeInput.addEventListener("change", updateHint);
    durInput.addEventListener("input", updateHint);
    durInput.addEventListener("change", updateHint);
    updateHint();
    form.appendChild(hint);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = "确认检查";
    const saveAndMsgBtn = document.createElement("button");
    saveAndMsgBtn.type = "button";
    saveAndMsgBtn.className = "btn btn-outline";
    saveAndMsgBtn.textContent = "记录并生成发群";
    form.append(saveBtn, saveAndMsgBtn);
    const close = App.UI.openModal({
      title: "施工检查",
      bodyEl: form,
      onClose: () => lifecycle.abort()
    });

    function getDuration() {
      const value = durInput.value.trim();
      return /^\d+$/.test(value) && Number(value) > 0 ? Math.min(300, Number(value)) : 15;
    }

    function commitNormalCheck() {
      const pickedTime = numeric.parseCompactTime(timeInput.value);
      if (!pickedTime) {
        App.UI.showToast("请输入有效的检查开始时间", "warning");
        timeInput.focus();
        return false;
      }
      const ctx = getShiftCtx();
      const duty = App.Modules["shift-stats"]?.getActivePatrolShiftContext?.();
      const pickedDur = getDuration();
      const checkedDate = timeBinding.getIso().slice(0, 10) || today;
      const start = numeric.shiftTimeMinutes(checkedDate, pickedTime, 0);
      const end = numeric.shiftTimeMinutes(checkedDate, pickedTime, pickedDur);
      site.lastCheckedAt = start.iso;
      site.lastCheckDuration = pickedDur;
      site.lastCheckShiftDate = ctx.date;
      site.lastCheckShiftKey = ctx.shiftKey;
      site.lastCheckResult = "正常";
      site.stage = "检查";
      const hasUnresolved = (site.rectifyLogs || []).some(function (r) {
        return r && !r.resolved;
      });
      if (!hasUnresolved && site.status !== "已结束") {
        site.status = "在施";
      }
      site.updatedAt = Date.now();
      const checkedAdded = duty ? syncConstructionCheckToShift(site, 0).checkedAdded : 0;
      if (!App.commitData({ skipRender: true })) return false;
      const routeSaved = App.PatrolRouteUI?.recordConstructionCheckForDuty?.(site, {
        startAt: start.iso,
        endAt: end.iso,
        afterEntryId: options?.afterEntryId
      });
      rerenderActiveHost();
      options?.onDone?.();
      App.UI.showToast(
        routeSaved === false ? "已保存检查，巡查记录保存失败，可再次确认重试"
          : checkedAdded > 0
          ? "已记录检查正常（" + pickedTime + "），当班「检查施工点」自动 +1 个"
          : "已更新本班检查时间为 " + pickedTime,
        routeSaved === false ? "warning" : "success"
      );
      close();
      return true;
    }

    saveBtn.addEventListener("click", commitNormalCheck);
    saveAndMsgBtn.addEventListener("click", function () {
      if (commitNormalCheck()) openConstructionCheckGroupMsgModal(site);
    });
  }

  /**
   * 打开施工点「发现问题整改」精简弹窗（无胶囊点检，直接记录问题与整改要求，联动检查+1、纠违+1）。
   * @param {object} site - 施工点对象
   * @returns {void}
   */
  function openConstructionRectifyModal(site) {
    const form = document.createElement("div");

    const siteBanner = document.createElement("div");
    siteBanner.className = "card-note";
    siteBanner.style.marginTop = "0";
    siteBanner.style.marginBottom = "10px";
    siteBanner.textContent = "施工点：" + (site.stake ? site.stake + " " : "") + site.direction + " · " + site.title;
    form.appendChild(siteBanner);

    // 整改类型 2 选 1：施工整改 / 停工整改（停工整改自动联动「正在撤场」、开停工统计+1、生成跟踪整改回执事件）
    let rectifyType = "施工整改";
    const typeRow = document.createElement("div");
    typeRow.className = "comp-mode-switch";

    const exitingWrap = document.createElement("label");
    exitingWrap.className = "inline-check-row";
    exitingWrap.style.marginBottom = "8px";
    exitingWrap.style.display = "none";
    const exitingCb = document.createElement("input");
    exitingCb.type = "checkbox";
    exitingCb.className = "routine-checkbox";
    exitingCb.style.marginTop = "0";
    exitingCb.checked = true;
    const exitingTxt = document.createElement("span");
    exitingTxt.textContent = "同步标记施工点为「正在撤场」（取消勾选则保持当前状态）";
    exitingWrap.appendChild(exitingCb);
    exitingWrap.appendChild(exitingTxt);

    const toIssueTxt = document.createElement("span");
    toIssueTxt.textContent = "同步生成「事件跟踪」记录（需跨班持续复查时勾选）";

    const toIssueCb = document.createElement("input");
    toIssueCb.type = "checkbox";
    toIssueCb.className = "routine-checkbox";
    toIssueCb.style.marginTop = "0";
    toIssueCb.checked = false;

    function renderRectifyTypeButtons() {
      typeRow.textContent = "";
      ["施工整改", "停工整改"].forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (rectifyType === t ? " is-active" : "");
        b.textContent = t;
        b.addEventListener("click", function () {
          rectifyType = t;
          if (t === "停工整改") {
            exitingWrap.style.display = "";
            exitingCb.checked = true;
            legalDocCb.checked = true;
            toIssueCb.checked = true;
            toIssueTxt.textContent = "开具后在「事件跟踪」生成跟踪整改回执事项（已默认勾选）";
          } else {
            exitingWrap.style.display = "none";
            toIssueCb.checked = false;
            toIssueTxt.textContent = "同步生成「事件跟踪」记录（需跨班持续复查时勾选）";
          }
          renderRectifyTypeButtons();
        });
        typeRow.appendChild(b);
      });
    }
    renderRectifyTypeButtons();
    form.appendChild(App.UI.createFormGroup("整改类型", typeRow));

    const problemInput = document.createElement("textarea");
    problemInput.className = "form-control";
    problemInput.rows = 3;
    problemInput.placeholder = "填写发现的违规或安全隐患（如：过渡区锥桶间距过大、夜间警示灯不亮、现场无安全员盯守）...";
    form.appendChild(App.UI.createFormGroup("存在问题", problemInput, { required: true }));

    const actionInput = document.createElement("input");
    actionInput.type = "text";
    actionInput.className = "form-control";
    actionInput.placeholder = "选填，如：已责令现场立即加密锥桶 / 下发整改通知";
    form.appendChild(App.UI.createFormGroup("整改要求 / 现场处置（选填）", actionInput));

    const fixedNowRow = document.createElement("label");
    fixedNowRow.className = "inline-check-row";
    fixedNowRow.style.marginBottom = "8px";
    const fixedNowCb = document.createElement("input");
    fixedNowCb.type = "checkbox";
    fixedNowCb.className = "routine-checkbox";
    fixedNowCb.style.marginTop = "0";
    fixedNowCb.checked = false;
    const fixedNowTxt = document.createElement("span");
    fixedNowTxt.textContent = "现场已立即整改完毕（不勾则保留“待整改”高亮提示）";
    fixedNowRow.appendChild(fixedNowCb);
    fixedNowRow.appendChild(fixedNowTxt);
    form.appendChild(fixedNowRow);

    const legalDocRow = document.createElement("label");
    legalDocRow.className = "inline-check-row";
    legalDocRow.style.marginBottom = "8px";
    const legalDocCb = document.createElement("input");
    legalDocCb.type = "checkbox";
    legalDocCb.className = "routine-checkbox";
    legalDocCb.style.marginTop = "0";
    legalDocCb.checked = false;
    const legalDocTxt = document.createElement("span");
    legalDocTxt.textContent = "开具施工整改 / 停工整改通知书（计入「发出法律文书」+1 份）";
    legalDocRow.appendChild(legalDocCb);
    legalDocRow.appendChild(legalDocTxt);

    const toIssueRow = document.createElement("label");
    toIssueRow.className = "inline-check-row";
    toIssueRow.style.marginBottom = "12px";
    toIssueRow.appendChild(toIssueCb);
    toIssueRow.appendChild(toIssueTxt);
    form.appendChild(exitingWrap);
    form.appendChild(legalDocRow);
    form.appendChild(toIssueRow);

    const imagePicker = App.UI.createImagePicker({
      initialIds: [],
      label: "现场照片（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-danger";
    saveBtn.textContent = "保存整改记录";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: "施工现场问题整改",
      bodyEl: form,
      footerEl: footer,
      onClose: function () {
        if (!saved) {
          imagePicker.discardNewUploads();
        }
      }
    });

    cancelBtn.addEventListener("click", close);
    saveBtn.addEventListener("click", function () {
      if (imagePicker.isUploading()) {
        App.UI.showToast("照片正在压缩保存，请稍候", "warning");
        return;
      }
      const problem = problemInput.value.trim();
      if (!problem) {
        App.UI.showToast("请填写发现的问题", "warning");
        problemInput.focus();
        return;
      }

      const action = actionInput.value.trim();
      if (App.PiiGuard?.blockSensitiveWrite([site, problem, action])) return;
      const resolvedNow = Boolean(fixedNowCb.checked);
      const ctx = getShiftCtx();
      const nowTimeStr = shortNow();
      const now = Date.now();
      const imgIds = imagePicker.getImageIds();

      const isStopWork = rectifyType === "停工整改";
      const markExitingNow = isStopWork && Boolean(exitingCb.checked);
      if (!Array.isArray(site.rectifyLogs)) {
        site.rectifyLogs = [];
      }
      const shouldCountViolation = isStopWork || Boolean(legalDocCb.checked);
      site.rectifyLogs.unshift({
        id: App.Utils.generateId("crect"),
        time: nowTimeStr,
        shiftDate: ctx.date,
        shiftKey: ctx.shiftKey,
        rectifyType: rectifyType,
        problem: problem,
        action: action,
        issuedNotice: shouldCountViolation,
        resolved: resolvedNow,
        resolvedAt: resolvedNow ? nowTimeStr : "",
        imageIds: imgIds
      });

      site.lastCheckedAt = nowTimeStr;
      site.lastCheckShiftDate = ctx.date;
      site.lastCheckShiftKey = ctx.shiftKey;
      site.lastCheckResult = "发现问题";
      const stillPending = site.rectifyLogs.some(function (r) {
        return r && !r.resolved;
      });
      site.status = stillPending ? "待整改" : "在施";
      if (markExitingNow) {
        site.exitStatus = "正在撤场";
        site.exitingAt = nowTimeStr;
      }
      site.updatedAt = now;

      const syncRes = syncConstructionCheckToShift(site, shouldCountViolation ? 1 : 0);
      const sm = App.Modules && App.Modules["shift-stats"];
      if (isStopWork && sm && typeof sm.adjustStopWorkNotices === "function") {
        sm.adjustStopWorkNotices(ctx.date, ctx.shiftKey, 1);
      }
      if (legalDocCb.checked && sm && typeof sm.adjustLegalDocsManual === "function") {
        sm.adjustLegalDocsManual(ctx.date, ctx.shiftKey, 1);
      }

      if (toIssueCb.checked) {
        const data = App.getData();
        const issuePrefix = isStopWork ? "[停工整改·跟进回执] " : "[施工整改] ";
        data.issues.unshift({
          id: App.Utils.generateId("issue"),
          description: issuePrefix + (site.stake ? site.stake + " " : "") + site.direction + " " + site.title + "：" + problem,
          stake: site.stake || "",
          source: "现场巡查",
          status: resolvedNow ? "已闭环" : "跟进中",
          note: [
            isStopWork ? "跟踪整改回执（停工整改通知书）" : "",
            action ? "处置要求：" + action : "",
            site.contractor ? "施工方：" + site.contractor : ""
          ]
            .filter(Boolean)
            .join("；"),
          autoTags: isStopWork ? ["涉路施工", "停工整改", "跟踪回执"] : ["涉路施工"],
          eventTypes: ["涉路施工"],
          remindAt: "",
          imageIds: [],
          progressLogs: action
            ? [{ id: App.Utils.generateId("prg"), time: nowTimeStr, text: action }]
            : [],
          closedAt: resolvedNow ? now : "",
          createdAt: now,
          updatedAt: now
        });
      }

      if (!App.commitData()) return;
      saved = true;
      imagePicker.commitDeletions();
      close();
      App.UI.showToast(
        isStopWork
          ? "已记录停工整改（开停工通知书 +1 份" +
            (legalDocCb.checked ? "、发出法律文书 +1 份" : "") +
            (markExitingNow ? "、已标正在撤场" : "") +
            (toIssueCb.checked ? "、已生成跟踪回执事件" : "") +
            "）"
          : "已记录施工问题整改（当班检查 +" + syncRes.checkedAdded + " 个" +
            (shouldCountViolation ? "，纠正违规 +1 次" : "，未开整改通知书，不计入纠正违规") +
            (legalDocCb.checked ? "，发出法律文书 +1 份" : "") + "）",
        "warning"
      );
    });

    global.requestAnimationFrame(function () {
      problemInput.focus();
    });
  }

  // ==================== 服务区检查（常用服务区管理 + 正常打卡 / 问题整改） ====================

  // 服务区管理与隐患整改已独立拆至 js/modules/patrol-service-areas.js
  function _psa() { return (App.Modules && App.Modules["patrol-service-areas"]) || {}; }
  function openServiceAreaManagerModal() { return _psa().openServiceAreaManagerModal ? _psa().openServiceAreaManagerModal.apply(null, arguments) : undefined; }
  function markServiceAreaNormal() { return _psa().markServiceAreaNormal ? _psa().markServiceAreaNormal.apply(null, arguments) : undefined; }
  function openServiceAreaRectifyModal() { return _psa().openServiceAreaRectifyModal ? _psa().openServiceAreaRectifyModal.apply(null, arguments) : undefined; }


  /**
   * 生成指定班次的施工问题整改与服务区巡查简明汇报行（无记录返回空数组，严格遵循 0 值不导出）。
   * @param {string} dateStr - 当班日期
   * @param {string} shiftKey - 班次键
   * @returns {string[]} 文本行数组
   */
  function buildShiftPatrolReportLines(dateStr, shiftKey) {
    const lines = [];

    // 1. 本班施工问题整改明细（排除不占道/移动作业备查项）
    const rectifyParts = [];
    getConstructionSites().forEach(function (site) {
      if (!site || isNonLaneWork(site)) {
        return;
      }
      (site.rectifyLogs || []).forEach(function (r) {
        if (r && r.shiftDate === dateStr && r.shiftKey === shiftKey && r.problem) {
          const loc = [site.stake, site.direction, site.title].filter(Boolean).join(" ");
          rectifyParts.push(
            loc + "：" + r.problem + (r.action ? "（" + r.action + "）" : "") + (r.resolved ? "[已立改]" : "[待整改]")
          );
        }
      });
    });
    if (rectifyParts.length > 0) {
      lines.push("施工问题整改：" + rectifyParts.join("；"));
    }

    // 2. 本班服务区检查记录（默认正常检查，仅在发现问题时输出到交接班报告）
    const saLogs = getServiceAreaLogs().filter(function (l) {
      return l && l.shiftDate === dateStr && l.shiftKey === shiftKey && Boolean(l.hasIssue);
    });
    if (saLogs.length > 0) {
      const saParts = saLogs.map(function (l) {
        return (
          l.areaName +
          "（问题：" +
          l.problem +
          (l.rectifyDemand ? "，" + l.rectifyDemand : "") +
          (l.rectifyStatus === "已整改" ? " [已整改]" : " [待整改]") +
          "）"
        );
      });
      lines.push("服务区巡查问题：" + saParts.join("；"));
    }

    return lines;
  }

  /**
   * 生成当前所有未结束（在施 / 待整改）施工点的标准交班文本块，供下一班一键粘贴导入。
   * @returns {string} 标准文本块；无在施点位返回空字符串
   */
  function buildActiveConstructionHandoverBlock() {
    const active = getConstructionSites().filter(function (s) {
      return s && !isNonLaneWork(s) && s.status !== "已结束" && s.entryStatus !== "不进场";
    });
    if (active.length === 0) {
      return "";
    }
    const lines = ["【在施/未撤场施工点（共 " + active.length + " 处）】"];
    active.forEach(function (s, idx) {
      const entry = getEntryStatus(s);
      const exit = getExitStatus(s);
      let tagText = "未进场";
      if (s.status === "待整改") {
        tagText = "施工待整改";
      } else if (exit === "正在撤场") {
        tagText = "正在撤场";
      } else if (entry === "已进场") {
        tagText = "已进场·未撤场";
      }
      const isLt = Boolean(s.isLongTerm || /长期/.test(String(s.termType || "")));
      const tag = (isLt ? "[长期]" : "") + "[" + tagText + "]";
      const extras = [];
      if (s.schedule) {
        extras.push("时段：" + s.schedule);
      }
      const pendingRect = (s.rectifyLogs || []).find(function (r) {
        return r && !r.resolved && r.problem;
      });
      if (pendingRect) {
        extras.push("待整改：" + pendingRect.problem);
      }
      lines.push(
        idx +
          1 +
          ". " +
          tag +
          " 桩号：" +
          (s.stake || "未填") +
          " ｜ " +
          normalizeDirection(s.direction) +
          " ｜ " +
          (s.title || "涉路施工") +
          (extras.length > 0 ? "（" + extras.join(" ｜ ") + "）" : "")
      );
    });
    return lines.join("\n");
  }

  // ==================== 三大子视图渲染 ====================

  // 记录哪些施工点卡片已展开「已归档整改通知书 PDF」列表
  const expandedArchiveSiteIds = new Set();

  // 施工整改通知书 PDF 扫描与导入已独立拆至 js/modules/patrol-rectify-pdf.js
  function _prpdf() { return (App.Modules && App.Modules["patrol-rectify-pdf"]) || {}; }
  function getSiteRectifyPdfs() { return _prpdf().getSiteRectifyPdfs ? _prpdf().getSiteRectifyPdfs.apply(null, arguments) : []; }
  function triggerImportExistingRectifyPdf() { return _prpdf().triggerImportExistingRectifyPdf ? _prpdf().triggerImportExistingRectifyPdf.apply(null, arguments) : undefined; }
  function previewOrDownloadRectifyPdf() { return _prpdf().previewOrDownloadRectifyPdf ? _prpdf().previewOrDownloadRectifyPdf.apply(null, arguments) : undefined; }
  function openScanRectifyPdfModal() { return _prpdf().openScanRectifyPdfModal ? _prpdf().openScanRectifyPdfModal.apply(null, arguments) : undefined; }


  /**
   * 格式化 HH:MM 为“HH时MM分”。
   * @param {string} hhmm - 时间字符串（如 "12:22"）
   * @returns {string}
   */
  function formatTimeToZhCN(hhmm) {
    const m = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) {
      return String(hhmm || "").trim();
    }
    return String(Number(m[1])).padStart(2, "0") + "时" + m[2] + "分";
  }

  /**
   * 计算 HH:MM 加上指定分钟后的结束时间（自动跨零点回绕）。
   * @param {string} hhmm - 起始时间（如 "12:22"）
   * @param {number} addMin - 分钟数（默认 15）
   * @returns {string}
   */
  function addMinutesToHHMM(hhmm, addMin) {
    const m = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) {
      return "";
    }
    const mins = Math.max(0, Math.round(Number(addMin) || 0));
    const total = (Number(m[1]) * 60 + Number(m[2]) + mins) % (24 * 60);
    const eh = Math.floor(total / 60);
    const em = total % 60;
    return String(eh).padStart(2, "0") + ":" + String(em).padStart(2, "0");
  }

  /**
   * 清理施工单位字段，去除“安全员/负责人/联系人/电话/斜杠备注”等非单位名称信息。
   * @param {string} raw - 原始 contractor 字段
   * @returns {string}
   */
  function extractCleanCompanyName(raw) {
    return String(raw || "")
      .replace(/[\/／].*$/, "")
      .replace(/(?:现场)?(?:安全员|负责人|联系人|施工员|项目经理|队长|电\s*话|手机|TEL|Tel)\s*[:：]?.*$/i, "")
      .replace(/\s*1\d{10}.*$/, "")
      .replace(/[\s,，;；:：、]+$/, "")
      .trim();
  }

  /**
   * 从桩号区间中按方向选取「上游过渡区第一个锥头」桩号：
   * - 广州方向（升序）：取最小桩号（如 K2700+500-K2705+500 → K2700+500）
   * - 广西方向（降序）：取最大桩号（如 K2700+500-K2705+500 → K2705+500）
   * @param {string} stakeRaw - 原始桩号或桩号区间
   * @param {string} direction - 行车方向
   * @returns {string}
   */
  function pickUpstreamConeStake(stakeRaw, direction) {
    const raw = String(stakeRaw || "").trim();
    if (!raw) return "";
    const matches = [];
    const re = /[kK]\s*(\d{1,5})(?:\s*\+\s*(\d{1,4}))?/g;
    let m;
    while ((m = re.exec(raw))) {
      const km = Number(m[1]);
      const meters = m[2] ? Number(m[2]) : 0;
      if (Number.isFinite(km) && Number.isFinite(meters)) {
        const totalM = km * 1000 + meters;
        const label = "K" + km + "+" + String(meters).padStart(3, "0");
        matches.push({ totalM: totalM, label: label });
      }
    }
    if (matches.length >= 2) {
      const dir = normalizeDirection(direction || "");
      const isDesc = /广西|怀集|下行/.test(dir);
      matches.sort(function (a, b) {
        return isDesc ? b.totalM - a.totalM : a.totalM - b.totalM;
      });
      return matches[0].label;
    }
    return matches.length === 1 ? matches[0].label : raw;
  }

  function formatLaneEnum(lanes) {
    if (!Array.isArray(lanes) || lanes.length === 0) return "";
    const order = ["第一车道", "第二车道", "第三车道", "第四车道", "紧急停车带"];
    const unique = [];
    lanes.forEach(function (ln) {
      if (ln && unique.indexOf(ln) === -1) unique.push(ln);
    });
    unique.sort(function (a, b) {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    if (unique.length === 1) return unique[0];
    if (unique.length === 2) return unique[0] + "和" + unique[1];
    return unique.slice(0, -1).join("、") + "和" + unique[unique.length - 1];
  }

  /**
   * 统一车道封闭与可通行判定纯函数（单一数据源）：
   * - Rule A：封闭包含最外侧行车道且未允许借用紧急停车带/未手动取消时，自动联动封闭「紧急停车带」
   * - Rule B：「可通行车道」仅由行车道集合排除已封闭行车道得出，严禁将「紧急停车带」拼入常规可通行车道
   * - Rule C：全部行车道封闭时返回「全幅封闭，暂无法通行」，避免空值拼接
   * @param {object|string|string[]} input - 施工对象、文本或已选封闭车道数组
   * @param {{laneCount?: number, allowBorrowEmergency?: boolean, manualEmergencyUnchecked?: boolean, selectedClosed?: string[]}} [opts]
   */
  function resolveLaneClosureState(input, opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const rawFromObj = input && typeof input === "object" && !Array.isArray(input)
      ? [input.lanes, input.title, input.note].filter(Boolean).join(" ")
      : (Array.isArray(input) ? "" : String(input || ""));
    const raw = String(rawFromObj || "").trim();

    if (raw && !Array.isArray(o.selectedClosed) && /不占道|无占道/.test(raw)) {
      return {
        laneCount: Number(o.laneCount) || 3,
        closedLanes: [],
        openLanes: [],
        allowBorrowEmergency: false,
        allClosed: false,
        borrowNote: "",
        closedText: raw,
        openText: "各车道正常通行",
        sentenceClause: "各车道正常通行"
      };
    }

    const detectedBorrow = /借用应急车道|借道紧急停车带|借用紧急停车带|借用应急/.test(raw);
    const noEmergencyRoad = /无紧急停车带|无应急车道/.test(raw);
    const allowBorrow = o.allowBorrowEmergency !== undefined ? Boolean(o.allowBorrowEmergency) : detectedBorrow;

    let laneCount = Number(o.laneCount);
    if (laneCount !== 2 && laneCount !== 3 && laneCount !== 4) laneCount = 3;
    if (/第四车道|第?四车道|4车道|[（(]4[）)]/.test(raw)) laneCount = 4;

    const driveLanes = [];
    const cnNums = ["一", "二", "三", "四"];
    for (let i = 0; i < laneCount; i++) {
      driveLanes.push("第" + cnNums[i] + "车道");
    }
    const outerLane = driveLanes[driveLanes.length - 1];

    let closed = [];
    if (Array.isArray(o.selectedClosed)) {
      closed = o.selectedClosed.slice();
    } else if (Array.isArray(input)) {
      closed = input.slice();
    } else {
      // 兼容紧凑中文枚举写法（如「第二、三车道」「第一、二、三车道」「1、2车道」）
      const normRaw = raw.replace(/第?([一二三四1234](?:[、,，和与及][一二三四1234])+)车道/g, function (_, grp) {
        return grp.split(/[、,，和与及]/).map(function (t) { return "第" + t + "车道"; }).join("、");
      });
      if (/第一车道|第?一车道|超车道|快车道|左侧车道|1车道|[（(]1[）)]/.test(normRaw)) closed.push("第一车道");
      if (laneCount === 2) {
        if (/第二车道|第?二车道|慢车道|最外侧车道|最右侧车道|2车道|[（(]2[）)]/.test(normRaw)) closed.push("第二车道");
      } else {
        if (/第二车道|第?二车道|中车道|中间车道|2车道|[（(]2[）)]/.test(normRaw)) closed.push("第二车道");
        if (/第三车道|第?三车道|慢车道|最外侧车道|最右侧车道|3车道|[（(]3[）)]/.test(normRaw)) closed.push("第三车道");
        if (laneCount >= 4 && /第四车道|第?四车道|4车道|[（(]4[）)]/.test(normRaw)) closed.push("第四车道");
      }
      if (/紧急停车带|应急车道|硬路肩|路肩/.test(normRaw)) closed.push("紧急停车带");
    }

    // 去重并保持标准顺序
    const stdOrder = driveLanes.concat(["紧急停车带"]);
    const seen = {};
    closed = closed.filter(function (ln) {
      if (stdOrder.indexOf(ln) === -1 || seen[ln]) return false;
      seen[ln] = true;
      return true;
    }).sort(function (a, b) {
      return stdOrder.indexOf(a) - stdOrder.indexOf(b);
    });

    // Rule A：包含最外侧行车道且未允许借道、未手动取消、非无应急车道隧道时，默认联动封闭紧急停车带
    const hasOuterClosed = closed.indexOf(outerLane) !== -1;
    const hasEmergencyClosed = closed.indexOf("紧急停车带") !== -1;
    if (hasOuterClosed && !hasEmergencyClosed && !allowBorrow && !o.manualEmergencyUnchecked && !noEmergencyRoad) {
      closed.push("紧急停车带");
    }
    if (allowBorrow && !Array.isArray(o.selectedClosed)) {
      closed = closed.filter(function (ln) { return ln !== "紧急停车带"; });
    }

    // Rule B：可通行车道仅从行车道集合中扣除已封闭行车道，绝不混入紧急停车带
    const openLanes = driveLanes.filter(function (ln) { return closed.indexOf(ln) === -1; });
    const allClosed = driveLanes.length > 0 && openLanes.length === 0;
    const borrowNote = (allowBorrow && closed.indexOf("紧急停车带") === -1)
      ? "临时借用紧急停车带通行"
      : "";

    const closedText = closed.length > 0 ? formatLaneEnum(closed) : raw;
    const openText = allClosed ? "交通中断 / 无" : formatLaneEnum(openLanes);

    const clauses = [];
    if (closedText) {
      clauses.push(allClosed ? ("现场" + closedText + "（全幅封闭）") : ("现场封闭" + closedText));
    }
    if (allClosed) {
      clauses.push("暂无法通行");
    } else if (openText) {
      clauses.push(openText + "可通行");
    }
    if (borrowNote) clauses.push(borrowNote);

    return {
      laneCount: laneCount,
      closedLanes: closed,
      openLanes: openLanes,
      allowBorrowEmergency: allowBorrow,
      allClosed: allClosed,
      borrowNote: borrowNote,
      closedText: closedText,
      openText: openText,
      sentenceClause: clauses.join("，")
    };
  }

  function inferClosedAndOpenLanes(siteOrLanes) {
    return resolveLaneClosureState(siteOrLanes);
  }

  /**
   * 打开「一键生成施工检查发群信息」弹窗（默认检查时长 15 分钟，支持实时预览与编辑后复制）。
   * @param {object} site - 施工点对象
   * @returns {void}
   */
  function openConstructionCheckGroupMsgModal(site) {
    const s = site || {};
    const form = document.createElement("div");
    form.className = "section-stack";

    // 默认起始时间：优先提取本班已查时间中的 HH:mm，否则取当前时间
    const now = new Date();
    let defaultStart = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    const lastCheckedMatch = String(s.lastCheckedAt || "").match(/(\d{1,2}:\d{2})/);
    if (lastCheckedMatch) {
      const parts = lastCheckedMatch[1].split(":");
      defaultStart = String(parts[0]).padStart(2, "0") + ":" + parts[1];
    }

    const row = document.createElement("div");
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";

    const startInput = document.createElement("input");
    startInput.type = "time";
    startInput.className = "form-control";
    startInput.value = defaultStart;

    const durationInput = document.createElement("input");
    durationInput.type = "number";
    durationInput.className = "form-control";
    durationInput.min = "1";
    durationInput.max = "300";
    durationInput.step = "1";
    durationInput.value = String(s.lastCheckDuration || 15);

    row.appendChild(App.UI.createFormGroup("检查开始时间", startInput));
    row.appendChild(App.UI.createFormGroup("检查时长（分钟）", durationInput));
    form.appendChild(row);

    let laneState = resolveLaneClosureState(s);
    let selectedClosed = laneState.closedLanes.slice();
    let allowBorrow = laneState.allowBorrowEmergency;
    let manualEmergencyUnchecked = false;
    let previewManualEdited = false;

    const pillRow = document.createElement("div");
    pillRow.className = "chip-scroll-x";
    pillRow.style.marginTop = "2px";

    const closedInput = document.createElement("input");
    closedInput.type = "text";
    closedInput.className = "form-control";
    closedInput.placeholder = "如：第三车道、紧急停车带";
    closedInput.value = laneState.closedText || "";

    const openInput = document.createElement("input");
    openInput.type = "text";
    openInput.className = "form-control";
    openInput.placeholder = "如：第一车道和第二车道";
    openInput.value = laneState.openText || "";

    const driveCount = laneState.laneCount || 3;
    const cnNums = ["一", "二", "三", "四"];
    const laneOptions = [];
    for (let i = 0; i < driveCount; i++) laneOptions.push("第" + cnNums[i] + "车道");
    laneOptions.push("紧急停车带");

    function renderLanePills() {
      pillRow.textContent = "";
      laneOptions.forEach(function (ln) {
        const isActive = selectedClosed.indexOf(ln) !== -1;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (isActive ? " is-active" : "");
        b.textContent = ln;
        b.addEventListener("click", function () {
          const idx = selectedClosed.indexOf(ln);
          if (idx !== -1) {
            selectedClosed.splice(idx, 1);
            if (ln === "紧急停车带") manualEmergencyUnchecked = true;
          } else {
            selectedClosed.push(ln);
            if (ln === "紧急停车带") manualEmergencyUnchecked = false;
          }
          laneState = resolveLaneClosureState(s, {
            laneCount: driveCount,
            selectedClosed: selectedClosed,
            allowBorrowEmergency: allowBorrow,
            manualEmergencyUnchecked: manualEmergencyUnchecked
          });
          selectedClosed = laneState.closedLanes.slice();
          closedInput.value = laneState.closedText;
          openInput.value = laneState.openText;
          renderLanePills();
          if (!previewManualEdited) rebuildPreview();
        });
        pillRow.appendChild(b);
      });
      const borrowBtn = document.createElement("button");
      borrowBtn.type = "button";
      borrowBtn.className = "chip-btn" + (allowBorrow ? " is-active" : "");
      borrowBtn.textContent = allowBorrow ? "✓ 借用应急车道" : "借用应急车道";
      borrowBtn.addEventListener("click", function () {
        allowBorrow = !allowBorrow;
        if (allowBorrow) {
          selectedClosed = selectedClosed.filter(function (x) { return x !== "紧急停车带"; });
          manualEmergencyUnchecked = true;
        }
        laneState = resolveLaneClosureState(s, {
          laneCount: driveCount,
          selectedClosed: selectedClosed,
          allowBorrowEmergency: allowBorrow,
          manualEmergencyUnchecked: manualEmergencyUnchecked
        });
        selectedClosed = laneState.closedLanes.slice();
        closedInput.value = laneState.closedText;
        openInput.value = laneState.openText;
        renderLanePills();
        if (!previewManualEdited) rebuildPreview();
      });
      pillRow.appendChild(borrowBtn);
    }
    renderLanePills();

    form.appendChild(pillRow);
    form.appendChild(App.UI.createFormGroup("封闭车道", closedInput));
    form.appendChild(App.UI.createFormGroup("可通行车道", openInput));

    const resultInput = document.createElement("input");
    resultInput.type = "text";
    resultInput.className = "form-control";
    resultInput.value = "经检查，许可证件真实有效，施工符合方案要求，现场秩序情况正常。";
    form.appendChild(App.UI.createFormGroup("检查结论", resultInput));

    const previewInput = document.createElement("textarea");
    previewInput.className = "form-control";
    previewInput.rows = 5;
    previewInput.addEventListener("input", function () {
      previewManualEdited = true;
      regenBtn.style.display = "";
    });
    const previewHead = document.createElement("div");
    previewHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
    const previewLbl = document.createElement("span");
    previewLbl.className = "form-label";
    previewLbl.style.margin = "0";
    previewLbl.textContent = "发群信息预览（可直接编辑）";
    const regenBtn = document.createElement("button");
    regenBtn.type = "button";
    regenBtn.className = "btn btn-sm btn-ghost-subtle";
    regenBtn.style.display = "none";
    regenBtn.textContent = "按上方条件重新生成";
    regenBtn.addEventListener("click", function () {
      previewManualEdited = false;
      regenBtn.style.display = "none";
      rebuildPreview();
    });
    previewHead.appendChild(previewLbl);
    previewHead.appendChild(regenBtn);
    form.appendChild(previewHead);
    form.appendChild(previewInput);

    // 提取纯施工单位名称（去除“安全员:xxx 电话”等尾部备注）
    const cleanContractor = extractCleanCompanyName(s.contractor);
    const dirText = s.direction ? normalizeDirection(s.direction) : "";
    const stakeText = pickUpstreamConeStake(s.stake, dirText);
    const workTitle = String(s.title || "涉路").trim().replace(/施工现场$/, "").replace(/施工$/, "");

    function rebuildPreview() {
      const st = startInput.value || defaultStart;
      const dur = Math.max(0, Math.round(Number(durationInput.value) || 15));
      const et = addMinutesToHHMM(st, dur);
      const closed = closedInput.value.trim();
      const open = openInput.value.trim();
      const res = resultInput.value.trim();
      const headLoc = dirText + stakeText + cleanContractor + workTitle + "施工现场";
      const parts = [formatTimeToZhCN(st) + "巡查至" + headLoc];
      if (closed) {
        parts.push(laneState.allClosed ? ("现场" + closed + "（全幅封闭）") : ("现场封闭" + closed));
      }
      if (laneState.allClosed) {
        parts.push("暂无法通行");
      } else if (open) {
        parts.push(open + "可通行");
      }
      if (laneState.borrowNote) {
        parts.push(laneState.borrowNote);
      }
      let text = parts.join("，") + (res ? "，" + res : "。");
      if (et) {
        text += formatTimeToZhCN(et) + "结束检查。";
      }
      previewInput.value = text;
    }

    [startInput, durationInput, closedInput, openInput, resultInput].forEach(function (el) {
      el.addEventListener("input", function () { if (!previewManualEdited) rebuildPreview(); });
      el.addEventListener("change", function () { if (!previewManualEdited) rebuildPreview(); });
    });
    rebuildPreview();

    const footer = document.createElement("div");
    footer.className = "modal-footer-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "关闭";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-primary";
    copyBtn.textContent = "一键复制发群信息";
    footer.appendChild(cancelBtn);
    footer.appendChild(copyBtn);

    const close = App.UI.openModal({
      title: "施工检查 · 发群信息",
      bodyEl: form,
      footerEl: footer,
      closeOnBackdrop: false
    });

    cancelBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      const finalText = previewInput.value.trim();
      if (!finalText) {
        App.UI.showToast("发群内容不能为空", "warning");
        return;
      }
      if (App.ActionBus && typeof App.ActionBus.copyGroupMessage === "function") {
        App.ActionBus.copyGroupMessage({
          text: finalText,
          sendType: "constructionCheck",
          label: "施工检查",
          stake: s.stake || "",
          direction: s.direction || "",
          successMsg: "已复制施工检查发群信息（已记入发群历史）",
          failMsg: "复制失败，请手动长按复制"
        }).then(function (ok) {
          if (ok) close();
        });
      } else {
        App.Utils.copyText(finalText).then(function (ok) {
          App.UI.showToast(ok ? "已复制施工检查发群信息" : "复制失败，请手动长按复制", ok ? "success" : "warning");
          if (ok) {
            close();
          }
        });
      }
    });
  }

  let closeConstructionMenu = null;

  /**
   * 将当前卡片的操作挂到 body，随触发按钮所在页面或弹窗一起清理。
   */
  function toggleConstructionMenu(trigger, actions) {
    const wasOpen = trigger.getAttribute("aria-expanded") === "true";
    closeConstructionMenu?.();
    if (wasOpen) return;

    const menu = document.createElement("div");
    menu.className = "construction-more-menu";
    menu.setAttribute("role", "group");
    menu.setAttribute("aria-label", "更多施工操作");
    const events = new AbortController();
    const observer = new MutationObserver(() => {
      if (!trigger.isConnected) close();
    });

    function close() {
      events.abort();
      observer.disconnect();
      menu.remove();
      trigger.setAttribute("aria-expanded", "false");
      closeConstructionMenu = null;
    }

    let addedDivider = false;
    for (const [label, action] of actions) {
      const isRecordOp = /复制|编辑|删除|查看|明细/.test(String(label || ""));
      if (isRecordOp && !addedDivider) {
        const div = document.createElement("div");
        div.className = "construction-more-divider";
        menu.appendChild(div);
        addedDivider = true;
      }
      const isDangerOp = /删除/.test(String(label || ""));
      const itemBtn = createConstructionAction(label, () => {
        close();
        action();
      }, isDangerOp ? "is-menu-item is-danger-text" : "is-menu-item");
      menu.appendChild(itemBtn);
    }
    document.body.appendChild(menu);
    closeConstructionMenu = close;
    trigger.setAttribute("aria-expanded", "true");

    const margin = 8;
    const gap = 4;
    const rect = trigger.getBoundingClientRect();
    const root = document.documentElement;
    const below = Math.max(0, root.clientHeight - rect.bottom - gap - margin);
    const above = Math.max(0, rect.top - gap - margin);
    const flip = menu.getBoundingClientRect().height > below && above > below;
    menu.style.maxHeight = (flip ? above : below) + "px";
    const size = menu.getBoundingClientRect();
    menu.style.left = Math.max(margin, Math.min(rect.right - size.width, root.clientWidth - margin - size.width)) + "px";
    menu.style.top = (flip ? rect.top - gap - size.height : rect.bottom + gap) + "px";

    const capture = { capture: true, signal: events.signal };
    document.addEventListener("click", event => {
      if (!menu.contains(event.target) && !trigger.contains(event.target)) close();
    }, capture);
    window.addEventListener("scroll", event => {
      if (!menu.contains(event.target)) close();
    }, capture);
    window.addEventListener("resize", close, { signal: events.signal });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      close();
      if (trigger.isConnected) trigger.focus();
    }, capture);
    for (let ancestor = trigger.parentNode; ancestor; ancestor = ancestor.parentNode) {
      observer.observe(ancestor, { childList: true });
    }
    menu.firstElementChild?.focus({ preventScroll: true });
  }

  // 统一施工卡片的电话提取和显示，号码只出现在 tel 链接中。
  function appendConstructionContact(target, site) {
    const phonePattern = /(?:1[3-9](?:[ -]*\d){9}|0(?:[ -]*\d){9,11})(?![ -]*\d)/g;
    const fields = [site.safetyOfficer, site.ownerName, site.contact, site.leader, site.manager, site.contractor, site.unit, site.company, site.note, site.remark, site.content];
    const labeled = fields.filter(Boolean).join(" ").match(/(?:安全员|负责人|联系人)\s*[:：]?\s*([^\s\d:：,，;；()（）]+)/);
    const name = String(site.safetyOfficer || site.ownerName || site.contact || site.leader || site.manager || (labeled && labeled[1]) || parseContractorPhone(site).officer || "")
      .replace(phonePattern, "").replace(/\d+/g, "").replace(/^(?:安全员|负责人|联系人)(?:\s*[:：]\s*|\s+)/, "").replace(/[\s:：()（）]+$/g, "").trim();
    const explicit = [site.safetyPhone, site.safetyOfficerPhone, site.ownerPhone, site.contactPhone, site.phone, site.leaderPhone]
      .map(value => String(value || "").replace(/[\s-]/g, ""))
      .find(value => /^(?:1[3-9]\d{9}|0\d{9,11})$/.test(value));
    const match = fields.filter(Boolean).join("，").match(phonePattern);
    const number = explicit || (match ? match[0].replace(/[\s-]/g, "") : "");
    if (!name && !number) return;
    const contact = document.createElement("span");
    contact.className = "construction-contact";
    if (name) contact.appendChild(document.createTextNode(name));
    if (number) {
      const link = document.createElement("a");
      link.className = "construction-phone";
      link.href = "tel:" + number;
      link.setAttribute("aria-label", "拨打联系人电话");
      const icon = document.createElement("span");
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "☎";
      link.appendChild(icon);
      contact.appendChild(link);
    }
    target.appendChild(contact);
  }

  function appendConstructionLanePills(target, site, parsed) {
    const raw = String(site.lanes || "").trim();
    if (!raw) return;
    const engine = App.ConstructionRiskEngine;
    const legacyDiagram = /^①超(?:\s+[234])+(?:\s*(?:应急车道|应急))?$/;
    const laneText = legacyDiagram.test(raw) ? raw.replace(/^①超/, "第一车道").replace(/\s+([234])/g, "、第$1车道") : raw;
    const lanes = laneText === raw ? (parsed || engine?.parseLaneOccupancy?.(raw)) : engine?.parseLaneOccupancy?.(laneText);
    const labels = [];
    if (lanes && lanes.closure) labels.push((raw.match(/半幅封闭|全幅封闭|全封闭|导改/) || ["封闭"])[0]);
    if (lanes) {
      lanes.occupied.forEach(n => labels.push("第" + ("一二三四"[n - 1] || n) + "车道"));
      if (lanes.emergency) labels.push("应急车道");
    }
    const high = lanes && (lanes.closure || lanes.multiLane || lanes.occupied.includes(1));
    const tone = high ? "danger" : lanes && lanes.emergency ? "warning" : "neutral";
    for (const label of labels.length ? labels : [laneText]) {
      const pill = App.UI.createBadge(label, tone);
      pill.classList.add("construction-lane-pill", "construction-lane-" + tone);
      target.appendChild(pill);
    }
  }

  function createConstructionAction(label, onClick, variant = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "construction-action" + (variant ? " " + variant : "");
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function isConstructionCheckedThisShift(site) {
    const ctx = getShiftCtx();
    return site.lastCheckResult === "正常" && site.lastCheckShiftDate === ctx.date && site.lastCheckShiftKey === ctx.shiftKey;
  }

  /**
   * 两页共用的施工卡片操作栏。巡查入口可提供时间线定位和原有管理项。
   */
  function appendConstructionActionButtons(targetEl, site, options) {
    const state = getConstructionState(site);
    if (state === "no-entry" || state === "withdrawn") return;
    targetEl.classList.add("construction-actions");
    if (state === "pending") {
      const onDone = options?.onDone || App.renderCurrentTab || rerenderActiveHost;
      targetEl.append(
        createConstructionAction("已进场", () => {
          if (confirmConstructionEntry(site)) onDone();
        }, "is-primary"),
        createConstructionAction("不进场", () => openNoEntryModal(site, onDone))
      );
      return;
    }
    const exitStatus = getExitStatus(site);
    const checked = isConstructionCheckedThisShift(site);
    const actions = [
      ["重选进场/不进场", () => {
        Object.assign(site, { entryStatus: "未进场", stage: "待进场", exitStatus: "", status: "未进场", manualEnteredAt: 0, updatedAt: Date.now() });
        if (App.commitData()) options?.onDone?.();
      }],
      ["布设中", () => {
        Object.assign(site, { stage: "布设中", status: "在施", exitStatus: "未撤场", updatedAt: Date.now() });
        if (!App.commitData()) return;
        options?.onDone?.();
        promptCopyStageGroupMsg(site, "布设中");
      }],
      ["切换状态：在施", () => {
        site.stage = "检查";
        site.status = "在施";
        setConstructionExitStatus(site, "未撤场");
        options?.onDone?.();
      }]
    ].filter(([label]) => {
      if (label === "切换状态：在施" && site.status === "在施" && exitStatus !== "正在撤场" && site.stage !== "布设中") {
        return false;
      }
      return true;
    });
    if (exitStatus !== "正在撤场") {
      actions.push(["标记为「正在撤场」", () => {
        site.stage = "撤场中";
        setConstructionExitStatus(site, "正在撤场");
        options?.onDone?.();
      }]);
    }
    actions.push(["标记为「已撤场」（归档）", () => openWithdrawConfirmDialog(site, options?.onDone)]);
    if (site.isLongTerm || /长期/.test(String(site.termType || ""))) {
      actions.push(["长期施工 · 转场", () => openRelocateConstructionModal(site)]);
    }
    if (options?.moreActions) actions.push(...options.moreActions);

    const more = createConstructionAction("更多 ▾", () => toggleConstructionMenu(more, actions), "construction-more-trigger");
    more.setAttribute("aria-expanded", "false");
    targetEl.append(
      createConstructionAction(checked ? "已查 ✓" : "检查", () => markConstructionNormal(site, options), checked ? "is-checked" : "is-primary"),
      createConstructionAction("整改", () => openConstructionRectifyModal(site), "is-danger"),
      createConstructionAction("导表", () => App.Modules["construction-photo-docx"]?.openModal()),
      createConstructionAction("发群", () => {
        if (exitStatus === "正在撤场") promptCopyStageGroupMsg(site, "正在撤场");
        else if (site.stage === "布设中") promptCopyStageGroupMsg(site, "布设中");
        else openConstructionCheckGroupMsgModal(site);
      }),
      more
    );
  }

  /**
   * 渲染「施工检查」子视图。
   * @param {HTMLElement} wrap - 挂载容器
   * @returns {void}
   */
  function renderConstructionView(wrap) {
    // 兼容旧分栏选中值，只在内存中回到默认分栏。
    if (siteFilter !== "ended") siteFilter = "active";
    const project = App.ProjectConfig;
    const scope = project?.getScopeFilter?.();
    const sites = getConstructionSites();
    const rawAllSites = (App.PiiGuard?.filterVisibleRecords(sites) || sites).filter(function (site) {
      return site && !site.deleted && (!scope || !project.matchesScope ||
        project.matchesScope(site, scope, { includeAllSquads: !onlyMySquad }));
    });
    const nonLaneSites = rawAllSites.filter(function (s) { return isNonLaneWork(s); });
    const laneOnlySites = rawAllSites.filter(function (s) { return !isNonLaneWork(s); });
    const allSites = onlyMySquad
      ? laneOnlySites.filter(function (s) { return isStakeInJurisdiction(s.stake); })
      : laneOnlySites;
    const ctx = getShiftCtx();

    const endedCount = allSites.filter(isConstructionArchived).length;
    const activeCount = allSites.length - endedCount;
    const showArchived = siteFilter === "ended";
    const sitesInTab = allSites.filter(function (site) { return isConstructionArchived(site) === showArchived; });

    // 顶部操作与筛选卡片（对齐「当班巡查」克制层次：1 紧凑操作与汇总行 → 2 暗底分段 Tab 条 → 3 排序与轻量开关栏）
    const ctrlCard = document.createElement("section");
    ctrlCard.className = "card pc-ctrl-card";

    // 第 1 层：紧凑操作按钮 + 轻量单行汇总条
    const topBtnRow = document.createElement("div");
    topBtnRow.className = "pc-top-action-row";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary pc-top-btn";
    addBtn.textContent = "+ 登记施工点";
    addBtn.addEventListener("click", function () {
      openConstructionModal(null, null);
    });

    const pasteBtn = document.createElement("button");
    pasteBtn.type = "button";
    pasteBtn.className = "btn btn-sm btn-outline pc-top-btn";
    pasteBtn.textContent = "粘贴施工报备计划";
    pasteBtn.addEventListener("click", openPasteConstructionModal);

    const excelFileInput = document.createElement("input");
    excelFileInput.type = "file";
    excelFileInput.accept = ".xlsx,.xls,.csv";
    excelFileInput.style.display = "none";
    excelFileInput.addEventListener("change", function () {
      const f = excelFileInput.files && excelFileInput.files[0];
      excelFileInput.value = "";
      if (!f) return;
      if (App.ConstructionExcelImport && typeof App.ConstructionExcelImport.openExcelImportModal === "function") {
        App.ConstructionExcelImport.openExcelImportModal(f, {
          onImported: function () {
            if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
          }
        });
      } else {
        App.UI.showToast("Excel 导入模块未就绪", "warning");
      }
    });

    const excelBtn = document.createElement("button");
    excelBtn.type = "button";
    excelBtn.className = "btn btn-sm btn-outline pc-top-btn";
    excelBtn.textContent = "上传 Excel";
    excelBtn.addEventListener("click", function () {
      excelFileInput.click();
    });

    const histBtn = document.createElement("button");
    histBtn.type = "button";
    histBtn.className = "btn btn-sm btn-ghost-subtle pc-top-btn";
    histBtn.textContent = "导入记录";
    histBtn.addEventListener("click", function () {
      if (App.ConstructionExcelImport && typeof App.ConstructionExcelImport.openImportHistoryModal === "function") {
        App.ConstructionExcelImport.openImportHistoryModal({
          onRolledBack: function () {
            if (typeof App.renderCurrentTab === "function") App.renderCurrentTab();
          }
        });
      }
    });

    topBtnRow.style.flexWrap = "wrap";
    topBtnRow.appendChild(addBtn);
    topBtnRow.appendChild(pasteBtn);
    topBtnRow.appendChild(excelBtn);
    topBtnRow.appendChild(histBtn);
    topBtnRow.appendChild(excelFileInput);
    ctrlCard.appendChild(topBtnRow);

    const summaryRow = document.createElement("div");
    summaryRow.className = "pc-summary-bar";

    const summaryBtn = document.createElement("button");
    summaryBtn.type = "button";
    summaryBtn.className = "pc-summary-main";
    const todaySum = computeDailyConstructionSummary(ctx.date);
    const sumLeftTxt = document.createElement("span");
    sumLeftTxt.textContent =
      "施工汇总 · 已查 " + todaySum.checkedSitesCount + " / 未进场 " + todaySum.notEnteredCount;
    const sumRightTxt = document.createElement("span");
    sumRightTxt.className = "pc-summary-more";
    sumRightTxt.textContent = "月度 ›";
    summaryBtn.appendChild(sumLeftTxt);
    summaryBtn.appendChild(sumRightTxt);
    summaryBtn.addEventListener("click", openConstructionSummaryModal);

    const copySumBtn = document.createElement("button");
    copySumBtn.type = "button";
    copySumBtn.className = "btn btn-sm btn-secondary pc-copy-sum-btn";
    copySumBtn.textContent = "复制汇总";
    copySumBtn.addEventListener("click", function () {
      if (sitesInTab.length === 0) {
        App.UI.showToast("当前筛选下暂无施工点可复制", "warning");
        return;
      }
      const fLabel = showArchived ? "已撤场" : "待查";
      App.Utils.copyText(formatFilteredConstructionSummary(sitesInTab, fLabel)).then(function (ok) {
        App.UI.showToast(ok ? "已复制 " + sitesInTab.length + " 处施工汇总" : "复制失败", ok ? "success" : "error");
      });
    });

    summaryRow.appendChild(summaryBtn);
    summaryRow.appendChild(copySumBtn);
    ctrlCard.appendChild(summaryRow);

    // 第 2 层：复用「当班巡查」同款暗底圆角分段 Tab 条（comp-mode-switch）
    const statusSwitch = document.createElement("div");
    statusSwitch.className = "comp-mode-switch pc-status-switch";
    [
      { key: "active", label: "待查 (" + activeCount + ")" },
      { key: "ended", label: "已撤场 (" + endedCount + ")" }
    ].forEach(function (f) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "comp-mode-btn" + (siteFilter === f.key ? " is-active" : "");
      btn.setAttribute("aria-pressed", String(siteFilter === f.key));
      btn.textContent = f.label;
      btn.addEventListener("click", function () {
        siteFilter = f.key;
        rerenderActiveHost();
      });
      statusSwitch.appendChild(btn);
    });
    ctrlCard.appendChild(statusSwitch);

    // 第 3 层：低对比度排序分段 + 轻量状态开关
    const subCtrlRow = document.createElement("div");
    subCtrlRow.className = "pc-sub-ctrl-row";

    const sortGroup = document.createElement("div");
    sortGroup.className = "pc-sort-group";
    [
      { key: "stake_asc", label: "按桩号 ↑" },
      { key: "stake_desc", label: "按桩号 ↓" },
      { key: "updated", label: "按最新" }
    ].forEach(function (s) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pc-mini-pill" + (siteSort === s.key ? " is-selected" : "");
      btn.textContent = s.label;
      btn.addEventListener("click", function () {
        siteSort = s.key;
        rerenderActiveHost();
      });
      sortGroup.appendChild(btn);
    });
    subCtrlRow.appendChild(sortGroup);

    const toggleGroup = document.createElement("div");
    toggleGroup.className = "pc-toggle-group";

    const squadToggleBtn = document.createElement("button");
    squadToggleBtn.type = "button";
    squadToggleBtn.className = "pc-toggle-pill" + (onlyMySquad ? " is-on" : "");
    squadToggleBtn.setAttribute("aria-pressed", onlyMySquad ? "true" : "false");
    const squadDot = document.createElement("span");
    squadDot.className = "pc-toggle-dot";
    const squadTxt = document.createElement("span");
    squadTxt.textContent = "仅看本中队";
    squadToggleBtn.appendChild(squadDot);
    squadToggleBtn.appendChild(squadTxt);
    squadToggleBtn.addEventListener("click", function () {
      onlyMySquad = !onlyMySquad;
      rerenderActiveHost();
    });
    toggleGroup.appendChild(squadToggleBtn);

    subCtrlRow.appendChild(toggleGroup);
    ctrlCard.appendChild(subCtrlRow);

    // 第 4 层：方向筛选（全部 / 往广州 / 往广西）+ 桩号/单位关键词搜索
    const filterRow = document.createElement("div");
    filterRow.className = "pc-filter-row";
    const dirSeg = document.createElement("div");
    dirSeg.className = "pc-sort-group";
    [
      { key: "all", label: "全部" },
      { key: "up", label: "往广州" },
      { key: "down", label: "往广西" }
    ].forEach(function (d) {
      const db = document.createElement("button");
      db.type = "button";
      db.className = "pc-mini-pill" + (siteDirFilter === d.key ? " is-selected" : "");
      db.textContent = d.label;
      db.addEventListener("click", function () {
        siteDirFilter = d.key;
        rerenderActiveHost();
      });
      dirSeg.appendChild(db);
    });
    const kwInput = document.createElement("input");
    kwInput.type = "search";
    kwInput.className = "form-control pc-search-input";
    kwInput.placeholder = "搜桩号 / 施工单位 / 内容…";
    kwInput.setAttribute("aria-label", "搜索施工桩号或单位");
    kwInput.value = siteKeyword;
    kwInput.addEventListener("input", function () {
      siteKeyword = kwInput.value || "";
      const pos = kwInput.selectionStart;
      rerenderActiveHost();
      const refreshed = wrap.querySelector(".pc-search-input");
      if (refreshed && typeof refreshed.focus === "function") {
        refreshed.focus();
        try { if (typeof pos === "number") refreshed.setSelectionRange(pos, pos); } catch (_) {}
      }
    });
    filterRow.appendChild(dirSeg);
    filterRow.appendChild(kwInput);
    ctrlCard.appendChild(filterRow);
    wrap.appendChild(ctrlCard);

    const kwNorm = siteKeyword.trim().toLowerCase();
    let filtered = sitesInTab
      .filter(function (s) {
        if (siteDirFilter !== "all") {
          const dirTxt = normalizeDirection(s.direction);
          if (siteDirFilter === "up" && !/广州|双向/.test(dirTxt)) return false;
          if (siteDirFilter === "down" && !/广西|双向/.test(dirTxt)) return false;
        }
        if (kwNorm) {
          const hay = [s.stake, s.title, s.content, s.unit, s.company, s.contractor, s.safetyOfficer].filter(Boolean).join(" ").toLowerCase();
          if (hay.indexOf(kwNorm) === -1) return false;
        }
        return true;
      });
    const sortByStake = siteSort === "stake_asc" || siteSort === "stake_desc";
    const sortStakes = sortByStake ? new Map(filtered.map(function (site) { return [site, parseStakeNum(site)]; })) : null;
    filtered.sort(function (a, b) {
        if (sortStakes) {
          const sa = sortStakes.get(a);
          const sb = sortStakes.get(b);
          if (sa !== null && sb === null) return -1;
          if (sa === null && sb !== null) return 1;
          if (sa !== null && sb !== null && sa !== sb) {
            return siteSort === "stake_asc" ? sa - sb : sb - sa;
          }
        }
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });

    // 复用 App.ConstructionRiskEngine 计算本页批量风险、冲突与「出发前速览」统计
    const batchRisk = (App.ConstructionRiskEngine && typeof App.ConstructionRiskEngine.analyzeConstructionBatch === "function")
      ? App.ConstructionRiskEngine.analyzeConstructionBatch(filtered, { nowMs: Date.now() })
      : null;

    if (!showArchived) {
      const ctxCap = getShiftCtx();
      const actionLogsCap = getConstructionActionLogs();
      function matchQuickCap(site, capKey) {
        const an = (batchRisk && batchRisk.analysesById && batchRisk.analysesById[site.id]) || null;
        if (capKey === "p1") return Boolean(an && an.riskLevel === "P1");
        if (capKey === "high_lane") {
          return Boolean(an && an.lanes && (an.lanes.closure || an.lanes.multiLane || (an.lanes.occupied && an.lanes.occupied.indexOf(1) !== -1)));
        }
        if (capKey === "overnight") return Boolean((an && an.time && an.time.isOvernight) || site.isLongTerm || /长期/.test(String(site.termType || "")));
        if (capKey === "special") return Boolean(an && Array.isArray(an.features) && an.features.length > 0);
        if (capKey === "morning") return Boolean(computeShiftOverlapInfo(site.schedule).hasMorning);
        if (capKey === "record_high") {
          const counted = actionLogsCap.some(function (l) {
            return l && l.siteId === site.id && l.shiftId === (ctxCap.date + "_" + ctxCap.shiftKey) && !l.revoked && l.isCounted;
          });
          return !counted && Boolean((an && an.riskLevel === "P1") || (an && an.time && an.time.isOvernight));
        }
        return true;
      }

      const capDefs = [
        { key: "p1", label: "高危 P1" },
        { key: "high_lane", label: "①超车道 / 多车道" },
        { key: "overnight", label: "长期·过夜" },
        { key: "special", label: "隧道 / 桥梁 / 互通" },
        { key: "morning", label: "早班时段" },
        { key: "record_high", label: "仅记录·高危" }
      ];
      const capBar = document.createElement("div");
      capBar.className = "pc-quick-cap-bar";
      capDefs.forEach(function (cd) {
        const cnt = filtered.filter(function (s) { return matchQuickCap(s, cd.key); }).length;
        if (cd.key === "special" && cnt === 0) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pc-quick-cap-btn" + (quickCapsuleFilter === cd.key ? " is-active" : "") + (cnt === 0 ? " is-zero" : "");
        btn.textContent = cd.label + " " + cnt;
        btn.addEventListener("click", function () {
          quickCapsuleFilter = quickCapsuleFilter === cd.key ? "" : cd.key;
          rerenderActiveHost();
        });
        capBar.appendChild(btn);
      });
      wrap.appendChild(capBar);

      if (quickCapsuleFilter) {
        filtered = filtered.filter(function (s) { return matchQuickCap(s, quickCapsuleFilter); });
      }
    }

    if (filtered.length === 0) {
      wrap.appendChild(
        App.UI.createEmptyState(
          showArchived ? "暂无已归档施工记录" : "当前暂无待查施工点",
          "中班审核计划或巡查出车前，可点击上方「粘贴施工报备计划」或「+ 登记施工点」，巡查途中沿线核查。"
        )
      );
    } else {
      filtered.forEach(function (site) {
      const state = getConstructionState(site);
      const isPendingEntry = state === "pending";
      const isPendingRect = state === "rectify";
      const isEnded = showArchived;
      const showCheckDetails = !isPendingEntry && state !== "no-entry";
      const checkedThisShift = showCheckDetails && site.lastCheckShiftDate === ctx.date && site.lastCheckShiftKey === ctx.shiftKey;
      const creMod = App.ConstructionRiskEngine;
      const an = (batchRisk && batchRisk.analysesById && batchRisk.analysesById[site.id]) || null;
      const rLevel = (an && an.riskLevel) || "P4";
      const shiftInfo = computeShiftOverlapInfo(site.schedule);
      const cp = parseContractorPhone(site);
      const rectCount30 = cp.unit ? countContractorRecentRectifies(allSites, cp.unit, 30) : 0;
      const csrCard = showCheckDetails && App.ConstructionStatRules;
      let isSiteCounted = false;
      if (csrCard) {
        const ctxBadge = getShiftCtx();
        isSiteCounted = getConstructionActionLogs().some(function (l) {
          return l && l.siteId === site.id && l.shiftId === (ctxBadge.date + "_" + ctxBadge.shiftKey) && !l.revoked && l.isCounted;
        });
      }
      const isHighRiskOnlyRecord = !isSiteCounted && (rLevel === "P1" || (an && an.time && an.time.isOvernight));
      const siteConflicts = (batchRisk && Array.isArray(batchRisk.conflicts))
        ? batchRisk.conflicts.filter(function (c) { return c.idA === site.id || c.idB === site.id; })
        : [];

      const card = document.createElement("article");
      card.className = "card pc-site-card pc-risk-" + rLevel.toLowerCase() + (isPendingRect ? " patrol-rectify-card" : "");

      // 第 1 行：风险等级胶囊 + 加粗标题 + 右侧动态时间状态胶囊
      const head = document.createElement("div");
      head.className = "card-header pc-site-head";

      const titleWrap = document.createElement("div");
      titleWrap.className = "pc-site-title-wrap";
      const rLbl = rLevel === "P1" ? "高危 P1" : (rLevel === "P2" ? "中高 P2" : (rLevel === "P3" ? "关注 P3" : "常规 P4"));
      const rTone = rLevel === "P1" ? "danger" : (rLevel === "P2" || rLevel === "P3" ? "warning" : "neutral");
      const rBadge = App.UI.createBadge(rLbl, rTone);
      rBadge.classList.add("pc-cap-pill", "pc-cap-risk");
      rBadge.style.cursor = "pointer";
      rBadge.title = "点击查看命中规则明细";
      rBadge.addEventListener("click", function () {
        const detail = an && Array.isArray(an.scoreBreakdown) && an.scoreBreakdown.length > 0
          ? an.scoreBreakdown.map(function (b) { return b.label + "(+" + b.pts + ")"; }).join(" · ")
          : "未命中高危因子";
        const warns = an && Array.isArray(an.warnings) && an.warnings.length > 0 ? (" ｜ 预警：" + an.warnings.join("；")) : "";
        App.UI.showToast("风险规则：" + detail + warns, rLevel === "P1" ? "warning" : "info");
      });
      titleWrap.appendChild(rBadge);

      const titleEl = document.createElement("h3");
      titleEl.className = "card-title pc-site-title";
      titleEl.textContent = site.title || "涉路施工作业";
      titleWrap.appendChild(titleEl);
      head.appendChild(titleWrap);

      const mainStatus = getDisplayStatusBadge(site);
      const statusBadge = App.UI.createBadge(mainStatus.label, mainStatus.tone === "info" ? "primary" : mainStatus.tone);
      statusBadge.classList.add("pc-cap-pill");
      statusBadge.style.flexShrink = "0";
      head.appendChild(statusBadge);
      card.appendChild(head);

      // 第 2 行：空间与车道核心胶囊（起止桩号 / 长度或反向 / 方向 / 占用车道 / 道路特征）
      const row2 = document.createElement("div");
      row2.className = "pc-cap-row";
      if (site.stake) {
        const sBadge = App.UI.createBadge(site.stake, "primary");
        sBadge.classList.add("pc-cap-pill", "route-stake-pill");
        row2.appendChild(sBadge);
      }
      if (an && an.stake && an.stake.isReversed) {
        const revB = App.UI.createBadge("桩号反向", "danger");
        revB.classList.add("pc-cap-pill");
        row2.appendChild(revB);
      } else if (an && an.stake && an.stake.lengthKm > 0) {
        const lenB = App.UI.createBadge(an.stake.lengthKm + "km", "primary");
        lenB.classList.add("pc-cap-pill", "pc-cap-soft");
        row2.appendChild(lenB);
      }
      const dirB = App.UI.createBadge(normalizeDirection(site.direction), "neutral");
      dirB.classList.add("pc-cap-pill");
      row2.appendChild(dirB);
      appendConstructionLanePills(row2, site, an && an.lanes);
      if (an && Array.isArray(an.features)) {
        const seenFeat = {};
        an.features.forEach(function (ft) {
          if (!ft || !ft.kind || seenFeat[ft.kind]) return;
          seenFeat[ft.kind] = true;
          const lbl = ft.kind === "tunnel" ? "隧道" : (ft.kind === "bridge" ? "桥梁" : (ft.kind === "interchange" ? "互通" : (ft.label || "")));
          if (!lbl) return;
          const fb = App.UI.createBadge(lbl, ft.kind === "tunnel" ? "danger" : "warning");
          fb.classList.add("pc-cap-pill");
          row2.appendChild(fb);
        });
      }
      card.appendChild(row2);

      // 第 3 行：时段、时长、班次归属、周期、合规与冲突胶囊
      const row3 = document.createElement("div");
      row3.className = "pc-cap-row";
      if (site.schedule) {
        const cleanSched = String(site.schedule).replace(/[—–]/g, "-");
        const tB = App.UI.createBadge(cleanSched, "neutral");
        tB.classList.add("pc-cap-pill", "pc-cap-soft");
        row3.appendChild(tB);
      }
      if (shiftInfo.durationText) {
        const durB = App.UI.createBadge(shiftInfo.durationText, "primary");
        durB.classList.add("pc-cap-pill", "pc-cap-soft");
        row3.appendChild(durB);
      }
      if (shiftInfo.label) {
        const shB = App.UI.createBadge(shiftInfo.label, shiftInfo.hasMorning ? "primary" : "neutral");
        shB.classList.add("pc-cap-pill");
        row3.appendChild(shB);
      }
      const cycText = (an && an.cycleLabel) || ((site.isLongTerm || /长期/.test(String(site.termType || ""))) ? "长期·过夜" : (/临时/.test(String(site.termType || "")) ? "临时/抢修" : "日间"));
      const cycTone = /过夜|长期/.test(cycText) ? "warning" : (/临时|抢修/.test(cycText) ? "primary" : "neutral");
      const cycB = App.UI.createBadge(cycText, cycTone);
      cycB.classList.add("pc-cap-pill");
      row3.appendChild(cycB);
      if (checkedThisShift) {
        const chkB = App.UI.createBadge("本班已查 · " + (site.lastCheckResult || "正常"), site.lastCheckResult === "发现问题" ? "warning" : "success");
        chkB.classList.add("pc-cap-pill");
        row3.appendChild(chkB);
      }
      if (csrCard) {
        const stB = App.UI.createBadge(
          isSiteCounted ? "已计入统计" : (isHighRiskOnlyRecord ? "⚠ 仅记录·待核报备" : "仅记录"),
          isSiteCounted ? "success" : (isHighRiskOnlyRecord ? "warning" : "neutral")
        );
        stB.classList.add("pc-cap-pill");
        row3.appendChild(stB);
      }
      if (siteConflicts.length > 0) {
        const cfB = App.UI.createBadge("冲突(" + siteConflicts.length + ")", "danger");
        cfB.classList.add("pc-cap-pill");
        cfB.style.cursor = "pointer";
        cfB.addEventListener("click", function () {
          const msg = siteConflicts.map(function (c) {
            return c.type === "overlap" ? ("与 " + (c.idA === site.id ? c.stakeB : c.stakeA) + " 重叠 " + c.overlapKm + "km") : ("与 " + (c.idA === site.id ? c.stakeB : c.stakeA) + " 净距 " + c.gapM + "m");
          }).join("；");
          App.UI.showToast("时空冲突：" + msg, "warning");
        });
        row3.appendChild(cfB);
      }
      const sitePdfs = getSiteRectifyPdfs(site);
      if (!isPendingEntry && sitePdfs.length > 0) {
        const archBadge = App.UI.createBadge("已归档 " + sitePdfs.length + " 份", "primary");
        archBadge.classList.add("pc-cap-pill", "scan-archive-badge");
        archBadge.title = "点击展开/收起已归档的整改通知书 PDF";
        archBadge.addEventListener("click", function () {
          if (expandedArchiveSiteIds.has(site.id)) expandedArchiveSiteIds.delete(site.id);
          else expandedArchiveSiteIds.add(site.id);
          rerenderActiveHost();
        });
        row3.appendChild(archBadge);
      }
      card.appendChild(row3);

      // 第 4 行：施工单位与安全员一键拨号胶囊 + 近 30 天整改次数
      const row4 = document.createElement("div");
      row4.className = "pc-cap-row";
      appendConstructionContact(row4, site);
      if (rectCount30 > 0) {
        const rcB = App.UI.createBadge("近30天整改 " + rectCount30 + "次", "warning");
        rcB.classList.add("pc-cap-pill");
        row4.appendChild(rcB);
      }
      if (showCheckDetails && site.lastCheckedAt) {
        const timeEl = document.createElement("span");
        timeEl.className = "text-muted pc-site-time";
        timeEl.style.marginLeft = "auto";
        timeEl.textContent = "最近检查 " + formatConstructionCheckTime(site.lastCheckedAt);
        row4.appendChild(timeEl);
      }
      card.appendChild(row4);

      if (isPendingEntry) {
        const actions = document.createElement("div");
        actions.className = "card-actions pc-site-actions";
        appendConstructionActionButtons(actions, site, { onDone: rerenderActiveHost });
        card.appendChild(actions);
        wrap.appendChild(card);
        return;
      }

      // 展示问题整改记录
      const rectLogs = Array.isArray(site.rectifyLogs) ? site.rectifyLogs : [];
      if (rectLogs.length > 0) {
        const rectWrap = document.createElement("div");
        rectWrap.className = "patrol-rectify-list";
        rectLogs.forEach(function (r) {
          const box = document.createElement("div");
          box.className = "patrol-rectify-box" + (r.resolved ? " is-resolved" : "");

          const rTop = document.createElement("div");
          rTop.className = "patrol-rectify-head";
          const rTitle = document.createElement("strong");
          const rTypePrefix = r.rectifyType === "停工整改" ? "[停工整改] " : "";
          rTitle.textContent = (r.resolved ? "[已整改] " : "[待整改] ") + rTypePrefix + r.problem;
          rTop.appendChild(rTitle);

          if (!r.resolved && state !== "no-entry") {
            const resolveBtn = document.createElement("button");
            resolveBtn.type = "button";
            resolveBtn.className = "btn btn-sm btn-primary";
            resolveBtn.textContent = "已整改完成";
            resolveBtn.addEventListener("click", function () {
              r.resolved = true;
              r.resolvedAt = shortNow();
              const anyLeft = site.rectifyLogs.some(function (x) {
                return x && !x.resolved;
              });
              if (!anyLeft && site.status === "待整改") {
                site.status = "在施";
              }
              site.updatedAt = Date.now();
              if (!App.commitData()) return;
              App.UI.showToast("已标记该施工问题整改完成", "success");
            });
            rTop.appendChild(resolveBtn);
          }
          box.appendChild(rTop);

          const subMeta = [
            r.time ? "记录时间：" + r.time : "",
            r.action ? "要求/处置：" + r.action : "",
            r.resolved && r.resolvedAt ? "销项：" + r.resolvedAt : ""
          ].filter(Boolean);
          if (subMeta.length > 0) {
            const mDiv = document.createElement("div");
            mDiv.className = "text-muted";
            mDiv.style.marginTop = "4px";
            mDiv.textContent = subMeta.join(" ｜ ");
            box.appendChild(mDiv);
          }

          const strip = App.UI.createImageStrip({ imageIds: r.imageIds });
          if (strip) {
            box.appendChild(strip);
          }
          rectWrap.appendChild(box);
        });
        card.appendChild(rectWrap);
      }

      // 展示已归档的整改通知书 PDF 列表（点击「已归档 N 份」角标展开/收起）
      if (sitePdfs.length > 0 && expandedArchiveSiteIds.has(site.id)) {
        const pdfWrap = document.createElement("div");
        pdfWrap.className = "scan-archive-list";
        sitePdfs.forEach(function (pm) {
          const row = document.createElement("div");
          row.className = "scan-archive-item";

          const info = document.createElement("div");
          const fn = document.createElement("strong");
          fn.style.fontSize = "13px";
          fn.textContent = pm.fileName || "整改通知书.pdf";
          const metaSub = document.createElement("div");
          metaSub.className = "text-muted";
          metaSub.textContent =
            (pm.imported ? "已导入 PDF" : (pm.pageCount || 1) + " 页") +
            " · " +
            (App.FileStore ? App.FileStore.formatBytes(pm.size) : "") +
            (pm.createdAt ? " · " + pm.createdAt : "");
          info.appendChild(fn);
          info.appendChild(metaSub);

          const ops = document.createElement("div");
          ops.className = "badge-row";

          const viewPdfBtn = document.createElement("button");
          viewPdfBtn.type = "button";
          viewPdfBtn.className = "btn btn-sm btn-primary";
          viewPdfBtn.textContent = "预览/下载";
          viewPdfBtn.addEventListener("click", function () {
            previewOrDownloadRectifyPdf(pm);
          });

          const delPdfBtn = document.createElement("button");
          delPdfBtn.type = "button";
          delPdfBtn.className = "btn btn-sm btn-danger-outline";
          delPdfBtn.textContent = "删除";
          delPdfBtn.addEventListener("click", function () {
            App.UI.confirmDialog("删除归档 PDF", "确认删除「" + (pm.fileName || "整改通知书.pdf") + "」吗？", {
              confirmText: "删除",
              danger: true
            }).then(function (ok) {
              if (!ok) return;
              const previousPdfs = getSiteRectifyPdfs(site);
              const previousUpdatedAt = site.updatedAt;
              site.rectifyPdfs = previousPdfs.filter(function (x) {
                return x.id !== pm.id;
              });
              site.updatedAt = Date.now();
              if (!App.commitData()) {
                site.rectifyPdfs = previousPdfs;
                site.updatedAt = previousUpdatedAt;
                return;
              }
              if (App.FileStore && pm.fileId) App.FileStore.deleteFile(pm.fileId);
              App.UI.showToast("已删除该份整改通知书 PDF", "info");
            });
          });

          ops.appendChild(viewPdfBtn);
          ops.appendChild(delPdfBtn);
          row.appendChild(info);
          row.appendChild(ops);
          pdfWrap.appendChild(row);
        });
        card.appendChild(pdfWrap);
      }

      const actions = document.createElement("div");
      actions.className = "card-actions pc-site-actions";

      const leftOps = document.createElement("div");
      leftOps.className = "pc-actions-left";

      if (!isEnded) {
        appendConstructionActionButtons(leftOps, site);
      } else {
        const reopenBtn = document.createElement("button");
        reopenBtn.type = "button";
        reopenBtn.className = "btn btn-sm btn-secondary";
        reopenBtn.textContent = state === "no-entry" ? "恢复待进场" : "恢复在施";
        reopenBtn.addEventListener("click", function () {
          if (state === "no-entry") {
            Object.assign(site, { status: "未进场", entryStatus: "未进场", stage: "待进场", noEntryReason: "", manualEnteredAt: 0 });
          } else {
            Object.assign(site, { status: "在施", entryStatus: "已进场", stage: "", manualEnteredAt: Date.now() });
          }
          site.exitStatus = "未撤场";
          site.updatedAt = Date.now();
          if (!App.commitData({ skipRender: true })) return;
          rerenderActiveHost();
          App.UI.showToast(state === "no-entry" ? "已恢复为待进场" : "已恢复为在施未撤场状态", "info");
        });
        leftOps.appendChild(reopenBtn);
      }
      actions.appendChild(leftOps);

      // 只有存在问题整改记录（待整改 / 有整改历史 / 已有归档PDF）时，才显示整改通知书归档按钮
      const hasRectifyRecord = state !== "no-entry" && (rectLogs.length > 0 || isPendingRect || sitePdfs.length > 0);
      let scanPdfBtn = null;
      let importPdfBtn = null;
      if (hasRectifyRecord) {
        scanPdfBtn = document.createElement("button");
        scanPdfBtn.type = "button";
        scanPdfBtn.className = "btn btn-sm btn-secondary";
        scanPdfBtn.textContent = "扫描整改通知书";
        scanPdfBtn.addEventListener("click", function () {
          openScanRectifyPdfModal(site);
        });

        importPdfBtn = document.createElement("button");
        importPdfBtn.type = "button";
        importPdfBtn.className = "btn btn-sm btn-outline";
        importPdfBtn.textContent = "导入整改通知书 (PDF)";
        importPdfBtn.addEventListener("click", function () {
          triggerImportExistingRectifyPdf(site);
        });
      }

      const rightOps = document.createElement("div");
      rightOps.className = "pc-actions-right";

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-sm btn-ghost-subtle pc-op-subtle";
      copyBtn.textContent = "复制";
      copyBtn.addEventListener("click", function () {
        App.Utils.copyText(formatSingleConstructionText(site)).then(function (ok) {
          App.UI.showToast(ok ? "已复制施工信息" : "复制失败", ok ? "success" : "error");
        });
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-ghost-subtle pc-op-subtle";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", function () {
        openConstructionModal(site, null);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline pc-op-del";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        App.UI.confirmDialog("删除施工点", "确认删除「" + site.stake + " " + site.title + "」记录吗？", {
          confirmText: "删除",
          danger: true
        }).then(function (ok) {
          if (!ok) return;
          if (!deleteConstructionSite(site)) return;
          const imgToDel = [];
          (site.rectifyLogs || []).forEach(function (r) {
            (r.imageIds || []).forEach(function (id) {
              imgToDel.push(id);
            });
          });
          if (App.ImageStore && imgToDel.length > 0) {
            App.ImageStore.deleteImages(imgToDel);
          }
          if (App.FileStore) {
            getSiteRectifyPdfs(site).forEach(function (pm) {
              if (pm.fileId) {
                App.FileStore.deleteFile(pm.fileId);
              }
            });
          }
          App.UI.showToast("已删除施工点", "info");
        });
      });

      if (scanPdfBtn) {
        rightOps.appendChild(scanPdfBtn);
      }
      if (importPdfBtn) {
        rightOps.appendChild(importPdfBtn);
      }
      rightOps.appendChild(copyBtn);
      rightOps.appendChild(editBtn);
      rightOps.appendChild(delBtn);
      actions.appendChild(rightOps);
      card.appendChild(actions);

      // 若存在转场历史，卡片底部显示可折叠的「转场记录 (X)」，按时间倒序展示历次方向与桩号变化
      const relocList = getRelocationHistory(site);
      if (relocList.length > 0) {
        const relocDetails = document.createElement("details");
        relocDetails.className = "audit-more-details";
        relocDetails.style.marginTop = "8px";
        relocDetails.style.paddingTop = "6px";
        relocDetails.style.borderTop = "1px dashed var(--border-color, #e2e8f0)";

        const relocSummary = document.createElement("summary");
        relocSummary.style.cursor = "pointer";
        relocSummary.style.fontSize = "12px";
        relocSummary.style.fontWeight = "600";
        relocSummary.style.color = "var(--primary, #2563eb)";
        relocSummary.textContent = "转场记录 (" + relocList.length + ")";
        relocDetails.appendChild(relocSummary);

        const histWrap = document.createElement("div");
        histWrap.className = "section-stack";
        histWrap.style.gap = "6px";
        histWrap.style.marginTop = "6px";

        relocList.slice().reverse().forEach(function (rh) {
          const row = document.createElement("div");
          row.className = "text-muted";
          row.style.fontSize = "12px";
          row.style.lineHeight = "1.45";
          const routeText =
            (rh.oldDirection || "") +
            " " +
            (rh.oldStake || "未填") +
            " → " +
            (rh.newDirection || "") +
            " " +
            (rh.newStake || "未填");
          const parts = [];
          if (rh.time) parts.push("[" + rh.time + "]");
          parts.push(routeText);
          if (rh.note) parts.push("（" + rh.note + "）");
          row.textContent = parts.join(" ");
          histWrap.appendChild(row);
        });
        relocDetails.appendChild(histWrap);
        card.appendChild(relocDetails);
      }

      wrap.appendChild(card);
    });
    }

    // ==================== 底部默认折叠：「不占道 / 移动作业（备查）」独立区域 ====================
    const nlCard = document.createElement("section");
    nlCard.className = "card";
    nlCard.style.marginTop = "12px";

    const nlHead = document.createElement("div");
    nlHead.className = "card-header";
    nlHead.style.marginBottom = "0";
    nlHead.style.gap = "8px";

    const nlTitleWrap = document.createElement("div");
    const nlTitle = document.createElement("h3");
    nlTitle.className = "card-title";
    nlTitle.textContent = "不占道 / 移动作业（备查）（" + nonLaneSites.length + "）";
    const nlSub = document.createElement("div");
    nlSub.className = "text-muted";
    nlSub.style.fontSize = "12px";
    nlSub.textContent = "不计入在施统计、不进巡查路线、不自动移交下一班";
    nlTitleWrap.appendChild(nlTitle);
    nlTitleWrap.appendChild(nlSub);

    const nlToggleBtn = document.createElement("button");
    nlToggleBtn.type = "button";
    nlToggleBtn.className = "btn btn-sm btn-outline";
    nlToggleBtn.style.flexShrink = "0";
    nlToggleBtn.textContent = nonLaneExpanded ? "收起 ▲" : "展开 ▼";

    nlHead.appendChild(nlTitleWrap);
    nlHead.appendChild(nlToggleBtn);
    nlCard.appendChild(nlHead);

    const nlBody = document.createElement("div");
    nlBody.className = "section-stack";
    nlBody.style.marginTop = "10px";
    nlBody.hidden = !nonLaneExpanded;
    nlBody.style.display = nonLaneExpanded ? "flex" : "none";

    const nlSearch = document.createElement("input");
    nlSearch.type = "search";
    nlSearch.className = "form-control";
    nlSearch.placeholder = "搜索内容、车牌、负责人/安全员姓名、桩号…";
    nlSearch.value = nonLaneKeyword;
    nlBody.appendChild(nlSearch);

    const nlListBox = document.createElement("div");
    nlListBox.className = "section-stack";
    nlBody.appendChild(nlListBox);

    function renderNonLaneList() {
      nlListBox.textContent = "";
      const kw = nonLaneKeyword.trim().toLowerCase();
      const matched = nonLaneSites.filter(function (s) {
        if (!kw) return true;
        const hay = [s.title, s.vehicles, s.siteLead, s.safetyOfficer, s.phone, s.contractor, s.stake, s.workers, s.remark]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.indexOf(kw) !== -1;
      });
      if (matched.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = nonLaneSites.length === 0 ? "暂无不占道/移动作业备查记录。" : "未找到匹配的备查记录。";
        nlListBox.appendChild(empty);
        return;
      }

      matched.forEach(function (s) {
        const c = document.createElement("div");
        c.className = "card";
        c.style.padding = "10px 12px";

        const headLine = document.createElement("div");
        headLine.style.fontWeight = "700";
        headLine.style.fontSize = "14px";
        headLine.textContent = [s.direction, s.stake, s.title].filter(Boolean).join(" · ");
        c.appendChild(headLine);

        if (s.schedule) {
          const sd = document.createElement("div");
          sd.className = "text-muted";
          sd.style.fontSize = "12px";
          sd.style.marginTop = "2px";
          sd.textContent = "时段：" + s.schedule;
          c.appendChild(sd);
        }
        if (s.siteLead) appendConstructionContact(c, { contact: s.siteLead });
        appendConstructionContact(c, s);
        if (s.vehicles) {
          const vEl = document.createElement("div");
          vEl.className = "text-muted";
          vEl.style.fontSize = "12px";
          vEl.textContent = "作业车辆：" + s.vehicles;
          c.appendChild(vEl);
        }
        if (s.workers) {
          const wEl = document.createElement("div");
          wEl.className = "text-muted";
          wEl.style.fontSize = "12px";
          wEl.textContent = "作业人员：" + s.workers;
          c.appendChild(wEl);
        }
        if (s.remark) {
          const rEl = document.createElement("div");
          rEl.style.fontSize = "12px";
          rEl.style.marginTop = "2px";
          rEl.textContent = "备注：" + s.remark;
          c.appendChild(rEl);
        }

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "6px";

        const cpBtn = document.createElement("button");
        cpBtn.type = "button";
        cpBtn.className = "btn btn-sm btn-outline";
        cpBtn.textContent = "复制";
        cpBtn.addEventListener("click", function () {
          App.Utils.copyText(formatSingleConstructionText(s)).then(function (ok) {
            App.UI.showToast(ok ? "已复制备查信息" : "复制失败", ok ? "success" : "error");
          });
        });

        const delNlBtn = document.createElement("button");
        delNlBtn.type = "button";
        delNlBtn.className = "btn btn-sm btn-danger-outline";
        delNlBtn.textContent = "删除";
        delNlBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除备查记录", "确认删除「" + (s.title || "移动作业") + "」吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) return;
            if (!deleteConstructionSite(s)) return;
            App.UI.showToast("已删除备查记录", "info");
          });
        });

        ops.appendChild(cpBtn);
        ops.appendChild(delNlBtn);
        c.appendChild(ops);
        nlListBox.appendChild(c);
      });
    }

    nlSearch.addEventListener("input", function () {
      nonLaneKeyword = nlSearch.value;
      renderNonLaneList();
    });
    nlToggleBtn.addEventListener("click", function () {
      nonLaneExpanded = !nonLaneExpanded;
      nlBody.hidden = !nonLaneExpanded;
      nlBody.style.display = nonLaneExpanded ? "flex" : "none";
      nlToggleBtn.textContent = nonLaneExpanded ? "收起 ▲" : "展开 ▼";
      nlHead.style.marginBottom = nonLaneExpanded ? "4px" : "0";
      if (nonLaneExpanded) {
        renderNonLaneList();
      }
    });
    if (nonLaneExpanded) {
      renderNonLaneList();
    }

    nlCard.appendChild(nlBody);
    wrap.appendChild(nlCard);
  }

  function renderServiceAreaView() { return _psa().renderServiceAreaView ? _psa().renderServiceAreaView.apply(null, arguments) : undefined; }


  /**
   * 汇总全线沿线待查点位（未闭环事件 + 在施施工点 + 建控区待查/整改点）并按桩号排序。
   * @param {{order?: "asc"|"desc", direction?: string, includeNormalCz?: boolean}} [opts] - 排序与筛选参数
   * @returns {Array<object>} 串联后的沿线点位列表
   */
  function collectRouteWaypoints(opts) {
    const cfg = opts || {};
    const order = cfg.order || "asc";
    const dirFilter = cfg.direction || "全部";
    const incNormalCz = Boolean(cfg.includeNormalCz);
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }

    const items = [];

    // 1. 未闭环事件（若已“咨询养护定时间并归档”，未到期前从沿线顺路隐藏，到期后自动恢复并提醒）
    // 同步全局班组筛选状态（本班 / 全部班组）
    const nowTs = Date.now();
    const globalTeamMode = typeof App.getGlobalTeamFilter === "function" ? App.getGlobalTeamFilter() : "ALL";
    const curShiftTeam = typeof App.getCurrentShiftTeam === "function" ? App.getCurrentShiftTeam() : "A班";
    (data.issues || []).forEach(function (iss) {
      if (!iss || iss.status === "已闭环" || iss.status === "已销号") {
        return;
      }
      if (globalTeamMode === "CURRENT" && String(iss.shiftTeam || "").trim() !== curShiftTeam) {
        return;
      }
      let repairDuePassed = false;
      if (iss.archivedInRoute) {
        const dueTs = iss.repairPlanDate ? new Date(iss.repairPlanDate).getTime() : NaN;
        if (!Number.isNaN(dueTs) && nowTs < dueTs) {
          return;
        }
        if (!Number.isNaN(dueTs) && nowTs >= dueTs) {
          repairDuePassed = true;
        } else {
          // 已归档且无截止时间时保持隐藏
          return;
        }
      }
      const combined = [iss.stake, iss.description, iss.note].filter(Boolean).join(" ");
      let dir = "双向";
      if (/下行|往广西|广西方向|怀集方向/.test(combined)) dir = "广西方向";
      else if (/上行|往广州|广州方向|肇庆方向/.test(combined)) dir = "广州方向";
      const stakeNum = parseStakeNum(iss);
      const stakeMatch = combined.match(/[kK]\s*\d+(?:\+\d{1,4})?/);
      items.push({
        kind: "issue",
        kindLabel: repairDuePassed ? "已到修复期限" : "事件跟踪",
        tone: repairDuePassed ? "danger" : iss.status === "待处理" ? "warning" : "primary",
        stakeNum: stakeNum,
        stakeLabel: iss.stake || (stakeMatch ? stakeMatch[0].toUpperCase() : "未标桩号"),
        direction: dir,
        title: iss.description || "",
        sub:
          "状态：" +
          (iss.status || "待处理") +
          (repairDuePassed ? " ｜ 养护约定修复时间已到" : "") +
          (iss.note ? " ｜ " + iss.note : ""),
        raw: iss
      });
    });

    // 2. 在施 / 待整改施工点（排除不占道/移动作业、已标不进场及未来日期计划施工）
    getConstructionSites().forEach(function (site) {
      if (
        !site ||
        site.status === "已结束" ||
        site.entryStatus === "不进场" ||
        isNonLaneWork(site) ||
        (!site.manualEnteredAt && isFutureConstructionSite(site))
      ) {
        return;
      }
      items.push({
        kind: "construction",
        kindLabel: site.status === "待整改" ? "施工待整改" : "在施施工",
        tone: site.status === "待整改" ? "danger" : "primary",
        stakeNum: parseStakeNum(site),
        stakeLabel: site.stake || "未标桩号",
        direction: normalizeDirection(site.direction),
        title: site.title || "涉路施工",
        sub: [site.schedule ? "时段：" + site.schedule : "", site.lastCheckedAt ? "最近查：" + formatConstructionCheckTime(site.lastCheckedAt) : "本班待查"]
          .filter(Boolean)
          .join(" ｜ "),
        raw: site
      });
    });

    // 3. 建控区重点点位
    const czList = (data.controlZone && data.controlZone.records) || [];
    czList.forEach(function (cz) {
      if (!cz || cz.status === "已闭环") {
        return;
      }
      if (!incNormalCz && cz.status === "正常监控") {
        return;
      }
      const d = normalizeDirection(cz.direction || "双向");
      items.push({
        kind: "controlZone",
        kindLabel: "建控区·" + (cz.status || "待核查"),
        tone: cz.status === "跟进整改" ? "danger" : "warning",
        stakeNum: parseStakeNum(cz),
        stakeLabel: cz.stake || "未标桩号",
        direction: d,
        title: (cz.title || cz.category || "建控区点位"),
        sub: [cz.category, cz.lastReviewedAt ? "最近复查：" + cz.lastReviewedAt : "尚未复查"].filter(Boolean).join(" ｜ "),
        raw: cz
      });
    });

    return items
      .filter(function (w) {
        if (dirFilter === "全部") {
          return true;
        }
        return w.direction === dirFilter || w.direction === "双向";
      })
      .sort(function (a, b) {
        const aHas = a.stakeNum !== null;
        const bHas = b.stakeNum !== null;
        if (aHas && !bHas) return -1;
        if (!aHas && bHas) return 1;
        if (aHas && bHas && a.stakeNum !== b.stakeNum) {
          return order === "asc" ? a.stakeNum - b.stakeNum : b.stakeNum - a.stakeNum;
        }
        return 0;
      });
  }

  /**
   * 渲染「施工检查」主面板（挂载在「当班情况」第 2 个子 Tab；服务区打卡已收敛为单行快捷条）。
   * @param {HTMLElement} container - 挂载容器
   * @returns {void}
   */
  let rerenderHostFn = null;
  function rerenderActiveHost() {
    if (typeof rerenderHostFn === "function") {
      rerenderHostFn();
    } else if (typeof App.renderCurrentTab === "function") {
      App.renderCurrentTab();
    }
  }

  function render(container, opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    rerenderHostFn = typeof o.onRerender === "function" ? o.onRerender : null;
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    // 单行紧凑「服务区打卡」条（总体施工详情弹窗传 hideServiceArea: true 时不渲染）
    if (!o.hideServiceArea) {
      const psaMod = _psa();
      if (psaMod && typeof psaMod.createCompactServiceAreaRow === "function") {
        wrap.appendChild(psaMod.createCompactServiceAreaRow());
      }
    }

    activeView = "construction";
    renderConstructionView(wrap);
    container.appendChild(wrap);
  }

  /**
   * 返回当前子视图下右下角悬浮 + 按钮行为。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    if (activeView === "serviceArea") {
      return {
        label: "登记服务区问题整改",
        action: function () {
          openServiceAreaRectifyModal(null, null);
        }
      };
    }
    return {
      label: "登记施工点",
      action: function () {
        openConstructionModal(null, null);
      }
    };
  }

  // 重点桩号、预设路线与当班路线分段核查已独立拆至 js/modules/patrol-route-planner.js
  function _prp() { return (App.Modules && App.Modules["patrol-route-planner"]) || {}; }
  const DEFAULT_KEY_STAKES = App.Data && App.Data.StakeLibrary && App.Data.StakeLibrary.getSquadStakes ? App.Data.StakeLibrary.getSquadStakes("squad3", { coreOnly: true }) : [];
  const DEFAULT_PRESET_ROUTES = [];
  const KEY_STAKE_RISK_TAGS = [];
  function loadKeyStakes() { return _prp().loadKeyStakes ? _prp().loadKeyStakes.apply(null, arguments) : []; }
  function saveKeyStakes() { return _prp().saveKeyStakes ? _prp().saveKeyStakes.apply(null, arguments) : undefined; }
  function getKeyStakeRiskTags() { return _prp().getKeyStakeRiskTags ? _prp().getKeyStakeRiskTags.apply(null, arguments) : []; }
  function resolveRouteNode() { return _prp().resolveRouteNode ? _prp().resolveRouteNode.apply(null, arguments) : null; }
  function openKeyStakesModal() { return _prp().openKeyStakesModal ? _prp().openKeyStakesModal.apply(null, arguments) : undefined; }
  function parseExactStake() { return _prp().parseExactStake ? _prp().parseExactStake.apply(null, arguments) : null; }
  function formatExactStake() { return _prp().formatExactStake ? _prp().formatExactStake.apply(null, arguments) : ""; }
  function describeStakeLocation() { return _prp().describeStakeLocation ? _prp().describeStakeLocation.apply(null, arguments) : null; }
  function countEventsNearKeyStake() { return _prp().countEventsNearKeyStake ? _prp().countEventsNearKeyStake.apply(null, arguments) : 0; }
  function loadPresetRoutes() { return _prp().loadPresetRoutes ? _prp().loadPresetRoutes.apply(null, arguments) : []; }
  function savePresetRoutes() { return _prp().savePresetRoutes ? _prp().savePresetRoutes.apply(null, arguments) : undefined; }
  function getActiveRouteId() { return _prp().getActiveRouteId ? _prp().getActiveRouteId.apply(null, arguments) : ""; }
  function setActiveRouteId() { return _prp().setActiveRouteId ? _prp().setActiveRouteId.apply(null, arguments) : undefined; }
  function buildRouteBriefText() { return _prp().buildRouteBriefText ? _prp().buildRouteBriefText.apply(null, arguments) : ""; }
  function openPresetRoutesModal() { return _prp().openPresetRoutesModal ? _prp().openPresetRoutesModal.apply(null, arguments) : undefined; }
  function planRouteLegs() { return _prp().planRouteLegs ? _prp().planRouteLegs.apply(null, arguments) : null; }
  function getActiveRouteSummary() { return _prp().getActiveRouteSummary ? _prp().getActiveRouteSummary.apply(null, arguments) : null; }
  function renderShiftRoutePlanner() { return _prp().renderShiftRoutePlanner ? _prp().renderShiftRoutePlanner.apply(null, arguments) : undefined; }


  App.Modules = App.Modules || {};
  App.Modules["patrol-checks"] = {
    render: render,
    getFabConfig: getFabConfig,
    getDisplayStatusBadge: getDisplayStatusBadge,
    getConstructionState: getConstructionState,
    isConstructionArchived: isConstructionArchived,
    getConstructionSites: getConstructionSites,
    getServiceAreaLogs: getServiceAreaLogs,
    getShiftCtx: getShiftCtx,
    shortNow: shortNow,
    getEntryStatus: getEntryStatus,
    getExitStatus: getExitStatus,
    appendConstructionActionButtons: appendConstructionActionButtons,
    appendConstructionContact: appendConstructionContact,
    appendConstructionLanePills: appendConstructionLanePills,
    openConstructionModal: openConstructionModal,
    openRelocateConstructionModal: openRelocateConstructionModal,
    parseConstructionPlanText: parseConstructionPlanText,
    formatSingleConstructionText: formatSingleConstructionText,
    formatFilteredConstructionSummary: formatFilteredConstructionSummary,
    openPasteConstructionModal: openPasteConstructionModal,
    openConstructionRectifyModal: openConstructionRectifyModal,
    markConstructionNormal: markConstructionNormal,
    openConstructionCheckGroupMsgModal: openConstructionCheckGroupMsgModal,
    resolveLaneClosureState: resolveLaneClosureState,
    openServiceAreaManagerModal: openServiceAreaManagerModal,
    openServiceAreaRectifyModal: openServiceAreaRectifyModal,
    parseConstructionPlanText: parseConstructionPlanText,
    parseExactStake: parseExactStake,
    formatExactStake: formatExactStake,
    loadKeyStakes: loadKeyStakes,
    saveKeyStakes: saveKeyStakes,
    KEY_STAKE_RISK_TAGS: (_prp().KEY_STAKE_RISK_TAGS || []),
    getKeyStakeRiskTags: getKeyStakeRiskTags,
    resolveRouteNode: resolveRouteNode,
    openKeyStakesModal: openKeyStakesModal,
    DEFAULT_KEY_STAKES: (_prp().DEFAULT_KEY_STAKES || DEFAULT_KEY_STAKES),
    DEFAULT_PRESET_ROUTES: (_prp().DEFAULT_PRESET_ROUTES || []),
    describeStakeLocation: describeStakeLocation,
    countEventsNearKeyStake: countEventsNearKeyStake,
    loadPresetRoutes: loadPresetRoutes,
    getActiveRouteId: getActiveRouteId,
    setActiveRouteId: setActiveRouteId,
    savePresetRoutes: savePresetRoutes,
    buildRouteBriefText: buildRouteBriefText,
    openPresetRoutesModal: openPresetRoutesModal,
    planRouteLegs: planRouteLegs,
    getActiveRouteSummary: getActiveRouteSummary,
    renderShiftRoutePlanner: renderShiftRoutePlanner,
    normalizeDirection: normalizeDirection,
    collectRouteWaypoints: collectRouteWaypoints,
    buildShiftPatrolReportLines: buildShiftPatrolReportLines,
    buildConstructionHandoverLines: buildConstructionHandoverLines,
    getNextShiftName: getNextShiftName,
    parseStakeRangeMeters: parseStakeRangeMeters,
    isStakeInJurisdiction: isStakeInJurisdiction,
    isNonLaneWork: isNonLaneWork,
    recomputeCurrentShiftConstructionStat: recomputeCurrentShiftConstructionStat,
    commitConstructionCorrection: commitConstructionCorrection,
    getConstructionActionLogs: getConstructionActionLogs,
    loadExitCountsAsCheck: loadExitCountsAsCheck,
    saveExitCountsAsCheck: saveExitCountsAsCheck,
    buildStageGroupMsg: buildStageGroupMsg,
    promptCopyStageGroupMsg: promptCopyStageGroupMsg,
    openWithdrawConfirmDialog: openWithdrawConfirmDialog,
    confirmConstructionEntry: confirmConstructionEntry,
    buildActiveConstructionHandoverBlock: buildActiveConstructionHandoverBlock
  };
})(window);
