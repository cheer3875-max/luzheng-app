// 每次更新静态文件或标准数据时递增版本号，触发客户端平滑清理旧缓存
const CACHE_NAME = "luzheng-workbench-cache-v2.6.184";
const LAYOUT_IMG_CACHE = "luzheng-layout-images-v1";
const OWN_CACHE_PREFIXES = ["luzheng-workbench-cache-v", "luzheng-layout-images-v"];
const NAV_TIMEOUT_MS = 2000;
const INSTALL_FETCH_TIMEOUT_MS = 6000;

function fetchWithTimeout(req, timeoutMs) {
  if (typeof AbortController !== "function") {
    return fetch(req);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    try { ctrl.abort(); } catch (_) {}
  }, timeoutMs);
  return fetch(req, { signal: ctrl.signal }).then(function (resp) {
    clearTimeout(timer);
    return resp;
  }, function (err) {
    clearTimeout(timer);
    throw err;
  });
}

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./css/tokens.css",
  "./css/styles.css",
  "./js/utils.js",
  "./js/storage.js",
  "./js/imageStore.js",
  "./js/fileStore.js",
  "./lib/pizzip.min.js",
  "./js/docx-photo-injector.js",
  "./js/case-doc-builder.js",
  "./js/case-doc-exporter.js",
  "./js/modules/case-doc-export-modal.js",
  "./lib/docxtemplater.min.js",
  "./assets/templates/vms-template.docx",
  "./assets/templates/" + encodeURI("副卷卷内目录.xlsx"),
  "./assets/templates/" + encodeURI("正卷卷内目录.xlsx"),
  "./assets/templates/" + encodeURI("文书勘验笔录.xlsx"),
  "./assets/templates/" + encodeURI("文书询问笔录.xlsx"),
  "./assets/templates/" + encodeURI("结案报告.xlsx"),
  "./assets/templates/" + encodeURI("调查报告.xlsx"),
  "./assets/templates/" + encodeURI("现场照片张贴表模板.docx"),
  "./js/pdfParser.js",
  "./js/pdfScanner.js",
  "./js/idCardOcr.js",
  "./js/postcodeLookup.js",
  "./data/postcodes.js",
  "./data/postcodes.json",
  "./js/ui.js",
  "./js/data/compensation-standards.js",
  "./js/data/stake-library.js",
  "./js/data/changelog.js",
  "./js/data/custom-db.js",
  "./js/modules/action-bus.js",
  "./js/modules/issues-repair-tools.js",
  "./js/modules/issues-submodals.js",
  "./js/modules/issues-ratio-modal.js",
  "./js/modules/issues-checklist-modal.js",
  "./js/modules/issues.js",
  "./js/modules/compensation-tags.js",
  "./js/modules/compensation-saved-records.js",
  "./js/modules/compensation-timeline.js",
  "./js/modules/compensation.js",
  "./js/modules/control-zone.js",
  "./js/modules/under-bridge.js",
  "./js/modules/study.js",
  "./js/modules/routine.js",
  "./js/modules/contacts.js",
  "./js/modules/wps-parser.js",
  "./js/modules/patrol-route-planner.js",
  "./js/modules/patrol-construction-summary.js",
  "./js/modules/patrol-service-areas.js",
  "./js/modules/patrol-paste-modal.js",
  "./js/modules/patrol-rectify-pdf.js",
  "./js/modules/construction-stat-rules.js",
  "./js/modules/patrol-checks.js",
  "./js/modules/construction-audit.js",
  "./js/modules/shift-vehicles.js",
  "./js/modules/shift-crew.js",
  "./js/modules/shift-obstacles-rush.js",
  "./js/modules/shift-weekday-reminders.js",
  "./js/modules/shift-range-summary.js",
  "./js/modules/holiday-daily-report.js",
  "./js/modules/shift-stats.js",
  "./js/modules/work-highlights.js",
  "./js/modules/quick-report.js",
  "./js/modules/mobile-squad.js",
  "./js/modules/emergency-assets.js",
  "./js/modules/tunnel-check.js",
  "./js/modules/law-cards.js",
  "./js/modules/squad-dashboard.js",
  "./js/modules/news-ideas.js",
  "./js/modules/handover-sync.js",
  "./js/modules/vms-inspection.js",
  "./js/modules/construction-photo-docx.js",
  "./js/modules/squad-settings.js",
  "./js/modules/geo-utils.js",
  "./js/modules/road-features.js",
  "./js/modules/road-features-ui.js",
  "./js/modules/satellite-map-ui.js",
  "./js/modules/driver-claims-ui.js",
  "./js/modules/numeric-inputs.js",
  "./js/patrol-engine.js",
  "./js/modules/patrol-route-ui.js",
  "./js/config/project-config.js",
  "./js/modules/construction-excel-import.js",
  "./js/modules/construction-risk-engine.js",
  "./js/modules/handover.js",
  "./js/modules/realtime-sync.js",
  "./js/modules/realtime-dashboard.js",
  "./js/app.js"
];

