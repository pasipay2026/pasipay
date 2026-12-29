import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

const offlineScript = readFileSync(
  fileURLToPath(new URL("../../public/offline.js", import.meta.url)),
  "utf8",
);

class OfflineElement {
  readonly children: OfflineElement[] = [];
  textContent = "";
  className = "";
  href = "";
  tagName = "";

  append(child: OfflineElement) {
    this.children.push(child);
  }
}

function getText(element: OfflineElement): string {
  return [
    element.textContent,
    ...element.children.map(getText),
  ].join(" ");
}

function getLinks(element: OfflineElement): OfflineElement[] {
  return [
    ...(element.tagName === "a" ? [element] : []),
    ...element.children.flatMap(getLinks),
  ];
}

function renderOfflinePage(
  pathname: string,
  snapshots: Record<string, unknown>,
) {
  const storage = new Map(
    Object.entries(snapshots).map(([key, value]) => [key, JSON.stringify(value)]),
  );
  const title = new OfflineElement();
  const content = new OfflineElement();

  runInNewContext(offlineScript, {
    document: {
      createElement: (tagName: string) => {
        const element = new OfflineElement();
        element.tagName = tagName;
        return element;
      },
      getElementById: (id: string) => id === "offline-title" ? title : content,
    },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
    },
    window: { location: { pathname, search: "" } },
    console: { error: vi.fn() },
  });

  return { title, content };
}

describe("PasiPay offline public pages", () => {
  it("renders a saved home spotlight and links to saved event details", () => {
    const savedAt = "2026-12-29T00:00:00.000Z";
    const { title, content } = renderOfflinePage("/", {
      "pasipay:offline:public:v1:home": {
        savedAt,
        value: { featuredEvent: { id: "event-1", name: "Fik Concert", venue: "Kampala", starts_at: savedAt } },
      },
      "pasipay:offline:public:v1:events:1": {
        savedAt,
        value: [{ id: "event-2", name: "Festival", venue: "Entebbe", starts_at: savedAt }],
      },
      "pasipay:offline:public:v1:event:event-1": {
        savedAt,
        value: { event: { id: "event-1", name: "Fik Concert" } },
      },
    });

    expect(title.textContent).toBe("PasiPay home");
    expect(getText(content)).toContain("Fik Concert");
    expect(getText(content)).toContain("Festival");
    expect(getText(content)).toContain("Booking and payments need an internet connection.");
    expect(getLinks(content).map((link) => link.href)).toContain("/events/event-1");
  });

  it("renders cached event details without allowing offline ticket booking", () => {
    const savedAt = "2026-12-29T00:00:00.000Z";
    const { title, content } = renderOfflinePage("/events/event-1", {
      "pasipay:offline:public:v1:event:event-1": {
        savedAt,
        value: {
          event: {
            id: "event-1",
            name: "Fik Concert",
            venue: "Kampala",
            starts_at: savedAt,
            ticket_types: [{ name: "General", price_ugx: 10000 }],
          },
        },
      },
    });

    expect(title.textContent).toBe("Fik Concert");
    expect(getText(content)).toContain("UGX 10,000");
    expect(getText(content)).toContain("Ticket booking and payment are unavailable offline.");
    expect(getLinks(content).map((link) => link.href)).toContain("/events");
  });
});
