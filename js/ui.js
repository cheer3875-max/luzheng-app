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
    backdrop.className = "modal-backdrop";

    const panel = document.createElement("div");
    panel.className = "modal-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");

    const header = document.createElement("div");
    header.className = "modal-header";

    const titleEl = document.createElement("h2");
    titleEl.className = "modal-title";
    titleEl.textContent = options.title || "";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "modal-close-btn";
    closeBtn.setAttribute("aria-label", "关闭弹窗");
    closeBtn.textContent = "×";

    header.appendChild(titleEl);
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
  function openImageLightbox(options) {
    const opts = options || {};
    const ids = Array.isArray(opts.imageIds) ? opts.imageIds.slice() : [];
    if (ids.length === 0) {
      return function () {};
    }
    let currentIndex = Math.max(0, Math.min(Number(opts.startIndex) || 0, ids.length - 1));

    const root = document.getElementById("modal-root") || document.body;
    const overlay = document.createElement("div");
    overlay.className = "lightbox-backdrop";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "图片大图预览");

    const topBar = document.createElement("div");
    topBar.className = "lightbox-topbar";

    const counterEl = document.createElement("span");
    counterEl.className = "lightbox-counter";

    const topActions = document.createElement("div");
    topActions.className = "lightbox-top-actions";

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "lightbox-btn is-danger";
    deleteBtn.textContent = "删除照片";
    if (typeof opts.onDelete !== "function") {
      deleteBtn.hidden = true;
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lightbox-btn modal-close-btn";
    closeBtn.setAttribute("aria-label", "关闭预览");
    closeBtn.textContent = "关闭";

    topActions.appendChild(deleteBtn);
    topActions.appendChild(closeBtn);
    topBar.appendChild(counterEl);
    topBar.appendChild(topActions);

    const stage = document.createElement("div");
    stage.className = "lightbox-stage";

    const imgEl = document.createElement("img");
    imgEl.className = "lightbox-img";
    imgEl.alt = "现场照片预览";

    const statusEl = document.createElement("div");
    statusEl.className = "lightbox-status";
    statusEl.textContent = "正在加载图片...";

    stage.appendChild(statusEl);
    stage.appendChild(imgEl);

    const navBar = document.createElement("div");
    navBar.className = "lightbox-navbar";

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "lightbox-btn";
    prevBtn.textContent = "‹ 上一张";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "lightbox-btn";
    nextBtn.textContent = "下一张 ›";

    navBar.appendChild(prevBtn);
    navBar.appendChild(nextBtn);

    overlay.appendChild(topBar);
    overlay.appendChild(stage);
    overlay.appendChild(navBar);
    root.appendChild(overlay);
    overlay.style.pointerEvents = "auto";

    const entry = { backdrop: overlay, onClose: null };
    modalStack.push(entry);
    document.body.style.overflow = "hidden";

    let closed = false;
    function closeLightbox() {
      if (closed) {
        return;
      }
      closed = true;
      const idx = modalStack.indexOf(entry);
      if (idx !== -1) {
        modalStack.splice(idx, 1);
      }
      if (overlay.parentNode) {
        overlay.parentNode.removeChild(overlay);
      }
      if (modalStack.length === 0) {
        document.body.style.overflow = "";
      }
    }

    function renderCurrent() {
      if (ids.length === 0) {
        closeLightbox();
        return;
      }
      if (currentIndex >= ids.length) {
        currentIndex = ids.length - 1;
      }
      counterEl.textContent = currentIndex + 1 + " / " + ids.length;
      navBar.hidden = ids.length <= 1;
      prevBtn.disabled = currentIndex === 0;
      nextBtn.disabled = currentIndex === ids.length - 1;

      const targetId = ids[currentIndex];
      imgEl.hidden = true;
      statusEl.hidden = false;
      statusEl.textContent = "正在加载图片...";

      if (!App.ImageStore) {
        statusEl.textContent = "图片存储模块未加载";
        return;
      }
      App.ImageStore.getImageUrl(targetId).then(function (url) {
        if (closed || ids[currentIndex] !== targetId) {
          return;
        }
        if (!url) {
          statusEl.textContent = "该图片未在本机找到（可能已被清理或来自其他设备的文字备份）";
          return;
        }
        imgEl.src = url;
        imgEl.hidden = false;
        statusEl.hidden = true;
      });
    }

    prevBtn.addEventListener("click", function () {
      if (currentIndex > 0) {
        currentIndex -= 1;
        renderCurrent();
      }
    });

    nextBtn.addEventListener("click", function () {
      if (currentIndex < ids.length - 1) {
        currentIndex += 1;
        renderCurrent();
      }
    });

    deleteBtn.addEventListener("click", function () {
      if (typeof opts.onDelete !== "function" || ids.length === 0) {
        return;
      }
      const targetId = ids[currentIndex];
      const targetIdx = currentIndex;
      confirmDialog("删除照片", "确定要删除这张现场照片吗？", {
        confirmText: "删除",
        danger: true
      }).then(function (ok) {
        if (!ok || closed) {
          return;
        }
        ids.splice(targetIdx, 1);
        opts.onDelete(targetId, targetIdx);
        renderCurrent();
      });
    });

    closeBtn.addEventListener("click", closeLightbox);
    stage.addEventListener("click", function (event) {
      if (event.target === stage) {
        closeLightbox();
      }
    });

    // 支持移动端左右滑动切换照片
    let touchStartX = 0;
    let touchStartY = 0;
    stage.addEventListener("touchstart", function (event) {
      if (!event.touches || event.touches.length !== 1) return;
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener("touchend", function (event) {
      if (!event.changedTouches || event.changedTouches.length !== 1) return;
      const dx = event.changedTouches[0].clientX - touchStartX;
      const dy = event.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0 && currentIndex < ids.length - 1) {
          currentIndex += 1;
          renderCurrent();
        } else if (dx > 0 && currentIndex > 0) {
          currentIndex -= 1;
          renderCurrent();
        }
      }
    }, { passive: true });

    renderCurrent();
    return closeLightbox;
  }

  /**
   * 为列表卡片创建紧凑的图片缩略图展示条（显示张数，点击任意缩略图可全屏预览/删除）。
   * @param {{imageIds?: string[], onDeleteImage?: (id: string) => void}} options - 展示配置
   * @returns {HTMLDivElement | null} 无图片时返回 null
   */
  function createImageStrip(options) {
    const opts = options || {};
    const ids = App.ImageStore ? App.ImageStore.normalizeImageIds(opts.imageIds) : [];
    if (ids.length === 0) {
      return null;
    }

    const wrap = document.createElement("div");
    wrap.className = "photo-card-strip";

    const badge = document.createElement("span");
    badge.className = "photo-count-pill";
    badge.textContent = "现场照片 · " + ids.length + " 张";
    wrap.appendChild(badge);

    const grid = document.createElement("div");
    grid.className = "photo-strip-row";

    ids.forEach(function (id, idx) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "photo-card-thumb";
      btn.setAttribute("aria-label", "查看第 " + (idx + 1) + " 张照片");

      const placeholder = document.createElement("span");
      placeholder.className = "photo-thumb-fallback";
      placeholder.textContent = "加载中";
      btn.appendChild(placeholder);

      if (App.ImageStore) {
        App.ImageStore.getImageUrl(id).then(function (url) {
          btn.textContent = "";
          if (!url) {
            const miss = document.createElement("span");
            miss.className = "photo-thumb-fallback";
            miss.textContent = "未在本机";
            btn.appendChild(miss);
            return;
          }
          const img = document.createElement("img");
          img.src = url;
          img.alt = "现场照片缩略图";
          img.loading = "lazy";
          btn.appendChild(img);
        });
      }

      btn.addEventListener("click", function () {
        openImageLightbox({
          imageIds: ids,
          startIndex: idx,
          onDelete: typeof opts.onDeleteImage === "function"
            ? function (deletedId) {
                opts.onDeleteImage(deletedId);
              }
            : null
        });
      });

      grid.appendChild(btn);
    });

    wrap.appendChild(grid);
    return wrap;
  }

  /**
   * 创建表单内可复用的多图选择与管理组件（自动压缩并暂存至 IndexedDB；支持保存提交或取消回滚）。
   * @param {{initialIds?: string[], maxCount?: number, label?: string}} [options] - 选择器配置
   * @returns {{element: HTMLDivElement, getImageIds: () => string[], commitDeletions: () => Promise<number>, discardNewUploads: () => Promise<number>, isUploading: () => boolean}} 组件控制器
   */
  function createImagePicker(options) {
    const opts = options || {};
    const maxCount =
      typeof opts.maxCount === "number" && opts.maxCount > 0
        ? opts.maxCount
        : App.ImageStore
        ? App.ImageStore.MAX_IMAGES_PER_RECORD
        : 6;
    const initialIds = App.ImageStore ? App.ImageStore.normalizeImageIds(opts.initialIds) : [];

    let workingIds = initialIds.slice();
    const addedIds = [];
    const removedInitialIds = [];
    let uploading = false;

    const container = document.createElement("div");
    container.className = "photo-picker";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/*";
    fileInput.multiple = true;
    fileInput.hidden = true;

    const toolbar = document.createElement("div");
    toolbar.className = "photo-picker-bar";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-sm btn-secondary";

    const hintEl = document.createElement("span");
    hintEl.className = "text-muted";
    hintEl.textContent = "自动压缩至长边≤1280px，仅存本机";

    toolbar.appendChild(addBtn);
    toolbar.appendChild(hintEl);

    const grid = document.createElement("div");
    grid.className = "photo-thumb-grid";

    container.appendChild(fileInput);
    container.appendChild(toolbar);
    container.appendChild(grid);

    function removeIdFromPicker(id) {
      const idx = workingIds.indexOf(id);
      if (idx === -1) {
        return;
      }
      workingIds.splice(idx, 1);
      const addedIdx = addedIds.indexOf(id);
      if (addedIdx !== -1) {
        // 本次刚上传的图直接从 IndexedDB 删除
        addedIds.splice(addedIdx, 1);
        if (App.ImageStore) {
          App.ImageStore.deleteImage(id);
        }
      } else if (removedInitialIds.indexOf(id) === -1) {
        // 原记录已有的图暂记待删，等用户点保存后再真正从 IndexedDB 删除
        removedInitialIds.push(id);
      }
      renderGrid();
    }

    function renderGrid() {
      addBtn.disabled = uploading || workingIds.length >= maxCount;
      addBtn.textContent = uploading
        ? "正在压缩保存..."
        : "+ 拍照 / 选图（" + workingIds.length + "/" + maxCount + "）";

      grid.textContent = "";
      if (workingIds.length === 0) {
        return;
      }

      workingIds.forEach(function (id, idx) {
        const cell = document.createElement("div");
        cell.className = "photo-thumb-item";

        const previewBtn = document.createElement("button");
        previewBtn.type = "button";
        previewBtn.className = "photo-thumb-preview";
        previewBtn.setAttribute("aria-label", "预览第 " + (idx + 1) + " 张照片");

        const fallback = document.createElement("span");
        fallback.className = "photo-thumb-fallback";
        fallback.textContent = "加载中";
        previewBtn.appendChild(fallback);

        if (App.ImageStore) {
          App.ImageStore.getImageUrl(id).then(function (url) {
            previewBtn.textContent = "";
            if (!url) {
              const miss = document.createElement("span");
              miss.className = "photo-thumb-fallback";
              miss.textContent = "未在本机";
              previewBtn.appendChild(miss);
              return;
            }
            const img = document.createElement("img");
            img.src = url;
            img.alt = "已选照片缩略图";
            previewBtn.appendChild(img);
          });
        }

        previewBtn.addEventListener("click", function () {
          openImageLightbox({
            imageIds: workingIds,
            startIndex: idx,
            onDelete: function (deletedId) {
              removeIdFromPicker(deletedId);
            }
          });
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "photo-thumb-del";
        delBtn.setAttribute("aria-label", "移除这张照片");
        delBtn.textContent = "×";
        delBtn.addEventListener("click", function () {
          removeIdFromPicker(id);
        });

        cell.appendChild(previewBtn);
        cell.appendChild(delBtn);
        grid.appendChild(cell);
      });
    }

    addBtn.addEventListener("click", function () {
      if (uploading) {
        return;
      }
      if (!App.ImageStore || !App.ImageStore.isSupported()) {
        showToast("当前浏览器不支持本地图片存储", "error");
        return;
      }
      if (workingIds.length >= maxCount) {
        showToast("每条记录最多上传 " + maxCount + " 张照片", "warning");
        return;
      }
      fileInput.value = "";
      fileInput.click();
    });

    fileInput.addEventListener("change", function () {
      const files = Array.prototype.slice.call(fileInput.files || []);
      if (files.length === 0) {
        return;
      }
      const remaining = maxCount - workingIds.length;
      if (remaining <= 0) {
        showToast("已达到单条记录 " + maxCount + " 张上限", "warning");
        return;
      }
      const selected = files.slice(0, remaining);
      if (files.length > remaining) {
        showToast("超出上限，本次仅处理前 " + remaining + " 张照片", "warning");
      }

      uploading = true;
      renderGrid();

      let successCount = 0;
      let failCount = 0;

      // 逐张压缩写入，避免低端手机同时解码多张大图导致内存峰值过高
      selected
        .reduce(function (chain, file) {
          return chain.then(function () {
            if (file.type && file.type.indexOf("image/") !== 0) {
              failCount += 1;
              return;
            }
            return App.ImageStore.compressAndSave(file)
              .then(function (newId) {
                workingIds.push(newId);
                addedIds.push(newId);
                successCount += 1;
              })
              .catch(function (err) {
                console.error("[luzheng-photo] 压缩或保存照片失败:", err);
                failCount += 1;
              });
          });
        }, Promise.resolve())
        .then(function () {
          uploading = false;
          renderGrid();
          if (successCount > 0 && failCount === 0) {
            showToast("已压缩并添加 " + successCount + " 张照片", "success");
          } else if (successCount > 0 && failCount > 0) {
            showToast("已添加 " + successCount + " 张，另有 " + failCount + " 张处理失败", "warning");
          } else if (failCount > 0) {
            showToast("照片处理失败，请重试或换一张图片", "error");
          }
        });
    });

    renderGrid();

    const groupEl = opts.label ? createFormGroup(opts.label, container) : container;

    return {
      element: groupEl,
      getImageIds: function () {
        return workingIds.slice();
      },
      commitDeletions: function () {
        const toDelete = removedInitialIds.splice(0, removedInitialIds.length);
        addedIds.length = 0;
        return App.ImageStore ? App.ImageStore.deleteImages(toDelete) : Promise.resolve(0);
      },
      discardNewUploads: function () {
        const toDelete = addedIds.splice(0, addedIds.length);
        removedInitialIds.length = 0;
        return App.ImageStore ? App.ImageStore.deleteImages(toDelete) : Promise.resolve(0);
      },
      isUploading: function () {
        return uploading;
      }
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
