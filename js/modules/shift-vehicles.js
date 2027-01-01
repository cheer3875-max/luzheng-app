/**
 * 巡查车辆管理、故障报修与里程计算引擎。
 * 拆出自 shift-stats.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  function _ss() { return (App.Modules && App.Modules["shift-stats"]) || {}; }
  function getSortedLogs(logs) { return _ss().getSortedLogs ? _ss().getSortedLogs(logs) : (Array.isArray(logs) ? logs.slice() : []); }

  /**
   * 创建单条空白车辆里程记录（支持巡查班 / 机动班切换）。
   * @param {string} [name=""] - 预填车辆名称/车牌号
   * @param {"patrol"|"mobile"} [teamType="patrol"] - 所属班次类型
   * @returns {{id: string, teamType: "patrol"|"mobile", name: string, startKm: string, endKm: string, directKm?: string}} 车辆对象
   */
  function createVehicleEntry(name, teamType) {
    return {
      id: App.Utils.generateId("veh"),
      teamType: teamType === "mobile" ? "mobile" : "patrol",
      name: String(name || "").trim(),
      startKm: "",
      endKm: "",
      directKm: ""
    };
  }

  // 车牌、历史车名与下拉标签共用同一匹配口径，保留配置里的车辆简称。
  function normalizeVehiclePlate(raw) {
    const text = String(raw ?? "").normalize("NFKC").trim()
      .replace(/^(?:\s*(?:\[|【|\()(?:存在问题|维修中|待维修|已停用|故障)(?:\]|】|\))\s*)+/, "")
      .replace(/\s*\((?:未在当前列表|历史记录)\)\s*$/, "").toUpperCase();
    const name = text.split(/(?:驾驶|车牌\s*[:：]|执勤车辆?\s*[:：]|[、,，。；;\n])/)
      .map(part => part.trim()).find(Boolean) || "";
    const compact = name.replace(/[·\s]/g, "");
    const plate = compact.match(/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-HJ-NP-Z][A-HJ-NP-Z0-9]{5,6}(?![A-Z0-9])/);
    return plate ? plate[0] : name;
  }

  /**
   * 根据名称查找常用车辆管理列表中的车辆对象（含待维修状态与故障描述）。
   * @param {string} name - 车辆名称
   * @returns {object | null} 车辆对象或 null
   */
  function findManagedVehicleByName(name) {
    const target = normalizeVehiclePlate(name);
    if (!target || !App.getVehicles) return null;
    return App.getVehicles().find(item => item && normalizeVehiclePlate(item.name) === target) || null;
  }

  // 车辆异常状态常量（向后兼容旧版“待维修”）
  const VEHICLE_ISSUE_STATUS = "存在问题";

  // 巡查班各班次里程合理区间（结合三中队单趟 60+/90+/110+ km，早班 2 趟、中晚班 1~1.5 趟）
  const PATROL_MILEAGE_BOUNDS = {
    morning: { min: 100, max: 500, label: "早班" },
    middle: { min: 50, max: 350, label: "中班" },
    night: { min: 50, max: 350, label: "晚班" }
  };

  /**
   * 规范化车辆的逐条问题列表，完全向后兼容旧版单字段 faultDesc / faultTime。
   * @param {object | null} veh - 车辆对象
   * 读取车辆全部问题列表（含未解决 open 与已解决归档 resolved，兼容旧版单条 faultDesc）。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 全部问题数组
   */
  function getAllVehicleFaults(veh) {
    if (!veh || typeof veh !== "object") {
      return [];
    }
    if (Array.isArray(veh.faults)) {
      return veh.faults
        .filter(function (f) {
          return f && typeof f === "object" && String(f.desc || "").trim();
        })
        .map(function (f) {
          const st = f.status === "resolved" ? "resolved" : "open";
          return {
            id: typeof f.id === "string" && f.id ? f.id : App.Utils.generateId("vf"),
            desc: String(f.desc || "").trim(),
            time: String(f.time || "").trim(),
            status: st,
            resolvedAt: st === "resolved" ? String(f.resolvedAt || "").trim() : "",
            solution: String(f.solution || "").trim()
          };
        });
    }
    if (String(veh.faultDesc || "").trim()) {
      return [
        {
          id: App.Utils.generateId("vf"),
          desc: String(veh.faultDesc).trim(),
          time: String(veh.faultTime || "").trim(),
          status: "open",
          resolvedAt: "",
          solution: ""
        }
      ];
    }
    return [];
  }

  /**
   * 读取车辆当前未解决（open）问题列表。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 未解决问题数组
   */
  function getVehicleFaults(veh) {
    return getAllVehicleFaults(veh).filter(function (f) {
      return f.status !== "resolved";
    });
  }

  /**
   * 读取车辆已解决归档（resolved）问题列表（按解决时间/报修时间倒序）。
   * @param {object | null} veh - 车辆对象
   * @returns {Array<{id: string, desc: string, time: string, status: string, resolvedAt: string, solution: string}>} 已解决问题数组
   */
  function getResolvedVehicleFaults(veh) {
    return getAllVehicleFaults(veh)
      .filter(function (f) {
        return f.status === "resolved";
      })
      .sort(function (a, b) {
        const ta = a.resolvedAt || a.time || "";
        const tb = b.resolvedAt || b.time || "";
        return tb.localeCompare(ta);
      });
  }

  /**
   * 判断车辆是否处于“存在问题”状态（兼容新版 faults 数组与旧版 faultDesc / 待维修）。
   * @param {object | null} veh - 车辆对象
   * @returns {boolean} 是否存在问题
   */
  function isVehicleFaulty(veh) {
    if (!veh) {
      return false;
    }
    const faults = getVehicleFaults(veh);
    if (faults.length > 0) {
      return true;
    }
    return veh.status === VEHICLE_ISSUE_STATUS || veh.status === "待维修";
  }

  /**
   * 判断当前时间是否已进入所选班次的“下班前 45 分钟”窗口（自动展开车辆公里数卡片便于填写交班数）。
   * 早班：15:15–16:00；中班：23:15–24:00；晚班：07:15–08:00。
   * @param {string} shiftKey - 班次键
   * @param {Date} [nowDate=new Date()] - 当前时间
   * @returns {boolean} 是否处于下班前 45 分钟
   */
  function isBeforeShiftEnd45Min(shiftKey, nowDate) {
    const now = nowDate instanceof Date ? nowDate : new Date();
    const min = now.getHours() * 60 + now.getMinutes();
    if (shiftKey === "morning") {
      return min >= 15 * 60 + 15 && min <= 16 * 60 + 15;
    }
    if (shiftKey === "middle") {
      return min >= 23 * 60 + 15 || min <= 15;
    }
    if (shiftKey === "night") {
      return min >= 7 * 60 + 15 && min <= 8 * 60 + 15;
    }
    return false;
  }

  /**
   * 核查巡查班行驶里程是否超出当前班次常规范围（仅在已填写接/交班公里数且非负数时触发）。
   * @param {string} shiftKey - 班次键（morning / middle / night）
   * @param {number} distance - 计算出的巡查行驶里程（公里）
   * @param {boolean} hasRange - 是否已完整填写接班与交班公里数
   * @returns {{isAbnormal: boolean, reason: string, min: number, max: number}} 核查结果
   */
  function checkPatrolMileageAnomaly(shiftKey, distance, hasRange) {
    const bounds = PATROL_MILEAGE_BOUNDS[shiftKey] || PATROL_MILEAGE_BOUNDS.morning;
    if (!hasRange || !Number.isFinite(distance)) {
      return { isAbnormal: false, reason: "", min: bounds.min, max: bounds.max };
    }
    if (distance < bounds.min) {
      return {
        isAbnormal: true,
        reason: bounds.label + "巡查里程偏低（一般不少于 " + bounds.min + " 公里，当前仅 " + formatKm(distance) + " 公里）",
        min: bounds.min,
        max: bounds.max
      };
    }
    if (distance > bounds.max) {
      return {
        isAbnormal: true,
        reason: bounds.label + "巡查里程偏高（一般不超过 " + bounds.max + " 公里，当前达 " + formatKm(distance) + " 公里）",
        min: bounds.min,
        max: bounds.max
      };
    }
    return { isAbnormal: false, reason: "", min: bounds.min, max: bounds.max };
  }

  /**
   * 将指定车辆的单条或全部未解决问题归档为「已解决（resolved）」，不从 localStorage 删除。
   * @param {string} vehicleName - 车辆名称
   * @param {string} [faultId] - 若传入则仅归档该条问题，否则归档全部未解决问题
   * @param {string} [solution=""] - 可选处理/维修方式备注
   * @returns {boolean} 是否更新成功
   */
  function markVehicleRepaired(vehicleName, faultId, solution) {
    if (!App.getVehicles || !App.setVehicles) {
      return false;
    }
    const nowText = App.Utils.formatDateTime(new Date());
    const cleanSolution = typeof solution === "string" ? solution.trim() : "";
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        updated = true;
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          const shouldResolve = faultId ? f.id === faultId : f.status !== "resolved";
          if (shouldResolve && f.status !== "resolved") {
            return {
              id: f.id,
              desc: f.desc,
              time: f.time,
              status: "resolved",
              resolvedAt: nowText,
              solution: cleanSolution || f.solution || ""
            };
          }
          return f;
        });
        const openRemain = allFaults.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: allFaults,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast(
        faultId ? "已归档至维修档案（已解决）" : "已将「" + vehicleName + "」全部问题归档为已解决",
        "success"
      );
    }
    return updated;
  }

  /**
   * 将一条已解决归档的车辆问题恢复为未解决（open）。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @returns {boolean} 是否成功
   */
  function restoreVehicleFault(vehicleName, faultId) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          if (f.id === faultId) {
            updated = true;
            return {
              id: f.id,
              desc: f.desc,
              time: f.time,
              status: "open",
              resolvedAt: "",
              solution: f.solution || ""
            };
          }
          return f;
        });
        const openRemain = allFaults.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: allFaults,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast("已恢复为未解决问题", "warning");
    }
    return updated;
  }

  /**
   * 更新车辆问题记录的处理/维修方式备注。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @param {string} solution - 维修方式/备注文本
   * @returns {boolean} 是否成功
   */
  function updateVehicleFaultSolution(vehicleName, faultId, solution) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    const cleanSolution = typeof solution === "string" ? solution.trim() : "";
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const allFaults = getAllVehicleFaults(v).map(function (f) {
          if (f.id === faultId) {
            updated = true;
            return Object.assign({}, f, { solution: cleanSolution });
          }
          return f;
        });
        return Object.assign({}, v, { faults: allFaults });
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.UI.showToast("已保存维修备注", "success");
    }
    return updated;
  }

  /**
   * 彻底删除一条车辆问题记录（不可恢复）。
   * @param {string} vehicleName - 车辆名称
   * @param {string} faultId - 问题 ID
   * @returns {boolean} 是否成功
   */
  function deleteVehicleFaultPermanently(vehicleName, faultId) {
    if (!App.getVehicles || !App.setVehicles || !faultId) {
      return false;
    }
    let updated = false;
    const nextList = App.getVehicles().map(function (v) {
      if (v && v.name === vehicleName) {
        const before = getAllVehicleFaults(v);
        const remainAll = before.filter(function (f) {
          return f.id !== faultId;
        });
        if (remainAll.length !== before.length) {
          updated = true;
        }
        const openRemain = remainAll.filter(function (f) {
          return f.status !== "resolved";
        });
        return {
          id: v.id,
          name: v.name,
          status: openRemain.length > 0 ? VEHICLE_ISSUE_STATUS : "正常",
          faults: remainAll,
          faultDesc: openRemain[0] ? openRemain[0].desc : "",
          faultTime: openRemain[0] ? openRemain[0].time : ""
        };
      }
      return v;
    });
    if (updated) {
      App.setVehicles(nextList);
      App.renderCurrentTab();
      App.UI.showToast("已彻底删除该条维修记录", "info");
    }
    return updated;
  }

  /**
   * 格式化当前所有“存在问题”车辆的交接班汇总行；无问题车辆返回空字符串。
   * @returns {string} 存在问题车辆汇总行或空字符串
   */
  function formatRepairVehiclesReportLine() {
    const list = App.getVehicles ? App.getVehicles() : [];
    const faulty = list.filter(function (v) {
      return isVehicleFaulty(v);
    });
    if (faulty.length === 0) {
      return "";
    }
    const parts = faulty.map(function (v) {
      const faults = getVehicleFaults(v);
      if (faults.length === 0) {
        return v.name + "（存在问题）";
      }
      const detail = faults.map(function (f) {
        return f.desc + (f.time ? "，" + f.time : "");
      });
      return v.name + "（" + detail.join("；") + "）";
    });
    return "存在问题车辆：" + parts.join(" ｜ ");
  }

  /**
   * 打开「车辆问题记录与维修档案」弹窗：
   * - 默认自动锁定当前已选定的巡查车辆（无需再手动挑车）
   * - 每发现一个问题独立新增一条，不再混写在同一个文本框中
   * - 提供「未解决」/「已解决历史」两个标签页切换，支持维修备注编辑、恢复未解决、关键词搜索与彻底删除
   * @param {string} [defaultVehicleName=""] - 可选默认选中车辆（留空时自动取当班巡查车）
   * @param {string} [initialTab="open"] - 初始标签页："open" | "resolved"
   * @returns {void}
   */
  function openReportVehicleFaultModal(defaultVehicleName, initialTab) {
    const list = App.getVehicles ? App.getVehicles().slice() : [];
    if (list.length === 0) {
      App.UI.showToast("请先在「车辆设置」中添加常用车辆", "warning");
      openVehicleManagerModal();
      return;
    }

    const currentPatrolName = (function () {
      const d = App.Storage && App.Storage.loadShiftDraft ? App.Storage.loadShiftDraft() : null;
      return d && Array.isArray(d.vehicles) && d.vehicles[0] && d.vehicles[0].name ? d.vehicles[0].name : "";
    })();
    const autoBoundName =
      defaultVehicleName && list.some(function (v) { return v.name === defaultVehicleName; })
        ? defaultVehicleName
        : currentPatrolName && list.some(function (v) { return v.name === currentPatrolName; })
          ? currentPatrolName
          : list[0].name;

    const lockedToPatrol = Boolean(currentPatrolName && autoBoundName === currentPatrolName && initialTab !== "resolved");
    let selectedName = autoBoundName;
    let activeFaultTab = initialTab === "resolved" ? "resolved" : "open";
    let archiveKeyword = "";

    const body = document.createElement("div");
    body.className = "section-stack";

    // 若当班已选定巡查车，直接锁定显示该车辆；仅在未选巡查车或从档案入口进入时提供下拉选择
    if (lockedToPatrol) {
      const boundBar = document.createElement("div");
      boundBar.className = "backup-status-ok";
      boundBar.style.padding = "6px 12px";
      boundBar.style.fontSize = "13px";
      boundBar.style.borderRadius = "8px";
      boundBar.style.fontWeight = "600";
      boundBar.textContent = "已自动关联当班巡查车辆：" + selectedName;
      body.appendChild(boundBar);
    } else {
      const vehSelect = document.createElement("select");
      vehSelect.className = "form-control";
      list.forEach(function (v) {
        const opt = document.createElement("option");
        opt.value = v.name;
        opt.textContent = isVehicleFaulty(v) ? "[存在问题] " + v.name : v.name;
        vehSelect.appendChild(opt);
      });
      vehSelect.value = selectedName;
      vehSelect.addEventListener("change", function () {
        selectedName = vehSelect.value;
        renderTabContent();
      });
      body.appendChild(App.UI.createFormGroup("选择车辆", vehSelect, { required: true }));
    }

    // 新增单条问题表单卡片
    const addBox = document.createElement("div");
    addBox.className = "card";
    addBox.style.padding = "12px";

    const faultInput = document.createElement("input");
    faultInput.type = "text";
    faultInput.className = "form-control";
    faultInput.placeholder = "输入新发现的一个问题（如：左前轮异响、警灯不亮）";

    const timeInput = document.createElement("input");
    timeInput.type = "text";
    timeInput.className = "form-control";
    timeInput.value = App.Utils.formatDateTime(new Date());

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-danger btn-block";
    addBtn.style.marginTop = "8px";
    addBtn.textContent = "+ 新增一条车辆问题";

    addBox.appendChild(App.UI.createFormGroup("新增问题描述", faultInput, { required: true }));
    addBox.appendChild(App.UI.createFormGroup("发现时间", timeInput));
    addBox.appendChild(addBtn);

    function createSectionHeading(dotColor, labelText) {
      const heading = document.createElement("div");
      heading.style.display = "flex";
      heading.style.alignItems = "center";
      heading.style.gap = "8px";
      heading.style.fontWeight = "700";
      heading.style.fontSize = "14px";
      heading.style.color = "var(--text-main)";
      heading.style.padding = "2px 0";

      const dot = document.createElement("span");
      dot.style.width = "8px";
      dot.style.height = "8px";
      dot.style.borderRadius = "50%";
      dot.style.background = dotColor;
      dot.style.flexShrink = "0";
      heading.appendChild(dot);

      const textSpan = document.createElement("span");
      textSpan.textContent = labelText;
      heading.appendChild(textSpan);

      return { el: heading, textEl: textSpan };
    }

    // 上方区块：未解决（N）
    const openSection = document.createElement("div");
    openSection.className = "section-stack";
    const openHeading = createSectionHeading("#DC2626", "未解决（0）");
    openSection.appendChild(openHeading.el);
    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    openSection.appendChild(listBox);

    // 下方区块：已解决历史（N）
    const resolvedSection = document.createElement("div");
    resolvedSection.className = "section-stack";
    resolvedSection.style.marginTop = "6px";
    resolvedSection.style.paddingTop = "10px";
    resolvedSection.style.borderTop = "1px solid var(--border-color)";
    const resolvedHeading = createSectionHeading("#16A34A", "已解决历史（0）");
    resolvedSection.appendChild(resolvedHeading.el);

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "form-control";
    searchInput.placeholder = "搜索维修档案（如：异响、轮胎、电瓶、更换）";
    searchInput.addEventListener("input", function () {
      archiveKeyword = searchInput.value.trim().toLowerCase();
      renderResolvedArchive();
    });
    resolvedSection.appendChild(searchInput);

    const archiveBox = document.createElement("div");
    archiveBox.className = "section-stack";
    resolvedSection.appendChild(archiveBox);

    if (initialTab === "resolved") {
      // 从「维修档案」入口进入时将历史档案置于显眼位置，仍同页平铺显示两组
      body.appendChild(resolvedSection);
      body.appendChild(openSection);
      body.appendChild(addBox);
    } else {
      body.appendChild(addBox);
      body.appendChild(openSection);
      body.appendChild(resolvedSection);
    }

    function updateTabHeader() {
      const target = findManagedVehicleByName(selectedName);
      const openCount = getVehicleFaults(target).length;
      const resolvedCount = getResolvedVehicleFaults(target).length;
      openHeading.textEl.textContent = "未解决（" + openCount + "）";
      resolvedHeading.textEl.textContent = "已解决历史（" + resolvedCount + "）";
      searchInput.hidden = resolvedCount === 0;
    }

    function renderExistingFaults() {
      listBox.textContent = "";
      const target = findManagedVehicleByName(selectedName);
      const faults = getVehicleFaults(target);
      if (faults.length === 0) {
        const emptyTip = document.createElement("div");
        emptyTip.className = "backup-status-ok";
        emptyTip.style.padding = "6px 12px";
        emptyTip.style.fontSize = "13px";
        emptyTip.style.borderRadius = "8px";
        emptyTip.textContent = "当前无未解决车辆问题，状态正常。";
        listBox.appendChild(emptyTip);
        return;
      }
      faults.forEach(function (f, idx) {
        const row = document.createElement("div");
        row.className = "vehicle-fault-bar";
        row.style.flexDirection = "column";
        row.style.alignItems = "stretch";
        row.style.gap = "8px";

        const topLine = document.createElement("div");
        topLine.style.display = "flex";
        topLine.style.justifyContent = "space-between";
        topLine.style.alignItems = "flex-start";
        topLine.style.gap = "8px";

        const txt = document.createElement("div");
        txt.className = "vehicle-fault-text";
        txt.textContent = idx + 1 + ". " + f.desc + (f.time ? "（" + f.time + "）" : "");

        const solInput = document.createElement("input");
        solInput.type = "text";
        solInput.className = "form-control";
        solInput.style.fontSize = "13px";
        solInput.placeholder = "处理/维修方式备注（选填，如：更换球头 / 紧固螺丝）";
        solInput.value = f.solution || "";

        const ops = document.createElement("div");
        ops.className = "badge-row";
        ops.style.flexShrink = "0";
        const okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "btn btn-sm btn-outline vehicle-fixed-btn";
        okBtn.textContent = "已解决";
        okBtn.addEventListener("click", function () {
          markVehicleRepaired(selectedName, f.id, solInput.value.trim());
          renderTabContent();
        });
        ops.appendChild(okBtn);

        topLine.appendChild(txt);
        topLine.appendChild(ops);
        row.appendChild(topLine);
        row.appendChild(solInput);
        listBox.appendChild(row);
      });
    }

    function renderResolvedArchive() {
      archiveBox.textContent = "";
      const target = findManagedVehicleByName(selectedName);
      const allResolved = getResolvedVehicleFaults(target);
      const filtered = archiveKeyword
        ? allResolved.filter(function (f) {
            const hay = [f.desc, f.solution, f.time, f.resolvedAt].filter(Boolean).join(" ").toLowerCase();
            return hay.indexOf(archiveKeyword) !== -1;
          })
        : allResolved;

      if (allResolved.length === 0) {
        const emptyLine = document.createElement("div");
        emptyLine.className = "text-muted";
        emptyLine.style.fontSize = "13px";
        emptyLine.style.padding = "4px 2px";
        emptyLine.textContent = "暂无已解决记录";
        archiveBox.appendChild(emptyLine);
        return;
      }

      if (filtered.length === 0) {
        const noMatch = document.createElement("div");
        noMatch.className = "text-muted";
        noMatch.style.padding = "12px 0";
        noMatch.style.textAlign = "center";
        noMatch.textContent = "未找到匹配「" + archiveKeyword + "」的维修记录。";
        archiveBox.appendChild(noMatch);
        return;
      }

      filtered.forEach(function (f) {
        const card = document.createElement("div");
        card.className = "card";
        card.style.padding = "10px 12px";

        const head = document.createElement("div");
        head.className = "card-header";
        head.style.marginBottom = "4px";
        const descEl = document.createElement("div");
        descEl.style.fontWeight = "700";
        descEl.style.fontSize = "14px";
        descEl.textContent = f.desc;
        head.appendChild(descEl);
        head.appendChild(App.UI.createBadge("已解决", "success"));
        card.appendChild(head);

        const dateLine = document.createElement("div");
        dateLine.className = "text-muted";
        dateLine.style.fontSize = "12px";
        dateLine.style.marginBottom = "8px";
        dateLine.textContent =
          "报修：" + (f.time || "未记录") + " → 解决：" + (f.resolvedAt || "未记录");
        card.appendChild(dateLine);

        const solInput = document.createElement("input");
        solInput.type = "text";
        solInput.className = "form-control";
        solInput.style.fontSize = "13px";
        solInput.placeholder = "补充处理/维修方式、配件、维修厂或费用…";
        solInput.value = f.solution || "";
        card.appendChild(solInput);

        const ops = document.createElement("div");
        ops.className = "card-actions";
        ops.style.marginTop = "8px";
        ops.style.paddingTop = "8px";

        const saveNoteBtn = document.createElement("button");
        saveNoteBtn.type = "button";
        saveNoteBtn.className = "btn btn-sm btn-secondary";
        saveNoteBtn.textContent = "保存备注";
        saveNoteBtn.addEventListener("click", function () {
          updateVehicleFaultSolution(selectedName, f.id, solInput.value);
        });

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn btn-sm btn-outline";
        restoreBtn.textContent = "恢复为未解决";
        restoreBtn.addEventListener("click", function () {
          restoreVehicleFault(selectedName, f.id);
          renderTabContent();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "彻底删除";
        delBtn.addEventListener("click", function () {
          const ok = global.confirm("确认彻底删除「" + f.desc + "」这条维修档案？删除后无法恢复。");
          if (!ok) {
            return;
          }
          deleteVehicleFaultPermanently(selectedName, f.id);
          renderTabContent();
        });

        ops.appendChild(saveNoteBtn);
        ops.appendChild(restoreBtn);
        ops.appendChild(delBtn);
        card.appendChild(ops);
        archiveBox.appendChild(card);
      });
    }

    function renderTabContent() {
      updateTabHeader();
      renderExistingFaults();
      renderResolvedArchive();
    }

    function handleAddFault() {
      const desc = faultInput.value.trim();
      if (!desc) {
        App.UI.showToast("请填写问题描述", "warning");
        faultInput.focus();
        return;
      }
      const foundTime = timeInput.value.trim() || App.Utils.formatDateTime(new Date());
      const nextList = App.getVehicles().map(function (v) {
        if (v.name === selectedName) {
          const allFaults = getAllVehicleFaults(v);
          allFaults.push({
            id: App.Utils.generateId("vf"),
            desc: desc,
            time: foundTime,
            status: "open",
            resolvedAt: "",
            solution: ""
          });
          const openFaults = allFaults.filter(function (f) {
            return f.status !== "resolved";
          });
          return {
            id: v.id,
            name: v.name,
            status: VEHICLE_ISSUE_STATUS,
            faults: allFaults,
            faultDesc: openFaults[0] ? openFaults[0].desc : desc,
            faultTime: openFaults[0] ? openFaults[0].time : foundTime
          };
        }
        return v;
      });
      App.setVehicles(nextList);
      faultInput.value = "";
      timeInput.value = App.Utils.formatDateTime(new Date());
      renderTabContent();
      App.renderCurrentTab();
      App.UI.showToast("已新增 1 条车辆问题", "warning");
    }

    addBtn.addEventListener("click", handleAddFault);
    faultInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAddFault();
      }
    });

    renderTabContent();

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "完成";

    const close = App.UI.openModal({
      title: "车辆问题与维修档案",
      bodyEl: body,
      footerEl: closeBtn
    });
    closeBtn.addEventListener("click", close);

    if (activeFaultTab === "open") {
      global.requestAnimationFrame(function () {
        faultInput.focus();
      });
    }
  }

  /**
   * 查找指定车辆在历史当班台账中最近一次的交班公里数，供新建/选车时自动带入接班公里数。
   * @param {string} vehicleName - 车辆名称或车牌号
   * @param {string | null} [excludeLogId=null] - 编辑历史记录时排除自身 ID
   * @returns {string} 上一班交班公里数字符串；无历史记录返回空字符串
   */
  function findLastEndKmForVehicle(vehicleName, excludeLogId, options) {
    const target = normalizeVehiclePlate(vehicleName);
    return target ? (getVehicleEndReadings([target], excludeLogId, options).get(target) || "") : "";
  }

  // 批量扫描交班历史，避免机动弹窗按每辆车重新排序整份台账。
  function getVehicleEndReadings(names, excludeLogId, options) {
    const result = new Map();
    const remaining = new Set(names.map(normalizeVehiclePlate).filter(Boolean));
    if (!remaining.size || !App.getData) return result;
    const dataObj = App.getData() || {};
    const scope = (options && options.scope) || (App.ProjectConfig && App.ProjectConfig.getScopeFilter ? App.ProjectConfig.getScopeFilter() : {});
    const eligible = item => item && ["orgId", "projectId", "squadId"].every(key => !item[key] || item[key] === scope[key]);
    const combined = []
      .concat(Array.isArray(dataObj.shiftHistory) ? dataObj.shiftHistory : [])
      .concat(Array.isArray(dataObj.shiftLogs) ? dataObj.shiftLogs : [])
      .filter(eligible);
    // 当班机动的显式码表沿用车辆 endKm，归档后进入常规交班历史。
    const active = App.Storage && App.Storage.loadShiftDraft ? App.Storage.loadShiftDraft() : null;
    if (eligible(active)) {
      const entries = (Array.isArray(active.vehicles) ? active.vehicles : [])
        .filter(entry => entry && entry.mobileReport && entry.endKm && entry.mobileReport.odometerUpdatedAt)
        .sort((a, b) => b.mobileReport.odometerUpdatedAt - a.mobileReport.odometerUpdatedAt);
      if (entries.length) combined.push({
        date: active.date, createdAt: entries[0].mobileReport.odometerUpdatedAt, vehicles: entries
      });
    }
    const logs = getSortedLogs(combined);
    for (let i = 0; i < logs.length && remaining.size; i += 1) {
      const log = logs[i];
      if (!log || (excludeLogId && log.id === excludeLogId)) {
        continue;
      }
      const byName = new Map();
      normalizeVehicles(log).forEach(v => {
        const name = normalizeVehiclePlate(v.name);
        const km = parseOptionalNumber(v.endKm);
        if (!remaining.has(name) || (options && v.id === options.excludeVehicleId) || km === null) return;
        const previous = byName.get(name);
        if (!previous || (v.mobileReport && v.mobileReport.odometerUpdatedAt && km >= previous.km)) {
          byName.set(name, { km, raw: String(v.endKm).trim() });
        }
      });
      byName.forEach(({ raw }, name) => {
        result.set(name, raw);
        remaining.delete(name);
      });
    }
    return result;
  }

  /**
   * 打开「常用车辆管理」弹窗（支持新增、编辑、删除车辆，独立存入 luzheng_vehicles）。
   * @param {Function} [onChanged] - 车辆列表变更后的回调
   * @returns {void}
   */
  function openVehicleManagerModal(onChanged) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const addCard = document.createElement("div");
    addCard.className = "card";

    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "form-control";
    addInput.placeholder = "输入车牌号或车辆简称（如：粤HXXXX、巡查1号、机动1号）";
    addInput.maxLength = 30;

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-primary btn-block";
    addBtn.style.marginTop = "8px";
    addBtn.textContent = "+ 添加车辆";

    addCard.appendChild(App.UI.createFormGroup("新增常用车辆", addInput));
    addCard.appendChild(addBtn);
    body.appendChild(addCard);

    const listBox = document.createElement("div");
    listBox.className = "section-stack";
    body.appendChild(listBox);

    function notifyChange() {
      if (typeof onChanged === "function") {
        onChanged();
      }
      App.renderCurrentTab();
    }

    function renderVehicleList() {
      listBox.textContent = "";
      const list = App.getVehicles ? App.getVehicles().slice() : [];
      if (list.length === 0) {
        listBox.appendChild(
          App.UI.createEmptyState(
            "暂无常用车辆",
            "添加车牌号或车辆简称后，在「当班巡查」即可直接下拉选择。"
          )
        );
        return;
      }

      list.forEach(function (veh, idx) {
        const isFaulty = isVehicleFaulty(veh);
        const row = document.createElement("div");
        row.className = "card" + (isFaulty ? " vehicle-manage-faulty" : "");
        row.style.padding = "10px 12px";

        const topRow = document.createElement("div");
        topRow.className = "card-header";
        topRow.style.marginBottom = "8px";
        const statusBadge = App.UI.createBadge(isFaulty ? VEHICLE_ISSUE_STATUS : "正常", isFaulty ? "danger" : "success");
        const timeSpan = document.createElement("span");
        timeSpan.className = "text-muted";
        timeSpan.textContent = isFaulty && veh.faultTime ? "发现：" + veh.faultTime : "车况正常";
        topRow.appendChild(statusBadge);
        topRow.appendChild(timeSpan);
        row.appendChild(topRow);

        const editInput = document.createElement("input");
        editInput.type = "text";
        editInput.className = "form-control";
        editInput.value = veh.name || "";
        editInput.maxLength = 30;
        editInput.placeholder = "车牌号或车辆简称";
        row.appendChild(editInput);

        const statusSelect = document.createElement("select");
        statusSelect.className = "form-control";
        statusSelect.style.marginTop = "8px";
        ["正常", VEHICLE_ISSUE_STATUS].forEach(function (st) {
          const opt = document.createElement("option");
          opt.value = st;
          opt.textContent = "车况状态：" + st;
          statusSelect.appendChild(opt);
        });
        statusSelect.value = isFaulty ? VEHICLE_ISSUE_STATUS : "正常";
        row.appendChild(statusSelect);

        const faultInput = document.createElement("input");
        faultInput.type = "text";
        faultInput.className = "form-control";
        faultInput.style.marginTop = "8px";
        faultInput.placeholder = "问题描述（存在问题时填写）";
        faultInput.value = veh.faultDesc || "";
        faultInput.hidden = !isFaulty;
        row.appendChild(faultInput);

        statusSelect.addEventListener("change", function () {
          faultInput.hidden = statusSelect.value !== VEHICLE_ISSUE_STATUS;
        });

        const rowOps = document.createElement("div");
        rowOps.className = "card-actions";
        rowOps.style.marginTop = "8px";
        rowOps.style.paddingTop = "8px";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn btn-sm btn-secondary";
        saveBtn.textContent = "保存修改";
        saveBtn.addEventListener("click", function () {
          const nextName = editInput.value.trim();
          if (!nextName) {
            App.UI.showToast("车辆名称不能为空，如需移除请点删除", "warning");
            editInput.focus();
            return;
          }
          const copy = App.getVehicles().slice();
          const duplicate = copy.some(function (item, i) {
            return i !== idx && item.name === nextName;
          });
          if (duplicate) {
            App.UI.showToast("已存在同名车辆", "warning");
            return;
          }
          const nextStatus = statusSelect.value === VEHICLE_ISSUE_STATUS ? VEHICLE_ISSUE_STATUS : "正常";
          const keptFaults = getAllVehicleFaults(veh);
          const nextFaults = keptFaults.slice();
          if (nextStatus === VEHICLE_ISSUE_STATUS && faultInput.value.trim()) {
            const hasOpen = nextFaults.some(function (f) { return f.status !== "resolved"; });
            if (!hasOpen) {
              nextFaults.push({
                id: App.Utils.generateId("vf"),
                desc: faultInput.value.trim(),
                time: veh.faultTime || App.Utils.formatDateTime(new Date()),
                status: "open",
                resolvedAt: "",
                solution: ""
              });
            }
          }
          copy[idx] = {
            id: veh.id,
            name: nextName,
            status: nextStatus,
            faults: nextFaults,
            faultDesc: nextStatus === VEHICLE_ISSUE_STATUS ? faultInput.value.trim() : "",
            faultTime: nextStatus === VEHICLE_ISSUE_STATUS ? veh.faultTime || App.Utils.formatDateTime(new Date()) : ""
          };
          App.setVehicles(copy);
          renderVehicleList();
          notifyChange();
          App.UI.showToast("已更新车辆信息", "success");
        });

        rowOps.appendChild(saveBtn);

        const archiveCount = getAllVehicleFaults(veh).length;
        const archiveBtn = document.createElement("button");
        archiveBtn.type = "button";
        archiveBtn.className = "btn btn-sm btn-outline";
        archiveBtn.textContent = "维修档案（" + archiveCount + "）";
        archiveBtn.addEventListener("click", function () {
          openReportVehicleFaultModal(veh.name, "resolved");
        });
        rowOps.appendChild(archiveBtn);

        if (isFaulty) {
          const fixedBtn = document.createElement("button");
          fixedBtn.type = "button";
          fixedBtn.className = "btn btn-sm btn-primary";
          fixedBtn.textContent = "已解决";
          fixedBtn.addEventListener("click", function () {
            markVehicleRepaired(veh.name);
            renderVehicleList();
            if (typeof onChanged === "function") {
              onChanged();
            }
          });
          rowOps.appendChild(fixedBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          const copy = App.getVehicles().filter(function (item) {
            return item.id !== veh.id;
          });
          App.setVehicles(copy);
          renderVehicleList();
          notifyChange();
          App.UI.showToast("已删除该车辆", "info");
        });

        rowOps.appendChild(delBtn);
        row.appendChild(rowOps);
        listBox.appendChild(row);
      });
    }

    function handleAdd() {
      const name = addInput.value.trim();
      if (!name) {
        App.UI.showToast("请输入车牌号或车辆简称", "warning");
        addInput.focus();
        return;
      }
      const list = App.getVehicles ? App.getVehicles().slice() : [];
      if (list.some(function (v) { return v.name === name; })) {
        App.UI.showToast("该车辆已存在", "warning");
        return;
      }
      list.push({
        id: App.Utils.generateId("veh"),
        name: name,
        status: "正常",
        faultDesc: "",
        faultTime: ""
      });
      App.setVehicles(list);
      addInput.value = "";
      addInput.focus();
      renderVehicleList();
      notifyChange();
      App.UI.showToast("已添加车辆：" + name, "success");
    }

    addBtn.addEventListener("click", handleAdd);
    addInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        handleAdd();
      }
    });

    renderVehicleList();

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-primary";
    footer.textContent = "完成";

    const close = App.UI.openModal({
      title: "常用车辆管理",
      bodyEl: body,
      footerEl: footer
    });
    footer.addEventListener("click", close);
  }

  /**
   * 格式化公里数，保留合理小数精度并消除二进制浮点尾数。
   * @param {number} value - 公里数值
   * @returns {string} 易读公里数文本
   */
  function formatKm(value) {
    return String(App.Utils.roundMoney(value));
  }

  /**
   * 解析非负数字输入，空白或非法值返回 null 以区分“未填”与“0”。
   * @param {string|number} raw - 原始输入
   * @returns {number | null} 有效非负数或 null
   */
  function parseOptionalNumber(raw) {
    const str = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!str) {
      return null;
    }
    const num = Number(str);
    if (!Number.isFinite(num) || num < 0) {
      return null;
    }
    return num;
  }

  /**
   * 计算单台车辆起止公里数差值；交班小于接班时标记异常并归零防负数。
   * @param {string|number} startRaw - 接班公里数
   * @param {string|number} endRaw - 交班公里数
   * @returns {{distance: number, isNegative: boolean, hasRange: boolean}} 计算结果
   */
  function calcRangeDistance(startRaw, endRaw) {
    const start = parseOptionalNumber(startRaw);
    const end = parseOptionalNumber(endRaw);
    if (start === null || end === null) {
      return { distance: 0, isNegative: false, hasRange: false };
    }
    const diff = App.Utils.roundMoney(end - start);
    if (diff < 0) {
      return { distance: 0, isNegative: true, hasRange: true };
    }
    return { distance: diff, isNegative: false, hasRange: true };
  }

  /**
   * 从新旧结构记录中统一提取全部车辆里程列表（自动合并旧版 mobileVehicles / mobileKmList 并标注 teamType）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, teamType: "patrol"|"mobile", name: string, startKm: string, endKm: string, directKm?: string}>} 统一车辆列表
   */
  function normalizeVehicles(rec) {
    if (!rec || typeof rec !== "object") {
      return [];
    }

    const result = [];
    if (Array.isArray(rec.vehicles)) {
      rec.vehicles.forEach(function (v) {
        if (!v || typeof v !== "object") {
          return;
        }
        result.push({
          id: typeof v.id === "string" && v.id ? v.id : App.Utils.generateId("veh"),
          teamType: v.teamType === "mobile" || v.role === "mobile" ? "mobile" : "patrol",
          name: typeof v.name === "string" ? v.name.trim() : "",
          startKm: v.startKm !== undefined && v.startKm !== null ? String(v.startKm).trim() : "",
          endKm: v.endKm !== undefined && v.endKm !== null ? String(v.endKm).trim() : "",
          directKm: v.directKm !== undefined && v.directKm !== null ? String(v.directKm).trim() : "",
          jointPolice: Boolean(v.jointPolice),
          ...(v.mobileReport && typeof v.mobileReport === "object" && !Array.isArray(v.mobileReport) ? { mobileReport: v.mobileReport } : {})
        });
      });
    } else {
      const baseStart = rec.baseStartKm !== undefined && rec.baseStartKm !== null ? String(rec.baseStartKm).trim() : String(rec.mainStartKm || "").trim();
      const baseEnd = rec.baseEndKm !== undefined && rec.baseEndKm !== null ? String(rec.baseEndKm).trim() : String(rec.mainEndKm || "").trim();
      if (baseStart || baseEnd) {
        result.push({
          id: App.Utils.generateId("veh"),
          teamType: "patrol",
          name: "主巡查车",
          startKm: baseStart,
          endKm: baseEnd,
          directKm: ""
        });
      }
    }

    // 兼容上一版拆分的 mobileVehicles / mobileKmList，合并为 teamType = "mobile"
    const primaryIds = new Set((Array.isArray(rec.vehicles) ? rec.vehicles : []).filter(function (v) {
      return v && (v.teamType === "mobile" || v.role === "mobile") && typeof v.id === "string" && v.id.trim();
    }).map(function (v) { return v.id.trim(); }));
    const legacyMobile = normalizeMobileVehicles(rec);
    legacyMobile.forEach(function (mv) {
      if (typeof mv.id === "string" && primaryIds.has(mv.id.trim())) return;
      result.push(Object.assign({}, mv, { teamType: "mobile" }));
    });

    return result;
  }

  /**
   * 仅提取旧结构中独立存放的机动班车辆列表（用于历史数据向后兼容合并）。
   * @param {object} rec - 当班记录或草稿
   * @returns {Array<{id: string, teamType: "mobile", name: string, startKm: string, endKm: string, directKm?: string}>} 旧版机动班车辆列表
   */
  function normalizeMobileVehicles(rec) {
    if (!rec || typeof rec !== "object") {
      return [];
    }

    if (Array.isArray(rec.mobileVehicles)) {
      return rec.mobileVehicles
        .filter(function (v) {
          return Boolean(v) && typeof v === "object";
        })
        .map(function (v) {
          return {
            id: typeof v.id === "string" && v.id ? v.id : App.Utils.generateId("mveh"),
            teamType: "mobile",
            name: typeof v.name === "string" ? v.name.trim() : "",
            startKm: v.startKm !== undefined && v.startKm !== null ? String(v.startKm).trim() : "",
            endKm: v.endKm !== undefined && v.endKm !== null ? String(v.endKm).trim() : "",
            directKm: v.directKm !== undefined && v.directKm !== null ? String(v.directKm).trim() : "",
            jointPolice: Boolean(v.jointPolice),
            ...(v.mobileReport && typeof v.mobileReport === "object" && !Array.isArray(v.mobileReport) ? { mobileReport: v.mobileReport } : {})
          };
        });
    }

    // 兼容旧版仅填直接公里数的 mobileKmList
    const legacy = [];
    if (Array.isArray(rec.mobileKmList)) {
      rec.mobileKmList.forEach(function (m, idx) {
        const val = parseOptionalNumber(m && m.km);
        if (val !== null && val > 0) {
          legacy.push({
            id: (m && m.id) || App.Utils.generateId("mveh"),
            teamType: "mobile",
            name: "机动班" + (idx + 1),
            startKm: "",
            endKm: "",
            directKm: formatKm(val)
          });
        }
      });
    }
    return legacy;
  }

  /**
   * 计算单组车辆列表的行驶里程明细与小计。
   * @param {Array<object>} list - 车辆列表
   * @returns {{entries: Array<object>, subtotal: number, hasNegative: boolean}} 分组里程统计
   */
  function calcVehicleGroupMileage(list) {
    let subtotal = 0;
    let hasNegative = false;
    const entries = (list || []).map(function (v) {
      const isMobile = v && v.teamType === "mobile";
      if (isMobile) {
        const direct = parseOptionalNumber(v.directKm);
        if (direct !== null) {
          const dist = App.Utils.roundMoney(direct);
          subtotal = App.Utils.roundMoney(subtotal + dist);
          return {
            vehicle: v,
            distance: dist,
            isNegative: false,
            hasRange: false
          };
        }
      }
      const range = calcRangeDistance(v.startKm, v.endKm);
      let distance = range.distance;
      if (!range.hasRange && v.directKm) {
        const directFallback = parseOptionalNumber(v.directKm);
        if (directFallback !== null) {
          distance = App.Utils.roundMoney(directFallback);
        }
      }
      if (range.isNegative) {
        hasNegative = true;
      }
      subtotal = App.Utils.roundMoney(subtotal + distance);
      return {
        vehicle: v,
        distance: distance,
        isNegative: range.isNegative,
        hasRange: range.hasRange
      };
    });
    return {
      entries: entries,
      subtotal: subtotal,
      hasNegative: hasNegative
    };
  }

  /**
   * 汇总巡查班小计、机动班小计及本班总行驶里程。
   * @param {object} rec - 草稿或历史记录
   * @returns {{entries: Array<object>, mobileEntries: Array<object>, dutyTotal: number, mobileTotal: number, hasNegative: boolean, total: number}} 汇总结果
   */
  function calculateMileageSummary(rec) {
    const all = normalizeVehicles(rec);
    const patrolList = all.filter(function (v) {
      return v.teamType !== "mobile";
    });
    const mobileList = all.filter(function (v) {
      return v.teamType === "mobile";
    });
    const dutyGroup = calcVehicleGroupMileage(patrolList);
    const mobileGroup = calcVehicleGroupMileage(mobileList);
    return {
      entries: dutyGroup.entries,
      mobileEntries: mobileGroup.entries,
      dutyTotal: dutyGroup.subtotal,
      mobileTotal: mobileGroup.subtotal,
      hasNegative: dutyGroup.hasNegative || mobileGroup.hasNegative,
      total: App.Utils.roundMoney(dutyGroup.subtotal + mobileGroup.subtotal)
    };
  }

  App.Modules = App.Modules || {};
  App.Modules["shift-vehicles"] = {
    createVehicleEntry: createVehicleEntry,
    findManagedVehicleByName: findManagedVehicleByName,
    normalizeVehiclePlate: normalizeVehiclePlate,
    getAllVehicleFaults: getAllVehicleFaults,
    getVehicleFaults: getVehicleFaults,
    getResolvedVehicleFaults: getResolvedVehicleFaults,
    isVehicleFaulty: isVehicleFaulty,
    isBeforeShiftEnd45Min: isBeforeShiftEnd45Min,
    checkPatrolMileageAnomaly: checkPatrolMileageAnomaly,
    markVehicleRepaired: markVehicleRepaired,
    restoreVehicleFault: restoreVehicleFault,
    updateVehicleFaultSolution: updateVehicleFaultSolution,
    deleteVehicleFaultPermanently: deleteVehicleFaultPermanently,
    formatRepairVehiclesReportLine: formatRepairVehiclesReportLine,
    openReportVehicleFaultModal: openReportVehicleFaultModal,
    findLastEndKmForVehicle: findLastEndKmForVehicle,
    getVehicleEndReadings: getVehicleEndReadings,
    openVehicleManagerModal: openVehicleManagerModal,
    formatKm: formatKm,
    parseOptionalNumber: parseOptionalNumber,
    calcRangeDistance: calcRangeDistance,
    normalizeVehicles: normalizeVehicles,
    normalizeMobileVehicles: normalizeMobileVehicles,
    calcVehicleGroupMileage: calcVehicleGroupMileage,
    calculateMileageSummary: calculateMileageSummary
  };
})(window);
