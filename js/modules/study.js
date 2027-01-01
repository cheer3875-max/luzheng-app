(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 路政文件学习 6 大实战分类
  const CATEGORIES = ["法律法规", "涉路施工", "赔补偿依据", "建控区与治超", "内部通知", "安全学习"];
  function getStudyCategories() {
    return App.CustomDB && typeof App.CustomDB.getList === "function"
      ? App.CustomDB.getList("studyCategories")
      : CATEGORIES;
  }
  const BUILTIN_NOTICE_FLAG = "luzheng_study_builtin_20261225";

  // 首次自动收录一次的中队内部通知（用户可自由编辑或删除，删除后不会重复加入）
  const BUILTIN_NOTICES = [
    {
      title: "关于赔补偿案件材料时间的相关说明",
      docNo: "2026-12-25",
      category: "内部通知",
      summary: [
        "1、勘验笔录的【结束】时间要早于【询问】笔录时间。",
        "2、勘验图：介于【勘验】时间与【询问】笔录之间。",
        "3、清单：【案发时间】。",
        "示例（案发时间 12月20日 09时50分）：",
        "• 清单：12月20日 09时50分",
        "• 勘验时间：12月20日 10时05分 至 10时15分",
        "• 勘验图绘图时间：12月20日 10时20分",
        "• 询问笔录：12月20日 10时25分（原文笔误作“10月25分”）"
      ].join("\n"),
      note: "案件制作时务必核对：清单(案发) < 勘验(起止) < 勘验图 < 询问笔录。"
    }
  ];

  function ensureBuiltinNotices() {
    try {
      if (global.localStorage.getItem(BUILTIN_NOTICE_FLAG) === "1") {
        return;
      }
      const docs = getDocs();
      const now = Date.now();
      let changed = false;
      BUILTIN_NOTICES.forEach(function (item) {
        const exists = docs.some(function (d) {
          return d && d.title === item.title;
        });
        if (!exists) {
          docs.unshift({
            id: App.Utils.generateId("study"),
            title: item.title,
            docNo: item.docNo,
            category: item.category,
            summary: item.summary,
            note: item.note,
            fileName: "",
            fileId: "",
            fileSize: 0,
            starred: true,
            studied: false,
            studiedAt: "",
            createdAt: now,
            updatedAt: now
          });
          changed = true;
        }
      });
      global.localStorage.setItem(BUILTIN_NOTICE_FLAG, "1");
      if (changed && App.commitData) {
        App.commitData();
      }
    } catch (_) {
      // 忽略异常
    }
  }

  let filterCategory = "全部";
  let filterStatus = "全部"; // "全部" | "未学" | "已学" | "收藏"
  let searchKeyword = "";
  /** @type {Record<string, object>} 内存缓存：fileId -> { fileId, fileName, pageCount, pages } */
  let pdfIndexCache = {};
  let pdfTextLoaded = false;

  /**
   * 异步加载全部已缓存的 pdf_text_index 分页全文索引到内存，供搜索框实时全文检索。
   * @param {Function} [onLoaded] - 加载完成回调
   * @param {Function} [onError] - 加载失败回调
   * @returns {void}
   */
  function ensurePdfTextCache(onLoaded, onError) {
    if (pdfTextLoaded || !App.FileStore) {
      if (typeof onLoaded === "function") onLoaded();
      return;
    }
    Promise.resolve().then(function () {
      return typeof App.FileStore.getAllPdfTextIndexes === "function" ? App.FileStore.getAllPdfTextIndexes() : {};
    }).then(function (map) {
      pdfIndexCache = map || {};
      pdfTextLoaded = true;
      if (typeof onLoaded === "function") onLoaded();
    }).catch(function (error) {
      if (typeof onError === "function") onError(error);
    });
  }

  /**
   * 将分页索引对象合并为单一小写全文字符串用于关键词匹配。
   * @param {object | null} indexRec - pdf_text_index 记录
   * @returns {string} 合并文本
   */
  function getIndexFlatText(indexRec) {
    if (!indexRec || !Array.isArray(indexRec.pages)) {
      return "";
    }
    return indexRec.pages
      .map(function (p) {
        return p && p.text ? String(p.text) : "";
      })
      .join(" ");
  }

  /**
   * 解析 PDF 并将分页索引写入 IndexedDB 的 pdf_text_index 仓库（优先使用 PDF.js，离线加载失败时降级内置提取器）。
   * @param {File|Blob} file - PDF 文件对象
   * @param {string} fileId - 已保存的 fileId
   * @param {string} fileName - 文件名
   * @param {(msg: string) => void} [onStatus] - 进度文案回调
   * @returns {Promise<{pageCount: number, totalChars: number, isLikelyScanned: boolean}>} 解析统计
   */
  function buildAndSavePdfIndex(file, fileId, fileName, onStatus) {
    const parseTask =
      App.PdfParser && typeof App.PdfParser.parsePdfPages === "function"
        ? App.PdfParser.parsePdfPages(file, {
            onProgress: function (_cur, _total, msg) {
              if (typeof onStatus === "function") onStatus(msg);
            }
          }).catch(function () {
            // 离线首次未缓存 CDN 时优雅降级到内置零依赖文本提取器
            if (typeof onStatus === "function") onStatus("正在使用离线模式提取文本…");
            const fallback =
              App.FileStore && typeof App.FileStore.extractPdfText === "function"
                ? App.FileStore.extractPdfText(file)
                : Promise.resolve("");
            return fallback.then(function (txt) {
              const clean = String(txt || "").trim();
              const chars = clean.replace(/\s+/g, "").length;
              return {
                pageCount: 1,
                pages: clean ? [{ pageNum: 1, text: clean }] : [],
                totalChars: chars,
                isLikelyScanned: chars < 10
              };
            });
          })
        : Promise.resolve({ pageCount: 0, pages: [], totalChars: 0, isLikelyScanned: true });

    return parseTask.then(function (parsed) {
      const record = {
        fileId: fileId,
        fileName: fileName || "",
        pageCount: parsed.pageCount || 0,
        pages: Array.isArray(parsed.pages) ? parsed.pages : []
      };
      pdfIndexCache[fileId] = record;
      const saveTask =
        App.FileStore && typeof App.FileStore.savePdfTextIndex === "function"
          ? App.FileStore.savePdfTextIndex(record)
          : Promise.resolve(false);
      return saveTask.then(function () {
        return {
          pageCount: record.pageCount,
          totalChars: parsed.totalChars || 0,
          isLikelyScanned: Boolean(parsed.isLikelyScanned)
        };
      });
    });
  }

  /**
   * 兜底并获取路政学习文件数组。
   * @returns {Array<object>} 学习文件数组
   */
  function getDocs() {
    const data = App.getData ? App.getData() : null;
    if (!data) {
      return [];
    }
    if (!Array.isArray(data.studyDocs)) {
      data.studyDocs = [];
    }
    return data.studyDocs;
  }

  /**
   * 从 PDF 文件名自动提取初始标题（去掉 .pdf 后缀与多余空白）。
   * @param {string} fileName - 原始文件名
   * @returns {string} 提取后的标题
   */
  function stripPdfExt(fileName) {
    return String(fileName || "")
      .replace(/\.pdf$/i, "")
      .trim();
  }

  /**
   * 根据分类名称与关键词安全构造带 <mark> 高亮的 DOM 片段（不使用 innerHTML，防 XSS）。
   * @param {string} text - 原始文本
   * @param {string} keyword - 检索关键词（支持空格分词）
   * @returns {DocumentFragment} 高亮后的文本片段
   */
  function buildHighlightedFragment(text, keyword) {
    const frag = document.createDocumentFragment();
    const source = String(text || "");
    const terms = String(keyword || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!source || terms.length === 0) {
      frag.appendChild(document.createTextNode(source));
      return frag;
    }

    const escaped = terms.map(function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    });
    const re = new RegExp("(" + escaped.join("|") + ")", "gi");
    const parts = source.split(re);
    parts.forEach(function (part, idx) {
      if (!part) {
        return;
      }
      if (idx % 2 === 1) {
        const mark = document.createElement("mark");
        mark.className = "study-highlight";
        mark.textContent = part;
        frag.appendChild(mark);
      } else {
        frag.appendChild(document.createTextNode(part));
      }
    });
    return frag;
  }

  /**
   * 按分类、学习状态与多词关键词筛选并排序学习文件（收藏优先，再按更新时间倒序）。
   * @param {Array<object>} docs - 全部学习文件
   * @param {{category?: string, status?: string, keyword?: string}} [opts] - 筛选条件
   * @returns {Array<object>} 过滤排序后的列表
   */
  function filterDocs(docs, opts) {
    const cfg = opts || {};
    const cat = cfg.category || "全部";
    const st = cfg.status || "全部";
    const terms = String(cfg.keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return (docs || [])
      .filter(function (doc) {
        if (!doc || typeof doc !== "object") {
          return false;
        }
        if (cat !== "全部" && doc.category !== cat) {
          return false;
        }
        if (st === "未学" && doc.studied) {
          return false;
        }
        if (st === "已学" && !doc.studied) {
          return false;
        }
        if (st === "收藏" && !doc.starred) {
          return false;
        }
        if (terms.length > 0) {
          const fullText = doc.fileId && pdfIndexCache[doc.fileId] ? getIndexFlatText(pdfIndexCache[doc.fileId]) : "";
          const hay = [doc.title, doc.docNo, doc.category, doc.summary, doc.note, doc.fileName, fullText]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return terms.every(function (kw) {
            return hay.indexOf(kw) !== -1;
          });
        }
        return true;
      })
      .sort(function (a, b) {
        if (Boolean(a.starred) !== Boolean(b.starred)) {
          return a.starred ? -1 : 1;
        }
        return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      });
  }

  /**
   * 生成单份文件的班组学习记录纯文本（方便直接粘贴至每周安全/业务学习记录）。
   * @param {object} doc - 学习文件对象
   * @returns {string} 规整纯文本
   */
  function buildStudyRecordText(doc) {
    const studyDate = doc.studiedAt || App.Utils.formatDateOnly(new Date());
    const lines = [
      "【路政文件学习记录】",
      "学习日期：" + studyDate,
      "文件名称：" + (doc.title || "未命名文件") + (doc.docNo ? "（" + doc.docNo + "）" : ""),
      "文件分类：" + (doc.category || "法律法规")
    ];
    if (doc.summary) {
      lines.push("核心要点：" + doc.summary);
    }
    if (doc.note) {
      lines.push("实操心得：" + doc.note);
    }
    return lines.join("\n");
  }

  /**
   * 组装可共享给中队同事的学习资料包 JSON（仅含目录、摘要与笔记，不含本机私有 PDF 二进制）。
   * @param {Array<object>} docs - 当前学习文件数组
   * @returns {object} 可导出对象
   */
  function buildStudyPackagePayload(docs) {
    return {
      app: "luzheng-workbench-study",
      version: 1,
      exportedAt: new Date().toISOString(),
      docs: (docs || []).map(function (d) {
        return {
          title: d.title || "",
          docNo: d.docNo || "",
          category: d.category || getStudyCategories()[0],
          summary: d.summary || "",
          note: d.note || "",
          fileName: d.fileName || "",
          starred: Boolean(d.starred)
        };
      })
    };
  }

  /**
   * 解析并智能合并导入的学习资料包 JSON：
   * - 按 title + docNo 匹配去重
   * - 已存在条目保留本机已绑定的 PDF 附件，仅补充空缺的摘要/笔记
   * @param {string} jsonText - 导入 JSON 文本
   * @param {Array<object>} currentDocs - 本机已有文件数组
   * @returns {{added: number, updated: number, skipped: number, mergedDocs: Array<object>}} 合并结果
   */
  function mergeStudyPackageJson(jsonText, currentDocs) {
    if (!jsonText || !jsonText.trim()) {
      throw new Error("导入文件内容为空");
    }
    const parsed = JSON.parse(jsonText);
    const incoming = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.docs)
        ? parsed.docs
        : parsed && parsed.data && Array.isArray(parsed.data.studyDocs)
          ? parsed.data.studyDocs
          : null;
    if (!incoming) {
      throw new Error("未识别到有效的学习资料包结构");
    }

    const next = (currentDocs || []).slice();
    const keyMap = new Map();
    next.forEach(function (item, idx) {
      const k = (String(item.title || "").trim() + "||" + String(item.docNo || "").trim()).toLowerCase();
      if (k !== "||") {
        keyMap.set(k, idx);
      }
    });

    let added = 0;
    let updated = 0;
    let skipped = 0;
    const now = Date.now();

    incoming.forEach(function (raw) {
      if (!raw || typeof raw !== "object") {
        return;
      }
      const title = String(raw.title || "").trim();
      if (!title) {
        return;
      }
      const docNo = String(raw.docNo || "").trim();
      const k = (title + "||" + docNo).toLowerCase();
      const cat = String(raw.category || "").trim() || getStudyCategories()[0];
      const summary = String(raw.summary || "").trim();
      const note = String(raw.note || "").trim();
      const fileName = String(raw.fileName || "").trim();

      if (keyMap.has(k)) {
        const idx = keyMap.get(k);
        const existing = next[idx];
        let changed = false;
        const copy = Object.assign({}, existing);
        if (!copy.summary && summary) {
          copy.summary = summary;
          changed = true;
        }
        if (!copy.note && note) {
          copy.note = note;
          changed = true;
        }
        if (!copy.fileName && fileName) {
          copy.fileName = fileName;
          changed = true;
        }
        if (changed) {
          copy.updatedAt = now;
          next[idx] = copy;
          updated += 1;
        } else {
          skipped += 1;
        }
      } else {
        next.unshift({
          id: App.Utils.generateId("doc"),
          title: title,
          docNo: docNo,
          category: cat,
          summary: summary,
          note: note,
          fileId: "",
          fileName: fileName,
          fileSize: 0,
          starred: Boolean(raw.starred),
          studied: false,
          studiedAt: "",
          createdAt: now,
          updatedAt: now
        });
        keyMap.set(k, 0);
        added += 1;
      }
    });

    return { added: added, updated: updated, skipped: skipped, mergedDocs: next };
  }

  /**
   * 取得文件用于打印归档的发布/录入日期文本。
   * @param {object} doc - 学习文件对象
   * @returns {string} 日期文本
   */
  function formatDocDateLabel(doc) {
    if (!doc || typeof doc !== "object") {
      return "";
    }
    const ts = doc.createdAt || doc.updatedAt;
    if (ts && App.Utils && typeof App.Utils.formatDateOnly === "function") {
      return App.Utils.formatDateOnly(new Date(ts));
    }
    return doc.studiedAt || "";
  }

  /**
   * 构造单条文件通知的打印专用 DOM 块（纯白底黑字、A4 友好排版）。
   * @param {object} doc - 学习文件对象
   * @param {number} index - 序号（0 起）
   * @param {number} total - 本次导出总份数
   * @returns {HTMLElement} 打印条目元素
   */
  function buildStudyPrintArticle(doc, index, total) {
    const article = document.createElement("article");
    article.className = "study-print-doc";

    const header = document.createElement("div");
    header.className = "study-print-doc-head";

    const tagRow = document.createElement("div");
    tagRow.className = "study-print-tags";
    if (total > 1) {
      const idxEl = document.createElement("span");
      idxEl.className = "study-print-index";
      idxEl.textContent = "第 " + (index + 1) + " / " + total + " 份";
      tagRow.appendChild(idxEl);
    }
    const catEl = document.createElement("span");
    catEl.className = "study-print-cat";
    catEl.textContent = doc.category || CATEGORIES[0];
    tagRow.appendChild(catEl);

    if (doc.studied) {
      const stEl = document.createElement("span");
      stEl.className = "study-print-status";
      stEl.textContent = "已学" + (doc.studiedAt ? " · " + doc.studiedAt : "");
      tagRow.appendChild(stEl);
    }
    header.appendChild(tagRow);

    const titleEl = document.createElement("h2");
    titleEl.className = "study-print-doc-title";
    titleEl.textContent = doc.title || "未命名文件";
    header.appendChild(titleEl);

    const metaParts = [];
    if (doc.docNo) {
      metaParts.push("文号/日期：" + doc.docNo);
    }
    const createdStr = formatDocDateLabel(doc);
    if (createdStr && createdStr !== doc.docNo) {
      metaParts.push("录入日期：" + createdStr);
    }
    if (doc.fileName) {
      metaParts.push("附件：" + doc.fileName);
    }
    if (metaParts.length > 0) {
      const metaEl = document.createElement("div");
      metaEl.className = "study-print-meta";
      metaEl.textContent = metaParts.join("  ｜  ");
      header.appendChild(metaEl);
    }
    article.appendChild(header);

    const summaryText = String(doc.summary || "").trim();
    const noteText = String(doc.note || "").trim();

    if (summaryText) {
      const sumBlock = document.createElement("section");
      sumBlock.className = "study-print-section";
      const sumTitle = document.createElement("h3");
      sumTitle.className = "study-print-section-title";
      sumTitle.textContent = "正文内容 / 核心要点";
      const sumBody = document.createElement("div");
      sumBody.className = "study-print-body";
      sumBody.textContent = summaryText;
      sumBlock.appendChild(sumTitle);
      sumBlock.appendChild(sumBody);
      article.appendChild(sumBlock);
    }

    if (noteText) {
      const noteBlock = document.createElement("section");
      noteBlock.className = "study-print-note";
      const noteTitle = document.createElement("h3");
      noteTitle.className = "study-print-section-title";
      noteTitle.textContent = "重点 / 数值红线与实操摘录";
      const noteBody = document.createElement("div");
      noteBody.className = "study-print-body";
      noteBody.textContent = noteText;
      noteBlock.appendChild(noteTitle);
      noteBlock.appendChild(noteBody);
      article.appendChild(noteBlock);
    }

    if (!summaryText && !noteText) {
      const emptyEl = document.createElement("p");
      emptyEl.className = "study-print-empty";
      emptyEl.textContent = "（暂无文字摘要或重点摘录）";
      article.appendChild(emptyEl);
    }

    return article;
  }

  /**
   * 调用浏览器原生打印导出为干净的 A4 PDF（零外部依赖、零体积增加）。
   * @param {Array<object>} docsToExport - 要导出的文件数组
   * @param {string} [headingTitle] - 汇总页顶部标题
   * @returns {void}
   */
  function exportDocsToPrintPdf(docsToExport, headingTitle) {
    const list = Array.isArray(docsToExport) ? docsToExport.filter(Boolean) : [];
    if (list.length === 0) {
      App.UI.showToast("当前暂无可导出的文件通知", "warning");
      return;
    }

    let printRoot = document.getElementById("study-print-root");
    if (!printRoot) {
      printRoot = document.createElement("div");
      printRoot.id = "study-print-root";
      printRoot.className = "study-print-root";
      printRoot.setAttribute("aria-hidden", "true");
      document.body.appendChild(printRoot);
    }
    printRoot.textContent = "";

    const pageHeader = document.createElement("header");
    pageHeader.className = "study-print-header";
    const h1 = document.createElement("h1");
    h1.className = "study-print-title";
    h1.textContent = headingTitle || (list.length === 1 ? "路政工作台 · 文件通知" : "路政工作台 · 文件通知汇总");
    const sub = document.createElement("div");
    sub.className = "study-print-subtitle";
    const todayStr = App.Utils && App.Utils.formatDateOnly ? App.Utils.formatDateOnly(new Date()) : "";
    sub.textContent = "导出日期：" + todayStr + (list.length > 1 ? "  ｜  共 " + list.length + " 份" : "");
    pageHeader.appendChild(h1);
    pageHeader.appendChild(sub);
    printRoot.appendChild(pageHeader);

    list.forEach(function (doc, idx) {
      printRoot.appendChild(buildStudyPrintArticle(doc, idx, list.length));
    });

    document.body.classList.add("is-printing-study");

    function cleanupPrint() {
      document.body.classList.remove("is-printing-study");
      global.removeEventListener("afterprint", cleanupPrint);
    }
    global.addEventListener("afterprint", cleanupPrint);

    App.UI.showToast("请在打印窗口中选择「另存为 PDF」", "info");
    global.setTimeout(function () {
      if (typeof global.print === "function") {
        global.print();
      } else {
        cleanupPrint();
      }
    }, 120);
  }

  /**
   * 打开 PDF 阅读弹窗：兼顾桌面端内嵌阅读与手机端新标签页/系统查看器打开及下载。
   * @param {object} doc - 目标学习文件对象
   * @returns {void}
   */
  function openPdfViewerModal(doc) {
    if (!doc || !doc.fileId || !App.FileStore) {
      App.UI.showToast("该条目尚未绑定本机 PDF 文件，请点击「补充绑定 PDF」导入", "warning");
      return;
    }

    const body = document.createElement("div");
    body.className = "section-stack";

    const statusTip = document.createElement("div");
    statusTip.className = "text-muted";
    statusTip.textContent = "正在从本机离线库加载 PDF…";
    body.appendChild(statusTip);

    const actionBar = document.createElement("div");
    actionBar.className = "form-row-2";
    actionBar.hidden = true;

    const openNewTabBtn = document.createElement("button");
    openNewTabBtn.type = "button";
    openNewTabBtn.className = "btn btn-primary btn-block";
    openNewTabBtn.textContent = "新窗口 / 系统打开";

    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "btn btn-secondary btn-block";
    downloadBtn.textContent = "下载保存 PDF";

    actionBar.appendChild(openNewTabBtn);
    actionBar.appendChild(downloadBtn);
    body.appendChild(actionBar);

    const frameWrap = document.createElement("div");
    frameWrap.className = "study-pdf-frame-wrap";
    frameWrap.hidden = true;
    const iframe = document.createElement("iframe");
    iframe.className = "study-pdf-iframe";
    iframe.title = doc.title || "PDF 预览";
    frameWrap.appendChild(iframe);
    body.appendChild(frameWrap);

    const mobileHint = document.createElement("p");
    mobileHint.className = "text-muted";
    mobileHint.style.margin = "0";
    mobileHint.hidden = true;
    mobileHint.textContent = "提示：部分手机浏览器不支持弹窗内滑动翻页，可点上方「新窗口 / 系统打开」或「下载保存 PDF」阅读。";
    body.appendChild(mobileHint);

    const footer = document.createDocumentFragment();
    const exportPdfBtn = document.createElement("button");
    exportPdfBtn.type = "button";
    exportPdfBtn.className = "btn btn-outline";
    exportPdfBtn.textContent = "导出 PDF";

    const markBtn = document.createElement("button");
    markBtn.type = "button";
    markBtn.className = doc.studied ? "btn btn-outline" : "btn btn-secondary";
    markBtn.textContent = doc.studied ? "已学（点击取消）" : "✓ 标记为已学";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "关闭";

    footer.appendChild(exportPdfBtn);
    footer.appendChild(markBtn);
    footer.appendChild(closeBtn);

    const close = App.UI.openModal({
      title: doc.title || "查看 PDF 文件",
      bodyEl: body,
      footerEl: footer
    });

    exportPdfBtn.addEventListener("click", function () {
      exportDocsToPrintPdf([doc], "路政工作台 · 文件通知");
    });
    closeBtn.addEventListener("click", close);
    markBtn.addEventListener("click", function () {
      toggleStudied(doc);
      markBtn.textContent = doc.studied ? "已学（点击取消）" : "✓ 标记为已学";
      markBtn.className = doc.studied ? "btn btn-outline" : "btn btn-secondary";
    });

    App.FileStore.getFileObjectUrl(doc.fileId).then(function (res) {
      if (!res || !res.url) {
        statusTip.textContent = "本机离线库中未找到该 PDF（可能是从其他设备导入的记录，或浏览器缓存已被清理）。可返回点击「编辑」重新选择 PDF 绑定。";
        return;
      }
      const sizeStr = App.FileStore.formatBytes(doc.fileSize || (res.record && res.record.size) || 0);
      statusTip.textContent = "文件：" + ((res.record && res.record.name) || doc.fileName || doc.title + ".pdf") + "（" + sizeStr + " · 已离线缓存在本机）";
      actionBar.hidden = false;
      frameWrap.hidden = false;
      mobileHint.hidden = false;
      iframe.src = res.url;

      openNewTabBtn.addEventListener("click", function () {
        const win = global.open(res.url, "_blank");
        if (!win) {
          App.UI.showToast("浏览器拦截了新窗口，已自动转为下载 PDF", "info");
          App.FileStore.downloadFile(doc.fileId, doc.title + ".pdf");
        }
      });

      downloadBtn.addEventListener("click", function () {
        App.FileStore.downloadFile(doc.fileId, doc.title + ".pdf").then(function (ok) {
          App.UI.showToast(ok ? "已触发 PDF 下载" : "下载失败", ok ? "success" : "error");
        });
      });
    });
  }

  /**
   * 切换指定学习文件的“已学”状态并记录日期。
   * @param {object} doc - 目标文件
   * @returns {void}
   */
  function toggleStudied(doc) {
    doc.studied = !doc.studied;
    doc.studiedAt = doc.studied ? App.Utils.formatDateOnly(new Date()) : "";
    doc.updatedAt = Date.now();
    App.commitData();
    App.UI.showToast(doc.studied ? "已打卡：标记为已学习" : "已取消学习打卡", doc.studied ? "success" : "info");
  }

  /**
   * 打开「新增 / 编辑路政学习文件」弹窗（支持直接选取本机 PDF、自动填标题、分类与摘要笔记）。
   * @param {object | null} [existingDoc=null] - 编辑时传入原记录
   * @param {File | null} [preselectedFile=null] - 外部快捷选择的 PDF 文件
   * @returns {void}
   */
  function openDocModal(existingDoc, preselectedFile) {
    const isEdit = Boolean(existingDoc);
    const form = document.createElement("div");

    let pendingPdfFile = preselectedFile || null;
    let removeExistingPdf = false;

    // 1. 本地 PDF 选择区
    const pdfCard = document.createElement("div");
    pdfCard.className = "study-pdf-picker";

    const pdfInput = document.createElement("input");
    pdfInput.type = "file";
    pdfInput.accept = "application/pdf,.pdf";
    pdfInput.hidden = true;

    const pdfInfoText = document.createElement("div");
    pdfInfoText.className = "study-pdf-picker-info";

    const pdfBtnRow = document.createElement("div");
    pdfBtnRow.className = "badge-row";

    const pickPdfBtn = document.createElement("button");
    pickPdfBtn.type = "button";
    pickPdfBtn.className = "btn btn-sm btn-primary";

    const clearPdfBtn = document.createElement("button");
    clearPdfBtn.type = "button";
    clearPdfBtn.className = "btn btn-sm btn-danger-outline";
    clearPdfBtn.textContent = "移除 PDF";

    function renderPdfPickerState() {
      const fmt = App.FileStore ? App.FileStore.formatBytes : function (n) { return n + " B"; };
      if (pendingPdfFile) {
        pdfInfoText.textContent = "待保存 PDF：" + pendingPdfFile.name + "（" + fmt(pendingPdfFile.size) + "）";
        pickPdfBtn.textContent = "更换 PDF";
        clearPdfBtn.hidden = false;
      } else if (isEdit && existingDoc.fileId && !removeExistingPdf) {
        pdfInfoText.textContent =
          "已绑定本机 PDF：" +
          (existingDoc.fileName || existingDoc.title + ".pdf") +
          (existingDoc.fileSize ? "（" + fmt(existingDoc.fileSize) + "）" : "");
        pickPdfBtn.textContent = "替换 PDF";
        clearPdfBtn.hidden = false;
      } else {
        pdfInfoText.textContent = "未选择 PDF 文件（可先存要点文字，或直接从手机/电脑选取 PDF 离线保存）";
        pickPdfBtn.textContent = "选择本地 PDF";
        clearPdfBtn.hidden = true;
      }
    }

    pickPdfBtn.addEventListener("click", function () {
      pdfInput.value = "";
      pdfInput.click();
    });

    clearPdfBtn.addEventListener("click", function () {
      pendingPdfFile = null;
      if (isEdit && existingDoc.fileId) {
        removeExistingPdf = true;
      }
      renderPdfPickerState();
    });

    pdfBtnRow.appendChild(pickPdfBtn);
    pdfBtnRow.appendChild(clearPdfBtn);
    pdfCard.appendChild(pdfInfoText);
    pdfCard.appendChild(pdfBtnRow);
    pdfCard.appendChild(pdfInput);
    form.appendChild(App.UI.createFormGroup("PDF 原文附件（存入本机离线库）", pdfCard));

    // 2. 文件标题
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "form-control";
    titleInput.placeholder = "例如：公路安全保护条例、涉路施工安全作业规程";
    titleInput.value = isEdit ? existingDoc.title || "" : preselectedFile ? stripPdfExt(preselectedFile.name) : "";
    form.appendChild(App.UI.createFormGroup("文件标题", titleInput, { required: true }));

    pdfInput.addEventListener("change", function () {
      const f = pdfInput.files && pdfInput.files[0];
      if (!f) {
        return;
      }
      if (App.FileStore && !App.FileStore.isPdfFile(f)) {
        App.UI.showToast("请选择 PDF 格式的文件", "warning");
        return;
      }
      pendingPdfFile = f;
      removeExistingPdf = false;
      if (!titleInput.value.trim()) {
        titleInput.value = stripPdfExt(f.name);
      }
      renderPdfPickerState();
    });

    renderPdfPickerState();

    // 3. 分类 + 文号
    const row2 = document.createElement("div");
    row2.className = "form-row-2";

    const studyCats = getStudyCategories();
    const catSelect = document.createElement("select");
    catSelect.className = "form-control";
    studyCats.forEach(function (c) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      catSelect.appendChild(opt);
    });
    if (isEdit && existingDoc.category && studyCats.indexOf(existingDoc.category) === -1) {
      const exOpt = document.createElement("option");
      exOpt.value = existingDoc.category;
      exOpt.textContent = existingDoc.category;
      catSelect.appendChild(exOpt);
    }
    catSelect.value =
      isEdit && existingDoc.category
        ? existingDoc.category
        : filterCategory !== "全部"
          ? filterCategory
          : studyCats[0];

    const docNoInput = document.createElement("input");
    docNoInput.type = "text";
    docNoInput.className = "form-control";
    docNoInput.placeholder = "选填，如：粤交执〔2025〕12号";
    docNoInput.value = isEdit ? existingDoc.docNo || "" : "";

    row2.appendChild(App.UI.createFormGroup("所属分类", catSelect));
    row2.appendChild(App.UI.createFormGroup("文号 / 编号（选填）", docNoInput));
    form.appendChild(row2);

    // 4. 要点摘要 / 可搜索核心条款
    const summaryInput = document.createElement("textarea");
    summaryInput.className = "form-control";
    summaryInput.placeholder = "选填：粘贴关键条款、间距数字或核心要求，便于现场秒搜高亮定位...";
    summaryInput.value = isEdit ? existingDoc.summary || "" : "";
    form.appendChild(App.UI.createFormGroup("核心要点 / 可检索条款（选填）", summaryInput));

    // 5. 个人实操笔记
    const noteInput = document.createElement("textarea");
    noteInput.className = "form-control";
    noteInput.placeholder = "选填：记录自己的口诀、现场执法注意要点或班组讨论心得...";
    noteInput.value = isEdit ? existingDoc.note || "" : "";
    form.appendChild(App.UI.createFormGroup("实操笔记 / 学习心得（选填）", noteInput));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary";
    saveBtn.textContent = isEdit ? "保存修改" : "保存学习文件";

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const close = App.UI.openModal({
      title: isEdit ? "编辑学习文件" : "新增路政学习文件",
      bodyEl: form,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);

    let saving = false;
    saveBtn.addEventListener("click", function () {
      if (saving) {
        return;
      }
      const title = titleInput.value.trim();
      if (!title) {
        App.UI.showToast("请填写文件标题", "warning");
        titleInput.focus();
        return;
      }

      saving = true;
      saveBtn.disabled = true;
      saveBtn.textContent = "正在保存…";

      const oldFileId = isEdit ? existingDoc.fileId || "" : "";
      let fileTask = Promise.resolve({
        fileId: removeExistingPdf ? "" : oldFileId,
        fileName: removeExistingPdf ? "" : isEdit ? existingDoc.fileName || "" : "",
        fileSize: removeExistingPdf ? 0 : isEdit ? Number(existingDoc.fileSize) || 0 : 0,
        shouldDeleteOld: removeExistingPdf && Boolean(oldFileId)
      });

      if (pendingPdfFile && App.FileStore) {
        fileTask = App.FileStore.saveFile(pendingPdfFile).then(function (savedMeta) {
          return buildAndSavePdfIndex(pendingPdfFile, savedMeta.id, savedMeta.name, function (progressMsg) {
            saveBtn.textContent = progressMsg;
          }).then(function (stat) {
            if (stat.isLikelyScanned) {
              App.UI.showToast(
                "该 PDF 疑似扫描版/图片版，无法自动提取文字，建议手动在卡片中填写核心要点",
                "warning"
              );
            }
            return {
              fileId: savedMeta.id,
              fileName: savedMeta.name,
              fileSize: savedMeta.size,
              pageCount: stat.pageCount,
              hasFullText: !stat.isLikelyScanned,
              textLength: stat.totalChars,
              shouldDeleteOld: Boolean(oldFileId)
            };
          });
        });
      }

      fileTask
        .then(function (fileRes) {
          const docs = getDocs();
          const now = Date.now();
          if (isEdit) {
            const idx = docs.findIndex(function (x) {
              return x.id === existingDoc.id;
            });
            if (idx !== -1) {
              docs[idx] = Object.assign({}, docs[idx], {
                title: title,
                docNo: docNoInput.value.trim(),
                category: catSelect.value,
                summary: summaryInput.value.trim(),
                note: noteInput.value.trim(),
                fileId: fileRes.fileId,
                fileName: fileRes.fileName,
                fileSize: fileRes.fileSize,
                updatedAt: now
              });
            }
          } else {
            docs.unshift({
              id: App.Utils.generateId("doc"),
              title: title,
              docNo: docNoInput.value.trim(),
              category: catSelect.value,
              summary: summaryInput.value.trim(),
              note: noteInput.value.trim(),
              fileId: fileRes.fileId,
              fileName: fileRes.fileName,
              fileSize: fileRes.fileSize,
              starred: false,
              studied: false,
              studiedAt: "",
              createdAt: now,
              updatedAt: now
            });
          }

          if (fileRes.shouldDeleteOld && oldFileId && App.FileStore) {
            App.FileStore.deleteFile(oldFileId);
          }

          App.commitData();
          close();
          App.UI.showToast(isEdit ? "学习文件已更新" : "学习文件已保存至本机", "success");
        })
        .catch(function (err) {
          saving = false;
          saveBtn.disabled = false;
          saveBtn.textContent = isEdit ? "保存修改" : "保存学习文件";
          App.UI.showToast((err && err.message) || "保存 PDF 文件失败", "error");
        });
    });
  }

  /**
   * 打开「批量导入 PDF」弹窗，一次性把多份红头文件归入指定分类并存入本机 IndexedDB。
   * @param {FileList | File[]} files - 多选的 PDF 文件
   * @returns {void}
   */
  function openBatchImportPdfModal(files) {
    const pdfList = Array.from(files || []).filter(function (f) {
      return App.FileStore ? App.FileStore.isPdfFile(f) : /\.pdf$/i.test(f.name);
    });
    if (pdfList.length === 0) {
      App.UI.showToast("未选中有效的 PDF 文件", "warning");
      return;
    }

    const body = document.createElement("div");
    body.className = "section-stack";

    const batchCats = getStudyCategories();
    const catSelect = document.createElement("select");
    catSelect.className = "form-control";
    batchCats.forEach(function (c) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      catSelect.appendChild(opt);
    });
    catSelect.value = filterCategory !== "全部" ? filterCategory : batchCats[0];
    body.appendChild(App.UI.createFormGroup("统一归入分类（导入后可逐条修改）", catSelect));

    const listWrap = document.createElement("div");
    listWrap.className = "study-batch-list";
    pdfList.forEach(function (f, i) {
      const item = document.createElement("div");
      item.className = "study-batch-item";
      item.textContent =
        i +
        1 +
        ". " +
        stripPdfExt(f.name) +
        "（" +
        (App.FileStore ? App.FileStore.formatBytes(f.size) : f.size + " B") +
        "）";
      listWrap.appendChild(item);
    });
    body.appendChild(App.UI.createFormGroup("即将离线存入本机的 PDF（共 " + pdfList.length + " 份）", listWrap));

    const footer = document.createDocumentFragment();
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-outline";
    cancelBtn.textContent = "取消";

    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn btn-primary";
    importBtn.textContent = "开始导入（" + pdfList.length + " 份）";

    footer.appendChild(cancelBtn);
    footer.appendChild(importBtn);

    const close = App.UI.openModal({
      title: "批量导入 PDF 学习文件",
      bodyEl: body,
      footerEl: footer
    });

    cancelBtn.addEventListener("click", close);
    importBtn.addEventListener("click", function () {
      if (!App.FileStore) {
        App.UI.showToast("当前浏览器不支持离线 PDF 存储", "error");
        return;
      }
      importBtn.disabled = true;
      importBtn.textContent = "正在写入本机…";
      const targetCat = catSelect.value;
      const docs = getDocs();
      let okCount = 0;
      let failCount = 0;
      let scannedCount = 0;

      pdfList
        .reduce(function (chain, f) {
          return chain.then(function () {
              return App.FileStore.saveFile(f)
              .then(function (meta) {
                return buildAndSavePdfIndex(f, meta.id, meta.name, function (progressMsg) {
                  importBtn.textContent = f.name.slice(0, 8) + " · " + progressMsg;
                }).then(function (stat) {
                  return { meta: meta, stat: stat };
                });
              })
              .then(function (res) {
                const meta = res.meta;
                const stat = res.stat || { pageCount: 0, totalChars: 0, isLikelyScanned: false };
                if (stat.isLikelyScanned) {
                  scannedCount += 1;
                }
                const now = Date.now();
                docs.unshift({
                  id: App.Utils.generateId("doc"),
                  title: stripPdfExt(meta.name) || "未命名文件",
                  docNo: "",
                  category: targetCat,
                  summary: "",
                  note: "",
                  fileId: meta.id,
                  fileName: meta.name,
                  fileSize: meta.size,
                  pageCount: stat.pageCount,
                  hasFullText: !stat.isLikelyScanned,
                  textLength: stat.totalChars,
                  starred: false,
                  studied: false,
                  studiedAt: "",
                  createdAt: now,
                  updatedAt: now
                });
                okCount += 1;
              })
              .catch(function () {
                failCount += 1;
              });
          });
        }, Promise.resolve())
        .then(function () {
          App.commitData();
          close();
          App.UI.showToast(
            "批量导入完成：成功 " +
              okCount +
              " 份" +
              (failCount > 0 ? "，失败 " + failCount + " 份（可能超 50MB）" : "") +
              (scannedCount > 0 ? "；其中 " + scannedCount + " 份疑似扫描版，建议手动填写核心要点" : ""),
            okCount > 0 ? (scannedCount > 0 ? "warning" : "success") : "error"
          );
        });
    });
  }

  /**
   * 渲染「文件学习」主视图（挂载于「固定工作」第 3 个子 Tab）。
   * @param {HTMLElement} container - 挂载容器
   * @returns {void}
   */
  function render(container) {
    ensureBuiltinNotices();
    const wrap = document.createElement("div");
    wrap.className = "section-stack";

    const docs = getDocs();
    const totalCount = docs.length;
    const studiedCount = docs.filter(function (d) { return Boolean(d.studied); }).length;
    const starredCount = docs.filter(function (d) { return Boolean(d.starred); }).length;
    const pdfBoundCount = docs.filter(function (d) { return Boolean(d.fileId); }).length;

    // 隐藏文件选择器：批量导入 PDF / 单条补充绑定 PDF / 导入 JSON 学习包
    const batchPdfInput = document.createElement("input");
    batchPdfInput.type = "file";
    batchPdfInput.accept = "application/pdf,.pdf";
    batchPdfInput.multiple = true;
    batchPdfInput.hidden = true;
    batchPdfInput.addEventListener("change", function () {
      if (batchPdfInput.files && batchPdfInput.files.length === 1) {
        openDocModal(null, batchPdfInput.files[0]);
      } else if (batchPdfInput.files && batchPdfInput.files.length > 1) {
        openBatchImportPdfModal(batchPdfInput.files);
      }
      batchPdfInput.value = "";
    });
    wrap.appendChild(batchPdfInput);

    const pkgImportInput = document.createElement("input");
    pkgImportInput.type = "file";
    pkgImportInput.accept = "application/json,.json";
    pkgImportInput.hidden = true;
    pkgImportInput.addEventListener("change", function () {
      const f = pkgImportInput.files && pkgImportInput.files[0];
      pkgImportInput.value = "";
      if (!f) {
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const res = mergeStudyPackageJson(String(reader.result || ""), getDocs());
          App.getData().studyDocs = res.mergedDocs;
          App.commitData();
          App.UI.showToast(
            "学习包导入完成：新增 " + res.added + " 份，补充 " + res.updated + " 份，跳过重复 " + res.skipped + " 份",
            "success"
          );
        } catch (err) {
          App.UI.showToast((err && err.message) || "学习包 JSON 格式错误", "error");
        }
      };
      reader.readAsText(f, "utf-8");
    });
    wrap.appendChild(pkgImportInput);

    // 1. 顶部深蓝融合进度卡片（与事件跟踪、外业清单共享同一套视觉样式）
    const heroCard = document.createElement("section");
    heroCard.className = "issue-hero-dashboard";
    heroCard.setAttribute("aria-label", "文件学习进度仪表盘");

    const heroTop = document.createElement("div");
    heroTop.className = "issue-hero-top";

    const heroPrimary = document.createElement("button");
    heroPrimary.type = "button";
    heroPrimary.className = "issue-hero-main" + (filterStatus === "全部" ? " is-active" : "");
    const primaryLabel = document.createElement("span");
    primaryLabel.className = "issue-hero-main-label";
    primaryLabel.textContent = "已学进度";
    const primaryValue = document.createElement("span");
    primaryValue.className = "issue-hero-main-num";
    primaryValue.textContent = studiedCount + "/" + totalCount;
    heroPrimary.appendChild(primaryLabel);
    heroPrimary.appendChild(primaryValue);
    heroPrimary.addEventListener("click", function () {
      filterStatus = "全部";
      App.renderCurrentTab();
    });

    const heroPills = document.createElement("div");
    heroPills.className = "issue-hero-pills";

    [
      { label: "未学", value: totalCount - studiedCount, status: "未学", cls: totalCount - studiedCount > 0 ? " is-overdue" : "" },
      { label: "收藏", value: starredCount, status: "收藏", cls: "" },
      { label: "离线PDF", value: pdfBoundCount, status: "全部", cls: "" }
    ].forEach(function (item) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className =
        "issue-hero-pill" +
        item.cls +
        (filterStatus === item.status && item.label !== "离线PDF" ? " is-active" : "");
      const lbl = document.createElement("span");
      lbl.className = "issue-hero-pill-label";
      lbl.textContent = item.label;
      const val = document.createElement("strong");
      val.className = "issue-hero-pill-num";
      val.textContent = String(item.value);
      pill.appendChild(lbl);
      pill.appendChild(val);
      pill.addEventListener("click", function () {
        filterStatus = filterStatus === item.status ? "全部" : item.status;
        App.renderCurrentTab();
      });
      heroPills.appendChild(pill);
    });

    heroTop.appendChild(heroPrimary);
    heroTop.appendChild(heroPills);
    heroCard.appendChild(heroTop);

    const heroActions = document.createElement("div");
    heroActions.className = "study-hero-actions-grid";

    const importPdfHeroBtn = document.createElement("button");
    importPdfHeroBtn.type = "button";
    importPdfHeroBtn.className = "study-hero-grid-btn";
    importPdfHeroBtn.textContent = "导入本地 PDF";
    importPdfHeroBtn.addEventListener("click", function () {
      batchPdfInput.click();
    });

    const addManualBtn = document.createElement("button");
    addManualBtn.type = "button";
    addManualBtn.className = "study-hero-grid-btn";
    addManualBtn.textContent = "手动录入 / 共享包";
    addManualBtn.addEventListener("click", function () {
      openStudyToolsModal(function () {
        pkgImportInput.click();
      });
    });

    const lawCardBtn = document.createElement("button");
    lawCardBtn.type = "button";
    lawCardBtn.className = "study-hero-grid-btn";
    lawCardBtn.textContent = "执法速查卡";
    lawCardBtn.addEventListener("click", function () {
      if (App.Modules && App.Modules["law-cards"]) {
        App.Modules["law-cards"].openLawCardsModal();
      }
    });

    const exportSummaryPdfBtn = document.createElement("button");
    exportSummaryPdfBtn.type = "button";
    exportSummaryPdfBtn.className = "study-hero-grid-btn";
    exportSummaryPdfBtn.textContent = "导出汇总 PDF";
    exportSummaryPdfBtn.addEventListener("click", function () {
      const currentList = filterDocs(getDocs(), {
        category: filterCategory,
        status: filterStatus,
        keyword: searchKeyword
      });
      const subTitle =
        filterCategory !== "全部" ? "路政工作台 · " + filterCategory + "汇总" : "路政工作台 · 文件通知汇总";
      exportDocsToPrintPdf(currentList, subTitle);
    });

    heroActions.appendChild(importPdfHeroBtn);
    heroActions.appendChild(addManualBtn);
    heroActions.appendChild(exportSummaryPdfBtn);
    heroActions.appendChild(lawCardBtn);
    heroCard.appendChild(heroActions);
    wrap.appendChild(heroCard);

    // 2. 搜索与分类筛选紧凑卡片
    const filterCard = document.createElement("section");
    filterCard.className = "card study-filter-card";

    const searchWrap = document.createElement("div");
    searchWrap.className = "study-search-wrap";
    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.className = "form-control study-search-input";
    searchInput.placeholder = "搜索标题、文号、正文或笔记...";
    searchInput.value = searchKeyword;
    const clearSearchBtn = document.createElement("button");
    clearSearchBtn.type = "button";
    clearSearchBtn.className = "study-search-clear";
    clearSearchBtn.setAttribute("aria-label", "清空搜索");
    clearSearchBtn.textContent = "×";
    clearSearchBtn.style.display = searchKeyword ? "inline-flex" : "none";
    clearSearchBtn.addEventListener("click", function () {
      searchKeyword = "";
      searchInput.value = "";
      clearSearchBtn.style.display = "none";
      renderList();
      try { searchInput.focus(); } catch (_) {}
    });
    searchInput.addEventListener("input", function () {
      searchKeyword = searchInput.value;
      clearSearchBtn.style.display = searchKeyword ? "inline-flex" : "none";
      renderList();
    });
    searchWrap.appendChild(searchInput);
    searchWrap.appendChild(clearSearchBtn);
    filterCard.appendChild(searchWrap);

    const pdfRetry = document.createElement("button");
    pdfRetry.type = "button";
    pdfRetry.className = "btn btn-sm btn-outline study-pdf-retry";
    pdfRetry.hidden = true;
    pdfRetry.style.display = "none";
    function loadPdfIndex() {
      pdfRetry.hidden = true;
      pdfRetry.style.display = "none";
      ensurePdfTextCache(function () {
        if (searchKeyword.trim()) renderList();
      }, function (error) {
        pdfRetry.textContent = error && error.name === "FileStoreBlocked"
          ? "检测到其他标签页占用文件库，请关闭后点击重试"
          : ((error && error.message) || "PDF 全文索引暂不可用") + " · 点击重试";
        pdfRetry.hidden = false;
        pdfRetry.style.display = "inline-flex";
      });
    }
    pdfRetry.addEventListener("click", loadPdfIndex);
    filterCard.appendChild(pdfRetry);
    loadPdfIndex();

    const catRow = document.createElement("div");
    catRow.className = "study-cat-strip";
    ["全部"].concat(getStudyCategories()).forEach(function (cat) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn" + (filterCategory === cat ? " is-active" : "");
      btn.textContent = cat;
      btn.addEventListener("click", function () {
        filterCategory = cat;
        App.renderCurrentTab();
      });
      catRow.appendChild(btn);
    });
    filterCard.appendChild(catRow);

    const stRow = document.createElement("div");
    stRow.className = "study-status-seg";
    ["全部", "未学", "已学", "收藏"].forEach(function (st) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "study-status-seg-btn" + (filterStatus === st ? " is-active" : "");
      btn.textContent = st;
      btn.addEventListener("click", function () {
        filterStatus = st;
        App.renderCurrentTab();
      });
      stRow.appendChild(btn);
    });
    filterCard.appendChild(stRow);

    const storageBadge = document.createElement("div");
    storageBadge.className = "text-muted study-storage-line";
    storageBadge.textContent = "本机离线 PDF：统计中…";
    if (App.FileStore && App.FileStore.getStorageStats) {
      App.FileStore.getStorageStats().then(function (st) {
        storageBadge.textContent =
          "本机离线 PDF：" + st.count + " 份（" + App.FileStore.formatBytes(st.totalBytes) + "）";
      });
    } else {
      storageBadge.textContent = "当前环境不支持离线 PDF 存储";
    }
    filterCard.appendChild(storageBadge);
    wrap.appendChild(filterCard);

    // 3. 文件列表容器
    const listWrap = document.createElement("div");
    listWrap.className = "section-stack";
    wrap.appendChild(listWrap);

    function renderList() {
      listWrap.textContent = "";
      const filtered = filterDocs(getDocs(), {
        category: filterCategory,
        status: filterStatus,
        keyword: searchKeyword
      });

      if (docs.length === 0) {
        const empty = App.UI.createEmptyState(
          "暂无路政学习文件",
          "点击上方「导入本地 PDF（可多选）」或右下角 + 按钮，即可把红头文件 PDF 离线存入本机，断网也能随时查阅、记笔记与打卡。"
        );
        const quickBtn = document.createElement("button");
        quickBtn.type = "button";
        quickBtn.className = "btn btn-primary";
        quickBtn.style.marginTop = "12px";
        quickBtn.textContent = "+ 立即导入本地 PDF";
        quickBtn.addEventListener("click", function () {
          batchPdfInput.click();
        });
        empty.appendChild(quickBtn);
        listWrap.appendChild(empty);
        return;
      }

      if (filtered.length === 0) {
        listWrap.appendChild(
          App.UI.createEmptyState("没有匹配的学习文件", "可切换分类/状态筛选或清空搜索关键词后查看。")
        );
        return;
      }

      filtered.forEach(function (doc) {
        const card = document.createElement("article");
        card.className = "card study-doc-card" + (doc.studied ? " is-studied" : "");

        const head = document.createElement("div");
        head.className = "card-header";

        const badgeGroup = document.createElement("div");
        badgeGroup.className = "badge-row";
        badgeGroup.appendChild(App.UI.createBadge(doc.category || CATEGORIES[0], "primary"));
        if (doc.fileId) {
          badgeGroup.appendChild(App.UI.createBadge("离线 PDF", "success"));
        } else if (doc.fileName) {
          badgeGroup.appendChild(App.UI.createBadge("待绑本机 PDF", "warning"));
        }
        if (doc.studied) {
          badgeGroup.appendChild(
            App.UI.createBadge("已学" + (doc.studiedAt ? " · " + doc.studiedAt : ""), "success")
          );
        }

        const starBtn = document.createElement("button");
        starBtn.type = "button";
        starBtn.className = "study-star-btn" + (doc.starred ? " is-starred" : "");
        starBtn.setAttribute("aria-label", doc.starred ? "取消重点收藏" : "加入重点收藏");
        starBtn.textContent = doc.starred ? "★ 已收藏" : "☆ 收藏";
        starBtn.addEventListener("click", function () {
          doc.starred = !doc.starred;
          doc.updatedAt = Date.now();
          App.commitData();
          App.UI.showToast(doc.starred ? "已置顶收藏" : "已取消收藏", "info");
        });

        head.appendChild(badgeGroup);
        head.appendChild(starBtn);
        card.appendChild(head);

        const titleEl = document.createElement("h3");
        titleEl.className = "card-title study-doc-title";
        titleEl.appendChild(buildHighlightedFragment(doc.title || "未命名文件", searchKeyword));
        card.appendChild(titleEl);

        const metaParts = [];
        if (doc.docNo) {
          metaParts.push("文号：" + doc.docNo);
        }
        if (doc.fileName) {
          const sizeStr = doc.fileSize && App.FileStore ? " · " + App.FileStore.formatBytes(doc.fileSize) : "";
          metaParts.push("附件：" + doc.fileName + sizeStr);
        }
        if (metaParts.length > 0) {
          const meta = document.createElement("div");
          meta.className = "card-meta";
          meta.style.marginTop = "4px";
          metaParts.forEach(function (txt) {
            const sp = document.createElement("span");
            sp.appendChild(buildHighlightedFragment(txt, searchKeyword));
            meta.appendChild(sp);
          });
          card.appendChild(meta);
        }

        if (doc.summary) {
          const sumEl = document.createElement("p");
          sumEl.className = "card-note study-summary-text";
          sumEl.appendChild(buildHighlightedFragment("要点：" + doc.summary, searchKeyword));
          card.appendChild(sumEl);
        }

        if (doc.note) {
          const noteEl = document.createElement("div");
          noteEl.className = "study-note-box";
          noteEl.appendChild(buildHighlightedFragment("实操笔记：" + doc.note, searchKeyword));
          card.appendChild(noteEl);
        }

        // PDF 全文检索命中结果预览区（显示命中页码、命中次数、前后约30字高亮摘要；默认展示前3条可展开）
        const kwTrimmed = searchKeyword.trim();
        if (
          kwTrimmed &&
          doc.fileId &&
          pdfIndexCache[doc.fileId] &&
          App.PdfParser &&
          typeof App.PdfParser.searchIndexedDoc === "function"
        ) {
          const hitRes = App.PdfParser.searchIndexedDoc(pdfIndexCache[doc.fileId], kwTrimmed, { radius: 30 });
          if (hitRes && hitRes.totalHits > 0 && hitRes.matches.length > 0) {
            const panel = document.createElement("div");
            panel.className = "study-hit-panel";

            const hitHead = document.createElement("div");
            hitHead.className = "study-hit-head";
            const hitSummary = document.createElement("span");
            hitSummary.textContent = "PDF 全文命中（共 " + hitRes.totalHits + " 处）";
            hitHead.appendChild(hitSummary);
            panel.appendChild(hitHead);

            const hitList = document.createElement("div");
            hitList.className = "section-stack";
            hitList.style.gap = "6px";
            panel.appendChild(hitList);

            let expandedHits = false;
            const DEFAULT_VISIBLE = 3;
            const moreBtn = document.createElement("button");
            moreBtn.type = "button";
            moreBtn.className = "btn btn-sm btn-outline";

            function renderHits() {
              hitList.textContent = "";
              const visible = expandedHits ? hitRes.matches : hitRes.matches.slice(0, DEFAULT_VISIBLE);
              visible.forEach(function (m) {
                const row = document.createElement("div");
                row.className = "study-hit-item";
                const pagePill = document.createElement("span");
                pagePill.className = "study-hit-page";
                pagePill.textContent = "第 " + m.pageNum + " 页";
                row.appendChild(pagePill);
                row.appendChild(buildHighlightedFragment(m.snippet, kwTrimmed));
                hitList.appendChild(row);
              });
              if (hitRes.matches.length > DEFAULT_VISIBLE) {
                moreBtn.hidden = false;
                moreBtn.textContent = expandedHits
                  ? "收起命中结果"
                  : "展开更多（还有 " + (hitRes.matches.length - DEFAULT_VISIBLE) + " 条）";
              } else {
                moreBtn.hidden = true;
              }
            }

            moreBtn.addEventListener("click", function () {
              expandedHits = !expandedHits;
              renderHits();
            });
            renderHits();
            if (hitRes.matches.length > DEFAULT_VISIBLE) {
              panel.appendChild(moreBtn);
            }
            card.appendChild(panel);
          }
        }

        const actions = document.createElement("div");
        actions.className = "card-actions";

        if (doc.fileId) {
          const viewBtn = document.createElement("button");
          viewBtn.type = "button";
          viewBtn.className = "btn btn-sm btn-primary";
          viewBtn.textContent = "查看 PDF";
          viewBtn.addEventListener("click", function () {
            openPdfViewerModal(doc);
          });
          actions.appendChild(viewBtn);
        } else {
          const bindBtn = document.createElement("button");
          bindBtn.type = "button";
          bindBtn.className = "btn btn-sm btn-secondary";
          bindBtn.textContent = "绑定本地 PDF";
          bindBtn.addEventListener("click", function () {
            openDocModal(doc, null);
          });
          actions.appendChild(bindBtn);
        }

        const studyBtn = document.createElement("button");
        studyBtn.type = "button";
        studyBtn.className = doc.studied ? "btn btn-sm btn-outline" : "btn btn-sm btn-secondary";
        studyBtn.textContent = doc.studied ? "取消已学" : "标记已学";
        studyBtn.addEventListener("click", function () {
          toggleStudied(doc);
        });
        actions.appendChild(studyBtn);

        const copyRecBtn = document.createElement("button");
        copyRecBtn.type = "button";
        copyRecBtn.className = "btn btn-sm btn-outline";
        copyRecBtn.textContent = "复制学习记录";
        copyRecBtn.addEventListener("click", function () {
          App.Utils.copyText(buildStudyRecordText(doc)).then(function (ok) {
            App.UI.showToast(ok ? "已复制学习记录，可直接用于班组学习台账" : "复制失败", ok ? "success" : "error");
          });
        });
        actions.appendChild(copyRecBtn);

        const exportCardPdfBtn = document.createElement("button");
        exportCardPdfBtn.type = "button";
        exportCardPdfBtn.className = "btn btn-sm btn-outline";
        exportCardPdfBtn.textContent = "导出 PDF";
        exportCardPdfBtn.addEventListener("click", function () {
          exportDocsToPrintPdf([doc], "路政工作台 · 文件通知");
        });
        actions.appendChild(exportCardPdfBtn);

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline";
        editBtn.textContent = "编辑";
        editBtn.addEventListener("click", function () {
          openDocModal(doc, null);
        });
        actions.appendChild(editBtn);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-sm btn-danger-outline";
        delBtn.textContent = "删除";
        delBtn.addEventListener("click", function () {
          App.UI.confirmDialog("删除学习文件", "确认删除「" + doc.title + "」及其本机离线 PDF 吗？删除后无法恢复。", {
            confirmText: "删除",
            danger: true
          }).then(function (confirmed) {
            if (!confirmed) {
              return;
            }
            const fileId = doc.fileId;
            App.getData().studyDocs = getDocs().filter(function (x) {
              return x.id !== doc.id;
            });
            if (fileId) {
              delete pdfIndexCache[fileId];
              if (App.FileStore) {
                App.FileStore.deleteFile(fileId);
              }
            }
            App.commitData();
            App.UI.showToast("已删除学习文件", "info");
          });
        });
        actions.appendChild(delBtn);

        card.appendChild(actions);
        listWrap.appendChild(card);
      });
    }

    renderList();
    container.appendChild(wrap);
  }

  /**
   * 打开学习资料工具弹窗（手动录入纯文本法规 / 导出学习包共享 / 导入同事分享的学习包）。
   * @param {Function} onTriggerImportPkg - 触发选择 JSON 文件的回调
   * @returns {void}
   */
  function openStudyToolsModal(onTriggerImportPkg) {
    const body = document.createElement("div");
    body.className = "section-stack";

    const manualBtn = document.createElement("button");
    manualBtn.type = "button";
    manualBtn.className = "btn btn-primary btn-block";
    manualBtn.textContent = "+ 手动录入文件 / 粘贴条款文字";

    const exportPkgBtn = document.createElement("button");
    exportPkgBtn.type = "button";
    exportPkgBtn.className = "btn btn-secondary btn-block";
    exportPkgBtn.textContent = "导出学习资料包 JSON（分享给同事）";

    const importPkgBtn = document.createElement("button");
    importPkgBtn.type = "button";
    importPkgBtn.className = "btn btn-outline btn-block";
    importPkgBtn.textContent = "导入同事分享的学习资料包 JSON";

    const tip = document.createElement("p");
    tip.className = "text-muted";
    tip.style.margin = "0";
    tip.textContent =
      "说明：学习资料包 JSON 仅包含文件目录、文号、核心要点与实操笔记，便于微信群秒发共享；PDF 原文附件独立保存在各自手机的离线存储中。";

    body.appendChild(manualBtn);
    body.appendChild(exportPkgBtn);
    body.appendChild(importPkgBtn);
    body.appendChild(tip);

    const footer = document.createElement("button");
    footer.type = "button";
    footer.className = "btn btn-outline";
    footer.textContent = "关闭";

    const close = App.UI.openModal({
      title: "学习资料管理与共享",
      bodyEl: body,
      footerEl: footer
    });

    footer.addEventListener("click", close);
    manualBtn.addEventListener("click", function () {
      close();
      openDocModal(null, null);
    });
    exportPkgBtn.addEventListener("click", function () {
      const docs = getDocs();
      if (docs.length === 0) {
        App.UI.showToast("当前暂无可导出的学习资料", "warning");
        return;
      }
      const payload = buildStudyPackagePayload(docs);
      const stamp = App.Utils.formatDateOnly(new Date());
      App.Utils.triggerBlobDownload(
        JSON.stringify(payload, null, 2),
        "路政学习资料包_" + stamp + ".json",
        "application/json;charset=utf-8"
      );
      App.UI.showToast("已导出 " + docs.length + " 份学习资料包 JSON", "success");
    });
    importPkgBtn.addEventListener("click", function () {
      close();
      if (typeof onTriggerImportPkg === "function") {
        onTriggerImportPkg();
      }
    });
  }

  /**
   * 返回「文件通知」Tab 下的右下角悬浮 + 按钮配置。
   * @returns {{label: string, action: Function}} FAB 配置
   */
  function getFabConfig() {
    return {
      label: "添加文件",
      action: function () {
        openDocModal(null, null);
      }
    };
  }

  App.Modules = App.Modules || {};
  App.Modules.study = {
    CATEGORIES: CATEGORIES,
    render: render,
    getFabConfig: getFabConfig,
    openDocModal: openDocModal,
    filterDocs: filterDocs,
    buildStudyRecordText: buildStudyRecordText,
    buildStudyPackagePayload: buildStudyPackagePayload,
    mergeStudyPackageJson: mergeStudyPackageJson,
    exportDocsToPrintPdf: exportDocsToPrintPdf
  };
})(window);
