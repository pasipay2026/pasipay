import type { Json } from "@/types/supabase";

export type PublicTicketType = {
  id: string;
  name: string;
  description: string | null;
  price_ugx: number;
  capacity: number;
  available_capacity?: number;
};

export type PublicEventFilterItem = {
  name: string;
  description: string | null;
  venue: string;
  category: string | null;
};

const GOOGLE_MAPS_HOSTS = new Set([
  "maps.app.goo.gl",
  "maps.google.com",
  "www.google.com",
  "google.com",
]);

export function getGoogleMapsUrl(value: string | null | undefined) {
  if (!value?.trim()) return null;

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !GOOGLE_MAPS_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isPublicTicketType(value: Json): value is PublicTicketType {
  return (
    typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && (typeof value.description === "string" || value.description === null)
    && typeof value.price_ugx === "number"
    && typeof value.capacity === "number"
    && (value.available_capacity === undefined || typeof value.available_capacity === "number")
  );
}

export function getPublicTicketTypes(value: Json): PublicTicketType[] {
  return Array.isArray(value) ? value.filter(isPublicTicketType) : [];
}

export function getAvailablePublicTicketTypes(ticketTypes: PublicTicketType[]) {
  return ticketTypes.filter(
    (ticket) => ticket.available_capacity === undefined || ticket.available_capacity > 0,
  );
}

export function getPublicEventHeroImage(
  bannerImageUrl: string | null | undefined,
  additionalImageUrls: string[] | null | undefined,
) {
  return bannerImageUrl ?? additionalImageUrls?.[0] ?? null;
}

export function getPublicEventCategories(events: Pick<PublicEventFilterItem, "category">[]) {
  return [...new Set(
    events
      .map((event) => event.category?.trim())
      .filter((category): category is string => Boolean(category)),
  )].sort((left, right) => left.localeCompare(right));
}

export function filterPublicEvents<T extends PublicEventFilterItem>(
  events: T[],
  query: string,
  category: string | null,
): T[] {
  const normalizedQuery = query.trim().toLowerCase();
  return events.filter((event) => {
    const matchesCategory = category === null || event.category === category;
    const matchesQuery = !normalizedQuery || [
      event.name,
      event.venue,
      event.description ?? "",
      event.category ?? "",
    ].some((value) => value.toLowerCase().includes(normalizedQuery));
    return matchesCategory && matchesQuery;
  });
}

export function formatPublicEventCategory(category: string) {
  return category
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
}
