/**
 * 赔补偿常用路产项目快捷标签读取、保存与管理弹窗。
 * 拆出自 compensation.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const DEFAULT_QUICK_SEARCH_TAGS = [
    "单面波形钢板",
    "防阻块",
    "立柱",
    "Gr-SB-2E",
    "水马",
    "预制块砌体"
  ];

  function loadCompQuickTags() {
    if (App.CustomDB && typeof App.CustomDB.getList === "function") {
      return App.CustomDB.getList("compQuickTags");
    }
    if (App.Storage && typeof App.Storage.loadCompQuickTags === "function") {
      return App.Storage.loadCompQuickTags();
    }
    return DEFAULT_QUICK_SEARCH_TAGS.slice();
  }

  function saveCompQuickTags(tags) {
    if (App.CustomDB && typeof App.CustomDB.setList === "function") {
      App.CustomDB.setList("compQuickTags", tags);
      return true;
    }
    if (App.Storage && typeof App.Storage.saveCompQuickTags === "function") {
      return App.Storage.saveCompQuickTags(tags);
    }
    return false;
  }

  function openCompQuickTagsModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addRow = document.createElement("div");
    addRow.style.display = "flex";
    addRow.style.gap = "8px";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-control";
    input.placeholder = "输入关键词（如：轮廓标、防眩板、端头、沥青）";
    input.maxLength = 24;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.style.flexShrink = "0";
    addBtn.textContent = "添加";

    addRow.appendChild(input);
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    const listBox = document.createElement("div");
    listBox.style.display = "flex";
    listBox.style.flexWrap = "wrap";
    listBox.style.gap = "8px";
    body.appendChild(listBox);

    function notify() {
      renderTags();
      if (typeof onChanged === "function") {
        onChanged();
      }
    }

    function renderTags() {
      listBox.textContent = "";
      const tags = loadCompQuickTags();
      if (tags.length === 0) {
        const empty = document.createElement("div");
        empty.className = "text-muted";
        empty.style.fontSize = "13px";
        empty.textContent = "当前暂无快捷标签，请在上方添加或点击「恢复默认标签」。";
        listBox.appendChild(empty);
        return;
      }
      tags.forEach(function (tag) {
        const pill = document.createElement("span");
        pill.className = "chip-btn";
        pill.style.display = "inline-flex";
        pill.style.alignItems = "center";
        pill.style.gap = "6px";
        pill.style.cursor = "default";
        const label = document.createElement("span");
        label.textContent = tag;
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "删除标签";
        del.style.border = "none";
        del.style.background = "transparent";
        del.style.color = "inherit";
        del.style.cursor = "pointer";
        del.style.fontSize = "14px";
        del.style.lineHeight = "1";
        del.style.padding = "0 2px";
        del.addEventListener("click", function () {
          const next = loadCompQuickTags().filter(function (t) { return t !== tag; });
          saveCompQuickTags(next);
          notify();
        });
        pill.appendChild(label);
        pill.appendChild(del);
        listBox.appendChild(pill);
      });
    }

    function handleAdd() {
      const val = input.value.trim();
      if (!val) {
        return;
      }
      const cur = loadCompQuickTags();
      if (cur.indexOf(val) !== -1) {
        App.UI.showToast("该标签已存在", "info");
        input.value = "";
        return;
      }
      cur.push(val);
      saveCompQuickTags(cur);
      input.value = "";
      notify();
      App.UI.showToast("已添加快捷标签：" + val, "success");
    }

    addBtn.addEventListener("click", handleAdd);
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        handleAdd();
      }
    });

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn btn-sm btn-outline";
    resetBtn.textContent = "恢复默认标签";
    resetBtn.addEventListener("click", function () {
      saveCompQuickTags(DEFAULT_QUICK_SEARCH_TAGS.slice());
      notify();
      App.UI.showToast("已恢复 6 个默认高频标签", "success");
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";

    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.justifyContent = "space-between";
    footer.style.width = "100%";
    footer.style.gap = "8px";
    footer.appendChild(resetBtn);
    if (App.CustomDB && typeof App.CustomDB.openManagerModal === "function") {
      const dbBtn = document.createElement("button");
      dbBtn.type = "button";
      dbBtn.className = "btn btn-sm btn-secondary";
      dbBtn.textContent = "全站标签库 ›";
      dbBtn.addEventListener("click", function () {
        close();
        App.CustomDB.openManagerModal({ focusKey: "compQuickTags", onChanged: onChanged });
      });
      footer.appendChild(dbBtn);
    }
    footer.appendChild(closeBtn);

    renderTags();
    const close = App.UI.openModal({
      title: "自定义快捷标签",
      bodyEl: body,
      footerEl: footer
    });
    closeBtn.addEventListener("click", close);
  }

  App.Modules = App.Modules || {};
  App.Modules["compensation-tags"] = {
    loadCompQuickTags: loadCompQuickTags,
    saveCompQuickTags: saveCompQuickTags,
    openCompQuickTagsModal: openCompQuickTagsModal
  };
})(window);
