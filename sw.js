/* Buck Book offline cache (service worker).
   On install it saves a copy of every app file on the phone; after that the app opens from that copy,
   with or without signal (stands are often out of coverage). build-app.ps1 changes VERSION on every
   build, which makes the phone fetch the new files once and drop the old copy. The hunt log itself is
   not in here: it lives in the app's own storage (IndexedDB "buckbook") and an update never touches it.
   The cache names start with "buckbook-" so they never collide with Bite Book on the same website. */
const VERSION = "2026.12.09-1934";
const CACHE = "buckbook-" + VERSION;
const FILES = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  // Devin's animal pictures (2026-12-09), used in both looks
  ...["buck", "doe", "coyote", "turkey"].flatMap(a => ["animals/" + a + "-head.png", "animals/" + a + "-body.png"])
];
const FONTS = "buckbook-fonts"; // Google Fonts, cached the first time they load so the look survives offline

self.addEventListener("install", e => {
  // cache:"reload" skips the browser's own HTTP cache, so a new version never mixes in stale files
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // only ever deletes Buck Book's own old copies, never Bite Book's
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("buckbook-") && k !== CACHE && k !== FONTS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  // app files: phone copy first (instant, works offline), network only for anything not cached
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
