const CACHE_NAME = "pasipay-static-v6";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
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
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    const isPublicRoute = url.pathname === "/"
      || url.pathname === "/events"
      || url.pathname.startsWith("/events/")
      || url.pathname === "/help"
      || url.pathname.startsWith("/help/");
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isPublicRoute && response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(async () => {
          if (isPublicRoute) {
            const cachedResponse = await caches.match(request);
            if (cachedResponse) return cachedResponse;
          }
          return new Response("You're offline. Reconnect to PasiPay to continue.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }),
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
