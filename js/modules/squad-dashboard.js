/**
 * 零服务器「多中队数据合并看板」。
 * 在纯前端内存中合并多份值班手机导出的 JSON 备份（绝不覆盖本机数据），
 * 自动生成各中队对比指标、全线 Top 8 热点路段，支持一键复制大队汇总简报与导出 CSV。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 解析并聚合多个 JSON 备份对象。
   * @param {Array<{label: string, payload: object}>} sources - 导入的备份数组
   * @returns {object} 聚合结果
   */
  function aggregatePayloads(sources) {
    const parseKm = App.Utils && App.Utils.parseExactStake;
    const lib = App.Data && App.Data.StakeLibrary;
    const allLibStakes = lib ? lib.getSquadStakes("all", { coreOnly: false }) : [];

    const bySquad = {};
    const hotspotMap = {};
    const totals = {
      squadCount: 0,
      shifts: 0,
      km: 0,
      constructionChecked: 0,
      stopWorkNotices: 0,
      defects: 0,
      compCount: 0,
      compAmount: 0,
      bridgesChecked: 0,
      openIssues: 0
    };

    function getOrInitSquad(name) {
      if (!bySquad[name]) {
        bySquad[name] = {
          name: name,
          shifts: 0,
          km: 0,
          constructionChecked: 0,
          stopWorkNotices: 0,
          defects: 0,
          compCount: 0,
          compAmount: 0,
          bridgesChecked: 0,
          openIssues: 0
        };
      }
      return bySquad[name];
    }

    function addHotspot(rawStake) {
      if (!parseKm) return;
      const km = parseKm(rawStake);
      if (km === null) return;
      const bucket = Math.floor(km);
      hotspotMap[bucket] = (hotspotMap[bucket] || 0) + 1;
    }

    sources.forEach(function (src) {
      const p = src.payload || {};
      const data = p.data || p;
      const squadCfg = p.squadSettings || {};
      const squadName = String(squadCfg.squadName || src.label || "未命名中队").replace(/\.json$/i, "");
      const sq = getOrInitSquad(squadName);

      const histList = Array.isArray(data.shiftHistory) ? data.shiftHistory : [];
      histList.forEach(function (h) {
        if (!h) return;
        const ds = h.dailySummary || {};
        const s23 = h.stats23 || {};
        const km = Number(h.totalDistance) || Number(s23["巡查里程（公里）"]) || 0;
        const cChk = Number(ds.constructionChecked) || Number(s23["检查施工点（次）"]) || 0;
        const sw = Number(ds.stopWorkNotices) || Number(s23["开具停工整改通知书（份）"]) || 0;
        const def = Number(ds.defectsReported) || Number(s23["发现路产缺陷报修（处）"]) || 0;
        const cc = Number(ds.compCount) || Number(s23["赔补偿宗数（宗）"]) || 0;
        const ca = Number(ds.compAmount) || Number(s23["赔补偿金额（元）"]) || 0;
        const br = Number(ds.bridgesChecked) || Number(s23["检查桥涵（次）"]) || 0;

        sq.shifts += 1;
        sq.km += km;
        sq.constructionChecked += cChk;
        sq.stopWorkNotices += sw;
        sq.defects += def;
        sq.compCount += cc;
        sq.compAmount += ca;
        sq.bridgesChecked += br;
      });

      const issues = Array.isArray(data.issues) ? data.issues : [];
      issues.forEach(function (it) {
        if (!it) return;
        if (it.status !== "已闭环" && it.status !== "已销号") sq.openIssues += 1;
        addHotspot(it.stake || it.description);
      });

      const comps = Array.isArray(data.compensations) ? data.compensations : [];
      comps.forEach(function (c) {
        if (c && c.location) addHotspot(c.location);
      });
    });

    const squads = Object.keys(bySquad).map(function (k) {
      const s = bySquad[k];
      totals.shifts += s.shifts;
      totals.km += s.km;
      totals.constructionChecked += s.constructionChecked;
      totals.stopWorkNotices += s.stopWorkNotices;
      totals.defects += s.defects;
      totals.compCount += s.compCount;
      totals.compAmount += s.compAmount;
      totals.bridgesChecked += s.bridgesChecked;
      totals.openIssues += s.openIssues;
      return s;
    });
    totals.squadCount = squads.length;
    totals.km = Math.round(totals.km);
    totals.compAmount = Math.round(totals.compAmount * 100) / 100;

    // 匹配热点 1km 路段附近地标
    const hotspots = Object.keys(hotspotMap)
      .map(function (b) {
        const km = Number(b);
        let landmark = "";
        if (parseKm && allLibStakes.length > 0) {
          let bestDiff = 1.2;
          allLibStakes.forEach(function (st) {
            const sk = parseKm(st.stake);
            if (sk !== null && Math.abs(sk - (km + 0.5)) <= bestDiff) {
              bestDiff = Math.abs(sk - (km + 0.5));
              landmark = st.name;
            }
          });
        }
        return { bucket: km, label: "K" + km + "～K" + (km + 1) + (landmark ? "（" + landmark + "）" : ""), count: hotspotMap[b] };
      })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 8);

    return { squads: squads, totals: totals, hotspots: hotspots };
  }

  function buildSummaryText(agg) {
    const t = agg.totals;
    const lines = [
      "【大队多中队合并汇总简报】",
      "合并中队：" + t.squadCount + " 个 ｜ 归档班次：" + t.shifts + " 班 ｜ 总里程：" + t.km + " km",
      "施工监管：" + t.constructionChecked + " 次（停工整改 " + t.stopWorkNotices + " 份）｜ 报修缺陷：" + t.defects + " 处",
      "路产赔补偿：¥" + t.compAmount.toFixed(2) + " / " + t.compCount + " 宗 ｜ 检查桥涵：" + t.bridgesChecked + " 次 ｜ 待闭环事件：" + t.openIssues + " 条",
      "",
      "各中队明细："
    ];
    agg.squads.forEach(function (s) {
      lines.push(
        "• " + s.name + "：" + s.shifts + "班 / " + Math.round(s.km) + "km / 施工" + s.constructionChecked +
        "次 / 报修" + s.defects + "处 / 赔补偿¥" + s.compAmount.toFixed(2) + " / 待办" + s.openIssues + "条"
      );
    });
    if (agg.hotspots.length > 0) {
      lines.push("", "全线高频热点路段 Top " + agg.hotspots.length + "：");
      agg.hotspots.forEach(function (h, i) {
        lines.push((i + 1) + ". " + h.label + "：" + h.count + " 次");
      });
    }
    return lines.join("\n");
  }

  function buildCsv(agg) {
    const rows = [["中队", "归档班次", "巡查里程(km)", "检查施工(次)", "停工整改(份)", "报修缺陷(处)", "赔补偿宗数", "赔补偿金额(元)", "检查桥涵(次)", "待闭环事件"]];
    agg.squads.forEach(function (s) {
      rows.push([s.name, s.shifts, Math.round(s.km), s.constructionChecked, s.stopWorkNotices, s.defects, s.compCount, s.compAmount.toFixed(2), s.bridgesChecked, s.openIssues]);
    });
    const t = agg.totals;
    rows.push(["全线合计", t.shifts, t.km, t.constructionChecked, t.stopWorkNotices, t.defects, t.compCount, t.compAmount.toFixed(2), t.bridgesChecked, t.openIssues]);
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\r\n");
  }

  /**
   * 打开「多中队数据合并看板」弹窗。
   * @returns {void}
   */
  function openSquadDashboardModal() {
    const loadedSources = [];
    const body = document.createElement("div");
    body.className = "section-stack";

    const intro = document.createElement("p");
    intro.className = "text-muted";
    intro.style.margin = "0";
    intro.textContent = "纯本地内存合并，绝不会覆盖本机业务数据。可将一/二/三中队值班手机导出的 JSON 备份一起选入，一键对比与导出大队汇总。";
    body.appendChild(intro);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "application/json,.json";
    fileInput.multiple = true;
    fileInput.hidden = true;

    const btnRow = document.createElement("div");
    btnRow.className = "form-row-2";
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn btn-primary btn-block";
    pickBtn.textContent = "+ 导入 JSON 备份(可多选)";
    const useLocalBtn = document.createElement("button");
    useLocalBtn.type = "button";
    useLocalBtn.className = "btn btn-secondary btn-block";
    useLocalBtn.textContent = "加入本机数据预览";
    btnRow.appendChild(pickBtn);
    btnRow.appendChild(useLocalBtn);
    body.appendChild(btnRow);
    body.appendChild(fileInput);

    const resultBox = document.createElement("div");
    resultBox.className = "section-stack";
    body.appendChild(resultBox);

    let lastAgg = null;

    function renderResult() {
      resultBox.textContent = "";
      if (loadedSources.length === 0) {
        resultBox.appendChild(App.UI.createEmptyState("尚未导入中队数据", "点击上方按钮多选 1～3 份中队 JSON 备份，或点「加入本机数据预览」查看效果。"));
        lastAgg = null;
        return;
      }
      const agg = aggregatePayloads(loadedSources);
      lastAgg = agg;

      const t = agg.totals;
      const kpiCard = document.createElement("div");
      kpiCard.className = "card";
      kpiCard.style.padding = "12px";
      const kpiTitle = document.createElement("strong");
      kpiTitle.textContent = "已合并 " + loadedSources.length + " 份数据（" + t.squadCount + " 个中队 · " + t.shifts + " 班）";
      kpiCard.appendChild(kpiTitle);

      const kpiGrid = document.createElement("div");
      kpiGrid.className = "badge-row";
      kpiGrid.style.marginTop = "8px";
      kpiGrid.appendChild(App.UI.createBadge("总里程 " + t.km + " km", "primary"));
      kpiGrid.appendChild(App.UI.createBadge("施工 " + t.constructionChecked + " 次", "primary"));
      kpiGrid.appendChild(App.UI.createBadge("停工整改 " + t.stopWorkNotices + " 份", "warning"));
      kpiGrid.appendChild(App.UI.createBadge("报修 " + t.defects + " 处", "neutral"));
      kpiGrid.appendChild(App.UI.createBadge("赔补偿 ¥" + t.compAmount.toFixed(2), "success"));
      kpiGrid.appendChild(App.UI.createBadge("待闭环 " + t.openIssues + " 条", t.openIssues > 0 ? "danger" : "neutral"));
      kpiCard.appendChild(kpiGrid);
      resultBox.appendChild(kpiCard);

      agg.squads.forEach(function (s) {
        const sc = document.createElement("div");
        sc.className = "card";
        sc.style.padding = "10px 12px";
        const h = document.createElement("strong");
        h.textContent = s.name;
        const d = document.createElement("div");
        d.className = "text-muted";
        d.style.fontSize = "12px";
        d.style.marginTop = "4px";
        d.textContent =
          "班次 " + s.shifts + " · 里程 " + Math.round(s.km) + "km · 施工 " + s.constructionChecked +
          "次 · 停工 " + s.stopWorkNotices + "份 · 报修 " + s.defects + "处 · 赔补偿 ¥" + s.compAmount.toFixed(2) +
          " · 桥涵 " + s.bridgesChecked + "次 · 待办 " + s.openIssues + "条";
        sc.appendChild(h);
        sc.appendChild(d);
        resultBox.appendChild(sc);
      });

      if (agg.hotspots.length > 0) {
        const hc = document.createElement("div");
        hc.className = "card";
        hc.style.padding = "10px 12px";
        const ht = document.createElement("strong");
        ht.textContent = "全线高频热点路段 Top " + agg.hotspots.length;
        hc.appendChild(ht);
        agg.hotspots.forEach(function (h, i) {
          const line = document.createElement("div");
          line.className = "text-muted";
          line.style.fontSize = "12px";
          line.style.marginTop = "4px";
          line.textContent = (i + 1) + ". " + h.label + " — " + h.count + " 次";
          hc.appendChild(line);
        });
        resultBox.appendChild(hc);
      }

      const opRow = document.createElement("div");
      opRow.className = "form-row-2";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-secondary btn-block";
      copyBtn.textContent = "复制大队简报";
      copyBtn.addEventListener("click", function () {
        App.Utils.copyText(buildSummaryText(agg)).then(function (ok) {
          App.UI.showToast(ok ? "已复制大队汇总简报" : "复制失败", ok ? "success" : "error");
        });
      });
      const csvBtn = document.createElement("button");
      csvBtn.type = "button";
      csvBtn.className = "btn btn-outline btn-block";
      csvBtn.textContent = "导出汇总 CSV";
      csvBtn.addEventListener("click", function () {
        App.Utils.triggerBlobDownload(buildCsv(agg), "多中队合并汇总_" + App.Utils.formatDateOnly(new Date()) + ".csv", "text/csv;charset=utf-8");
        App.UI.showToast("已导出 Excel 可打开的 CSV 表格", "success");
      });
      opRow.appendChild(copyBtn);
      opRow.appendChild(csvBtn);
      resultBox.appendChild(opRow);
    }

    pickBtn.addEventListener("click", function () { fileInput.click(); });
    fileInput.addEventListener("change", function () {
      const files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      Promise.all(files.map(function (f) {
        return f.text().then(function (txt) {
          return { label: f.name, payload: JSON.parse(txt) };
        });
      }))
        .then(function (items) {
          items.forEach(function (it) { loadedSources.push(it); });
          fileInput.value = "";
          renderResult();
          App.UI.showToast("已加载 " + items.length + " 份中队备份", "success");
        })
        .catch(function (err) {
          App.UI.showToast("JSON 解析失败：" + (err.message || "文件格式错误"), "error");
        });
    });

    useLocalBtn.addEventListener("click", function () {
      const cfg = App.Storage && App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : {};
      loadedSources.push({ label: cfg.squadName || "本机当前数据", payload: { data: App.getData(), squadSettings: cfg } });
      renderResult();
    });

    renderResult();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "关闭";
    const close = App.UI.openModal({
      title: "多中队数据合并看板（零服务器）",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["squad-dashboard"] = {
    aggregatePayloads: aggregatePayloads,
    buildSummaryText: buildSummaryText,
    buildCsv: buildCsv,
    openSquadDashboardModal: openSquadDashboardModal
  };
})(window);
