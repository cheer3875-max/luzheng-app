/**
 * 纯文本轻量化兼容层（App.ImageStore）。
 * 已移除业务图片上传、压缩、Base64 转码与预览功能，保留安全空实现以确保旧模块与旧数据零报错读取；
 * 仅保留 clearAllImages() 供用户在「设置 / 备份」中主动清理历史上残留的 IndexedDB 图片缓存。
 */
(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});
  const DB_NAME = "luzheng-workbench-images";
  const DB_VERSION = 2;
  const STORE_NAME = "images";
  const CASE_DOCS_STORE_NAME = "case_docs";

  function isSupported() {
    return false;
  }

  function formatBytes(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num <= 0) return "0 KB";
    if (num < 1024 * 1024) return (num / 1024).toFixed(1) + " KB";
    return (num / (1024 * 1024)).toFixed(2) + " MB";
  }

  function normalizeImageIds() {
    return [];
  }

  function noopAsyncNull() {
    return Promise.resolve(null);
  }

  function noopAsyncZero() {
    return Promise.resolve(0);
  }

  function noopAsyncVoid() {
    return Promise.resolve();
  }

  /**
   * 仅删除历史残留的本地 IndexedDB 图片数据库（绝不触碰任何 localStorage 文本记录）。
   * @returns {Promise<boolean>}
   */
  function clearAllImages() {
    if (typeof global.indexedDB === "undefined" || !global.indexedDB || typeof global.indexedDB.deleteDatabase !== "function") {
      return Promise.resolve(false);
    }
    return new Promise(function (resolve) {
      try {
        const req = global.indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { resolve(false); };
        req.onblocked = function () { resolve(false); };
      } catch (_) {
        resolve(false);
      }
    });
  }

  App.ImageStore = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    STORE_NAME: STORE_NAME,
    CASE_DOCS_STORE_NAME: CASE_DOCS_STORE_NAME,
    MAX_EDGE: 0,
    JPEG_QUALITY: 0,
    MAX_IMAGES_PER_RECORD: 0,
    isSupported: isSupported,
    formatBytes: formatBytes,
    calcTargetSize: function () { return { width: 0, height: 0 }; },
    normalizeImageIds: normalizeImageIds,
    compressImageFile: function () { return Promise.reject(new Error("当前版本已停用业务图片功能")); },
    compressAndSave: function () { return Promise.reject(new Error("当前版本已停用业务图片功能")); },
    saveBlob: function () { return Promise.reject(new Error("当前版本已停用业务图片功能")); },
    getImageBlob: noopAsyncNull,
    getImageUrl: noopAsyncNull,
    deleteImage: noopAsyncVoid,
    deleteImages: noopAsyncZero,
    saveCaseDocImage: function () { return Promise.reject(new Error("当前版本已停用业务图片功能")); },
    getCaseDocBlob: noopAsyncNull,
    getCaseDocUrl: noopAsyncNull,
    deleteCaseDocImage: noopAsyncVoid,
    deleteCaseDocImagesByCase: noopAsyncVoid,
    getImageStats: function () { return Promise.resolve({ count: 0, totalBytes: 0, docCount: 0, docBytes: 0 }); },
    requestPersistence: noopAsyncVoid,
    getStorageEstimate: noopAsyncNull,
    clearAllImages: clearAllImages
  };
})(window);
