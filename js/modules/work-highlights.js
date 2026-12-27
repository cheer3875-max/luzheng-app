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

  /**
   * 格式化金额。
   * @param {number} n - 金额
   * @returns {string}
   */
  function fmtMoney(n) {
    if (App.Utils && typeof App.Utils.formatMoney === "function") {
      return App.Utils.formatMoney(n);
    }
    return safeNum(n, true).toFixed(2);
  }

  /**
   * 格式化里程。
   * @param {number} n - 公里数
   * @returns {string}
   */
  function fmtKm(n) {
    const v = Math.round(safeNum(n, true) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  /**
   * 获取指定月份的上一个月（YYYY-MM）。
   * @param {string} monthStr - 如 "2026-12"
   * @returns {string}
   */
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

  /**
   * 提取记录日期（YYYY-MM-DD）。
   * @param {unknown} raw - 日期文本或时间戳
   * @returns {string}
   */
  function toDateStr(raw) {
    if (!raw) return "";
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return App.Utils && App.Utils.formatDateOnly ? App.Utils.formatDateOnly(new Date(raw)) : new Date(raw).toISOString().slice(0, 10);
    }
    const m = String(raw).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) {
      return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
    }
    return "";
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
   * 汇总一组班次的核心指标。
   * @param {Array<object>} shifts - 班次列表
   * @returns {object} 聚合指标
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
      accidents: 0,
      legalDocs: 0,
      rushGateCount: 0,
      facilityDefects: 0,
      obstacleHitLogs: [],
      rushGateLogs: []
    };

    shifts.forEach(function (h) {
      if (!h) return;
      if (h.shiftKey === "morning") agg.morningCount += 1;
      else if (h.shiftKey === "middle") agg.middleCount += 1;
      else if (h.shiftKey === "night") agg.nightCount += 1;

      const ds = h.dailySummary || {};
      const st = h.stats23 || {};
      agg.totalKm += safeNum(st.巡查总里程km !== undefined ? st.巡查总里程km : h.totalDistance, true);
      agg.roadObstacles += safeNum(st.处理路面障碍物处 !== undefined ? st.处理路面障碍物处 : ds.roadObstacles);
      agg.constructionChecked += safeNum(st.检查施工点个 !== undefined ? st.检查施工点个 : ds.constructionChecked);
      agg.constructionCorrected += safeNum(st.纠正施工违规次 !== undefined ? st.纠正施工违规次 : ds.constructionCorrected);
      agg.stopWorkNotices += safeNum(ds.stopWorkNotices);
      agg.serviceAreaChecks += safeNum(st.检查服务区);
      agg.serviceAreaNotices += safeNum(ds.serviceAreaNotices);
      agg.bridgeChecks += safeNum(ds.bridgeChecks);
      agg.bridgeDebrisCleared += safeNum(ds.bridgeDebrisCleared);
      agg.compAmount = safeNum(agg.compAmount + safeNum(st.路产赔补偿元 !== undefined ? st.路产赔补偿元 : ds.compensationAmount, true), true);
      agg.compCases += safeNum(st.路产赔补偿宗 !== undefined ? st.路产赔补偿宗 : ds.compensationCases);
      agg.accidents += safeNum(st.交通事故宗 !== undefined ? st.交通事故宗 : ds.accidentTotal);
      agg.legalDocs += safeNum(st.发出法律文书份 !== undefined ? st.发出法律文书份 : ds.legalDocsIssued);
      agg.rushGateCount += safeNum(st.冲卡车处置次 !== undefined ? st.冲卡车处置次 : ds.rushGateCount);
      agg.facilityDefects += safeNum(st.报修缺陷处数 !== undefined ? st.报修缺陷处数 : ds.facilityDefects);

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

  /**
   * 综合分析当前周期（最近 6 班 / 指定自然月）全部 6 套台账，输出结构化亮点分析报告。
   * @param {{mode: "round6"|"month", crewFilter: string, monthKey: string}} opts
   * @returns {object} 分析报告对象
   */
  function analyzeWorkHighlights(opts) {
    const cfg = opts || {};
    const mode = cfg.mode === "month" ? "month" : "round6";
    const crewFilter = cfg.crewFilter || "ALL";
    const monthKey = cfg.monthKey || toDateStr(Date.now()).slice(0, 7);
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
      // 按所选班组取最近归档的 6 个班次（第 7-12 班作为上一轮班环比）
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

    // 1. 关联周期内事件跟踪（闭环率、按期率、高发类型、热点路段）
    const allIssues = Array.isArray(data.issues) ? data.issues : [];
    const periodIssues = allIssues.filter(function (it) {
      if (!it) return false;
      if (crewFilter !== "ALL" && it.crewName && it.crewName !== crewFilter) return false;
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

    // 2. 关联周期内赔补偿记录（补足单笔最高案 & 精准总额）
    const periodComps = (Array.isArray(data.compensations) ? data.compensations : []).filter(function (c) {
      if (!c) return false;
      return inDateRange(c.shiftDate || toDateStr(c.createdAt));
    });
    const compRecordAmt = periodComps.reduce(function (s, c) { return safeNum(s + safeNum(c.totalAmount, true), true); }, 0);
    const effectiveCompAmt = Math.max(curAgg.compAmount, compRecordAmt);
    const effectiveCompCases = Math.max(curAgg.compCases, periodComps.length);
    const topCompCase = periodComps
      .slice()
      .sort(function (a, b) { return safeNum(b.totalAmount, true) - safeNum(a.totalAmount, true); })[0] || null;

    // 3. 关联周期内施工整改、服务区整改、桥下空间排查、通讯稿灵感
    const rectifyCases = [];
    (Array.isArray(data.constructionSites) ? data.constructionSites : []).forEach(function (site) {
      if (!site) return;
      (Array.isArray(site.rectifyLogs) ? site.rectifyLogs : []).forEach(function (r) {
        if (r && inDateRange(r.shiftDate || toDateStr(r.time))) {
          rectifyCases.push({
            stake: site.stake || "",
            title: site.title || "",
            type: r.rectifyType || "施工整改",
            problem: r.problem || "",
            resolved: Boolean(r.resolved)
          });
        }
      });
    });

    const ubChecked = (Array.isArray(data.underBridgeSites) ? data.underBridgeSites : []).filter(function (s) {
      return s && inDateRange(s.lastCheckedAt);
    });
    const czReviewed = (data.controlZone && Array.isArray(data.controlZone.records) ? data.controlZone.records : []).filter(function (r) {
      return r && inDateRange(r.lastReviewedAt);
    });
    const periodIdeas = (Array.isArray(data.newsIdeas) ? data.newsIdeas : []).filter(function (n) {
      return n && inDateRange(toDateStr(n.createdAt || n.time));
    });

    // 4. 热点路段聚合（借助 patrol-checks.describeStakeLocation 归并到重要桩号）
    const pc = App.Modules && App.Modules["patrol-checks"];
    const keyStakes = pc && typeof pc.loadKeyStakes === "function" ? pc.loadKeyStakes() : [];
    const hotspotMap = {};
    const typeMap = {};
    periodIssues.forEach(function (it) {
      const loc = pc && typeof pc.describeStakeLocation === "function" ? pc.describeStakeLocation(it.stake || it.description, keyStakes) : null;
      const spot = (loc && (loc.nearLabel || loc.segmentLabel)) || (it.stake ? String(it.stake).toUpperCase() : "");
      if (spot) {
        hotspotMap[spot] = (hotspotMap[spot] || 0) + 1;
      }
      const types = Array.isArray(it.eventTypes) && it.eventTypes.length > 0 ? it.eventTypes : Array.isArray(it.autoTags) ? it.autoTags : [];
      types.forEach(function (tp) {
        if (tp) typeMap[tp] = (typeMap[tp] || 0) + 1;
      });
    });
    const topHotspots = Object.keys(hotspotMap)
      .map(function (k) { return { name: k, count: hotspotMap[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);
    const topTypes = Object.keys(typeMap)
      .map(function (k) { return { name: k, count: typeMap[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);

    // 5. 自动提炼亮点标签（仅根据真实非零数据生成，不编造）
    const highlights = [];
    if (curAgg.totalKm > 0) {
      const kmDiff = prevShifts.length > 0 ? curAgg.totalKm - prevAgg.totalKm : 0;
      highlights.push({
        tag: "巡查保畅有力",
        detail:
          "累计执勤 " +
          curAgg.shiftCount +
          " 班、安全巡查 " +
          fmtKm(curAgg.totalKm) +
          " 公里" +
          (curAgg.roadObstacles > 0 ? "，及时清理路面障碍物 " + curAgg.roadObstacles + " 处" : "") +
          (prevShifts.length > 0 && kmDiff > 50 ? "（较" + prevLabel + "增加 " + fmtKm(kmDiff) + " 公里）" : "") +
          "。"
      });
    }
    if (curAgg.constructionChecked > 0 || curAgg.constructionCorrected > 0 || curAgg.stopWorkNotices > 0) {
      const strict = curAgg.stopWorkNotices > 0 || curAgg.constructionCorrected > 0;
      highlights.push({
        tag: strict ? "涉路施工严管敢较真" : "施工现场规范盯防",
        detail:
          "累计检查涉路施工点 " +
          curAgg.constructionChecked +
          " 个" +
          (curAgg.constructionCorrected > 0 ? "，开具施工整改通知书 " + curAgg.constructionCorrected + " 份" : "") +
          (curAgg.stopWorkNotices > 0 ? "，果断下发停工整改通知书 " + curAgg.stopWorkNotices + " 份，守牢作业区安全红线" : "") +
          "。"
      });
    }
    if (effectiveCompCases > 0 || effectiveCompAmt > 0) {
      highlights.push({
        tag: "路产路权高效维权",
        detail:
          "高效处置路产赔补偿案件 " +
          effectiveCompCases +
          " 宗，挽回/追缴路产损失 ¥" +
          fmtMoney(effectiveCompAmt) +
          (topCompCase ? "（单笔最高 ¥" + fmtMoney(topCompCase.totalAmount) + "）" : "") +
          "。"
      });
    }
    if (periodIssues.length > 0) {
      highlights.push({
        tag: closeRate >= 85 ? "隐患快处快闭环" : "隐患排查台账清晰",
        detail:
          "周期内跟进事件 " +
          periodIssues.length +
          " 起，已闭环 " +
          closedIssues.length +
          " 起（闭环率 " +
          closeRate +
          "%" +
          (closedIssues.length > 0 ? "，按期闭环 " + onTimeClosed.length + " 起" : "") +
          "）。"
      });
    }
    if (ubChecked.length > 0 || curAgg.bridgeChecks > 0 || curAgg.bridgeDebrisCleared > 0 || curAgg.serviceAreaNotices > 0 || curAgg.rushGateCount > 0 || czReviewed.length > 0) {
      const extras = [];
      if (ubChecked.length > 0) extras.push("排查桥下空间 " + ubChecked.length + " 座");
      else if (curAgg.bridgeChecks > 0) extras.push("检查桥涵 " + curAgg.bridgeChecks + " 次");
      if (curAgg.bridgeDebrisCleared > 0) extras.push("清理桥下杂物 " + curAgg.bridgeDebrisCleared + " 处");
      if (czReviewed.length > 0) extras.push("复查建控区点位 " + czReviewed.length + " 处");
      if (curAgg.serviceAreaNotices > 0) extras.push("发服务区整改通知 " + curAgg.serviceAreaNotices + " 份");
      if (curAgg.rushGateCount > 0) extras.push("妥善处置冲卡车 " + curAgg.rushGateCount + " 次");
      if (extras.length > 0) {
        highlights.push({
          tag: "重点领域专项清患",
          detail: extras.join("，") + "。"
        });
      }
    }

    // 6. 典型案例与素材池
    const cases = [];
    if (topCompCase) {
      cases.push(
        "【路产赔补最高案】" +
          (topCompCase.stake || "") +
          " " +
          (topCompCase.plate || "涉事车辆") +
          "，挽回损失 ¥" +
          fmtMoney(topCompCase.totalAmount)
      );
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
      periodLabel: periodLabel,
      prevLabel: prevLabel,
      hasPrev: prevShifts.length > 0,
      curAgg: curAgg,
      prevAgg: prevAgg,
      effectiveCompAmt: effectiveCompAmt,
      effectiveCompCases: effectiveCompCases,
      issuesTotal: periodIssues.length,
      issuesClosed: closedIssues.length,
      closeRate: closeRate,
      ubCheckedCount: ubChecked.length,
      czReviewedCount: czReviewed.length,
      highlights: highlights,
      topHotspots: topHotspots,
      topTypes: topTypes,
      cases: cases
    };
  }

  /**
   * 构建 3 种不同场景的一键复制文本（群简报 / 汇报总结 / AI 润色素材包）。
   * @param {object} rep - analyzeWorkHighlights 返回对象
   * @param {"brief"|"formal"|"ai"} style - 文风类型
   * @returns {string}
   */
  function buildExportText(rep, style) {
    if (style === "brief") {
      const lines = ["【工作亮点简报｜" + rep.periodLabel + "】"];
      if (rep.highlights.length === 0) {
        lines.push("当前周期暂无已归档数据。");
      } else {
        rep.highlights.forEach(function (h, i) {
          lines.push(i + 1 + ". " + h.tag + "：" + h.detail);
        });
      }
      if (rep.topHotspots.length > 0) {
        lines.push("下步重点盯防：" + rep.topHotspots.map(function (x) { return x.name + "(" + x.count + "起)"; }).join("、"));
      }
      return lines.join("\n");
    }

    if (style === "ai") {
      const lines = [
        "请根据以下高速公路路政一线真实巡查数据，帮我撰写一篇结构清晰、语言精炼、突出亮点成效的工作总结（或宣传通讯稿，不虚构数字）：",
        "",
        "统计周期：" + rep.periodLabel,
        "核心数据："
      ];
      rep.highlights.forEach(function (h) {
        lines.push("- " + h.tag + "：" + h.detail);
      });
      if (rep.topHotspots.length > 0) {
        lines.push("高发路段：" + rep.topHotspots.map(function (x) { return x.name + "（" + x.count + "起）"; }).join("、"));
      }
      if (rep.cases.length > 0) {
        lines.push("", "典型案例与素材：");
        rep.cases.forEach(function (c) { lines.push("- " + c); });
      }
      return lines.join("\n");
    }

    // formal：月度/轮班领导汇报总结口径
    const lines = ["【工作亮点复盘报告】", "统计周期：" + rep.periodLabel, ""];
    if (rep.highlights.length === 0) {
      lines.push("当前周期内暂未检索到已归档班次或业务记录。");
    } else {
      const cnNums = ["一", "二", "三", "四", "五", "六"];
      rep.highlights.forEach(function (h, idx) {
        lines.push((cnNums[idx] || idx + 1) + "、" + h.tag);
        lines.push(h.detail);
        lines.push("");
      });
    }
    if (rep.cases.length > 0) {
      lines.push("【典型处置案例】");
      rep.cases.forEach(function (c, idx) { lines.push(idx + 1 + ". " + c); });
      lines.push("");
    }
    if (rep.topHotspots.length > 0) {
      lines.push("【热点研判与下阶段重点】");
      lines.push(
        "本周期高频处置路段集中在：" +
          rep.topHotspots.map(function (x) { return x.name + "（" + x.count + "起）"; }).join("、") +
          (rep.topTypes.length > 0
            ? "；高发类型为：" + rep.topTypes.map(function (t) { return t.name + "（" + t.count + "起）"; }).join("、")
            : "") +
          "。下一周期将针对上述路段加密巡查频次，提前防范隐患反弹。"
      );
    }
    return lines.join("\n").trim();
  }

  /**
   * 计算环比变化角标文案（如 "+12%" / "持平"）。
   * @param {number} cur - 当前值
   * @param {number} prev - 上期值
   * @returns {string}
   */
  function formatDeltaText(cur, prev) {
    if (!prev && !cur) return "";
    if (!prev && cur > 0) return "新增 +" + (Number.isInteger(cur) ? cur : fmtKm(cur));
    const diff = cur - prev;
    if (Math.abs(diff) < 0.01) return "持平";
    const pct = Math.round((diff / prev) * 100);
    return (diff > 0 ? "↑ +" : "↓ ") + pct + "%";
  }

  /**
   * 打开「工作亮点分析」主弹窗（默认按当前班组最近归档的 6 个班次分析，支持切换本月/上月与班组）。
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
    let currentReport = null;

    const body = document.createElement("div");
    body.className = "section-stack";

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
        { key: "round6", label: "本轮班（最近 6 班）" },
        { key: "month", label: "月度复盘（按月）" }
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
      currentReport = analyzeWorkHighlights({ mode: mode, crewFilter: crewFilter, monthKey: monthKey });
      reportWrap.textContent = "";

      const periodTip = document.createElement("div");
      periodTip.className = "text-muted";
      periodTip.style.fontSize = "12px";
      periodTip.style.fontWeight = "600";
      periodTip.textContent = "统计范围：" + currentReport.periodLabel;
      reportWrap.appendChild(periodTip);

      if (currentReport.curAgg.shiftCount === 0 && currentReport.issuesTotal === 0 && currentReport.effectiveCompCases === 0) {
        reportWrap.appendChild(
          App.UI.createEmptyState(
            "该周期暂无已归档班次数据",
            "完成「归档本班并复制交班报告」后，系统将自动在此汇总最近 6 班或整月的工作亮点与环比变化。"
          )
        );
        return;
      }

      // 板块 A：核心成绩单（仅展示非零硬指标）
      const c = currentReport.curAgg;
      const p = currentReport.prevAgg;
      const hasPrev = currentReport.hasPrev;
      const kpis = [
        { label: "执勤班次", val: c.shiftCount + " 班", sub: "早" + c.morningCount + " 中" + c.middleCount + " 晚" + c.nightCount },
        { label: "安全巡查里程", val: fmtKm(c.totalKm) + " km", sub: hasPrev ? "环比 " + formatDeltaText(c.totalKm, p.totalKm) : "" },
        { label: "路产赔补偿", val: "¥" + fmtMoney(currentReport.effectiveCompAmt), sub: currentReport.effectiveCompCases + " 宗", show: currentReport.effectiveCompCases > 0 || currentReport.effectiveCompAmt > 0 },
        { label: "施工监管", val: c.constructionChecked + " 个", sub: (c.constructionCorrected + c.stopWorkNotices > 0) ? "整改/停工 " + (c.constructionCorrected + c.stopWorkNotices) + " 份" : "", show: c.constructionChecked > 0 || c.constructionCorrected > 0 || c.stopWorkNotices > 0 },
        { label: "事件闭环", val: currentReport.issuesClosed + "/" + currentReport.issuesTotal, sub: "闭环率 " + currentReport.closeRate + "%", show: currentReport.issuesTotal > 0 },
        { label: "清理路面障碍", val: c.roadObstacles + " 处", sub: hasPrev ? "环比 " + formatDeltaText(c.roadObstacles, p.roadObstacles) : "", show: c.roadObstacles > 0 },
        { label: "桥下/桥涵排查", val: (currentReport.ubCheckedCount || c.bridgeChecks) + (currentReport.ubCheckedCount > 0 ? " 座" : " 次"), sub: c.bridgeDebrisCleared > 0 ? "清杂物 " + c.bridgeDebrisCleared + " 处" : "", show: currentReport.ubCheckedCount > 0 || c.bridgeChecks > 0 || c.bridgeDebrisCleared > 0 },
        { label: "冲卡/服务区整改", val: (c.rushGateCount + c.serviceAreaNotices) + " 项", sub: [c.rushGateCount > 0 ? "冲卡" + c.rushGateCount : "", c.serviceAreaNotices > 0 ? "服务区整改" + c.serviceAreaNotices : ""].filter(Boolean).join(" · "), show: c.rushGateCount > 0 || c.serviceAreaNotices > 0 }
      ].filter(function (k) { return k.show !== false; });

      const kpiGrid = document.createElement("div");
      kpiGrid.className = "stats-grid";
      kpis.forEach(function (k) {
        const box = document.createElement("div");
        box.className = "stat-card";
        const l = document.createElement("div");
        l.className = "stat-label";
        l.textContent = k.label;
        const v = document.createElement("div");
        v.className = "stat-value";
        v.style.fontSize = "16px";
        v.textContent = k.val;
        box.appendChild(l);
        box.appendChild(v);
        if (k.sub) {
          const s = document.createElement("div");
          s.className = "text-muted";
          s.style.fontSize = "11px";
          s.style.marginTop = "2px";
          s.textContent = k.sub;
          box.appendChild(s);
        }
        kpiGrid.appendChild(box);
      });
      reportWrap.appendChild(kpiGrid);

      // 板块 B：自动提炼亮点标签
      if (currentReport.highlights.length > 0) {
        const hlCard = document.createElement("div");
        hlCard.className = "card";
        const hlTitle = document.createElement("h3");
        hlTitle.className = "card-title";
        hlTitle.style.marginBottom = "8px";
        hlTitle.textContent = "自动提炼工作亮点";
        hlCard.appendChild(hlTitle);

        currentReport.highlights.forEach(function (h) {
          const item = document.createElement("div");
          item.style.marginBottom = "8px";
          const b = App.UI.createBadge(h.tag, "primary");
          const pTxt = document.createElement("div");
          pTxt.style.fontSize = "13px";
          pTxt.style.marginTop = "4px";
          pTxt.style.lineHeight = "1.5";
          pTxt.textContent = h.detail;
          item.appendChild(b);
          item.appendChild(pTxt);
          hlCard.appendChild(item);
        });
        reportWrap.appendChild(hlCard);
      }

      // 板块 C：热点路段与下轮班重点洞察
      if (currentReport.topHotspots.length > 0 || currentReport.topTypes.length > 0) {
        const spotCard = document.createElement("div");
        spotCard.className = "card";
        const spotTitle = document.createElement("h3");
        spotTitle.className = "card-title";
        spotTitle.style.marginBottom = "6px";
        spotTitle.textContent = "热点路段与下阶段重点";
        spotCard.appendChild(spotTitle);

        if (currentReport.topHotspots.length > 0) {
          const row1 = document.createElement("div");
          row1.className = "badge-row";
          row1.style.marginBottom = "6px";
          currentReport.topHotspots.forEach(function (x, i) {
            row1.appendChild(App.UI.createBadge("Top" + (i + 1) + " " + x.name + "（" + x.count + "起）", i === 0 ? "danger" : "warning"));
          });
          spotCard.appendChild(row1);
        }
        if (currentReport.topTypes.length > 0) {
          const row2 = document.createElement("div");
          row2.className = "text-muted";
          row2.style.fontSize = "12.5px";
          row2.textContent = "高发事件类型：" + currentReport.topTypes.map(function (t) { return t.name + "（" + t.count + "起）"; }).join("、");
          spotCard.appendChild(row2);
        }
        reportWrap.appendChild(spotCard);
      }

      // 板块 D：典型案例与通讯稿素材池
      if (currentReport.cases.length > 0) {
        const caseCard = document.createElement("div");
        caseCard.className = "card";
        const caseTitle = document.createElement("h3");
        caseTitle.className = "card-title";
        caseTitle.style.marginBottom = "6px";
        caseTitle.textContent = "典型案例与素材池（可直接用于总结 / 宣传稿）";
        caseCard.appendChild(caseTitle);

        currentReport.cases.forEach(function (line) {
          const d = document.createElement("div");
          d.style.fontSize = "12.5px";
          d.style.padding = "4px 0";
          d.style.borderBottom = "1px dashed var(--border-color, #e2e8f0)";
          d.textContent = "• " + line;
          caseCard.appendChild(d);
        });
        reportWrap.appendChild(caseCard);
      }
    }

    renderBody();

    // 底部 3 种一键复制按钮
    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.flexWrap = "wrap";
    footer.style.gap = "8px";
    footer.style.width = "100%";

    [
      { style: "brief", label: "复制群简报", cls: "btn btn-sm btn-secondary" },
      { style: "formal", label: "复制汇报总结", cls: "btn btn-sm btn-primary" },
      { style: "ai", label: "复制AI素材包", cls: "btn btn-sm btn-outline" }
    ].forEach(function (act) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.cls;
      btn.style.flex = "1";
      btn.textContent = act.label;
      btn.addEventListener("click", function () {
        if (!currentReport) return;
        App.Utils.copyText(buildExportText(currentReport, act.style)).then(function (ok) {
          App.UI.showToast(ok ? "已" + act.label : "复制失败", ok ? "success" : "error");
        });
      });
      footer.appendChild(btn);
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-sm btn-outline";
    closeBtn.textContent = "关闭";
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "工作亮点分析（最近 6 班 / 月度）",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["work-highlights"] = {
    analyzeWorkHighlights: analyzeWorkHighlights,
    buildExportText: buildExportText,
    openHighlightsModal: openHighlightsModal
  };
})(window);
