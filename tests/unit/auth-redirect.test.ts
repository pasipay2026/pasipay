import { describe, expect, it } from "vitest";
import { getRedirectPathForRole, getSafeRedirectPathForRole } from "../../lib/auth/redirect";

describe("account role redirects", () => {
  it("sends Attendees to their tickets and other roles to their workspaces", () => {
    expect(getRedirectPathForRole("attendee")).toBe("/my-tickets");
    expect(getRedirectPathForRole("organizer")).toBe("/organizer");
    expect(getRedirectPathForRole("usher")).toBe("/usher");
    expect(getRedirectPathForRole("admin")).toBe("/admin");
  });

  it("preserves only same-site destinations allowed for the signed-in role", () => {
    expect(getSafeRedirectPathForRole("attendee", "/checkout/event-id?ticket=vip")).toBe("/checkout/event-id?ticket=vip");
    expect(getSafeRedirectPathForRole("attendee", "/organizer")).toBe("/my-tickets");
    expect(getSafeRedirectPathForRole("organizer", "/events")).toBe("/organizer");
  });

  it.each(["attendee", "organizer", "usher", "admin", "chief_admin"] as const)(
    "returns %s users to checkout after sign-in",
    (role) => {
      const checkoutPath = "/checkout/event-id?ticket=vip&quantity=2";
      expect(getSafeRedirectPathForRole(role, checkoutPath)).toBe(checkoutPath);
    },
  );

  it.each(["https://example.test", "//example.test", "/\\example.test"])(
    "rejects external redirect %s",
    (requestedPath) => {
      expect(getSafeRedirectPathForRole("attendee", requestedPath)).toBe("/my-tickets");
    },
  );
});
