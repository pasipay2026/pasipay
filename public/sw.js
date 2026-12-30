const CACHE_NAME = "pasipay-static-v7";
const PRIVATE_PAGES_CACHE_NAME = "pasipay-private-pages-v1";

function getNavigationCacheName(pathname) {
  const isPublicRoute = pathname === "/"
    || pathname === "/events"
    || pathname.startsWith("/events/")
    || pathname === "/help"
    || pathname.startsWith("/help/");
  if (isPublicRoute) return CACHE_NAME;

  const isPrivateRoute = pathname === "/profile"
    || pathname === "/my-tickets"
    || /^\/order\/[^/]+$/.test(pathname);
  return isPrivateRoute ? PRIVATE_PAGES_CACHE_NAME : null;
}

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/")
    || /\.(?:css|js|svg|png|jpe?g|webp|woff2?)$/i.test(url.pathname);
}

async function cacheDocument(url, assets = []) {
  const destination = new URL(url, self.location.origin);
  const cacheName = getNavigationCacheName(destination.pathname);
  if (destination.origin !== self.location.origin || !cacheName) return;

  const response = await fetch(destination.href, {
    cache: "no-store",
    credentials: "include",
    headers: { Accept: "text/html" },
  });
  let documentAssets = [];
  if (
    response.ok
    && response.headers.get("content-type")?.includes("text/html")
    && !response.redirected
  ) {
    const html = await response.clone().text();
    documentAssets = Array.from(
      html.matchAll(/(?:src|href)=["']([^"'<>]+)["']/g),
      (match) => match[1],
    );
    const cache = await caches.open(cacheName);
    await cache.put(destination.href, response);
  }

  const assetsToCache = Array.from(new Set([...assets, ...documentAssets])).slice(0, 100);
  await Promise.all(assetsToCache.map(async (asset) => {
    try {
      const assetUrl = new URL(asset, self.location.origin);
      if (assetUrl.origin !== self.location.origin || !isStaticAsset(assetUrl)) return;
      const assetResponse = await fetch(assetUrl.href);
      if (assetResponse.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(assetUrl.href, assetResponse);
      }
    } catch (error) {
      console.error("PasiPay could not cache an offline app asset.", error);
    }
  }));
}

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
  if (event.data?.type === "CACHE_DOCUMENT" && typeof event.data.url === "string") {
    event.waitUntil(
      cacheDocument(
        event.data.url,
        Array.isArray(event.data.assets) ? event.data.assets : [],
      ).catch((error) => {
        console.error("PasiPay could not cache an offline page.", error);
      }),
    );
  }
  if (event.data?.type === "CLEAR_PRIVATE_PAGES") {
    event.waitUntil(caches.delete(PRIVATE_PAGES_CACHE_NAME));
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => (
            cacheName.startsWith("pasipay-")
            && cacheName !== CACHE_NAME
            && cacheName !== PRIVATE_PAGES_CACHE_NAME
          ))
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
    const cacheName = getNavigationCacheName(url.pathname);
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (cacheName && response.ok && response.headers.get("content-type")?.includes("text/html")) {
            const cache = await caches.open(cacheName);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(async () => {
          if (cacheName) {
            const cache = await caches.open(cacheName);
            const cachedResponse = await cache.match(request);
            if (cachedResponse) return cachedResponse;
          }
          const publicCache = await caches.open(CACHE_NAME);
          const homePage = await publicCache.match(new URL("/", self.location.origin).href);
          if (homePage) return homePage;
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
