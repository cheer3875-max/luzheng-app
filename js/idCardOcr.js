(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  // 仅在用户主动点击「本地识别填表 (OCR)」时动态按需加载 Tesseract.js，不拖慢首页速度
  const TESSERACT_CDN_URL =
    "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

  /** @type {Promise<object> | null} */
  let tesseractLoadPromise = null;

  /**
   * 校验并解析 18 位中国居民身份证号，自动推算性别与年龄。
   * - 第 17 位奇数为男，偶数为女
   * - 年龄按当前年份减去出生年份估算
   * @param {string} rawId - 输入的身份证号
   * @param {Date} [nowDate] - 可选基准日期（便于测试）
   * @returns {{valid: boolean, idNo: string, gender: string, age: number | null, birthYear: number | null}}
   */
  function parseIdCardInfo(rawId, nowDate) {
    const clean = String(rawId || "").replace(/\s+/g, "").toUpperCase();
    if (!/^\d{17}[\dX]$/.test(clean)) {
      return { valid: false, idNo: clean, gender: "", age: null, birthYear: null };
    }
    const birthYear = parseInt(clean.slice(6, 10), 10);
    const birthMonth = parseInt(clean.slice(10, 12), 10);
    const birthDay = parseInt(clean.slice(12, 14), 10);
    const now = nowDate instanceof Date ? nowDate : new Date();
    const curYear = now.getFullYear();

    if (
      !Number.isFinite(birthYear) ||
      birthYear < 1900 ||
      birthYear > curYear ||
      birthMonth < 1 ||
      birthMonth > 12 ||
      birthDay < 1 ||
      birthDay > 31
    ) {
      return { valid: false, idNo: clean, gender: "", age: null, birthYear: null };
    }

    const genderDigit = parseInt(clean.charAt(16), 10);
    const gender = genderDigit % 2 === 1 ? "男" : "女";
    const age = Math.max(0, curYear - birthYear);

    return {
      valid: true,
      idNo: clean,
      gender: gender,
      age: age,
      birthYear: birthYear
    };
  }

  /**
   * 从 OCR 识别出的原始中文文本中尽量提取 18 位身份证号、姓名和住址。
   * @param {string} rawText - Tesseract 返回的文本
   * @returns {{idNo: string, name: string, address: string, gender: string, age: number | null}}
   */
  function parseOcrIdFields(rawText) {
    const text = String(rawText || "");
    const normalized = text.replace(/[|｜丨]/g, "1").replace(/\r/g, "\n");

    let idNo = "";
    const idMatch = normalized.replace(/\s+/g, "").match(/\d{17}[\dXx]/);
    if (idMatch) {
      idNo = idMatch[0].toUpperCase();
    }

    let name = "";
    const nameMatch = normalized.match(/姓\s*名[:：\s]*([\u4e00-\u9fa5·]{2,6})/);
    if (nameMatch && nameMatch[1]) {
      name = nameMatch[1].trim();
    }

    let address = "";
    const addrMatch = normalized.match(
      /(?:住\s*址|地\s*址)[:：\s]*([\u4e00-\u9fa50-9A-Za-z\-—（）()号室楼村镇区市省县路街\s]{4,60})/
    );
    if (addrMatch && addrMatch[1]) {
      address = addrMatch[1]
        .split(/\n/)[0]
        .replace(/公民身份号码.*/, "")
        .replace(/\s+/g, "")
        .trim();
    }

    const derived = parseIdCardInfo(idNo);
    return {
      idNo: idNo,
      name: name,
      address: address,
      gender: derived.valid ? derived.gender : "",
      age: derived.valid ? derived.age : null
    };
  }

  /**
   * 动态按需加载 Tesseract.js 脚本（仅首次点击 OCR 按钮时加载）。
   * @returns {Promise<object>} Tesseract 全局对象
   */
  function loadTesseract() {
    if (global.Tesseract && typeof global.Tesseract.recognize === "function") {
      return Promise.resolve(global.Tesseract);
    }
    if (tesseractLoadPromise) {
      return tesseractLoadPromise;
    }

    tesseractLoadPromise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = TESSERACT_CDN_URL;
      script.async = true;
      script.crossOrigin = "anonymous";

      script.onload = function () {
        if (!global.Tesseract || typeof global.Tesseract.recognize !== "function") {
          tesseractLoadPromise = null;
          reject(new Error("Tesseract.js 加载异常，请稍后重试"));
          return;
        }
        resolve(global.Tesseract);
      };

      script.onerror = function () {
        tesseractLoadPromise = null;
        reject(new Error("无法加载本地 OCR 引擎，请检查网络连接（首次识别需联网加载模型）"));
      };

      document.head.appendChild(script);
    });

    return tesseractLoadPromise;
  }

  /**
   * 对单张证件图片 Blob/File 执行纯前端本地 OCR 识别并提取字段。
   * @param {Blob|File} imageBlob - 待识别图片
   * @param {Function} [onProgress] - 进度回调 (statusText)
   * @returns {Promise<{rawText: string, fields: {idNo: string, name: string, address: string, gender: string, age: number | null}}>}
   */
  function recognizeIdCard(imageBlob, onProgress) {
    if (!imageBlob) {
      return Promise.reject(new Error("请先上传或拍摄一张身份证照片"));
    }
    if (typeof onProgress === "function") {
      onProgress("正在按需加载本地 OCR 引擎…");
    }
    return loadTesseract()
      .then(function (Tesseract) {
        if (typeof onProgress === "function") {
          onProgress("正在本地识别证件文字…");
        }
        return Tesseract.recognize(imageBlob, "chi_sim+eng", {
          logger: function (msg) {
            if (typeof onProgress === "function" && msg && msg.status) {
              if (msg.status === "recognizing text" && typeof msg.progress === "number") {
                onProgress("正在识别文字… " + Math.round(msg.progress * 100) + "%");
              } else if (msg.status === "loading language traineddata") {
                onProgress("正在下载中文识别模型（仅首次需要）…");
              }
            }
          }
        });
      })
      .then(function (res) {
        const rawText = (res && res.data && res.data.text) || "";
        return {
          rawText: rawText,
          fields: parseOcrIdFields(rawText)
        };
      });
  }

  App.IdCardOcr = {
    parseIdCardInfo: parseIdCardInfo,
    parseOcrIdFields: parseOcrIdFields,
    loadTesseract: loadTesseract,
    recognizeIdCard: recognizeIdCard
  };
})(window);
