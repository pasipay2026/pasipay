export type MockTicketStatus = "active" | "used" | "replaced";

export type MockOrganizerTicket = {
  id: string;
  ticketType: string;
  status: MockTicketStatus;
};

export type MockTransaction = {
  id: string;
  ticketType: string;
  quantity: number;
  status: "initiated" | "pending" | "succeeded" | "failed" | "disputed" | "reversed" | "refunded";
  subtotalUGX: number;
  pasipayCommissionUGX: number;
  providerFeeUGX: number;
  organizerSplitUGX: number;
  settlementStatus: "pending_t1" | "settled_split" | "failed_transfer" | "held_dispute";
};

export type MockUsher = {
  id: string;
  name: string;
  status: "active" | "revoked";
};

export type MockEventOperations = {
  eventId: string;
  organizerId: string;
  grossFaceValueUGX: number;
  pasipayCommissionUGX: number;
  providerFeeUGX: number;
  organizerNetUGX: number;
  netSettledUGX: number;
  transactions: MockTransaction[];
  tickets: MockOrganizerTicket[];
  ushers: MockUsher[];
};

export const PROTOTYPE_PHASE5_ORGANIZER_ID = "prototype-organizer";

export const phase5Events: MockEventOperations[] = [
  {
    eventId: "kampala-food-festival",
    organizerId: PROTOTYPE_PHASE5_ORGANIZER_ID,
    grossFaceValueUGX: 75000,
    pasipayCommissionUGX: 7500,
    providerFeeUGX: 0,
    organizerNetUGX: 67500,
    netSettledUGX: 45000,
    transactions: [
      {
        id: "TX-001",
        ticketType: "Festival entry",
        quantity: 2,
        status: "succeeded",
        subtotalUGX: 50000,
        pasipayCommissionUGX: 5000,
        providerFeeUGX: 0,
        organizerSplitUGX: 45000,
        settlementStatus: "settled_split",
      },
      {
        id: "TX-002",
        ticketType: "Festival entry",
        quantity: 1,
        status: "succeeded",
        subtotalUGX: 25000,
        pasipayCommissionUGX: 2500,
        providerFeeUGX: 0,
        organizerSplitUGX: 22500,
        settlementStatus: "pending_t1",
      },
    ],
    tickets: [
      { id: "K8P2M", ticketType: "Festival entry", status: "active" },
      { id: "T6W3A", ticketType: "Festival entry", status: "used" },
      { id: "C9R4J", ticketType: "Festival entry", status: "replaced" },
    ],
    ushers: [
      { id: "M5X8B", name: "Amina N.", status: "active" },
      { id: "Q2N7D", name: "Peter O.", status: "revoked" },
    ],
  },
];

export function getPhase5Event(
  organizerId: string,
  eventId: string,
): MockEventOperations | undefined {
  return phase5Events.find(
    (event) => event.organizerId === organizerId && event.eventId === eventId,
  );
}
