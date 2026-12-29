import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ImagePlus, MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import PaginationControls from "@/components/ui/pagination-controls";
import { getEventStatusInfo } from "@/features/events/event-status";

const PAGE_SIZE = 50;
const MAX_OFFSET = 10_000;

type EventRow = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string | null;
  venue: string;
  status: string;
  banner_image_url: string | null;
};

type TicketTypeRow = {
  event_id: string;
  price_ugx: number;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

export default async function OrganizerEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  const requestedPage = Number(pageParam);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(requestedPage, Math.floor(MAX_OFFSET / PAGE_SIZE) + 1)
    : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const supabase = await createClient();
  const { data: eventsData, error: eventsError, count } = await supabase
    .from("events")
    .select("id, name, starts_at, ends_at, venue, status, banner_image_url", { count: "exact" })
    .order("status", { ascending: true })
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + PAGE_SIZE - 1);
  if ((count ?? 0) > 0 && offset >= (count ?? 0)) {
    redirect(`/organizer/events?page=${Math.ceil((count ?? 0) / PAGE_SIZE)}`);
  }

  const events = (eventsData ?? []) as EventRow[];
  let ticketTypes: TicketTypeRow[] = [];
  let loadError = eventsError?.message ?? "";

  if (!loadError && events.length > 0) {
    const { data, error } = await supabase
      .from("ticket_types")
      .select("event_id, price_ugx")
      .in("event_id", events.map((event) => event.id));
    if (error) loadError = error.message;
    else ticketTypes = (data ?? []) as TicketTypeRow[];
  }

  return (
    <section className="organizer-layout">
      <div className="organizer-heading">
        <div>
          <p className="eyebrow">My events</p>
          <h1>Your events</h1>
          <p className="intro">Drafts are private to your account until payout eligibility is confirmed and the event is activated.</p>
        </div>
        <Link className="primary-button organizer-create" href="/organizer/events/new">
          Create event
        </Link>
      </div>

      {loadError ? (
        <div className="empty-state draft-status-error" role="alert">
          <h2>Events could not be loaded</h2>
          <p>There was a problem loading your events. Refresh the page to try again.</p>
          <p className="sr-only">{loadError}</p>
        </div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          <h2>No events yet</h2>
          <p>Create a draft event and add its ticket types.</p>
          <Link className="primary-button" href="/organizer/events/new">Create event</Link>
        </div>
      ) : (
        <>
          <div className="event-list" aria-label="Organizer events">
            {events.map((event) => {
              const prices = ticketTypes
                .filter((ticket) => ticket.event_id === event.id)
                .map((ticket) => ticket.price_ugx);
              const statusInfo = getEventStatusInfo(event);
              return (
                <article className="event-list-card" key={event.id}>
                  <div className="event-list-banner">
                    {event.banner_image_url ? (
                      <img
                        src={event.banner_image_url}
                        alt={`${event.name} event banner`}
                      />
                    ) : (
                      <div className="event-list-banner-fallback" aria-hidden="true">
                        <ImagePlus />
                        <span>Event banner</span>
                      </div>
                    )}
                  </div>
                  <div className="event-list-main">
                    <div className="event-list-heading">
                      <h2>{event.name}</h2>
                      <span className={`status-badge status-${statusInfo.style}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <p className="event-meta event-meta-with-icon">
                      <CalendarDays aria-hidden="true" />
                      {formatDate(event.starts_at)}
                    </p>
                    <p className="event-meta event-meta-with-icon">
                      <MapPin aria-hidden="true" />
                      {event.venue}
                    </p>
                  </div>
                  <div className="event-list-actions">
                    <span className="event-ticket-summary">
                      {prices.length} ticket {prices.length === 1 ? "type" : "types"}
                      {prices.length > 0 && ` · ${formatUGX(Math.min(...prices))}+`}
                    </span>
                    <Link className="primary-button" href={`/organizer/events/${event.id}`}>
                      View details
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
          {(count ?? 0) > PAGE_SIZE && (
            <PaginationControls
              href="/organizer/events"
              page={page}
              hasNextPage={offset + PAGE_SIZE < (count ?? 0)}
            />
          )}
        </>
      )}
    </section>
  );
}
