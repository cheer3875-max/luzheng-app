(function (global) {
  "use strict";

  const App = (global.LuzhengApp = global.LuzhengApp || {});

  const DB_NAME = "luzheng-workbench-files";
  const DB_VERSION = 2;
  const STORE_NAME = "files";
  const TEXT_INDEX_STORE_NAME = "pdf_text_index";
  // 单份 PDF 限制 50MB，避免低配手机浏览器内存溢出
  const MAX_FILE_BYTES = 50 * 1024 * 1024;

  const CONSTRUCTION_DB = "luzheng-construction-photo-docx";
  const CONSTRUCTION_STORE = "inspection_reports";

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

  // 独立文件库共用连接超时、跨页升级和只读探测逻辑。
  function makeDbOpener(name, version, upgrade) {
    let connection = null;
    let openingForWrite = false;
    return function open(canCreate = true) {
      if (!isSupported()) return Promise.reject(new Error("当前浏览器不支持 IndexedDB 离线文件存储"));
      if (connection) {
        return canCreate && !openingForWrite ? connection.then(db => db || open(true)) : connection;
      }
      let req;
      try {
        req = canCreate ? global.indexedDB.open(name, version) : global.indexedDB.open(name);
      } catch (error) {
        return Promise.reject(error);
      }
      let finished = false;
      let missing = false;
      const attempt = new Promise(function (resolve, reject) {
        const timer = global.setTimeout(function () {
          const error = new Error("打开本地文件库超时，请关闭其他标签页后重试");
          error.name = "FileStoreOpenTimeout";
          finish(error);
        }, 8000);

        function finish(error, db) {
          if (finished) return;
          finished = true;
          global.clearTimeout(timer);
          if (!db && connection === attempt) connection = null;
          if (error) reject(error);
          else resolve(db || null);
        }

        req.onblocked = function () {
          const error = new Error("检测到其他标签页占用文件库，请关闭后点击重试");
          error.name = "FileStoreBlocked";
          finish(error);
        };
        req.onupgradeneeded = function () {
          if (finished || !canCreate) {
            missing = !canCreate;
            req.transaction.abort();
            return;
          }
          upgrade(req.result);
        };
        req.onsuccess = function () {
          const db = req.result;
          if (finished) {
            db.close();
            return;
          }
          db.onversionchange = function () {
            db.close();
            if (connection === attempt) connection = null;
          };
          finish(null, db);
        };
        req.onerror = function () {
          finish(missing ? null : req.error || new Error("打开本地文件库失败"));
        };
      });
      openingForWrite = canCreate;
      connection = attempt;
      return attempt;
    };
  }

  const openDb = makeDbOpener(DB_NAME, DB_VERSION, function (db) {
    if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id" });
    if (!db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) db.createObjectStore(TEXT_INDEX_STORE_NAME, { keyPath: "fileId" });
  });
  const openConstructionDb = makeDbOpener(CONSTRUCTION_DB, 1, function (db) {
    db.createObjectStore(CONSTRUCTION_STORE);
  });

  async function getConstructionPhotoRecord(key) {
    const db = await openConstructionDb(false);
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const req = db.transaction(CONSTRUCTION_STORE, "readonly").objectStore(CONSTRUCTION_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("无法读取施工照片草稿"));
    });
  }

  // 在同一事务读取并更新记录，批量补空位和互换不会覆盖其他页刚保存的槽位。
  async function updateConstructionPhotoRecord(key, update) {
    const db = await openConstructionDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONSTRUCTION_STORE, "readwrite");
      const store = tx.objectStore(CONSTRUCTION_STORE);
      const req = store.get(key);
      let next, failure;
      req.onsuccess = () => {
        try {
          next = update(req.result || null);
          if (next === null) store.delete(key);
          else store.put(next, key);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onerror = tx.onabort = () => reject(failure || tx.error || new Error("无法保存到本机，请检查存储空间"));
    });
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

    return putFileRecord(record);
  }

  function saveFileRecord(id, file) {
    if (!id || !file || typeof file.arrayBuffer !== "function") {
      return Promise.reject(new Error("文件记录无效"));
    }
    return putFileRecord({
      id: id, name: String(file.name || "未命名文件"), type: file.type || "",
      size: file.size, blob: file, kind: "template", createdAt: Date.now()
    });
  }

  function putFileRecord(record) {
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
          reject(tx.error || new Error("保存文件到本机失败，可能存储空间不足"));
        };
        tx.onabort = function () {
          reject(tx.error || new Error("保存文件已中止，可能浏览器配额已满"));
        };
      });
    });
  }

  /**
   * 按 fileId 读取本地 PDF 完整记录（含 Blob）。
   * @param {string} id - 文件 ID
   * @returns {Promise<object | null>} 文件记录或 null
   */
  function getFileRecord(id, opts) {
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
        if (opts && opts.strict) throw err;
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
  function deleteFileRecord(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.oncomplete = function () { resolve(); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error("删除本机文件失败")); };
        tx.objectStore(STORE_NAME).delete(id);
      });
    });
  }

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
          const storeNames = [STORE_NAME];
          if (db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) {
            storeNames.push(TEXT_INDEX_STORE_NAME);
          }
          const tx = db.transaction(storeNames, "readwrite");
          const store = tx.objectStore(STORE_NAME);
          store.delete(id);
          store.delete(id + "::text");
          if (db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) {
            tx.objectStore(TEXT_INDEX_STORE_NAME).delete(id);
          }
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
   * 统计本机 IndexedDB 中所有已存 PDF 的总份数与总占用容量（跳过 ::text 索引条目）。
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
              const val = cursor.value;
              if (val && val.kind !== "template" && typeof val.id === "string" && val.id.indexOf("::text") === -1) {
                count += 1;
                totalBytes += Number(val.size) || Number(val.blob && val.blob.size) || 0;
              }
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

  /**
   * 将 PDF 提取的全文文本保存到 IndexedDB（独立 key 为 id + "::text"，不塞进 localStorage）。
   * @param {string} id - PDF 文件 ID
   * @param {string} text - 提取的纯文本
   * @returns {Promise<boolean>} 是否保存成功
   */
  function saveFileText(id, text) {
    if (!id || typeof id !== "string" || !isSupported()) {
      return Promise.resolve(false);
    }
    const cleanText = String(text || "").trim();
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put({
            id: id + "::text",
            kind: "text-index",
            parentId: id,
            text: cleanText,
            length: cleanText.length,
            updatedAt: Date.now()
          });
          tx.oncomplete = function () {
            resolve(true);
          };
          tx.onerror = function () {
            resolve(false);
          };
        });
      })
      .catch(function () {
        return false;
      });
  }

  /**
   * 读取指定 PDF 已建立的全文索引文本。
   * @param {string} id - PDF 文件 ID
   * @returns {Promise<string>} 全文纯文本
   */
  function getFileText(id) {
    if (!id || typeof id !== "string" || !isSupported()) {
      return Promise.resolve("");
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(id + "::text");
          req.onsuccess = function () {
            resolve(req.result && typeof req.result.text === "string" ? req.result.text : "");
          };
          req.onerror = function () {
            resolve("");
          };
        });
      })
      .catch(function () {
        return "";
      });
  }

  /**
   * 批量读取本机全部 PDF 全文索引映射（fileId -> text），供学习库实时全文检索使用。
   * @returns {Promise<Record<string, string>>} 映射对象
   */
  function getAllFileTexts() {
    if (!isSupported()) {
      return Promise.resolve({});
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          const map = {};
          const req = store.openCursor();
          req.onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
              const val = cursor.value;
              if (val && val.kind === "text-index" && val.parentId && typeof val.text === "string") {
                map[val.parentId] = val.text;
              }
              cursor.continue();
            } else {
              resolve(map);
            }
          };
          req.onerror = function () {
            resolve({});
          };
        });
      })
      .catch(function () {
        return {};
      });
  }

  /**
   * 解码 PDF 十六进制字符串（支持 UTF-16BE <FEFF...> 及常见 ASCII/Latin1）。
   * @param {string} hex - 十六进制内容
   * @returns {string} 解码文本
   */
  function decodePdfHexString(hex) {
    const clean = String(hex || "").replace(/\s+/g, "");
    if (!clean || clean.length < 2) {
      return "";
    }
    const bytes = [];
    for (let i = 0; i + 1 < clean.length; i += 2) {
      const code = parseInt(clean.slice(i, i + 2), 16);
      if (!Number.isNaN(code)) {
        bytes.push(code);
      }
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = "";
      for (let j = 2; j + 1 < bytes.length; j += 2) {
        out += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
      }
      return out;
    }
    let ascii = "";
    for (let k = 0; k < bytes.length; k += 1) {
      const b = bytes[k];
      if (b >= 32 && b <= 126) {
        ascii += String.fromCharCode(b);
      } else if (b === 10 || b === 13 || b === 9) {
        ascii += " ";
      }
    }
    return ascii;
  }

  /**
   * 解码 PDF 括号字面量字符串中的常见转义字符。
   * @param {string} raw - 括号内原始字符串
   * @returns {string} 解码文本
   */
  function decodePdfLiteralString(raw) {
    return String(raw || "")
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\");
  }

  /**
   * 从单段解压后的 PDF 内容流中提取 Tj / TJ 文本片段。
   * @param {string} streamStr - 内容流字符串
   * @returns {string} 提取文本
   */
  function parsePdfTextOperators(streamStr) {
    const pieces = [];
    const literalRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let m;
    while ((m = literalRe.exec(streamStr)) !== null) {
      const t = decodePdfLiteralString(m[1]).trim();
      if (t) pieces.push(t);
    }
    const hexRe = /<([0-9A-Fa-f\s]+)>\s*Tj/g;
    while ((m = hexRe.exec(streamStr)) !== null) {
      const t = decodePdfHexString(m[1]).trim();
      if (t) pieces.push(t);
    }
    const arrRe = /\[([\s\S]*?)\]\s*TJ/g;
    while ((m = arrRe.exec(streamStr)) !== null) {
      const inner = m[1];
      const tokRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>/g;
      let tm;
      let line = "";
      while ((tm = tokRe.exec(inner)) !== null) {
        if (tm[1] !== undefined) {
          line += decodePdfLiteralString(tm[1]);
        } else if (tm[2] !== undefined) {
          line += decodePdfHexString(tm[2]);
        }
      }
      if (line.trim()) pieces.push(line.trim());
    }
    return pieces.join(" ");
  }

  /**
   * 使用浏览器原生 DecompressionStream 解压 PDF FlateDecode 数据流。
   * @param {Uint8Array} bytes - 压缩字节
   * @returns {Promise<string | null>} 解压文本或 null
   */
  function inflatePdfStream(bytes) {
    if (typeof global.DecompressionStream !== "function") {
      return Promise.resolve(null);
    }
    const tryFmt = function (fmt) {
      try {
        const ds = new global.DecompressionStream(fmt);
        const writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        return new Response(ds.readable).text();
      } catch (_) {
        return Promise.resolve(null);
      }
    };
    return tryFmt("deflate").then(function (txt) {
      if (txt !== null) return txt;
      return tryFmt("deflate-raw");
    });
  }

  /**
   * 轻量级零依赖 PDF 全文文本提取：
   * 解析未压缩与 FlateDecode 压缩流中的 Tj/TJ 文本及 UTF-16BE 中文字符串。
   * @param {File|Blob} file - PDF 文件对象
   * @returns {Promise<string>} 提取出的纯文本（扫描版纯图片 PDF 将返回空字符串）
   */
  function extractPdfText(file) {
    if (!file || typeof file.arrayBuffer !== "function") {
      return Promise.resolve("");
    }
    return file
      .arrayBuffer()
      .then(function (buf) {
        const bytes = new Uint8Array(buf);
        const decoder = new TextDecoder("latin1");
        const rawStr = decoder.decode(bytes);
        const streamRe = /stream\r?\n/g;
        const tasks = [];
        let m;
        let streamCount = 0;

        while ((m = streamRe.exec(rawStr)) !== null && streamCount < 160) {
          const dataStart = m.index + m[0].length;
          const endIdx = rawStr.indexOf("endstream", dataStart);
          if (endIdx === -1) break;
          let dataEnd = endIdx;
          if (rawStr[dataEnd - 1] === "\n") dataEnd -= 1;
          if (rawStr[dataEnd - 1] === "\r") dataEnd -= 1;

          const headerSlice = rawStr.slice(Math.max(0, m.index - 260), m.index);
          const isFlate = /\/FlateDecode/.test(headerSlice);
          const chunkLen = dataEnd - dataStart;
          if (chunkLen <= 0 || chunkLen > 2 * 1024 * 1024) {
            continue;
          }
          streamCount += 1;

          if (isFlate) {
            const sub = bytes.subarray(dataStart, dataEnd);
            tasks.push(
              inflatePdfStream(sub)
                .then(function (decoded) {
                  return decoded ? parsePdfTextOperators(decoded) : "";
                })
                .catch(function () {
                  return "";
                })
            );
          } else {
            const plain = rawStr.slice(dataStart, dataEnd);
            tasks.push(Promise.resolve(parsePdfTextOperators(plain)));
          }
        }

        return Promise.all(tasks).then(function (chunks) {
          return chunks
            .filter(Boolean)
            .join("\n")
            .replace(/\s{2,}/g, " ")
            .trim();
        });
      })
      .catch(function (err) {
        console.warn("[luzheng-filestore] PDF 全文提取失败:", err);
        return "";
      });
  }

  /**
   * 从全文中提取关键词首次命中处前后的摘要片段，供搜索结果高亮预览。
   * @param {string} fullText - 全文内容
   * @param {string} keyword - 检索关键词（支持空格分词）
   * @returns {string} 上下文摘要（未命中返回空串）
   */
  function findTextSnippet(fullText, keyword) {
    const text = String(fullText || "").replace(/\s+/g, " ").trim();
    const terms = String(keyword || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (!text || terms.length === 0) {
      return "";
    }
    const lower = text.toLowerCase();
    const hitIdx = lower.indexOf(terms[0]);
    if (hitIdx === -1) {
      return "";
    }
    const start = Math.max(0, hitIdx - 32);
    const end = Math.min(text.length, hitIdx + terms[0].length + 68);
    return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
  }

  /**
   * 保存 PDF.js 逐页提取的全文索引记录到 pdf_text_index 对象仓库。
   * @param {{fileId: string, fileName: string, pageCount: number, pages: Array<{pageNum: number, text: string}>}} indexRec - 索引对象
   * @returns {Promise<boolean>} 是否保存成功
   */
  function savePdfTextIndex(indexRec) {
    if (!indexRec || !indexRec.fileId || !isSupported()) {
      return Promise.resolve(false);
    }
    const cleanPages = Array.isArray(indexRec.pages)
      ? indexRec.pages.map(function (p, i) {
          return {
            pageNum: Number(p && p.pageNum) || i + 1,
            text: String((p && p.text) || "")
          };
        })
      : [];
    const record = {
      fileId: String(indexRec.fileId),
      fileName: String(indexRec.fileName || ""),
      pageCount: Number(indexRec.pageCount) || cleanPages.length,
      pages: cleanPages,
      updatedAt: Date.now()
    };

    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const tx = db.transaction(TEXT_INDEX_STORE_NAME, "readwrite");
          tx.objectStore(TEXT_INDEX_STORE_NAME).put(record);
          tx.oncomplete = function () {
            resolve(true);
          };
          tx.onerror = function () {
            resolve(false);
          };
        });
      })
      .catch(function (err) {
        console.warn("[luzheng-filestore] 保存 pdf_text_index 失败:", err);
        return false;
      });
  }

  /**
   * 按 fileId 读取 pdf_text_index 中的分页全文索引记录。
   * @param {string} fileId - 文件 ID
   * @returns {Promise<object | null>} 索引对象或 null
   */
  function getPdfTextIndex(fileId) {
    if (!fileId || !isSupported()) {
      return Promise.resolve(null);
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          if (!db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) {
            resolve(null);
            return;
          }
          const tx = db.transaction(TEXT_INDEX_STORE_NAME, "readonly");
          const req = tx.objectStore(TEXT_INDEX_STORE_NAME).get(fileId);
          req.onsuccess = function () {
            resolve(req.result || null);
          };
          req.onerror = function () {
            resolve(null);
          };
        });
      })
      .catch(function () {
        return null;
      });
  }

  /**
   * 批量读取 pdf_text_index 全部记录（fileId -> indexRec），兼容读取旧版 ::text 条目。
   * @returns {Promise<Record<string, object>>} 映射对象
   */
  function getAllPdfTextIndexes() {
    if (!isSupported()) {
      return Promise.resolve({});
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          const map = {};
          const readLegacy = function () {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              resolve(map);
              return;
            }
            const txL = db.transaction(STORE_NAME, "readonly");
            const reqL = txL.objectStore(STORE_NAME).openCursor();
            reqL.onsuccess = function (event) {
              const cursor = event.target.result;
              if (cursor) {
                const val = cursor.value;
                if (val && val.kind === "text-index" && val.parentId && !map[val.parentId] && val.text) {
                  map[val.parentId] = {
                    fileId: val.parentId,
                    fileName: "",
                    pageCount: 1,
                    pages: [{ pageNum: 1, text: val.text }]
                  };
                }
                cursor.continue();
              } else {
                resolve(map);
              }
            };
            reqL.onerror = function () {
              resolve(map);
            };
          };

          if (!db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) {
            readLegacy();
            return;
          }
          const tx = db.transaction(TEXT_INDEX_STORE_NAME, "readonly");
          const req = tx.objectStore(TEXT_INDEX_STORE_NAME).openCursor();
          req.onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
              const val = cursor.value;
              if (val && val.fileId && Array.isArray(val.pages)) {
                map[val.fileId] = val;
              }
              cursor.continue();
            } else {
              readLegacy();
            }
          };
          req.onerror = function () {
            readLegacy();
          };
        });
      });
  }

  /**
   * 删除 pdf_text_index 中指定 fileId 的索引记录。
   * @param {string} fileId - 文件 ID
   * @returns {Promise<void>}
   */
  function deletePdfTextIndex(fileId) {
    if (!fileId || !isSupported()) {
      return Promise.resolve();
    }
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          if (!db.objectStoreNames.contains(TEXT_INDEX_STORE_NAME)) {
            resolve();
            return;
          }
          const tx = db.transaction(TEXT_INDEX_STORE_NAME, "readwrite");
          tx.objectStore(TEXT_INDEX_STORE_NAME).delete(fileId);
          tx.oncomplete = function () {
            resolve();
          };
          tx.onerror = function () {
            resolve();
          };
        });
      })
      .catch(function () {
        // 删除失败不阻断上层流程
      });
  }

  App.FileStore = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    STORE_NAME: STORE_NAME,
    TEXT_INDEX_STORE_NAME: TEXT_INDEX_STORE_NAME,
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    isSupported: isSupported,
    isPdfFile: isPdfFile,
    formatBytes: formatBytes,
    saveFile: saveFile,
    saveFileRecord: saveFileRecord,
    deleteFileRecord: deleteFileRecord,
    getFileRecord: getFileRecord,
    getConstructionPhotoRecord: getConstructionPhotoRecord,
    updateConstructionPhotoRecord: updateConstructionPhotoRecord,
    getFileObjectUrl: getFileObjectUrl,
    downloadFile: downloadFile,
    deleteFile: deleteFile,
    getStorageStats: getStorageStats,
    saveFileText: saveFileText,
    getFileText: getFileText,
    getAllFileTexts: getAllFileTexts,
    savePdfTextIndex: savePdfTextIndex,
    getPdfTextIndex: getPdfTextIndex,
    getAllPdfTextIndexes: getAllPdfTextIndexes,
    deletePdfTextIndex: deletePdfTextIndex,
    extractPdfText: extractPdfText,
    findTextSnippet: findTextSnippet
  };
})(window);
