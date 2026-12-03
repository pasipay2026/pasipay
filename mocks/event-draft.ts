export type MockTicket = {
  id: number;
  name: string;
  price: string;
  capacity: string;
};

export type MockEventDraft = {
  eventName: string;
  date: string;
  time: string;
  venue: string;
  description: string;
  gatewayFeeBearer: "organizer" | "buyer";
  smsCode: string;
  tickets: MockTicket[];
};

export const initialEventDraft: MockEventDraft = {
  eventName: "",
  date: "",
  time: "",
  venue: "",
  description: "",
  gatewayFeeBearer: "organizer",
  smsCode: "EBIVOLU",
  tickets: [{ id: 1, name: "", price: "", capacity: "" }],
};

export function isMockEventDraft(value: unknown): value is MockEventDraft {
  if (!value || typeof value !== "object") return false;

  const draft = value as Partial<MockEventDraft>;
  if (
    typeof draft.eventName !== "string" ||
    typeof draft.date !== "string" ||
    typeof draft.time !== "string" ||
    typeof draft.venue !== "string" ||
    typeof draft.description !== "string" ||
    (draft.gatewayFeeBearer !== undefined &&
      draft.gatewayFeeBearer !== "organizer" &&
      draft.gatewayFeeBearer !== "buyer") ||
    typeof draft.smsCode !== "string" ||
    !Array.isArray(draft.tickets)
  ) {
    return false;
  }

  return draft.tickets.length > 0 && draft.tickets.every((ticket) =>
    typeof ticket === "object" &&
    ticket !== null &&
    typeof ticket.id === "number" &&
    typeof ticket.name === "string" &&
    typeof ticket.price === "string" &&
    typeof ticket.capacity === "string"
  );
}
