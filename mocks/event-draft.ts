import type { EventCategory } from "@/features/events/event-categories";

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
  locationMapUrl: string;
  description: string;
  bannerImageUrl: string;
  additionalImageUrls: string[];
  category: EventCategory | "";
  gatewayFeeBearer: "organizer" | "buyer";
  keyword: string;
  smsCode?: string;
  tickets: MockTicket[];
};

export const initialEventDraft: MockEventDraft = {
  eventName: "",
  date: "",
  time: "",
  venue: "",
  locationMapUrl: "",
  description: "",
  bannerImageUrl: "",
  additionalImageUrls: [],
  category: "",
  gatewayFeeBearer: "organizer",
  keyword: "",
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
    (draft.locationMapUrl !== undefined && typeof draft.locationMapUrl !== "string") ||
    typeof draft.description !== "string" ||
    (draft.bannerImageUrl !== undefined && typeof draft.bannerImageUrl !== "string") ||
    (draft.additionalImageUrls !== undefined &&
      (!Array.isArray(draft.additionalImageUrls) ||
        !draft.additionalImageUrls.every((url) => typeof url === "string"))) ||
    (draft.category !== undefined &&
      draft.category !== "" &&
      draft.category !== "concert" &&
      draft.category !== "festival" &&
      draft.category !== "match" &&
      draft.category !== "travels") ||
    (draft.gatewayFeeBearer !== undefined &&
      draft.gatewayFeeBearer !== "organizer" &&
      draft.gatewayFeeBearer !== "buyer") ||
    (typeof draft.keyword !== "string" && typeof draft.smsCode !== "string") ||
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
