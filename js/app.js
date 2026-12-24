(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TAB_ORDER = ["issues", "shift-stats", "routine", "contacts"];

  const TAB_SUBTITLES = {
    issues: "事件跟踪 · 进展闭环与交接导入",
    "shift-stats": "当班情况 · 班次交接与赔补偿计算",
    routine: "固定工作 · 外业清单与建控区台账",
    contacts: "联系人 · 协作单位与村委负责人"
  };

  let state = {
    activeTab: "issues",
    data: null,
    quickTags: [],
    shiftReminders: null,
    vehicles: [],
    weekdayReminders: null,
    deferredInstallPrompt: null
  };

  /**
   * 获取当前内存中的全部业务数据。
   * @returns {object} 业务数据对象
   */
  App.getData = function () {
    return state.data;
  };

  /**
   * 获取当前自定义快捷标签列表。
   * @returns {string[]} 快捷标签数组
   */
  App.getQuickTags = function () {
    return state.quickTags;
  };

  /**
   * 更新并持久化自定义快捷标签（独立 localStorage 键）。
   * @param {string[]} nextTags - 新的标签列表
   * @returns {void}
   */
  App.setQuickTags = function (nextTags) {
    state.quickTags = nextTags;
    App.Storage.saveQuickTags(nextTags);
  };

  /**
   * 获取三班次自定义工作侧重点提醒。
   * @returns {{morning: string[], middle: string[], night: string[]}} 班次提醒对象
   */
  App.getShiftReminders = function () {
    if (!state.shiftReminders) {
      state.shiftReminders = App.Storage.createEmptyShiftReminders();
    }
    return state.shiftReminders;
  };

  /**
   * 更新并持久化三班次自定义工作侧重点提醒（独立 localStorage 键）。
   * @param {{morning: string[], middle: string[], night: string[]}} nextReminders - 新的提醒对象
   * @returns {void}
   */
  App.setShiftReminders = function (nextReminders) {
    state.shiftReminders = nextReminders;
    App.Storage.saveShiftReminders(nextReminders);
  };

  /**
   * 获取常用车辆列表（独立 localStorage 键 luzheng_vehicles）。
   * @returns {Array<{id: string, name: string}>} 常用车辆列表
   */
  App.getVehicles = function () {
    return Array.isArray(state.vehicles) ? state.vehicles : [];
  };

  /**
   * 更新并持久化常用车辆列表。
   * @param {Array<{id: string, name: string}>} nextVehicles - 新的车辆列表
   * @returns {void}
   */
  App.setVehicles = function (nextVehicles) {
    state.vehicles = Array.isArray(nextVehicles) ? nextVehicles : [];
    App.Storage.saveVehicles(state.vehicles);
  };

  /**
   * 获取星期一至星期日固定日工作提醒（独立 localStorage 键 luzheng_weekday_reminders）。
   * @returns {Record<string, string[]>} 固定日提醒对象
   */
  App.getWeekdayReminders = function () {
    if (!state.weekdayReminders) {
      state.weekdayReminders = App.Storage.createEmptyWeekdayReminders();
    }
    return state.weekdayReminders;
  };

  /**
   * 更新并持久化星期一至星期日固定日工作提醒。
   * @param {Record<string, string[]>} nextMap - 新的固定日提醒对象
   * @returns {void}
   */
  App.setWeekdayReminders = function (nextMap) {
    state.weekdayReminders = nextMap;
    App.Storage.saveWeekdayReminders(nextMap);
  };

  /**
   * 切换主视图到指定模块并回到页面顶部。
   * @param {string} tabName - 模块键名（含底部 5 Tab 及 shift-stats）
   * @returns {void}
   */
  App.navigateTo = function (tabName) {
    if (!tabName) {
      return;
    }
    if (tabName !== state.activeTab) {
      state.activeTab = tabName;
      App.renderCurrentTab();
    }
    global.scrollTo(0, 0);
  };

  /**
   * 持久化业务数据并刷新当前页面与提醒角标。
   * @returns {void}
   */
  App.commitData = function () {
    App.Storage.saveData(state.data);
    updateUrgentBadge();
    App.renderCurrentTab();
  };

  /**
   * 刷新底部“事件跟踪”Tab 上的预警角标数量（逾期 + 24小时内到期）。
   * @returns {void}
   */
  function updateUrgentBadge() {
    const badge = document.getElementById("nav-issues-badge");
    if (!badge || !App.Modules || !App.Modules.issues) {
      return;
    }
    const urgent = App.Modules.issues.getUrgentIssues(state.data.issues);
    const count = urgent.overdue.length + urgent.soon.length;
    if (count > 0) {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  /**
   * 获取当前页面（含子 Tab 与通讯稿灵感子视图）对应的右下角悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 标签与触发回调
   */
  function getActiveFabConfig() {
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.getFabConfig === "function") {
      return mod.getFabConfig();
    }
    return {
      label: "新增事件",
      action: function () {
        if (App.Modules && App.Modules.issues) {
          App.Modules.issues.openIssueModal(null);
        }
      }
    };
  }

  /**
   * 同步更新右下角悬浮 + 按钮的 title 与 aria-label，避免切换页面后误操作。
   * @returns {void}
   */
  App.updateFabState = function () {
    const fab = document.getElementById("global-fab");
    if (!fab) {
      return;
    }
    const cfg = getActiveFabConfig();
    fab.setAttribute("aria-label", cfg.label);
    fab.setAttribute("title", cfg.label);
  };

  /**
   * 按当前选中的底部 Tab 渲染对应模块内容。
   * @returns {void}
   */
  App.renderCurrentTab = function () {
    const main = document.getElementById("main-content");
    const subtitle = document.getElementById("top-subtitle");
    if (!main) {
      return;
    }

    if (subtitle) {
      subtitle.textContent = TAB_SUBTITLES[state.activeTab] || "外业巡查与日常协同";
    }

    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      const active = btn.dataset.tab === state.activeTab;
      btn.classList.toggle("is-active", active);
      if (active) {
        btn.setAttribute("aria-current", "page");
        if (typeof btn.scrollIntoView === "function") {
          btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
        }
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    main.textContent = "";
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.render === "function") {
      mod.render(main);
    }

    App.updateFabState();
  };

  /**
   * 打开顶部“数据备份与恢复”弹窗，支持导出全部数据为 JSON 及从 JSON 导入恢复。
   * @returns {void}
   */
  function openDataBackupModal() {
    const body = document.createElement("div");
    body.className = "section-stack";

    const infoCard = document.createElement("div");
    infoCard.className = "card";
    const d = state.data;
    const rem = App.getShiftReminders();
    const totalReminders = rem.morning.length + rem.middle.length + rem.night.length;
    const routineItems = Array.isArray(d.routine.items) ? d.routine.items : [];
    const dailyCount = routineItems.filter(function (x) {
      return x && x.cycle === "daily";
    }).length;
    const weeklyCount = routineItems.filter(function (x) {
      return x && x.cycle === "weekly";
    }).length;
    const monthlyCount = routineItems.filter(function (x) {
      return x && x.cycle === "monthly";
    }).length;
    const summaryLines = [
      "事件跟踪：" + d.issues.length + " 条（快捷标签 " + state.quickTags.length + " 个）",
      "赔补偿记录：" + d.compensations.length + " 条（已记单价 " + d.priceMemory.length + " 项）",
      "建控区台账：施工 " +
        d.controlZone.projects.length +
        " / 村委 " +
        d.controlZone.villages.length +
        " / 重点区域 " +
        d.controlZone.focusAreas.length,
      "固定工作清单：" +
        routineItems.length +
        " 项（每日 " +
        dailyCount +
        " / 每周 " +
        weeklyCount +
        " / 每月 " +
        monthlyCount +
        "）",
      "协作联系人：" + d.contacts.length + " 位",
      "当班情况：" + (d.shiftLogs || []).length + " 条（班次提醒 " + totalReminders + " 条 · 常用车辆 " + App.getVehicles().length + " 台）",
      "通讯稿灵感：" + (d.newsIdeas || []).length + " 条"
    ];
    const p = document.createElement("p");
    p.className = "card-note";
    p.style.marginTop = "0";
    p.textContent = summaryLines.join("\n");
    infoCard.appendChild(p);
    body.appendChild(infoCard);

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn btn-primary btn-block";
    exportBtn.textContent = "导出全部数据为 JSON";
    exportBtn.addEventListener("click", function () {
      const payload = App.Storage.buildBackupPayload(
        state.data,
        state.quickTags,
        App.getShiftReminders(),
        App.getVehicles(),
        App.getWeekdayReminders()
      );
      const filename = "路政工作台备份-" + App.Utils.formatDateOnly(new Date()) + ".json";
      App.Utils.triggerBlobDownload(JSON.stringify(payload, null, 2), filename, "application/json;charset=utf-8");
      App.UI.showToast("已导出全部数据备份文件", "success");
    });

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-secondary btn-block";
    importBtn.textContent = "从 JSON 导入恢复";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent = "说明：JSON 备份仅导出纯文字数据（体积小、秒导出），建议定期备份至手机或电脑。";

    body.appendChild(exportBtn);
    body.appendChild(importBtn);
    body.appendChild(tip);

    // 常用车辆管理快捷入口卡片（与「当班情况」车辆设置共享数据）
    const vehCard = document.createElement("div");
    vehCard.className = "card";
    const vehTitle = document.createElement("h3");
    vehTitle.className = "card-title";
    vehTitle.style.marginBottom = "6px";
    vehTitle.textContent = "常用车辆管理（" + App.getVehicles().length + " 台）";
    vehCard.appendChild(vehTitle);

    function formatVehiclesSummaryText(list) {
      if (!list || list.length === 0) {
        return "暂未添加常用车辆，添加后可在「当班情况」下拉选择并自动带入上一班交班公里数。";
      }
      const repairCount = list.filter(function (v) {
        return v && v.status === "待维修";
      }).length;
      const names = list
        .map(function (v) {
          return v.status === "待维修" ? "[待维修]" + v.name : v.name;
        })
        .join("、");
      return "已维护：" + names + (repairCount > 0 ? "（其中待维修 " + repairCount + " 台）" : "");
    }

    const vehDesc = document.createElement("p");
    vehDesc.className = "text-muted";
    vehDesc.style.margin = "0 0 10px";
    vehDesc.textContent = formatVehiclesSummaryText(App.getVehicles());
    vehCard.appendChild(vehDesc);

    const openVehBtn = document.createElement("button");
    openVehBtn.type = "button";
    openVehBtn.className = "btn btn-secondary btn-block";
    openVehBtn.textContent = "管理常用车辆（新增 / 编辑 / 待维修）";
    openVehBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["shift-stats"] && App.Modules["shift-stats"].openVehicleManagerModal) {
        App.Modules["shift-stats"].openVehicleManagerModal(function () {
          const list = App.getVehicles();
          vehTitle.textContent = "常用车辆管理（" + list.length + " 台）";
          vehDesc.textContent = formatVehiclesSummaryText(list);
        });
      }
    });
    vehCard.appendChild(openVehBtn);
    body.appendChild(vehCard);

    // 本地图片存储空间估算与已闭环清理区
    const imgCard = document.createElement("div");
    imgCard.className = "card";
    const imgTitle = document.createElement("h3");
    imgTitle.className = "card-title";
    imgTitle.style.marginBottom = "6px";
    imgTitle.textContent = "本地图片存储（IndexedDB）";
    imgCard.appendChild(imgTitle);

    const imgStatsEl = document.createElement("p");
    imgStatsEl.className = "card-note";
    imgStatsEl.style.marginTop = "0";
    imgStatsEl.textContent = "正在统计本机图片占用空间...";
    imgCard.appendChild(imgStatsEl);

    const imgNotice = document.createElement("p");
    imgNotice.className = "text-muted";
    imgNotice.style.margin = "6px 0 10px";
    imgNotice.textContent =
      "提示：图片存储在当前设备 IndexedDB 中，清理浏览器数据或换手机前请先保存重要原图。";
    imgCard.appendChild(imgNotice);

    const cleanClosedBtn = document.createElement("button");
    cleanClosedBtn.type = "button";
    cleanClosedBtn.className = "btn btn-outline btn-block";
    cleanClosedBtn.textContent = "清空已闭环记录的图片";
    imgCard.appendChild(cleanClosedBtn);

    function refreshImageStorageStats() {
      if (!App.ImageStore) {
        imgStatsEl.textContent = "图片存储模块未加载。";
        return;
      }
      Promise.all([App.ImageStore.getImageStats(), App.ImageStore.getStorageEstimate()]).then(function (results) {
        const imgStat = results[0] || { count: 0, totalBytes: 0 };
        const est = results[1] || { usage: 0, quota: 0, persisted: false, supported: false };
        const lines = [
          "本机已存现场照片：" + imgStat.count + " 张（约 " + App.ImageStore.formatBytes(imgStat.totalBytes) + "）"
        ];
        if (est.supported) {
          lines.push(
            "浏览器存储占用估算：" +
              App.ImageStore.formatBytes(est.usage) +
              (est.quota > 0 ? " / 可用配额 " + App.ImageStore.formatBytes(est.quota) : "")
          );
          lines.push("持久化存储保护：" + (est.persisted ? "已开启" : "系统自动管理"));
        }
        imgStatsEl.textContent = lines.join("\n");
      });
    }

    cleanClosedBtn.addEventListener("click", function () {
      const closedIssues = (state.data.issues || []).filter(function (item) {
        return (
          item &&
          (item.status === "已闭环" || item.status === "已销号") &&
          Array.isArray(item.imageIds) &&
          item.imageIds.length > 0
        );
      });
      if (closedIssues.length === 0) {
        App.UI.showToast("当前没有需要清理的已闭环记录图片", "info");
        return;
      }
      const idsToDelete = [];
      closedIssues.forEach(function (item) {
        item.imageIds.forEach(function (id) {
          if (idsToDelete.indexOf(id) === -1) {
            idsToDelete.push(id);
          }
        });
      });

      App.UI.confirmDialog(
        "清空已闭环记录的图片",
        "将从本机删除 " +
          closedIssues.length +
          " 条已闭环事件关联的 " +
          idsToDelete.length +
          " 张现场照片（文字记录不受影响），是否继续？",
        { confirmText: "确认清理", danger: true }
      ).then(function (confirmed) {
        if (!confirmed) {
          return;
        }
        const delPromise = App.ImageStore ? App.ImageStore.deleteImages(idsToDelete) : Promise.resolve(0);
        delPromise.then(function () {
          closedIssues.forEach(function (item) {
            item.imageIds = [];
          });
          App.commitData();
          refreshImageStorageStats();
          App.UI.showToast("已清理 " + idsToDelete.length + " 张已闭环记录照片", "success");
        });
      });
    });

    refreshImageStorageStats();
    body.appendChild(imgCard);

    // 手机安装为桌面 App（PWA）指引区
    const pwaCard = document.createElement("div");
    pwaCard.className = "card";
    const pwaTitle = document.createElement("h3");
    pwaTitle.className = "card-title";
    pwaTitle.style.marginBottom = "6px";
    pwaTitle.textContent = "手机桌面安装（支持离线使用）";
    pwaCard.appendChild(pwaTitle);

    if (state.deferredInstallPrompt) {
      const installBtn = document.createElement("button");
      installBtn.type = "button";
      installBtn.className = "btn btn-primary btn-block";
      installBtn.style.marginBottom = "8px";
      installBtn.textContent = "一键安装到手机桌面";
      installBtn.addEventListener("click", function () {
        const promptEvent = state.deferredInstallPrompt;
        state.deferredInstallPrompt = null;
        promptEvent.prompt();
        promptEvent.userChoice.then(function () {
          close();
        });
      });
      pwaCard.appendChild(installBtn);
    }

    const pwaGuide = document.createElement("p");
    pwaGuide.className = "card-note";
    pwaGuide.style.marginTop = "0";
    pwaGuide.textContent =
      "• 苹果手机（Safari）：点击底部“分享”按钮 → 选择“添加到主屏幕”。\n" +
      "• 安卓手机（Chrome/Edge/系统浏览器）：点击右上角菜单 → 选择“添加到主屏幕”或“安装应用”。\n" +
      "• 离线生效前提：通过 HTTPS 网址或局域网 HTTP 首次打开后，页面与两份赔偿标准将自动缓存在本机。";
    pwaCard.appendChild(pwaGuide);

    const updateBtn = document.createElement("button");
    updateBtn.type = "button";
    updateBtn.className = "btn btn-outline btn-block";
    updateBtn.style.marginTop = "10px";
    updateBtn.textContent = "检查更新并刷新缓存";
    updateBtn.addEventListener("click", function () {
      forceCheckUpdate();
    });
    pwaCard.appendChild(updateBtn);
    body.appendChild(pwaCard);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "数据备份与恢复",
      bodyEl: body,
      footerEl: footer
    });

    importBtn.addEventListener("click", function () {
      const fileInput = document.getElementById("json-import-input");
      if (!fileInput) {
        return;
      }
      fileInput.value = "";
      fileInput.onchange = function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
          return;
        }
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const parsed = App.Storage.parseBackupPayload(String(reader.result || ""));
            App.UI.confirmDialog(
              "确认导入恢复",
              "导入将使用所选 JSON 文件覆盖当前全部本地数据，是否继续？",
              { confirmText: "确认覆盖恢复", danger: true }
            ).then(function (confirmed) {
              if (!confirmed) {
                return;
              }
              state.data = parsed.data;
              state.quickTags = parsed.quickTags;
              state.shiftReminders = parsed.shiftReminders;
              state.vehicles = parsed.vehicles || [];
              state.weekdayReminders = parsed.weekdayReminders || App.Storage.createEmptyWeekdayReminders();
              App.Storage.saveData(state.data);
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
              App.Storage.saveVehicles(state.vehicles);
              App.Storage.saveWeekdayReminders(state.weekdayReminders);
              updateUrgentBadge();
              App.renderCurrentTab();
              close();
              App.UI.showToast("已成功从 JSON 恢复全部数据", "success");
            });
          } catch (error) {
            console.error("[luzheng-import] 解析备份文件失败:", error);
            App.UI.showToast("导入失败：JSON 文件格式无效或已损坏", "error");
          }
        };
        reader.onerror = function () {
          App.UI.showToast("读取本地文件失败，请重试", "error");
        };
        reader.readAsText(file, "utf-8");
      };
      fileInput.click();
    });

    footer.addEventListener("click", close);
  }

  /**
   * 绑定全局导航、悬浮 + 按钮、备份入口及定时刷新器。
   * @returns {void}
   */
  function bindGlobalEvents() {
    const navTabs = document.querySelectorAll(".nav-tab");
    navTabs.forEach(function (btn) {
      btn.addEventListener("click", function () {
        App.navigateTo(btn.dataset.tab);
      });
    });

    const fab = document.getElementById("global-fab");
    if (fab) {
      fab.addEventListener("click", function () {
        const cfg = getActiveFabConfig();
        if (cfg && typeof cfg.action === "function") {
          cfg.action();
        }
      });
    }

    // 主内容区支持左右轻滑切换底部 Tab（避开横向筛选条、输入框与打开的弹窗，防止误触）
    const mainEl = document.getElementById("main-content");
    if (mainEl) {
      let touchStartX = 0;
      let touchStartY = 0;
      let swipeIgnored = false;

      mainEl.addEventListener(
        "touchstart",
        function (event) {
          if (!event.touches || event.touches.length !== 1) {
            swipeIgnored = true;
            return;
          }
          const modalRoot = document.getElementById("modal-root");
          if (modalRoot && modalRoot.children.length > 0) {
            swipeIgnored = true;
            return;
          }
          const target = event.target;
          if (
            target &&
            typeof target.closest === "function" &&
            target.closest(".chip-scroll-x, input, textarea, select")
          ) {
            swipeIgnored = true;
            return;
          }
          swipeIgnored = false;
          touchStartX = event.touches[0].clientX;
          touchStartY = event.touches[0].clientY;
        },
        { passive: true }
      );

      mainEl.addEventListener(
        "touchend",
        function (event) {
          if (swipeIgnored || !event.changedTouches || event.changedTouches.length !== 1) {
            return;
          }
          const dx = event.changedTouches[0].clientX - touchStartX;
          const dy = event.changedTouches[0].clientY - touchStartY;
          if (Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.8) {
            return;
          }
          const currentIdx = TAB_ORDER.indexOf(state.activeTab);
          if (currentIdx === -1) {
            return;
          }
          const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
          if (nextIdx >= 0 && nextIdx < TAB_ORDER.length) {
            App.navigateTo(TAB_ORDER[nextIdx]);
          }
        },
        { passive: true }
      );
    }

    const backupBtn = document.getElementById("data-backup-btn");
    if (backupBtn) {
      backupBtn.addEventListener("click", openDataBackupModal);
    }

    const alertClose = document.getElementById("global-alert-close");
    if (alertClose) {
      alertClose.addEventListener("click", App.UI.hideGlobalAlert);
    }

    // 多标签页打开时同步最新本地数据
    global.addEventListener("storage", function (event) {
      if (
        event.key === App.Storage.DATA_KEY ||
        event.key === App.Storage.QUICK_TAGS_KEY ||
        event.key === App.Storage.SHIFT_REMINDERS_KEY ||
        event.key === App.Storage.VEHICLES_KEY ||
        event.key === App.Storage.WEEKDAY_REMINDERS_KEY
      ) {
        state.data = App.Storage.loadData();
        state.quickTags = App.Storage.loadQuickTags();
        state.shiftReminders = App.Storage.loadShiftReminders();
        state.vehicles = App.Storage.loadVehicles();
        state.weekdayReminders = App.Storage.loadWeekdayReminders();
        updateUrgentBadge();
        App.renderCurrentTab();
      }
    });

    // 每分钟刷新一次逾期时长、角标及固定工作跨周期自动重置，弹窗打开时不打断用户输入
    global.setInterval(function () {
      updateUrgentBadge();
      const modalRoot = document.getElementById("modal-root");
      const hasOpenModal = modalRoot && modalRoot.children.length > 0;
      const routineMod = App.Modules && App.Modules.routine;
      let routineReset = [];
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        routineReset = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
      }
      if (!hasOpenModal && (state.activeTab === "issues" || (state.activeTab === "routine" && routineReset.length > 0))) {
        App.renderCurrentTab();
      }
    }, 60 * 1000);

    // 手机从后台切回前台时检查固定工作是否跨日/跨周/跨月
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") {
        return;
      }
      const routineMod = App.Modules && App.Modules.routine;
      if (routineMod && typeof routineMod.checkAndResetCycles === "function") {
        const resetCycles = routineMod.checkAndResetCycles({ silent: state.activeTab !== "routine" });
        const modalRoot = document.getElementById("modal-root");
        const hasOpenModal = modalRoot && modalRoot.children.length > 0;
        if (resetCycles.length > 0 && state.activeTab === "routine" && !hasOpenModal) {
          App.renderCurrentTab();
        }
      }
    });
  }

  /**
   * 手动检查 Service Worker 更新并清理旧缓存后重载，解决极端情况下手机卡旧版的问题。
   * @returns {void}
   */
  function forceCheckUpdate() {
    if (!("serviceWorker" in navigator)) {
      global.location.reload();
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      global.location.reload();
      return;
    }
    App.UI.showToast("正在检查最新版本...", "info");
    navigator.serviceWorker
      .getRegistration()
      .then(function (reg) {
        if (reg) {
          return reg.update();
        }
        return null;
      })
      .then(function () {
        if (global.caches && typeof global.caches.keys === "function") {
          return global.caches.keys().then(function (keys) {
            return Promise.all(
              keys.map(function (k) {
                return global.caches.delete(k);
              })
            );
          });
        }
        return null;
      })
      .then(function () {
        global.location.reload();
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] 手动刷新缓存失败:", error);
        App.UI.showToast("当前可能处于离线状态，暂无法拉取更新", "warning");
      });
  }

  /**
   * 在 http/https 环境下注册 Service Worker，实现手机端离线缓存与平滑自动更新。
   * 本地 file:// 直接双击打开时自动跳过，避免控制台报错。
   * @returns {void}
   */
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const protocol = global.location && global.location.protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      return;
    }

    let hasReloadedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hasReloadedForUpdate) {
        return;
      }
      hasReloadedForUpdate = true;
      App.UI.showToast("检测到新版本，正在自动更新...", "info");
      global.setTimeout(function () {
        global.location.reload();
      }, 400);
    });

    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then(function (registration) {
        // 手机从后台切回前台时主动检查一次是否有新版本发布
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            registration.update().catch(function () {});
          }
        });
      })
      .catch(function (error) {
        console.error("[luzheng-pwa] Service Worker 注册失败:", error);
      });
  }

  /**
   * 应用启动入口。
   * @returns {void}
   */
  function init() {
    App.Storage.setErrorListener(function (message) {
      App.UI.showGlobalAlert(message);
    });

    // 捕获安卓浏览器的 PWA 安装事件，供用户在“备份/恢复”中一键安装到桌面
    global.addEventListener("beforeinstallprompt", function (event) {
      event.preventDefault();
      state.deferredInstallPrompt = event;
    });

    state.data = App.Storage.loadData();
    state.quickTags = App.Storage.loadQuickTags();
    state.shiftReminders = App.Storage.loadShiftReminders();
    state.vehicles = App.Storage.loadVehicles();
    state.weekdayReminders = App.Storage.loadWeekdayReminders();

    // 启动时静默检查固定工作周期变化（跨日/跨自然周/跨自然月自动重置）
    if (App.Modules && App.Modules.routine && typeof App.Modules.routine.checkAndResetCycles === "function") {
      App.Modules.routine.checkAndResetCycles({ silent: true });
    }

    bindGlobalEvents();
    updateUrgentBadge();
    App.renderCurrentTab();
    // 主视图首次渲染完成后立即平滑隐藏内联启动等待页
    if (typeof global.hideAppSplash === "function") {
      global.hideAppSplash();
    }
    if (App.ImageStore && typeof App.ImageStore.requestPersistence === "function") {
      App.ImageStore.requestPersistence();
    }
    registerServiceWorker();
  }

  init();
})(window);
