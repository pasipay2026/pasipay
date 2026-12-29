import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";

let offlinePageSource: string;

beforeAll(async () => {
  offlinePageSource = await readFile(new URL("../../public/offline.js", import.meta.url), "utf8");
});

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

class ElementMock {
  children: ElementMock[] = [];
  textContent = "";
  className = "";
  href = "";
  src = "";
  alt = "";
  download = "";

  constructor(readonly tagName: string) {}

  append(child: ElementMock) {
    this.children.push(child);
  }
}

function textContent(node: ElementMock): string {
  return [node.textContent, ...node.children.map(textContent)].join(" ");
}

function findElement(node: ElementMock, tagName: string): ElementMock | undefined {
  if (node.tagName === tagName) return node;
  return node.children.map((child) => findElement(child, tagName)).find(Boolean);
}

function renderOfflinePage(pathname: string, entries: Record<string, unknown>) {
  const localStorage = new MemoryStorage();
  Object.entries(entries).forEach(([key, value]) => {
    localStorage.setItem(
      key,
      key === `${storagePrefix}active-user` ? String(value) : JSON.stringify(value),
    );
  });
  const nodes = new Map([
    ["offline-title", new ElementMock("h1")],
    ["offline-content", new ElementMock("section")],
  ]);
  runInNewContext(offlinePageSource, {
    localStorage,
    document: {
      getElementById: (id: string) => nodes.get(id),
      createElement: (tagName: string) => new ElementMock(tagName),
    },
    window: { location: { pathname } },
    console,
    Date,
    Map,
    Number,
    String,
    JSON,
    encodeURIComponent,
    decodeURIComponent,
  });
  return nodes;
}

const storagePrefix = "pasipay:offline:v1:";
const userId = "user-1";
const ticketsKey = `${storagePrefix}user:${userId}:tickets`;

describe("PasiPay offline page", () => {
  it("renders saved account information on the profile route", () => {
    const nodes = renderOfflinePage("/profile", {
      [`${storagePrefix}active-user`]: userId,
      [`${storagePrefix}user:${userId}:profile`]: {
        savedAt: "2026-12-29T00:00:00.000Z",
        value: { name: "Amina", email: "amina@example.test", phone: "+256700000000", roleLabel: "Attendee" },
      },
    });

    expect(nodes.get("offline-title")?.textContent).toBe("Your saved profile");
    expect(textContent(nodes.get("offline-content")!)).toContain("amina@example.test");
    expect(textContent(nodes.get("offline-content")!)).toContain("Profile editing and account security actions are unavailable offline.");
  });

  it("renders saved orders and saved QR tickets only for an account-owned order", () => {
    const reference = "ORDER/ONE";
    const nodes = renderOfflinePage(`/order/${encodeURIComponent(reference)}`, {
      [`${storagePrefix}active-user`]: userId,
      [ticketsKey]: {
        savedAt: "2026-12-29T00:00:00.000Z",
        value: { orders: [{ order_reference: reference }] },
      },
      [`${storagePrefix}order:${encodeURIComponent(reference)}`]: {
        savedAt: "2026-12-29T00:00:00.000Z",
        value: {
          order: { order_reference: reference, status: "paid" },
          ticketData: {
            event: { name: "Festival", venue: "Kampala", starts_at: "2027-01-10T18:00:00.000Z" },
            tickets: [{
              id: "ticket-1",
              ticket_type: "General",
              ticket_code: "ABC123",
              status: "active",
              qr_code_data_url: "data:image/png;base64,AAAA",
            }],
          },
        },
      },
    });

    expect(nodes.get("offline-title")?.textContent).toBe("Your saved ticket");
    expect(textContent(nodes.get("offline-content")!)).toContain("ABC123");
    expect(textContent(nodes.get("offline-content")!)).toContain("may have changed since it was saved");

    const image = findElement(nodes.get("offline-content")!, "img");
    expect(image?.src).toBe("data:image/png;base64,AAAA");

    const unauthorized = renderOfflinePage("/order/OTHER", {
      [`${storagePrefix}active-user`]: userId,
      [ticketsKey]: {
        savedAt: "2026-12-29T00:00:00.000Z",
        value: { orders: [{ order_reference: reference }] },
      },
    });
    expect(unauthorized.get("offline-title")?.textContent).toBe("You're offline");
    expect(textContent(unauthorized.get("offline-content")!)).not.toContain("ABC123");
  });
});
