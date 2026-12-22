(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /**
   * 维护当前正在编辑的计算单草稿状态，避免切行增删或查标准返回时丢失已填字段。
   * @returns {object} 默认空白草稿
   */
  function createDraft() {
    return {
      editingId: null,
      plate: "",
      occurredAt: App.Utils.toDateTimeLocalValue(new Date()),
      location: "",
      items: [{ name: "", unitPrice: "", quantity: "1" }]
    };
  }

  let activeSubTab = "calculator";
  let draft = createDraft();
  let searchPlate = "";

  // 标准速查筛选状态
  let stdDocFilter = "all";
  let stdCategoryFilter = "全部";
  let stdKeyword = "";

  /**
   * 计算单行小计与全部明细总金额。
   * @param {Array<{name: string, unitPrice: string|number, quantity: string|number}>} items - 明细行数组
   * @returns {{normalizedItems: Array<object>, total: number}} 规范化明细与总计
   */
  function calculateTotals(items) {
    let total = 0;
    const normalizedItems = items.map(function (row) {
      const price = Math.max(0, Number(row.unitPrice) || 0);
      const qty = Math.max(0, Number(row.quantity) || 0);
      const subtotal = App.Utils.roundMoney(price * qty);
      total = App.Utils.roundMoney(total + subtotal);
      return {
        name: String(row.name || "").trim(),
        unitPrice: App.Utils.roundMoney(price),
        quantity: qty,
        subtotal: subtotal
      };
    });
    return { normalizedItems: normalizedItems, total: total };
  }

  /**
   * 统计当前草稿中已填写名称的有效项目行数。
   * @returns {number} 有效行数
   */
  function getDraftFilledCount() {
    return draft.items.filter(function (row) {
      return String(row.name || "").trim() !== "";
    }).length;
  }

  /**
   * 从赔偿标准库将选中的条目一键加入当前计算单。
   * 若草稿仅有一行默认空白行，则直接复用该行避免产生多余空行。
   * @param {object} stdItem - 标准库条目
   * @returns {void}
   */
  function appendStandardToDraft(stdItem) {
    const label = stdItem.spec ? stdItem.name + "（" + stdItem.spec + "）" : stdItem.name;
    const priceStr = stdItem.price !== null && stdItem.price !== undefined ? String(stdItem.price) : "";

    const isSingleEmpty =
      draft.items.length === 1 &&
      !String(draft.items[0].name || "").trim() &&
      !String(draft.items[0].unitPrice || "").trim();

    if (isSingleEmpty) {
      draft.items[0] = { name: label, unitPrice: priceStr, quantity: "1" };
    } else {
      draft.items.push({ name: label, unitPrice: priceStr, quantity: "1" });
    }
  }

  /**
   * 生成规整的纯文本赔补偿明细，方便直接粘贴到微信/工作群汇报。
   * @param {{plate: string, occurredAt: string, location: string, items: Array<object>, totalAmount: number}} record - 计算单记录
   * @returns {string} 规整纯文本
   */
  function buildReportText(record) {
    const lines = [
      "【路产赔补偿明细】",
      "车牌号：" + (record.plate || "未填写"),
      "发生时间：" + (App.Utils.formatDateTime(record.occurredAt) || "未填写"),
      "地点/桩号：" + (record.location || "未填写"),
      "受损项目明细："
    ];

    (record.items || []).forEach(function (item, index) {
      lines.push(
        index +
          1 +
          ". " +
          (item.name || "未命名项目") +
          "：单价 " +
          App.Utils.formatMoney(item.unitPrice) +
          " 元 × 数量 " +
          item.quantity +
          " = " +
          App.Utils.formatMoney(item.subtotal) +
          " 元"
      );
    });

    lines.push("总赔偿金额：¥ " + App.Utils.formatMoney(record.totalAmount) + " 元");
    return lines.join("\n");
  }

  /**
   * 将本次手动录入的“项目名称 + 单价”写入历史记忆，供下次输入下拉联想。
   * @param {Array<{name: string, unitPrice: number}>} validItems - 有效明细行
   * @returns {void}
   */
  function rememberPrices(validItems) {
    const data = App.getData();
    const map = new Map();
    (data.priceMemory || []).forEach(function (entry) {
      if (entry && entry.name) {
        map.set(entry.name, entry);
      }
    });

    const now = Date.now();
    validItems.forEach(function (item) {
      if (item.name && item.unitPrice > 0) {
        map.set(item.name, {
          name: item.name,
          unitPrice: item.unitPrice,
          updatedAt: now
        });
      }
    });

    data.priceMemory = Array.from(map.values()).sort(function (a, b) {
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }

  /**
   * 根据历史记忆查找与项目名称匹配的单价。
   * @param {string} name - 项目名称
   * @returns {number | null} 匹配到的历史单价
   */
  function findRememberedPrice(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      return null;
    }
    const list = App.getData().priceMemory || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].name === trimmed) {
        return list[i].unitPrice;
      }
    }
    return null;
  }

  // ==================== 子 Tab 1：现场算价与留痕 ====================

  /**
   * 渲染现场算价表单与按车牌号搜索的历史留痕列表。
   * @param {HTMLElement} wrap - 页面容器
   * @returns {void}
   */
  function renderCalculatorTab(wrap) {
    const data = App.getData();

    // 历史项目+单价记忆 datalist（仅包含用户自己录入过的项）
    const datalistId = "price-memory-datalist";
    const datalist = document.createElement("datalist");
    datalist.id = datalistId;
    (data.priceMemory || []).forEach(function (entry) {
      const opt = document.createElement("option");
      opt.value = entry.name;
      opt.label = "上次单价：" + App.Utils.formatMoney(entry.unitPrice) + " 元";
      datalist.appendChild(opt);
    });
    wrap.appendChild(datalist);

    // 1. 新建/编辑计算单卡片
    const formCard = document.createElement("section");
    formCard.className = "card";

    const cardHead = document.createElement("div");
    cardHead.className = "card-header";
    const cardTitle = document.createElement("h2");
    cardTitle.className = "card-title";
    cardTitle.textContent = draft.editingId ? "编辑赔补偿计算单" : "新建赔补偿计算单";
    cardHead.appendChild(cardTitle);

    const headRight = document.createElement("div");
    headRight.className = "badge-row";

    const openStdBtn = document.createElement("button");
    openStdBtn.type = "button";
    openStdBtn.className = "btn btn-sm btn-secondary";
    openStdBtn.textContent = "查标准选价";
    openStdBtn.addEventListener("click", function () {
      activeSubTab = "standards";
      App.renderCurrentTab();
    });
    headRight.appendChild(openStdBtn);

    if (draft.editingId) {
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn btn-sm btn-outline";
      resetBtn.textContent = "取消编辑";
      resetBtn.addEventListener("click", function () {
        draft = createDraft();
        App.renderCurrentTab();
      });
      headRight.appendChild(resetBtn);
    }
    cardHead.appendChild(headRight);
    formCard.appendChild(cardHead);

    // 车牌号（必填）
    const plateInput = document.createElement("input");
    plateInput.id = "comp-plate-input";
    plateInput.type = "text";
    plateInput.className = "form-control";
    plateInput.placeholder = "如：粤A12345";
    plateInput.value = draft.plate;
    plateInput.addEventListener("input", function () {
      draft.plate = plateInput.value.toUpperCase();
    });
    formCard.appendChild(App.UI.createFormGroup("车牌号", plateInput, { required: true }));

    // 发生时间 + 地点/桩号
    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const timeInput = document.createElement("input");
    timeInput.id = "comp-time-input";
    timeInput.type = "datetime-local";
    timeInput.className = "form-control";
    timeInput.value = draft.occurredAt;
    timeInput.addEventListener("change", function () {
      draft.occurredAt = timeInput.value;
    });

    const locInput = document.createElement("input");
    locInput.id = "comp-location-input";
    locInput.type = "text";
    locInput.className = "form-control";
    locInput.placeholder = "如：K88+600 下行";
    locInput.value = draft.location;
    locInput.addEventListener("input", function () {
      draft.location = locInput.value;
    });

    row2.appendChild(App.UI.createFormGroup("发生时间", timeInput));
    row2.appendChild(App.UI.createFormGroup("地点 / 桩号", locInput));
    formCard.appendChild(row2);

    // 动态明细行区域
    const itemsHead = document.createElement("div");
    itemsHead.className = "form-label-row";
    itemsHead.style.margin = "4px 0 8px";
    const itemsLabel = document.createElement("span");
    itemsLabel.className = "form-label";
    itemsLabel.textContent = "受损路产项目明细";
    const addLineBtn = document.createElement("button");
    addLineBtn.type = "button";
    addLineBtn.className = "btn btn-sm btn-secondary";
    addLineBtn.textContent = "+ 添加项目行";
    addLineBtn.addEventListener("click", function () {
      draft.items.push({ name: "", unitPrice: "", quantity: "1" });
      App.renderCurrentTab();
    });
    itemsHead.appendChild(itemsLabel);
    itemsHead.appendChild(addLineBtn);
    formCard.appendChild(itemsHead);

    const totalValueEl = document.createElement("span");
    totalValueEl.className = "total-bar-value";

    function updateTotalDisplay() {
      const calc = calculateTotals(draft.items);
      totalValueEl.textContent = "¥ " + App.Utils.formatMoney(calc.total);
    }

    draft.items.forEach(function (row, idx) {
      const lineCard = document.createElement("div");
      lineCard.className = "line-item-card";

      const lineHead = document.createElement("div");
      lineHead.className = "line-item-head";
      const lineTitle = document.createElement("span");
      lineTitle.textContent = "项目 #" + (idx + 1);
      lineHead.appendChild(lineTitle);

      if (draft.items.length > 1) {
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn btn-sm btn-danger-outline";
        removeBtn.textContent = "删除行";
        removeBtn.addEventListener("click", function () {
          draft.items.splice(idx, 1);
          App.renderCurrentTab();
        });
        lineHead.appendChild(removeBtn);
      }
      lineCard.appendChild(lineHead);

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "form-control";
      nameInput.setAttribute("list", datalistId);
      nameInput.placeholder = "项目名称（输入联想历史单价，或点上方查标准选价）";
      nameInput.value = row.name;
      nameInput.style.marginBottom = "8px";

      const numsRow = document.createElement("div");
      numsRow.className = "form-row-2";

      const priceInput = document.createElement("input");
      priceInput.type = "number";
      priceInput.inputMode = "decimal";
      priceInput.min = "0";
      priceInput.step = "0.01";
      priceInput.className = "form-control";
      priceInput.placeholder = "单价（元）";
      priceInput.value = row.unitPrice;

      const qtyInput = document.createElement("input");
      qtyInput.type = "number";
      qtyInput.inputMode = "decimal";
      qtyInput.min = "0";
      qtyInput.step = "any";
      qtyInput.className = "form-control";
      qtyInput.placeholder = "数量";
      qtyInput.value = row.quantity;

      const subtotalEl = document.createElement("div");
      subtotalEl.className = "line-subtotal";

      function refreshLineSubtotal() {
        const sub = App.Utils.roundMoney(
          Math.max(0, Number(row.unitPrice) || 0) * Math.max(0, Number(row.quantity) || 0)
        );
        subtotalEl.textContent = "行小计：¥ " + App.Utils.formatMoney(sub);
        updateTotalDisplay();
      }

      nameInput.addEventListener("input", function () {
        row.name = nameInput.value;
        // 命中历史记忆且当前单价为空时，自动带出上次录入单价
        const remembered = findRememberedPrice(row.name);
        if (remembered !== null && (row.unitPrice === "" || Number(row.unitPrice) === 0)) {
          row.unitPrice = String(remembered);
          priceInput.value = String(remembered);
          refreshLineSubtotal();
        }
      });

      priceInput.addEventListener("input", function () {
        row.unitPrice = priceInput.value;
        refreshLineSubtotal();
      });

      qtyInput.addEventListener("input", function () {
        row.quantity = qtyInput.value;
        refreshLineSubtotal();
      });

      numsRow.appendChild(App.UI.createFormGroup("单价（元）", priceInput));
      numsRow.appendChild(App.UI.createFormGroup("数量", qtyInput));

      lineCard.appendChild(nameInput);
      lineCard.appendChild(numsRow);
      lineCard.appendChild(subtotalEl);
      refreshLineSubtotal();
      formCard.appendChild(lineCard);
    });

    // 底部大字号总赔偿金额
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    const totalLabel = document.createElement("span");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "总赔偿金额";
    totalBar.appendChild(totalLabel);
    totalBar.appendChild(totalValueEl);
    updateTotalDisplay();
    formCard.appendChild(totalBar);

    // 操作按钮：保存留痕 + 一键复制明细文本
    const formActions = document.createElement("div");
    formActions.className = "form-row-2";

    const copyDraftBtn = document.createElement("button");
    copyDraftBtn.type = "button";
    copyDraftBtn.className = "btn btn-secondary btn-block";
    copyDraftBtn.textContent = "一键复制明细文本";
    copyDraftBtn.addEventListener("click", function () {
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name || x.unitPrice > 0;
      });
      if (!draft.plate.trim()) {
        App.UI.showToast("请先填写车牌号", "warning");
        plateInput.focus();
        return;
      }
      if (validItems.length === 0) {
        App.UI.showToast("请至少填写一条受损项目明细", "warning");
        return;
      }
      const text = buildReportText({
        plate: draft.plate.trim().toUpperCase(),
        occurredAt: draft.occurredAt,
        location: draft.location.trim(),
        items: validItems,
        totalAmount: calc.total
      });
      App.Utils.copyText(text).then(function (ok) {
        App.UI.showToast(ok ? "已复制明细文本，可直接发群汇报" : "复制失败，请检查浏览器权限", ok ? "success" : "error");
      });
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.textContent = draft.editingId ? "保存修改" : "保存计算记录";
    saveBtn.addEventListener("click", function () {
      const plate = draft.plate.trim().toUpperCase();
      if (!plate) {
        App.UI.showToast("车牌号为必填项", "warning");
        plateInput.focus();
        return;
      }
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name !== "";
      });
      if (validItems.length === 0) {
        App.UI.showToast("请至少填写一条带项目名称的明细", "warning");
        return;
      }

      const now = Date.now();
      const occurredIso = draft.occurredAt ? new Date(draft.occurredAt).toISOString() : new Date().toISOString();
      const record = {
        id: draft.editingId || App.Utils.generateId("comp"),
        plate: plate,
        occurredAt: occurredIso,
        location: draft.location.trim(),
        items: validItems,
        totalAmount: calc.total,
        createdAt: now,
        updatedAt: now
      };

      if (draft.editingId) {
        data.compensations = data.compensations.map(function (c) {
          if (c.id === draft.editingId) {
            record.createdAt = c.createdAt || now;
            return record;
          }
          return c;
        });
      } else {
        data.compensations.unshift(record);
      }

      rememberPrices(validItems);
      draft = createDraft();
      App.commitData();
      App.UI.showToast("赔补偿记录已保存，并已记住项目单价", "success");
    });

    formActions.appendChild(copyDraftBtn);
    formActions.appendChild(saveBtn);
    formCard.appendChild(formActions);
    wrap.appendChild(formCard);

    // 2. 历史赔补偿记录与车牌号搜索
    const searchCard = document.createElement("section");
    searchCard.className = "card";
    const searchHead = document.createElement("div");
    searchHead.className = "card-header";
    const searchTitle = document.createElement("h2");
    searchTitle.className = "card-title";
    searchTitle.textContent = "历史赔补偿记录（" + data.compensations.length + "）";
    searchHead.appendChild(searchTitle);
    searchCard.appendChild(searchHead);

    const searchRow = document.createElement("div");
    searchRow.className = "search-row";
    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "按车牌号搜索历史记录...";
    searchInput.value = searchPlate;
    searchInput.addEventListener("input", function () {
      searchPlate = searchInput.value.trim().toUpperCase();
      renderHistoryList();
    });
    searchRow.appendChild(searchInput);
    searchCard.appendChild(searchRow);
    wrap.appendChild(searchCard);

    const historyBox = document.createElement("div");
    historyBox.className = "section-stack";
    wrap.appendChild(historyBox);

    function renderHistoryList() {
      historyBox.textContent = "";
      const list = data.compensations.filter(function (rec) {
        if (!searchPlate) {
          return true;
        }
        return String(rec.plate || "").toUpperCase().indexOf(searchPlate) !== -1;
      });

      if (list.length === 0) {
        historyBox.appendChild(
          App.UI.createEmptyState(
            data.compensations.length === 0 ? "暂无历史赔补偿记录" : "未找到匹配该车牌号的记录",
            data.compensations.length === 0
              ? "在上方录入受损路产项目（或从“赔偿标准速查”一键加入）并保存后，系统会自动留痕并记住单价。"
              : "请检查车牌号关键词是否正确。"
          )
        );
        return;
      }

      list.forEach(function (rec) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const title = document.createElement("h3");
        title.className = "card-title";
        title.textContent = rec.plate;
        const amountBadge = App.UI.createBadge("¥ " + App.Utils.formatMoney(rec.totalAmount), "primary");
        head.appendChild(title);
        head.appendChild(amountBadge);
        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const tEl = document.createElement("span");
        tEl.textContent = "时间：" + App.Utils.formatDateTime(rec.occurredAt);
        meta.appendChild(tEl);
        if (rec.location) {
          const lEl = document.createElement("span");
          lEl.textContent = "地点/桩号：" + rec.location;
          meta.appendChild(lEl);
        }
        card.appendChild(meta);

        const detailBox = document.createElement("div");
        detailBox.className = "card-note";
        detailBox.textContent = (rec.items || [])
          .map(function (it, i) {
            return (
              i +
              1 +
              ". " +
              it.name +
              "（¥" +
              App.Utils.formatMoney(it.unitPrice) +
              " × " +
              it.quantity +
              " = ¥" +
              App.Utils.formatMoney(it.subtotal) +
              "）"
            );
          })
          .join("\n");
        card.appendChild(detailBox);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "btn btn-sm btn-secondary";
        copyBtn.textContent = "复制明细文本";
        copyBtn.addEventListener("click", function () {
          App.Utils.copyText(buildReportText(rec)).then(function (ok) {
            App.UI.showToast(ok ? "已复制该条明细文本" : "复制失败", ok ? "success" : "error");
          });
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          draft = {
            editingId: rec.id,
            plate: rec.plate || "",
            occurredAt: App.Utils.toDateTimeLocalValue(rec.occurredAt),
            location: rec.location || "",
            items: (rec.items || []).map(function (it) {
              return {
                name: it.name || "",
                unitPrice: String(it.unitPrice),
                quantity: String(it.quantity)
              };
            })
          };
          if (draft.items.length === 0) {
            draft.items.push({ name: "", unitPrice: "", quantity: "1" });
          }
          App.renderCurrentTab();
          global.scrollTo({ top: 0, behavior: "smooth" });
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("确认删除", "确定要删除车牌“" + rec.plate + "”的赔补偿记录吗？", {
            confirmText: "删除",
            danger: true
          }).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            data.compensations = data.compensations.filter(function (c) {
              return c.id !== rec.id;
            });
            App.commitData();
            App.UI.showToast("已删除赔补偿记录", "info");
          });
        });

        actions.appendChild(copyBtn);
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);
        historyBox.appendChild(card);
      });
    }

    renderHistoryList();
  }

  // ==================== 子 Tab 2：广东省赔补偿标准速查 ====================

  /**
   * 渲染官方赔偿标准速查视图（支持版本切换、大类筛选、多关键词秒搜与一键加入计算单）。
   * @param {HTMLElement} wrap - 页面容器
   * @returns {void}
   */
  function renderStandardsTab(wrap) {
    const stdLib = App.CompensationStandards;
    if (!stdLib || !Array.isArray(stdLib.items)) {
      wrap.appendChild(App.UI.createEmptyState("标准数据未加载", "请确认 js/data/compensation-standards.js 文件存在。"));
      return;
    }

    // 若当前计算单已有选入项目，顶部提示并可一键跳回算价页
    const filledCount = getDraftFilledCount();
    const cartBar = document.createElement("div");
    cartBar.className = "std-cart-bar";
    cartBar.hidden = filledCount === 0;
    const cartText = document.createElement("span");
    cartText.textContent = "当前计算单已选 " + filledCount + " 项受损项目";
    const goCalcBtn = document.createElement("button");
    goCalcBtn.type = "button";
    goCalcBtn.className = "btn btn-sm btn-primary";
    goCalcBtn.textContent = "去算价";
    goCalcBtn.addEventListener("click", function () {
      activeSubTab = "calculator";
      App.renderCurrentTab();
    });
    cartBar.appendChild(cartText);
    cartBar.appendChild(goCalcBtn);
    wrap.appendChild(cartBar);

    // 筛选与搜索卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "输入关键词秒搜（支持空格多词，如：波形 立柱 / 油 沥青 / 防撞垫）";
    searchInput.value = stdKeyword;
    searchInput.style.marginBottom = "10px";
    filterCard.appendChild(searchInput);

    // 文件版本切换
    const docChips = document.createElement("div");
    docChips.className = "chip-scroll";
    docChips.style.marginBottom = "10px";
    [
      { id: "all", label: "全部两份文件" },
      { id: "gd2020", label: "2020指导标准（352号）" },
      { id: "gd1998", label: "1998标准及1999增补" }
    ].forEach(function (opt) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (stdDocFilter === opt.id ? " is-active" : "");
      btn.textContent = opt.label;
      btn.addEventListener("click", function () {
        stdDocFilter = opt.id;
        stdCategoryFilter = "全部";
        App.renderCurrentTab();
      });
      docChips.appendChild(btn);
    });
    filterCard.appendChild(docChips);

    // 工程大类下拉筛选
    const categories = stdLib.getCategories(stdDocFilter);
    const catSelect = document.createElement("select");
    catSelect.className = "form-control";
    const allOpt = document.createElement("option");
    allOpt.value = "全部";
    allOpt.textContent = "全部工程大类（" + categories.length + " 类）";
    catSelect.appendChild(allOpt);
    categories.forEach(function (cat) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      catSelect.appendChild(opt);
    });
    catSelect.value = categories.indexOf(stdCategoryFilter) !== -1 ? stdCategoryFilter : "全部";
    catSelect.addEventListener("change", function () {
      stdCategoryFilter = catSelect.value;
      renderMatchedList();
    });
    filterCard.appendChild(catSelect);

    // 折叠展示官方计赔通则，避免占用首屏空间
    const rulesDetails = document.createElement("details");
    rulesDetails.className = "std-rules-details";
    const rulesSummary = document.createElement("summary");
    rulesSummary.textContent = "查看两份文件通用计赔说明（点击展开）";
    rulesDetails.appendChild(rulesSummary);

    stdLib.documents.forEach(function (doc) {
      if (stdDocFilter !== "all" && doc.id !== stdDocFilter) {
        return;
      }
      const docTitle = document.createElement("div");
      docTitle.style.marginTop = "8px";
      docTitle.style.fontWeight = "700";
      docTitle.style.color = "var(--text-main)";
      docTitle.textContent = doc.docNo + " · " + doc.title;
      rulesDetails.appendChild(docTitle);

      const ul = document.createElement("ul");
      doc.generalNotes.forEach(function (line) {
        const li = document.createElement("li");
        li.textContent = line;
        ul.appendChild(li);
      });
      rulesDetails.appendChild(ul);
    });
    filterCard.appendChild(rulesDetails);
    wrap.appendChild(filterCard);

    // 结果统计与列表容器
    const countBar = document.createElement("div");
    countBar.className = "text-muted";
    countBar.style.padding = "0 4px";
    wrap.appendChild(countBar);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    wrap.appendChild(listBox);

    function renderMatchedList() {
      listBox.textContent = "";
      const terms = stdKeyword
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

      const matched = stdLib.items.filter(function (item) {
        if (stdDocFilter !== "all" && item.docId !== stdDocFilter) {
          return false;
        }
        if (stdCategoryFilter !== "全部" && item.category !== stdCategoryFilter) {
          return false;
        }
        if (terms.length === 0) {
          return true;
        }
        return terms.every(function (kw) {
          return item.searchIndex.indexOf(kw) !== -1;
        });
      });

      countBar.textContent = "共匹配 " + matched.length + " 条收费标准（点击“加入计算单”可自动带入单价）";

      if (matched.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState("未找到匹配的赔偿标准", "可尝试缩短关键词，或切换至“全部两份文件”查询。")
        );
        return;
      }

      const fragment = document.createDocumentFragment();
      matched.forEach(function (item) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";

        const titleWrap = document.createElement("div");
        titleWrap.style.minWidth = "0";
        const h3 = document.createElement("h3");
        h3.className = "card-title";
        h3.textContent = item.name;
        titleWrap.appendChild(h3);

        const badgeRow = document.createElement("div");
        badgeRow.className = "badge-row";
        badgeRow.style.marginTop = "6px";
        badgeRow.appendChild(
          App.UI.createBadge(item.docShortName, item.docId === "gd2020" ? "primary" : "neutral")
        );
        badgeRow.appendChild(App.UI.createBadge("序号 " + item.code, "neutral"));
        titleWrap.appendChild(badgeRow);

        head.appendChild(titleWrap);

        if (item.price !== null) {
          const priceEl = document.createElement("div");
          priceEl.className = "std-price";
          priceEl.textContent = "¥" + item.price;
          if (item.unit) {
            const unitSpan = document.createElement("span");
            unitSpan.className = "std-price-unit";
            unitSpan.textContent = "/" + item.unit;
            priceEl.appendChild(unitSpan);
          }
          head.appendChild(priceEl);
        } else {
          head.appendChild(App.UI.createBadge(item.priceText || "按实计算", "warning"));
        }

        card.appendChild(head);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const catSpan = document.createElement("span");
        catSpan.textContent = "大类：" + item.category;
        meta.appendChild(catSpan);
        if (item.spec) {
          const specSpan = document.createElement("span");
          specSpan.textContent = "规格/内容：" + item.spec;
          meta.appendChild(specSpan);
        }
        if (item.unit && item.price === null) {
          const unitInfo = document.createElement("span");
          unitInfo.textContent = "计费单位：" + item.unit;
          meta.appendChild(unitInfo);
        }
        card.appendChild(meta);

        if (item.note) {
          const noteEl = document.createElement("p");
          noteEl.className = "card-note";
          noteEl.textContent = "备注：" + item.note;
          card.appendChild(noteEl);
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "btn btn-sm btn-primary";
        addBtn.textContent = item.price !== null ? "+ 加入计算单" : "+ 加入计算单（手填单价）";
        addBtn.addEventListener("click", function () {
          appendStandardToDraft(item);
          const count = getDraftFilledCount();
          cartText.textContent = "当前计算单已选 " + count + " 项受损项目";
          cartBar.hidden = false;
          App.UI.showToast("已加入计算单：" + item.name, "success");
        });

        const addAndGoBtn = document.createElement("button");
        addAndGoBtn.type = "button";
        addAndGoBtn.className = "btn btn-sm btn-secondary";
        addAndGoBtn.textContent = "加入并去算价";
        addAndGoBtn.addEventListener("click", function () {
          appendStandardToDraft(item);
          activeSubTab = "calculator";
          App.renderCurrentTab();
          App.UI.showToast("已带入计算单", "success");
        });

        actions.appendChild(addBtn);
        actions.appendChild(addAndGoBtn);
        card.appendChild(actions);

        fragment.appendChild(card);
      });

      listBox.appendChild(fragment);
    }

    searchInput.addEventListener("input", function () {
      stdKeyword = searchInput.value;
      renderMatchedList();
    });

    renderMatchedList();
  }

  /**
   * 渲染赔补偿主视图（包含“现场算价与留痕”和“赔偿标准速查”双子 Tab）。
   * @param {HTMLElement} container - 主内容挂载容器
   * @returns {void}
   */
  function render(container) {
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const subTabs = document.createElement("div");
    subTabs.className = "sub-tabs sub-tabs-2";
    [
      { key: "calculator", label: "现场算价与留痕" },
      { key: "standards", label: "赔偿标准速查" }
    ].forEach(function (tab) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sub-tab-btn" + (activeSubTab === tab.key ? " is-active" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", function () {
        activeSubTab = tab.key;
        App.renderCurrentTab();
      });
      subTabs.appendChild(btn);
    });
    wrap.appendChild(subTabs);

    if (activeSubTab === "calculator") {
      renderCalculatorTab(wrap);
    } else {
      renderStandardsTab(wrap);
    }

    container.appendChild(wrap);
  }

  App.Modules = App.Modules || {};
  App.Modules.compensation = {
    render: render
  };
})(window);
