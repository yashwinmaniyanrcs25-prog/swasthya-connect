const CACHE_VERSION = "swasthya-shell-v1";
const SHELL_ALLOWLIST = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg"];

function isAllowedStaticAsset(requestUrl) {
  if (requestUrl.origin !== self.location.origin) return false;
  const p = requestUrl.pathname;
  // Never cache any API, auth, AI, or document download endpoints
  if (
    p.startsWith("/api/") ||
    p.startsWith("/auth/") ||
    p.startsWith("/ai/") ||
    p === "/login" ||
    p === "/register" ||
    p === "/health"
  ) {
    return false;
  }
  if (SHELL_ALLOWLIST.includes(p)) return true;
  if (p.startsWith("/assets/")) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(SHELL_ALLOWLIST).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("swasthya-shell-") && k !== CACHE_VERSION)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const reqUrl = new URL(request.url);
  if (!isAllowedStaticAsset(reqUrl)) {
    return;
  }

  // Navigation requests fall back to cached /index.html shell when offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then((c) => c.put("/index.html", copy));
          }
          return resp;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Static shell & versioned assets: cache-first with network fallback
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((resp) => {
        if (resp && resp.ok && resp.type === "basic") {
          const copy = resp.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
        }
        return resp;
      });
    })
  );
});
