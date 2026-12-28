export type PublicTicketType = {
  id: string;
  name: string;
  priceUGX: number;
  capacity: number;
};

export type PublicEvent = {
  id: string;
  name: string;
  description: string;
  date: string;
  startTime: string;
  venue: string;
  category: string | null;
  ticketTypes: PublicTicketType[];
};

const publicEvents: PublicEvent[] = [
  {
    id: "kampala-food-festival",
    name: "Kampala Food Festival",
    description: "A day of local food, music, and community.",
    date: "2027-01-24",
    startTime: "12:00",
    venue: "Lugogo Cricket Oval",
    category: "festival",
    ticketTypes: [
      { id: "entry", name: "Festival entry", priceUGX: 25000, capacity: 300 },
    ],
  },
];

export function getActivePublicEvents(): PublicEvent[] {
  return publicEvents;
}

export function getActivePublicEvent(eventId: string): PublicEvent | undefined {
  return publicEvents.find((event) => event.id === eventId);
}
