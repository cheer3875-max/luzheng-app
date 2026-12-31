/**
 * 通用「节假日 / 专项巡查日报（22:30 报送）」聚合、校验与导出模块。
 * - 零硬编码节假日名称、中队名称或固定班组；完全由当前配置与班次数据动态驱动。
 * - 100% 离线纯前端运行，零第三方依赖；模板回填采用纯 JS 最小 ZIP(STORE) 写入，保留原表样式/合并/公式。
 * - 所有新增业务字段均为 optional，完全兼容历史旧归档与增量同步。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const PREF_KEY_HEADCOUNT_MODE = "luzheng_holiday_report_headcount_mode_v1";
  const PREF_KEY_HIDE_ZERO = "luzheng_holiday_report_hide_zero_v1";

  const METRIC_DEFS = [
    { key: "headcount", label: "出动人次", unit: "人次", decimal: false },
    { key: "patrolCount", label: "巡查次数", unit: "次", decimal: false },
    { key: "patrolMileage", label: "巡查里程（公里）", unit: "公里", decimal: true },
    { key: "jointPolicePatrolCount", label: "路警联合巡查次数", unit: "次", decimal: false },
    { key: "assistedPoliceCases", label: "协助交警处理交通事件（宗）", unit: "宗", decimal: false },
    { key: "sceneCount", label: "到达交通事故现场总次数（次）", unit: "次", decimal: false },
    { key: "within5Count", label: "到达交通事故现场次数（用时≤5分钟）", unit: "次", decimal: false },
    { key: "sceneMinutes", label: "到达交通事故现场总用时（分钟）", unit: "分钟", decimal: false },
    { key: "within5Minutes", label: "到达交通事故现场用时（≤5分钟）", unit: "分钟", decimal: false },
    { key: "hazardCount", label: "发现(报告)隐患（处）", unit: "处", decimal: false },
    { key: "obstacleCleared", label: "清理路障（处）", unit: "处", decimal: false },
    { key: "congestionCount", label: "疏导拥堵（次）", unit: "次", decimal: false },
    { key: "congestionMinutes", label: "疏导交通时长（分钟）", unit: "分钟", decimal: false }
  ];

  function toSafeNonNegNum(val, allowDecimal) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return allowDecimal ? Math.round(n * 100) / 100 : Math.round(n);
  }

  function formatNumClean(val, allowDecimal) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "0";
    if (!allowDecimal) return String(Math.round(n));
    const rounded = Math.round(n * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function getTodayDateStr() {
    if (App.Utils && typeof App.Utils.todayDateStr === "function") return App.Utils.todayDateStr();
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function normalizeDateStr(raw) {
    if (raw === null || raw === undefined || raw === "") return "";
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
      // Excel 序列日期转 YYYY-MM-DD（1899-12-30 基准）
      const ms = Math.round((raw - 25569) * 86400 * 1000);
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) {
        return dt.getUTCFullYear() + "-" + String(dt.getUTCMonth() + 1).padStart(2, "0") + "-" + String(dt.getUTCDate()).padStart(2, "0");
      }
    }
    const s = String(raw).trim();
    const mFull = s.match(/(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
    if (mFull) {
      return mFull[1] + "-" + String(mFull[2]).padStart(2, "0") + "-" + String(mFull[3]).padStart(2, "0");
    }
    const mShort = s.match(/^(\d{1,2})[-/月.](\d{1,2})日?$/);
    if (mShort) {
      const y = new Date().getFullYear();
      return y + "-" + String(mShort[1]).padStart(2, "0") + "-" + String(mShort[2]).padStart(2, "0");
    }
    const mCnInText = s.match(/(\d{1,2})月(\d{1,2})日/);
    if (mCnInText) {
      const y = new Date().getFullYear();
      return y + "-" + String(mCnInText[1]).padStart(2, "0") + "-" + String(mCnInText[2]).padStart(2, "0");
    }
    return "";
  }

  function extractTimeMinutes(raw) {
    if (!raw && raw !== 0) return null;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 1e11) {
      const d = new Date(raw);
      return d.getHours() * 60 + d.getMinutes();
    }
    const s = String(raw).trim();
    const mIso = s.match(/T(\d{1,2}):(\d{2})/);
    if (mIso) return parseInt(mIso[1], 10) * 60 + parseInt(mIso[2], 10);
    const mHm = s.match(/(\d{1,2})[:时](\d{2})/);
    if (mHm) return parseInt(mHm[1], 10) * 60 + parseInt(mHm[2], 10);
    return null;
  }

  function parseTimestampMs(raw, fallbackDate) {
    if (!raw && raw !== 0) return null;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 1e11) return raw;
    const s = String(raw).trim();
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) {
      const parsed = Date.parse(s.replace(/\//g, "-"));
      if (Number.isFinite(parsed)) return parsed;
    }
    const mHm = s.match(/^(\d{1,2})[:时](\d{2})/);
    if (mHm && fallbackDate) {
      const base = fallbackDate + "T" + String(mHm[1]).padStart(2, "0") + ":" + String(mHm[2]).padStart(2, "0") + ":00+08:00";
      const p = Date.parse(base);
      if (Number.isFinite(p)) return p;
    }
    return null;
  }

  function computeResponseMinutes(reportedAt, arrivedAt, fallbackDate) {
    const rMs = parseTimestampMs(reportedAt, fallbackDate);
    const aMs = parseTimestampMs(arrivedAt, fallbackDate);
    if (rMs === null || aMs === null) return null;
    let diff = Math.round((aMs - rMs) / 60000);
    if (diff < 0 && diff >= -720) diff = 0; // 容错时钟轻微偏差
    return Math.max(0, diff);
  }

  function isWithinCutoff(rawTimeOrMs, targetDate, cutoffMode) {
    if (cutoffMode === "2400") return true;
    const mins = extractTimeMinutes(rawTimeOrMs);
    if (mins === null) return true; // 缺少时刻时不误丢
    return mins <= 22 * 60 + 30;
  }

  function getShiftLabel(shiftKey, shiftName) {
    if (shiftName) return String(shiftName).replace(/（.*?）|\(.*?\)/g, "").trim();
    if (shiftKey === "night") return "晚班";
    if (shiftKey === "morning") return "早班";
    if (shiftKey === "middle") return "中班";
    return shiftKey || "班次";
  }

  function getSquadNameSafe() {
    try {
      const cfg = App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
      const n = cfg && typeof cfg.squadName === "string" ? cfg.squadName.trim() : "";
      if (n) return n;
    } catch (_) {}
    return "本中队";
  }

  function normalizeSquadKey(name) {
    return String(name || "").replace(/\s+/g, "").replace(/^路政/, "");
  }

  function getHeadcountModePref() {
    try {
      const v = global.localStorage && global.localStorage.getItem(PREF_KEY_HEADCOUNT_MODE);
      return v === "shift" ? "shift" : "run";
    } catch (_) {
      return "run";
    }
  }

  function setHeadcountModePref(mode) {
    try {
      global.localStorage && global.localStorage.setItem(PREF_KEY_HEADCOUNT_MODE, mode === "run" ? "run" : "shift");
    } catch (_) {}
  }

  function getHideZeroPref() {
    try {
      return global.localStorage && global.localStorage.getItem(PREF_KEY_HIDE_ZERO) === "1";
    } catch (_) {
      return false;
    }
  }

  function setHideZeroPref(val) {
    try {
      global.localStorage && global.localStorage.setItem(PREF_KEY_HIDE_ZERO, val ? "1" : "0");
    } catch (_) {}
  }

  function resolveShiftHeadcount(shiftRec) {
    if (!shiftRec) return 2;
    const explicit = Number(shiftRec.patrolHeadcount);
    if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
    if (Array.isArray(shiftRec.crewMembers) && shiftRec.crewMembers.length > 0) {
      return shiftRec.crewMembers.length;
    }
    return 2;
  }

  function getReportMileage(rec, opts, active) {
    const saved = toSafeNonNegNum(rec.totalDistance, true);
    const vehicles = App.Modules && App.Modules["shift-vehicles"];
    const compute = vehicles && vehicles.calculateMileageSummary;
    const mileage = typeof compute === "function" ? compute(rec) : null;
    const calculated = mileage ? toSafeNonNegNum(mileage.total, true)
      : (active && typeof opts.computeActiveDistance === "function" ? toSafeNonNegNum(opts.computeActiveDistance(rec), true) : 0);
    return {
      total: Math.max(saved, calculated),
      main: mileage ? mileage.dutyTotal : 0,
      mobile: mileage ? mileage.mobileEntries.length : 0
    };
  }

  function reportShiftKey(value) {
    const key = String(value || "").trim().toLowerCase();
    if (key === "night" || /^(晚|夜|00)/.test(key)) return "night";
    if (key === "morning" || /^(早|08)/.test(key)) return "morning";
    if (key === "middle" || /^(中|16)/.test(key)) return "middle";
    return key;
  }

  function isAccidentIssue(issue) {
    if (!issue) return false;
    const tags = [].concat(issue.autoTags || [], issue.eventTypes || []).join(" ");
    const desc = String(issue.description || "");
    return /事故/.test(tags) || /事故/.test(desc);
  }

  function getIssueDateStr(issue) {
    if (!issue) return "";
    if (issue.reportedAt) {
      const d = normalizeDateStr(issue.reportedAt);
      if (d) return d;
    }
    if (issue.arrivedAt) {
      const d = normalizeDateStr(issue.arrivedAt);
      if (d) return d;
    }
    if (issue.createdAt) {
      const dt = new Date(issue.createdAt);
      if (!Number.isNaN(dt.getTime())) {
        return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
      }
    }
    return "";
  }

  /**
   * 跨班次聚合指定日期的 13 项日报指标（纯函数，可直接用于单元测试）。
   * @param {object} opts
   * @returns {object}
   */
  function aggregateDailyReport(opts) {
    const o = opts || {};
    const project = App.ProjectConfig;
    const scope = o.scope || (project && project.getScopeFilter());
    // 旧记录沿用当前作用域，明确标记归属的记录按配置过滤。
    const inScope = function (record) {
      return Boolean(record && (!project || project.matchesScope(record, scope)));
    };
    const date = normalizeDateStr(o.date) || getTodayDateStr();
    const cutoffMode = o.cutoffMode === "2400" ? "2400" : "2230";
    const headcountMode = o.headcountMode === "shift" ? "shift" : "run";
    const shiftHistory = Array.isArray(o.shiftHistory) ? o.shiftHistory : [];
    const activeDraft = o.activeDraft && typeof o.activeDraft === "object" ? o.activeDraft : null;
    const patrolRuns = Array.isArray(o.patrolRuns) ? o.patrolRuns : [];
    const issues = Array.isArray(o.issues) ? o.issues : [];
    const squadName = String(o.squadName || getSquadNameSafe()).trim() || "本中队";

    const shifts = [];
    const seenIds = new Set();
    const shiftOrder = { night: 0, morning: 1, middle: 2 };

    shiftHistory.forEach(function (rec) {
      if (!inScope(rec) || normalizeDateStr(rec.date) !== date) return;
      const sid = String(rec.id || rec.shiftId || (rec.date + "_" + rec.shiftKey));
      if (seenIds.has(sid)) return;
      seenIds.add(sid);
      const mileage = getReportMileage(rec, o, false);
      shifts.push({
        isActive: false,
        statusText: "已归档",
        shiftId: String(rec.shiftId || rec.id || ""),
        shiftKey: rec.shiftKey || "",
        label: getShiftLabel(rec.shiftKey, rec.shiftName),
        crewName: String(rec.crewName || ""),
        totalDistance: mileage.total,
        mainDistance: mileage.main,
        mobilePeople: toSafeNonNegNum(rec.mobilePeople, false),
        mobileTrips: rec.mobileTrips == null ? mileage.mobile : toSafeNonNegNum(rec.mobileTrips, false),
        patrolHeadcount: resolveShiftHeadcount(rec),
        hasJointPolice: rec.hasJointPolice,
        vehicles: Array.isArray(rec.vehicles) ? rec.vehicles : [],
        mobileVehicles: Array.isArray(rec.mobileVehicles) ? rec.mobileVehicles : [],
        jointPolicePatrolCount: toSafeNonNegNum(rec.jointPolicePatrolCount, false),
        dailySummary: (rec.dailySummary && typeof rec.dailySummary === "object") ? rec.dailySummary : {},
        congestionLogs: Array.isArray(rec.congestionLogs) ? rec.congestionLogs : []
      });
    });

    if (inScope(activeDraft) && normalizeDateStr(activeDraft.date) === date && activeDraft.shiftLocked !== false) {
      const activeId = String(activeDraft.editingId || activeDraft.shiftId || ("active_" + date + "_" + activeDraft.shiftKey));
      const alreadyArchived = shifts.some(function (s) {
        return s.shiftKey === activeDraft.shiftKey && s.crewName && s.crewName === String(activeDraft.crewName || "");
      });
      if (!seenIds.has(activeId) && !alreadyArchived) {
        const mileage = getReportMileage(activeDraft, o, true);
        shifts.push({
          isActive: true,
          statusText: "进行中",
          shiftId: String(activeDraft.shiftId || activeId),
          shiftKey: activeDraft.shiftKey || "",
          label: getShiftLabel(activeDraft.shiftKey, activeDraft.shiftName),
          crewName: String(activeDraft.crewName || ""),
          totalDistance: mileage.total,
          mainDistance: mileage.main,
          mobilePeople: toSafeNonNegNum(activeDraft.mobilePeople, false),
          mobileTrips: activeDraft.mobileTrips == null ? mileage.mobile : toSafeNonNegNum(activeDraft.mobileTrips, false),
          patrolHeadcount: resolveShiftHeadcount(activeDraft),
          hasJointPolice: activeDraft.hasJointPolice,
          vehicles: Array.isArray(activeDraft.vehicles) ? activeDraft.vehicles : [],
          mobileVehicles: Array.isArray(activeDraft.mobileVehicles) ? activeDraft.mobileVehicles : [],
          jointPolicePatrolCount: toSafeNonNegNum(activeDraft.jointPolicePatrolCount, false),
          dailySummary: (activeDraft.dailySummary && typeof activeDraft.dailySummary === "object") ? activeDraft.dailySummary : {},
          congestionLogs: Array.isArray(activeDraft.congestionLogs) ? activeDraft.congestionLogs : []
        });
      }
    }

    shifts.sort(function (a, b) {
      const oa = Object.prototype.hasOwnProperty.call(shiftOrder, a.shiftKey) ? shiftOrder[a.shiftKey] : 9;
      const ob = Object.prototype.hasOwnProperty.call(shiftOrder, b.shiftKey) ? shiftOrder[b.shiftKey] : 9;
      return oa - ob;
    });

    // 过滤当天巡查路线趟次
    const runsByShift = new Map(shifts.map(function (shift) { return [shift, []]; }));
    const seenRuns = new Set();
    patrolRuns.forEach(function (run) {
      if (!inScope(run) || run.deleted || run.deletedAt ||
          !isWithinCutoff(run.startedAt || run.createdAt, date, cutoffMode)) return;
      if (Array.isArray(run.entries) && !run.entries.some(function (entry) {
        return entry && !entry.skipped && entry.arrivedAt && isWithinCutoff(entry.arrivedAt, date, cutoffMode);
      })) return;
      const id = String(run.shiftId || "");
      const matches = id ? shifts.filter(function (shift) { return id === shift.shiftId; })
        : (normalizeDateStr(run.shiftDate || run.date || run.startedAt) === date
          ? shifts.filter(function (shift) { return reportShiftKey(run.shiftType) === reportShiftKey(shift.shiftKey || shift.label); })
          : []);
      if (matches.length !== 1 || (run.id && seenRuns.has(run.id))) return;
      if (run.id) seenRuns.add(run.id);
      runsByShift.get(matches[0]).push(run);
    });

    const sums = {
      headcount: 0,
      patrolCount: 0,
      patrolMileage: 0,
      jointPolicePatrolCount: 0,
      assistedPoliceCases: 0,
      sceneCount: 0,
      within5Count: 0,
      sceneMinutes: 0,
      within5Minutes: 0,
      hazardCount: 0,
      obstacleCleared: 0,
      congestionCount: 0,
      congestionMinutes: 0
    };
    const breakdowns = {};
    METRIC_DEFS.forEach(function (m) { breakdowns[m.key] = []; });

    shifts.forEach(function (sh) {
      const ds = sh.dailySummary || {};
      const shRuns = runsByShift.get(sh);
      const legacyMainEvidence = sh.hasJointPolice || sh.mainDistance > 0 || (sh.mobileTrips === 0 && sh.totalDistance > 0);
      const mainRuns = shRuns.length || (legacyMainEvidence ? 1 : 0);
      sh.mainTrips = mainRuns;
      const mobPeople = toSafeNonNegNum(sh.mobilePeople, false);
      let hcShift = 0;
      if (headcountMode === "run") {
        const mainHc = sh.patrolHeadcount * mainRuns;
        hcShift = mainHc + mobPeople;
        if (hcShift > 0) {
          const hcParts = [];
          if (mainRuns) hcParts.push(mainRuns + "趟×" + sh.patrolHeadcount + "人");
          if (sh.mobileTrips || mobPeople) hcParts.push("机动" + sh.mobileTrips + "趟/" + mobPeople + "人次");
          breakdowns.headcount.push(sh.label + "(" + hcParts.join("+") + ")");
        }
      } else {
        hcShift = sh.patrolHeadcount + mobPeople;
        if (hcShift > 0) {
          breakdowns.headcount.push(sh.label + (mobPeople > 0 ? "(" + sh.patrolHeadcount + "+机动" + mobPeople + ")" : sh.patrolHeadcount));
        }
      }
      sums.headcount += hcShift;

      const pCount = mainRuns + sh.mobileTrips;
      sums.patrolCount += pCount;
      if (pCount > 0) breakdowns.patrolCount.push(sh.label + pCount);

      sums.patrolMileage = Math.round((sums.patrolMileage + sh.totalDistance) * 100) / 100;
      if (sh.totalDistance > 0) breakdowns.patrolMileage.push(sh.label + formatNumClean(sh.totalDistance, true));

      // 路警联巡单一数据源汇总：主班次勾选 + 机动班带交警标记（对 vehicles 与 mobileVehicles 仅按相同 ID 跨数组防重，老班次无结构化标记时回退旧字段）
      const jointInfo = computeShiftJointPoliceCounts(sh);
      sums.jointPolicePatrolCount += jointInfo.total;
      if (jointInfo.total > 0) {
        if (jointInfo.fromLegacy) {
          breakdowns.jointPolicePatrolCount.push(sh.label + "(历史" + jointInfo.total + ")");
        } else {
          const parts = [];
          if (jointInfo.mainCount > 0) parts.push("主班" + jointInfo.mainCount);
          if (jointInfo.mobileCount > 0) parts.push("机动" + jointInfo.mobileCount);
          breakdowns.jointPolicePatrolCount.push(sh.label + "(" + parts.join("+") + ")");
        }
      }

      const haz = toSafeNonNegNum(ds.facilityDefects, false) + toSafeNonNegNum(ds.constructionCorrected, false);
      sums.hazardCount += haz;
      if (haz > 0) breakdowns.hazardCount.push(sh.label + haz);

      const obs = toSafeNonNegNum(ds.roadObstacles, false);
      sums.obstacleCleared += obs;
      if (obs > 0) breakdowns.obstacleCleared.push(sh.label + obs);

      sh.congestionLogs.forEach(function (cg) {
        if (!cg) return;
        const cgTime = cg.startTime || cg.createdAt || "";
        if (!isWithinCutoff(cgTime, date, cutoffMode)) return;
        const dur = toSafeNonNegNum(cg.durationMinutes, false);
        sums.congestionCount += 1;
        sums.congestionMinutes += dur;
      });
    });

    if (sums.congestionCount > 0) breakdowns.congestionCount.push("疏导记录" + sums.congestionCount + "次");
    if (sums.congestionMinutes > 0) breakdowns.congestionMinutes.push("累计" + sums.congestionMinutes + "分钟");

    // 事故/快报事件聚合（基于可选字段 reportedAt / arrivedAt / responseMinutes / assistedPolice / reachedScene）
    const dayAccidents = issues.filter(function (iss) {
      if (!inScope(iss) || iss.deletedAt) return false;
      if (getIssueDateStr(iss) !== date) return false;
      if (!isWithinCutoff(iss.reportedAt || iss.arrivedAt || iss.createdAt, date, cutoffMode)) return false;
      return isAccidentIssue(iss) || Boolean(iss.assistedPolice);
    });

    dayAccidents.forEach(function (iss) {
      if (iss.assistedPolice === true) {
        sums.assistedPoliceCases += 1;
      }
      const reached = iss.reachedScene === true || Boolean(iss.arrivedAt);
      if (isAccidentIssue(iss) && reached) {
        sums.sceneCount += 1;
        let respMin = null;
        if (typeof iss.responseMinutes === "number" && Number.isFinite(iss.responseMinutes) && iss.responseMinutes >= 0) {
          respMin = Math.round(iss.responseMinutes);
        } else {
          respMin = computeResponseMinutes(iss.reportedAt, iss.arrivedAt, date);
        }
        if (respMin !== null) {
          sums.sceneMinutes += respMin;
          if (respMin <= 5) {
            sums.within5Count += 1;
            sums.within5Minutes += respMin;
          }
        }
      }
    });

    if (sums.assistedPoliceCases > 0) breakdowns.assistedPoliceCases.push("事件记录" + sums.assistedPoliceCases + "宗");
    if (sums.sceneCount > 0) breakdowns.sceneCount.push("事故到场" + sums.sceneCount + "次");
    if (sums.within5Count > 0) breakdowns.within5Count.push("≤5分钟" + sums.within5Count + "次");
    if (sums.sceneMinutes > 0) breakdowns.sceneMinutes.push("合计" + sums.sceneMinutes + "分钟");
    if (sums.within5Minutes > 0) breakdowns.within5Minutes.push("合计" + sums.within5Minutes + "分钟");

    // 巡查里程对外报送统一四舍五入取整（内部保留累加小数精度）
    sums.patrolMileage = Math.round(sums.patrolMileage);

    const metrics = METRIC_DEFS.map(function (def) {
      return {
        key: def.key,
        label: def.label,
        unit: def.unit,
        decimal: def.decimal,
        value: sums[def.key],
        breakdown: breakdowns[def.key].join(" + ")
      };
    });

    return {
      date: date,
      cutoffMode: cutoffMode,
      headcountMode: headcountMode,
      squadName: squadName,
      shifts: shifts,
      metrics: metrics,
      values: sums
    };
  }

  /**
   * 5 条实时逻辑校验规则（仅命中异常时返回提醒，不拦截保存/复制）。
   * @param {object} v - 13 项指标对象
   * @returns {string[]}
   */
  function validateDailyReportMetrics(v) {
    const val = v || {};
    const warns = [];
    const patrolCount = toSafeNonNegNum(val.patrolCount, false);
    const patrolMileage = toSafeNonNegNum(val.patrolMileage, true);
    const sceneCount = toSafeNonNegNum(val.sceneCount, false);
    const within5Count = toSafeNonNegNum(val.within5Count, false);
    const sceneMinutes = toSafeNonNegNum(val.sceneMinutes, false);
    const within5Minutes = toSafeNonNegNum(val.within5Minutes, false);
    const congestionCount = toSafeNonNegNum(val.congestionCount, false);
    const congestionMinutes = toSafeNonNegNum(val.congestionMinutes, false);

    if (within5Count > sceneCount) {
      warns.push("「用时≤5分钟次数（" + within5Count + "）」大于「到达事故现场总次数（" + sceneCount + "）」");
    }
    if (within5Minutes > sceneMinutes) {
      warns.push("「用时≤5分钟用时（" + within5Minutes + "）」大于「到达事故现场总用时（" + sceneMinutes + "）」");
    }
    if (within5Minutes > within5Count * 5) {
      warns.push("「用时≤5分钟用时（" + within5Minutes + "）」超过「≤5分钟次数 × 5（" + (within5Count * 5) + "）」");
    }
    if ((congestionCount === 0) !== (congestionMinutes === 0)) {
      warns.push("「疏导拥堵（" + congestionCount + " 次）」与「疏导交通时长（" + congestionMinutes + " 分钟）」仅有一方为 0");
    }
    if (patrolCount > 0 && patrolMileage === 0) {
      warns.push("「巡查里程」为 0 公里，但「巡查次数」为 " + patrolCount + " 次");
    }
    return warns;
  }

  /**
   * 严格按 1→13 固定列顺序生成 Tab 分隔一行字符串（可直接横向粘贴至 Excel / WPS）。
   */
  function buildExcelRowTsv(values) {
    const v = values || {};
    return METRIC_DEFS.map(function (def) {
      const raw = def.key === "patrolMileage" ? Math.round(toSafeNonNegNum(v[def.key], true)) : v[def.key];
      return formatNumClean(raw, def.key === "patrolMileage" ? false : def.decimal);
    }).join("\t");
  }

  function buildTextReport(opts, values, hideZero) {
    const o = opts || {};
    const v = values || {};
    const lines = [
      "【巡查日报】" + (o.date || getTodayDateStr()) + " · " + (o.squadName || getSquadNameSafe()) +
        "（" + (o.cutoffMode === "2400" ? "00:00–24:00 全天口径" : "00:00–22:30 报送口径") + "）"
    ];
    METRIC_DEFS.forEach(function (def, idx) {
      const num = toSafeNonNegNum(v[def.key], def.decimal);
      if (hideZero && num === 0) return;
      lines.push((idx + 1) + ". " + def.label + "：" + formatNumClean(num, def.decimal));
    });
    return lines.join("\n");
  }

  // ==================== 纯 JS 零依赖 XLSX 读取 + 局部回填（STORE ZIP 写入） ====================

  const CRC32_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZipStore(fileMap) {
    const enc = new TextEncoder();
    const names = Object.keys(fileMap);
    const localChunks = [];
    const cdChunks = [];
    let offset = 0;

    names.forEach(function (name) {
      const nameBytes = enc.encode(name);
      const dataBytes = fileMap[name] instanceof Uint8Array ? fileMap[name] : enc.encode(String(fileMap[name]));
      const crc = crc32(dataBytes);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localChunks.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      cdChunks.push(ch);

      offset += lh.length + dataBytes.length;
    });

    let cdSize = 0;
    cdChunks.forEach(function (c) { cdSize += c.length; });
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, names.length, true);
    ev.setUint16(10, names.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + cdSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let p = 0;
    localChunks.forEach(function (c) { out.set(c, p); p += c.length; });
    cdChunks.forEach(function (c) { out.set(c, p); p += c.length; });
    out.set(eocd, p);
    return out;
  }

  function colIndexToLetter(idx) {
    let n = idx + 1;
    let s = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function colLetterToIndex(letters) {
    let n = 0;
    for (let i = 0; i < letters.length; i++) {
      n = n * 26 + (letters.toUpperCase().charCodeAt(i) - 64);
    }
    return n - 1;
  }

  function parseCellRef(ref) {
    const m = String(ref || "").match(/^([A-Za-z]+)(\d+)$/);
    if (!m) return null;
    return { c: colLetterToIndex(m[1]), r: parseInt(m[2], 10) - 1 };
  }

  function xmlUnescape(s) {
    return String(s || "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, "\"")
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&amp;/g, "&");
  }

  function expandMergedValues(rows, merges) {
    const grid = rows.map(function (r) { return Array.isArray(r) ? r.slice() : []; });
    merges.forEach(function (mg) {
      const srcVal = (grid[mg.s.r] && grid[mg.s.r][mg.s.c] !== undefined) ? grid[mg.s.r][mg.s.c] : "";
      for (let r = mg.s.r; r <= mg.e.r; r++) {
        if (!grid[r]) grid[r] = [];
        for (let c = mg.s.c; c <= mg.e.c; c++) {
          if (grid[r][c] === undefined || grid[r][c] === "") grid[r][c] = srcVal;
        }
      }
    });
    return grid;
  }

  function patchSheetXmlCells(sheetXml, rowIdxZeroBased, startColZeroBased, numValues) {
    const rowNum = rowIdxZeroBased + 1;
    const rowRe = new RegExp("(<row\\b[^>]*\\br=\"" + rowNum + "\"[^>]*>)([\\s\\S]*?)(<\\/row>)");
    const m = sheetXml.match(rowRe);
    if (!m) throw new Error("未在模板 XML 中定位到第 " + rowNum + " 行");
    let rowInner = m[2];

    numValues.forEach(function (val, offset) {
      const colRef = colIndexToLetter(startColZeroBased + offset) + rowNum;
      const numStr = String(val);
      const cellRe = new RegExp("<c\\b([^>]*\\br=\"" + colRef + "\"[^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/c>)");
      const cm = rowInner.match(cellRe);
      if (cm) {
        // 保留原样式 s="..."，清除 t="..."（写入纯数值）
        const attrs = cm[1].replace(/\s+t="[^"]*"/g, "");
        rowInner = rowInner.replace(cellRe, "<c" + attrs + "><v>" + numStr + "</v></c>");
      } else {
        rowInner += "<c r=\"" + colRef + "\"><v>" + numStr + "</v></c>";
      }
    });

    return sheetXml.replace(rowRe, m[1] + rowInner + m[3]);
  }

  async function unzipRawEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    const files = {};
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("无效的 XLSX 文件（未找到 ZIP 结构）");
    const totalEntries = view.getUint16(eocd + 10, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    let pos = cdOffset;
    const dec = new TextDecoder("utf-8");
    for (let e = 0; e < totalEntries; e++) {
      if (pos + 46 > u8.length || view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOffset = view.getUint32(pos + 42, true);
      const name = dec.decode(u8.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;
      if (localOffset + 30 > u8.length || view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compSlice = u8.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        files[name] = compSlice.slice();
      } else if (method === 8 && typeof global.DecompressionStream === "function") {
        const ds = new global.DecompressionStream("deflate-raw");
        const w = ds.writable.getWriter();
        w.write(compSlice);
        w.close();
        files[name] = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      } else {
        throw new Error("当前浏览器不支持解压 deflate 条目，请使用新版 Chrome / Safari");
      }
    }
    return files;
  }

  /**
   * 导入 .xlsx 模板并按「日期（兼容合并单元格）+ 本中队名称」回填 13 列数值，保留原表其余内容与格式。
   */
  async function fillTemplateXlsx(arrayBuffer, targetDate, squadName, valuesObj) {
    const files = await unzipRawEntries(arrayBuffer);
    const dec = new TextDecoder("utf-8");
    const enc = new TextEncoder();

    const sharedStrings = [];
    if (files["xl/sharedStrings.xml"]) {
      const ssXml = dec.decode(files["xl/sharedStrings.xml"]);
      const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
      let sm;
      while ((sm = siRe.exec(ssXml)) !== null) {
        const tParts = sm[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
        sharedStrings.push(tParts.map(function (tp) { return xmlUnescape(tp.replace(/<[^>]*>/g, "")); }).join(""));
      }
    }

    const sheetPath = Object.keys(files).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort()[0];
    if (!sheetPath) throw new Error("模板中未找到工作表");

    const sheetXml = dec.decode(files[sheetPath]);
    const merges = [];
    const mergeRe = /<mergeCell[^>]*ref="([^"]+)"/g;
    let mm;
    while ((mm = mergeRe.exec(sheetXml)) !== null) {
      const parts = mm[1].split(":");
      if (parts.length === 2) {
        const s = parseCellRef(parts[0]);
        const e = parseCellRef(parts[1]);
        if (s && e) merges.push({ s: s, e: e });
      }
    }

    const rows = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRe.exec(sheetXml)) !== null) {
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      const rArr = [];
      let rIdx = rows.length;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const attrs = cm[1] || "";
        const inner = cm[2] || "";
        const refM = attrs.match(/\br="([A-Za-z]+\d+)"/);
        const pref = refM ? parseCellRef(refM[1]) : null;
        if (pref) rIdx = pref.r;
        const cIdx = pref ? pref.c : rArr.length;
        const tM = attrs.match(/\bt="([^"]+)"/);
        const cType = tM ? tM[1] : "";
        let val = "";
        if (cType === "inlineStr") {
          val = (inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (tp) { return xmlUnescape(tp.replace(/<[^>]*>/g, "")); }).join("");
        } else if (cType === "s") {
          const vm = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          const si = vm ? parseInt(vm[1], 10) : -1;
          val = (si >= 0 && sharedStrings[si] !== undefined) ? sharedStrings[si] : "";
        } else {
          const vm = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          val = vm ? xmlUnescape(vm[1]) : "";
        }
        rArr[cIdx] = val;
      }
      rows[rIdx] = rArr;
    }

    const grid = expandMergedValues(rows, merges);
    const normTargetDate = normalizeDateStr(targetDate);
    const normSquad = normalizeSquadKey(squadName);

    // 自动探测「出动人次」所在起始列
    let startCol = -1;
    for (let r = 0; r < Math.min(grid.length, 15); r++) {
      const row = grid[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (/出动人次/.test(String(row[c] || ""))) {
          startCol = c;
          break;
        }
      }
      if (startCol >= 0) break;
    }

    let matchedRow = -1;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r] || [];
      let rowHasDate = false;
      let rowHasSquad = false;
      let squadCol = -1;
      for (let c = 0; c < row.length; c++) {
        const cellStr = String(row[c] || "").trim();
        if (!cellStr) continue;
        const parsedDate = normalizeDateStr(cellStr) || normalizeDateStr(Number(cellStr));
        if (parsedDate && parsedDate === normTargetDate) rowHasDate = true;
        const normCellSquad = normalizeSquadKey(cellStr);
        if (normSquad && normCellSquad && (normCellSquad === normSquad || normCellSquad.indexOf(normSquad) !== -1 || normSquad.indexOf(normCellSquad) !== -1)) {
          rowHasSquad = true;
          squadCol = c;
        }
      }
      if (rowHasDate && rowHasSquad) {
        matchedRow = r;
        if (startCol < 0 && squadCol >= 0) startCol = squadCol + 1;
        break;
      }
    }

    if (matchedRow < 0) {
      throw new Error("未在模板中找到「" + normTargetDate + " + " + squadName + "」对应的行（已兼容合并日期单元格）");
    }
    if (startCol < 0) {
      throw new Error("未在模板表头中定位到「出动人次」起始列");
    }

    const nums = METRIC_DEFS.map(function (def) {
      return def.key === "patrolMileage"
        ? Math.round(toSafeNonNegNum(valuesObj[def.key], true))
        : toSafeNonNegNum(valuesObj[def.key], def.decimal);
    });
    const patchedXml = patchSheetXmlCells(sheetXml, matchedRow, startCol, nums);
    files[sheetPath] = enc.encode(patchedXml);

    return {
      bytes: buildZipStore(files),
      matchedRow: matchedRow + 1,
      startCol: colIndexToLetter(startCol)
    };
  }

  // ==================== 弹窗 UI ====================

  function openDailyReportModal(initialDate) {
    const ssMod = App.Modules && App.Modules["shift-stats"];
    const data = App.getData ? App.getData() : {};

    let selectedDate = normalizeDateStr(initialDate) ||
      (ssMod && typeof ssMod.getCurrentShiftContext === "function" && normalizeDateStr((ssMod.getCurrentShiftContext() || {}).date)) ||
      getTodayDateStr();
    let cutoffMode = "2230";
    let headcountMode = getHeadcountModePref();
    let hideZero = getHideZeroPref();
    let manualOverrides = {};
    let showShiftsDetail = false;

    const body = document.createElement("div");
    body.className = "section-stack";
    body.style.cssText = "gap:10px;";

    function computeCurrentAgg() {
      const getDraft = ssMod && (ssMod.getDailyReportDraft || ssMod.getActiveDraft);
      const activeDraft = typeof getDraft === "function" ? getDraft() : null;
      const patrolRuns = (App.CustomDB && typeof App.CustomDB.getPatrolRouteRuns === "function")
        ? App.CustomDB.getPatrolRouteRuns()
        : [];
      const latest = App.getData ? App.getData() : data;
      return aggregateDailyReport({
        date: selectedDate,
        cutoffMode: cutoffMode,
        headcountMode: headcountMode,
        shiftHistory: Array.isArray(latest.shiftHistory) ? latest.shiftHistory : [],
        activeDraft: activeDraft,
        patrolRuns: patrolRuns,
        issues: Array.isArray(latest.issues) ? latest.issues : [],
        squadName: getSquadNameSafe(),
        computeActiveDistance: function (d) {
          if (ssMod && typeof ssMod.calculateMileageSummary === "function") {
            return ssMod.calculateMileageSummary(d).total;
          }
          return 0;
        }
      });
    }

    function getEffectiveValues(agg) {
      const out = Object.assign({}, agg.values);
      Object.keys(manualOverrides).forEach(function (k) {
        if (manualOverrides[k] !== undefined && manualOverrides[k] !== null) out[k] = manualOverrides[k];
      });
      return out;
    }

    function renderPanel() {
      body.innerHTML = "";
      const agg = computeCurrentAgg();
      const effValues = getEffectiveValues(agg);
      const warns = validateDailyReportMetrics(effValues);

      // 1. 顶部条件栏
      const topCard = document.createElement("div");
      topCard.style.cssText = "display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--surface-2, var(--bg-soft, transparent));";

      const row1 = document.createElement("div");
      row1.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
      const dateIn = document.createElement("input");
      dateIn.type = "date";
      dateIn.className = "form-control";
      dateIn.style.cssText = "width:auto;min-width:140px;font-size:15px;";
      dateIn.value = selectedDate;
      dateIn.addEventListener("change", function () {
        selectedDate = dateIn.value || getTodayDateStr();
        manualOverrides = {};
        renderPanel();
      });
      const squadBadge = document.createElement("span");
      squadBadge.className = "badge";
      squadBadge.textContent = agg.squadName;
      row1.appendChild(dateIn);
      row1.appendChild(squadBadge);
      topCard.appendChild(row1);

      const cutoffRow = document.createElement("div");
      cutoffRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";
      [
        { key: "2230", label: "22:30 报送口径（00:00–22:30）" },
        { key: "2400", label: "全天口径（00:00–24:00）" }
      ].forEach(function (opt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (cutoffMode === opt.key ? " is-active" : "");
        b.textContent = opt.label;
        b.addEventListener("click", function () { cutoffMode = opt.key; renderPanel(); });
        cutoffRow.appendChild(b);
      });
      topCard.appendChild(cutoffRow);

      const hcRow = document.createElement("div");
      hcRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;";
      const hcLbl = document.createElement("span");
      hcLbl.className = "text-muted";
      hcLbl.textContent = "出动人次口径：";
      hcRow.appendChild(hcLbl);
      [
        { key: "shift", label: "按班次累计人数" },
        { key: "run", label: "按巡查趟次累计人数" }
      ].forEach(function (opt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (headcountMode === opt.key ? " is-active" : "");
        b.style.cssText = "font-size:11.5px;padding:3px 8px;";
        b.textContent = opt.label;
        b.addEventListener("click", function () {
          headcountMode = opt.key;
          setHeadcountModePref(opt.key);
          renderPanel();
        });
        hcRow.appendChild(b);
      });
      topCard.appendChild(hcRow);

      // 班次来源条
      const srcBtn = document.createElement("button");
      srcBtn.type = "button";
      srcBtn.className = "btn btn-sm btn-ghost-subtle";
      srcBtn.style.cssText = "text-align:left;justify-content:flex-start;padding:4px 6px;font-size:12px;";
      srcBtn.textContent = agg.shifts.length > 0
        ? ("来源班次：" + agg.shifts.map(function (s) { return s.label + "(" + s.statusText + ")"; }).join(" + ") + (showShiftsDetail ? " ▲" : " ▾"))
        : "来源班次：当日暂无已归档或进行中班次（仍可手动填报）";
      srcBtn.addEventListener("click", function () { showShiftsDetail = !showShiftsDetail; renderPanel(); });
      topCard.appendChild(srcBtn);

      if (showShiftsDetail && agg.shifts.length > 0) {
        const detailBox = document.createElement("div");
        detailBox.style.cssText = "font-size:12px;padding:6px 8px;border-radius:8px;border:1px solid var(--border);display:flex;flex-direction:column;gap:4px;";
        agg.shifts.forEach(function (s) {
          const line = document.createElement("div");
          line.textContent = s.label + "（" + s.statusText + (s.crewName ? " · " + s.crewName : "") + "）：" +
            formatNumClean(s.totalDistance, true) + " km · 人数 " + s.patrolHeadcount + " · 联合巡查 " + computeShiftJointPoliceCounts(s).total +
            " · 隐患 " + (toSafeNonNegNum(s.dailySummary.facilityDefects, false) + toSafeNonNegNum(s.dailySummary.constructionCorrected, false)) +
            " · 路障 " + toSafeNonNegNum(s.dailySummary.roadObstacles, false);
          detailBox.appendChild(line);
        });
        topCard.appendChild(detailBox);
      }

      body.appendChild(topCard);

      // 2. 逻辑校验条
      if (warns.length > 0) {
        const warnBox = document.createElement("div");
        warnBox.style.cssText = "padding:8px 10px;border-radius:10px;border:1px solid #f59e0b;background:rgba(245,158,11,0.12);font-size:12.5px;display:flex;flex-direction:column;gap:4px;";
        const wTitle = document.createElement("strong");
        wTitle.textContent = "逻辑校验提醒（" + warns.length + " 项）";
        warnBox.appendChild(wTitle);
        warns.forEach(function (w) {
          const item = document.createElement("div");
          item.textContent = "• " + w;
          warnBox.appendChild(item);
        });
        body.appendChild(warnBox);
      }

      // 3. 13 项指标编辑列表
      const listCard = document.createElement("div");
      listCard.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      const hasOverride = Object.keys(manualOverrides).length > 0;
      if (hasOverride) {
        const rstRow = document.createElement("div");
        rstRow.style.cssText = "display:flex;justify-content:flex-end;";
        const rstBtn = document.createElement("button");
        rstBtn.type = "button";
        rstBtn.className = "btn btn-sm btn-ghost-subtle";
        rstBtn.textContent = "重置为自动汇总";
        rstBtn.addEventListener("click", function () { manualOverrides = {}; renderPanel(); });
        rstRow.appendChild(rstBtn);
        listCard.appendChild(rstRow);
      }

      agg.metrics.forEach(function (m, idx) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--border);border-radius:8px;";
        const left = document.createElement("div");
        left.style.cssText = "display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;";
        const titleLine = document.createElement("div");
        titleLine.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;font-weight:600;";
        const lbl = document.createElement("span");
        lbl.textContent = (idx + 1) + ". " + m.label;
        titleLine.appendChild(lbl);
        const isOverridden = Object.prototype.hasOwnProperty.call(manualOverrides, m.key);
        if (isOverridden) {
          const badge = document.createElement("span");
          badge.className = "badge";
          badge.style.cssText = "font-size:10.5px;padding:1px 6px;background:rgba(245,158,11,0.2);color:#d97706;";
          badge.textContent = m.key === "jointPolicePatrolCount" ? "已微调 · 当前自动值 " + m.value : "已微调";
          titleLine.appendChild(badge);
          if (m.key === "jointPolicePatrolCount") {
            const useAuto = document.createElement("button");
            useAuto.type = "button";
            useAuto.className = "btn btn-sm btn-ghost-subtle";
            useAuto.textContent = "恢复第 4 项自动值";
            useAuto.addEventListener("click", function () {
              delete manualOverrides[m.key];
              renderPanel();
            });
            titleLine.appendChild(useAuto);
          }
        }
        left.appendChild(titleLine);
        if (m.breakdown) {
          const bd = document.createElement("div");
          bd.className = "text-muted";
          bd.style.cssText = "font-size:11.5px;";
          bd.textContent = m.breakdown;
          left.appendChild(bd);
        }

        const valIn = document.createElement("input");
        valIn.type = "text";
        valIn.inputMode = m.decimal ? "decimal" : "numeric";
        valIn.className = "form-control";
        valIn.style.cssText = "width:84px;text-align:right;font-size:16px;font-weight:700;padding:6px 8px;flex-shrink:0;";
        valIn.value = formatNumClean(effValues[m.key], m.decimal);
        valIn.addEventListener("change", function () {
          const cleaned = toSafeNonNegNum(valIn.value, m.decimal);
          manualOverrides[m.key] = cleaned;
          renderPanel();
        });

        row.appendChild(left);
        row.appendChild(valIn);
        listCard.appendChild(row);
      });
      body.appendChild(listCard);

      // 4. 导出 / 复制操作区
      const exportCard = document.createElement("div");
      exportCard.style.cssText = "display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border);";

      const hideZeroLbl = document.createElement("label");
      hideZeroLbl.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;";
      const hzCb = document.createElement("input");
      hzCb.type = "checkbox";
      hzCb.checked = hideZero;
      hzCb.addEventListener("change", function () {
        hideZero = hzCb.checked;
        setHideZeroPref(hideZero);
      });
      hideZeroLbl.appendChild(hzCb);
      const hzTxt = document.createElement("span");
      hzTxt.textContent = "文本快报精简 0 值项";
      hideZeroLbl.appendChild(hzTxt);
      exportCard.appendChild(hideZeroLbl);

      const btnsRow = document.createElement("div");
      btnsRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";

      const copyTsvBtn = document.createElement("button");
      copyTsvBtn.type = "button";
      copyTsvBtn.className = "btn btn-primary";
      copyTsvBtn.style.cssText = "flex:1;min-width:160px;";
      copyTsvBtn.textContent = "复制 Excel 一行（Tab分隔）";
      copyTsvBtn.addEventListener("click", function () {
        const tsv = buildExcelRowTsv(effValues);
        App.Utils.copyText(tsv).then(function (ok) {
          App.UI.showToast(ok ? "已复制 13 列 Tab 分隔行，选中「出动人次」格直接粘贴即可" : "复制失败", ok ? "success" : "error");
        });
      });

      const copyTxtBtn = document.createElement("button");
      copyTxtBtn.type = "button";
      copyTxtBtn.className = "btn btn-secondary";
      copyTxtBtn.style.cssText = "flex:1;min-width:140px;";
      copyTxtBtn.textContent = "复制文本快报";
      copyTxtBtn.addEventListener("click", function () {
        const txt = buildTextReport(agg, effValues, hideZero);
        App.Utils.copyText(txt).then(function (ok) {
          App.UI.showToast(ok ? "已复制巡查日报文本快报" : "复制失败", ok ? "success" : "error");
        });
      });

      const tplInput = document.createElement("input");
      tplInput.type = "file";
      tplInput.accept = ".xlsx";
      tplInput.style.display = "none";
      tplInput.addEventListener("change", function () {
        const file = tplInput.files && tplInput.files[0];
        tplInput.value = "";
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          fillTemplateXlsx(reader.result, agg.date, agg.squadName, effValues).then(function (res) {
            const blob = new Blob([res.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "巡查日报_" + agg.date + "_" + agg.squadName + ".xlsx";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
            App.UI.showToast("已回填第 " + res.matchedRow + " 行（起始列 " + res.startCol + "）并导出 .xlsx", "success");
          }).catch(function (err) {
            App.UI.showToast((err && err.message) || "模板回填失败", "error");
          });
        };
        reader.readAsArrayBuffer(file);
      });

      const importTplBtn = document.createElement("button");
      importTplBtn.type = "button";
      importTplBtn.className = "btn btn-outline";
      importTplBtn.style.cssText = "width:100%;";
      importTplBtn.textContent = "导入报表模板回填导出（.xlsx，兼容合并日期行）";
      importTplBtn.addEventListener("click", function () { tplInput.click(); });

      btnsRow.appendChild(copyTsvBtn);
      btnsRow.appendChild(copyTxtBtn);
      exportCard.appendChild(btnsRow);
      exportCard.appendChild(tplInput);
      exportCard.appendChild(importTplBtn);
      body.appendChild(exportCard);
    }

    renderPanel();
    App.UI.openModal({
      title: "节假日数据统计（22:30 报送）",
      bodyEl: body
    });
  }

  function countDeduplicatedJointMobile(shiftRec) {
    const primList = Array.isArray(shiftRec && shiftRec.vehicles) ? shiftRec.vehicles : [];
    const legList = Array.isArray(shiftRec && shiftRec.mobileVehicles) ? shiftRec.mobileVehicles : [];
    const seenIds = new Set();
    let count = 0;
    primList.forEach(function (v) {
      if (!v || typeof v !== "object") return;
      const isMobile = v.teamType === "mobile" || v.role === "mobile";
      if (!isMobile) return;
      const vid = typeof v.id === "string" ? v.id.trim() : "";
      if (vid) seenIds.add(vid);
      if (v.jointPolice === true) count += 1;
    });
    legList.forEach(function (v) {
      if (!v || typeof v !== "object") return;
      const vid = typeof v.id === "string" ? v.id.trim() : "";
      if (vid && seenIds.has(vid)) return;
      if (v.jointPolice === true) count += 1;
    });
    return count;
  }

  function computeShiftJointPoliceCounts(shiftRec) {
    const mainCount = shiftRec && shiftRec.hasJointPolice ? 1 : 0;
    const mobileCount = countDeduplicatedJointMobile(shiftRec);
    if (mainCount > 0 || mobileCount > 0) {
      return { mainCount: mainCount, mobileCount: mobileCount, total: mainCount + mobileCount, fromLegacy: false };
    }
    const legacy = typeof (shiftRec && shiftRec.hasJointPolice) === "boolean" ? 0
      : toSafeNonNegNum(shiftRec && shiftRec.jointPolicePatrolCount, false);
    return { mainCount: 0, mobileCount: 0, total: legacy, fromLegacy: legacy > 0 };
  }

  App.HolidayDailyReport = {
    METRIC_DEFS: METRIC_DEFS,
    aggregateDailyReport: aggregateDailyReport,
    computeShiftJointPoliceCounts: computeShiftJointPoliceCounts,
    validateDailyReportMetrics: validateDailyReportMetrics,
    buildExcelRowTsv: buildExcelRowTsv,
    buildTextReport: buildTextReport,
    computeResponseMinutes: computeResponseMinutes,
    normalizeDateStr: normalizeDateStr,
    normalizeSquadKey: normalizeSquadKey,
    fillTemplateXlsx: fillTemplateXlsx,
    openDailyReportModal: openDailyReportModal
  };
})(window);
