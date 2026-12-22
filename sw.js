// 每次更新静态文件或标准数据时递增版本号，触发客户端平滑刷新缓存
const CACHE_NAME = "luzheng-workbench-cache-v2";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon.svg",
  "./css/styles.css",
  "./js/utils.js",
  "./js/storage.js",
  "./js/ui.js",
  "./js/data/compensation-standards.js",
  "./js/modules/issues.js",
  "./js/modules/compensation.js",
  "./js/modules/control-zone.js",
  "./js/modules/routine.js",
  "./js/modules/contacts.js",
  "./js/app.js"
];

// 安装阶段预缓存核心页面、脚本与两份结构化赔偿标准，保证户外无信号离线可用
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache.addAll(CORE_ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

// 激活阶段清理旧版本缓存，避免手机长期占用过期资源
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_NAME;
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

// 网络优先、失败回退离线缓存：有网时获取最新版本，断网时立即返回本地缓存
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") {
    return;
  }

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(event.request)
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
        return caches.match(event.request).then(function (cached) {
          if (cached) {
            return cached;
          }
          if (event.request.mode === "navigate") {
            return caches.match("./index.html");
          }
          return new Response("当前处于离线状态且未找到本地缓存资源。", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
        });
      })
  );
});
