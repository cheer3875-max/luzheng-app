(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const TAB_SUBTITLES = {
    issues: "问题跟踪 · 逾期强提醒",
    "shift-stats": "上班统计 · 班次交接与赔补偿计算",
    "control-zone": "建筑控制区 · 巡查管控台账",
    routine: "固定工作 · 月度模板清单",
    contacts: "辖区协作单位 · 一键拨号"
  };

  let state = {
    activeTab: "issues",
    data: null,
    quickTags: [],
    shiftReminders: null,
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
   * 刷新底部“问题跟踪”Tab 上的预警角标数量（逾期 + 24小时内到期）。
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
      } else {
        btn.removeAttribute("aria-current");
      }
    });

    main.textContent = "";
    const mod = App.Modules && App.Modules[state.activeTab];
    if (mod && typeof mod.render === "function") {
      mod.render(main);
    }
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
    const summaryLines = [
      "问题跟踪：" + d.issues.length + " 条（快捷标签 " + state.quickTags.length + " 个）",
      "赔补偿记录：" + d.compensations.length + " 条（已记单价 " + d.priceMemory.length + " 项）",
      "建控区台账：施工 " +
        d.controlZone.projects.length +
        " / 村委 " +
        d.controlZone.villages.length +
        " / 重点区域 " +
        d.controlZone.focusAreas.length,
      "固定工作模板：" + d.routine.templates.length + " 项",
      "协作联系人：" + d.contacts.length + " 位",
      "上班统计：" + (d.shiftLogs || []).length + " 条（班次提醒 " + totalReminders + " 条）"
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
      const payload = App.Storage.buildBackupPayload(state.data, state.quickTags, App.getShiftReminders());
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
    tip.textContent = "说明：所有数据均保存在本机浏览器 localStorage 中，建议定期导出 JSON 文件备份至手机或电脑。";

    body.appendChild(exportBtn);
    body.appendChild(importBtn);
    body.appendChild(tip);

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
              App.Storage.saveData(state.data);
              App.Storage.saveQuickTags(state.quickTags);
              App.Storage.saveShiftReminders(state.shiftReminders);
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
        if (App.Modules && App.Modules.issues) {
          App.Modules.issues.openIssueModal(null);
        }
      });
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
        event.key === App.Storage.SHIFT_REMINDERS_KEY
      ) {
        state.data = App.Storage.loadData();
        state.quickTags = App.Storage.loadQuickTags();
        state.shiftReminders = App.Storage.loadShiftReminders();
        updateUrgentBadge();
        App.renderCurrentTab();
      }
    });

    // 每分钟刷新一次逾期时长与角标，弹窗打开时不打断用户输入
    global.setInterval(function () {
      updateUrgentBadge();
      const modalRoot = document.getElementById("modal-root");
      const hasOpenModal = modalRoot && modalRoot.children.length > 0;
      if (state.activeTab === "issues" && !hasOpenModal) {
        App.renderCurrentTab();
      }
    }, 60 * 1000);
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

    bindGlobalEvents();
    updateUrgentBadge();
    App.renderCurrentTab();
    registerServiceWorker();
  }

  init();
})(window);
