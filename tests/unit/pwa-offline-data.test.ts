import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOfflineAccountData,
  saveOfflineOrderSnapshot,
  saveOfflineSnapshot,
} from "../../lib/pwa/offline-data";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const storage = new MemoryStorage();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PWA offline account data", () => {
  it("stores account snapshots and only saves ticket details for an order in My Tickets", () => {
    expect(saveOfflineSnapshot("user-1", "profile", { name: "Amina" })).toBe(true);
    expect(saveOfflineSnapshot("user-1", "tickets", {
      orders: [{ order_reference: "ORDER-1" }],
      notifications: [{ event_id: "event-1" }],
    })).toBe(true);
    expect(saveOfflineSnapshot("user-1", "tickets", {
      orders: [{ order_reference: "ORDER-1" }],
    })).toBe(true);
    expect(JSON.parse(storage.getItem("pasipay:offline:v1:user:user-1:tickets") || "{}").value.notifications)
      .toHaveLength(1);

    expect(saveOfflineOrderSnapshot("ORDER-2", { order: { status: "paid" } })).toBe(false);
    expect(saveOfflineOrderSnapshot("ORDER-1", { order: { status: "paid" } })).toBe(true);
    expect(storage.getItem("pasipay:offline:v1:order:ORDER-1")).toContain('"status":"paid"');
  });

  it("removes previous-account snapshots when a different account uses the device", () => {
    saveOfflineSnapshot("user-1", "profile", { name: "Amina" });
    saveOfflineSnapshot("user-2", "profile", { name: "Joseph" });

    expect(storage.getItem("pasipay:offline:v1:active-user")).toBe("user-2");
    expect(storage.getItem("pasipay:offline:v1:user:user-1:profile")).toBeNull();
    expect(storage.getItem("pasipay:offline:v1:user:user-2:profile")).toContain("Joseph");
  });

  it("clears saved account and ticket data on sign-out", () => {
    saveOfflineSnapshot("user-1", "profile", { name: "Amina" });
    clearOfflineAccountData();

    expect(storage.length).toBe(0);
  });
});
