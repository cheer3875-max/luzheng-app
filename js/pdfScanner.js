(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 仅在首次点击「生成并归档 PDF」时按需动态加载 jsPDF，不影响首页首屏速度
  const JSPDF_VERSION = "2.5.1";
  const JSPDF_SCRIPT_URL =
    "https://cdn.jsdelivr.net/npm/jspdf@" + JSPDF_VERSION + "/dist/jspdf.umd.min.js";
  const MAX_EDGE = 1600;
  const JPEG_QUALITY = 0.75;
  const MAX_PAGES = 10;
  const A4_WIDTH_MM = 210;
  const A4_HEIGHT_MM = 297;
  const A4_MARGIN_MM = 8;

  /** @type {Promise<Function> | null} */
  let jspdfLoadPromise = null;

  /**
   * 按需动态加载 jsPDF UMD 脚本。
   * @returns {Promise<Function>} jsPDF 构造函数
   */
  function loadJsPdf() {
    if (global.jspdf && typeof global.jspdf.jsPDF === "function") {
      return Promise.resolve(global.jspdf.jsPDF);
    }
    if (jspdfLoadPromise) {
      return jspdfLoadPromise;
    }

    jspdfLoadPromise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = JSPDF_SCRIPT_URL;
      script.async = true;
      script.crossOrigin = "anonymous";

      script.onload = function () {
        const ctor = global.jspdf && global.jspdf.jsPDF;
        if (typeof ctor !== "function") {
          jspdfLoadPromise = null;
          reject(new Error("jsPDF 加载异常，请稍后重试"));
          return;
        }
        resolve(ctor);
      };

      script.onerror = function () {
        jspdfLoadPromise = null;
        reject(new Error("无法加载 jsPDF 生成引擎，请检查网络连接（首次使用需联网加载）"));
      };

      document.head.appendChild(script);
    });

    return jspdfLoadPromise;
  }

  /**
   * 清洗文件名，移除系统非法字符并确保以 .pdf 结尾。
   * @param {string} rawName - 原始文件名
   * @returns {string} 合法 PDF 文件名
   */
  function sanitizePdfFileName(rawName) {
    const cleaned = String(rawName || "")
      .replace(/[\\/:*?"<>|\r\n]+/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    const base = cleaned || "整改通知书";
    return /\.pdf$/i.test(base) ? base : base + ".pdf";
  }

  /**
   * 根据施工点桩号/名称生成默认归档文件名：YYYYMMDD_桩号或施工点_整改通知书.pdf。
   * @param {{stake?: string, title?: string}} site - 施工点对象
   * @param {Date} [nowDate=new Date()] - 当前日期
   * @returns {string} 默认文件名
   */
  function buildDefaultRectifyFileName(site, nowDate) {
    const d = nowDate instanceof Date ? nowDate : new Date();
    const pad = function (n) {
      return String(n).padStart(2, "0");
    };
    const datePart = String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate());
    const sitePart = (site && (site.stake || site.title)) ? String(site.stake || site.title).slice(0, 24) : "施工点";
    return sanitizePdfFileName(datePart + "_" + sitePart + "_整改通知书.pdf");
  }

  /**
   * 计算图片在 A4 页面（带页边距）内等比自适应居中的绘制区域。
   * @param {number} imgW - 图片像素宽
   * @param {number} imgH - 图片像素高
   * @param {number} [pageW=210] - 页面宽（mm）
   * @param {number} [pageH=297] - 页面高（mm）
   * @param {number} [margin=8] - 页边距（mm）
   * @returns {{x: number, y: number, w: number, h: number}} A4 内绘制矩形
   */
  function calcA4FitRect(imgW, imgH, pageW, pageH, margin) {
    const pw = typeof pageW === "number" ? pageW : A4_WIDTH_MM;
    const ph = typeof pageH === "number" ? pageH : A4_HEIGHT_MM;
    const m = typeof margin === "number" ? margin : A4_MARGIN_MM;
    const availW = Math.max(10, pw - m * 2);
    const availH = Math.max(10, ph - m * 2);
    const w = Math.max(1, Number(imgW) || 1);
    const h = Math.max(1, Number(imgH) || 1);
    const scale = Math.min(availW / w, availH / h);
    const drawW = w * scale;
    const drawH = h * scale;
    return {
      x: (pw - drawW) / 2,
      y: (ph - drawH) / 2,
      w: drawW,
      h: drawH
    };
  }

  /**
   * 将 File/Blob 解码为 HTMLImageElement。
   * @param {Blob} blob - 图片对象
   * @returns {Promise<HTMLImageElement>} 图片元素
   */
  function loadImageElement(blob) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("读取图片失败，请确认照片格式正确"));
      };
      img.src = url;
    });
  }

  /**
   * 文档增强像素滤镜：提亮白底、压暗黑字，模拟扫描仪效果，同时保留红色公章色彩。
   * @param {CanvasRenderingContext2D} ctx - 2D 上下文
   * @param {number} width - 画布宽
   * @param {number} height - 画布高
   * @returns {void}
   */
  function applyDocumentEnhanceFilter(ctx, width, height) {
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const contrast = 1.38;
    const brightness = 16;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      // 识别红色公章 / 红印像素：红通道明显高于绿蓝通道时保留饱和度
      const isRedSeal = r > 120 && r - g > 36 && r - b > 36;
      if (isRedSeal) {
        d[i] = Math.min(255, Math.round(r * 1.12));
        d[i + 1] = Math.max(0, Math.round(g * 0.85));
        d[i + 2] = Math.max(0, Math.round(b * 0.85));
        continue;
      }

      const nr = (r - 128) * contrast + 128 + brightness;
      const ng = (g - 128) * contrast + 128 + brightness;
      const nb = (b - 128) * contrast + 128 + brightness;

      // 接近纸张底色的亮像素轻度拉白，保持文字边缘清晰
      const lum = (nr + ng + nb) / 3;
      if (lum > 208) {
        d[i] = Math.min(255, Math.round(nr * 0.35 + 255 * 0.65));
        d[i + 1] = Math.min(255, Math.round(ng * 0.35 + 255 * 0.65));
        d[i + 2] = Math.min(255, Math.round(nb * 0.35 + 255 * 0.65));
      } else {
        d[i] = Math.max(0, Math.min(255, Math.round(nr)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(ng)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(nb)));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  /**
   * 渲染单页扫描图片：按旋转角度与长边≤1600px等比缩放，可选文档增强并导出 JPEG DataURL。
   * @param {{file: File|Blob, rotation?: number}} pageItem - 页面对象
   * @param {{enhance?: boolean, maxEdge?: number, quality?: number}} [opts] - 渲染参数
   * @returns {Promise<{dataUrl: string, width: number, height: number}>} JPEG 结果与实际宽高
   */
  function renderPageToJpegDataUrl(pageItem, opts) {
    const cfg = opts || {};
    const maxEdge = cfg.maxEdge || MAX_EDGE;
    const quality = typeof cfg.quality === "number" ? cfg.quality : JPEG_QUALITY;
    const enhance = Boolean(cfg.enhance);
    const rotation = ((Number(pageItem.rotation) || 0) % 360 + 360) % 360;
    const swap = rotation === 90 || rotation === 270;

    return loadImageElement(pageItem.file).then(function (img) {
      const natW = img.naturalWidth || img.width || 1;
      const natH = img.naturalHeight || img.height || 1;
      const longest = Math.max(natW, natH);
      const scale = longest > maxEdge ? maxEdge / longest : 1;
      const drawW = Math.max(1, Math.round(natW * scale));
      const drawH = Math.max(1, Math.round(natH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = swap ? drawH : drawW;
      canvas.height = swap ? drawW : drawH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("当前浏览器不支持 Canvas 图像处理");
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      if (enhance) {
        applyDocumentEnhanceFilter(ctx, canvas.width, canvas.height);
      }

      return {
        dataUrl: canvas.toDataURL("image/jpeg", quality),
        width: canvas.width,
        height: canvas.height
      };
    });
  }

  /**
   * 使用 jsPDF 将多页图片合成为标准 A4（210mm × 297mm）PDF Blob。
   * @param {Array<{file: File|Blob, rotation?: number}>} pages - 扫描页数组（1~10页）
   * @param {{enhance?: boolean, onProgress?: (cur: number, total: number, msg: string) => void}} [opts] - 合成参数
   * @returns {Promise<Blob>} 生成的 PDF Blob
   */
  function buildA4PdfBlob(pages, opts) {
    const cfg = opts || {};
    const onProgress = typeof cfg.onProgress === "function" ? cfg.onProgress : null;
    if (!Array.isArray(pages) || pages.length === 0) {
      return Promise.reject(new Error("请至少添加 1 页照片"));
    }

    if (onProgress) {
      onProgress(0, pages.length, "正在加载 PDF 合成引擎…");
    }

    return loadJsPdf().then(function (JsPDFCtor) {
      const pdf = new JsPDFCtor({
        orientation: "portrait",
        unit: "mm",
        format: "a4"
      });

      let chain = Promise.resolve();
      pages.forEach(function (pageItem, idx) {
        chain = chain.then(function () {
          if (onProgress) {
            onProgress(idx + 1, pages.length, "正在合成第 " + (idx + 1) + " / " + pages.length + " 页…");
          }
          return renderPageToJpegDataUrl(pageItem, { enhance: cfg.enhance }).then(function (rendered) {
            if (idx > 0) {
              pdf.addPage("a4", "portrait");
            }
            const rect = calcA4FitRect(rendered.width, rendered.height, A4_WIDTH_MM, A4_HEIGHT_MM, A4_MARGIN_MM);
            pdf.addImage(rendered.dataUrl, "JPEG", rect.x, rect.y, rect.w, rect.h, undefined, "FAST");
          });
        });
      });

      return chain.then(function () {
        return pdf.output("blob");
      });
    });
  }

  App.PdfScanner = {
    JSPDF_VERSION: JSPDF_VERSION,
    MAX_EDGE: MAX_EDGE,
    JPEG_QUALITY: JPEG_QUALITY,
    MAX_PAGES: MAX_PAGES,
    A4_WIDTH_MM: A4_WIDTH_MM,
    A4_HEIGHT_MM: A4_HEIGHT_MM,
    loadJsPdf: loadJsPdf,
    sanitizePdfFileName: sanitizePdfFileName,
    buildDefaultRectifyFileName: buildDefaultRectifyFileName,
    calcA4FitRect: calcA4FitRect,
    renderPageToJpegDataUrl: renderPageToJpegDataUrl,
    buildA4PdfBlob: buildA4PdfBlob
  };
})(window);
