(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  /** @type {Array<{backdrop: HTMLElement, onClose: Function | null}>} */
  const modalStack = [];

  /**
   * 顶部轻提示（Toast），用于操作成功、输入校验反馈或非阻塞暂存提示。
   * @param {string} message - 简体中文提示内容
   * @param {"info"|"success"|"warning"|"error"} [type="info"] - 提示类型
   * @param {{duration?: number, key?: string}} [options] - 可选持续毫秒数与防堆叠唯一键
   * @returns {void}
   */
  function showToast(message, type, options) {
    const root = document.getElementById("toast-root");
    if (!root) {
      return;
    }
    const opts = options || {};
    const duration = typeof opts.duration === "number" && opts.duration > 0 ? opts.duration : 2600;
    const key = typeof opts.key === "string" && opts.key ? opts.key : "";

    if (key) {
      const existing = root.querySelector('[data-toast-key="' + key + '"]');
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
    }

    const item = document.createElement("div");
    item.className = "toast-item" + (type ? " is-" + type : "");
    if (key) {
      item.setAttribute("data-toast-key", key);
    }
    item.textContent = message;
    root.appendChild(item);

    global.setTimeout(function () {
      if (item.parentNode) {
        item.parentNode.removeChild(item);
      }
    }, duration);
  }

  /**
   * 显示全局存储异常横幅。
   * @param {string} message - 错误提示文案
   * @returns {void}
   */
  function showGlobalAlert(message) {
    const banner = document.getElementById("global-alert");
    const text = document.getElementById("global-alert-text");
    if (!banner || !text) {
      return;
    }
    text.textContent = message;
    banner.hidden = false;
  }

  /**
   * 隐藏全局存储异常横幅。
   * @returns {void}
   */
  function hideGlobalAlert() {
    const banner = document.getElementById("global-alert");
    if (banner) {
      banner.hidden = true;
    }
  }

  /**
   * 打开模态弹窗并压入弹窗栈（支持弹窗内再弹子弹窗，如问题录入内管理快捷标签）。
   * @param {{title: string, bodyEl: HTMLElement, footerEl?: HTMLElement, onClose?: Function}} options - 弹窗配置
   * @returns {Function} 关闭当前弹窗的函数
   */
  function openModal(options) {
    const root = document.getElementById("modal-root");
    if (!root) {
      return function () {};
    }

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop" + (options.fullscreen ? " is-fullscreen" : "") +
      (options.bottomSheet ? " is-vms-sheet" : "");

    const panel = document.createElement("div");
    panel.className = "modal-panel" + (options.fullscreen ? " is-fullscreen" : "");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");

    const header = document.createElement("div");
    header.className = "modal-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "modal-title-group";

    const titleEl = document.createElement("h2");
    titleEl.className = "modal-title";
    titleEl.textContent = options.title || "";
    titleGroup.appendChild(titleEl);

    if (options.subtitle !== undefined && options.subtitle !== null) {
      const subEl = document.createElement("div");
      subEl.className = "modal-subtitle";
      subEl.textContent = options.subtitle;
      titleGroup.appendChild(subEl);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-close-btn";
    closeBtn.setAttribute("aria-label", "关闭弹窗");
    closeBtn.textContent = "×";

    header.appendChild(titleGroup);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    const body = document.createElement("div");
    body.className = "modal-body";
    if (options.bodyEl) {
      body.appendChild(options.bodyEl);
    }
    panel.appendChild(body);

    if (options.footerEl) {
      const footer = document.createElement("div");
      footer.className = "modal-footer";
      footer.appendChild(options.footerEl);
      panel.appendChild(footer);
    }

    backdrop.appendChild(panel);
    root.appendChild(backdrop);

    const entry = {
      backdrop: backdrop,
      onClose: typeof options.onClose === "function" ? options.onClose : null
    };
    modalStack.push(entry);
    document.body.style.overflow = "hidden";

    function closeThis() {
      const idx = modalStack.indexOf(entry);
      if (idx === -1) {
        return;
      }
      modalStack.splice(idx, 1);
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      if (modalStack.length === 0) {
        document.body.style.overflow = "";
      }
      if (entry.onClose) {
        entry.onClose();
      }
    }

    closeBtn.addEventListener("click", closeThis);
    if (options.closeOnBackdrop !== false) {
      backdrop.addEventListener("click", function (event) {
        if (event.target === backdrop) {
          closeThis();
        }
      });
    }

    return closeThis;
  }

  /**
   * 弹出自定义移动端友好的二次确认框，替代原生 confirm。
   * @param {string} title - 确认标题
   * @param {string} message - 确认说明文案
   * @param {{confirmText?: string, danger?: boolean}} [options] - 按钮样式配置
   * @returns {Promise<boolean>} 用户点击确认返回 true，取消返回 false
   */
  function confirmDialog(title, message, options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let settled = false;
      const body = document.createElement("p");
      body.style.margin = "0";
      body.style.color = "var(--text-sub)";
      body.textContent = message;

      const footer = document.createDocumentFragment();
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-outline";
      cancelBtn.textContent = "取消";

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "btn " + (opts.danger ? "btn-danger" : "btn-primary");
      confirmBtn.textContent = opts.confirmText || "确认";

      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);

      const close = openModal({
        title: title,
        bodyEl: body,
        footerEl: footer,
        onClose: function () {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });
      if (modalStack.length > 0 && modalStack[modalStack.length - 1].backdrop) {
        modalStack[modalStack.length - 1].backdrop.style.zIndex = "1300";
      }

      cancelBtn.addEventListener("click", function () {
        if (!settled) {
          settled = true;
          resolve(false);
        }
        close();
      });

      confirmBtn.addEventListener("click", function () {
        if (!settled) {
          settled = true;
          resolve(true);
        }
        close();
      });
    });
  }

  /**
   * 创建统一的中文空状态引导卡片。
   * @param {string} title - 空状态主文案
   * @param {string} hint - 引导操作说明
   * @param {string} [actionText] - 可选行动按钮文案
   * @param {Function} [onAction] - 可选按钮点击回调
   * @returns {HTMLDivElement} 空状态节点
   */
  function createEmptyState(title, hint, actionText, onAction) {
    const box = document.createElement("div");
    box.className = "empty-state";

    const h = document.createElement("p");
    h.className = "empty-state-title";
    h.textContent = title;
    box.appendChild(h);

    if (hint) {
      const p = document.createElement("p");
      p.className = "empty-state-hint";
      p.textContent = hint;
      box.appendChild(p);
    }

    if (actionText && typeof onAction === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary";
      btn.textContent = actionText;
      btn.addEventListener("click", onAction);
      box.appendChild(btn);
    }

    return box;
  }

  /**
   * 快捷创建带标签的表单输入项容器。
   * @param {string} labelText - 字段中文名
   * @param {HTMLElement} controlEl - 输入/选择控件
   * @param {{required?: boolean, rightEl?: HTMLElement}} [opts] - 可选必填标识与右侧附加元素
   * @returns {HTMLDivElement} 表单项节点
   */
  function createFormGroup(labelText, controlEl, opts) {
    const options = opts || {};
    const group = document.createElement("div");
    group.className = "form-group";

    const labelRow = document.createElement("div");
    labelRow.className = "form-label-row";

    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = labelText;
    if (controlEl.id) {
      label.setAttribute("for", controlEl.id);
    }
    if (options.required) {
      const req = document.createElement("span");
      req.className = "form-required";
      req.textContent = "*";
      label.appendChild(req);
    }
    labelRow.appendChild(label);

    if (options.rightEl) {
      labelRow.appendChild(options.rightEl);
    }

    group.appendChild(labelRow);
    group.appendChild(controlEl);
    return group;
  }

  /**
   * 快捷创建状态徽章元素。
   * @param {string} text - 徽章文案
   * @param {"primary"|"danger"|"warning"|"success"|"neutral"} [tone="neutral"] - 颜色语义
   * @returns {HTMLSpanElement} 徽章节点
   */
  function createBadge(text, tone) {
    const span = document.createElement("span");
    span.className = "badge badge-" + (tone || "neutral");
    span.textContent = text;
    return span;
  }

  /**
   * 打开全屏图片灯箱预览（支持多图切换、关闭及可选删除单张图片）。
   * @param {{imageIds: string[], startIndex?: number, onDelete?: (id: string, index: number) => void}} options - 灯箱配置
   * @returns {Function} 关闭灯箱的函数
   */
  function openImageLightbox() {
    return function () {};
  }

  function createImageStrip() {
    return null;
  }

  function createImagePicker() {
    const container = document.createElement("div");
    container.style.display = "none";
    return {
      element: container,
      getImageIds: function () { return []; },
      commitDeletions: function () { return Promise.resolve(0); },
      discardNewUploads: function () { return Promise.resolve(0); },
      isUploading: function () { return false; }
    };
  }

  // 支持 ESC 键关闭最顶层弹窗
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && modalStack.length > 0) {
      const top = modalStack[modalStack.length - 1];
      const closeBtn = top.backdrop.querySelector(".modal-close-btn");
      if (closeBtn) {
        closeBtn.click();
      }
    }
  });

  /**
   * 极轻量 DOM 构造辅助函数：消除重复的 createElement / className / addEventListener 样板代码。
   * @param {string} tag - 标签名（如 "div"、"button"、"span"）
   * @param {object | null} [props] - 属性、样式、dataset 或 on* 事件回调
   * @param {...*} children - 子节点（文本、数字、DOM 节点或数组，自动忽略 null/undefined/false）
   * @returns {HTMLElement} 构造好的元素
   */
  function el(tag, props) {
    const node = document.createElement(tag);
    if (props && typeof props === "object") {
      Object.keys(props).forEach(function (key) {
        const val = props[key];
        if (val === undefined || val === null) {
          return;
        }
        if (key === "className") {
          node.className = String(val);
        } else if (key === "text" || key === "textContent") {
          node.textContent = String(val);
        } else if (key === "style") {
          if (typeof val === "string") {
            node.setAttribute("style", val);
          } else if (typeof val === "object") {
            Object.assign(node.style, val);
          }
        } else if (key === "dataset" && typeof val === "object") {
          Object.keys(val).forEach(function (dk) {
            if (val[dk] !== undefined && val[dk] !== null) {
              node.dataset[dk] = String(val[dk]);
            }
          });
        } else if (key.indexOf("on") === 0 && typeof val === "function") {
          node.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (key === "hidden" || key === "disabled" || key === "checked" || key === "selected") {
          node[key] = Boolean(val);
        } else if (key === "value" || key === "htmlFor") {
          node[key] = val;
        } else {
          node.setAttribute(key, String(val));
        }
      });
    }
    function appendChildItem(child) {
      if (child === null || child === undefined || child === false) {
        return;
      }
      if (Array.isArray(child)) {
        child.forEach(appendChildItem);
      } else if (typeof child === "string" || typeof child === "number") {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    for (let i = 2; i < arguments.length; i += 1) {
      appendChildItem(arguments[i]);
    }
    return node;
  }

  App.UI = {
    el: el,
    showToast: showToast,
    showGlobalAlert: showGlobalAlert,
    hideGlobalAlert: hideGlobalAlert,
    openModal: openModal,
    confirmDialog: confirmDialog,
    createEmptyState: createEmptyState,
    createFormGroup: createFormGroup,
    createBadge: createBadge,
    openImageLightbox: openImageLightbox,
    createImageStrip: createImageStrip,
    createImagePicker: createImagePicker
  };
})(window);
