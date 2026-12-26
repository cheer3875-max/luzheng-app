(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 仅在首次解析 PDF 时动态拉取 PDF.js，避免拖慢工作台首屏加载
  const PDFJS_VERSION = "3.11.174";
  const PDFJS_SCRIPT_URL =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VERSION + "/build/pdf.min.js";
  const PDFJS_WORKER_URL =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VERSION + "/build/pdf.worker.min.js";

  /** @type {Promise<object> | null} */
  let pdfjsLoadPromise = null;

  /**
   * 按需动态加载 pdfjs-dist（含 worker 配置）。
   * @returns {Promise<object>} window.pdfjsLib 实例
   */
  function loadPdfJs() {
    if (global.pdfjsLib && typeof global.pdfjsLib.getDocument === "function") {
      if (global.pdfjsLib.GlobalWorkerOptions && !global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      }
      return Promise.resolve(global.pdfjsLib);
    }
    if (pdfjsLoadPromise) {
      return pdfjsLoadPromise;
    }

    pdfjsLoadPromise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = PDFJS_SCRIPT_URL;
      script.async = true;
      script.crossOrigin = "anonymous";

      script.onload = function () {
        const lib = global.pdfjsLib;
        if (!lib || typeof lib.getDocument !== "function") {
          pdfjsLoadPromise = null;
          reject(new Error("PDF.js 加载异常，请检查网络或稍后重试"));
          return;
        }
        if (lib.GlobalWorkerOptions) {
          lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
        }
        resolve(lib);
      };

      script.onerror = function () {
        pdfjsLoadPromise = null;
        reject(new Error("无法从 CDN 加载 PDF.js 解析引擎（当前可能处于离线状态）"));
      };

      document.head.appendChild(script);
    });

    return pdfjsLoadPromise;
  }

  /**
   * 统计字符串中有效非空白字符数量，用于判断是否为扫描件/图片版 PDF。
   * @param {string} text - 页面或全文文本
   * @returns {number} 有效字符数
   */
  function countEffectiveChars(text) {
    return String(text || "").replace(/\s+/g, "").length;
  }

  /**
   * 使用 PDF.js 逐页提取文字版 PDF 的纯文本内容。
   * @param {File|Blob} file - PDF 文件对象
   * @param {{onProgress?: (current: number, total: number, message: string) => void}} [opts] - 进度回调
   * @returns {Promise<{pageCount: number, pages: Array<{pageNum: number, text: string}>, totalChars: number, isLikelyScanned: boolean}>} 解析结果
   */
  function parsePdfPages(file, opts) {
    const onProgress = opts && typeof opts.onProgress === "function" ? opts.onProgress : null;
    if (!file || typeof file.arrayBuffer !== "function") {
      return Promise.reject(new Error("无效的 PDF 文件对象"));
    }

    return Promise.all([loadPdfJs(), file.arrayBuffer()]).then(function (results) {
      const pdfjsLib = results[0];
      const buffer = results[1];
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });

      return loadingTask.promise.then(function (pdfDoc) {
        const pageCount = Number(pdfDoc.numPages) || 0;
        const pages = [];
        let totalChars = 0;

        let chain = Promise.resolve();
        for (let p = 1; p <= pageCount; p += 1) {
          (function (pageNum) {
            chain = chain.then(function () {
              if (onProgress) {
                onProgress(pageNum, pageCount, "正在解析第 " + pageNum + " / " + pageCount + " 页…");
              }
              return pdfDoc.getPage(pageNum).then(function (page) {
                return page.getTextContent().then(function (content) {
                  const items = (content && Array.isArray(content.items) ? content.items : []);
                  const pageText = items
                    .map(function (it) {
                      return it && typeof it.str === "string" ? it.str : "";
                    })
                    .join(" ")
                    .replace(/\s+/g, " ")
                    .trim();
                  pages.push({ pageNum: pageNum, text: pageText });
                  totalChars += countEffectiveChars(pageText);
                });
              });
            });
          })(p);
        }

        return chain.then(function () {
          const avgChars = pageCount > 0 ? totalChars / pageCount : 0;
          const isLikelyScanned = pageCount === 0 || avgChars < 10;
          if (typeof pdfDoc.destroy === "function") {
            try {
              pdfDoc.destroy();
            } catch (_) {
              // 忽略销毁异常
            }
          }
          return {
            pageCount: pageCount,
            pages: pages,
            totalChars: totalChars,
            isLikelyScanned: isLikelyScanned
          };
        });
      });
    });
  }

  /**
   * 在已建立的 PDF 分页索引（pdf_text_index）中检索关键词，返回总命中次数及每处前后约 30 字摘要。
   * @param {{fileId?: string, fileName?: string, pageCount?: number, pages?: Array<{pageNum: number, text: string}>}} indexRec - 索引记录
   * @param {string} keyword - 检索关键词（支持空格分词，多词时需全部出现在该文档中）
   * @param {{radius?: number, maxMatches?: number}} [opts] - 摘要截取参数
   * @returns {{totalHits: number, matches: Array<{pageNum: number, snippet: string}>}} 命中结果
   */
  function searchIndexedDoc(indexRec, keyword, opts) {
    const cfg = opts || {};
    const radius = typeof cfg.radius === "number" && cfg.radius > 0 ? cfg.radius : 30;
    const maxMatches = typeof cfg.maxMatches === "number" && cfg.maxMatches > 0 ? cfg.maxMatches : 30;
    const terms = String(keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    if (!indexRec || !Array.isArray(indexRec.pages) || terms.length === 0) {
      return { totalHits: 0, matches: [] };
    }

    // 多词检索时先校验全文是否覆盖所有词
    const allTextLower = indexRec.pages
      .map(function (p) {
        return p && p.text ? String(p.text) : "";
      })
      .join("\n")
      .toLowerCase();
    const allMatched = terms.every(function (kw) {
      return allTextLower.indexOf(kw) !== -1;
    });
    if (!allMatched) {
      return { totalHits: 0, matches: [] };
    }

    const matches = [];
    let totalHits = 0;

    indexRec.pages.forEach(function (page) {
      if (!page || typeof page.text !== "string" || !page.text) {
        return;
      }
      const text = page.text;
      const lower = text.toLowerCase();
      const pageNum = Number(page.pageNum) || 1;

      terms.forEach(function (kw) {
        let fromIdx = 0;
        while (fromIdx < lower.length) {
          const hitIdx = lower.indexOf(kw, fromIdx);
          if (hitIdx === -1) {
            break;
          }
          totalHits += 1;
          if (matches.length < maxMatches) {
            const start = Math.max(0, hitIdx - radius);
            const end = Math.min(text.length, hitIdx + kw.length + radius);
            const snippet =
              (start > 0 ? "…" : "") +
              text.slice(start, end).trim() +
              (end < text.length ? "…" : "");
            matches.push({
              pageNum: pageNum,
              snippet: snippet
            });
          }
          fromIdx = hitIdx + Math.max(1, kw.length);
        }
      });
    });

    return {
      totalHits: totalHits,
      matches: matches
    };
  }

  App.PdfParser = {
    PDFJS_VERSION: PDFJS_VERSION,
    loadPdfJs: loadPdfJs,
    countEffectiveChars: countEffectiveChars,
    parsePdfPages: parsePdfPages,
    searchIndexedDoc: searchIndexedDoc
  };
})(window);
