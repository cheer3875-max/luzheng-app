// 每次更新静态文件或标准数据时递增版本号，触发客户端平滑清理旧缓存
const CACHE_NAME = "luzheng-workbench-cache-v2.6.147";
const LAYOUT_IMG_CACHE = "luzheng-layout-images-v1";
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
  "./css/styles.css",
  "./js/utils.js",
  "./js/storage.js",
  "./js/imageStore.js",
  "./js/fileStore.js",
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
  "./js/modules/emergency-assets.js",
  "./js/modules/tunnel-check.js",
  "./js/modules/law-cards.js",
  "./js/modules/squad-dashboard.js",
  "./js/modules/news-ideas.js",
  "./js/modules/handover-sync.js",
  "./js/modules/squad-settings.js",
  "./js/modules/geo-utils.js",
  "./js/modules/road-features.js",
  "./js/modules/road-features-ui.js",
  "./js/modules/satellite-map-ui.js",
  "./js/modules/driver-claims-ui.js",
  "./js/modules/numeric-inputs.js",
  "./js/modules/patrol-route-ui.js",
  "./js/config/project-config.js",
  "./js/modules/construction-excel-import.js",
  "./js/modules/construction-risk-engine.js",
  "./js/modules/handover.js",
  "./js/modules/realtime-sync.js",
  "./js/modules/realtime-dashboard.js",
  "./js/app.js"
];

// 支持前端按需触发 SKIP_WAITING 与查询本地预缓存状态
self.addEventListener("message", function (event) {
  const data = event && event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "GET_CACHE_STATUS" && event.ports && event.ports[0]) {
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.keys();
    }).then(function (keys) {
      event.ports[0].postMessage({
        cacheName: CACHE_NAME,
        cachedCount: keys.length,
        expectedCount: CORE_ASSETS.length,
        ready: keys.length >= CORE_ASSETS.length
      });
    }).catch(function () {
      event.ports[0].postMessage({ cacheName: CACHE_NAME, cachedCount: 0, expectedCount: CORE_ASSETS.length, ready: false });
    });
  }
});

// 安装阶段容错预缓存（Promise.allSettled）：单文件弱网超时不导致整个 SW 安装回滚
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return Promise.allSettled(
          CORE_ASSETS.map(function (assetUrl) {
            return fetchWithTimeout(new Request(assetUrl, { cache: "no-cache" }), INSTALL_FETCH_TIMEOUT_MS)
              .then(function (response) {
                if (response && response.ok) {
                  return cache.put(assetUrl, response);
                }
                return null;
              })
              .catch(function () {
                return null;
              });
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

// 激活阶段清理旧版本缓存并立即接管所有页面，避免手机长期停留在旧版本
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME && key !== LAYOUT_IMG_CACHE;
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
// - 导航请求（mode === 'navigate'）：Cache-First + ignoreSearch:true，仅本地无缓存时走 <=2s 短超时网络
// - 同源静态资源：Cache-First（版本升级靠递增 CACHE_NAME 并在 activate 清理旧缓存）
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

  if (event.request.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html", { ignoreSearch: true }).then(function (cachedIndex) {
        if (cachedIndex) {
          return cachedIndex;
        }
        return caches.match(event.request, { ignoreSearch: true }).then(function (cachedReq) {
          if (cachedReq) {
            return cachedReq;
          }
          return fetchWithTimeout(new Request(event.request.url, { cache: "no-cache" }), NAV_TIMEOUT_MS)
            .then(function (networkResponse) {
              if (networkResponse && networkResponse.status === 200) {
                const clone = networkResponse.clone();
                caches.open(CACHE_NAME).then(function (cache) {
                  cache.put("./index.html", clone);
                });
              }
              return networkResponse;
            })
            .catch(function () {
              return caches.match("./index.html", { ignoreSearch: true }).then(function (fallback) {
                return fallback || new Response("当前处于离线状态且未找到本地缓存资源。", {
                  status: 503,
                  headers: { "Content-Type": "text/plain; charset=utf-8" }
                });
              });
            });
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(function (cached) {
      if (cached) {
        return cached;
      }
      return caches.match(event.request, { ignoreSearch: true }).then(function (cachedIgnoreSearch) {
        if (cachedIgnoreSearch) {
          return cachedIgnoreSearch;
        }
        return fetchWithTimeout(new Request(event.request.url, { cache: "no-cache" }), INSTALL_FETCH_TIMEOUT_MS)
          .then(function (networkResponse) {
            if (networkResponse && networkResponse.status === 200) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then(function (cache) {
                cache.put(event.request, clone);
              });
            }
            return networkResponse;
          })
          .catch(function () {
            return new Response("当前处于离线状态且未找到本地缓存资源。", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" }
            });
          });
      });
    })
  );
});
