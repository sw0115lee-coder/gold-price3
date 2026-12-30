// 금·은·동 PWA Service Worker
const CACHE = "geumeundong-v3";
const SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = e.request.url;
  // 실시간 시세 API는 항상 네트워크
  if (url.includes("api.gold-api.com")) return;
  // 월별 시세는 네트워크 우선, 오프라인이면 마지막으로 받은 값
  if (url.endsWith("/data.json")) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url, copy))); }
      return r;
    }).catch(() => caches.match(url).then(r => r || Response.error())));
    return;
  }
  // 앱 셸은 캐시 우선
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
