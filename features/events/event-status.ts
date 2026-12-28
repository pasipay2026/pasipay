export type EventStatusInfo = {
  label: string;
  style: string;
};

export function isEventEnded(
  event: { starts_at: string; ends_at?: string | null },
  now = Date.now(),
) {
  const endTime = event.ends_at
    ? Date.parse(event.ends_at)
    : Date.parse(event.starts_at) + 12 * 60 * 60 * 1000;
  return Number.isFinite(endTime) && endTime <= now;
}

export function getEventStatusInfo(
  event: { status: string; starts_at: string; ends_at?: string | null },
  now = Date.now(),
): EventStatusInfo {
  if (event.status === "suspended") return { label: "Suspended", style: "suspended" };
  if (event.status === "completed" || (event.status === "active" && isEventEnded(event, now))) {
    return { label: "Ended", style: "ended" };
  }

  return {
    label: event.status.charAt(0).toUpperCase() + event.status.slice(1),
    style: event.status,
  };
}
