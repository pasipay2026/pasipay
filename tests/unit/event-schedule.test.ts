import { describe, expect, it } from "vitest";
import { getMinimumEventDate, isEventStartDateAllowed } from "../../features/events/event-date";
import { getEventStatusInfo } from "../../features/events/event-status";

describe("event scheduling", () => {
  const now = new Date("2026-12-27T18:00:00.000Z");

  it("allows dates starting tomorrow in Kampala and rejects today or earlier", () => {
    expect(getMinimumEventDate(now)).toBe("2026-12-28");
    expect(isEventStartDateAllowed("2026-12-27T21:00:00.000Z", now)).toBe(true);
    expect(isEventStartDateAllowed("2026-12-27T20:59:59.000Z", now)).toBe(false);
    expect(isEventStartDateAllowed("not-a-date", now)).toBe(false);
  });

  it("shows ended and suspended event states clearly", () => {
    expect(getEventStatusInfo({
      status: "active",
      starts_at: "2026-12-26T00:00:00.000Z",
      ends_at: null,
    }, now.getTime())).toEqual({ label: "Ended", style: "ended" });
    expect(getEventStatusInfo({
      status: "suspended",
      starts_at: "2026-12-28T00:00:00.000Z",
    }, now.getTime())).toEqual({ label: "Suspended", style: "suspended" });
  });
});
