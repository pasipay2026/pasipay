import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, UserRound } from "lucide-react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PaginationControls from "@/components/ui/pagination-controls";
import { getEventStatusInfo } from "@/features/events/event-status";

const PAGE_SIZE = 50;
const MAX_OFFSET = 10_000;

export default async function AdminEventsPage({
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
  const { data: events, error, count } = await supabase
    .from("events")
    .select("id, organizer_id, name, starts_at, ends_at, venue, status", { count: "exact" })
    .order("starts_at", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + PAGE_SIZE - 1);
  if ((count ?? 0) > 0 && offset >= (count ?? 0)) {
    redirect(`/admin/events?page=${Math.ceil((count ?? 0) / PAGE_SIZE)}`);
  }

  const organizerIds = [...new Set((events ?? []).map((event) => event.organizer_id))];
  const payoutResult = organizerIds.length
    ? await supabase
      .from("organizer_payout_accounts")
      .select("organizer_id, legal_name")
      .in("organizer_id", organizerIds)
    : { data: [], error: null };
  const sellers = new Map((payoutResult.data ?? []).map((account) => [account.organizer_id, account.legal_name]));

  return (
    <div className="admin-events-page">
      <header className="admin-events-heading">
        <div>
          <p className="admin-page-eyebrow">Read-only event view</p>
          <h2>Events</h2>
          <p>Review event schedules, sellers and current platform status.</p>
        </div>
        {!error && (
          <div className="admin-events-count" aria-label={`${count ?? 0} total events`}>
            <strong>{count ?? 0}</strong>
            <span>{(count ?? 0) === 1 ? "Event" : "Events"}</span>
          </div>
        )}
      </header>
      {error || payoutResult.error ? (
        <section className="admin-events-empty is-error" role="alert">
          <h3>Events could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : (events ?? []).length === 0 ? (
        <div className="admin-events-empty">
          <span className="admin-events-empty-icon"><CalendarDays aria-hidden="true" /></span>
          <h3>No events</h3>
          <p>There are no event records in the platform yet.</p>
        </div>
      ) : (
        <>
          <div className="admin-events-list">
            {(events ?? []).map((event) => {
              const statusInfo = getEventStatusInfo(event);
              const eventDate = new Intl.DateTimeFormat("en-UG", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Africa/Kampala",
              }).format(new Date(event.starts_at));
              return (
                <Link
                  key={event.id}
                  href={`/admin/events/${event.id}`}
                  className="admin-event-card"
                >
                  <div className="admin-event-card-main">
                    <div className="admin-event-card-heading">
                      <h3>{event.name}</h3>
                      <span className={`status-badge status-${statusInfo.style}`}>{statusInfo.label}</span>
                    </div>
                    <div className="admin-event-card-meta">
                      <span>
                        <CalendarDays aria-hidden="true" />
                        {eventDate}
                      </span>
                      <span>
                        <MapPin aria-hidden="true" />
                        {event.venue}
                      </span>
                      <span>
                        <UserRound aria-hidden="true" />
                        {sellers.get(event.organizer_id) ?? "Seller not provided"}
                      </span>
                    </div>
                  </div>
                  <span className="admin-event-card-action" aria-hidden="true">
                    <ArrowRight />
                  </span>
                </Link>
              );
            })}
          </div>
          {(count ?? 0) > PAGE_SIZE && (
            <PaginationControls
              href="/admin/events"
              page={page}
              hasNextPage={offset + PAGE_SIZE < (count ?? 0)}
            />
          )}
        </>
      )}
    </div>
  );
}
