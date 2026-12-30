"use client";

const STORAGE_PREFIX = "pasipay:offline:v1:";
const PUBLIC_STORAGE_PREFIX = "pasipay:offline:public:v1:";
const ACTIVE_USER_KEY = `${STORAGE_PREFIX}active-user`;
const PRIVATE_PAGES_CACHE_NAME = "pasipay-private-pages-v1";

type Snapshot<T> = {
  savedAt: string;
  value: T;
};

export type OfflinePublicSnapshot =
  | { type: "home"; value: unknown }
  | { type: "events"; page: number; value: unknown }
  | { type: "event"; eventId: string; value: unknown };

type TicketOrder = {
  order_reference: string;
};

type TicketListSnapshot = {
  orders: TicketOrder[];
};

function userSnapshotKey(userId: string, type: "profile" | "tickets") {
  return `${STORAGE_PREFIX}user:${encodeURIComponent(userId)}:${type}`;
}

function publicSnapshotKey(snapshot: OfflinePublicSnapshot) {
  if (snapshot.type === "events") {
    return `${PUBLIC_STORAGE_PREFIX}events:${snapshot.page}`;
  }
  if (snapshot.type === "event") {
    return `${PUBLIC_STORAGE_PREFIX}event:${encodeURIComponent(snapshot.eventId)}`;
  }
  return `${PUBLIC_STORAGE_PREFIX}home`;
}

function readSnapshot<T>(key: string): Snapshot<T> | null {
  try {
    const value = localStorage.getItem(key);
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed !== "object"
      || parsed === null
      || !("savedAt" in parsed)
      || typeof parsed.savedAt !== "string"
      || !("value" in parsed)
    ) {
      return null;
    }
    return parsed as Snapshot<T>;
  } catch (error) {
    console.error("PasiPay could not read saved offline data.", error);
    return null;
  }
}

async function clearPrivatePageCache() {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    await window.caches.delete(PRIVATE_PAGES_CACHE_NAME);
  } catch (error) {
    console.error("PasiPay could not clear cached account pages.", error);
  }
}

export function saveOfflinePublicSnapshot(snapshot: OfflinePublicSnapshot): boolean {
  try {
    localStorage.setItem(
      publicSnapshotKey(snapshot),
      JSON.stringify({ savedAt: new Date().toISOString(), value: snapshot.value }),
    );
    return true;
  } catch (error) {
    console.error("PasiPay could not save public information for offline viewing.", error);
    return false;
  }
}

function clearStoredOfflineData() {
  try {
    const keysToRemove: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(STORAGE_PREFIX)) keysToRemove.push(key);
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch (error) {
    console.error("PasiPay could not clear saved offline data.", error);
  }
}

export function saveOfflineSnapshot(
  userId: string,
  type: "profile" | "tickets",
  value: unknown,
): boolean {
  try {
    const activeUserId = localStorage.getItem(ACTIVE_USER_KEY);
    if (activeUserId && activeUserId !== userId) {
      clearStoredOfflineData();
      void clearPrivatePageCache();
    }
    localStorage.setItem(ACTIVE_USER_KEY, userId);
    const key = userSnapshotKey(userId, type);
    const existing = readSnapshot<Record<string, unknown>>(key);
    const snapshotValue = existing
      && typeof existing.value === "object"
      && existing.value !== null
      && typeof value === "object"
      && value !== null
      ? { ...existing.value, ...value }
      : value;
    localStorage.setItem(
      key,
      JSON.stringify({ savedAt: new Date().toISOString(), value: snapshotValue }),
    );
    return true;
  } catch (error) {
    console.error("PasiPay could not save data for offline viewing.", error);
    return false;
  }
}

export function saveOfflineOrderSnapshot(
  orderReference: string,
  value: unknown,
): boolean {
  try {
    const userId = localStorage.getItem(ACTIVE_USER_KEY);
    if (!userId) return false;
    const tickets = readSnapshot<TicketListSnapshot>(userSnapshotKey(userId, "tickets"));
    if (!tickets?.value.orders.some((order) => order.order_reference === orderReference)) {
      return false;
    }
    localStorage.setItem(
      `${STORAGE_PREFIX}order:${encodeURIComponent(orderReference)}`,
      JSON.stringify({ savedAt: new Date().toISOString(), value }),
    );
    return true;
  } catch (error) {
    console.error("PasiPay could not save ticket details for offline viewing.", error);
    return false;
  }
}

export function readOfflineOrderSnapshot(orderReference: string): unknown {
  return readSnapshot<unknown>(
    `${STORAGE_PREFIX}order:${encodeURIComponent(orderReference)}`,
  )?.value ?? null;
}

export async function prepareOfflineAccountData(userId: string): Promise<void> {
  let activeUserId: string | null;
  try {
    activeUserId = localStorage.getItem(ACTIVE_USER_KEY);
  } catch (error) {
    console.error("PasiPay could not identify the account for offline data.", error);
    await clearPrivatePageCache();
    return;
  }

  if (activeUserId !== userId) {
    clearStoredOfflineData();
    await clearPrivatePageCache();
  }
}

export function cacheOfflineAccountPages(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.ready.then((registration) => {
    const worker = registration.active;
    if (!worker) return;
    ["/profile", "/my-tickets"].forEach((pathname) => {
      worker.postMessage({
        type: "CACHE_DOCUMENT",
        url: new URL(pathname, window.location.origin).href,
      });
    });
  }).catch((error: unknown) => {
    console.error("PasiPay could not prepare account pages for offline viewing.", error);
  });
}

export async function clearOfflineAccountData(): Promise<void> {
  clearStoredOfflineData();
  await clearPrivatePageCache();
}
