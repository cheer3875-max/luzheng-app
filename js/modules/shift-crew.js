/**
 * 当班班组/记录人预设名单管理模块（支持新增、删除与恢复默认，受值班手机模式锁保护）。
 * 拆出自 shift-stats.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _ss() { return (App.Modules && App.Modules["shift-stats"]) || {}; }

  function openCrewManagerModal(onChanged) {
    if (Boolean(_ss().isDutyPhoneLocked && _ss().isDutyPhoneLocked())) {
      App.UI.showToast("值班手机模式已锁定班组名单，请先在「设置」验证密码切换为个人手机", "warning");
      return;
    }
    const body = document.createElement("div");
    body.className = "section-stack";

    const addRow = document.createElement("div");
    addRow.style.display = "flex";
    addRow.style.gap = "8px";
    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入新班组或记录人姓名...";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.style.flexShrink = "0";
    addBtn.textContent = "添加";
    addRow.appendChild(addInput);
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function renderCrewList() {
      listBox.textContent = "";
      const list = getCrewPresets();
      const cMod = App.Modules && App.Modules.contacts;
      const teamGroupNames = cMod && typeof cMod.loadTeamGroups === "function"
        ? new Set((cMod.loadTeamGroups() || []).map(function (g) { return g && g.name; }).filter(Boolean))
        : new Set();

      list.forEach(function (name) {
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.justifyContent = "space-between";
        row.style.gap = "8px";
        row.style.padding = "8px 10px";
        row.style.borderRadius = "8px";
        row.style.border = "1px solid var(--border)";
        row.style.background = "var(--bg-subtle)";

        const lbl = document.createElement("span");
        lbl.style.fontWeight = "600";
        lbl.style.fontSize = "14px";
        lbl.textContent = name;
        row.appendChild(lbl);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          if (list.length <= 1) {
            App.UI.showToast("至少保留一个班组", "warning");
            return;
          }
          const cfg = App.Storage && App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : null;
          if (cfg && Array.isArray(cfg.crewPresets)) {
            cfg.crewPresets = cfg.crewPresets.filter(function (x) { return x !== name; });
            App.Storage.saveSquadSettings(cfg);
          }
          if (teamGroupNames.has(name) && cMod && typeof cMod.saveTeamGroups === "function") {
            const nextGroups = (cMod.loadTeamGroups() || []).filter(function (g) { return g && g.name !== name; });
            cMod.saveTeamGroups(nextGroups);
          }
          if (current.crewName === name) {
            const remain = getCrewPresets();
            current.crewName = remain[0] || "";
            _ss().saveLastCrewName(current.crewName);
          }
          App.UI.showToast("已删除「" + name + "」", "info");
          renderCrewList();
          if (typeof onChanged === "function") onChanged();
        });
        row.appendChild(delBtn);
        listBox.appendChild(row);
      });
    }

    addBtn.addEventListener("click", function () {
      const trimmed = addInput.value.trim();
      if (!trimmed) {
        App.UI.showToast("请输入班组或记录人姓名", "warning");
        addInput.focus();
        return;
      }
      const cfg = App.Storage && App.Storage.loadSquadSettings ? App.Storage.loadSquadSettings() : null;
      const curList = cfg && Array.isArray(cfg.crewPresets) ? cfg.crewPresets.slice() : [];
      if (curList.indexOf(trimmed) === -1) {
        curList.push(trimmed);
        saveCrewPresets(curList);
      }
      current.crewName = trimmed;
      _ss().saveLastCrewName(trimmed);
      addInput.value = "";
      App.UI.showToast("已添加「" + trimmed + "」", "success");
      renderCrewList();
      if (typeof onChanged === "function") onChanged();
    });

    renderCrewList();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";
    const close = App.UI.openModal({
      title: "自定义 / 维护班组名单",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);
  }

  function getCrewPresets() {
    const merged = [];
    const seen = new Set();
    const push = function (name) {
      const n = String(name || "").trim();
      if (n && !seen.has(n)) {
        seen.add(n);
        merged.push(n);
      }
    };
    // 优先同步「联系人 → 公司通讯录 → 中队班组分组」
    const cMod = App.Modules && App.Modules.contacts;
    if (cMod && typeof cMod.loadTeamGroups === "function") {
      (cMod.loadTeamGroups() || []).forEach(function (g) {
        if (g && g.name) push(g.name);
      });
    }
    const cfg =
      App.Storage && typeof App.Storage.loadSquadSettings === "function"
        ? App.Storage.loadSquadSettings()
        : null;
    const savedList = cfg && Array.isArray(cfg.crewPresets) ? cfg.crewPresets.filter(Boolean) : [];
    const isOnlyDefaultABC =
      savedList.length === 3 &&
      savedList[0] === "A班" &&
      savedList[1] === "B班" &&
      savedList[2] === "C班";
    if (!isOnlyDefaultABC || merged.length === 0) {
      savedList.forEach(push);
    }
    return merged.length > 0 ? merged : ["A班", "B班", "C班"];
  }

  function saveCrewPresets(nextList) {
    if (!App.Storage || typeof App.Storage.loadSquadSettings !== "function") {
      return;
    }
    const cfg = App.Storage.loadSquadSettings();
    cfg.crewPresets = Array.isArray(nextList)
      ? nextList.map(function (s) { return String(s || "").trim(); }).filter(Boolean)
      : ["A班", "B班", "C班"];
    App.Storage.saveSquadSettings(cfg);
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-crew"] = {
    openCrewManagerModal: openCrewManagerModal,
    getCrewPresets: getCrewPresets,
    saveCrewPresets: saveCrewPresets
  };
})(window);