let installingCoreAssets = false;

async function getCoreCacheStatus() {
  let cachedCount = 0;
  let missingAssets = CORE_ASSETS.slice();
  try {
    const cache = await caches.open(CACHE_NAME);
    const [keys, responses] = await Promise.all([
      cache.keys(),
      Promise.all(CORE_ASSETS.map(function (assetUrl) { return cache.match(assetUrl); }))
    ]);
    cachedCount = keys.length;
    missingAssets = CORE_ASSETS.filter(function (_, index) {
      return !responses[index] || !responses[index].ok;
    });
  } catch (_) {
    // 缓存无法查询时按未就绪处理，避免误报可离线使用。
  }
  return {
    cacheName: CACHE_NAME,
    cachedCount: cachedCount,
    expectedCount: CORE_ASSETS.length,
    ready: missingAssets.length === 0,
    missingAssets: missingAssets
  };
}

// 支持前端按需触发 SKIP_WAITING 与查询本地预缓存状态
self.addEventListener("message", function (event) {
  const data = event && event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    if (!installingCoreAssets) event.waitUntil(self.skipWaiting());
    return;
  }
  if (data.type === "GET_CACHE_STATUS" && event.ports && event.ports[0]) {
    event.waitUntil(getCoreCacheStatus().then(function (status) {
      event.ports[0].postMessage(status);
    }));
  }
});

/**
 * 批量预缓存启动资源，失败时保留旧 worker 可能正在使用的同名缓存。
 * @returns {Promise<void>} 全部必需资源写入成功后才完成
 */
