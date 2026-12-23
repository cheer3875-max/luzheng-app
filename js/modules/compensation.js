(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const PRICING_MODES = [
    { key: "unit", label: "按数量/长度/处" },
    { key: "area", label: "按平方米（㎡）" },
    { key: "volume", label: "按立方米（m³）" }
  ];

  /**
   * 根据项目名称与单位智能推断默认计价方式：
   * - 单位或名称命中立方米/土方/混凝土/砂石/砌体/沟槽 -> volume（m³）
   * - 单位或名称命中平方米/路面/标线/绿化/草皮/墙面 -> area（㎡）
   * - 名称命中护栏/栏杆/隔离栅/标志牌 -> unit（常规）
   * @param {string} name - 项目名称
   * @param {string} [unit=""] - 单位文本
   * @returns {"unit"|"area"|"volume"|null} 推断的计价方式，未命中返回 null
   */
  function detectPricingType(name, unit) {
    const u = String(unit || "").trim();
    const n = String(name || "").trim();

    if (/m³|m3|立方/i.test(u)) {
      return "volume";
    }
    if (/㎡|m²|m2|平方/i.test(u)) {
      return "area";
    }
    if (/土方|混凝土|砂石|砌体|沟槽|浆砌|碎石|回填|砼/.test(n)) {
      return "volume";
    }
    if (/路面|标线|绿化|草皮|墙面|清洗|油污|沥青|护坡/.test(n)) {
      return "area";
    }
    if (/护栏|栏杆|隔离栅|标志牌|立柱|防眩板|防撞垫|轮廓标/.test(n)) {
      return "unit";
    }
    return null;
  }

  /**
   * 创建极简赔补偿计算草稿（专注查项目算金额）。
   * @returns {object} 草稿对象
   */
  function createDraft() {
    return {
      editingId: null,
      editingShiftDate: "",
      editingShiftKey: "",
      items: []
    };
  }

  let draft = createDraft();
  let stdDocFilter = "all";
  let stdCategoryFilter = "全部";
  let stdKeyword = "";

  /**
   * 格式化长/宽/高数字（消除浮点尾数）。
   * @param {number} num - 数值
   * @returns {string} 易读数值串
   */
  function formatDimension(num) {
    return String(App.Utils.roundMoney(Math.max(0, Number(num) || 0)));
  }

  /**
   * 格式化面积计算公式（例如：2.5m × 1.2m = 3.00㎡）。
   * @param {number} length - 长（米）
   * @param {number} width - 宽（米）
   * @param {number} area - 面积（平方米）
   * @returns {string} 公式文案
   */
  function formatAreaFormula(length, width, area) {
    return formatDimension(length) + "m × " + formatDimension(width) + "m = " + App.Utils.formatMoney(area) + "㎡";
  }

  /**
   * 格式化体积计算公式（例如：2.0m × 1.0m × 0.5m = 1.00m³）。
   * @param {number} length - 长（米）
   * @param {number} width - 宽（米）
   * @param {number} height - 高/厚（米）
   * @param {number} volume - 体积（立方米）
   * @returns {string} 公式文案
   */
  function formatVolumeFormula(length, width, height, volume) {
    return (
      formatDimension(length) +
      "m × " +
      formatDimension(width) +
      "m × " +
      formatDimension(height) +
      "m = " +
      App.Utils.formatMoney(volume) +
      "m³"
    );
  }

  /**
   * 计算全部明细行的精确小计与总赔偿金额（支持常规数量、平方米长×宽、立方米长×宽×高）。
   * @param {Array<object>} items - 明细行数组
   * @returns {{normalizedItems: Array<object>, total: number}} 规范化明细与总计
   */
  function calculateTotals(items) {
    let total = 0;
    const normalizedItems = (items || []).map(function (row) {
      const price = Math.max(0, Number(row.unitPrice) || 0);
      const pricingType =
        row.pricingType === "area" ? "area" : row.pricingType === "volume" ? "volume" : "unit";
      let length = 0;
      let width = 0;
      let height = 0;
      let qty = 0;

      if (pricingType === "area") {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        qty = App.Utils.roundMoney(length * width);
      } else if (pricingType === "volume") {
        length = Math.max(0, Number(row.length) || 0);
        width = Math.max(0, Number(row.width) || 0);
        height = Math.max(0, Number(row.height) || 0);
        qty = App.Utils.roundMoney(length * width * height);
      } else {
        qty = Math.max(0, Number(row.quantity) || 0);
      }

      const subtotal = App.Utils.roundMoney(price * qty);
      total = App.Utils.roundMoney(total + subtotal);
      return {
        name: String(row.name || "").trim(),
        unit: pricingType === "area" ? "㎡" : pricingType === "volume" ? "m³" : String(row.unit || "").trim(),
        pricingType: pricingType,
        length: pricingType === "unit" ? 0 : App.Utils.roundMoney(length),
        width: pricingType === "unit" ? 0 : App.Utils.roundMoney(width),
        height: pricingType === "volume" ? App.Utils.roundMoney(height) : 0,
        unitPrice: App.Utils.roundMoney(price),
        quantity: qty,
        subtotal: subtotal
      };
    });
    return { normalizedItems: normalizedItems, total: total };
  }

  /**
   * 从官方标准条目添加一行到计算清单，自动按单位和项目名称匹配默认计价方式。
   * @param {object} stdItem - 标准库条目
   * @returns {void}
   */
  function addStandardItem(stdItem) {
    const detected = detectPricingType(stdItem.name, stdItem.unit) || "unit";
    draft.items.push({
      name: stdItem.name,
      unit: stdItem.unit || "",
      pricingType: detected,
      modeLocked: false,
      unitPrice: stdItem.price !== null && stdItem.price !== undefined ? String(stdItem.price) : "",
      quantity: "1",
      length: "1",
      width: "1",
      height: "1"
    });
  }

  /**
   * 生成单条明细的公式化描述文案（供复制明细与历史记录复用）。
   * @param {object} item - 规范化明细行
   * @returns {string} 明细表达式
   */
  function formatLineDetail(item) {
    if (item.pricingType === "area") {
      return (
        "¥" +
        App.Utils.formatMoney(item.unitPrice) +
        " × (" +
        formatAreaFormula(item.length, item.width, item.quantity) +
        ") = ¥" +
        App.Utils.formatMoney(item.subtotal)
      );
    }
    if (item.pricingType === "volume") {
      return (
        "¥" +
        App.Utils.formatMoney(item.unitPrice) +
        " × (" +
        formatVolumeFormula(item.length, item.width, item.height, item.quantity) +
        ") = ¥" +
        App.Utils.formatMoney(item.subtotal)
      );
    }
    const unitSuffix = item.unit ? " " + item.unit : "";
    return (
      "¥" +
      App.Utils.formatMoney(item.unitPrice) +
      " × " +
      item.quantity +
      unitSuffix +
      " = ¥" +
      App.Utils.formatMoney(item.subtotal)
    );
  }

  /**
   * 生成规整的纯文本赔补偿金额明细，方便直接发群汇报。
   * @param {{items: Array<object>, totalAmount: number}} record - 计算记录
   * @returns {string} 规整纯文本
   */
  function buildReportText(record) {
    const lines = ["【路产赔补偿金额明细】"];
    (record.items || []).forEach(function (item, index) {
      lines.push(index + 1 + ". " + (item.name || "未命名项目") + "：" + formatLineDetail(item));
    });
    lines.push("总赔偿金额：¥ " + App.Utils.formatMoney(record.totalAmount) + " 元");
    return lines.join("\n");
  }

  /**
   * 记忆用户手动录入过的“项目名称 + 单价”，便于下次手动添加行时快速联想。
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
   * 根据项目名称查找历史记忆单价。
   * @param {string} name - 项目名称
   * @returns {number | null} 匹配单价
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

  /**
   * 获取当前归属班次上下文（用于将赔补偿自动计入当班路产赔偿统计）。
   * @returns {{date: string, shiftKey: string}} 归属日期与班次键
   */
  function getTargetShiftContext() {
    const shiftMod = App.Modules && App.Modules["shift-stats"];
    if (shiftMod && typeof shiftMod.getCurrentShiftContext === "function") {
      return shiftMod.getCurrentShiftContext();
    }
    const hour = new Date().getHours();
    return {
      date: App.Utils.formatDateOnly(new Date()),
      shiftKey: hour >= 8 && hour < 16 ? "morning" : hour >= 16 ? "middle" : "night"
    };
  }

  /**
   * 渲染极简赔补偿计算视图（内置于“当班情况”子 Tab 中）：
   * 支持常规、平方米（㎡）、立方米（m³）三种计价方式与关键词自动切换，保存/删除自动联动当班路产赔偿。
   * @param {HTMLElement} container - 挂载容器
   * @returns {void}
   */
  function render(container) {
    const data = App.getData();
    const stdLib = App.CompensationStandards;
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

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

    // ==================== 1. 当前计算清单与总金额卡片 ====================
    const calcCard = document.createElement("section");
    calcCard.className = "card";

    const calcHead = document.createElement("div");
    calcHead.className = "card-header";
    const calcTitle = document.createElement("h2");
    calcTitle.className = "card-title";
    calcTitle.textContent = draft.editingId ? "编辑计算清单" : "当前计算清单（" + draft.items.length + " 项）";
    calcHead.appendChild(calcTitle);

    const headBtns = document.createElement("div");
    headBtns.className = "badge-row";

    const manualAddBtn = document.createElement("button");
    manualAddBtn.type = "button";
    manualAddBtn.className = "btn btn-sm btn-secondary";
    manualAddBtn.textContent = "+ 手动添加行";
    manualAddBtn.addEventListener("click", function () {
      draft.items.push({
        name: "",
        unit: "",
        pricingType: "unit",
        modeLocked: false,
        unitPrice: "",
        quantity: "1",
        length: "1",
        width: "1",
        height: "1"
      });
      App.renderCurrentTab();
    });
    headBtns.appendChild(manualAddBtn);

    if (draft.items.length > 0 || draft.editingId) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-sm btn-outline";
      clearBtn.textContent = draft.editingId ? "取消编辑" : "清空";
      clearBtn.addEventListener("click", function () {
        draft = createDraft();
        App.renderCurrentTab();
      });
      headBtns.appendChild(clearBtn);
    }
    calcHead.appendChild(headBtns);
    calcCard.appendChild(calcHead);

    const totalValueEl = document.createElement("span");
    totalValueEl.className = "total-bar-value";

    function updateTotalDisplay() {
      const calc = calculateTotals(draft.items);
      totalValueEl.textContent = "¥ " + App.Utils.formatMoney(calc.total);
    }

    if (draft.items.length === 0) {
      const emptyTip = document.createElement("p");
      emptyTip.className = "text-muted";
      emptyTip.style.margin = "0 0 8px";
      emptyTip.textContent = "清单为空，请在下方搜索收费项目点击“+ 添加”，或点右上角手动添加项目行。";
      calcCard.appendChild(emptyTip);
    } else {
      draft.items.forEach(function (row, idx) {
        if (!row.pricingType) {
          row.pricingType = "unit";
        }
        const lineCard = document.createElement("div");
        lineCard.className = "line-item-card";

        const lineHead = document.createElement("div");
        lineHead.className = "line-item-head";
        const lineTitle = document.createElement("span");
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn btn-sm btn-danger-outline";
        removeBtn.textContent = "移除";
        removeBtn.addEventListener("click", function () {
          draft.items.splice(idx, 1);
          App.renderCurrentTab();
        });
        lineHead.appendChild(lineTitle);
        lineHead.appendChild(removeBtn);
        lineCard.appendChild(lineHead);

        // 三段计价方式切换（常规 / 平方米 / 立方米）
        const modeSwitch = document.createElement("div");
        modeSwitch.className = "comp-mode-switch comp-mode-switch-3";
        const modeButtons = {};

        // 动态字段挂载区（切换计价方式时仅局部重绘该区域，不打断项目名称输入焦点）
        const dynamicFieldsBox = document.createElement("div");
        const subtotalEl = document.createElement("div");
        subtotalEl.className = "line-subtotal";

        function updateHeaderLabel() {
          if (row.pricingType === "area") {
            lineTitle.textContent = "项目 #" + (idx + 1) + "（按平方米 ㎡）";
          } else if (row.pricingType === "volume") {
            lineTitle.textContent = "项目 #" + (idx + 1) + "（按立方米 m³）";
          } else {
            lineTitle.textContent = "项目 #" + (idx + 1) + (row.unit ? "（单位：" + row.unit + "）" : "");
          }
        }

        function refreshModeButtons() {
          PRICING_MODES.forEach(function (m) {
            if (modeButtons[m.key]) {
              modeButtons[m.key].classList.toggle("is-active", row.pricingType === m.key);
            }
          });
        }

        function renderDynamicInputs() {
          dynamicFieldsBox.textContent = "";
          updateHeaderLabel();
          refreshModeButtons();

          const mode = row.pricingType;
          const priceInput = document.createElement("input");
          priceInput.type = "number";
          priceInput.inputMode = "decimal";
          priceInput.min = "0";
          priceInput.step = "0.01";
          priceInput.className = "form-control";
          priceInput.placeholder =
            mode === "area" ? "单价（元/㎡）" : mode === "volume" ? "单价（元/m³）" : "单价（元）";
          priceInput.value = row.unitPrice;

          let formulaEl = null;

          function refreshLineSubtotal() {
            const p = Math.max(0, Number(row.unitPrice) || 0);
            if (mode === "area") {
              const len = Math.max(0, Number(row.length) || 0);
              const wid = Math.max(0, Number(row.width) || 0);
              const area = App.Utils.roundMoney(len * wid);
              const sub = App.Utils.roundMoney(p * area);
              if (formulaEl) {
                formulaEl.textContent = "面积公式：" + formatAreaFormula(len, wid, area);
              }
              subtotalEl.textContent = "小计：¥ " + App.Utils.formatMoney(sub);
            } else if (mode === "volume") {
              const len = Math.max(0, Number(row.length) || 0);
              const wid = Math.max(0, Number(row.width) || 0);
              const hei = Math.max(0, Number(row.height) || 0);
              const vol = App.Utils.roundMoney(len * wid * hei);
              const sub = App.Utils.roundMoney(p * vol);
              if (formulaEl) {
                formulaEl.textContent = "体积公式：" + formatVolumeFormula(len, wid, hei, vol);
              }
              subtotalEl.textContent = "小计：¥ " + App.Utils.formatMoney(sub);
            } else {
              const q = Math.max(0, Number(row.quantity) || 0);
              const sub = App.Utils.roundMoney(p * q);
              subtotalEl.textContent = "小计：¥ " + App.Utils.formatMoney(sub);
            }
            updateTotalDisplay();
          }

          priceInput.addEventListener("input", function () {
            row.unitPrice = priceInput.value;
            refreshLineSubtotal();
          });

          if (mode === "area") {
            dynamicFieldsBox.appendChild(App.UI.createFormGroup("单价（元/㎡）", priceInput));
            const dimRow = document.createElement("div");
            dimRow.className = "form-row-2";

            const lenInput = document.createElement("input");
            lenInput.type = "number";
            lenInput.inputMode = "decimal";
            lenInput.min = "0";
            lenInput.step = "any";
            lenInput.className = "form-control";
            lenInput.placeholder = "如 2.5";
            lenInput.value = row.length !== undefined ? row.length : "1";
            lenInput.addEventListener("input", function () {
              row.length = lenInput.value;
              refreshLineSubtotal();
            });

            const widInput = document.createElement("input");
            widInput.type = "number";
            widInput.inputMode = "decimal";
            widInput.min = "0";
            widInput.step = "any";
            widInput.className = "form-control";
            widInput.placeholder = "如 1.2";
            widInput.value = row.width !== undefined ? row.width : "1";
            widInput.addEventListener("input", function () {
              row.width = widInput.value;
              refreshLineSubtotal();
            });

            dimRow.appendChild(App.UI.createFormGroup("长（m）", lenInput));
            dimRow.appendChild(App.UI.createFormGroup("宽（m）", widInput));
            dynamicFieldsBox.appendChild(dimRow);

            formulaEl = document.createElement("div");
            formulaEl.className = "comp-area-formula";
            dynamicFieldsBox.appendChild(formulaEl);
          } else if (mode === "volume") {
            dynamicFieldsBox.appendChild(App.UI.createFormGroup("单价（元/m³）", priceInput));
            const dimRow = document.createElement("div");
            dimRow.className = "form-row-3";

            const lenInput = document.createElement("input");
            lenInput.type = "number";
            lenInput.inputMode = "decimal";
            lenInput.min = "0";
            lenInput.step = "any";
            lenInput.className = "form-control";
            lenInput.placeholder = "如 2.0";
            lenInput.value = row.length !== undefined ? row.length : "1";
            lenInput.addEventListener("input", function () {
              row.length = lenInput.value;
              refreshLineSubtotal();
            });

            const widInput = document.createElement("input");
            widInput.type = "number";
            widInput.inputMode = "decimal";
            widInput.min = "0";
            widInput.step = "any";
            widInput.className = "form-control";
            widInput.placeholder = "如 1.0";
            widInput.value = row.width !== undefined ? row.width : "1";
            widInput.addEventListener("input", function () {
              row.width = widInput.value;
              refreshLineSubtotal();
            });

            const heiInput = document.createElement("input");
            heiInput.type = "number";
            heiInput.inputMode = "decimal";
            heiInput.min = "0";
            heiInput.step = "any";
            heiInput.className = "form-control";
            heiInput.placeholder = "如 0.5";
            heiInput.value = row.height !== undefined ? row.height : "1";
            heiInput.addEventListener("input", function () {
              row.height = heiInput.value;
              refreshLineSubtotal();
            });

            dimRow.appendChild(App.UI.createFormGroup("长（m）", lenInput));
            dimRow.appendChild(App.UI.createFormGroup("宽（m）", widInput));
            dimRow.appendChild(App.UI.createFormGroup("高/厚（m）", heiInput));
            dynamicFieldsBox.appendChild(dimRow);

            formulaEl = document.createElement("div");
            formulaEl.className = "comp-area-formula";
            dynamicFieldsBox.appendChild(formulaEl);
          } else {
            const numsRow = document.createElement("div");
            numsRow.className = "form-row-2";

            const qtyInput = document.createElement("input");
            qtyInput.type = "number";
            qtyInput.inputMode = "decimal";
            qtyInput.min = "0";
            qtyInput.step = "any";
            qtyInput.className = "form-control";
            qtyInput.placeholder = "数量";
            qtyInput.value = row.quantity;
            qtyInput.addEventListener("input", function () {
              row.quantity = qtyInput.value;
              refreshLineSubtotal();
            });

            numsRow.appendChild(App.UI.createFormGroup("单价（元）", priceInput));
            numsRow.appendChild(App.UI.createFormGroup("数量", qtyInput));
            dynamicFieldsBox.appendChild(numsRow);
          }

          refreshLineSubtotal();
          return priceInput;
        }

        PRICING_MODES.forEach(function (opt) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "comp-mode-btn" + (row.pricingType === opt.key ? " is-active" : "");
          btn.textContent = opt.label;
          btn.addEventListener("click", function () {
            row.modeLocked = true;
            if (row.pricingType !== opt.key) {
              row.pricingType = opt.key;
              if (opt.key === "area" || opt.key === "volume") {
                if (row.length === undefined || row.length === "") {
                  row.length = "1";
                }
                if (row.width === undefined || row.width === "") {
                  row.width = "1";
                }
              }
              if (opt.key === "volume" && (row.height === undefined || row.height === "")) {
                row.height = "1";
              }
              renderDynamicInputs();
            }
          });
          modeButtons[opt.key] = btn;
          modeSwitch.appendChild(btn);
        });
        lineCard.appendChild(modeSwitch);

        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.className = "form-control";
        nameInput.setAttribute("list", datalistId);
        nameInput.placeholder = "收费项目名称（如：波形护栏 / 路面清洗 / 混凝土土方）";
        nameInput.value = row.name;
        nameInput.style.marginBottom = "8px";

        let currentPriceInput = null;
        nameInput.addEventListener("input", function () {
          row.name = nameInput.value;
          // 未手动锁定计价方式时，按项目名称关键词自动切换默认计价方式
          if (!row.modeLocked) {
            const guessed = detectPricingType(row.name, row.unit);
            if (guessed && guessed !== row.pricingType) {
              row.pricingType = guessed;
              currentPriceInput = renderDynamicInputs();
            }
          }
          const remembered = findRememberedPrice(row.name);
          if (remembered !== null && (row.unitPrice === "" || Number(row.unitPrice) === 0)) {
            row.unitPrice = String(remembered);
            if (currentPriceInput) {
              currentPriceInput.value = String(remembered);
              currentPriceInput.dispatchEvent(new Event("input"));
            }
          }
        });

        lineCard.appendChild(nameInput);
        lineCard.appendChild(dynamicFieldsBox);
        lineCard.appendChild(subtotalEl);
        currentPriceInput = renderDynamicInputs();
        calcCard.appendChild(lineCard);
      });
    }

    // 总赔偿金额高亮区
    const totalBar = document.createElement("div");
    totalBar.className = "total-bar";
    const totalLabel = document.createElement("span");
    totalLabel.className = "total-bar-label";
    totalLabel.textContent = "总赔偿金额";
    totalBar.appendChild(totalLabel);
    totalBar.appendChild(totalValueEl);
    updateTotalDisplay();
    calcCard.appendChild(totalBar);

    const actionRow = document.createElement("div");
    actionRow.className = "form-row-2";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-secondary btn-block";
    copyBtn.textContent = "一键复制明细";
    copyBtn.addEventListener("click", function () {
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name || x.unitPrice > 0;
      });
      if (validItems.length === 0) {
        App.UI.showToast("请先添加至少一项收费项目", "warning");
        return;
      }
      App.Utils.copyText(buildReportText({ items: validItems, totalAmount: calc.total })).then(function (ok) {
        App.UI.showToast(ok ? "已复制金额明细文本" : "复制失败，请检查浏览器权限", ok ? "success" : "error");
      });
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-block";
    saveBtn.textContent = draft.editingId ? "保存修改" : "保存本单赔补偿";
    saveBtn.addEventListener("click", function () {
      const calc = calculateTotals(draft.items);
      const validItems = calc.normalizedItems.filter(function (x) {
        return x.name !== "";
      });
      if (validItems.length === 0) {
        App.UI.showToast("请先添加至少一项带名称的收费项目", "warning");
        return;
      }
      const now = Date.now();
      const ctx = getTargetShiftContext();
      const shiftDate = draft.editingId && draft.editingShiftDate ? draft.editingShiftDate : ctx.date;
      const shiftKey = draft.editingId && draft.editingShiftKey ? draft.editingShiftKey : ctx.shiftKey;
      const wasEditing = Boolean(draft.editingId);

      const record = {
        id: draft.editingId || App.Utils.generateId("comp"),
        shiftDate: shiftDate,
        shiftKey: shiftKey,
        items: validItems,
        totalAmount: calc.total,
        createdAt: now,
        updatedAt: now
      };
      if (wasEditing) {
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

      // 实时强联动更新对应当班情况的「处理路产损害赔偿（元 / 宗）」
      const shiftMod = App.Modules && App.Modules["shift-stats"];
      if (shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
        shiftMod.syncCompensationToShiftLogs(shiftDate, shiftKey);
      }

      rememberPrices(validItems);
      draft = createDraft();
      App.commitData();
      App.UI.showToast(
        wasEditing ? "已保存修改，当班路产赔偿金额已同步" : "已保存，已自动计入当班路产赔偿 +1 宗",
        "success"
      );
    });

    actionRow.appendChild(copyBtn);
    actionRow.appendChild(saveBtn);
    calcCard.appendChild(actionRow);
    wrap.appendChild(calcCard);

    // ==================== 2. 收费项目速查并一键添加 ====================
    if (stdLib && Array.isArray(stdLib.items)) {
      if (draft.items.length > 0) {
        const calcNow = calculateTotals(draft.items);
        const stickyBar = document.createElement("div");
        stickyBar.className = "comp-sticky-bar";
        const stickyText = document.createElement("span");
        stickyText.textContent = "已选 " + draft.items.length + " 项 · 合计 ¥ " + App.Utils.formatMoney(calcNow.total);
        const topBtn = document.createElement("button");
        topBtn.type = "button";
        topBtn.className = "btn btn-sm btn-primary";
        topBtn.textContent = "回到清单 ↑";
        topBtn.addEventListener("click", function () {
          global.scrollTo(0, 0);
        });
        stickyBar.appendChild(stickyText);
        stickyBar.appendChild(topBtn);
        wrap.appendChild(stickyBar);
      }

      const filterCard = document.createElement("section");
      filterCard.className = "card";

      const stdTitle = document.createElement("h2");
      stdTitle.className = "card-title";
      stdTitle.style.marginBottom = "10px";
      stdTitle.textContent = "查找收费项目（按原表名称呈现）";
      filterCard.appendChild(stdTitle);

      const searchInput = document.createElement("input");
      searchInput.type = "search";
      searchInput.className = "form-control";
      searchInput.placeholder = "输入关键词秒搜（空格多词，如：波形 立柱 / 沥青 / 防撞垫）";
      searchInput.value = stdKeyword;
      searchInput.style.marginBottom = "10px";
      filterCard.appendChild(searchInput);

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

      const countBar = document.createElement("div");
      countBar.className = "text-muted";
      countBar.style.padding = "0 4px";
      wrap.appendChild(countBar);

      const stdListBox = document.createElement("div");
      stdListBox.className = "section-stack";
      wrap.appendChild(stdListBox);

      function renderMatchedList() {
        stdListBox.textContent = "";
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

        countBar.textContent = "共匹配 " + matched.length + " 条收费项目";

        if (matched.length === 0) {
          stdListBox.appendChild(
            App.UI.createEmptyState("未找到匹配的收费项目", "可缩短关键词或切换至“全部两份文件”查询。")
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
          if (item.group) {
            badgeRow.appendChild(App.UI.createBadge(item.group, "neutral"));
          }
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
          addBtn.textContent = item.price !== null ? "+ 添加到计算清单" : "+ 添加（手填单价）";
          addBtn.addEventListener("click", function () {
            addStandardItem(item);
            App.renderCurrentTab();
            App.UI.showToast("已添加：" + item.name, "success");
          });
          actions.appendChild(addBtn);
          card.appendChild(actions);

          fragment.appendChild(card);
        });
        stdListBox.appendChild(fragment);
      }

      searchInput.addEventListener("input", function () {
        stdKeyword = searchInput.value;
        renderMatchedList();
      });
      renderMatchedList();
    }

    // ==================== 3. 历史算价记录 ====================
    const shiftNameMap = { morning: "早班", middle: "中班", night: "晚班" };
    if ((data.compensations || []).length > 0) {
      const histHeadCard = document.createElement("section");
      histHeadCard.className = "card";
      const histTitle = document.createElement("h2");
      histTitle.className = "card-title";
      histTitle.textContent = "历史算价记录（" + data.compensations.length + "）";
      histHeadCard.appendChild(histTitle);
      wrap.appendChild(histHeadCard);

      data.compensations.forEach(function (rec) {
        const card = document.createElement("article");
        card.className = "card";

        const head = document.createElement("div");
        head.className = "card-header";
        const titleWrap = document.createElement("div");
        const title = document.createElement("h3");
        title.className = "card-title";
        title.textContent = App.Utils.formatDateTime(rec.createdAt) || "算价记录";
        titleWrap.appendChild(title);
        if (rec.shiftDate) {
          const linkTag = document.createElement("div");
          linkTag.className = "text-muted";
          linkTag.textContent =
            "已计入当班：" + rec.shiftDate + (rec.shiftKey ? " " + (shiftNameMap[rec.shiftKey] || "") : "");
          titleWrap.appendChild(linkTag);
        }
        head.appendChild(titleWrap);
        head.appendChild(App.UI.createBadge("¥ " + App.Utils.formatMoney(rec.totalAmount), "primary"));
        card.appendChild(head);

        const detailBox = document.createElement("div");
        detailBox.className = "card-note";
        detailBox.style.marginTop = "0";
        detailBox.textContent = (rec.items || [])
          .map(function (it, i) {
            return i + 1 + ". " + it.name + "（" + formatLineDetail(it) + "）";
          })
          .join("\n");
        card.appendChild(detailBox);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const copyRecBtn = document.createElement("button");
        copyRecBtn.type = "button";
        copyRecBtn.className = "btn btn-sm btn-secondary";
        copyRecBtn.textContent = "复制明细";
        copyRecBtn.addEventListener("click", function () {
          App.Utils.copyText(buildReportText(rec)).then(function (ok) {
            App.UI.showToast(ok ? "已复制明细文本" : "复制失败", ok ? "success" : "error");
          });
        });

        const editRecBtn = document.createElement("button");
        editRecBtn.type = "button";
        editRecBtn.className = "btn btn-sm btn-outline";
        editRecBtn.textContent = "载入编辑";
        editRecBtn.addEventListener("click", function () {
          draft = {
            editingId: rec.id,
            editingShiftDate: rec.shiftDate || "",
            editingShiftKey: rec.shiftKey || "",
            items: (rec.items || []).map(function (it) {
              const mode =
                it.pricingType === "area" ? "area" : it.pricingType === "volume" ? "volume" : "unit";
              return {
                name: it.name || "",
                unit: it.unit || "",
                pricingType: mode,
                modeLocked: true,
                unitPrice: String(it.unitPrice),
                quantity: String(it.quantity),
                length: mode === "unit" ? "1" : String(it.length || 0),
                width: mode === "unit" ? "1" : String(it.width || 0),
                height: mode === "volume" ? String(it.height || 0) : "1"
              };
            })
          };
          App.renderCurrentTab();
          global.scrollTo(0, 0);
        });

        const delRecBtn = document.createElement("button");
        delRecBtn.type = "button";
        delRecBtn.className = "btn btn-sm btn-danger-outline";
        delRecBtn.textContent = "删除";
        delRecBtn.addEventListener("click", function () {
          App.UI.confirmDialog(
            "确认删除",
            "确定要删除这条算价记录吗？若已计入当班路产赔偿，将同步扣减对应的宗数和金额。",
            {
              confirmText: "删除",
              danger: true
            }
          ).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const removedDate = rec.shiftDate || "";
            const removedShiftKey = rec.shiftKey || "";
            data.compensations = data.compensations.filter(function (c) {
              return c.id !== rec.id;
            });

            // 删除赔补偿记录后同步扣减当班路产赔偿宗数与金额
            const shiftMod = App.Modules && App.Modules["shift-stats"];
            if (removedDate && removedShiftKey && shiftMod && typeof shiftMod.syncCompensationToShiftLogs === "function") {
              shiftMod.syncCompensationToShiftLogs(removedDate, removedShiftKey);
            }

            App.commitData();
            App.UI.showToast(
              removedDate ? "已删除算价记录，已同步扣减当班路产赔偿" : "已删除算价记录",
              "info"
            );
          });
        });

        actions.appendChild(copyRecBtn);
        actions.appendChild(editRecBtn);
        actions.appendChild(delRecBtn);
        card.appendChild(actions);
        wrap.appendChild(card);
      });
    }

    container.appendChild(wrap);
  }

  /**
   * 供右下角悬浮 + 按钮调用：新增一条空白赔补偿项目行并滚动到顶部。
   * @returns {void}
   */
  function addEmptyItem() {
    draft.items.push({
      name: "",
      unit: "",
      pricingType: "unit",
      modeLocked: false,
      unitPrice: "",
      quantity: "1",
      length: "1",
      width: "1",
      height: "1"
    });
    App.renderCurrentTab();
    global.scrollTo(0, 0);
    App.UI.showToast("已新增项目行", "info");
  }

  App.Modules = App.Modules || {};
  App.Modules.compensation = {
    render: render,
    calculateTotals: calculateTotals,
    detectPricingType: detectPricingType,
    buildReportText: buildReportText,
    formatAreaFormula: formatAreaFormula,
    formatVolumeFormula: formatVolumeFormula,
    addEmptyItem: addEmptyItem
  };
})(window);
