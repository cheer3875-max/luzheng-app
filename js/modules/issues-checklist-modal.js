/**
 * 报修/事件附表排查清单与批量销号弹窗模块。
 * 支持多点位隐患挂在单条汇总报修单下：粘贴批量导入、逐项勾选已修复、
 * 自动统计处数/块数（双侧自动计 2 块）、搜索筛选、一键复制催修进度。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  function getChecklist(item) {
    if (!item || !Array.isArray(item.checklist)) {
      return [];
    }
    return item.checklist.filter(function (c) {
      return c && typeof c === "object" && (String(c.stake || "").trim() || String(c.desc || "").trim());
    });
  }

  function getChecklistStats(item) {
    const list = getChecklist(item);
    let doneCount = 0;
    let totalQty = 0;
    let doneQty = 0;
    list.forEach(function (c) {
      const q = Math.max(1, Math.floor(Number(c.qty) || 1));
      totalQty += q;
      if (c.done) {
        doneCount += 1;
        doneQty += q;
      }
    });
    return {
      total: list.length,
      done: doneCount,
      remaining: Math.max(0, list.length - doneCount),
      totalQty: totalQty,
      doneQty: doneQty,
      remainingQty: Math.max(0, totalQty - doneQty)
    };
  }

  function inferQtyFromText(text) {
    const t = String(text || "");
    if (/中央分隔带\s*[和与及、\/]\s*紧急停车带|紧急停车带\s*[和与及、\/]\s*中央分隔带|双侧/.test(t)) {
      return 2;
    }
    const m = t.match(/(\d+)\s*[块处个套面根米]/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 999) {
        return Math.floor(n);
      }
    }
    return 1;
  }

  function parseChecklistLines(rawText) {
    const lines = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map(function (l) { return l.trim(); })
      .filter(Boolean);

    const out = [];
    lines.forEach(function (line) {
      // 跳过纯表头
      if (/^序号\s+方向\s+桩/.test(line) || /^序号\t方向/.test(line)) {
        return;
      }
      let dir = "";
      let stake = "";
      let desc = "";

      if (line.indexOf("\t") !== -1) {
        const cols = line.split("\t").map(function (c) { return c.trim(); }).filter(Boolean);
        // 若第一列是纯序号则跳过
        const startIdx = /^\d{1,4}$/.test(cols[0]) ? 1 : 0;
        const rest = cols.slice(startIdx);
        rest.forEach(function (c) {
          if (!dir && /广州方向|广西方向|上行|下行|南行|北行|双向/.test(c) && c.length <= 6) {
            dir = c;
          } else if (!stake && /[kK]\s*\d+(?:\+\d{1,4})?/.test(c) && c.length <= 24) {
            stake = c.replace(/\s+/g, "").toUpperCase();
          } else {
            desc = desc ? desc + " " + c : c;
          }
        });
      } else {
        let rest = line.replace(/^\d{1,4}[.、)\s]+/, "").trim();
        const dirMatch = rest.match(/(广州方向|广西方向|上行|下行|南行|北行|双向)/);
        if (dirMatch) {
          dir = dirMatch[1];
          rest = rest.replace(dirMatch[0], " ");
        }
        const stakeMatch = rest.match(/[kK]\s*\d+(?:\+\d{1,4})?(?:\s*[-~至]\s*[kK]?\s*\d+(?:\+\d{1,4})?)?/);
        if (stakeMatch) {
          stake = stakeMatch[0].replace(/\s+/g, "").toUpperCase();
          rest = rest.replace(stakeMatch[0], " ");
        }
        desc = rest.replace(/\s+/g, " ").trim();
      }

      if (!stake && !desc) return;
      out.push({
        id: App.Utils.generateId("chk"),
        direction: dir,
        stake: stake,
        desc: desc || "百米牌缺失",
        qty: inferQtyFromText(desc),
        done: false,
        doneAt: 0
      });
    });
    return out;
  }

  function buildProgressReportText(item) {
    const list = getChecklist(item);
    const st = getChecklistStats(item);
    const header = [
      "【报修附表进度反馈】",
      item.repairNo ? "报修单号：" + item.repairNo : "",
      item.stake ? "路段区间：" + item.stake : "",
      "排查总数：" + st.total + " 处" + (st.totalQty !== st.total ? "（共 " + st.totalQty + " 块/件）" : ""),
      "已修复：" + st.done + " 处" + (st.totalQty !== st.total ? "（" + st.doneQty + " 块/件）" : ""),
      "剩余未修：" + st.remaining + " 处" + (st.totalQty !== st.total ? "（" + st.remainingQty + " 块/件）" : "")
    ].filter(Boolean);

    const pending = list.filter(function (c) { return !c.done; });
    if (pending.length > 0) {
      header.push("待修复明细：");
      const showLimit = 60;
      pending.slice(0, showLimit).forEach(function (c, idx) {
        header.push(
          (idx + 1) + ". " +
            [c.direction, c.stake, c.desc].filter(Boolean).join(" ") +
            (Number(c.qty) > 1 ? "（" + c.qty + "）" : "")
        );
      });
      if (pending.length > showLimit) {
        header.push("…等共 " + pending.length + " 处未修复");
      }
      header.push("请养护安排人员尽快修复。");
    } else {
      header.push("附表全部点位已修复完毕。");
    }
    return header.join("\n");
  }

  function shortDateTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "";
    const d = new Date(n);
    return (
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0") +
      " " +
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0")
    );
  }

  function openChecklistModal(item) {
    if (!item) return;
    if (!Array.isArray(item.checklist)) {
      item.checklist = [];
    }
    let filterMode = "all"; // all | pending | done
    let searchKey = "";

    const body = document.createElement("div");
    body.className = "section-stack";

    const summaryBox = document.createElement("div");
    summaryBox.className = "card";
    summaryBox.style.cssText = "padding:10px 12px;";
    body.appendChild(summaryBox);

    const controlsRow = document.createElement("div");
    controlsRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    const filterTabsWrap = document.createElement("div");
    filterTabsWrap.style.cssText = "display:flex;gap:6px;flex:1;min-width:180px;";
    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜桩号 / 方向 / 位置…";
    searchInput.style.cssText = "width:100%;";
    body.appendChild(controlsRow);
    body.appendChild(searchInput);

    // 批量导入折叠区
    const importDetails = document.createElement("details");
    importDetails.className = "issue-collapse-filter";
    const importSummary = document.createElement("summary");
    importSummary.textContent = "+ 批量粘贴导入附表明细（支持 Excel/WPS 复制）";
    importDetails.appendChild(importSummary);

    const importBox = document.createElement("div");
    importBox.style.cssText = "margin-top:8px;display:flex;flex-direction:column;gap:8px;";
    const pasteArea = document.createElement("textarea");
    pasteArea.className = "form-control";
    pasteArea.rows = 4;
    pasteArea.placeholder = "每行一条，支持直接从表格复制粘贴：\n广州方向\tK2695+100\t紧急停车带百米牌缺失\n广西方向 K2699+300 中央分隔带和紧急停车带百米牌缺失（双侧自动计2）";
    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-sm btn-primary";
    importBtn.textContent = "解析并追加到清单";
    importBox.appendChild(pasteArea);
    importBox.appendChild(importBtn);
    importDetails.appendChild(importBox);
    body.appendChild(importDetails);

    // 单条新增区
    const addRow = document.createElement("div");
    addRow.style.cssText = "display:flex;gap:6px;align-items:center;";
    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "单条新增，如：广州方向 K2695+100 百米牌缺失";
    addInput.style.flex = "1";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-secondary";
    addBtn.style.whiteSpace = "nowrap";
    addBtn.textContent = "+ 添加";
    addRow.appendChild(addInput);
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    const listWrap = document.createElement("div");
    listWrap.style.cssText = "display:flex;flex-direction:column;gap:6px;max-height:46vh;overflow-y:auto;-webkit-overflow-scrolling:touch;";
    body.appendChild(listWrap);

    function persist() {
      item.updatedAt = Date.now();
      App.commitData();
    }

    function renderAll() {
      const list = item.checklist;
      const st = getChecklistStats(item);
      const pct = st.totalQty > 0 ? Math.round((st.doneQty / st.totalQty) * 100) : 0;
      const qtyNote = st.totalQty !== st.total
        ? " · 件数 " + st.doneQty + "/" + st.totalQty + "（剩 " + st.remainingQty + "）"
        : "";

      summaryBox.textContent = "";
      const topLine = document.createElement("div");
      topLine.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;margin-bottom:6px;";
      topLine.textContent =
        "已修 " + st.done + " / " + st.total + " 处（剩 " + st.remaining + " 处）" + qtyNote + " · " + pct + "%";
      const barBg = document.createElement("div");
      barBg.style.cssText = "height:8px;border-radius:999px;background:var(--border);overflow:hidden;";
      const barFill = document.createElement("div");
      barFill.style.cssText =
        "height:100%;width:" + pct + "%;background:" + (st.remaining === 0 && st.total > 0 ? "var(--success,#16a34a)" : "var(--primary,#2563eb)") + ";transition:width 0.2s;";
      barBg.appendChild(barFill);
      summaryBox.appendChild(topLine);
      summaryBox.appendChild(barBg);

      if (st.total > 0 && st.remaining === 0 && item.status !== "已闭环") {
        const doneAllBtn = document.createElement("button");
        doneAllBtn.type = "button";
        doneAllBtn.className = "btn btn-sm btn-primary btn-block";
        doneAllBtn.style.marginTop = "8px";
        doneAllBtn.textContent = "全部已修，一键闭环此报修单";
        doneAllBtn.addEventListener("click", function () {
          const now = Date.now();
          item.status = "已闭环";
          item.closedAt = now;
          item.updatedAt = now;
          App.commitData();
          close();
          App.UI.showToast("报修已全部闭环！请记得前往在线表格填写相关资料", "warning");
        });
        summaryBox.appendChild(doneAllBtn);
      }

      // 筛选胶囊
      filterTabsWrap.textContent = "";
      [
        { key: "all", label: "全部 (" + st.total + ")" },
        { key: "pending", label: "未修 (" + st.remaining + ")" },
        { key: "done", label: "已修 (" + st.done + ")" }
      ].forEach(function (t) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (filterMode === t.key ? " is-active" : "");
        b.textContent = t.label;
        b.addEventListener("click", function () {
          filterMode = t.key;
          renderAll();
        });
        filterTabsWrap.appendChild(b);
      });
      controlsRow.textContent = "";
      controlsRow.appendChild(filterTabsWrap);

      // 渲染明细列表
      listWrap.textContent = "";
      const kw = searchKey.trim().toLowerCase();
      const filtered = list.filter(function (c) {
        if (filterMode === "pending" && c.done) return false;
        if (filterMode === "done" && !c.done) return false;
        if (kw) {
          const hay = [c.direction, c.stake, c.desc].filter(Boolean).join(" ").toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.cssText = "text-align:center;padding:18px 8px;font-size:13px;";
        empty.textContent = list.length === 0 ? "暂无附表点位，可点击上方「批量粘贴导入」或单条添加" : "当前筛选下无匹配点位";
        listWrap.appendChild(empty);
        return;
      }

      filtered.forEach(function (entry) {
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:" +
          (entry.done ? "rgba(22,163,74,0.08)" : "var(--bg-card)") + ";";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "routine-checkbox";
        cb.style.marginTop = "2px";
        cb.checked = Boolean(entry.done);
        cb.addEventListener("change", function () {
          entry.done = cb.checked;
          entry.doneAt = cb.checked ? Date.now() : 0;
          persist();
          renderAll();
        });

        const info = document.createElement("div");
        info.style.cssText = "flex:1;min-width:0;cursor:pointer;";
        const titleLine = document.createElement("div");
        titleLine.style.cssText =
          "font-size:13px;font-weight:600;line-height:1.4;" +
          (entry.done ? "text-decoration:line-through;opacity:0.68;" : "");
        titleLine.textContent =
          [entry.direction, entry.stake, entry.desc].filter(Boolean).join(" ") +
          (Number(entry.qty) > 1 ? "（×" + entry.qty + "）" : "");
        info.appendChild(titleLine);
        if (entry.done && entry.doneAt) {
          const dt = document.createElement("div");
          dt.className = "text-muted";
          dt.style.fontSize = "11px";
          dt.textContent = "已修于 " + shortDateTime(entry.doneAt);
          info.appendChild(dt);
        }
        info.addEventListener("click", function () {
          cb.checked = !cb.checked;
          entry.done = cb.checked;
          entry.doneAt = cb.checked ? Date.now() : 0;
          persist();
          renderAll();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-ghost-subtle";
        delBtn.style.cssText = "padding:2px 6px;color:var(--danger,#dc2626);flex-shrink:0;";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const idx = item.checklist.indexOf(entry);
          if (idx !== -1) {
            item.checklist.splice(idx, 1);
            persist();
            renderAll();
          }
        });

        row.appendChild(cb);
        row.appendChild(info);
        row.appendChild(delBtn);
        listWrap.appendChild(row);
      });
    }

    searchInput.addEventListener("input", function () {
      searchKey = searchInput.value;
      renderAll();
    });

    importBtn.addEventListener("click", function () {
      const added = parseChecklistLines(pasteArea.value);
      if (added.length === 0) {
        App.UI.showToast("未识别到有效行，请检查粘贴内容", "warning");
        return;
      }
      item.checklist = item.checklist.concat(added);
      pasteArea.value = "";
      importDetails.open = false;
      persist();
      renderAll();
      App.UI.showToast("已导入 " + added.length + " 条附表点位", "success");
    });

    function handleSingleAdd() {
      const added = parseChecklistLines(addInput.value);
      if (added.length === 0) {
        App.UI.showToast("请输入桩号或隐患描述", "warning");
        return;
      }
      item.checklist = item.checklist.concat(added);
      addInput.value = "";
      persist();
      renderAll();
    }
    addBtn.addEventListener("click", handleSingleAdd);
    addInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        handleSingleAdd();
      }
    });

    const footer = document.createElement("div");
    footer.className = "modal-footer-actions";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary";
    copyBtn.textContent = "复制催修进度";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";
    footer.appendChild(copyBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: "附表排查清单 / 批量销号",
      bodyEl: body,
      footerEl: footer
    });

    copyBtn.addEventListener("click", function () {
      App.Utils.copyText(buildProgressReportText(item)).then(function (ok) {
        App.UI.showToast(ok ? "已复制附表催修进度" : "复制失败", ok ? "success" : "warning");
      });
    });
    closeBtn.addEventListener("click", close);

    renderAll();
  }

  App.Modules = App.Modules || {};
  App.Modules["issues-checklist-modal"] = {
    getChecklistStats: getChecklistStats,
    parseChecklistLines: parseChecklistLines,
    buildProgressReportText: buildProgressReportText,
    openChecklistModal: openChecklistModal
  };
})(window);
