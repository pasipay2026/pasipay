import { describe, expect, it } from "vitest";
import {
  filterPublicEvents,
  formatPublicEventCategory,
  getGoogleMapsUrl,
  getPublicEventCategories,
} from "../../features/events/public/public-event-utils";

const events = [
  { name: "Kampala Jazz Night", venue: "City Hall", description: null, category: "concert" },
  { name: "Food Market", venue: "Kololo", description: "Local food stalls", category: "festival" },
  { name: "Acoustic Evening", venue: "City Hall", description: null, category: " concert " },
  { name: "Community Run", venue: "Lake Road", description: null, category: null },
];

describe("public event category filters", () => {
  it("returns unique, trimmed categories in a stable order", () => {
    expect(getPublicEventCategories(events)).toEqual(["concert", "festival"]);
  });

  it("applies category and case-insensitive search together", () => {
    expect(filterPublicEvents(events, "KAMPALA", "concert").map((event) => event.name))
      .toEqual(["Kampala Jazz Night"]);
    expect(filterPublicEvents(events, "lake road", null).map((event) => event.name))
      .toEqual(["Community Run"]);
  });

  it("formats category keywords for display", () => {
    expect(formatPublicEventCategory("food-and_drink")).toBe("Food And Drink");
  });
});

describe("Google Maps location links", () => {
  it("returns supported HTTPS Maps links and omits empty or unsupported links", () => {
    expect(getGoogleMapsUrl("https://maps.app.goo.gl/example")).toBe("https://maps.app.goo.gl/example");
    expect(getGoogleMapsUrl("https://www.google.com/maps/place/Kampala")).toBe("https://www.google.com/maps/place/Kampala");
    expect(getGoogleMapsUrl("")).toBeNull();
    expect(getGoogleMapsUrl("http://maps.google.com/example")).toBeNull();
    expect(getGoogleMapsUrl("https://example.com/maps")).toBeNull();
  });
});
