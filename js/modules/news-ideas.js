(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const CATEGORIES = ["保通保畅", "应急处突", "隐患排查", "便民服务", "联合执法", "普法宣传"];
  const STATUSES = ["仅灵感", "待成稿", "已投稿"];

  let filterStatus = "全部";
  let filterCategory = "全部";
  let searchKeyword = "";

  /**
   * 获取灵感状态对应的徽章语义色。
   * @param {string} status - 灵感状态
   * @returns {"neutral"|"warning"|"success"} 徽章颜色类
   */
  function getStatusTone(status) {
    if (status === "待成稿") {
      return "warning";
    }
    if (status === "已投稿") {
      return "success";
    }
    return "neutral";
  }

  /**
   * 按状态、题材分类与关键词过滤通讯稿灵感列表。
   * @param {Array<object>} ideas - 全部灵感数组
   * @param {{status?: string, category?: string, keyword?: string}} [opts] - 筛选条件
   * @returns {Array<object>} 匹配结果
   */
  function filterIdeas(ideas, opts) {
    const options = opts || {};
    const status = options.status || "全部";
    const category = options.category || "全部";
    const terms = String(options.keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return (ideas || []).filter(function (item) {
      if (!item) {
        return false;
      }
      if (status !== "全部" && item.status !== status) {
        return false;
      }
      if (category !== "全部" && item.category !== category) {
        return false;
      }
      if (terms.length > 0) {
        const hay = [
          item.title,
          item.category,
          item.time,
          item.location,
          item.people,
          item.metrics,
          item.highlights
        ]
          .join(" ")
          .toLowerCase();
        return terms.every(function (kw) {
          return hay.indexOf(kw) !== -1;
        });
      }
      return true;
    });
  }

  /**
   * 汇总可用于筛选的全部题材分类（预设常用题材 + 用户自定义已录入题材）。
   * @param {Array<object>} ideas - 全部灵感数组
   * @returns {string[]} 去重后的分类列表
   */
  function getNewsCategoryList() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("newsCategories")
      : CATEGORIES;
  }

  function getAvailableCategories(ideas) {
    const set = new Set(getNewsCategoryList());
    (ideas || []).forEach(function (item) {
      if (item && item.category && String(item.category).trim()) {
        set.add(String(item.category).trim());
      }
    });
    return Array.from(set);
  }

  /**
   * 将灵感标题、题材分类与已填写的五要素拼装成带写作引导语的纯文本，便于直接发给 AI 或同事成稿。
   * @param {object} idea - 灵感记录对象
   * @returns {string} 可直接复制的写作素材纯文本
   */
  function buildMaterialText(idea) {
    const lines = [
      "请帮我根据以下素材写一篇广贺高速路政通讯稿（含3个备选标题）：",
      "主题/标题：" + (idea.title || "未填写")
    ];
    if (idea.category) {
      lines.push("题材分类：" + idea.category);
    }
    if (idea.time) {
      lines.push("时间：" + idea.time);
    }
    if (idea.location) {
      lines.push("地点/桩号：" + idea.location);
    }
    if (idea.people) {
      lines.push("人物/联动单位：" + idea.people);
    }
    if (idea.metrics) {
      lines.push("关键数据：" + idea.metrics);
    }
    if (idea.highlights) {
      lines.push("现场亮点细节：" + idea.highlights);
    }
    return lines.join("\n");
  }

  /**
   * 打开新增/编辑通讯稿灵感弹窗；支持从“车辆撞障碍物记录”传入预填字段。
   * @param {object | null} [existingOrPrefill=null] - 编辑时传已有灵感对象（含 id），预填时传不含 id 的草稿对象
   * @returns {void}
   */
  function openIdeaModal(existingOrPrefill) {
    const isEdit = Boolean(existingOrPrefill && existingOrPrefill.id);
    const seed = existingOrPrefill || {};
    const form = document.createElement("div");

    // 1. 一句话主题/标题（必填）
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "一句话概括新闻亮点或主题...";
    titleInput.maxLength = 120;
    titleInput.value = seed.title || "";
    form.appendChild(App.UI.createFormGroup("一句话主题 / 标题", titleInput, { required: true }));

    // 2. 题材分类（点击标签快选 + 自定义输入）
    const categoryInput = document.createElement("input");
    categoryInput.type = "text";
    categoryInput.className = "form-control";
    categoryInput.placeholder = "点选下方常用题材，或直接输入自定义分类";
    categoryInput.maxLength = 30;
    categoryInput.value = seed.category || "";

    const catTagBox = document.createElement("div");
    catTagBox.className = "quick-tags-box";
    function renderNewsCatTags() {
      catTagBox.textContent = "";
      getNewsCategoryList().forEach(function (cat) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-tag-btn";
        btn.textContent = cat;
        btn.addEventListener("click", function () {
          categoryInput.value = cat;
        });
        catTagBox.appendChild(btn);
      });
    }
    renderNewsCatTags();
    const manageNewsCatBtn = App.CustomDB && typeof App.CustomDB.openManagerModal === "function"
      ? (function () {
          const mb = document.createElement("button");
          mb.type = "button";
          mb.className = "btn btn-sm btn-ghost-subtle";
          mb.textContent = "管理题材";
          mb.addEventListener("click", function () {
            App.CustomDB.openManagerModal({ focusKey: "newsCategories", onChanged: renderNewsCatTags });
          });
          return mb;
        })()
      : null;
    const catGroup = App.UI.createFormGroup("题材分类", categoryInput, { rightEl: manageNewsCatBtn });
    catGroup.appendChild(catTagBox);
    form.appendChild(catGroup);

    // 3. 状态
    const statusSelect = document.createElement("select");
    statusSelect.className = "form-control";
    STATUSES.forEach(function (st) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = st;
      statusSelect.appendChild(opt);
    });
    statusSelect.value = seed.status && STATUSES.indexOf(seed.status) !== -1 ? seed.status : STATUSES[0];
    form.appendChild(App.UI.createFormGroup("稿件状态", statusSelect));

    // 4. 五要素快捷填空（均为选填纯文本）
    const row1 = document.createElement("div");
    row1.className = "form-row-2";

    const timeInput = document.createElement("input");
    timeInput.type = "text";
    timeInput.className = "form-control";
    timeInput.placeholder = "如：12月22日 14:20";
    timeInput.value = seed.time || "";

    const locInput = document.createElement("input");
    locInput.type = "text";
    locInput.className = "form-control";
    locInput.placeholder = "如：K2668+200 上行";
    locInput.value = seed.location || "";

    row1.appendChild(App.UI.createFormGroup("时间（选填）", timeInput));
    row1.appendChild(App.UI.createFormGroup("地点 / 桩号（选填）", locInput));
    form.appendChild(row1);

    const peopleInput = document.createElement("input");
    peopleInput.type = "text";
    peopleInput.className = "form-control";
    peopleInput.placeholder = "如：路政中队、高速交警、养护班组";
    peopleInput.value = seed.people || "";
    form.appendChild(App.UI.createFormGroup("人物 / 联动单位（选填）", peopleInput));

    const metricsInput = document.createElement("input");
    metricsInput.type = "text";
    metricsInput.className = "form-control";
    metricsInput.placeholder = "如：15分钟快速清障、排查隐患3处";
    metricsInput.value = seed.metrics || "";
    form.appendChild(App.UI.createFormGroup("关键数据（选填，如耗时/数量）", metricsInput));

    const highlightsInput = document.createElement("textarea");
    highlightsInput.className = "form-control";
    highlightsInput.placeholder = "记录现场感人细节、应急处置亮点或车牌/障碍物情况...";
    highlightsInput.value = seed.highlights || "";
    form.appendChild(App.UI.createFormGroup("现场亮点细节（选填）", highlightsInput));

    const imagePicker = App.UI.createImagePicker({
      initialIds: isEdit ? existingOrPrefill.imageIds : [],
      label: "现场配图（选填，最多 6 张）"
    });
    form.appendChild(imagePicker.element);

    // 底部按钮
    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存灵感";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let saved = false;
    const close = App.UI.openModal({
      title: isEdit ? "编辑通讯稿灵感" : "新增通讯稿灵感",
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
        App.UI.showToast("照片正在压缩保存，请稍候片刻", "warning");
        return;
      }
      const title = titleInput.value.trim();
      if (!title) {
        App.UI.showToast("请填写一句话主题/标题", "warning");
        titleInput.focus();
        return;
      }

      const data = App.getData();
      if (!Array.isArray(data.newsIdeas)) {
        data.newsIdeas = [];
      }
      const now = Date.now();
      const record = {
        id: isEdit ? existingOrPrefill.id : App.Utils.generateId("idea"),
        title: title,
        category: categoryInput.value.trim(),
        status: statusSelect.value,
        time: timeInput.value.trim(),
        location: locInput.value.trim(),
        people: peopleInput.value.trim(),
        metrics: metricsInput.value.trim(),
        highlights: highlightsInput.value.trim(),
        imageIds: imagePicker.getImageIds(),
        createdAt: isEdit ? existingOrPrefill.createdAt || now : now,
        updatedAt: now
      };

      if (isEdit) {
        data.newsIdeas = data.newsIdeas.map(function (x) {
          return x.id === record.id ? record : x;
        });
      } else {
        data.newsIdeas.unshift(record);
      }

      saved = true;
      imagePicker.commitDeletions();
      App.commitData();
      close();
      App.UI.showToast(isEdit ? "通讯稿灵感已更新" : "通讯稿灵感已保存", "success");
    });
  }

  /**
   * 渲染通讯稿灵感子视图（带返回按钮、状态/题材筛选、关键词搜索与灵感卡片列表）。
   * @param {HTMLElement} container - 挂载容器
   * @param {{onBack?: Function}} [options] - 返回当班情况回调
   * @returns {void}
   */
  function render(container, options) {
    const opts = options || {};
    const data = App.getData();
    const ideas = Array.isArray(data.newsIdeas) ? data.newsIdeas : [];
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    // 1. 顶部返回与新增栏
    const headCard = document.createElement("section");
    headCard.className = "card";
    const headRow = document.createElement("div");
    headRow.className = "card-header";
    headRow.style.marginBottom = "0";

    const leftGroup = document.createElement("div");
    leftGroup.className = "badge-row";

    if (typeof opts.onBack === "function") {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "btn btn-sm btn-outline";
      backBtn.textContent = "‹ 返回当班情况";
      backBtn.addEventListener("click", opts.onBack);
      leftGroup.appendChild(backBtn);
    }

    const titleEl = document.createElement("h2");
    titleEl.className = "card-title";
    titleEl.textContent = "通讯稿灵感（" + ideas.length + "）";
    leftGroup.appendChild(titleEl);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-primary";
    addBtn.textContent = "+ 记灵感";
    addBtn.addEventListener("click", function () {
      openIdeaModal(null);
    });

    headRow.appendChild(leftGroup);
    headRow.appendChild(addBtn);
    headCard.appendChild(headRow);
    wrap.appendChild(headCard);

    // 2. 搜索、状态与题材分类筛选卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索标题、题材、地点、人物或亮点细节...";
    searchInput.value = searchKeyword;
    searchInput.style.marginBottom = "10px";
    filterCard.appendChild(searchInput);

    const statusLabel = document.createElement("div");
    statusLabel.className = "text-muted";
    statusLabel.style.marginBottom = "6px";
    statusLabel.textContent = "按状态筛选";
    filterCard.appendChild(statusLabel);

    const statusChips = document.createElement("div");
    statusChips.className = "chip-scroll-x";
    ["全部"].concat(STATUSES).forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (filterStatus === st ? " is-active" : "");
      btn.textContent = st;
      btn.addEventListener("click", function () {
        filterStatus = st;
        App.renderCurrentTab();
      });
      statusChips.appendChild(btn);
    });
    filterCard.appendChild(statusChips);

    const catLabel = document.createElement("div");
    catLabel.className = "text-muted";
    catLabel.style.margin = "10px 0 6px";
    catLabel.textContent = "按题材分类筛选";
    filterCard.appendChild(catLabel);

    const catChips = document.createElement("div");
    catChips.className = "chip-scroll-x";
    ["全部"].concat(getAvailableCategories(ideas)).forEach(function (cat) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (filterCategory === cat ? " is-active" : "");
      btn.textContent = cat === "全部" ? "全部题材" : cat;
      btn.addEventListener("click", function () {
        filterCategory = cat;
        App.renderCurrentTab();
      });
      catChips.appendChild(btn);
    });
    filterCard.appendChild(catChips);
    wrap.appendChild(filterCard);

    // 3. 灵感列表容器（局部刷新防止搜索掉焦点）
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderList() {
      listBox.textContent = "";
      const filtered = filterIdeas(ideas, {
        status: filterStatus,
        category: filterCategory,
        keyword: searchKeyword
      });

      if (filtered.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            ideas.length === 0 ? "暂无通讯稿灵感记录" : "当前筛选条件下暂无灵感",
            ideas.length === 0
              ? "外业巡查遇到应急处突、便民服务或联合执法亮点时，随时点右下角“+”记录五要素，一键复制成稿素材。"
              : "可清空搜索词或切换上方状态/题材筛选。",
            ideas.length === 0 ? "新增第一条灵感" : "",
            function () {
              openIdeaModal(null);
            }
          )
        );
        return;
      }

      const fragment = document.createDocumentFragment();
      filtered.forEach(function (item) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = item.title;

        const badges = document.createElement("div");
        badges.className = "badge-row";
        badges.appendChild(App.UI.createBadge(item.status || "仅灵感", getStatusTone(item.status)));
        if (item.category) {
          badges.appendChild(App.UI.createBadge(item.category, "primary"));
        }
        head.appendChild(h3);
        head.appendChild(badges);
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        if (item.time) {
          const s = document.createElement("span");
          s.textContent = "时间：" + item.time;
          meta.appendChild(s);
        }
        if (item.location) {
          const s = document.createElement("span");
          s.textContent = "地点：" + item.location;
          meta.appendChild(s);
        }
        if (item.people) {
          const s = document.createElement("span");
          s.textContent = "人物/单位：" + item.people;
          meta.appendChild(s);
        }
        if (item.metrics) {
          const s = document.createElement("span");
          s.textContent = "数据：" + item.metrics;
          meta.appendChild(s);
        }
        if (meta.children.length > 0) {
          card.appendChild(meta);
        }

        if (item.highlights) {
          const note = document.createElement("p");
          note.className = "card-note";
          note.textContent = "亮点细节：" + item.highlights;
          card.appendChild(note);
        }

        const photoStrip = App.UI.createImageStrip({
          imageIds: item.imageIds,
          onDeleteImage: function (deletedId) {
            item.imageIds = (item.imageIds || []).filter(function (id) {
              return id !== deletedId;
            });
            item.updatedAt = Date.now();
            if (App.ImageStore) {
              App.ImageStore.deleteImage(deletedId);
            }
            App.commitData();
            App.UI.showToast("已删除该现场配图", "info");
          }
        });
        if (photoStrip) {
          card.appendChild(photoStrip);
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-primary";
        copyBtn.textContent = "复制素材";
        copyBtn.addEventListener("click", function () {
          App.Utils.copyText(buildMaterialText(item)).then(function (ok) {
            App.UI.showToast(ok ? "已复制写作素材" : "复制失败，请检查浏览器权限", ok ? "success" : "error");
          });
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openIdeaModal(item);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除灵感“" + item.title + "”吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (ok) {
            if (!ok) {
              return;
            }
            data.newsIdeas = ideas.filter(function (x) {
              return x.id !== item.id;
            });
            if (App.ImageStore && Array.isArray(item.imageIds) && item.imageIds.length > 0) {
              App.ImageStore.deleteImages(item.imageIds);
            }
            App.commitData();
            App.UI.showToast("已删除灵感记录", "info");
          });
        });

        actions.appendChild(copyBtn);
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);
        fragment.appendChild(card);
      });
      listBox.appendChild(fragment);
    }

    searchInput.addEventListener("input", function () {
      searchKeyword = searchInput.value;
      renderList();
    });
    renderList();

    container.appendChild(wrap);
  }

  App.Modules = App.Modules || {};
  App.Modules["news-ideas"] = {
    render: render,
    openIdeaModal: openIdeaModal,
    buildMaterialText: buildMaterialText,
    filterIdeas: filterIdeas
  };
})(window);
