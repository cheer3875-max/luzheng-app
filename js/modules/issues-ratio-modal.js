/**
 * 未闭环事件占比分析弹窗（纯离线 SVG 环形比例图 + 分类/班组/方向三维度切换 + 点击穿透筛选）。
 * 拆出自 issues.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _isClosed(status) { return status === "已闭环" || status === "已销号"; }
  function _getTags(item) {
    return App.Modules && App.Modules.issues && typeof App.Modules.issues.getIssueAutoTags === "function"
      ? App.Modules.issues.getIssueAutoTags(item)
      : (Array.isArray(item && item.autoTags) ? item.autoTags : []);
  }

  /**
   * 渲染事件跟踪主视图。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  /**
   * 弹出「未闭环事件占比图」弹窗（纯 SVG 环形图 + 水平比例条，支持按类型 / 按班组 / 按方向一键切换）。
   * 点击分类项可直接筛选对应事件，并支持一键复制占比汇总文本。
   * @param {Array<object>} scopedIssues - 当前班组范围的事件数组
   * @param {Array<object>} allIssues - 全量事件数组
   * @param {string} scopeLabel - 当前范围说明（如 "本班：潘晓东班组" / "全部班组"）
   */
  function openOpenIssuesRatioModal(scopedIssues, allIssues, scopeLabel, onSelectTag) {
    const COLORS = ["#2563EB", "#F59E0B", "#10B981", "#EF4444", "#8B5CF6", "#06B6D4", "#EC4899", "#F97316", "#64748B"];
    const SUB_CATS = [
      "护栏", "隔离栅/编织网", "坑槽", "交安标志", "声屏障/隔音屏",
      "防撞桶/防撞垫", "盖板/排水槽", "防坠绳/防抛网", "黄闪灯",
      "排水设施", "伸缩缝", "泄水孔", "隧道壁/瓷砖", "绿化/遮挡",
      "交通事故", "涉路施工", "撞障碍物"
    ];

    let activeDim = "status"; // "status" | "type" | "team" | "dir"

    const body = document.createElement("div");
    body.className = "section-stack";
    body.style.touchAction = "pan-y";
    body.style.webkitOverflowScrolling = "touch";
    body.style.overscrollBehavior = "contain";

    const dimBar = document.createElement("div");
    dimBar.className = "comp-mode-switch";
    dimBar.style.flexWrap = "nowrap";
    body.appendChild(dimBar);

    const chartWrap = document.createElement("div");
    chartWrap.className = "section-stack";
    chartWrap.style.touchAction = "pan-y";
    body.appendChild(chartWrap);

    function getOpenList(list) {
      return (Array.isArray(list) ? list : []).filter(function (it) {
        return it && !_isClosed(it.status);
      });
    }

    function getClosedList(list) {
      return (Array.isArray(list) ? list : []).filter(function (it) {
        return it && _isClosed(it.status);
      });
    }

    function computeSlices() {
      if (activeDim === "status") {
        const validScoped = (Array.isArray(scopedIssues) ? scopedIssues : []).filter(Boolean);
        const closedCnt = getClosedList(validScoped).length;
        const openCnt = getOpenList(validScoped).length;
        const totalAll = closedCnt + openCnt;
        const items = [];
        if (closedCnt > 0 || openCnt === 0) {
          items.push({
            label: "已闭环",
            count: closedCnt,
            pct: totalAll > 0 ? Math.round((closedCnt / totalAll) * 1000) / 10 : 0,
            color: "#10B981"
          });
        }
        if (openCnt > 0 || closedCnt === 0) {
          items.push({
            label: "未闭环",
            count: openCnt,
            pct: totalAll > 0 ? Math.round((openCnt / totalAll) * 1000) / 10 : 0,
            color: "#F59E0B"
          });
        }
        return { total: totalAll, closedCnt: closedCnt, openCnt: openCnt, items: items };
      }

      const sourceList = activeDim === "team" ? getOpenList(allIssues) : getOpenList(scopedIssues);
      const map = {};
      sourceList.forEach(function (it) {
        let key = "其他事项";
        if (activeDim === "type") {
          const tags = _getTags(it);
          const hit = SUB_CATS.find(function (c) { return tags.indexOf(c) !== -1; });
          key = hit || (tags[0] && tags[0] !== "广州方向" && tags[0] !== "广西方向" && tags[0] !== "双向" ? tags[0] : "其他设施/事项");
        } else if (activeDim === "team") {
          key = String(it.shiftTeam || "").trim() || "无归属/已调动";
        } else {
          const txt = [it.stake, it.description].filter(Boolean).join(" ");
          if (/双向|双方向|双幅/.test(txt)) key = "双向";
          else if (/广州方向|上行|南行/.test(txt)) key = "广州方向";
          else if (/广西方向|下行|北行|怀集方向/.test(txt)) key = "广西方向";
          else key = "未标方向";
        }
        map[key] = (map[key] || 0) + 1;
      });
      const total = sourceList.length;
      const items = Object.keys(map)
        .map(function (k) {
          return { label: k, count: map[k], pct: total > 0 ? Math.round((map[k] / total) * 1000) / 10 : 0 };
        })
        .sort(function (a, b) { return b.count - a.count; });
      return { total: total, items: items };
    }

    let currentSlices = { total: 0, items: [] };

    function renderChart() {
      dimBar.textContent = "";
      [
        { key: "status", label: "闭环对比" },
        { key: "type", label: "类型占比" },
        { key: "team", label: "班组对比" },
        { key: "dir", label: "方向分布" }
      ].forEach(function (d) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "comp-mode-btn" + (activeDim === d.key ? " is-active" : "");
        b.style.fontSize = "12px";
        b.style.padding = "7px 4px";
        b.textContent = d.label;
        b.addEventListener("click", function () {
          activeDim = d.key;
          renderChart();
        });
        dimBar.appendChild(b);
      });

      currentSlices = computeSlices();
      chartWrap.textContent = "";

      const subTip = document.createElement("div");
      subTip.className = "text-muted";
      subTip.style.fontSize = "12px";
      subTip.textContent =
        "统计范围：" +
        (activeDim === "team" ? "全中队未闭环事件" : activeDim === "status" ? scopeLabel + "（全部状态）" : scopeLabel + "（未闭环）") +
        " · 共 " +
        currentSlices.total +
        " 项";
      chartWrap.appendChild(subTip);

      if (currentSlices.total === 0) {
        chartWrap.appendChild(
          App.UI.createEmptyState(
            activeDim === "status" ? "暂无事件数据" : "当前无未闭环事件",
            activeDim === "status" ? "录入或导入事件后将自动显示已闭环与未闭环占比。" : "太棒了，当前范围内所有事件均已闭环！"
          )
        );
        return;
      }

      const ns = "http://www.w3.org/2000/svg";
      const svgBox = document.createElement("div");
      svgBox.style.display = "flex";
      svgBox.style.justifyContent = "center";
      svgBox.style.padding = "6px 0";
      svgBox.style.touchAction = "pan-y";

      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 180 180");
      svg.setAttribute("width", "172");
      svg.setAttribute("height", "172");
      svg.style.pointerEvents = "none";

      const r = 64;
      const cx = 90;
      const cy = 90;
      const circ = 2 * Math.PI * r;
      let accOffset = 0;

      currentSlices.items.forEach(function (item, idx) {
        const frac = item.count / currentSlices.total;
        const dashLen = frac * circ;
        const circle = document.createElementNS(ns, "circle");
        circle.setAttribute("cx", String(cx));
        circle.setAttribute("cy", String(cy));
        circle.setAttribute("r", String(r));
        circle.setAttribute("fill", "none");
        circle.setAttribute("stroke", item.color || COLORS[idx % COLORS.length]);
        circle.setAttribute("stroke-width", "24");
        circle.setAttribute("stroke-dasharray", dashLen.toFixed(2) + " " + (circ - dashLen).toFixed(2));
        circle.setAttribute("stroke-dashoffset", (-accOffset).toFixed(2));
        circle.setAttribute("transform", "rotate(-90 90 90)");
        svg.appendChild(circle);
        accOffset += dashLen;
      });

      const closeRatePct =
        activeDim === "status" && currentSlices.total > 0
          ? Math.round((currentSlices.closedCnt / currentSlices.total) * 100)
          : 0;

      const centerNum = document.createElementNS(ns, "text");
      centerNum.setAttribute("x", "90");
      centerNum.setAttribute("y", "88");
      centerNum.setAttribute("text-anchor", "middle");
      centerNum.setAttribute("font-size", activeDim === "status" ? "24" : "26");
      centerNum.setAttribute("font-weight", "800");
      centerNum.setAttribute("fill", "var(--text-main, #0F172A)");
      centerNum.textContent = activeDim === "status" ? closeRatePct + "%" : String(currentSlices.total);
      svg.appendChild(centerNum);

      const centerLbl = document.createElementNS(ns, "text");
      centerLbl.setAttribute("x", "90");
      centerLbl.setAttribute("y", "108");
      centerLbl.setAttribute("text-anchor", "middle");
      centerLbl.setAttribute("font-size", "11.5");
      centerLbl.setAttribute("fill", "var(--text-sub, #64748B)");
      centerLbl.textContent = activeDim === "status" ? "闭环率" : "未闭环(项)";
      svg.appendChild(centerLbl);

      svgBox.appendChild(svg);
      chartWrap.appendChild(svgBox);

      const listCard = document.createElement("div");
      listCard.className = "card";
      listCard.style.padding = "10px 12px";
      listCard.style.touchAction = "pan-y";

      currentSlices.items.forEach(function (item, idx) {
        const color = item.color || COLORS[idx % COLORS.length];
        const row = document.createElement("div");
        row.style.padding = "6px 0";
        row.style.borderBottom = idx < currentSlices.items.length - 1 ? "1px dashed var(--border, #E2E8F0)" : "none";
        if (activeDim === "type" && SUB_CATS.indexOf(item.label) !== -1) {
          row.style.cursor = "pointer";
          row.title = "点击筛选该类型事件";
          row.addEventListener("click", function () {
            if (typeof onSelectTag === "function") onSelectTag(item.label);
            close();
            App.renderCurrentTab();
            App.UI.showToast("已筛选未闭环「" + item.label + "」", "info");
          });
        }

        const top = document.createElement("div");
        top.style.display = "flex";
        top.style.justifyContent = "space-between";
        top.style.alignItems = "center";
        top.style.fontSize = "13px";
        top.style.marginBottom = "4px";

        const left = document.createElement("span");
        left.style.display = "inline-flex";
        left.style.alignItems = "center";
        left.style.gap = "6px";
        left.style.fontWeight = "600";
        const dot = document.createElement("span");
        dot.style.width = "10px";
        dot.style.height = "10px";
        dot.style.borderRadius = "999px";
        dot.style.background = color;
        dot.style.display = "inline-block";
        left.appendChild(dot);
        left.appendChild(document.createTextNode(item.label));

        const right = document.createElement("strong");
        right.style.fontSize = "12.5px";
        right.textContent = item.count + " 项（" + item.pct + "%）";

        top.appendChild(left);
        top.appendChild(right);

        const track = document.createElement("div");
        track.style.height = "6px";
        track.style.borderRadius = "999px";
        track.style.background = "var(--bg-subtle, #E2E8F0)";
        track.style.overflow = "hidden";
        const fill = document.createElement("div");
        fill.style.height = "100%";
        fill.style.width = Math.max(4, Math.round(item.pct)) + "%";
        fill.style.borderRadius = "999px";
        fill.style.background = color;
        track.appendChild(fill);

        row.appendChild(top);
        row.appendChild(track);
        listCard.appendChild(row);
      });
      chartWrap.appendChild(listCard);
    }

    const footer = document.createElement("div");
    footer.className = "modal-footer-row";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary";
    copyBtn.textContent = "复制占比汇总";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-outline";
    closeBtn.textContent = "关闭";
    footer.appendChild(copyBtn);
    if (App.ActionBus && typeof App.ActionBus.openAnalytics === "function") {
      const smartBtn = document.createElement("button");
      smartBtn.type = "button";
      smartBtn.className = "btn btn-secondary";
      smartBtn.textContent = "多源智能研判 ›";
      smartBtn.addEventListener("click", function () {
        close();
        App.ActionBus.openAnalytics();
      });
      footer.appendChild(smartBtn);
    }
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "未闭环事件占比分析",
      bodyEl: body,
      footerEl: footer
    });

    renderChart();
    closeBtn.addEventListener("click", close);
    copyBtn.addEventListener("click", function () {
      if (currentSlices.total === 0) {
        App.UI.showToast("当前无未闭环数据可复制", "info");
        return;
      }
      const dimName =
        activeDim === "status"
          ? "已闭环 vs 未闭环"
          : activeDim === "type"
            ? "按类型"
            : activeDim === "team"
              ? "按班组"
              : "按方向";
      const lines = [
        "【事件占比统计（" + dimName + " · 共 " + currentSlices.total + " 项）】"
      ];
      currentSlices.items.forEach(function (it, i) {
        lines.push((i + 1) + ". " + it.label + "：" + it.count + " 项（" + it.pct + "%）");
      });
      App.Utils.copyText(lines.join("\n")).then(function (ok) {
        App.UI.showToast(ok ? "已复制占比汇总文本" : "复制失败", ok ? "success" : "error");
      });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["issues-ratio-modal"] = {
    openOpenIssuesRatioModal: openOpenIssuesRatioModal
  };
})(window);
