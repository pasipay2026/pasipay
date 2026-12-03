export type MockCheckResult =
  | "valid"
  | "already-used"
  | "not-found"
  | "unauthorized"
  | "system-error";

export type MockAssignedEvent = {
  id: string;
  name: string;
  date: string;
  startTime: string;
  venue: string;
};

export const mockAssignedEvents: MockAssignedEvent[] = [
  {
    id: "kampala-food-festival",
    name: "Kampala Food Festival",
    date: "2027-01-24",
    startTime: "12:00",
    venue: "Lugogo Cricket Oval",
  },
  {
    id: "ebivolu-music-night",
    name: "Ebivolu Music Night",
    date: "2026-12-18",
    startTime: "19:00",
    venue: "Kololo Independence Grounds",
  },
];

export type MockUsherCheckIn = {
  id: string;
  eventId: string;
  ticketType: string;
  checkedAt: string;
};

export const mockUsherCheckIns: MockUsherCheckIn[] = [
  {
    id: "K8P2M",
    eventId: "kampala-food-festival",
    ticketType: "Festival entry",
    checkedAt: "2026-11-29T20:14:00",
  },
  {
    id: "T6W3A",
    eventId: "kampala-food-festival",
    ticketType: "Festival entry",
    checkedAt: "2026-11-29T20:08:00",
  },
  {
    id: "Q7M2X",
    eventId: "ebivolu-music-night",
    ticketType: "Regular",
    checkedAt: "2026-11-28T19:42:00",
  },
];

export type MockCheckResponse = {
  result: MockCheckResult;
  ticketId: string;
  ticketType?: string;
  message: string;
};

export function getMockCheckResponse(ticketId: string): MockCheckResponse {
  const normalized = ticketId.trim().toUpperCase();

  if (normalized.startsWith("VALID")) {
    return {
      result: "valid",
      ticketId: normalized,
      ticketType: "Festival entry",
      message: "Prototype preview: this result would require a confirmed atomic backend check.",
    };
  }

  if (normalized.startsWith("USED")) {
    return {
      result: "already-used",
      ticketId: normalized,
      ticketType: "Festival entry",
      message: "Prototype preview: this ticket would be reported as already used.",
    };
  }

  if (normalized.startsWith("UNAUTHORIZED") || normalized === "AUTH0") {
    return {
      result: "unauthorized",
      ticketId: normalized,
      message: "Prototype preview: this Usher would not be authorized for the event.",
    };
  }

  if (normalized.startsWith("SYSTEM") || normalized === "ERR01") {
    return {
      result: "system-error",
      ticketId: normalized,
      message: "Prototype preview: a backend check would have failed and must be retried.",
    };
  }

  return {
    result: "not-found",
    ticketId: normalized,
    message: "Prototype preview: no matching ticket was found.",
  };
}
