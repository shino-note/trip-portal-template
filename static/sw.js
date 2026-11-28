// Trip Portal service worker: cache the app shell so the portal opens
// instantly (and offline-read-only) during the trip. API responses are
// NEVER cached — settlement data must always be live.
const CACHE = "trip-portal-shell";
const SHELL = ["/", "/app.js", "/style.css", "/assets/hero.png", "/icons/icon-192.png"];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.pathname.startsWith("/api/")) return; // network only
  if (url.origin !== self.location.origin) return; // never cache cross-origin (map tiles, CDN, FX API)
  // Stale-while-revalidate for the shell and static files.
  ev.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(ev.request);
      const network = fetch(ev.request)
        .then((res) => { if (res.ok) cache.put(ev.request, res.clone()); return res; })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
