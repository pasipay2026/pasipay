import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";

let serviceWorkerSource: string;

beforeAll(async () => {
  serviceWorkerSource = await readFile(new URL("../../public/sw.js", import.meta.url), "utf8");
});

function createServiceWorker(fetchImplementation: typeof fetch) {
  const handlers: Record<string, (event: Record<string, unknown>) => void> = {};
  const offlineResponse = new Response("offline shell");
  const cachedEntries: RequestInfo[] = [];
  let installAssets: string[] = [];
  let skipWaitingCalls = 0;
  const caches = {
    match: async (request: RequestInfo | URL) => (
      String(request).endsWith("/offline.html") ? offlineResponse : undefined
    ),
    open: async () => ({
      addAll: async (assets: string[]) => { installAssets = assets; },
      put: async (request: RequestInfo) => { cachedEntries.push(request); },
      keys: async () => [],
      delete: async () => true,
    }),
    keys: async () => [],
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
      handlers.message({ data });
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
  it("serves the offline shell for failed navigations without caching private HTML", async () => {
    const worker = createServiceWorker(async () => {
      throw new Error("offline");
    });

    const response = await worker.fetch({ url: "https://pasipay.test/profile" });
    expect(await response?.text()).toBe("offline shell");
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
      "/offline.html",
      "/offline.js",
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
