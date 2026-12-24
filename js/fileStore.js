(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DB_NAME = "luzheng-workbench-files";
  const DB_VERSION = 1;
  const STORE_NAME = "files";
  // 单份 PDF 限制 50MB，避免低配手机浏览器内存溢出
  const MAX_FILE_BYTES = 50 * 1024 * 1024;

  /** @type {Promise<IDBDatabase> | null} */
  let dbPromise = null;

  /** @type {Map<string, string>} ObjectURL 缓存，避免重复创建泄露内存 */
  const urlCache = new Map();

  /**
   * 检测当前环境是否支持 IndexedDB 本地文件存储。
   * @returns {boolean} 是否可用
   */
  function isSupported() {
    return typeof global.indexedDB !== "undefined" && global.indexedDB !== null;
  }

  /**
   * 将字节数格式化为易读中文容量文本（B / KB / MB）。
   * @param {number} bytes - 文件字节数
   * @returns {string} 容量文案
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
   * 打开或复用本地 PDF IndexedDB 数据库连接。
   * @returns {Promise<IDBDatabase>} 数据库实例
   */
  function openDb() {
    if (!isSupported()) {
      return Promise.reject(new Error("当前浏览器不支持 IndexedDB 离线文件存储"));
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
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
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
        reject(req.error || new Error("打开本地文件库失败"));
      };
    });
    return dbPromise;
  }

  /**
   * 判断用户选择的文件是否为 PDF。
   * @param {File|Blob} file - 文件对象
   * @returns {boolean} 是否为 PDF
   */
  function isPdfFile(file) {
    if (!file) {
      return false;
    }
    const type = String(file.type || "").toLowerCase();
    const name = String(file.name || "").toLowerCase();
    return type === "application/pdf" || /\.pdf$/i.test(name);
  }

  /**
   * 将本地 PDF 文件保存至 IndexedDB，返回元数据（不把二进制塞进 localStorage）。
   * @param {File|Blob} file - 本地 PDF 文件
   * @returns {Promise<{id: string, name: string, size: number, type: string, createdAt: number}>} 文件元信息
   */
  function saveFile(file) {
    if (!file) {
      return Promise.reject(new Error("未选择任何文件"));
    }
    if (!isPdfFile(file)) {
      return Promise.reject(new Error("当前仅支持导入 PDF 格式文件"));
    }
    const size = Number(file.size) || 0;
    if (size > MAX_FILE_BYTES) {
      return Promise.reject(new Error("单个 PDF 文件不能超过 50 MB，请拆分后再导入"));
    }

    const id = App.Utils && App.Utils.generateId ? App.Utils.generateId("pdf") : "pdf_" + Date.now();
    const record = {
      id: id,
      name: String(file.name || "未命名文件.pdf"),
      type: "application/pdf",
      size: size,
      blob: file,
      createdAt: Date.now()
    };

    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = function () {
          resolve({
            id: record.id,
            name: record.name,
            size: record.size,
            type: record.type,
            createdAt: record.createdAt
          });
        };
        tx.onerror = function () {
          reject(tx.error || new Error("保存 PDF 到本机失败，可能存储空间不足"));
        };
        tx.onabort = function () {
          reject(tx.error || new Error("保存 PDF 已中止，可能浏览器配额已满"));
        };
      });
    });
  }

  /**
   * 按 fileId 读取本地 PDF 完整记录（含 Blob）。
   * @param {string} id - 文件 ID
   * @returns {Promise<object | null>} 文件记录或 null
   */
  function getFileRecord(id) {
    if (!id || typeof id !== "string" || !isSupported()) {
      return Promise.resolve(null);
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve, reject) {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(id);
          req.onsuccess = function () {
            resolve(req.result || null);
          };
          req.onerror = function () {
            reject(req.error || new Error("读取 PDF 文件失败"));
          };
        });
      })
      .catch(function (err) {
        console.error("[luzheng-filestore] 读取失败:", err);
        return null;
      });
  }

  /**
   * 获取指定 PDF 的可访问 ObjectURL（带内存缓存）。
   * @param {string} id - 文件 ID
   * @returns {Promise<{url: string, record: object} | null>} 预览信息或 null
   */
  function getFileObjectUrl(id) {
    if (!id || typeof id !== "string") {
      return Promise.resolve(null);
    }
    return getFileRecord(id).then(function (rec) {
      if (!rec || !rec.blob) {
        return null;
      }
      let url = urlCache.get(id);
      if (!url) {
        const pdfBlob = rec.blob.type === "application/pdf" ? rec.blob : new Blob([rec.blob], { type: "application/pdf" });
        url = URL.createObjectURL(pdfBlob);
        urlCache.set(id, url);
      }
      return { url: url, record: rec };
    });
  }

  /**
   * 从本机 IndexedDB 导出/下载指定 PDF 文件。
   * @param {string} id - 文件 ID
   * @param {string} [fallbackName="路政学习文件.pdf"] - 备用下载文件名
   * @returns {Promise<boolean>} 是否成功触发下载
   */
  function downloadFile(id, fallbackName) {
    return getFileObjectUrl(id).then(function (res) {
      if (!res || !res.url) {
        return false;
      }
      const rawName = (res.record && res.record.name) || fallbackName || "路政学习文件.pdf";
      const fileName = /\.pdf$/i.test(rawName) ? rawName : rawName + ".pdf";
      const link = document.createElement("a");
      link.href = res.url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return true;
    });
  }

  /**
   * 删除本地 IndexedDB 中的指定 PDF 文件并释放缓存 URL。
   * @param {string} id - 文件 ID
   * @returns {Promise<void>}
   */
  function deleteFile(id) {
    if (!id || typeof id !== "string") {
      return Promise.resolve();
    }
    if (urlCache.has(id)) {
      try {
        URL.revokeObjectURL(urlCache.get(id));
      } catch (_) {
        // 忽略释放异常
      }
      urlCache.delete(id);
    }
    if (!isSupported()) {
      return Promise.resolve();
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).delete(id);
          tx.oncomplete = function () {
            resolve();
          };
          tx.onerror = function () {
            resolve();
          };
        });
      })
      .catch(function () {
        // 删除失败不阻断上层业务
      });
  }

  /**
   * 统计本机 IndexedDB 中所有已存 PDF 的总份数与总占用容量。
   * @returns {Promise<{count: number, totalBytes: number}>} 统计结果
   */
  function getStorageStats() {
    if (!isSupported()) {
      return Promise.resolve({ count: 0, totalBytes: 0 });
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          let count = 0;
          let totalBytes = 0;
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
              count += 1;
              const val = cursor.value;
              totalBytes += Number(val && val.size) || Number(val && val.blob && val.blob.size) || 0;
              cursor.continue();
            } else {
              resolve({ count: count, totalBytes: totalBytes });
            }
          };
          cursorReq.onerror = function () {
            resolve({ count: 0, totalBytes: 0 });
          };
        });
      })
      .catch(function () {
        return { count: 0, totalBytes: 0 };
      });
  }

  App.FileStore = {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    isSupported: isSupported,
    isPdfFile: isPdfFile,
    formatBytes: formatBytes,
    saveFile: saveFile,
    getFileRecord: getFileRecord,
    getFileObjectUrl: getFileObjectUrl,
    downloadFile: downloadFile,
    deleteFile: deleteFile,
    getStorageStats: getStorageStats
  };
})(window);