async function precacheCoreAssets() {
  const cacheExisted = await caches.has(CACHE_NAME);
  const cache = await caches.open(CACHE_NAME);
  const canDiscard = !cacheExisted || (await cache.keys()).length === 0;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(function () { controller.abort(); }, INSTALL_FETCH_TIMEOUT_MS)
    : null;
  try {
    // 先校验整套响应，避免把错误页写进新版本缓存。
    const assets = await Promise.all(CORE_ASSETS.map(async function (assetUrl) {
      const url = new URL(assetUrl, self.registration.scope);
      const request = new Request(url, {
        cache: "no-cache",
        signal: controller ? controller.signal : undefined
      });
      const response = await fetch(request);
      if (!isUsableStaticResponse(response, url, assetUrl === "./" || assetUrl === "./index.html")) {
        throw new Error("预缓存资源不可用：" + assetUrl);
      }
      return { request, response };
    }));
    const writes = await Promise.allSettled(assets.map(function (asset) {
      return cache.put(asset.request, asset.response);
    }));
    const failure = writes.find(function (result) { return result.status === "rejected"; });
    if (failure) throw failure.reason;
  } catch (error) {
    if (controller) controller.abort();
    if (canDiscard) {
      try { await caches.delete(CACHE_NAME); } catch (_) {
        // 清理失败也必须拒绝安装，保留原始异常。
      }
    }
    throw error;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

self.addEventListener("install", function (event) {
  installingCoreAssets = true;
  event.waitUntil(precacheCoreAssets().then(function () {
    installingCoreAssets = false;
    return self.skipWaiting();
  }));
});

function isUsableStaticResponse(response, url, navigation) {
  if (!response || !response.ok) return false;
  const type = (response.headers.get("Content-Type") || "").toLowerCase();
  if (navigation || /\.html?$/i.test(url.pathname)) return type.includes("text/html");
  if (/\.m?js$/i.test(url.pathname)) return /(?:javascript|ecmascript)/.test(type);
  if (/\.css$/i.test(url.pathname)) return type.includes("text/css");
  if (/\.json$/i.test(url.pathname)) return /(?:\/|\+)json\b/.test(type);
  if (/\.(?:png|svg)$/i.test(url.pathname)) return type.startsWith("image/");
  return true;
}

let coreRepair = null;
async function serveCurrentAssets(request, url) {
  const navigation = request.mode === "navigate";
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (isUsableStaticResponse(cached, url, navigation)) return cached;

    const core = !url.search && CORE_ASSETS.some(function (path) {
      return new URL(path, self.registration.scope).href === url.href;
    });
    if (core) {
      // 缓存为空时尝试整套重拉；若为部分缺失（keys > 0），允许按单文件回退联网补齐并回写缓存，避免永久 503。
      if ((await cache.keys()).length === 0 && !coreRepair) {
        coreRepair = precacheCoreAssets().finally(function () { coreRepair = null; });
      }
      if (coreRepair) {
        await coreRepair;
        const refreshed = await cache.match(request);
        if (isUsableStaticResponse(refreshed, url, navigation)) return refreshed;
      }
      const response = await fetchWithTimeout(new Request(request.url, { cache: "no-cache" }),
        navigation ? NAV_TIMEOUT_MS : INSTALL_FETCH_TIMEOUT_MS);
      if (isUsableStaticResponse(response, url, navigation)) {
        try { await cache.put(request, response.clone()); } catch (_) {}
        return response;
      }
    } else {
      const response = await fetchWithTimeout(new Request(request.url, { cache: "no-cache" }),
        navigation ? NAV_TIMEOUT_MS : INSTALL_FETCH_TIMEOUT_MS);
      if (isUsableStaticResponse(response, url, navigation)) {
        try { await cache.put(request, response.clone()); } catch (_) {}
        return response;
      }
    }
  } catch (_) {
    // 资源未通过校验时返回明确的加载失败，由入口页提供恢复操作。
  }
  return new Response("当前版本资源不可用，请联网后重新加载。", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}

// 激活阶段清理旧版本缓存并立即接管所有页面，避免手机长期停留在旧版本
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME && key !== LAYOUT_IMG_CACHE &&
                OWN_CACHE_PREFIXES.some(function (prefix) { return key.startsWith(prefix); });
            })
            .map(function (key) {
              return caches.delete(key);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

// Local-First 弱网秒开策略（防隧道 Lie-fi 白屏）：
// - 外域请求（百度地图/GitHub Gist API 等）直接放行，绝不阻断或缓存
// - 导航与同源静态请求使用当前版本缓存，保留查询参数。
// - 同源静态资源：Cache-First，激活时清理本应用旧版本。
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") {
    return;
  }

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.search.indexOf("_t=") !== -1) {
    return;
  }

  // 静态「施工布设图」：独立持久缓存 + Cache-First（首次打开永久缓存，升级发版不重下，不阻塞首屏）
  if (url.pathname.indexOf("/%E6%96%BD%E5%B7%A5%E5%B8%83%E8%AE%BE%E5%9B%BE/") !== -1 || url.pathname.indexOf("/施工布设图/") !== -1) {
    event.respondWith(
      caches.open(LAYOUT_IMG_CACHE).then(function (imgCache) {
        return imgCache.match(event.request).then(function (cachedImg) {
          if (cachedImg) return cachedImg;
          return fetch(event.request).then(function (resp) {
            if (resp && resp.status === 200) {
              imgCache.put(event.request, resp.clone());
            }
            return resp;
          });
        });
      })
    );
    return;
  }

  event.respondWith(serveCurrentAssets(event.request, url));
});
