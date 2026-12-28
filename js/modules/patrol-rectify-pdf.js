/**
 * 施工整改通知书 PDF 扫描合成、导入、预览与下载模块。
 * 拆出自 patrol-checks.js，保持全部 API 100% 向后兼容。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const expandedArchiveSiteIds = new Set();
  function shortNow(d) {
    const dt = d instanceof Date ? d : new Date();
    return String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0") + " " + String(dt.getHours()).padStart(2, "0") + ":" + String(dt.getMinutes()).padStart(2, "0");
  }

  /**
   * 规范化单个施工点关联的整改通知书 PDF 元数据列表。
   * @param {object} site - 施工点对象
   * @returns {Array<object>} 规范化后的归档列表
   */
  function getSiteRectifyPdfs(site) {
    if (!site || !Array.isArray(site.rectifyPdfs)) {
      return [];
    }
    return site.rectifyPdfs.filter(function (x) {
      return x && typeof x === "object" && x.fileId;
    });
  }

  /**
   * 直接导入已经扫描好的整改通知书 PDF 文件并归档到当前施工点（存入 IndexedDB）。
   * @param {object} site - 施工点对象
   * @param {Function} [onDone] - 导入成功后的回调
   * @returns {void}
   */
  function triggerImportExistingRectifyPdf(site, onDone) {
    if (!App.FileStore) {
      App.UI.showToast("本地文件存储模块未加载", "error");
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.multiple = true;
    input.hidden = true;
    document.body.appendChild(input);

    input.addEventListener("change", function () {
      const files = Array.prototype.slice.call(input.files || []);
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
      if (files.length === 0) return;

      const validPdfs = files.filter(function (f) {
        return App.FileStore.isPdfFile ? App.FileStore.isPdfFile(f) : /\.pdf$/i.test(f.name);
      });
      if (validPdfs.length === 0) {
        App.UI.showToast("请选择 PDF 格式的整改通知书文件", "warning");
        return;
      }

      let okCount = 0;
      let failCount = 0;
      validPdfs
        .reduce(function (chain, file) {
          return chain.then(function () {
            return App.FileStore.saveFile(file)
              .then(function (savedMeta) {
                if (!Array.isArray(site.rectifyPdfs)) {
                  site.rectifyPdfs = [];
                }
                site.rectifyPdfs.unshift({
                  id: App.Utils.generateId("rpdf"),
                  fileId: savedMeta.id,
                  fileName: savedMeta.name || file.name || "整改通知书.pdf",
                  siteId: site.id,
                  stake: site.stake || "",
                  contractor: site.contractor || "",
                  pageCount: 0,
                  imported: true,
                  size: savedMeta.size,
                  createdAt: shortNow()
                });
                okCount += 1;
              })
              .catch(function (err) {
                console.error("[luzheng-scan] 导入整改通知书 PDF 失败:", err);
                failCount += 1;
              });
          });
        }, Promise.resolve())
        .then(function () {
          if (okCount > 0) {
            site.updatedAt = Date.now();
            expandedArchiveSiteIds.add(site.id);
            App.commitData();
            App.UI.showToast(
              "已导入 " + okCount + " 份整改通知书 PDF" + (failCount > 0 ? "（另有 " + failCount + " 份失败）" : ""),
              failCount > 0 ? "warning" : "success"
            );
            if (typeof onDone === "function") onDone();
          } else {
            App.UI.showToast("导入 PDF 失败，请检查文件大小（≤50MB）", "error");
          }
        });
    });

    input.click();
  }

  /**
   * 预览或下载已归档的整改通知书 PDF（新窗口打开，若被拦截则自动触发下载）。
   * @param {object} pdfMeta - 归档元数据
   * @returns {void}
   */
  function previewOrDownloadRectifyPdf(pdfMeta) {
    if (!pdfMeta || !pdfMeta.fileId || !App.FileStore) {
      App.UI.showToast("未找到本地 PDF 文件", "warning");
      return;
    }
    App.FileStore.getFileObjectUrl(pdfMeta.fileId).then(function (res) {
      if (!res || !res.url) {
        App.UI.showToast("本机离线库中未找到该 PDF（可能已清理或来自其他设备的文字备份）", "warning");
        return;
      }
      const win = global.open(res.url, "_blank");
      if (!win) {
        App.FileStore.downloadFile(pdfMeta.fileId, pdfMeta.fileName || "整改通知书.pdf");
        App.UI.showToast("已触发 PDF 下载保存", "success");
      }
    });
  }

  /**
   * 打开「扫描整改通知书 (PDF) 归档」弹窗：
   * 支持后置摄像头连拍 / 相册多选（1~10页）、删页、排序、旋转90°、文档增强滤镜与合成 A4 PDF。
   * @param {object} site - 关联的施工检查点
   * @returns {void}
   */
  function openScanRectifyPdfModal(site) {
    if (!App.PdfScanner || !App.FileStore) {
      App.UI.showToast("扫描模块未加载，请刷新页面重试", "error");
      return;
    }
    const maxPages = App.PdfScanner.MAX_PAGES || 10;
    /** @type {Array<{id: string, file: File, previewUrl: string, rotation: number}>} */
    const pages = [];
    let enhanceEnabled = false;
    let generating = false;

    const body = document.createElement("div");
    body.className = "section-stack";

    // 1. 采集按钮栏（后置摄像头连拍 + 相册多选）
    const cameraInput = document.createElement("input");
    cameraInput.type = "file";
    cameraInput.accept = "image/*";
    cameraInput.setAttribute("capture", "environment");
    cameraInput.multiple = true;
    cameraInput.hidden = true;

    const albumInput = document.createElement("input");
    albumInput.type = "file";
    albumInput.accept = "image/*";
    albumInput.multiple = true;
    albumInput.hidden = true;

    const captureRow = document.createElement("div");
    captureRow.className = "form-row-2";

    const cameraBtn = document.createElement("button");
    cameraBtn.type = "button";
    cameraBtn.className = "btn btn-sm btn-primary btn-block";
    cameraBtn.textContent = "拍照连拍（后置）";
    cameraBtn.addEventListener("click", function () {
      cameraInput.value = "";
      cameraInput.click();
    });

    const albumBtn = document.createElement("button");
    albumBtn.type = "button";
    albumBtn.className = "btn btn-sm btn-secondary btn-block";
    albumBtn.textContent = "从相册多选";
    albumBtn.addEventListener("click", function () {
      albumInput.value = "";
      albumInput.click();
    });

    captureRow.appendChild(cameraBtn);
    captureRow.appendChild(albumBtn);
    body.appendChild(cameraInput);
    body.appendChild(albumInput);
    body.appendChild(captureRow);

    // 2. 文档增强开关（默认关闭）
    const enhanceLabel = document.createElement("label");
    enhanceLabel.className = "inline-check-row";
    const enhanceCb = document.createElement("input");
    enhanceCb.type = "checkbox";
    enhanceCb.className = "routine-checkbox";
    enhanceCb.style.marginTop = "0";
    enhanceCb.checked = false;
    const enhanceTxt = document.createElement("span");
    enhanceTxt.textContent = "开启文档增强（白底黑字高对比度，保留红色公章）";
    enhanceLabel.appendChild(enhanceCb);
    enhanceLabel.appendChild(enhanceTxt);
    body.appendChild(enhanceLabel);

    // 3. 默认归档文件名
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "form-control";
    nameInput.value = App.PdfScanner.buildDefaultRectifyFileName(site);
    body.appendChild(App.UI.createFormGroup("归档 PDF 文件名", nameInput, { required: true }));

    // 4. 缩略图网格预览区
    const countTip = document.createElement("div");
    countTip.className = "text-muted";
    body.appendChild(countTip);

    const grid = document.createElement("div");
    grid.className = "scan-pages-grid";
    body.appendChild(grid);

    function cleanupUrls() {
      pages.forEach(function (p) {
        if (p.previewUrl) {
          try {
            URL.revokeObjectURL(p.previewUrl);
          } catch (_) {
            // 忽略释放异常
          }
        }
      });
    }

    function renderPages() {
      countTip.textContent =
        "已选 " + pages.length + " / " + maxPages + " 页（可旋转 90°、调整页序或删除单页）";
      grid.textContent = "";
      if (pages.length === 0) {
        grid.style.display = "block";
        grid.appendChild(
          App.UI.createEmptyState("暂无扫描页面", "点击上方「拍照连拍」或「从相册多选」添加整改通知书照片。")
        );
        return;
      }
      grid.style.display = "grid";
      pages.forEach(function (p, idx) {
        const card = document.createElement("div");
        card.className = "scan-page-card";

        const preview = document.createElement("div");
        preview.className = "scan-page-preview" + (enhanceEnabled ? " is-enhanced" : "");
        const img = document.createElement("img");
        img.src = p.previewUrl;
        img.alt = "第 " + (idx + 1) + " 页";
        img.style.transform = "rotate(" + p.rotation + "deg)";
        preview.appendChild(img);
        card.appendChild(preview);

        const controls = document.createElement("div");
        controls.className = "scan-page-controls";

        const pageNo = document.createElement("span");
        pageNo.className = "text-muted";
        pageNo.style.fontWeight = "700";
        pageNo.textContent = "第" + (idx + 1) + "页";

        const btnGroup = document.createElement("div");
        btnGroup.className = "badge-row";

        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "btn btn-sm btn-outline";
        leftBtn.textContent = "←";
        leftBtn.disabled = idx === 0;
        leftBtn.setAttribute("aria-label", "前移一页");
        leftBtn.addEventListener("click", function () {
          const tmp = pages[idx - 1];
          pages[idx - 1] = pages[idx];
          pages[idx] = tmp;
          renderPages();
        });

        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "btn btn-sm btn-outline";
        rightBtn.textContent = "→";
        rightBtn.disabled = idx === pages.length - 1;
        rightBtn.setAttribute("aria-label", "后移一页");
        rightBtn.addEventListener("click", function () {
          const tmp = pages[idx + 1];
          pages[idx + 1] = pages[idx];
          pages[idx] = tmp;
          renderPages();
        });

        const rotBtn = document.createElement("button");
        rotBtn.type = "button";
        rotBtn.className = "btn btn-sm btn-secondary";
        rotBtn.textContent = "旋转90°";
        rotBtn.addEventListener("click", function () {
          p.rotation = (p.rotation + 90) % 360;
          renderPages();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删";
        delBtn.setAttribute("aria-label", "删除这一页");
        delBtn.addEventListener("click", function () {
          try {
            URL.revokeObjectURL(p.previewUrl);
          } catch (_) {
            // 忽略异常
          }
          pages.splice(idx, 1);
          renderPages();
        });

        btnGroup.appendChild(leftBtn);
        btnGroup.appendChild(rightBtn);
        btnGroup.appendChild(rotBtn);
        btnGroup.appendChild(delBtn);
        controls.appendChild(pageNo);
        controls.appendChild(btnGroup);
        card.appendChild(controls);
        grid.appendChild(card);
      });
    }

    function handleFilesSelected(fileList) {
      const files = Array.prototype.slice.call(fileList || []);
      if (files.length === 0) return;
      const remain = maxPages - pages.length;
      if (remain <= 0) {
        App.UI.showToast("每份整改通知书最多 " + maxPages + " 页", "warning");
        return;
      }
      const chosen = files.slice(0, remain);
      let added = 0;
      chosen.forEach(function (file) {
        if (file.type && file.type.indexOf("image/") !== 0) {
          return;
        }
        pages.push({
          id: App.Utils.generateId("pg"),
          file: file,
          previewUrl: URL.createObjectURL(file),
          rotation: 0
        });
        added += 1;
      });
      if (files.length > remain) {
        App.UI.showToast("已达 " + maxPages + " 页上限，仅添加前 " + remain + " 张", "warning");
      } else if (added > 0) {
        App.UI.showToast("已添加 " + added + " 页照片", "success");
      }
      renderPages();
    }

    cameraInput.addEventListener("change", function () {
      handleFilesSelected(cameraInput.files);
    });
    albumInput.addEventListener("change", function () {
      handleFilesSelected(albumInput.files);
    });
    enhanceCb.addEventListener("change", function () {
      enhanceEnabled = enhanceCb.checked;
      renderPages();
    });

    renderPages();

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const genBtn = document.createElement("button");
    genBtn.type = "button";
    genBtn.className = "btn btn-primary";
    genBtn.textContent = "生成并归档 PDF";

    footer.appendChild(cancelBtn);
    footer.appendChild(genBtn);

    const close = App.UI.openModal({
      title: "扫描整改通知书 (PDF) 归档",
      bodyEl: body,
      footerEl: footer,
      onClose: cleanupUrls
    });

    cancelBtn.addEventListener("click", close);
    genBtn.addEventListener("click", function () {
      if (generating) return;
      if (pages.length === 0) {
        App.UI.showToast("请先拍照或从相册添加至少 1 页照片", "warning");
        return;
      }
      const finalName = App.PdfScanner.sanitizePdfFileName(nameInput.value.trim());
      generating = true;
      genBtn.disabled = true;
      cancelBtn.disabled = true;

      App.PdfScanner.buildA4PdfBlob(pages, {
        enhance: enhanceEnabled,
        onProgress: function (_cur, _total, msg) {
          genBtn.textContent = msg;
        }
      })
        .then(function (pdfBlob) {
          const pdfFile = new File([pdfBlob], finalName, { type: "application/pdf" });
          return App.FileStore.saveFile(pdfFile).then(function (savedMeta) {
            if (!Array.isArray(site.rectifyPdfs)) {
              site.rectifyPdfs = [];
            }
            site.rectifyPdfs.unshift({
              id: App.Utils.generateId("rpdf"),
              fileId: savedMeta.id,
              fileName: finalName,
              siteId: site.id,
              stake: site.stake || "",
              contractor: site.contractor || "",
              pageCount: pages.length,
              size: savedMeta.size,
              createdAt: shortNow()
            });
            site.updatedAt = Date.now();
            expandedArchiveSiteIds.add(site.id);
            App.commitData();
            close();
            App.UI.showToast(
              "已生成并归档「" + finalName + "」（" + pages.length + " 页，" + App.FileStore.formatBytes(savedMeta.size) + "）",
              "success"
            );
          });
        })
        .catch(function (err) {
          generating = false;
          genBtn.disabled = false;
          cancelBtn.disabled = false;
          genBtn.textContent = "生成并归档 PDF";
          console.error("[luzheng-scan] 生成整改通知书 PDF 失败:", err);
          App.UI.showToast((err && err.message) || "生成 PDF 失败，请重试", "error");
        });
    });
  }

  App.Modules = App.Modules || {};
  App.Modules["patrol-rectify-pdf"] = {
    getSiteRectifyPdfs: getSiteRectifyPdfs,
    triggerImportExistingRectifyPdf: triggerImportExistingRectifyPdf,
    previewOrDownloadRectifyPdf: previewOrDownloadRectifyPdf,
    openScanRectifyPdfModal: openScanRectifyPdfModal
  };
})(window);
