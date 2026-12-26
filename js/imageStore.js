(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DB_NAME = "luzheng-workbench-images";
  const DB_VERSION = 2;
  const STORE_NAME = "images";
  const CASE_DOCS_STORE_NAME = "case_docs";
  const CASE_DOC_MAX_EDGE = 1600;
  const CASE_DOC_JPEG_QUALITY = 0.78;
  const MAX_EDGE = 1280;
  const JPEG_QUALITY = 0.7;
  const MAX_IMAGES_PER_RECORD = 6;

  /** @type {Promise<IDBDatabase> | null} */
  let dbPromise = null;

  /** @type {Map<string, string>} 内存 ObjectURL 缓存，避免卡片重复渲染时闪烁或泄露 */
  const urlCache = new Map();

  /**
   * 检测当前运行环境是否支持 IndexedDB。
   * @returns {boolean} 是否可用
   */
  function isSupported() {
    return typeof global.indexedDB !== "undefined" && global.indexedDB !== null;
  }

  /**
   * 打开或复用 IndexedDB 数据库连接。
   * @returns {Promise<IDBDatabase>} 数据库实例
   */
  function openDb() {
    if (!isSupported()) {
      return Promise.reject(new Error("当前浏览器不支持 IndexedDB 本地图片存储"));
    }
    if (dbPromise) {
      return dbPromise;
    }
    dbPromise = new Promise(function (resolve, reject) {
      let req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        dbPromise = null;
        reject(err);
        return;
      }

      req.onupgradeneeded = function (event) {
        const db = event.target.result;
        // 保留原有 images 对象仓库与既有照片数据不丢失
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
        // v2 新增：赔补偿案件证件照片仓库（身份证 / 驾驶证 / 行驶证）
        if (!db.objectStoreNames.contains(CASE_DOCS_STORE_NAME)) {
          const docStore = db.createObjectStore(CASE_DOCS_STORE_NAME, { keyPath: "id" });
          docStore.createIndex("by_caseId", "caseId", { unique: false });
          docStore.createIndex("by_category", "category", { unique: false });
        }
      };

      req.onsuccess = function (event) {
        const db = event.target.result;
        db.onversionchange = function () {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = function () {
        dbPromise = null;
        reject(req.error || new Error("打开本地图片库失败"));
      };
    });
    return dbPromise;
  }

  /**
   * 将字节数格式化为易读中文容量字符串（KB / MB）。
   * @param {number} bytes - 字节数
   * @returns {string} 格式化结果
   */
  function formatBytes(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num <= 0) {
      return "0 KB";
    }
    if (num < 1024) {
      return num + " B";
    }
    if (num < 1024 * 1024) {
      return (num / 1024).toFixed(1) + " KB";
    }
    return (num / (1024 * 1024)).toFixed(2) + " MB";
  }

  /**
   * 计算等比缩放后的目标宽高（保证长边不超过 maxEdge）。
   * @param {number} width - 原始宽
   * @param {number} height - 原始高
   * @param {number} [maxEdge=1280] - 长边上限
   * @returns {{width: number, height: number}} 目标尺寸
   */
  function calcTargetSize(width, height, maxEdge) {
    const limit = typeof maxEdge === "number" && maxEdge > 0 ? maxEdge : MAX_EDGE;
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    const longest = Math.max(w, h);
    if (longest <= limit) {
      return { width: w, height: h };
    }
    const scale = limit / longest;
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale))
    };
  }

  /**
   * 将图片文件加载为 HTMLImageElement，供 Canvas 重绘压缩使用。
   * @param {File|Blob} file - 原始图片文件
   * @returns {Promise<HTMLImageElement>} 已解码的图片元素
   */
  function loadImageFromBlob(file) {
    return new Promise(function (resolve, reject) {
      const tempUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(tempUrl);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(tempUrl);
        reject(new Error("无法读取该图片文件，请确认文件格式正确"));
      };
      img.src = tempUrl;
    });
  }

  /**
   * 使用 Canvas 等比缩放至长边不超过 1280px 并导出为 JPEG（质量 0.7）。
   * @param {File|Blob} file - 用户选择或拍摄的图片文件
   * @param {{maxEdge?: number, quality?: number}} [opts] - 压缩参数
   * @returns {Promise<Blob>} 压缩后的 JPEG Blob
   */
  function compressImageFile(file, opts) {
    const options = opts || {};
    const maxEdge = options.maxEdge || MAX_EDGE;
    const quality = typeof options.quality === "number" ? options.quality : JPEG_QUALITY;

    return loadImageFromBlob(file).then(function (img) {
      const naturalW = img.naturalWidth || img.width || 1;
      const naturalH = img.naturalHeight || img.height || 1;
      const target = calcTargetSize(naturalW, naturalH, maxEdge);

      const canvas = document.createElement("canvas");
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("当前浏览器不支持 Canvas 图片压缩");
      }
      // 透明 PNG 转 JPEG 前填充白底，避免透明区域变黑
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(img, 0, 0, target.width, target.height);

      return new Promise(function (resolve, reject) {
        if (typeof canvas.toBlob === "function") {
          canvas.toBlob(
            function (blob) {
              if (blob) {
                resolve(blob);
              } else {
                reject(new Error("图片压缩导出失败"));
              }
            },
            "image/jpeg",
            quality
          );
          return;
        }
        // 兼容极少数不支持 canvas.toBlob 的旧浏览器
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          const parts = dataUrl.split(",");
          const bin = global.atob(parts[1]);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) {
            arr[i] = bin.charCodeAt(i);
          }
          resolve(new Blob([arr], { type: "image/jpeg" }));
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  /**
   * 将单个压缩后的图片 Blob 写入 IndexedDB 并返回新生成的 imageId。
   * @param {Blob} blob - 图片二进制对象
   * @returns {Promise<string>} 图片唯一 ID
   */
  function saveBlob(blob) {
    const id = App.Utils ? App.Utils.generateId("img") : "img_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    const record = {
      id: id,
      blob: blob,
      mimeType: blob.type || "image/jpeg",
      size: blob.size || 0,
      createdAt: new Date().toISOString()
    };

    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(record);
        tx.oncomplete = function () {
          resolve(id);
        };
        tx.onerror = function () {
          reject(tx.error || new Error("写入本地图片库失败"));
        };
      });
    });
  }

  /**
   * 压缩并保存一个图片文件到 IndexedDB。
   * @param {File|Blob} file - 原始图片文件
   * @returns {Promise<string>} 新生成的 imageId
   */
  function compressAndSave(file) {
    return compressImageFile(file).then(function (compressed) {
      return saveBlob(compressed);
    });
  }

  /**
   * 读取指定 imageId 的图片 Blob。
   * @param {string} id - 图片 ID
   * @returns {Promise<Blob | null>} 图片 Blob，不存在时返回 null
   */
  function getImageBlob(id) {
    if (!id) {
      return Promise.resolve(null);
    }
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = function () {
          const rec = req.result;
          resolve(rec && rec.blob ? rec.blob : null);
        };
        req.onerror = function () {
          reject(req.error || new Error("读取图片失败"));
        };
      });
    });
  }

  /**
   * 获取指定 imageId 的可展示 ObjectURL（带内存缓存）。
   * @param {string} id - 图片 ID
   * @returns {Promise<string | null>} ObjectURL 或 null
   */
  function getImageUrl(id) {
    if (!id) {
      return Promise.resolve(null);
    }
    if (urlCache.has(id)) {
      return Promise.resolve(urlCache.get(id));
    }
    return getImageBlob(id)
      .then(function (blob) {
        if (!blob) {
          return null;
        }
        const url = URL.createObjectURL(blob);
        urlCache.set(id, url);
        return url;
      })
      .catch(function (err) {
        console.error("[luzheng-imageStore] 读取图片失败:", id, err);
        return null;
      });
  }

  /**
   * 批量删除 IndexedDB 中的图片并释放对应 ObjectURL 缓存。
   * @param {string[]} ids - 要删除的图片 ID 数组
   * @returns {Promise<number>} 实际请求删除的数量
   */
  function deleteImages(ids) {
    const list = Array.isArray(ids)
      ? ids.filter(function (id) {
          return typeof id === "string" && id.trim();
        })
      : [];
    if (list.length === 0) {
      return Promise.resolve(0);
    }

    list.forEach(function (id) {
      if (urlCache.has(id)) {
        try {
          URL.revokeObjectURL(urlCache.get(id));
        } catch (e) {
          // 忽略已失效 URL 的释放异常
        }
        urlCache.delete(id);
      }
    });

    if (!isSupported()) {
      return Promise.resolve(0);
    }

    return openDb()
      .then(function (db) {
        return new Promise(function (resolve, reject) {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const store = tx.objectStore(STORE_NAME);
          list.forEach(function (id) {
            store.delete(id);
          });
          tx.oncomplete = function () {
            resolve(list.length);
          };
          tx.onerror = function () {
            reject(tx.error || new Error("删除本地图片失败"));
          };
        });
      })
      .catch(function (err) {
        console.error("[luzheng-imageStore] 批量删除图片失败:", err);
        return 0;
      });
  }

  /**
   * 删除单张图片。
   * @param {string} id - 图片 ID
   * @returns {Promise<number>} 删除数量
   */
  function deleteImage(id) {
    return deleteImages(id ? [id] : []);
  }

  /**
   * 统计当前 IndexedDB 中存储的图片总数与总字节数。
   * @returns {Promise<{count: number, totalBytes: number}>} 统计结果
   */
  function getImageStats() {
    if (!isSupported()) {
      return Promise.resolve({ count: 0, totalBytes: 0 });
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve, reject) {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          let count = 0;
          let totalBytes = 0;
          const req = store.openCursor();
          req.onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
              count += 1;
              const val = cursor.value;
              const size = val && typeof val.size === "number" ? val.size : val && val.blob ? val.blob.size : 0;
              totalBytes += size || 0;
              cursor.continue();
            } else {
              resolve({ count: count, totalBytes: totalBytes });
            }
          };
          req.onerror = function () {
            reject(req.error || new Error("统计本地图片空间失败"));
          };
        });
      })
      .catch(function (err) {
        console.error("[luzheng-imageStore] 统计图片空间失败:", err);
        return { count: 0, totalBytes: 0 };
      });
  }

  /**
   * 尝试申请浏览器持久化存储，降低系统空间不足时被自动清理的风险。
   * @returns {Promise<boolean>} 是否获得持久化授权
   */
  function requestPersistence() {
    if (
      !global.navigator ||
      !global.navigator.storage ||
      typeof global.navigator.storage.persist !== "function"
    ) {
      return Promise.resolve(false);
    }
    return global.navigator.storage
      .persist()
      .then(function (granted) {
        return Boolean(granted);
      })
      .catch(function () {
        return false;
      });
  }

  /**
   * 查询浏览器总存储占用估算（navigator.storage.estimate）及持久化状态。
   * @returns {Promise<{usage: number, quota: number, persisted: boolean, supported: boolean}>} 空间估算
   */
  function getStorageEstimate() {
    const storage = global.navigator && global.navigator.storage;
    if (!storage || typeof storage.estimate !== "function") {
      return Promise.resolve({ usage: 0, quota: 0, persisted: false, supported: false });
    }
    const persistedPromise =
      typeof storage.persisted === "function"
        ? storage.persisted().catch(function () {
            return false;
          })
        : Promise.resolve(false);

    return Promise.all([storage.estimate(), persistedPromise])
      .then(function (results) {
        const est = results[0] || {};
        return {
          usage: Number(est.usage) || 0,
          quota: Number(est.quota) || 0,
          persisted: Boolean(results[1]),
          supported: true
        };
      })
      .catch(function () {
        return { usage: 0, quota: 0, persisted: false, supported: false };
      });
  }

  /**
   * 规范化业务记录里的 imageIds 字段，过滤空值与非字符串项。
   * @param {unknown} raw - 原始字段值
   * @returns {string[]} 清洗后的图片 ID 数组
   */
  function normalizeImageIds(raw) {
    if (!Array.isArray(raw)) {
      return [];
    }
    const seen = new Set();
    const out = [];
    raw.forEach(function (id) {
      if (typeof id === "string") {
        const clean = id.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    });
    return out;
  }

  /**
   * 压缩并保存一张赔补偿案件证件照到 IndexedDB（case_docs），绝不写入 localStorage。
   * 压缩规格：长边不超过 1600px，JPEG 质量 0.78。
   * @param {string} caseId - 关联赔补偿记录 ID
   * @param {"id_card"|"license"} category - 证件分类
   * @param {File|Blob} file - 原始图片文件
   * @returns {Promise<{id: string, caseId: string, category: string, size: number, createdAt: number}>}
   */
  function saveCaseDocImage(caseId, category, file) {
    const cleanCaseId = String(caseId || "").trim();
    const cleanCat = category === "license" ? "license" : "id_card";
    if (!cleanCaseId) {
      return Promise.reject(new Error("缺少案件关联 ID"));
    }
    return compressImageFile(file, {
      maxEdge: CASE_DOC_MAX_EDGE,
      quality: CASE_DOC_JPEG_QUALITY
    }).then(function (blob) {
      const id =
        "cdoc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      const record = {
        id: id,
        caseId: cleanCaseId,
        category: cleanCat,
        blob: blob,
        size: blob.size || 0,
        mimeType: "image/jpeg",
        createdAt: Date.now()
      };
      return openDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          const tx = db.transaction(CASE_DOCS_STORE_NAME, "readwrite");
          tx.objectStore(CASE_DOCS_STORE_NAME).put(record);
          tx.oncomplete = function () {
            resolve({
              id: id,
              caseId: cleanCaseId,
              category: cleanCat,
              size: record.size,
              createdAt: record.createdAt
            });
          };
          tx.onerror = function () {
            reject(tx.error || new Error("保存证件照片失败"));
          };
        });
      });
    });
  }

  /**
   * 获取指定证件照 ID 的 Blob。
   * @param {string} docId - 证件照 ID
   * @returns {Promise<Blob | null>}
   */
  function getCaseDocBlob(docId) {
    if (!docId) {
      return Promise.resolve(null);
    }
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(CASE_DOCS_STORE_NAME, "readonly");
        const req = tx.objectStore(CASE_DOCS_STORE_NAME).get(docId);
        req.onsuccess = function () {
          resolve(req.result && req.result.blob ? req.result.blob : null);
        };
        req.onerror = function () {
          reject(req.error || new Error("读取证件照片失败"));
        };
      });
    });
  }

  /**
   * 获取可展示的证件照 ObjectURL（带内存缓存）。
   * @param {string} docId - 证件照 ID
   * @returns {Promise<string>}
   */
  function getCaseDocUrl(docId) {
    const cacheKey = "cdoc:" + docId;
    if (urlCache.has(cacheKey)) {
      return Promise.resolve(urlCache.get(cacheKey));
    }
    return getCaseDocBlob(docId).then(function (blob) {
      if (!blob) {
        return "";
      }
      const url = URL.createObjectURL(blob);
      urlCache.set(cacheKey, url);
      return url;
    });
  }

  /**
   * 删除单张证件照并释放内存 ObjectURL。
   * @param {string} docId - 证件照 ID
   * @returns {Promise<void>}
   */
  function deleteCaseDocImage(docId) {
    if (!docId) {
      return Promise.resolve();
    }
    const cacheKey = "cdoc:" + docId;
    if (urlCache.has(cacheKey)) {
      try {
        URL.revokeObjectURL(urlCache.get(cacheKey));
      } catch (_err) {}
      urlCache.delete(cacheKey);
    }
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(CASE_DOCS_STORE_NAME, "readwrite");
        tx.objectStore(CASE_DOCS_STORE_NAME).delete(docId);
        tx.oncomplete = function () {
          resolve();
        };
        tx.onerror = function () {
          reject(tx.error || new Error("删除证件照片失败"));
        };
      });
    });
  }

  /**
   * 级联删除指定赔补偿记录 ID 下的全部证件照。
   * @param {string} caseId - 案件 ID
   * @returns {Promise<void>}
   */
  function deleteCaseDocImagesByCase(caseId) {
    if (!caseId) {
      return Promise.resolve();
    }
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(CASE_DOCS_STORE_NAME, "readwrite");
        const store = tx.objectStore(CASE_DOCS_STORE_NAME);
        const idx = store.index("by_caseId");
        const req = idx.getAllKeys(caseId);
        req.onsuccess = function () {
          const keys = req.result || [];
          keys.forEach(function (k) {
            const cacheKey = "cdoc:" + k;
            if (urlCache.has(cacheKey)) {
              try {
                URL.revokeObjectURL(urlCache.get(cacheKey));
              } catch (_err) {}
              urlCache.delete(cacheKey);
            }
            store.delete(k);
          });
        };
        tx.oncomplete = function () {
          resolve();
        };
        tx.onerror = function () {
          reject(tx.error || new Error("清理案件证件照失败"));
        };
      });
    });
  }

  App.ImageStore = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    STORE_NAME: STORE_NAME,
    CASE_DOCS_STORE_NAME: CASE_DOCS_STORE_NAME,
    MAX_EDGE: MAX_EDGE,
    JPEG_QUALITY: JPEG_QUALITY,
    MAX_IMAGES_PER_RECORD: MAX_IMAGES_PER_RECORD,
    isSupported: isSupported,
    formatBytes: formatBytes,
    calcTargetSize: calcTargetSize,
    normalizeImageIds: normalizeImageIds,
    compressImageFile: compressImageFile,
    compressAndSave: compressAndSave,
    saveBlob: saveBlob,
    getImageBlob: getImageBlob,
    getImageUrl: getImageUrl,
    deleteImage: deleteImage,
    deleteImages: deleteImages,
    saveCaseDocImage: saveCaseDocImage,
    getCaseDocBlob: getCaseDocBlob,
    getCaseDocUrl: getCaseDocUrl,
    deleteCaseDocImage: deleteCaseDocImage,
    deleteCaseDocImagesByCase: deleteCaseDocImagesByCase,
    getImageStats: getImageStats,
    requestPersistence: requestPersistence,
    getStorageEstimate: getStorageEstimate
  };
})(window);
