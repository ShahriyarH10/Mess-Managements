/* Service worker: makes the app installable and lets the app shell open offline.
   Network-first for this site's own files (HTML/JS/CSS aren't fingerprinted, so a
   fresh copy always wins when online); the cache is only the offline fallback.
   Supabase and any other origin are never touched: no API data or tokens are cached. */
const CACHE = "mm-shell-v1";
const SHELL = ["./", "index.html", "manifest.webmanifest", "assets/favicon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // Supabase etc.: straight to network
  if (url.pathname.startsWith("/supabase/") || url.pathname.startsWith("/tests/")) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("index.html");
        return Response.error();
      })
  );
});
