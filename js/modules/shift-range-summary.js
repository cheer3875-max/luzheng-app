/**
 * 班次区间/月度汇总分析、报告文案与 CSV 导出模块。
 * 拆出自 shift-stats.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _ss() { return (App.Modules && App.Modules["shift-stats"]) || {}; }
  function _sv() { return (App.Modules && App.Modules["shift-vehicles"]) || {}; }
  function _sor() { return (App.Modules && App.Modules["shift-obstacles-rush"]) || {}; }
  function normalizeObstacleHits(list) { return _sor().normalizeObstacleHits ? _sor().normalizeObstacleHits(list) : (Array.isArray(list) ? list : []); }
  function getEffectiveAccidentStats(ds, compCases) { return _ss().getEffectiveAccidentStats ? _ss().getEffectiveAccidentStats(ds, compCases) : { total: Number(ds && ds.accidentTotal) || 0, roadDamage: Number(ds && ds.accidentRoadDamage) || 0 }; }
  function getEffectiveLegalDocs(ds, compCases) { return _ss().getEffectiveLegalDocs ? _ss().getEffectiveLegalDocs(ds, compCases) : (Number(ds && ds.legalDocsIssued) || 0); }
  function _fmtKm(v) { return _sv().formatKm ? _sv().formatKm(v) : String(Math.round((Number(v) || 0) * 10) / 10); }

  /**
   * 计算指定月份的起止日期（YYYY-MM-01 至 YYYY-MM-DD）。
   * @param {string} monthKey - 月份字符串“YYYY-MM”
   * @returns {{startDate: string, endDate: string, label: string}} 起止日期与展示标题
   */
  function getMonthDateBounds(monthKey) {
    const parts = String(monthKey || "").split("-");
    if (parts.length !== 2) {
      const fallback = App.Utils.getCurrentMonthKey(new Date());
      return getMonthDateBounds(fallback);
    }
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
      const fallback = App.Utils.getCurrentMonthKey(new Date());
      return getMonthDateBounds(fallback);
    }
    const lastDay = new Date(year, month, 0).getDate();
    const mm = String(month).padStart(2, "0");
    return {
      startDate: year + "-" + mm + "-01",
      endDate: year + "-" + mm + "-" + String(lastDay).padStart(2, "0"),
      label: year + "年" + month + "月"
    };
  }

  /**
   * 对指定日期区间内的当班情况记录进行全指标汇总（总里程、分车辆里程、全量统计项与赔补偿）。
   * @param {Array<object>} logs - 全部历史当班记录
   * @param {string} startDate - 开始日期“YYYY-MM-DD”（含）
   * @param {string} endDate - 结束日期“YYYY-MM-DD”（含）
   * @param {string} [periodLabel=""] - 区间展示标签
   * @returns {object} 汇总结果对象
   */
  function aggregateShiftLogs(logs, startDate, endDate, periodLabel) {
    const start = String(startDate || "").trim();
    const end = String(endDate || "").trim();
    const matched = (logs || [])
      .filter(function (rec) {
        if (!rec || typeof rec !== "object") {
          return false;
        }
        const d = String(rec.date || "").trim();
        if (!d) {
          return false;
        }
        if (start && d < start) {
          return false;
        }
        if (end && d > end) {
          return false;
        }
        return true;
      })
      .sort(function (a, b) {
        const da = String(a.date || "");
        const db = String(b.date || "");
        if (da !== db) {
          return da.localeCompare(db);
        }
        const order = { morning: 0, middle: 1, night: 2 };
        return (order[a.shiftKey] || 0) - (order[b.shiftKey] || 0);
      });

    const stats = _ss().createEmptyDailySummary ? _ss().createEmptyDailySummary() : {};
    const shiftCounts = { morning: 0, middle: 0, night: 0 };
    const vehicleTotalsMap = new Map();
    let patrolKm = 0;
    let mobileKm = 0;
    let totalKm = 0;
    let mobilePeopleTotal = 0;
    let obstacleHitsTotal = 0;

    function addVehicleStat(name, type, dist) {
      if (!(dist > 0)) {
        return;
      }
      const key = String(name || "").trim() || (type === "mobile" ? "未命名机动班车辆" : "未命名巡查车辆");
      let entry = vehicleTotalsMap.get(key);
      if (!entry) {
        entry = { name: key, patrolKm: 0, mobileKm: 0, totalKm: 0, trips: 0 };
        vehicleTotalsMap.set(key, entry);
      }
      if (type === "mobile") {
        entry.mobileKm = App.Utils.roundMoney(entry.mobileKm + dist);
      } else {
        entry.patrolKm = App.Utils.roundMoney(entry.patrolKm + dist);
      }
      entry.totalKm = App.Utils.roundMoney(entry.totalKm + dist);
      entry.trips += 1;
    }

    const rows = matched.map(function (rec) {
      const shiftMeta = { morning: { key: "morning", name: "早班" }, middle: { key: "middle", name: "中班" }, night: { key: "night", name: "晚班" } }[rec.shiftKey] || { key: "morning", name: "早班" };
      if (shiftCounts[shiftMeta.key] !== undefined) {
        shiftCounts[shiftMeta.key] += 1;
      }
      const mileage = _sv().calculateMileageSummary ? _sv().calculateMileageSummary(rec) : { total: 0, patrol: 0, mobile: 0, vehicles: [] };
      patrolKm = App.Utils.roundMoney(patrolKm + mileage.dutyTotal);
      mobileKm = App.Utils.roundMoney(mobileKm + mileage.mobileTotal);
      totalKm = App.Utils.roundMoney(totalKm + mileage.total);

      mileage.entries.forEach(function (e) {
        addVehicleStat(e.vehicle && e.vehicle.name, "patrol", e.distance);
      });
      mileage.mobileEntries.forEach(function (e) {
        addVehicleStat(e.vehicle && e.vehicle.name, "mobile", e.distance);
      });

      const mPeople = Math.max(0, Math.floor(Number(rec.mobilePeople) || 0));
      mobilePeopleTotal += mPeople;

      const ds = _ss().normalizeDailySummary ? _ss().normalizeDailySummary(rec) : (rec.dailySummary || {});
      const comp = _ss().getLinkedCompensationTotals ? _ss().getLinkedCompensationTotals(rec.date, rec.shiftKey || shiftMeta.key, ds) : { amount: 0, cases: 0 };
      const hits = normalizeObstacleHits(rec.obstacleHits);
      obstacleHitsTotal += hits.length;

      stats.facilityDefects += ds.facilityDefects;
      stats.constructionChecked += ds.constructionChecked;
      stats.constructionCorrected += ds.constructionCorrected;
      stats.roadObstacles += ds.roadObstacles;
      stats.compensationAmount = App.Utils.roundMoney(stats.compensationAmount + comp.amount);
      stats.compensationCases += comp.cases;
      const effAcc = getEffectiveAccidentStats(ds, comp.cases);
      ds.accidentTotal = effAcc.total;
      ds.accidentRoadDamage = effAcc.roadDamage;
      stats.accidentTotal += effAcc.total;
      stats.accidentRoadDamage += effAcc.roadDamage;
      stats.insuranceAmount = App.Utils.roundMoney(stats.insuranceAmount + ds.insuranceAmount);
      stats.insuranceCases += ds.insuranceCases;
      stats.illegalFound += ds.illegalFound;
      stats.illegalCorrected += ds.illegalCorrected;
      stats.brokenVehicleHelped += ds.brokenVehicleHelped;
      stats.enforcementNotified += ds.enforcementNotified;
      const effectiveLegal = getEffectiveLegalDocs(ds, comp.cases);
      ds.legalDocsIssued = effectiveLegal;
      stats.legalDocsIssued += effectiveLegal;
      stats.pedestriansRemoved += ds.pedestriansRemoved;
      stats.medianBarrierRestored += ds.medianBarrierRestored;
      stats.diversionCount += ds.diversionCount;
      stats.rushGateCount += ds.rushGateCount;

      return {
        rec: rec,
        shiftName: shiftMeta.name,
        mileage: mileage,
        mobilePeople: mPeople,
        ds: ds,
        comp: comp,
        hitsCount: hits.length
      };
    });

    const vehicleBreakdown = Array.from(vehicleTotalsMap.values()).sort(function (a, b) {
      return b.totalKm - a.totalKm;
    });

    return {
      startDate: start,
      endDate: end,
      periodLabel: periodLabel || (start && end ? start + " 至 " + end : "全部日期"),
      shiftCount: matched.length,
      shiftCounts: shiftCounts,
      patrolKm: patrolKm,
      mobileKm: mobileKm,
      totalKm: totalKm,
      mobilePeopleTotal: mobilePeopleTotal,
      obstacleHitsTotal: obstacleHitsTotal,
      vehicleBreakdown: vehicleBreakdown,
      stats: stats,
      rows: rows
    };
  }

  /**
   * 将区间汇总对象格式化为可直接发群/填报表的纯文本（自动剔除为 0 的扩展统计项）。
   * @param {object} agg - aggregateShiftLogs 的返回对象
   * @returns {string} 汇总纯文本
   */
  function buildRangeSummaryText(agg) {
    const lines = [
      "【路政当班情况阶段汇总】",
      "统计区间：" + agg.periodLabel + (agg.startDate && agg.endDate ? "（" + agg.startDate + " ~ " + agg.endDate + "）" : ""),
      "统计班次：共 " +
        agg.shiftCount +
        " 班（早班 " +
        agg.shiftCounts.morning +
        " / 中班 " +
        agg.shiftCounts.middle +
        " / 晚班 " +
        agg.shiftCounts.night +
        "）",
      "总行驶里程：" +
        _fmtKm(agg.totalKm) +
        " 公里（巡查班 " +
        _fmtKm(agg.patrolKm) +
        " 公里" +
        (agg.mobileKm > 0 ? " + 机动班 " + _fmtKm(agg.mobileKm) + " 公里" : "") +
        "）"
    ];

    if (agg.mobilePeopleTotal > 0) {
      lines.push("机动班出勤累计：" + agg.mobilePeopleTotal + " 人次");
    }

    if (agg.vehicleBreakdown.length > 0) {
      lines.push("—— 分车辆行驶里程 ——");
      agg.vehicleBreakdown.forEach(function (v) {
        const sub = [];
        if (v.patrolKm > 0) {
          sub.push("巡查 " + _fmtKm(v.patrolKm));
        }
        if (v.mobileKm > 0) {
          sub.push("机动 " + _fmtKm(v.mobileKm));
        }
        lines.push(
          v.name +
            "：" +
            _fmtKm(v.totalKm) +
            " 公里（" +
            v.trips +
            " 班" +
            (sub.length > 1 ? "，" + sub.join(" / ") : "") +
            "）"
        );
      });
    }

    const s = agg.stats;
    const statLines = [];
    if (s.facilityDefects > 0) statLines.push("发现报送道路、交安设施缺陷：" + s.facilityDefects + " 处");
    if (s.constructionChecked > 0 || s.constructionCorrected > 0) {
      statLines.push(
        "检查施工点：" + s.constructionChecked + " 个" + (s.constructionCorrected > 0 ? "（纠正违规 " + s.constructionCorrected + " 次）" : "")
      );
    }
    if (s.roadObstacles > 0) statLines.push("处理路面障碍物：" + s.roadObstacles + " 处");
    if (s.compensationCases > 0 || s.compensationAmount > 0) {
      statLines.push("处理路产损害赔偿：" + App.Utils.formatMoney(s.compensationAmount) + " 元 / " + s.compensationCases + " 宗");
    }
    if (s.accidentTotal > 0 || s.accidentRoadDamage > 0) {
      statLines.push("发生交通事故/涉及路产损害：" + s.accidentTotal + " 宗 / " + s.accidentRoadDamage + " 宗");
    }
    if (s.insuranceAmount > 0 || s.insuranceCases > 0) {
      statLines.push("处理路产保险理赔案件：" + App.Utils.formatMoney(s.insuranceAmount) + " 元 / " + s.insuranceCases + " 宗");
    }
    if (s.illegalFound > 0) statLines.push("发现违法行为：" + s.illegalFound + " 宗");
    if (s.illegalCorrected > 0) statLines.push("纠正违法行为：" + s.illegalCorrected + " 宗");
    if (s.brokenVehicleHelped > 0) statLines.push("帮助故障车：" + s.brokenVehicleHelped + " 辆");
    if (s.enforcementNotified > 0) statLines.push("告知交通综合行政执法局处理案件：" + s.enforcementNotified + " 宗");
    if (s.legalDocsIssued > 0) statLines.push("发出法律文书：" + s.legalDocsIssued + " 份");
    if (s.pedestriansRemoved > 0) statLines.push("劝离行人：" + s.pedestriansRemoved + " 人/次");
    if (s.medianBarrierRestored > 0) statLines.push("恢复中央活动栏杆：" + s.medianBarrierRestored + " 处");
    if (s.diversionCount > 0) statLines.push("分流次数：" + s.diversionCount + " 次");
    if (s.rushGateCount > 0) statLines.push("冲卡车处置：" + s.rushGateCount + " 次");
    if (agg.obstacleHitsTotal > 0) statLines.push("车辆撞障碍物记录：" + agg.obstacleHitsTotal + " 起");

    if (statLines.length > 0) {
      lines.push("—— 业务数据汇总 ——");
      statLines.forEach(function (l) {
        lines.push(l);
      });
    }

    return lines.join("\n");
  }

  /**
   * 转义单个 CSV 单元格文本，防止英文逗号、引号或换行破坏表格列结构。
   * @param {unknown} val - 单元格原始值
   * @returns {string} 转义后的 CSV 字段
   */
  function escapeCsvCell(val) {
    const str = String(val === null || val === undefined ? "" : val);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  /**
   * 生成带 UTF-8 BOM 的阶段汇总 + 逐班明细 CSV 字符串，Excel 打开无中文乱码。
   * @param {object} agg - aggregateShiftLogs 返回对象
   * @returns {string} CSV 内容
   */
  function buildRangeCsv(agg) {
    const s = agg.stats;
    const header = [
      "日期",
      "班次",
      "巡查班里程(km)",
      "机动班里程(km)",
      "总里程(km)",
      "机动班人数",
      "设施缺陷(处)",
      "检查施工点(个)",
      "施工纠违(次)",
      "路面障碍物(处)",
      "路产赔偿(元)",
      "路产赔偿(宗)",
      "交通事故(宗)",
      "涉路产事故(宗)",
      "保险理赔(元)",
      "保险理赔(宗)",
      "发现违法(宗)",
      "纠正违法(宗)",
      "帮助故障车(辆)",
      "告知执法局(宗)",
      "法律文书(份)",
      "劝离行人(人次)",
      "恢复活动栏杆(处)",
      "分流次数(次)",
      "冲卡车处置(次)",
      "撞障碍物(起)",
      "车辆明细",
      "交接班备注"
    ];

    const csvRows = [header.map(escapeCsvCell).join(",")];

    agg.rows.forEach(function (r) {
      const vehParts = [];
      r.mileage.entries.forEach(function (e) {
        if (e.distance > 0) {
          vehParts.push("巡查[" + (e.vehicle.name || "未命名") + "]" + _fmtKm(e.distance) + "km");
        }
      });
      r.mileage.mobileEntries.forEach(function (e) {
        if (e.distance > 0) {
          vehParts.push("机动[" + (e.vehicle.name || "未命名") + "]" + _fmtKm(e.distance) + "km");
        }
      });

      const line = [
        r.rec.date || "",
        r.shiftName,
        _fmtKm(r.mileage.dutyTotal),
        _fmtKm(r.mileage.mobileTotal),
        _fmtKm(r.mileage.total),
        r.mobilePeople,
        r.ds.facilityDefects,
        r.ds.constructionChecked,
        r.ds.constructionCorrected,
        r.ds.roadObstacles,
        App.Utils.formatMoney(r.comp.amount),
        r.comp.cases,
        r.ds.accidentTotal,
        r.ds.accidentRoadDamage,
        App.Utils.formatMoney(r.ds.insuranceAmount),
        r.ds.insuranceCases,
        r.ds.illegalFound,
        r.ds.illegalCorrected,
        r.ds.brokenVehicleHelped,
        r.ds.enforcementNotified,
        r.ds.legalDocsIssued,
        r.ds.pedestriansRemoved,
        r.ds.medianBarrierRestored,
        r.ds.diversionCount,
        r.ds.rushGateCount,
        r.hitsCount,
        vehParts.join("；"),
        r.rec.handoverNote || ""
      ];
      csvRows.push(line.map(escapeCsvCell).join(","));
    });

    // 追加合计行
    const totalLine = [
      "合计（" + agg.shiftCount + "班）",
      agg.periodLabel,
      _fmtKm(agg.patrolKm),
      _fmtKm(agg.mobileKm),
      _fmtKm(agg.totalKm),
      agg.mobilePeopleTotal,
      s.facilityDefects,
      s.constructionChecked,
      s.constructionCorrected,
      s.roadObstacles,
      App.Utils.formatMoney(s.compensationAmount),
      s.compensationCases,
      s.accidentTotal,
      s.accidentRoadDamage,
      App.Utils.formatMoney(s.insuranceAmount),
      s.insuranceCases,
      s.illegalFound,
      s.illegalCorrected,
      s.brokenVehicleHelped,
      s.enforcementNotified,
      s.legalDocsIssued,
      s.pedestriansRemoved,
      s.medianBarrierRestored,
      s.diversionCount,
      s.rushGateCount,
      agg.obstacleHitsTotal,
      agg.vehicleBreakdown
        .map(function (v) {
          return v.name + ":" + _fmtKm(v.totalKm) + "km";
        })
        .join("；"),
      ""
    ];
    csvRows.push(totalLine.map(escapeCsvCell).join(","));

    return "\uFEFF" + csvRows.join("\r\n");
  }

  /**
   * 打开「当班情况月度 / 区间汇总」弹窗（支持按月、上月、自定义起止日期统计，一键复制文本或导出 CSV）。
   * @returns {void}
   */
  function openRangeSummaryModal() {
    let mode = "month"; // "month" | "custom"
    let selectedMonth = App.Utils.getCurrentMonthKey(new Date());
    const initBounds = getMonthDateBounds(selectedMonth);
    let customStart = initBounds.startDate;
    let customEnd = initBounds.endDate;

    const body = document.createElement("div");
    body.className = "section-stack";

    // 模式切换：按月份 / 自定义区间
    const modeSwitch = document.createElement("div");
    modeSwitch.className = "comp-mode-switch";
    const monthModeBtn = document.createElement("button");
    monthModeBtn.type = "button";
    monthModeBtn.className = "comp-mode-btn is-active";
    monthModeBtn.textContent = "按月份统计";
    const customModeBtn = document.createElement("button");
    customModeBtn.type = "button";
    customModeBtn.className = "comp-mode-btn";
    customModeBtn.textContent = "自定义日期区间";
    modeSwitch.appendChild(monthModeBtn);
    modeSwitch.appendChild(customModeBtn);
    body.appendChild(modeSwitch);

    // 控件区
    const controlsWrap = document.createElement("div");
    body.appendChild(controlsWrap);

    // 汇总结果展示区
    const resultWrap = document.createElement("div");
    resultWrap.className = "section-stack";
    body.appendChild(resultWrap);

    let currentAgg = null;

    function getPrevMonthKey(monthStr) {
      const parts = String(monthStr || "").split("-");
      const y = Number(parts[0]) || new Date().getFullYear();
      const m = Number(parts[1]) || new Date().getMonth() + 1;
      const d = new Date(y, m - 2, 1);
      return App.Utils.getCurrentMonthKey(d);
    }

    function renderControls() {
      controlsWrap.textContent = "";
      monthModeBtn.classList.toggle("is-active", mode === "month");
      customModeBtn.classList.toggle("is-active", mode === "custom");

      if (mode === "month") {
        const row = document.createElement("div");
        row.className = "shift-date-row";

        const monthInput = document.createElement("input");
        monthInput.type = "month";
        monthInput.className = "form-control";
        monthInput.value = selectedMonth;
        monthInput.addEventListener("change", function () {
          if (monthInput.value) {
            selectedMonth = monthInput.value;
            renderSummary();
          }
        });

        const prevBtn = document.createElement("button");
        prevBtn.type = "button";
        prevBtn.className = "btn btn-sm btn-outline";
        prevBtn.textContent = "上月";
        prevBtn.addEventListener("click", function () {
          selectedMonth = getPrevMonthKey(App.Utils.getCurrentMonthKey(new Date()));
          monthInput.value = selectedMonth;
          renderSummary();
        });

        const curBtn = document.createElement("button");
        curBtn.type = "button";
        curBtn.className = "btn btn-sm btn-secondary";
        curBtn.textContent = "本月";
        curBtn.addEventListener("click", function () {
          selectedMonth = App.Utils.getCurrentMonthKey(new Date());
          monthInput.value = selectedMonth;
          renderSummary();
        });

        row.appendChild(monthInput);
        row.appendChild(prevBtn);
        row.appendChild(curBtn);
        controlsWrap.appendChild(row);
      } else {
        const row = document.createElement("div");
        row.className = "form-row-2";

        const sInput = document.createElement("input");
        sInput.type = "date";
        sInput.className = "form-control";
        sInput.value = customStart;
        sInput.addEventListener("change", function () {
          customStart = sInput.value;
          renderSummary();
        });

        const eInput = document.createElement("input");
        eInput.type = "date";
        eInput.className = "form-control";
        eInput.value = customEnd;
        eInput.addEventListener("change", function () {
          customEnd = eInput.value;
          renderSummary();
        });

        row.appendChild(App.UI.createFormGroup("开始日期", sInput));
        row.appendChild(App.UI.createFormGroup("结束日期", eInput));
        controlsWrap.appendChild(row);
      }
    }

    function renderSummary() {
      resultWrap.textContent = "";
      const logs = (App.getData && App.getData().shiftLogs) || [];
      let bounds;
      if (mode === "month") {
        bounds = getMonthDateBounds(selectedMonth);
        currentAgg = aggregateShiftLogs(logs, bounds.startDate, bounds.endDate, bounds.label);
      } else {
        currentAgg = aggregateShiftLogs(logs, customStart, customEnd, (customStart || "不限") + " 至 " + (customEnd || "不限"));
      }

      if (currentAgg.shiftCount === 0) {
        resultWrap.appendChild(
          App.UI.createEmptyState("所选区间暂无已保存的当班记录", "请切换其他月份/日期区间，或先在当班情况页保存本班记录。")
        );
        return;
      }

      // 顶部 3 格核心汇总
      const kpiGrid = document.createElement("div");
      kpiGrid.className = "km-summary-grid";
      [
        { label: "统计班次", value: currentAgg.shiftCount + " 班", total: false },
        { label: "巡查 / 机动", value: _fmtKm(currentAgg.patrolKm) + " / " + _fmtKm(currentAgg.mobileKm), total: false },
        { label: "区间总里程", value: _fmtKm(currentAgg.totalKm) + " km", total: true }
      ].forEach(function (k) {
        const box = document.createElement("div");
        box.className = "km-summary-item" + (k.total ? " is-total" : "");
        const lbl = document.createElement("span");
        lbl.className = "km-summary-label";
        lbl.textContent = k.label;
        const val = document.createElement("strong");
        val.className = "km-summary-num" + (k.total ? " is-total" : "");
        val.textContent = k.value;
        box.appendChild(lbl);
        box.appendChild(val);
        kpiGrid.appendChild(box);
      });
      resultWrap.appendChild(kpiGrid);

      // 分车辆里程明细
      if (currentAgg.vehicleBreakdown.length > 0) {
        const vCard = document.createElement("div");
        vCard.className = "card";
        vCard.style.padding = "10px 12px";
        const vt = document.createElement("div");
        vt.className = "form-label";
        vt.style.marginBottom = "6px";
        vt.textContent = "分车辆行驶里程明细";
        vCard.appendChild(vt);

        const vList = document.createElement("div");
        vList.className = "summary-kv-list";
        currentAgg.vehicleBreakdown.forEach(function (v) {
          const row = document.createElement("div");
          row.className = "summary-kv-row";
          const k = document.createElement("span");
          k.textContent = v.name + "（" + v.trips + " 班）";
          const val = document.createElement("strong");
          val.textContent = _fmtKm(v.totalKm) + " km";
          row.appendChild(k);
          row.appendChild(val);
          vList.appendChild(row);
        });
        vCard.appendChild(vList);
        resultWrap.appendChild(vCard);
      }

      // 业务统计项汇总
      const s = currentAgg.stats;
      const metrics = [
        { label: "发现报送道路、交安设施缺陷", value: s.facilityDefects + " 处", show: true },
        {
          label: "检查施工点 / 纠正违规",
          value: s.constructionChecked + " 个 / " + s.constructionCorrected + " 次",
          show: true
        },
        { label: "处理路面障碍物", value: s.roadObstacles + " 处", show: true },
        {
          label: "处理路产损害赔偿",
          value: "¥" + App.Utils.formatMoney(s.compensationAmount) + " / " + s.compensationCases + " 宗",
          show: true
        },
        { label: "机动班累计出勤", value: currentAgg.mobilePeopleTotal + " 人次", show: currentAgg.mobilePeopleTotal > 0 },
        { label: "发生交通事故 / 涉路产", value: s.accidentTotal + " 宗 / " + s.accidentRoadDamage + " 宗", show: s.accidentTotal > 0 || s.accidentRoadDamage > 0 },
        { label: "处理路产保险理赔", value: "¥" + App.Utils.formatMoney(s.insuranceAmount) + " / " + s.insuranceCases + " 宗", show: s.insuranceAmount > 0 || s.insuranceCases > 0 },
        { label: "发现违法行为", value: s.illegalFound + " 宗", show: s.illegalFound > 0 },
        { label: "纠正违法行为", value: s.illegalCorrected + " 宗", show: s.illegalCorrected > 0 },
        { label: "帮助故障车", value: s.brokenVehicleHelped + " 辆", show: s.brokenVehicleHelped > 0 },
        { label: "告知执法局处理案件", value: s.enforcementNotified + " 宗", show: s.enforcementNotified > 0 },
        { label: "发出法律文书", value: s.legalDocsIssued + " 份", show: s.legalDocsIssued > 0 },
        { label: "劝离行人", value: s.pedestriansRemoved + " 人/次", show: s.pedestriansRemoved > 0 },
        { label: "恢复中央活动栏杆", value: s.medianBarrierRestored + " 处", show: s.medianBarrierRestored > 0 },
        { label: "分流次数", value: s.diversionCount + " 次", show: s.diversionCount > 0 },
      { label: "冲卡车处置", value: s.rushGateCount + " 次", show: s.rushGateCount > 0 },
        { label: "车辆撞障碍物记录", value: currentAgg.obstacleHitsTotal + " 起", show: currentAgg.obstacleHitsTotal > 0 }
      ];

      const statCard = document.createElement("div");
      statCard.className = "card";
      statCard.style.padding = "10px 12px";
      const stTitle = document.createElement("div");
      stTitle.className = "form-label";
      stTitle.style.marginBottom = "6px";
      stTitle.textContent = "当班业务数据汇总";
      statCard.appendChild(stTitle);

      const kvList = document.createElement("div");
      kvList.className = "summary-kv-list";
      metrics.forEach(function (m) {
        if (!m.show) {
          return;
        }
        const row = document.createElement("div");
        row.className = "summary-kv-row";
        const k = document.createElement("span");
        k.textContent = m.label;
        const val = document.createElement("strong");
        val.textContent = m.value;
        row.appendChild(k);
        row.appendChild(val);
        kvList.appendChild(row);
      });
      statCard.appendChild(kvList);
      resultWrap.appendChild(statCard);
    }

    monthModeBtn.addEventListener("click", function () {
      if (mode !== "month") {
        mode = "month";
        renderControls();
        renderSummary();
      }
    });
    customModeBtn.addEventListener("click", function () {
      if (mode !== "custom") {
        mode = "custom";
        renderControls();
        renderSummary();
      }
    });

    renderControls();
    renderSummary();

    const footer = document.createDocumentFragment();
    const copyTextBtn = document.createElement("button");
    copyTextBtn.type = "button";
    copyTextBtn.className = "btn btn-secondary";
    copyTextBtn.textContent = "复制汇总文本";

    const exportCsvBtn = document.createElement("button");
    exportCsvBtn.type = "button";
    exportCsvBtn.className = "btn btn-primary";
    exportCsvBtn.textContent = "导出 Excel (CSV)";

    footer.appendChild(copyTextBtn);
    footer.appendChild(exportCsvBtn);

    App.UI.openModal({
      title: "当班情况月度 / 区间汇总",
      bodyEl: body,
      footerEl: footer
    });

    copyTextBtn.addEventListener("click", function () {
      if (!currentAgg || currentAgg.shiftCount === 0) {
        App.UI.showToast("当前区间暂无可复制的数据", "warning");
        return;
      }
      App.Utils.copyText(buildRangeSummaryText(currentAgg)).then(function (ok) {
        App.UI.showToast(ok ? "已复制区间汇总文本" : "复制失败", ok ? "success" : "error");
      });
    });

    exportCsvBtn.addEventListener("click", function () {
      if (!currentAgg || currentAgg.shiftCount === 0) {
        App.UI.showToast("当前区间暂无可导出的数据", "warning");
        return;
      }
      const csv = buildRangeCsv(currentAgg);
      const safeName = (currentAgg.periodLabel || "区间").replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, "_");
      App.Utils.triggerBlobDownload(csv, "路政当班汇总_" + safeName + ".csv", "text/csv;charset=utf-8");
      App.UI.showToast("已导出 CSV 表格，可直接用 Excel / WPS 打开", "success");
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-range-summary"] = {
    getMonthDateBounds: getMonthDateBounds,
    aggregateShiftLogs: aggregateShiftLogs,
    buildRangeSummaryText: buildRangeSummaryText,
    escapeCsvCell: escapeCsvCell,
    buildRangeCsv: buildRangeCsv,
    openRangeSummaryModal: openRangeSummaryModal
  };
})(window);
