/* Network-first Service Worker for HTML/CSS/JS with versioned cache */

const CACHE_NAME = "lightsout-v2";
const PRECACHE_ASSETS = [
  "/",
  "/static/index.html",
  "/static/manifest.webmanifest",
  "/static/assets/favicon.svg",
  "/static/css/tokens.css",
  "/static/css/base.css",
  "/static/css/glass.css",
  "/static/css/board.css",
  "/static/css/animations.css",
  "/static/css/screens.css",
  "/static/js/main.js",
  "/static/js/state.js",
  "/static/js/board.js",
  "/static/js/api.js",
  "/static/js/audio.js",
  "/static/js/ailab.js",
  "/static/js/tutorial.js",
  "/static/js/storage.js",
  "/static/js/theme.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) return;

  // Network-first strategy so fresh code is always served when online
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
