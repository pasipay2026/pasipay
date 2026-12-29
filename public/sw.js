const CACHE_NAME = "pasipay-static-v4";
const OFFLINE_PAGE = "/offline.html";
const OFFLINE_SCRIPT = "/offline.js";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
        OFFLINE_PAGE,
        OFFLINE_SCRIPT,
        "/pasipay-logo.svg",
        "/pasipay-icon-192.png",
        "/pasipay-icon-512.png",
        "/pasipay-icon-maskable-192.png",
        "/pasipay-icon-maskable-512.png",
      ]),
    ),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith("pasipay-") && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/") || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (
        await caches.match(OFFLINE_PAGE)
        ?? new Response("You are offline. Reconnect to PasiPay to continue.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      )),
    );
    return;
  }

  if (url.pathname === OFFLINE_SCRIPT) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => cachedResponse ?? fetch(request)),
    );
    return;
  }

  const isStaticAsset = request.destination === "script"
    || request.destination === "style"
    || request.destination === "image"
    || request.destination === "font";
  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(request).then(async (cachedResponse) => {
      if (cachedResponse) return cachedResponse;
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    }),
  );
});
