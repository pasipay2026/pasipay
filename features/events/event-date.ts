const EVENT_TIME_ZONE = "Africa/Kampala";

function getCalendarDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);

  return { year, month, day };
}

function formatCalendarDate(value: Date) {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatKampalaDate(value: Date) {
  const { year, month, day } = getCalendarDate(value);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getMinimumEventDate(now = new Date()) {
  const { year, month, day } = getCalendarDate(now);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
  return formatCalendarDate(tomorrow);
}

export function isEventStartDateAllowed(startsAt: string, now = new Date()) {
  const start = new Date(startsAt);
  return Number.isFinite(start.getTime())
    && formatKampalaDate(start) >= getMinimumEventDate(now);
}
