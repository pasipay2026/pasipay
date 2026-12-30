import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";

let serviceWorkerSource: string;

beforeAll(async () => {
  serviceWorkerSource = await readFile(new URL("../../public/sw.js", import.meta.url), "utf8");
});

function getRequestUrl(request: unknown): string {
  if (typeof request === "string") return request;
  if (request instanceof Request) return request.url;
  if (request instanceof URL) return request.href;
  if (
    typeof request === "object"
    && request !== null
    && "url" in request
    && typeof request.url === "string"
  ) {
    return request.url;
  }
  return String(request);
}

function createServiceWorker(fetchImplementation: typeof fetch) {
  const handlers: Record<string, (event: Record<string, unknown>) => void> = {};
  const cachedEntries: RequestInfo[] = [];
  const cacheEntries = new Map<string, Map<string, Response>>();
  let installAssets: string[] = [];
  let skipWaitingCalls = 0;
  const cacheKey = (request: RequestInfo) => getRequestUrl(request);
  const getCache = (name: string) => {
    let entries = cacheEntries.get(name);
    if (!entries) {
      entries = new Map();
      cacheEntries.set(name, entries);
    }
    return {
      addAll: async (assets: string[]) => { installAssets = assets; },
      put: async (request: RequestInfo, response: Response) => {
        cachedEntries.push(request);
        entries?.set(cacheKey(request), response.clone());
      },
      match: async (request: RequestInfo) => entries?.get(cacheKey(request))?.clone(),
    };
  };
  const caches = {
    match: async (request: RequestInfo) => {
      for (const entries of cacheEntries.values()) {
        const response = entries.get(cacheKey(request));
        if (response) return response.clone();
      }
      return undefined;
    },
    open: async (name: string) => getCache(name),
    keys: async () => Array.from(cacheEntries.keys()),
    delete: async (name: string) => cacheEntries.delete(name),
  };

  runInNewContext(serviceWorkerSource, {
    URL,
    Response,
    Promise,
    caches,
    fetch: fetchImplementation,
    self: {
      location: { origin: "https://pasipay.test", href: "https://pasipay.test/sw.js" },
      clients: { claim: async () => {} },
      addEventListener: (type: string, callback: (event: Record<string, unknown>) => void) => {
        handlers[type] = callback;
      },
      skipWaiting: async () => { skipWaitingCalls += 1; },
    },
  });

  return {
    cachedEntries,
    get installAssets() { return installAssets; },
    get skipWaitingCalls() { return skipWaitingCalls; },
    message(data: unknown) {
      const pending: Promise<unknown>[] = [];
      handlers.message({
        data,
        waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
      });
      return Promise.all(pending);
    },
    fetch(request: Partial<Request> & { url: string }) {
      let response: Promise<Response> | undefined;
      handlers.fetch({
        request: {
          method: "GET",
          mode: "navigate",
          destination: "document",
          ...request,
        },
        respondWith: (value: Promise<Response>) => { response = value; },
      });
      return response;
    },
    install() {
      let completion: Promise<void> | undefined;
      handlers.install({ waitUntil: (promise: Promise<void>) => { completion = promise; } });
      return completion;
    },
  };
}

describe("PasiPay service worker", () => {
  it("caches the home page and serves it after a navigation fails offline", async () => {
    let online = true;
    const worker = createServiceWorker(async (request) => {
      if (!online) throw new Error("offline");
      return new Response(`<main>${new URL(getRequestUrl(request)).pathname}</main>`, {
        headers: { "Content-Type": "text/html" },
      });
    });

    await worker.fetch({ url: "https://pasipay.test/" });
    online = false;
    const response = await worker.fetch({ url: "https://pasipay.test/" });

    expect(await response?.text()).toBe("<main>/</main>");
    expect(response?.status).toBe(200);
  });

  it("caches signed-in pages separately and clears them on sign-out", async () => {
    let online = true;
    const worker = createServiceWorker(async (request) => {
      if (!online) throw new Error("offline");
      return new Response(`<main>${new URL(getRequestUrl(request)).pathname}</main>`, {
        headers: { "Content-Type": "text/html" },
      });
    });

    await worker.fetch({ url: "https://pasipay.test/profile" });
    await worker.fetch({ url: "https://pasipay.test/" });
    online = false;
    expect(await (await worker.fetch({ url: "https://pasipay.test/profile" }))?.text())
      .toBe("<main>/profile</main>");

    await worker.message({ type: "CLEAR_PRIVATE_PAGES" });
    expect(await (await worker.fetch({ url: "https://pasipay.test/profile" }))?.text())
      .toBe("<main>/</main>");
  });

  it("caches the current document and same-origin application assets on request", async () => {
    const worker = createServiceWorker(async (request) => {
      const url = new URL(getRequestUrl(request));
      return new Response(url.pathname.endsWith(".js") ? "app js" : "<main>Help</main>", {
        headers: { "Content-Type": url.pathname.endsWith(".js") ? "text/javascript" : "text/html" },
      });
    });

    await worker.message({
      type: "CACHE_DOCUMENT",
      url: "https://pasipay.test/help",
      assets: [
        "https://pasipay.test/_next/static/app.js",
        "https://other.example/app.js",
      ],
    });

    expect(worker.cachedEntries).toHaveLength(2);
    expect(worker.cachedEntries.map(getRequestUrl)).toEqual([
      "https://pasipay.test/help",
      "https://pasipay.test/_next/static/app.js",
    ]);
  });

  it("does not cache staff or authentication pages", async () => {
    const fetchImplementation = vi.fn(async () => new Response("<main>Private</main>", {
      headers: { "Content-Type": "text/html" },
    }));
    const worker = createServiceWorker(fetchImplementation);

    await worker.message({
      type: "CACHE_DOCUMENT",
      url: "https://pasipay.test/admin",
    });
    await worker.message({
      type: "CACHE_DOCUMENT",
      url: "https://pasipay.test/auth/sign-in",
    });

    expect(fetchImplementation).not.toHaveBeenCalled();
    expect(worker.cachedEntries).toEqual([]);
  });

  it("does not intercept API requests and installs only existing offline assets", async () => {
    const worker = createServiceWorker(async () => new Response("online"));
    const apiResponse = worker.fetch({
      url: "https://pasipay.test/api/v1/auth/me",
      mode: "cors",
      destination: "",
    });
    expect(apiResponse).toBeUndefined();

    await worker.install();
    expect(worker.installAssets).toEqual([
      "/pasipay-logo.svg",
      "/pasipay-icon-192.png",
      "/pasipay-icon-512.png",
      "/pasipay-icon-maskable-192.png",
      "/pasipay-icon-maskable-512.png",
    ]);
    expect(worker.skipWaitingCalls).toBe(0);

    worker.message({ type: "SKIP_WAITING" });
    expect(worker.skipWaitingCalls).toBe(1);
  });
});
