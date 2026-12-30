import { describe, expect, it } from "vitest";
import {
  getOfflineWorkspaceLabel,
  isPublicEventDetailPath,
} from "../../lib/pwa/offline-navigation";

describe("offline workspace navigation", () => {
  it.each([
    ["/admin", "Admin"],
    ["/admin/activity", "Admin"],
    ["/chief-admin", "Chief Admin"],
    ["/chief-admin/admins", "Chief Admin"],
    ["/organizer", "Organizer"],
    ["/organizer/events", "Organizer"],
    ["/usher", "Usher"],
    ["/usher/check", "Usher"],
  ])("labels %s as the %s workspace", (pathname, label) => {
    expect(getOfflineWorkspaceLabel(pathname)).toBe(label);
  });

  it("does not match unrelated paths with a workspace prefix", () => {
    expect(getOfflineWorkspaceLabel("/administrator")).toBeNull();
    expect(getOfflineWorkspaceLabel("/events")).toBeNull();
  });

  it("recognizes individual public event detail routes", () => {
    expect(isPublicEventDetailPath("/events/event-123")).toBe(true);
    expect(isPublicEventDetailPath("/events")).toBe(false);
    expect(isPublicEventDetailPath("/events/event-123/tickets")).toBe(false);
  });
});
