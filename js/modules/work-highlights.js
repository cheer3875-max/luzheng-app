(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 清洗非负整数/金额。
   * @param {unknown} v - 原始值
   * @param {boolean} [decimal=false] - 是否保留两位小数
   * @returns {number}
   */
  function safeNum(v, decimal) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return decimal
      ? App.Utils && App.Utils.roundMoney
        ? App.Utils.roundMoney(n)
        : Math.round(n * 100) / 100
      : Math.floor(n);
  }

  function fmtMoney(n) {
    if (App.Utils && typeof App.Utils.formatMoney === "function") {
      return App.Utils.formatMoney(n);
    }
    return safeNum(n, true).toFixed(2);
  }

  function fmtKm(n) {
    const v = Math.round(safeNum(n, true) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  function getPrevMonth(monthStr) {
    const m = String(monthStr || "").match(/^(\d{4})-(\d{2})$/);
    if (!m) return "";
    let y = Number(m[1]);
    let mo = Number(m[2]) - 1;
    if (mo <= 0) {
      y -= 1;
      mo = 12;
    }
    return y + "-" + String(mo).padStart(2, "0");
  }

  function toDateStr(raw) {
    if (!raw) return "";
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return App.Utils && App.Utils.formatDateOnly
        ? App.Utils.formatDateOnly(new Date(raw))
        : new Date(raw).toISOString().slice(0, 10);
    }
    const m = String(raw).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) {
      return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
    }
    return "";
  }

  function parseKmValue(text) {
    if (!text) return null;
    if (App.Utils && typeof App.Utils.parseExactStake === "function") {
      const v = App.Utils.parseExactStake(text);
      if (v !== null && Number.isFinite(v)) return v;
    }
    const m = String(text).match(/K?(\d{3,4})\s*\+\s*(\d{1,3})/i);
    if (m) {
      return Number(m[1]) + Number(m[2].padEnd(3, "0").slice(0, 3)) / 1000;
    }
    return null;
  }

  function extractDirectionLabel(text) {
    const s = String(text || "");
    const m = s.match(/(广州方向|广西方向|双向|上行|下行|南行|北行|怀集方向)/);
    if (!m) return "";
    if (App.Utils && typeof App.Utils.normalizeDirection === "function") {
      return App.Utils.normalizeDirection(m[1]);
    }
    return m[1];
  }

  /**
   * 导出文本隐私脱敏（仅作用于导出文本，不改动本地原始台账）：
   * - 18/15 位身份证号：保留前4后4
   * - 11 位手机号：138****1234
   * - 车牌号：保留省+市+首字符，其余掩码（如 粤H9****）
   * - 常见人员称谓后的姓名（当事人/安全员/负责人/司机/联系人/巡查员/记录人/姓名）及个人姓名班组
   * @param {string} text
   * @param {boolean} [enabled=true]
   * @returns {string}
   */
  function sanitizeExportText(text, enabled) {
    const raw = String(text || "");
    if (enabled === false) return raw;
    let out = raw;
    // 1. 身份证号（18位/15位）
    out = out.replace(/\b(\d{4})\d{10,11}(\d{3}[\dXx])\b/g, "$1**********$2");
    // 2. 11位手机号
    out = out.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, "$1****$2");
    // 3. 车牌号后段掩码
    out = out.replace(
      /([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9])([A-Z0-9]{3,5}(?:挂|学|警)?)/g,
      "$1****"
    );
    // 4. 角色词后人名掩码（如 当事人陈文彬 -> 当事人陈**；安全员:张三 -> 安全员:张*）
    out = out.replace(
      /(当事人|安全员|负责人|司机|联系人|巡查员|记录人|姓名)([:：\s]*)([\u4e00-\u9fa5])([\u4e00-\u9fa5]{1,3})/g,
      function (_, role, sep, first, rest) {
        return role + sep + first + "*".repeat(rest.length);
      }
    );
    // 5. 个人姓名命名的班组（如 潘晓东班组 -> 潘**班组），保留 A班/一中队等非人名
    out = out.replace(/([\u4e00-\u9fa5])([\u4e00-\u9fa5]{1,2})(班组)/g, function (m, first, rest, suf) {
      if (/^(机动|巡查|路政|值班|应急|一|二|三|四|全|本|各)$/.test(first + rest)) return m;
      return first + "*".repeat(rest.length) + suf;
    });
    return out;
  }

  /**
   * 收集全量已归档班次（合并 shiftHistory 与历史 shiftLogs，按时间倒序）。
   * @returns {Array<object>}
   */
  function collectAllShiftHistory() {
    const data = App.getData ? App.getData() : {};
    const sm = App.Modules && App.Modules["shift-stats"];
    const rawHistory = Array.isArray(data.shiftHistory) ? data.shiftHistory.slice() : [];
    const seen = new Set(rawHistory.map(function (x) { return x && x.id; }).filter(Boolean));
    const shiftNames = { morning: "早班", middle: "中班", night: "晚班" };

    const legacy = (Array.isArray(data.shiftLogs) ? data.shiftLogs : [])
      .filter(function (lg) { return lg && (!lg.id || !seen.has(lg.id)); })
      .map(function (lg) {
        const ds = sm && sm.normalizeDailySummary ? sm.normalizeDailySummary(lg) : lg.dailySummary || {};
        const km = sm && sm.calculateMileageSummary ? sm.calculateMileageSummary(lg).total : safeNum(lg.totalDistance, true);
        return {
          id: lg.id || "legacy_" + (lg.date || "") + "_" + (lg.shiftKey || ""),
          date: lg.date || "",
          shiftKey: lg.shiftKey || "morning",
          shiftName: shiftNames[lg.shiftKey] || "当班",
          crewName: lg.crewName || "历史班次",
          totalDistance: km,
          dailySummary: ds,
          stats23: lg.stats23 || null,
          obstacleHits: Array.isArray(lg.obstacleHits) ? lg.obstacleHits : [],
          rushGateLogs: Array.isArray(lg.rushGateLogs) ? lg.rushGateLogs : [],
          handoverNote: String(lg.handoverNote || "").trim(),
          createdAt: Number(lg.createdAt) || Number(lg.updatedAt) || new Date(lg.date || Date.now()).getTime() || 0
        };
      });

    return rawHistory.concat(legacy).sort(function (a, b) {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) return db.localeCompare(da);
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
  }

  /**
   * 汇总一组班次的核心指标（兼容 dailySummary 与 stats23）。
   * @param {Array<object>} shifts - 班次列表
   * @returns {object}
   */
  function aggregateShifts(shifts) {
    const agg = {
      shiftCount: shifts.length,
      morningCount: 0,
      middleCount: 0,
      nightCount: 0,
      totalKm: 0,
      roadObstacles: 0,
      constructionChecked: 0,
      constructionCorrected: 0,
      stopWorkNotices: 0,
      serviceAreaChecks: 0,
      serviceAreaNotices: 0,
      bridgeChecks: 0,
      bridgeDebrisCleared: 0,
      compAmount: 0,
      compCases: 0,
      insuranceCases: 0,
      accidents: 0,
      legalDocs: 0,
      rushGateCount: 0,
      facilityDefects: 0,
      shoulderVehicleRemoved: 0,
      pedestriansRemoved: 0,
      pedestriansRemovedTimes: 0,
      brokenVehicleHelped: 0,
      obstacleHitLogs: [],
      rushGateLogs: [],
      byShiftLoad: {
        morning: { label: "早班", shifts: 0, obstacles: 0, persuade: 0, rushGate: 0, help: 0, total: 0 },
        middle: { label: "中班", shifts: 0, obstacles: 0, persuade: 0, rushGate: 0, help: 0, total: 0 },
        night: { label: "晚班", shifts: 0, obstacles: 0, persuade: 0, rushGate: 0, help: 0, total: 0 }
      }
    };

    shifts.forEach(function (h) {
      if (!h) return;
      const sk = h.shiftKey === "middle" || h.shiftKey === "night" ? h.shiftKey : "morning";
      if (sk === "morning") agg.morningCount += 1;
      else if (sk === "middle") agg.middleCount += 1;
      else agg.nightCount += 1;

      const ds = h.dailySummary || {};
      const st = h.stats23 || {};
      const km = safeNum(st.巡查总里程km !== undefined ? st.巡查总里程km : h.totalDistance, true);
      const obs = safeNum(st.处理路面障碍物处 !== undefined ? st.处理路面障碍物处 : ds.roadObstacles);
      const rush = safeNum(st.冲卡车处置次 !== undefined ? st.冲卡车处置次 : ds.rushGateCount);
      const shoulder = safeNum(st.劝离路肩停放车辆 !== undefined ? st.劝离路肩停放车辆 : ds.shoulderVehicleRemoved);
      const pedTimes = safeNum(st.劝离行人次 !== undefined ? st.劝离行人次 : ds.pedestriansRemovedTimes);
      const pedPeople = safeNum(st.劝离行人人 !== undefined ? st.劝离行人人 : ds.pedestriansRemoved);
      const help = safeNum(st.帮助救障车次 !== undefined ? st.帮助救障车次 : ds.brokenVehicleHelped);
      const insCases = safeNum(st.保险案件宗数 !== undefined ? st.保险案件宗数 : ds.insuranceCases);

      agg.totalKm += km;
      agg.roadObstacles += obs;
      agg.constructionChecked += safeNum(st.检查施工点个 !== undefined ? st.检查施工点个 : ds.constructionChecked);
      agg.constructionCorrected += safeNum(st.纠正施工违规次 !== undefined ? st.纠正施工违规次 : ds.constructionCorrected);
      agg.stopWorkNotices += safeNum(st.开停工整改通知书 !== undefined ? st.开停工整改通知书 : ds.stopWorkNotices);
      agg.serviceAreaChecks += safeNum(st.检查服务区);
      agg.serviceAreaNotices += safeNum(st.发送服务区整改通知 !== undefined ? st.发送服务区整改通知 : ds.serviceAreaNotices);
      agg.bridgeChecks += safeNum(st.检查桥涵次 !== undefined ? st.检查桥涵次 : ds.bridgeChecks);
      agg.bridgeDebrisCleared += safeNum(st.清理桥下杂物 !== undefined ? st.清理桥下杂物 : ds.bridgeDebrisCleared);
      agg.compAmount = safeNum(agg.compAmount + safeNum(st.路产赔补偿元 !== undefined ? st.路产赔补偿元 : ds.compensationAmount, true), true);
      agg.compCases += safeNum(st.路产赔补偿宗 !== undefined ? st.路产赔补偿宗 : ds.compensationCases);
      agg.insuranceCases += insCases;
      agg.accidents += safeNum(st.交通事故宗 !== undefined ? st.交通事故宗 : ds.accidentTotal);
      agg.legalDocs += safeNum(st.发出法律文书份 !== undefined ? st.发出法律文书份 : ds.legalDocsIssued);
      agg.rushGateCount += rush;
      agg.facilityDefects += safeNum(st.报修缺陷处数 !== undefined ? st.报修缺陷处数 : ds.facilityDefects);
      agg.shoulderVehicleRemoved += shoulder;
      agg.pedestriansRemoved += pedPeople;
      agg.pedestriansRemovedTimes += pedTimes;
      agg.brokenVehicleHelped += help;

      const bucket = agg.byShiftLoad[sk];
      const persuade = shoulder + (pedTimes || pedPeople);
      bucket.shifts += 1;
      bucket.obstacles += obs;
      bucket.persuade += persuade;
      bucket.rushGate += rush;
      bucket.help += help;
      bucket.total += obs + persuade + rush + help;

      (Array.isArray(h.obstacleHits) ? h.obstacleHits : []).forEach(function (o) {
        if (o && (o.plate || o.stake || o.note || o.obstacle)) {
          agg.obstacleHitLogs.push(Object.assign({ date: h.date, shiftName: h.shiftName }, o));
        }
      });
      (Array.isArray(h.rushGateLogs) ? h.rushGateLogs : []).forEach(function (r) {
        if (r && (r.plate || r.station || r.vehicleDesc)) {
          agg.rushGateLogs.push(Object.assign({ date: h.date, shiftName: h.shiftName }, r));
        }
      });
    });

    agg.totalKm = Math.round(agg.totalKm * 10) / 10;
    return agg;
  }

  function classifyIssueCategory(it) {
    const tags = [].concat(Array.isArray(it.eventTypes) ? it.eventTypes : [], Array.isArray(it.autoTags) ? it.autoTags : []);
    const text = tags.join(" ") + " " + String(it.description || "") + " " + String(it.note || "");
    if (/路面病害|坑槽|裂缝|沉陷|伸缩缝|积水|油污/.test(text)) return "路面病害";
    if (/桥下|涵洞|桥墩|泄水孔/.test(text)) return "桥下隐患";
    if (/停工|施工整改|回执|涉路施工/.test(text)) return "停工/整改回执";
    if (/设施|护栏|隔离栅|刺铁丝|编织网|排水沟|瓷砖|标志|标牌|报修|缺陷/.test(text) || it.countAsDefectReport || it.repairNo) return "设施缺陷/报修";
    if (/服务区/.test(text)) return "服务区整改";
    if (/事故|赔补|路产/.test(text)) return "事故/路产跟进";
    return "其他未闭环";
  }

  function extractContractorName(site) {
    if (!site) return "";
    const direct = String(site.company || "").trim();
    if (direct) return direct;
    const raw = String(site.contractor || "").trim();
    if (!raw) return "";
    const cleaned = raw
      .replace(/安全员[:：]?.*$/i, "")
      .replace(/1[3-9]\d{9}/g, "")
      .replace(/[\s,，;；]+$/, "")
      .trim();
    return cleaned;
  }

  function detectConstructionRisks(site, tunnels) {
    const text = [site.title, site.lane, site.schedule, site.workType, site.note, site.stake].filter(Boolean).join(" ");
    const flags = {
      fastLane: /超车道|第一车道|快车道|主车道封闭/.test(text),
      night: /夜间|夜班|通宵|2[0-3]:\d{2}|0[0-5]:\d{2}/.test(text),
      overnight: /过夜|跨夜|长期占道|连续作业/.test(text),
      tunnel: /隧道/.test(text)
    };
    if (!flags.tunnel && Array.isArray(tunnels) && tunnels.length > 0) {
      const km = parseKmValue(site.stake);
      if (km !== null) {
        flags.tunnel = tunnels.some(function (t) {
          return km >= t.startKm - 0.15 && km <= t.endKm + 0.15;
        });
      }
    }
    return flags;
  }

  /**
   * 综合分析当前周期（最近 6 班 / 指定自然月）全部业务台账，输出智能分析与汇报引擎报告。
   * @param {{mode?: "round6"|"month", crewFilter?: string, monthKey?: string, clusterKm?: number}} opts
   * @returns {object}
   */
  function analyzeWorkHighlights(opts) {
    const cfg = opts || {};
    const mode = cfg.mode === "month" ? "month" : (cfg.mode === "days30" ? "days30" : "round6");
    const crewFilter = cfg.crewFilter || "ALL";
    const monthKey = cfg.monthKey || toDateStr(Date.now()).slice(0, 7);
    const clusterKm = cfg.clusterKm === 2 ? 2 : 1;
    const data = App.getData ? App.getData() : {};

    const allShifts = collectAllShiftHistory();
    const crewScopedShifts =
      crewFilter === "ALL"
        ? allShifts
        : allShifts.filter(function (h) { return String(h.crewName || "") === crewFilter; });

    let curShifts = [];
    let prevShifts = [];
    let dateMin = "";
    let dateMax = "";
    let periodLabel = "";
    let prevLabel = "";

    if (mode === "round6") {
      curShifts = crewScopedShifts.slice(0, 6);
      prevShifts = crewScopedShifts.slice(6, 12);
      const dates = curShifts.map(function (s) { return s.date; }).filter(Boolean).sort();
      dateMin = dates[0] || "";
      dateMax = dates[dates.length - 1] || "";
      periodLabel =
        (crewFilter === "ALL" ? "全中队" : crewFilter) +
        " · 最近 " +
        curShifts.length +
        " 个归档班次" +
        (dateMin ? "（" + dateMin + (dateMax && dateMax !== dateMin ? " ~ " + dateMax : "") + "）" : "");
      prevLabel = "上一轮班（" + prevShifts.length + " 班）";
    } else if (mode === "days30") {
      const nowTs = Date.now();
      dateMax = toDateStr(nowTs);
      dateMin = toDateStr(nowTs - 29 * 86400000);
      const prevMax = toDateStr(nowTs - 30 * 86400000);
      const prevMin = toDateStr(nowTs - 59 * 86400000);
      curShifts = crewScopedShifts.filter(function (h) { return h.date >= dateMin && h.date <= dateMax; });
      prevShifts = crewScopedShifts.filter(function (h) { return h.date >= prevMin && h.date <= prevMax; });
      periodLabel = (crewFilter === "ALL" ? "全中队" : crewFilter) + " · 近 30 天全量研判（" + dateMin + " ~ " + dateMax + "）";
      prevLabel = "前 30 天";
    } else {
      const prevMonth = getPrevMonth(monthKey);
      curShifts = crewScopedShifts.filter(function (h) { return String(h.date || "").indexOf(monthKey) === 0; });
      prevShifts = crewScopedShifts.filter(function (h) { return String(h.date || "").indexOf(prevMonth) === 0; });
      dateMin = monthKey + "-01";
      dateMax = monthKey + "-31";
      periodLabel = (crewFilter === "ALL" ? "全中队" : crewFilter) + " · " + monthKey + " 月度复盘";
      prevLabel = prevMonth;
    }

    const curAgg = aggregateShifts(curShifts);
    const prevAgg = aggregateShifts(prevShifts);

    function inDateRange(dStr) {
      if (!dStr) return false;
      if (mode === "month") return dStr.indexOf(monthKey) === 0;
      if (!dateMin || !dateMax) return false;
      return dStr >= dateMin && dStr <= dateMax;
    }

    function matchIssueCrew(it) {
      if (crewFilter === "ALL") return true;
      const team = String(it.shiftTeam || it.crewName || "").trim();
      return !team || team === crewFilter;
    }

    // 1. 事件跟踪
    const allIssues = Array.isArray(data.issues) ? data.issues : [];
    const scopedIssues = allIssues.filter(function (it) { return it && matchIssueCrew(it); });
    const periodIssues = scopedIssues.filter(function (it) {
      const cDate = toDateStr(it.createdAt);
      const clDate = toDateStr(it.closedAt);
      return inDateRange(cDate) || inDateRange(clDate);
    });
    const closedIssues = periodIssues.filter(function (it) {
      return it.status === "已闭环" || it.status === "已销号";
    });
    const onTimeClosed = closedIssues.filter(function (it) {
      if (!it.dueDate && !it.remindAt) return true;
      const dueStr = toDateStr(it.dueDate || it.remindAt);
      const clStr = toDateStr(it.closedAt || it.updatedAt);
      return !dueStr || !clStr || clStr <= dueStr;
    });
    const closeRate = periodIssues.length > 0 ? Math.round((closedIssues.length / periodIssues.length) * 100) : 0;

    // 2. 赔补偿记录（含涉保险统计）
    const periodComps = (Array.isArray(data.compensations) ? data.compensations : []).filter(function (c) {
      return c && inDateRange(c.shiftDate || toDateStr(c.createdAt));
    });
    const compRecordAmt = periodComps.reduce(function (s, c) { return safeNum(s + safeNum(c.totalAmount, true), true); }, 0);
    const effectiveCompAmt = Math.max(curAgg.compAmount, compRecordAmt);
    const effectiveCompCases = Math.max(curAgg.compCases, periodComps.length);
    const compInsCount = periodComps.filter(function (c) {
      return Boolean(c.involveInsurance || c.isInsurance || c.insurance || c.insuranceCase);
    }).length;
    const effectiveInsCases = Math.max(curAgg.insuranceCases, compInsCount);
    const topCompCase = periodComps
      .slice()
      .sort(function (a, b) { return safeNum(b.totalAmount, true) - safeNum(a.totalAmount, true); })[0] || null;

    // 3. 施工、桥下、建控区、服务区、通讯稿灵感
    const allSites = Array.isArray(data.constructionSites) ? data.constructionSites : [];
    const rectifyCases = [];
    allSites.forEach(function (site) {
      if (!site) return;
      (Array.isArray(site.rectifyLogs) ? site.rectifyLogs : []).forEach(function (r) {
        if (r && inDateRange(r.shiftDate || toDateStr(r.time))) {
          rectifyCases.push({
            stake: site.stake || "",
            direction: site.direction || "",
            title: site.title || "",
            contractor: extractContractorName(site),
            type: r.rectifyType || "施工整改",
            problem: r.problem || "",
            resolved: Boolean(r.resolved)
          });
        }
      });
    });

    const ubChecked = (Array.isArray(data.underBridgeSites) ? data.underBridgeSites : []).filter(function (s) {
      return s && inDateRange(toDateStr(s.lastCheckedAt));
    });
    const czReviewed = (data.controlZone && Array.isArray(data.controlZone.records) ? data.controlZone.records : []).filter(function (r) {
      return r && inDateRange(toDateStr(r.lastReviewedAt));
    });
    const periodIdeas = (Array.isArray(data.newsIdeas) ? data.newsIdeas : []).filter(function (n) {
      return n && inDateRange(toDateStr(n.createdAt || n.time));
    });

    // ==================== 诊断模块 1：多源全量空间热点聚类（融合事件/清障明细/桥涵/隧道/赔补/施工整改） ====================
    const clusterMap = {};
    const typeMap = {};
    const spatialEvents = []; // 用于施工周边次生风险与反复病害关联挖掘
    function resolveNearestLandmark(centerKm) {
      const lib = App.Data && App.Data.StakeLibrary;
      if (!lib || typeof lib.getSquadStakes !== "function") return "";
      const pts = lib.getSquadStakes("all", { coreOnly: true }) || [];
      let best = null;
      let minD = 1.6;
      pts.forEach(function (pt) {
        const pk = parseKmValue(pt.stake);
        if (pk === null) return;
        const d = Math.abs(pk - centerKm);
        if (d <= minD) {
          minD = d;
          best = pt.name;
        }
      });
      return best ? "近" + best : "";
    }

    function pushClusterPoint(rawStake, rawDir, typeName, weight) {
      const km = parseKmValue(rawStake);
      if (km === null) return;
      const w = Math.max(1, Number(weight) || 1);
      const dir = extractDirectionLabel(rawDir || rawStake) || "全幅/未标方向";
      const bucketStart = Math.floor(km / clusterKm) * clusterKm;
      const bucketEnd = bucketStart + clusterKm;
      const key = dir + "|K" + bucketStart + "~K" + bucketEnd;
      if (!clusterMap[key]) {
        const lm = resolveNearestLandmark(bucketStart + clusterKm * 0.5);
        clusterMap[key] = {
          key: key,
          direction: dir,
          rangeLabel: dir + " K" + bucketStart + "~K" + bucketEnd + (lm ? "（" + lm + "）" : ""),
          startKm: bucketStart,
          endKm: bucketEnd,
          count: 0,
          types: {}
        };
      }
      clusterMap[key].count += w;
      const tp = typeName || "一般事件";
      clusterMap[key].types[tp] = (clusterMap[key].types[tp] || 0) + w;
      spatialEvents.push({ km: km, dir: dir, type: tp, weight: w });
    }

    periodIssues.forEach(function (it) {
      const types = Array.isArray(it.eventTypes) && it.eventTypes.length > 0
        ? it.eventTypes
        : Array.isArray(it.autoTags) && it.autoTags.length > 0
          ? it.autoTags
          : [classifyIssueCategory(it)];
      types.forEach(function (tp) {
        if (tp) typeMap[tp] = (typeMap[tp] || 0) + 1;
      });
      pushClusterPoint(it.stake || it.description, it.stake || it.description, types[0], 1);
    });
    curAgg.obstacleHitLogs.forEach(function (o) {
      pushClusterPoint(o.stake || o.note, o.direction || o.stake, "撞障碍物", 1);
    });
    // 融合 v2.5.18+ 清障明细日志（luzheng_obstacle_logs_v1）与桥涵巡查异常日志（luzheng_bridge_logs_v1）
    let periodObstacleLogs = [];
    let periodBridgeLogs = [];
    try {
      const rawObsLogs = global.localStorage ? global.localStorage.getItem("luzheng_obstacle_logs_v1") : null;
      const parsedObs = rawObsLogs ? JSON.parse(rawObsLogs) : [];
      if (Array.isArray(parsedObs)) {
        periodObstacleLogs = parsedObs.filter(function (o) {
          if (!o) return false;
          const d = o.shiftDate || toDateStr(o.createdAt);
          return !dateMin || !dateMax || inDateRange(d);
        });
      }
      const rawBrLogs = global.localStorage ? global.localStorage.getItem("luzheng_bridge_logs_v1") : null;
      const parsedBr = rawBrLogs ? JSON.parse(rawBrLogs) : [];
      if (Array.isArray(parsedBr)) {
        periodBridgeLogs = parsedBr.filter(function (b) {
          if (!b) return false;
          const d = b.shiftDate || toDateStr(b.createdAt);
          return !dateMin || !dateMax || inDateRange(d);
        });
      }
    } catch (_) {}

    periodObstacleLogs.forEach(function (o) {
      const itemLabel = o.obstacleType ? ("清障·" + o.obstacleType) : "路面清障";
      const cnt = Math.max(1, Number(o.count) || 1);
      typeMap["路面清障"] = (typeMap["路面清障"] || 0) + cnt;
      pushClusterPoint(o.stake, o.direction || o.stake, itemLabel, cnt);
    });
    periodBridgeLogs.forEach(function (b) {
      if (b && b.hasIssue) {
        pushClusterPoint(b.stake, b.direction || b.stake, "桥涵异常", 1);
      }
    });
    periodComps.forEach(function (c) {
      pushClusterPoint(c.stake, c.direction || c.stake, "路产赔补/事故", 1);
    });
    rectifyCases.forEach(function (r) {
      pushClusterPoint(r.stake, r.direction || r.stake, r.type || "施工整改", 1);
    });
    (Array.isArray(data.tunnelChecks) ? data.tunnelChecks : []).forEach(function (tc) {
      if (tc && Array.isArray(tc.abnormalItems) && tc.abnormalItems.length > 0 && inDateRange(tc.checkedAt)) {
        pushClusterPoint(tc.stake, "双向", "隧道设施异常", 1);
      }
    });
    (Array.isArray(data.underBridgeSites) ? data.underBridgeSites : []).forEach(function (ub) {
      if (ub && ub.status === "存在隐患" && inDateRange(toDateStr(ub.lastCheckedAt || ub.updatedAt))) {
        pushClusterPoint(ub.stake, "双向", "桥下空间隐患", 1);
      }
    });

    const hotspotsClustered = Object.keys(clusterMap)
      .map(function (k) {
        const entry = clusterMap[k];
        const sortedTypes = Object.keys(entry.types)
          .map(function (t) { return { name: t, count: entry.types[t] }; })
          .sort(function (a, b) { return b.count - a.count; });
        return {
          rangeLabel: entry.rangeLabel,
          direction: entry.direction,
          count: entry.count,
          topType: sortedTypes[0] ? sortedTypes[0].name : "综合事件",
          typeSummary: sortedTypes.slice(0, 2).map(function (t) { return t.name + t.count + "起"; }).join(" / ")
        };
      })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);

    const topTypes = Object.keys(typeMap)
      .map(function (k) { return { name: k, count: typeMap[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);

    // 兼容旧版 topHotspots 字段
    const topHotspots = hotspotsClustered.map(function (h) {
      return { name: h.rangeLabel, count: h.count, topType: h.topType };
    });

    // ==================== 诊断模块 2：超期积压与跨部门协调单（闭环诊断） ====================
    const nowMs = Date.now();
    const unclosedIssues = scopedIssues.filter(function (it) {
      return it.status !== "已闭环" && it.status !== "已销号";
    });
    const backlogBuckets = { lt3: 0, d3_7: 0, d8_15: 0, d15p: 0 };
    const backlogCatMap = {};
    unclosedIssues.forEach(function (it) {
      const ts = Number(it.createdAt) || new Date(toDateStr(it.createdAt) || nowMs).getTime() || nowMs;
      const days = Math.max(0, Math.floor((nowMs - ts) / 86400000));
      if (days < 3) backlogBuckets.lt3 += 1;
      else if (days <= 7) backlogBuckets.d3_7 += 1;
      else if (days <= 15) backlogBuckets.d8_15 += 1;
      else backlogBuckets.d15p += 1;

      const cat = classifyIssueCategory(it);
      if (!backlogCatMap[cat]) {
        backlogCatMap[cat] = { category: cat, total: 0, overdue3: 0, maxDays: 0, samples: [] };
      }
      backlogCatMap[cat].total += 1;
      if (days >= 3) backlogCatMap[cat].overdue3 += 1;
      if (days > backlogCatMap[cat].maxDays) backlogCatMap[cat].maxDays = days;
      if (backlogCatMap[cat].samples.length < 2) {
        backlogCatMap[cat].samples.push({
          stake: it.stake || "",
          desc: String(it.description || "").slice(0, 28),
          days: days
        });
      }
    });
    const backlogRanking = Object.keys(backlogCatMap)
      .map(function (k) { return backlogCatMap[k]; })
      .sort(function (a, b) {
        if (b.overdue3 !== a.overdue3) return b.overdue3 - a.overdue3;
        return b.total - a.total;
      });
    const backlogDiag = {
      totalUnclosed: unclosedIssues.length,
      overdueTotal: backlogBuckets.d3_7 + backlogBuckets.d8_15 + backlogBuckets.d15p,
      buckets: backlogBuckets,
      ranking: backlogRanking
    };

    // ==================== 诊断模块 3：施工风险与违规单位画像 ====================
    const tunnels = App.Data && App.Data.StakeLibrary && typeof App.Data.StakeLibrary.getAllTunnels === "function"
      ? App.Data.StakeLibrary.getAllTunnels()
      : [];
    const periodSites = allSites.filter(function (s) {
      if (!s) return false;
      const d = toDateStr(s.date || s.workDate || s.createdAt || s.updatedAt);
      return !d || inDateRange(d) || s.entryStatus === "已进场";
    });
    const riskCounts = { fastLane: 0, night: 0, overnight: 0, tunnel: 0, anyHighRisk: 0 };
    const contractorViolMap = {};
    periodSites.forEach(function (s) {
      const f = detectConstructionRisks(s, tunnels);
      if (f.fastLane) riskCounts.fastLane += 1;
      if (f.night) riskCounts.night += 1;
      if (f.overnight) riskCounts.overnight += 1;
      if (f.tunnel) riskCounts.tunnel += 1;
      if (f.fastLane || f.night || f.overnight || f.tunnel) riskCounts.anyHighRisk += 1;
    });
    rectifyCases.forEach(function (r) {
      const u = r.contractor || "未填单位名称";
      if (!contractorViolMap[u]) {
        contractorViolMap[u] = { name: u, total: 0, stopCount: 0, rectifyCount: 0 };
      }
      contractorViolMap[u].total += 1;
      if (/停工/.test(r.type)) contractorViolMap[u].stopCount += 1;
      else contractorViolMap[u].rectifyCount += 1;
    });
    const topViolContractors = Object.keys(contractorViolMap)
      .map(function (k) { return contractorViolMap[k]; })
      .sort(function (a, b) { return b.total - a.total; })
      .slice(0, 3);

    // 读取前置审核拦截记录（若无字段则友好降级为 null）
    const auditLogs = Array.isArray(data.auditLogs)
      ? data.auditLogs.filter(function (x) { return x && inDateRange(toDateStr(x.createdAt || x.date)); })
      : null;
    const constructionDiag = {
      siteCount: periodSites.length,
      highRiskCount: riskCounts.anyHighRisk,
      highRiskPct: periodSites.length > 0 ? Math.round((riskCounts.anyHighRisk / periodSites.length) * 100) : 0,
      riskCounts: riskCounts,
      topViolContractors: topViolContractors,
      auditInterceptCount: auditLogs ? auditLogs.length : null
    };

    // ==================== 诊断模块 4：时段与负荷规律（纯 CSS/SVG 图表数据） ====================
    const recent6Mileage = curShifts
      .slice(0, 6)
      .reverse()
      .map(function (h) {
        const st = h.stats23 || {};
        const km = safeNum(st.巡查总里程km !== undefined ? st.巡查总里程km : h.totalDistance, true);
        const sk = h.shiftKey || "morning";
        const anomaly =
          (sk === "morning" && (km < 100 || km > 500)) ||
          (sk !== "morning" && (km <= 0 || km > 500));
        return {
          label: (h.date ? h.date.slice(5) : "班次") + " " + (h.shiftName || ""),
          shortDate: h.date ? h.date.slice(5) : "",
          shiftName: h.shiftName || "",
          shiftKey: sk,
          km: km,
          anomaly: anomaly,
          anomalyReason: km <= 0 ? "未填里程" : km < 100 ? "低于100km" : km > 500 ? "高于500km" : ""
        };
      });
    const loadDiag = {
      byShift: [curAgg.byShiftLoad.morning, curAgg.byShiftLoad.middle, curAgg.byShiftLoad.night],
      backlogDist: backlogRanking.slice(0, 5).map(function (b) {
        return { label: b.category, count: b.total };
      }),
      recent6Mileage: recent6Mileage
    };

    // ==================== 诊断模块 5：数据完整性自检 ====================
    const integrityChecks = [];
    if (mode === "round6" && curShifts.length > 0 && curShifts.length < 6) {
      integrityChecks.push({
        level: "info",
        title: "归档班次不足 6 班",
        detail: "当前仅归档 " + curShifts.length + " 班，统计为阶段性汇总。"
      });
    } else if (mode === "month" && curShifts.length > 0) {
      const distinctDays = new Set(curShifts.map(function (s) { return s.date; }).filter(Boolean)).size;
      if (curShifts.length < distinctDays * 2) {
        integrityChecks.push({
          level: "warning",
          title: "可能存在漏归档班次",
          detail: "涉及 " + distinctDays + " 个执勤日但仅归档 " + curShifts.length + " 班，请核对交班归档是否遗漏。"
        });
      }
    }
    const zeroKmShifts = curShifts.filter(function (h) {
      const st = h.stats23 || {};
      return safeNum(st.巡查总里程km !== undefined ? st.巡查总里程km : h.totalDistance, true) <= 0;
    });
    if (zeroKmShifts.length > 0) {
      integrityChecks.push({
        level: "warning",
        title: zeroKmShifts.length + " 个班次未填巡查里程",
        detail: "含 " + zeroKmShifts.slice(0, 3).map(function (s) { return (s.date || "") + (s.shiftName || ""); }).join("、") + "，会导致总里程偏低。"
      });
    }
    const unteamedIssues = allIssues.filter(function (it) {
      return it && !String(it.shiftTeam || it.crewName || "").trim();
    }).length;
    if (unteamedIssues > 0) {
      integrityChecks.push({
        level: "info",
        title: unteamedIssues + " 条历史事件未标注归属班组",
        detail: "按班组筛选时默认兼容展示，建议在事件编辑中补齐归属班组。"
      });
    }
    // 服务区单侧漏查检测
    const saLogs = (Array.isArray(data.serviceAreaLogs) ? data.serviceAreaLogs : []).filter(function (l) {
      return l && inDateRange(l.shiftDate || toDateStr(l.createdAt));
    });
    const saSideMap = {};
    saLogs.forEach(function (l) {
      if (!l.areaName || !l.side) return;
      const k = (l.shiftDate || "") + "|" + (l.shiftKey || "") + "|" + l.areaName;
      if (!saSideMap[k]) saSideMap[k] = new Set();
      saSideMap[k].add(String(l.side));
    });
    const singleSideKeys = Object.keys(saSideMap).filter(function (k) { return saSideMap[k].size === 1; });
    if (singleSideKeys.length > 0) {
      integrityChecks.push({
        level: "warning",
        title: "发现 " + singleSideKeys.length + " 次服务区仅单侧登记",
        detail: "部分班次仅记录了南区或北区单侧检查，如双侧已查请留意口径同步。"
      });
    }

    // ==================== 诊断模块 6：试运行交接班运行质量评估 ====================
    const shiftOrderRank = { night: 0, morning: 1, middle: 2 };
    const shiftOrderLabel = { night: "晚班", morning: "早班", middle: "中班" };
    const distinctDates = Array.from(new Set(curShifts.map(function (s) { return s.date; }).filter(Boolean))).sort();
    const expectedShiftSlots = distinctDates.length * 3;
    const archivedSlotSet = new Set();
    const crewCountMap = {};
    curShifts.forEach(function (s) {
      if (s && s.date && s.shiftKey) archivedSlotSet.add(s.date + "|" + s.shiftKey);
      const cn = String((s && s.crewName) || "未标注班组").trim();
      crewCountMap[cn] = (crewCountMap[cn] || 0) + 1;
    });
    const missingSlots = [];
    distinctDates.forEach(function (d) {
      ["night", "morning", "middle"].forEach(function (sk) {
        if (!archivedSlotSet.has(d + "|" + sk)) {
          missingSlots.push(d.slice(5) + " " + shiftOrderLabel[sk]);
        }
      });
    });
    // 里程连续性检测（按时间正序比对同巡查车相邻班次 endKm vs startKm）
    const orderedShifts = curShifts.slice().sort(function (a, b) {
      const dc = String(a.date || "").localeCompare(String(b.date || ""));
      if (dc !== 0) return dc;
      return (shiftOrderRank[a.shiftKey] || 0) - (shiftOrderRank[b.shiftKey] || 0);
    });
    const kmGaps = [];
    const lastEndByPlate = {};
    orderedShifts.forEach(function (s) {
      const vehs = Array.isArray(s.vehicles) ? s.vehicles : [];
      const p0 = vehs.find(function (v) { return v && v.role !== "mobile" && v.name; }) || vehs[0];
      if (!p0 || !p0.name) return;
      const plate = String(p0.name).trim().toUpperCase();
      const sKm = Number(p0.startKm);
      const eKm = Number(p0.endKm);
      const prev = lastEndByPlate[plate];
      if (prev && Number.isFinite(sKm) && sKm > 0 && Number.isFinite(prev.endKm) && prev.endKm > 0) {
        const diff = Math.round((sKm - prev.endKm) * 10) / 10;
        if (Math.abs(diff) > 2) {
          kmGaps.push({
            plate: plate,
            fromLabel: prev.date.slice(5) + (shiftOrderLabel[prev.shiftKey] || ""),
            toLabel: (s.date || "").slice(5) + (shiftOrderLabel[s.shiftKey] || ""),
            diff: diff
          });
        }
      }
      if (Number.isFinite(eKm) && eKm > 0) {
        lastEndByPlate[plate] = { endKm: eKm, date: s.date || "", shiftKey: s.shiftKey || "" };
      }
    });
    let obsDetailCount = 0;
    let brDetailCount = 0;
    try {
      const oRaw = global.localStorage ? global.localStorage.getItem("luzheng_obstacle_logs_v1") : null;
      const bRaw = global.localStorage ? global.localStorage.getItem("luzheng_bridge_logs_v1") : null;
      obsDetailCount = oRaw ? (JSON.parse(oRaw) || []).length : 0;
      brDetailCount = bRaw ? (JSON.parse(bRaw) || []).length : 0;
    } catch (_) {}
    const archiveRate = expectedShiftSlots > 0 ? Math.round((archivedSlotSet.size / expectedShiftSlots) * 100) : 0;
    const trialQuality = {
      expectedSlots: expectedShiftSlots,
      archivedSlots: archivedSlotSet.size,
      archiveRate: archiveRate,
      missingSlots: missingSlots,
      kmGaps: kmGaps,
      crewCounts: Object.keys(crewCountMap).map(function (k) { return { crew: k, count: crewCountMap[k] }; }).sort(function (a, b) { return b.count - a.count; }),
      obsDetailCount: obsDetailCount,
      brDetailCount: brDetailCount
    };

    // ==================== 诊断模块 7：多源交叉关联研判与靶向巡查建议（AI 规则推理引擎） ====================
    const correlations = [];
    const dispatchDirectives = [];

    // 7.1 施工区周边 ±1.5km 次生风险关联检测
    const activeLaneSites = allSites.filter(function (s) {
      return s && s.status !== "已结束" && !s.isNonLane && parseKmValue(s.stake) !== null;
    });
    activeLaneSites.forEach(function (s) {
      const sKm = parseKmValue(s.stake);
      const sDir = extractDirectionLabel(s.direction || s.stake);
      const nearby = spatialEvents.filter(function (ev) {
        if (ev.type === "施工整改" || ev.type === "停工整改") return false;
        const dirMatch = !sDir || sDir === "双向" || ev.dir === "全幅/未标方向" || ev.dir === sDir;
        return dirMatch && Math.abs(ev.km - sKm) <= 1.5;
      });
      const nearSum = nearby.reduce(function (acc, x) { return acc + x.weight; }, 0);
      if (nearSum >= 2) {
        correlations.push({
          tag: "施工次生风险",
          tone: "danger",
          text: "在施点「" + (s.stake || "") + " " + (s.title || "施工") + "」周边 1.5km 内伴发 " + nearSum + " 起事件/清障，建议核查上游过渡区锥桶与警示标志。"
        });
        dispatchDirectives.push("重点核查 " + (s.stake || "") + "（" + (s.title || "占道施工") + "）上游缓冲区布控与夜间反光锥桶。");
      }
    });

    // 7.2 重复清障 / 反复病害区间识别（同 1km 同类型 ≥ 2 次）
    Object.keys(clusterMap).forEach(function (ck) {
      const entry = clusterMap[ck];
      Object.keys(entry.types).forEach(function (tp) {
        if (entry.types[tp] >= 2) {
          correlations.push({
            tag: "高频重复点",
            tone: "warning",
            text: entry.rangeLabel + " 同类「" + tp + "」重复出现 " + entry.types[tp] + " 次，建议排查脱落源头或联合养护复核修复质量。"
          });
        }
      });
    });

    // 7.3 方向不对称与班次负荷峰值挖掘
    const dirStats = {};
    spatialEvents.forEach(function (ev) {
      if (ev.dir && ev.dir !== "全幅/未标方向" && ev.dir !== "双向") {
        dirStats[ev.dir] = (dirStats[ev.dir] || 0) + ev.weight;
      }
    });
    const dirKeys = Object.keys(dirStats).sort(function (a, b) { return dirStats[b] - dirStats[a]; });
    const dirTotal = dirKeys.reduce(function (s, k) { return s + dirStats[k]; }, 0);
    if (dirKeys.length >= 2 && dirTotal >= 4) {
      const topDir = dirKeys[0];
      const topDirPct = Math.round((dirStats[topDir] / dirTotal) * 100);
      if (topDirPct >= 65) {
        correlations.push({
          tag: "方向偏态分布",
          tone: "info",
          text: topDir + "风险事件占比达 " + topDirPct + "%（" + dirStats[topDir] + "/" + dirTotal + " 起），显著高于对向车道。"
        });
        dispatchDirectives.push("巡查力量向「" + topDir + "」倾斜（近期占比 " + topDirPct + "%），途经重点桥梁隧道降速观察。");
      }
    }

    const shiftLoadsSorted = [curAgg.byShiftLoad.morning, curAgg.byShiftLoad.middle, curAgg.byShiftLoad.night]
      .filter(function (s) { return s && s.shifts > 0 && s.total > 0; })
      .map(function (s) { return { label: s.label, perShift: Math.round((s.total / s.shifts) * 10) / 10, total: s.total }; })
      .sort(function (a, b) { return b.perShift - a.perShift; });
    if (shiftLoadsSorted.length > 0 && shiftLoadsSorted[0].perShift >= 1.5) {
      correlations.push({
        tag: "高峰班次识别",
        tone: "primary",
        text: shiftLoadsSorted[0].label + "班均现场处置达 " + shiftLoadsSorted[0].perShift + " 宗（累计 " + shiftLoadsSorted[0].total + " 宗），为外业处警最高峰班次。"
      });
    }

    // 7.4 责任部门未闭环催办矩阵
    const deptMap = {};
    unclosedIssues.forEach(function (it) {
      const dept = String(it.responsibleDept || it.dept || (it.countAsDefectReport || it.repairNo ? "日常养护" : "待分派部门")).trim();
      const ts = Number(it.createdAt) || nowMs;
      const days = Math.max(0, Math.floor((nowMs - ts) / 86400000));
      if (!deptMap[dept]) deptMap[dept] = { dept: dept, total: 0, overdue3: 0, maxDays: 0 };
      deptMap[dept].total += 1;
      if (days >= 3) deptMap[dept].overdue3 += 1;
      if (days > deptMap[dept].maxDays) deptMap[dept].maxDays = days;
    });
    const deptBacklog = Object.keys(deptMap)
      .map(function (k) { return deptMap[k]; })
      .sort(function (a, b) { return (b.overdue3 - a.overdue3) || (b.total - a.total); });

    if (hotspotsClustered[0]) {
      dispatchDirectives.unshift("加密巡查高发热点：" + hotspotsClustered[0].rangeLabel + "（近期累计 " + hotspotsClustered[0].count + " 起，主发 " + hotspotsClustered[0].topType + "）。");
    }
    if (deptBacklog[0] && deptBacklog[0].overdue3 > 0) {
      dispatchDirectives.push("优先发函/发群催办「" + deptBacklog[0].dept + "」超期未闭环事项 " + deptBacklog[0].overdue3 + " 项（最长滞留 " + deptBacklog[0].maxDays + " 天）。");
    }
    if (dispatchDirectives.length === 0) {
      dispatchDirectives.push("保持常态化均衡巡查，重点做好服务区双侧打卡与在施占道作业锥桶规范核查。");
    }

    // 综合运行健康度指数（0~100 分）
    let healthScore = 100;
    if (periodIssues.length > 0) {
      healthScore -= Math.round(Math.max(0, (85 - closeRate) * 0.35));
    }
    healthScore -= Math.min(22, backlogBuckets.d8_15 * 3 + backlogBuckets.d15p * 5);
    healthScore -= Math.min(15, zeroKmShifts.length * 4 + kmGaps.length * 3);
    if (expectedShiftSlots > 0 && archiveRate < 90) {
      healthScore -= Math.min(15, Math.round((90 - archiveRate) * 0.3));
    }
    healthScore = Math.max(35, Math.min(100, healthScore));
    const healthGrade = healthScore >= 88 ? "优秀" : (healthScore >= 72 ? "稳健" : "需重点关注");

    const smartInsights = {
      healthScore: healthScore,
      healthGrade: healthGrade,
      correlations: correlations.slice(0, 5),
      deptBacklog: deptBacklog.slice(0, 5),
      dispatchDirectives: dispatchDirectives.slice(0, 4)
    };

    // ==================== 结论规则引擎（成效亮点 + 待改善风险） ====================
    const strengths = [];
    const risks = [];
    const highlights = [];

    if (curAgg.totalKm > 0) {
      const kmDiff = prevShifts.length > 0 ? curAgg.totalKm - prevAgg.totalKm : 0;
      const txt =
        "累计执勤 " + curAgg.shiftCount + " 班、安全巡查 " + fmtKm(curAgg.totalKm) + " 公里" +
        (curAgg.roadObstacles > 0 ? "，清理路面障碍物 " + curAgg.roadObstacles + " 处" : "") +
        (prevShifts.length > 0 && kmDiff > 50 ? "（较" + prevLabel + "增加 " + fmtKm(kmDiff) + " 公里）" : "") + "。";
      strengths.push(txt);
      highlights.push({ tag: "巡查保畅有力", detail: txt });
    }
    if (curAgg.constructionChecked > 0 || curAgg.constructionCorrected > 0 || curAgg.stopWorkNotices > 0) {
      const strict = curAgg.stopWorkNotices > 0 || curAgg.constructionCorrected > 0;
      const txt =
        "累计检查涉路施工点 " + curAgg.constructionChecked + " 个" +
        (curAgg.constructionCorrected > 0 ? "，开具整改通知书 " + curAgg.constructionCorrected + " 份" : "") +
        (curAgg.stopWorkNotices > 0 ? "，下发停工整改通知书 " + curAgg.stopWorkNotices + " 份" : "") + "。";
      strengths.push(txt);
      highlights.push({ tag: strict ? "涉路施工严管敢较真" : "施工现场规范盯防", detail: txt });
    }
    if (effectiveCompCases > 0 || effectiveCompAmt > 0) {
      const txt =
        "办结路产赔补偿 " + effectiveCompCases + " 宗，挽回损失 ¥" + fmtMoney(effectiveCompAmt) +
        (effectiveInsCases > 0 ? "（含涉保险 " + effectiveInsCases + " 宗）" : "") +
        (topCompCase ? "，单笔最高 ¥" + fmtMoney(topCompCase.totalAmount) : "") + "。";
      strengths.push(txt);
      highlights.push({ tag: "路产路权高效维权", detail: txt });
    }
    if (periodIssues.length > 0 && closeRate >= 75) {
      const txt = "周期内事件闭环率达 " + closeRate + "%（" + closedIssues.length + "/" + periodIssues.length + " 起，按期 " + onTimeClosed.length + " 起），处置响应及时。";
      strengths.push(txt);
      highlights.push({ tag: "隐患快处快闭环", detail: txt });
    }
    if (ubChecked.length > 0 || curAgg.bridgeChecks > 0 || czReviewed.length > 0 || curAgg.serviceAreaNotices > 0) {
      const extras = [];
      if (ubChecked.length > 0) extras.push("排查桥下空间 " + ubChecked.length + " 座");
      else if (curAgg.bridgeChecks > 0) extras.push("检查桥涵 " + curAgg.bridgeChecks + " 次");
      if (czReviewed.length > 0) extras.push("复查建控区 " + czReviewed.length + " 处");
      if (curAgg.serviceAreaNotices > 0) extras.push("发服务区整改通知 " + curAgg.serviceAreaNotices + " 份");
      if (extras.length > 0) {
        highlights.push({ tag: "重点领域专项清患", detail: extras.join("，") + "。" });
      }
    }

    // 待改善风险规则
    if (periodIssues.length > 0 && closeRate < 60) {
      risks.push("事件闭环率偏低（仅 " + closeRate + "%），当前尚有 " + backlogDiag.totalUnclosed + " 项未闭环，需加快销号。");
    }
    if (backlogDiag.buckets.d15p > 0 || backlogDiag.overdueTotal >= 3) {
      risks.push(
        "存在超期积压：" + backlogDiag.overdueTotal + " 项滞留超过 3 天" +
        (backlogDiag.buckets.d15p > 0 ? "（其中 " + backlogDiag.buckets.d15p + " 项超 15 天）" : "") +
        (backlogRanking[0] ? "，积压最集中为「" + backlogRanking[0].category + "」。" : "。")
      );
    }
    if (hotspotsClustered.length > 0 && hotspotsClustered[0].count >= 2) {
      risks.push("路段风险集中：「" + hotspotsClustered[0].rangeLabel + "」高发 " + hotspotsClustered[0].count + " 起（主发：" + hotspotsClustered[0].topType + "），建议加密巡查。");
    }
    if (constructionDiag.highRiskPct >= 50 && constructionDiag.siteCount >= 2) {
      risks.push("高风险施工占比偏高（" + constructionDiag.highRiskPct + "%，涉超车道/夜间/过夜/隧道），须强化现场布控核查。");
    }
    if (zeroKmShifts.length > 0) {
      risks.push("台账存在 " + zeroKmShifts.length + " 班未填巡查里程，汇报前建议先补齐以免失真。");
    }

    // 典型案例池
    const cases = [];
    if (topCompCase) {
      cases.push("【路产赔补最高案】" + (topCompCase.stake || "") + " " + (topCompCase.plate || "涉事车辆") + "，挽回损失 ¥" + fmtMoney(topCompCase.totalAmount));
    }
    rectifyCases.slice(0, 3).forEach(function (r) {
      cases.push("【" + r.type + "】" + r.stake + " " + r.title + "：" + r.problem + (r.resolved ? "（已立改）" : ""));
    });
    curAgg.rushGateLogs.slice(0, 2).forEach(function (r) {
      cases.push("【冲卡处置】" + (r.date || "") + " " + (r.station || "") + " " + (r.plate || r.vehicleDesc || ""));
    });
    curAgg.obstacleHitLogs.slice(0, 2).forEach(function (o) {
      cases.push("【撞障碍物】" + (o.date || "") + " " + (o.stake || "") + " " + (o.obstacle || o.note || ""));
    });
    periodIdeas.slice(0, 3).forEach(function (n) {
      cases.push("【通讯稿灵感】" + (n.title || "未命名素材") + (n.category ? "（" + n.category + "）" : ""));
    });

    return {
      mode: mode,
      crewFilter: crewFilter,
      monthKey: monthKey,
      clusterKm: clusterKm,
      periodLabel: periodLabel,
      prevLabel: prevLabel,
      hasPrev: prevShifts.length > 0,
      curAgg: curAgg,
      prevAgg: prevAgg,
      effectiveCompAmt: effectiveCompAmt,
      effectiveCompCases: effectiveCompCases,
      effectiveInsCases: effectiveInsCases,
      issuesTotal: periodIssues.length,
      issuesClosed: closedIssues.length,
      closeRate: closeRate,
      ubCheckedCount: ubChecked.length,
      czReviewedCount: czReviewed.length,
      highlights: highlights,
      conclusions: { strengths: strengths, risks: risks },
      topHotspots: topHotspots,
      hotspotsClustered: hotspotsClustered,
      topTypes: topTypes,
      backlogDiag: backlogDiag,
      constructionDiag: constructionDiag,
      loadDiag: loadDiag,
      integrityChecks: integrityChecks,
      trialQuality: trialQuality,
      smartInsights: smartInsights,
      cases: cases
    };
  }

  /**
   * 构建 4 套场景化导出文本，并按 sanitize 开关执行隐私脱敏。
   * @param {object} rep - analyzeWorkHighlights 返回对象
   * @param {"brief"|"coordination"|"formal"|"ai"} style - 模板类型
   * @param {{sanitize?: boolean}} [opts]
   * @returns {string}
   */
  function buildExportText(rep, style, opts) {
    const sanitize = !opts || opts.sanitize !== false;
    const c = rep.curAgg;
    let rawText = "";

    if (style === "brief") {
      const lines = ["【路政工作简报｜" + rep.periodLabel + "】"];
      lines.push(
        "执勤 " + c.shiftCount + " 班（早" + c.morningCount + "/中" + c.middleCount + "/晚" + c.nightCount + "），" +
        "巡查 " + fmtKm(c.totalKm) + "km，清理障碍 " + c.roadObstacles + " 处，检查施工 " + c.constructionChecked + " 个，" +
        "事件闭环 " + rep.issuesClosed + "/" + rep.issuesTotal + "（" + rep.closeRate + "%），" +
        "路产赔补 " + rep.effectiveCompCases + " 宗/¥" + fmtMoney(rep.effectiveCompAmt) + "。"
      );
      if (rep.conclusions.strengths.length > 0) {
        lines.push("亮点：" + rep.conclusions.strengths.slice(0, 2).join(" "));
      }
      if (rep.conclusions.risks.length > 0) {
        lines.push("待跟进：" + rep.conclusions.risks[0]);
      }
      if (rep.hotspotsClustered.length > 0) {
        lines.push("高发区间：" + rep.hotspotsClustered.map(function (x) { return x.rangeLabel + "(" + x.count + "起)"; }).join("、"));
      }
      rawText = lines.join("\n");
    } else if (style === "coordination") {
      const b = rep.backlogDiag;
      const lines = ["【路政跨部门协调会催办单｜" + rep.periodLabel + "】", ""];
      lines.push("一、超期未闭环积压（共 " + b.totalUnclosed + " 项，超3天 " + b.overdueTotal + " 项）");
      lines.push("  分档：3-7天 " + b.buckets.d3_7 + " 项 ｜ 8-15天 " + b.buckets.d8_15 + " 项 ｜ >15天 " + b.buckets.d15p + " 项");
      if (b.ranking.length === 0) {
        lines.push("  当前无未闭环积压事项。");
      } else {
        b.ranking.forEach(function (item, idx) {
          const sampleStr = item.samples.map(function (s) { return (s.stake || "") + " " + s.desc + "（" + s.days + "天）"; }).join("；");
          lines.push("  " + (idx + 1) + ". " + item.category + "：" + item.total + " 项（超3天 " + item.overdue3 + " 项，最长 " + item.maxDays + " 天）" + (sampleStr ? " — " + sampleStr : ""));
        });
      }
      lines.push("", "二、高发桩号热点 Top 3（" + rep.clusterKm + "km 聚类）");
      if (rep.hotspotsClustered.length === 0) {
        lines.push("  本周期暂无可聚类桩号记录。");
      } else {
        rep.hotspotsClustered.forEach(function (h, i) {
          lines.push("  " + (i + 1) + ". " + h.rangeLabel + "：" + h.count + " 起（" + h.typeSummary + "）");
        });
      }
      lines.push("", "三、高频违规/整改施工单位 Top 3");
      const viols = rep.constructionDiag.topViolContractors;
      if (viols.length === 0) {
        lines.push("  本周期暂无施工整改/停工单位记录。");
      } else {
        viols.forEach(function (v, i) {
          lines.push("  " + (i + 1) + ". " + v.name + "：累计 " + v.total + " 次（整改 " + v.rectifyCount + " / 停工 " + v.stopCount + "）");
        });
      }
      rawText = lines.join("\n");
    } else if (style === "ai") {
      const b = rep.backlogDiag;
      const lines = [
        "你是一名资深高速公路路政管理业务骨干，请严格基于以下脱敏后的真实一线运行数据，撰写一篇面向公司/大队领导的工作汇报总结（要求：语言务实凝练、数据准确不虚构、突出保畅与治违成效、结尾提出可落地的下阶段措施）：",
        "",
        "### 基本周期",
        "- 统计范围：" + rep.periodLabel,
        "",
        "### 核心指标（Markdown 表）",
        "| 指标 | 数值 | 备注 |",
        "| --- | --- | --- |",
        "| 执勤班次 | " + c.shiftCount + " 班 | 早" + c.morningCount + " / 中" + c.middleCount + " / 晚" + c.nightCount + " |",
        "| 安全巡查里程 | " + fmtKm(c.totalKm) + " km | 清理障碍 " + c.roadObstacles + " 处 |",
        "| 施工监管 | " + c.constructionChecked + " 个 | 整改 " + c.constructionCorrected + " 份 / 停工 " + c.stopWorkNotices + " 份 / 高风险占比 " + rep.constructionDiag.highRiskPct + "% |",
        "| 事件闭环率 | " + rep.closeRate + "% | 已闭环 " + rep.issuesClosed + " / 总数 " + rep.issuesTotal + "，超3天积压 " + b.overdueTotal + " 项 |",
        "| 路产赔补偿 | ¥" + fmtMoney(rep.effectiveCompAmt) + " | " + rep.effectiveCompCases + " 宗（涉保险 " + rep.effectiveInsCases + " 宗） |",
        "| 专项与服务区 | 桥下 " + (rep.ubCheckedCount || c.bridgeChecks) + " / 建控 " + rep.czReviewedCount + " | 服务区整改通知 " + c.serviceAreaNotices + " 份 |",
        ""
      ];
      if (rep.conclusions.strengths.length > 0) {
        lines.push("### 成效亮点");
        rep.conclusions.strengths.forEach(function (s) { lines.push("- " + s); });
        lines.push("");
      }
      if (rep.conclusions.risks.length > 0) {
        lines.push("### 风险与待改善项");
        rep.conclusions.risks.forEach(function (r) { lines.push("- " + r); });
        lines.push("");
      }
      if (rep.hotspotsClustered.length > 0) {
        lines.push("### 高发桩号区间 Top 3");
        rep.hotspotsClustered.forEach(function (h, i) {
          lines.push((i + 1) + ". " + h.rangeLabel + "（" + h.count + " 起，主发：" + h.topType + "）");
        });
        lines.push("");
      }
      if (rep.cases.length > 0) {
        lines.push("### 典型案例素材");
        rep.cases.forEach(function (cs) { lines.push("- " + cs); });
      }
      rawText = lines.join("\n").trim();
    } else {
      // formal：结构化月度/轮班汇报总结
      const lines = ["【路政工作汇报总结】", "统计周期：" + rep.periodLabel, ""];
      lines.push("一、基本情况");
      lines.push(
        "本周期累计执勤 " + c.shiftCount + " 班（早班 " + c.morningCount + " 班、中班 " + c.middleCount + " 班、晚班 " + c.nightCount + " 班），" +
        "安全巡查 " + fmtKm(c.totalKm) + " 公里，清理路面障碍物 " + c.roadObstacles + " 处，检查涉路施工 " + c.constructionChecked + " 个，" +
        "跟进事件 " + rep.issuesTotal + " 起（闭环率 " + rep.closeRate + "%），办结路产赔补偿 " + rep.effectiveCompCases + " 宗（¥" + fmtMoney(rep.effectiveCompAmt) + "）。"
      );
      lines.push("", "二、工作亮点");
      if (rep.conclusions.strengths.length === 0) {
        lines.push("当前周期暂无可提炼的亮点数据。");
      } else {
        rep.conclusions.strengths.forEach(function (s, i) { lines.push((i + 1) + ". " + s); });
      }
      lines.push("", "三、风险与问题");
      if (rep.conclusions.risks.length === 0) {
        lines.push("本周期整体运行平稳，暂无突出风险积压。");
      } else {
        rep.conclusions.risks.forEach(function (r, i) { lines.push((i + 1) + ". " + r); });
      }
      lines.push("", "四、下一步计划");
      const plans = [];
      if (rep.hotspotsClustered.length > 0) {
        plans.push("针对 " + rep.hotspotsClustered.map(function (h) { return h.rangeLabel; }).join("、") + " 等高发区间加密巡查频次；");
      }
      if (rep.backlogDiag.overdueTotal > 0) {
        plans.push("逐项督办 " + rep.backlogDiag.overdueTotal + " 项超 3 天未闭环隐患，推动养护及相关单位限期销号；");
      }
      if (rep.constructionDiag.topViolContractors.length > 0) {
        plans.push("对高频整改施工单位开展进场前布控复核，严防涉路作业安全风险；");
      }
      if (plans.length === 0) {
        plans.push("持续抓好日常巡查、涉路施工监管与服务区常态检查，确保辖区道路安全畅通。");
      }
      plans.forEach(function (pl, i) { lines.push((i + 1) + ". " + pl); });
      rawText = lines.join("\n").trim();
    }

    return sanitizeExportText(rawText, sanitize);
  }

  function formatDeltaText(cur, prev) {
    if (!prev && !cur) return "";
    if (!prev && cur > 0) return "新增 +" + (Number.isInteger(cur) ? cur : fmtKm(cur));
    const diff = cur - prev;
    if (Math.abs(diff) < 0.01) return "持平";
    const pct = Math.round((diff / prev) * 100);
    return (diff > 0 ? "↑ +" : "↓ ") + pct + "%";
  }

  /**
   * 构造折叠式诊断板块容器。
   */
  function createDiagPanel(title, badgeText, badgeTone, openByDefault) {
    const det = document.createElement("details");
    det.className = "wh-panel";
    if (openByDefault) det.open = true;
    const sum = document.createElement("summary");
    sum.className = "wh-panel-head";
    const t = document.createElement("span");
    t.className = "wh-panel-title";
    t.textContent = title;
    sum.appendChild(t);
    if (badgeText) {
      sum.appendChild(App.UI.createBadge(badgeText, badgeTone || "info"));
    }
    const body = document.createElement("div");
    body.className = "wh-panel-body";
    det.appendChild(sum);
    det.appendChild(body);
    return { panel: det, body: body };
  }

  /**
   * 渲染横向条形图（纯 CSS）。
   */
  function createHBarList(items, colorVar) {
    const wrap = document.createElement("div");
    wrap.className = "wh-hbar-list";
    const maxVal = Math.max.apply(null, items.map(function (x) { return x.value; }).concat([1]));
    items.forEach(function (it) {
      const row = document.createElement("div");
      row.className = "wh-hbar-row";
      const top = document.createElement("div");
      top.className = "wh-hbar-meta";
      const lbl = document.createElement("span");
      lbl.textContent = it.label;
      const val = document.createElement("strong");
      val.textContent = it.valueText || String(it.value);
      top.appendChild(lbl);
      top.appendChild(val);

      const track = document.createElement("div");
      track.className = "wh-hbar-track";
      const fill = document.createElement("div");
      fill.className = "wh-hbar-fill";
      fill.style.width = Math.max(it.value > 0 ? 6 : 0, Math.round((it.value / maxVal) * 100)) + "%";
      if (colorVar) fill.style.background = colorVar;
      track.appendChild(fill);

      row.appendChild(top);
      row.appendChild(track);
      wrap.appendChild(row);
    });
    return wrap;
  }

  /**
   * 渲染最近 6 班里程趋势迷你 SVG 柱图（异常班次警示色高亮）。
   */
  function createMileageSvgChart(points) {
    const wrap = document.createElement("div");
    wrap.className = "wh-svg-wrap";
    if (!points || points.length === 0) {
      const empty = document.createElement("div");
      empty.className = "text-muted";
      empty.style.fontSize = "12px";
      empty.textContent = "暂无已归档班次里程趋势数据。";
      wrap.appendChild(empty);
      return wrap;
    }
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const w = 320;
    const h = 110;
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("class", "wh-svg-chart");

    const maxKm = Math.max.apply(null, points.map(function (p) { return p.km; }).concat([200]));
    const slotW = w / points.length;
    const barW = Math.min(30, Math.max(16, slotW - 14));

    points.forEach(function (pt, idx) {
      const cx = idx * slotW + slotW / 2;
      const barH = Math.max(4, Math.round((pt.km / maxKm) * 62));
      const y = 78 - barH;

      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("x", String(Math.round(cx - barW / 2)));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(barW));
      rect.setAttribute("height", String(barH));
      rect.setAttribute("rx", "4");
      rect.setAttribute("fill", pt.anomaly ? "var(--danger, #DC2626)" : "var(--primary, #1D4ED8)");
      svg.appendChild(rect);

      const valT = document.createElementNS(ns, "text");
      valT.setAttribute("x", String(Math.round(cx)));
      valT.setAttribute("y", String(Math.max(11, y - 4)));
      valT.setAttribute("text-anchor", "middle");
      valT.setAttribute("font-size", "10");
      valT.setAttribute("font-weight", "700");
      valT.setAttribute("fill", pt.anomaly ? "var(--danger, #DC2626)" : "var(--text-main, #0F172A)");
      valT.textContent = fmtKm(pt.km);
      svg.appendChild(valT);

      const lblT = document.createElementNS(ns, "text");
      lblT.setAttribute("x", String(Math.round(cx)));
      lblT.setAttribute("y", "94");
      lblT.setAttribute("text-anchor", "middle");
      lblT.setAttribute("font-size", "9.5");
      lblT.setAttribute("fill", "var(--text-sub, #64748B)");
      lblT.textContent = (pt.shortDate || "") + (pt.shiftName ? pt.shiftName.slice(0, 1) : "");
      svg.appendChild(lblT);
    });

    wrap.appendChild(svg);
    const anomalies = points.filter(function (p) { return p.anomaly; });
    if (anomalies.length > 0) {
      const tip = document.createElement("div");
      tip.className = "wh-anomaly-tip";
      tip.textContent =
        "里程异常提示：" +
        anomalies.map(function (a) { return a.label + "（" + fmtKm(a.km) + "km，" + a.anomalyReason + "）"; }).join("；");
      wrap.appendChild(tip);
    }
    return wrap;
  }

  /**
   * 打开「路政智能分析与汇报引擎」主弹窗。
   * @param {{crewName?: string}} [initOpts]
   * @returns {void}
   */
  function openHighlightsModal(initOpts) {
    const allShifts = collectAllShiftHistory();
    const crewSet = new Set();
    allShifts.forEach(function (h) {
      if (h && h.crewName) crewSet.add(String(h.crewName));
    });
    const crews = Array.from(crewSet);
    const initCrew =
      initOpts && initOpts.crewName && crewSet.has(initOpts.crewName)
        ? initOpts.crewName
        : crews[0] || "ALL";

    let mode = "round6";
    let crewFilter = initCrew;
    let monthKey = toDateStr(Date.now()).slice(0, 7);
    let clusterKm = 1;
    let sanitizeEnabled = true;
    let currentReport = null;

    const body = document.createElement("div");
    body.className = "section-stack wh-modal-body";

    // 1. 顶部周期切换（最近 6 班 / 自然月）+ 班组筛选
    const ctrlCard = document.createElement("div");
    ctrlCard.className = "card";
    ctrlCard.style.padding = "10px 12px";

    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";

    const filterRow = document.createElement("div");
    filterRow.className = "form-row-2";
    filterRow.style.marginTop = "8px";

    const crewSelect = document.createElement("select");
    crewSelect.className = "form-control";
    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = "全部班组";
    crewSelect.appendChild(allOpt);
    crews.forEach(function (c) {
      const o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      crewSelect.appendChild(o);
    });
    crewSelect.value = crewFilter;
    crewSelect.addEventListener("change", function () {
      crewFilter = crewSelect.value;
      renderBody();
    });

    const monthInput = document.createElement("input");
    monthInput.type = "month";
    monthInput.className = "form-control";
    monthInput.value = monthKey;
    monthInput.addEventListener("change", function () {
      monthKey = monthInput.value || monthKey;
      renderBody();
    });

    const crewGroup = App.UI.createFormGroup("分析班组", crewSelect);
    const monthGroup = App.UI.createFormGroup("选择月份", monthInput);
    filterRow.appendChild(crewGroup);
    filterRow.appendChild(monthGroup);

    ctrlCard.appendChild(modeSwitch);
    ctrlCard.appendChild(filterRow);
    body.appendChild(ctrlCard);

    const reportWrap = document.createElement("div");
    reportWrap.className = "section-stack";
    body.appendChild(reportWrap);

    function renderBody() {
      modeSwitch.textContent = "";
      [
        { key: "round6", label: "最近 6 班" },
        { key: "days30", label: "近 30 天研判" },
        { key: "month", label: "月度复盘" }
      ].forEach(function (m) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (mode === m.key ? " is-active" : "");
        b.textContent = m.label;
        b.addEventListener("click", function () {
          mode = m.key;
          renderBody();
        });
        modeSwitch.appendChild(b);
      });

      monthGroup.style.display = mode === "month" ? "" : "none";
      currentReport = analyzeWorkHighlights({
        mode: mode,
        crewFilter: crewFilter,
        monthKey: monthKey,
        clusterKm: clusterKm
      });
      reportWrap.textContent = "";

      const periodTip = document.createElement("div");
      periodTip.className = "text-muted";
      periodTip.style.fontSize = "12px";
      periodTip.style.fontWeight = "600";
      periodTip.textContent = "统计范围：" + currentReport.periodLabel;
      reportWrap.appendChild(periodTip);

      if (
        currentReport.curAgg.shiftCount === 0 &&
        currentReport.issuesTotal === 0 &&
        currentReport.effectiveCompCases === 0 &&
        currentReport.backlogDiag.totalUnclosed === 0
      ) {
        reportWrap.appendChild(
          App.UI.createEmptyState(
            "该周期暂无已归档班次数据",
            "完成「归档本班并复制交班报告」后，系统将自动在此生成 KPI 成绩单、热点聚类、积压诊断与汇报模板。"
          )
        );
        return;
      }

      // ==================== 1. 顶部 2 列 KPI 网格 ====================
      const c = currentReport.curAgg;
      const p = currentReport.prevAgg;
      const hasPrev = currentReport.hasPrev;
      const avgKm = c.shiftCount > 0 ? fmtKm(c.totalKm / c.shiftCount) : "0";
      const lowClose = currentReport.issuesTotal > 0 && currentReport.closeRate < 60;

      const kpis = [
        {
          label: "执勤班次",
          val: c.shiftCount + " 班",
          sub: "早 " + c.morningCount + " · 中 " + c.middleCount + " · 晚 " + c.nightCount
        },
        {
          label: "安全巡查里程",
          val: fmtKm(c.totalKm) + " km",
          sub: hasPrev ? "环比 " + formatDeltaText(c.totalKm, p.totalKm) : "班均 " + avgKm + " km"
        },
        {
          label: "施工监管与风险",
          val: c.constructionChecked + " 个",
          sub: "整改 " + c.constructionCorrected + " · 停工 " + c.stopWorkNotices
        },
        {
          label: "事件闭环率",
          val: currentReport.issuesTotal > 0 ? currentReport.closeRate + "%" : "—",
          sub: "已闭环 " + currentReport.issuesClosed + " / 总数 " + currentReport.issuesTotal,
          danger: lowClose
        },
        {
          label: "路产赔补偿",
          val: "¥" + fmtMoney(currentReport.effectiveCompAmt),
          sub: currentReport.effectiveCompCases + " 宗 · 涉保险 " + currentReport.effectiveInsCases + " 宗"
        },
        {
          label: "专项与服务区",
          val: (currentReport.ubCheckedCount + currentReport.czReviewedCount + c.serviceAreaNotices) + " 项",
          sub: "桥下 " + (currentReport.ubCheckedCount || c.bridgeChecks) + " · 建控 " + currentReport.czReviewedCount + " · 整改 " + c.serviceAreaNotices
        }
      ];

      const kpiGrid = document.createElement("div");
      kpiGrid.className = "wh-kpi-grid";
      kpis.forEach(function (k) {
        const box = document.createElement("div");
        box.className = "wh-kpi-card" + (k.danger ? " is-danger" : "");
        const l = document.createElement("div");
        l.className = "wh-kpi-label";
        l.textContent = k.label;
        const v = document.createElement("div");
        v.className = "wh-kpi-value";
        v.textContent = k.val;
        const s = document.createElement("div");
        s.className = "wh-kpi-sub";
        s.textContent = k.sub;
        box.appendChild(l);
        box.appendChild(v);
        box.appendChild(s);
        kpiGrid.appendChild(box);
      });
      reportWrap.appendChild(kpiGrid);

      // ==================== 0. 智能健康度与多源交叉研判指令卡 ====================
      if (currentReport.smartInsights) {
        const si = currentReport.smartInsights;
        const siCard = document.createElement("div");
        siCard.className = "card";
        const siHead = document.createElement("div");
        siHead.className = "card-header";
        siHead.style.marginBottom = "8px";
        const siTitle = document.createElement("h3");
        siTitle.className = "card-title";
        siTitle.textContent = "AI 多源关联研判 · 运行健康度 " + si.healthScore + " 分";
        const gradeTone = si.healthScore >= 88 ? "success" : (si.healthScore >= 72 ? "primary" : "warning");
        siHead.appendChild(siTitle);
        siHead.appendChild(App.UI.createBadge(si.healthGrade, gradeTone));
        siCard.appendChild(siHead);

        if (si.correlations.length > 0) {
          si.correlations.forEach(function (cr) {
            const row = document.createElement("div");
            row.className = "wh-conclusion-item";
            row.style.marginBottom = "6px";
            row.appendChild(App.UI.createBadge(cr.tag, cr.tone || "info"));
            const sp = document.createElement("span");
            sp.textContent = cr.text;
            row.appendChild(sp);
            siCard.appendChild(row);
          });
        }

        if (si.deptBacklog.length > 0) {
          const deptLine = document.createElement("div");
          deptLine.className = "text-muted";
          deptLine.style.cssText = "font-size:12px;margin:6px 0;";
          deptLine.textContent =
            "部门待办分布：" +
            si.deptBacklog.map(function (d) {
              return d.dept + " " + d.total + "项" + (d.overdue3 > 0 ? "(超期" + d.overdue3 + ")" : "");
            }).join(" · ");
          siCard.appendChild(deptLine);
        }

        const dirBox = document.createElement("div");
        dirBox.style.cssText = "margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--bg-subtle);border:1px dashed var(--primary-border);";
        const dirTop = document.createElement("div");
        dirTop.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;";
        const dirLbl = document.createElement("strong");
        dirLbl.style.fontSize = "12.5px";
        dirLbl.textContent = "下阶段靶向巡查建议（自动推理）";
        const copyDirBtn = document.createElement("button");
        copyDirBtn.type = "button";
        copyDirBtn.className = "btn btn-sm btn-outline";
        copyDirBtn.style.cssText = "min-height:30px;padding:0 9px;font-size:12px;";
        copyDirBtn.textContent = "复制巡查指令";
        copyDirBtn.addEventListener("click", function () {
          const dirTxt =
            "【靶向巡查与隐患催办指令｜" + currentReport.periodLabel + "】\n" +
            si.dispatchDirectives.map(function (d, idx) { return (idx + 1) + ". " + d; }).join("\n");
          const cleanOut = sanitizeExportText(dirTxt, sanitizeEnabled);
          App.Utils.copyText(cleanOut).then(function (ok) {
            App.UI.showToast(ok ? "已复制靶向巡查指令卡" : "复制失败", ok ? "success" : "warning");
          });
        });
        dirTop.appendChild(dirLbl);
        dirTop.appendChild(copyDirBtn);
        dirBox.appendChild(dirTop);

        si.dispatchDirectives.forEach(function (dTxt, idx) {
          const dl = document.createElement("div");
          dl.style.cssText = "font-size:12.5px;line-height:1.5;color:var(--text-main);";
          dl.textContent = (idx + 1) + ". " + dTxt;
          dirBox.appendChild(dl);
        });
        siCard.appendChild(dirBox);
        reportWrap.appendChild(siCard);
      }

      // ==================== 结论规则引擎卡片 ====================
      if (currentReport.conclusions.strengths.length > 0 || currentReport.conclusions.risks.length > 0) {
        const conCard = document.createElement("div");
        conCard.className = "card";
        const conTitle = document.createElement("h3");
        conTitle.className = "card-title";
        conTitle.style.marginBottom = "8px";
        conTitle.textContent = "智能研判结论（自动生成）";
        conCard.appendChild(conTitle);

        currentReport.conclusions.strengths.slice(0, 3).forEach(function (txt) {
          const row = document.createElement("div");
          row.className = "wh-conclusion-item is-good";
          row.appendChild(App.UI.createBadge("成效亮点", "success"));
          const sp = document.createElement("span");
          sp.textContent = txt;
          row.appendChild(sp);
          conCard.appendChild(row);
        });
        currentReport.conclusions.risks.slice(0, 3).forEach(function (txt) {
          const row = document.createElement("div");
          row.className = "wh-conclusion-item is-risk";
          row.appendChild(App.UI.createBadge("待改善风险", "danger"));
          const sp = document.createElement("span");
          sp.textContent = txt;
          row.appendChild(sp);
          conCard.appendChild(row);
        });
        reportWrap.appendChild(conCard);
      }

      // ==================== 诊断板块 1：高发桩号热点 Top 3（1km / 2km 聚类） ====================
      const p1 = createDiagPanel(
        "1. 高发桩号热点 Top 3（空间聚类）",
        currentReport.hotspotsClustered.length > 0 ? currentReport.hotspotsClustered.length + " 处" : "无聚类",
        currentReport.hotspotsClustered.length > 0 ? "warning" : "info",
        true
      );
      const kmToggleRow = document.createElement("div");
      kmToggleRow.className = "wh-inline-toggle";
      const kmLbl = document.createElement("span");
      kmLbl.className = "text-muted";
      kmLbl.style.fontSize = "12px";
      kmLbl.textContent = "聚类粒度：";
      kmToggleRow.appendChild(kmLbl);
      [1, 2].forEach(function (kmOpt) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + (clusterKm === kmOpt ? "btn-primary" : "btn-outline");
        b.style.padding = "2px 10px";
        b.textContent = kmOpt + "km 区间";
        b.addEventListener("click", function () {
          clusterKm = kmOpt;
          renderBody();
        });
        kmToggleRow.appendChild(b);
      });
      p1.body.appendChild(kmToggleRow);

      if (currentReport.hotspotsClustered.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "12.5px";
        empty.textContent = "本周期暂无带精确桩号的事件、障碍物或赔补记录。";
        p1.body.appendChild(empty);
      } else {
        currentReport.hotspotsClustered.forEach(function (h, i) {
          const row = document.createElement("div");
          row.className = "wh-list-row";
          const left = document.createElement("div");
          left.appendChild(App.UI.createBadge("Top " + (i + 1), i === 0 ? "danger" : "warning"));
          const nm = document.createElement("strong");
          nm.style.marginLeft = "6px";
          nm.textContent = h.rangeLabel;
          left.appendChild(nm);
          const right = document.createElement("span");
          right.className = "text-muted";
          right.style.fontSize = "12px";
          right.textContent = h.count + " 起 · " + h.typeSummary;
          row.appendChild(left);
          row.appendChild(right);
          p1.body.appendChild(row);
        });
      }
      reportWrap.appendChild(p1.panel);

      // ==================== 诊断板块 2：超期积压与跨部门协调单 ====================
      const bd = currentReport.backlogDiag;
      const p2 = createDiagPanel(
        "2. 超期积压与跨部门协调单",
        bd.overdueTotal > 0 ? "超3天 " + bd.overdueTotal + " 项" : "无超期",
        bd.overdueTotal > 0 ? "danger" : "success",
        bd.overdueTotal > 0
      );
      const bucketRow = document.createElement("div");
      bucketRow.className = "wh-bucket-row";
      [
        { lbl: "3-7天", val: bd.buckets.d3_7, tone: "warning" },
        { lbl: "8-15天", val: bd.buckets.d8_15, tone: "warning" },
        { lbl: ">15天", val: bd.buckets.d15p, tone: "danger" }
      ].forEach(function (bk) {
        const box = document.createElement("div");
        box.className = "wh-bucket-box is-" + bk.tone;
        box.innerHTML = "";
        const bv = document.createElement("strong");
        bv.textContent = String(bk.val);
        const bl = document.createElement("span");
        bl.textContent = bk.lbl;
        box.appendChild(bv);
        box.appendChild(bl);
        bucketRow.appendChild(box);
      });
      p2.body.appendChild(bucketRow);

      if (bd.ranking.length === 0) {
        const ok = document.createElement("div");
        ok.className = "text-muted";
        ok.style.fontSize = "12.5px";
        ok.textContent = "当前全部事件均已闭环，无待催办积压项。";
        p2.body.appendChild(ok);
      } else {
        bd.ranking.forEach(function (item, idx) {
          const row = document.createElement("div");
          row.className = "wh-list-row";
          const l = document.createElement("span");
          l.textContent = (idx + 1) + ". " + item.category + "（" + item.total + " 项）";
          const r = document.createElement("span");
          r.className = item.overdue3 > 0 ? "wh-text-danger" : "text-muted";
          r.style.fontSize = "12px";
          r.textContent = "超3天 " + item.overdue3 + " 项 · 最长 " + item.maxDays + " 天";
          row.appendChild(l);
          row.appendChild(r);
          p2.body.appendChild(row);
        });
      }
      reportWrap.appendChild(p2.panel);

      // ==================== 诊断板块 3：施工风险与违规单位画像 ====================
      const cd = currentReport.constructionDiag;
      const p3 = createDiagPanel(
        "3. 施工风险与违规单位画像",
        cd.siteCount > 0 ? "高风险 " + cd.highRiskPct + "%" : "暂无施工",
        cd.highRiskPct >= 50 ? "warning" : "info",
        false
      );
      const riskChips = document.createElement("div");
      riskChips.className = "badge-row";
      riskChips.style.marginBottom = "8px";
      riskChips.appendChild(App.UI.createBadge("超车道 " + cd.riskCounts.fastLane, "info"));
      riskChips.appendChild(App.UI.createBadge("夜间 " + cd.riskCounts.night, "info"));
      riskChips.appendChild(App.UI.createBadge("过夜 " + cd.riskCounts.overnight, "warning"));
      riskChips.appendChild(App.UI.createBadge("涉隧道 " + cd.riskCounts.tunnel, "danger"));
      p3.body.appendChild(riskChips);

      const auditLine = document.createElement("div");
      auditLine.className = "text-muted";
      auditLine.style.fontSize = "12px";
      auditLine.style.marginBottom = "6px";
      auditLine.textContent =
        cd.auditInterceptCount !== null
          ? "前置审核累计拦截风险：" + cd.auditInterceptCount + " 次"
          : "前置审核拦截：暂无审核拦截记录";
      p3.body.appendChild(auditLine);

      if (cd.topViolContractors.length === 0) {
        const noV = document.createElement("div");
        noV.className = "text-muted";
        noV.style.fontSize = "12.5px";
        noV.textContent = "本周期暂无施工整改/停工违规单位记录。";
        p3.body.appendChild(noV);
      } else {
        cd.topViolContractors.forEach(function (v, idx) {
          const row = document.createElement("div");
          row.className = "wh-list-row";
          const l = document.createElement("strong");
          l.textContent = "Top " + (idx + 1) + " " + v.name;
          const r = document.createElement("span");
          r.className = "text-muted";
          r.style.fontSize = "12px";
          r.textContent = "整改 " + v.rectifyCount + " · 停工 " + v.stopCount;
          row.appendChild(l);
          row.appendChild(r);
          p3.body.appendChild(row);
        });
      }
      reportWrap.appendChild(p3.panel);

      // ==================== 诊断板块 4：时段与负荷规律（纯 CSS/SVG 轻量图表） ====================
      const ld = currentReport.loadDiag;
      const p4 = createDiagPanel("4. 时段与负荷规律（图表）", "3 项视图", "primary", true);

      const sub1 = document.createElement("div");
      sub1.className = "wh-sub-title";
      sub1.textContent = "① 早/中/晚三班处置负荷（障碍物 + 劝离 + 冲卡 + 救障）";
      p4.body.appendChild(sub1);
      p4.body.appendChild(
        createHBarList(
          ld.byShift.map(function (s) {
            return {
              label: s.label + "（" + s.shifts + " 班）",
              value: s.total,
              valueText: s.total + " 次（障" + s.obstacles + "/劝" + s.persuade + "/冲" + s.rushGate + "）"
            };
          }),
          "var(--primary, #1D4ED8)"
        )
      );

      if (ld.backlogDist.length > 0) {
        const sub2 = document.createElement("div");
        sub2.className = "wh-sub-title";
        sub2.textContent = "② 未闭环隐患分类分布";
        p4.body.appendChild(sub2);
        p4.body.appendChild(
          createHBarList(
            ld.backlogDist.map(function (x) {
              return { label: x.label, value: x.count, valueText: x.count + " 项" };
            }),
            "var(--warning, #D97706)"
          )
        );
      }

      const sub3 = document.createElement("div");
      sub3.className = "wh-sub-title";
      sub3.textContent = "③ 最近 6 班巡查里程趋势（km，早班 <100 或 >500 红标提醒）";
      p4.body.appendChild(sub3);
      p4.body.appendChild(createMileageSvgChart(ld.recent6Mileage));
      reportWrap.appendChild(p4.panel);

      // ==================== 诊断板块 5：数据完整性自检 ====================
      const ic = currentReport.integrityChecks;
      const p5 = createDiagPanel(
        "5. 数据完整性自检",
        ic.length > 0 ? ic.length + " 项提醒" : "完整",
        ic.length > 0 ? "warning" : "success",
        ic.length > 0
      );
      if (ic.length === 0) {
        const ok = document.createElement("div");
        ok.className = "wh-check-ok";
        ok.textContent = "✓ 当前周期台账完整，未发现漏填里程、缺失归属或服务区单侧漏查。";
        p5.body.appendChild(ok);
      } else {
        ic.forEach(function (chk) {
          const row = document.createElement("div");
          row.className = "wh-check-item is-" + chk.level;
          const t = document.createElement("strong");
          t.textContent = chk.title;
          const d = document.createElement("div");
          d.className = "text-muted";
          d.style.fontSize = "12px";
          d.textContent = chk.detail;
          row.appendChild(t);
          row.appendChild(d);
          p5.body.appendChild(row);
        });
      }
      reportWrap.appendChild(p5.panel);

      // ==================== 诊断板块 6：试运行交接班运行质量卡 ====================
      const tq = currentReport.trialQuality;
      if (tq) {
        const hasIssueTq = tq.missingSlots.length > 0 || tq.kmGaps.length > 0;
        const p6 = createDiagPanel(
          "6. 试运行交接班质量（值班手机）",
          tq.expectedSlots > 0 ? ("归档率 " + tq.archiveRate + "%") : "暂无归档",
          hasIssueTq ? "warning" : "success",
          true
        );
        const qLine1 = document.createElement("div");
        qLine1.style.cssText = "font-size:13px;line-height:1.6;margin-bottom:6px;";
        qLine1.textContent =
          "已归档 " + tq.archivedSlots + " / 应归档 " + tq.expectedSlots + " 班（按执勤日 × 3 班计算） · " +
          "累计障碍物明细 " + tq.obsDetailCount + " 条 · 桥涵明细 " + tq.brDetailCount + " 条";
        p6.body.appendChild(qLine1);

        if (tq.crewCounts.length > 0) {
          const crewRow = document.createElement("div");
          crewRow.style.cssText = "font-size:12px;color:var(--text-sub);margin-bottom:6px;";
          crewRow.textContent =
            "各班组归档：" + tq.crewCounts.map(function (c) { return c.crew + " " + c.count + "班"; }).join(" · ");
          p6.body.appendChild(crewRow);
        }

        if (tq.missingSlots.length > 0) {
          const mRow = document.createElement("div");
          mRow.className = "wh-check-item is-warning";
          const mt = document.createElement("strong");
          mt.textContent = "疑似漏归档班次（" + tq.missingSlots.length + " 班）";
          const md = document.createElement("div");
          md.className = "text-muted";
          md.style.fontSize = "12px";
          md.textContent = tq.missingSlots.slice(0, 8).join("、") + (tq.missingSlots.length > 8 ? " 等" : "");
          mRow.appendChild(mt);
          mRow.appendChild(md);
          p6.body.appendChild(mRow);
        }

        if (tq.kmGaps.length > 0) {
          const gRow = document.createElement("div");
          gRow.className = "wh-check-item is-warning";
          const gt = document.createElement("strong");
          gt.textContent = "里程衔接断档预警（" + tq.kmGaps.length + " 处）";
          const gd = document.createElement("div");
          gd.className = "text-muted";
          gd.style.fontSize = "12px";
          gd.textContent = tq.kmGaps.slice(0, 5).map(function (g) {
            return g.plate + "（" + g.fromLabel + "→" + g.toLabel + " 相差 " + (g.diff > 0 ? "+" : "") + g.diff + "km）";
          }).join("；");
          gRow.appendChild(gt);
          gRow.appendChild(gd);
          p6.body.appendChild(gRow);
        }
        if (!hasIssueTq && tq.expectedSlots > 0) {
          const okTq = document.createElement("div");
          okTq.className = "wh-check-ok";
          okTq.textContent = "✓ 试运行班次连续归档、巡查车里程衔接正常，无断档或漏班。";
          p6.body.appendChild(okTq);
        }
        reportWrap.appendChild(p6.panel);
      }

      // 隐私脱敏开关栏（仅作用于导出文本）
      const privBar = document.createElement("label");
      privBar.className = "wh-privacy-bar";
      const privChk = document.createElement("input");
      privChk.type = "checkbox";
      privChk.checked = sanitizeEnabled;
      privChk.addEventListener("change", function () {
        sanitizeEnabled = privChk.checked;
      });
      const privText = document.createElement("span");
      privText.textContent = "导出自动脱敏（掩码手机号、车牌后段、身份证及个人姓名，推荐开启）";
      privBar.appendChild(privChk);
      privBar.appendChild(privText);
      reportWrap.appendChild(privBar);
    }

    renderBody();

    // 底部 4 套场景化一键复制按钮 + 关闭
    const footer = document.createElement("div");
    footer.className = "wh-footer-actions";

    [
      { style: "brief", label: "群简报", cls: "btn btn-sm btn-secondary" },
      { style: "coordination", label: "协调催办单", cls: "btn btn-sm btn-secondary" },
      { style: "formal", label: "汇报总结", cls: "btn btn-sm btn-primary" },
      { style: "ai", label: "AI 润色包", cls: "btn btn-sm btn-outline" }
    ].forEach(function (act) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.cls;
      btn.textContent = act.label;
      btn.addEventListener("click", function () {
        if (!currentReport) return;
        const txt = buildExportText(currentReport, act.style, { sanitize: sanitizeEnabled });
        App.Utils.copyText(txt).then(function (ok) {
          App.UI.showToast(
            ok
              ? "已复制「" + act.label + "」" + (sanitizeEnabled ? "（已脱敏）" : "（原文）")
              : "复制失败",
            ok ? "success" : "error"
          );
        });
      });
      footer.appendChild(btn);
    });

    const exportMdBtn = document.createElement("button");
    exportMdBtn.type = "button";
    exportMdBtn.className = "btn btn-sm btn-outline";
    exportMdBtn.textContent = "导出 Markdown";
    exportMdBtn.addEventListener("click", function () {
      if (!currentReport) return;
      const md = buildExportText(currentReport, "formal", { sanitize: sanitizeEnabled });
      const aiMd = buildExportText(currentReport, "ai", { sanitize: sanitizeEnabled });
      const fullMd = md + "\n\n---\n\n" + aiMd;
      const fileTag = currentReport.mode === "month" ? currentReport.monthKey : (currentReport.mode === "days30" ? "近30天" : "近6班");
      const fileName = "路政智能分析汇报-" + fileTag + (sanitizeEnabled ? "-脱敏版" : "") + ".md";
      if (App.Utils && typeof App.Utils.triggerBlobDownload === "function") {
        App.Utils.triggerBlobDownload(fullMd, fileName, "text/markdown;charset=utf-8");
        App.UI.showToast("已导出 Markdown 汇报快照：" + fileName, "success");
      } else {
        App.Utils.copyText(fullMd).then(function () {
          App.UI.showToast("已复制 Markdown 汇报内容", "success");
        });
      }
    });
    footer.appendChild(exportMdBtn);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-sm btn-outline";
    closeBtn.textContent = "关闭";
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "路政智能分析与汇报引擎",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["work-highlights"] = {
    analyzeWorkHighlights: analyzeWorkHighlights,
    buildExportText: buildExportText,
    sanitizeExportText: sanitizeExportText,
    openHighlightsModal: openHighlightsModal
  };
})(window);
