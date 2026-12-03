export type OrganizerEventStatus = "draft" | "active" | "suspended";

export type OrganizerEventTicket = {
  id: string;
  name: string;
  priceUGX: number;
  capacity: number;
};

export type OrganizerEvent = {
  id: string;
  organizerId: string;
  name: string;
  description: string;
  date: string;
  startTime: string;
  venue: string;
  smsCode: string;
  status: OrganizerEventStatus;
  tickets: OrganizerEventTicket[];
};

export const PROTOTYPE_ORGANIZER_ID = "prototype-organizer";

const organizerEvents: OrganizerEvent[] = [
  {
    id: "ebivolu-music-night",
    organizerId: PROTOTYPE_ORGANIZER_ID,
    name: "Ebivolu Music Night",
    description: "A live music evening featuring local artists.",
    date: "2026-12-18",
    startTime: "19:00",
    venue: "Kololo Independence Grounds",
    smsCode: "EBIVOLU",
    status: "draft",
    tickets: [
      { id: "regular", name: "Regular", priceUGX: 30000, capacity: 150 },
      { id: "vip", name: "VIP", priceUGX: 65000, capacity: 40 },
    ],
  },
  {
    id: "kampala-food-festival",
    organizerId: PROTOTYPE_ORGANIZER_ID,
    name: "Kampala Food Festival",
    description: "A day of local food, music, and community.",
    date: "2027-01-24",
    startTime: "12:00",
    venue: "Lugogo Cricket Oval",
    smsCode: "FOODDAY",
    status: "active",
    tickets: [
      { id: "entry", name: "Festival entry", priceUGX: 25000, capacity: 300 },
    ],
  },
  {
    id: "makers-market",
    organizerId: PROTOTYPE_ORGANIZER_ID,
    name: "Weekend Makers Market",
    description: "A market for independent makers and small businesses.",
    date: "2026-12-06",
    startTime: "10:00",
    venue: "Acacia Mall Courtyard",
    smsCode: "MAKERS",
    status: "suspended",
    tickets: [
      { id: "general", name: "General entry", priceUGX: 15000, capacity: 200 },
    ],
  },
];

export function getPrototypeOrganizerEvents(organizerId: string): OrganizerEvent[] {
  return organizerEvents.filter((event) => event.organizerId === organizerId);
}

export function getPrototypeOrganizerEvent(
  organizerId: string,
  eventId: string,
): OrganizerEvent | undefined {
  return organizerEvents.find(
    (event) => event.organizerId === organizerId && event.id === eventId,
  );
}

function isPrototypeOrganizerEvent(value: unknown, organizerId: string): value is OrganizerEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<OrganizerEvent>;
  return (
    typeof event.id === "string" &&
    event.organizerId === organizerId &&
    typeof event.name === "string" &&
    typeof event.description === "string" &&
    typeof event.date === "string" &&
    typeof event.startTime === "string" &&
    typeof event.venue === "string" &&
    typeof event.smsCode === "string" &&
    (event.status === "draft" || event.status === "active" || event.status === "suspended") &&
    Array.isArray(event.tickets) &&
    event.tickets.every((ticket) => {
      if (!ticket || typeof ticket !== "object") return false;
      const candidate = ticket as Partial<OrganizerEventTicket>;
      return (
        typeof candidate.id === "string" &&
        typeof candidate.name === "string" &&
        typeof candidate.priceUGX === "number" &&
        Number.isSafeInteger(candidate.priceUGX) &&
        candidate.priceUGX > 0 &&
        typeof candidate.capacity === "number" &&
        Number.isSafeInteger(candidate.capacity) &&
        candidate.capacity > 0
      );
    })
  );
}

export function isPrototypeOrganizerEventList(
  value: unknown,
  organizerId: string,
): value is OrganizerEvent[] {
  return (
    Array.isArray(value) &&
    value.every((event) => isPrototypeOrganizerEvent(event, organizerId)) &&
    new Set(value.map((event) => event.id)).size === value.length
  );
}
