export const EVENT_CATEGORIES = [
  { value: "concert", label: "Concert" },
  { value: "festival", label: "Festival" },
  { value: "match", label: "Match" },
  { value: "travels", label: "Travels" },
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number]["value"];

export function isEventCategory(value: unknown): value is EventCategory {
  return EVENT_CATEGORIES.some((category) => category.value === value);
}
