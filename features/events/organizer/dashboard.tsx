import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/supabase";

type DashboardEvent = {
  id: string;
  name: string;
  starts_at: string;
  venue: string;
  status: string;
  issued_count: number;
  used_count: number;
};

function isDashboardEvent(value: Json): value is DashboardEvent {
  return (
    typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && typeof value.starts_at === "string"
    && typeof value.venue === "string"
    && typeof value.status === "string"
    && typeof value.issued_count === "number"
    && typeof value.used_count === "number"
  );
}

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

export default async function OrganizerDashboardPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_organizer_dashboard");
  const summary = data?.[0];
  const eventList = Array.isArray(summary?.recent_events)
    ? summary.recent_events.filter(isDashboardEvent)
    : [];
  const loadError = error?.message ?? (!summary ? "Dashboard summary was unavailable." : "");
  const eventCount = summary?.event_count ?? 0;
  const activeCount = summary?.active_event_count ?? 0;
  const issuedCount = summary?.issued_ticket_count ?? 0;
  const usedCount = summary?.used_ticket_count ?? 0;

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Organizer workspace</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Overview</h1>
          <p className="mt-2 text-sm text-[#5A5A5A]">Live event and ticket counts from your Supabase account.</p>
        </div>
        <Link className="primary-button w-fit" href="/organizer/events/new">Create event</Link>
      </section>

      {loadError ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h2 className="font-extrabold">Overview could not be loaded</h2>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry. Your event data was not changed.</p>
          <p className="sr-only">{loadError}</p>
        </section>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-3" aria-label="Organizer metrics">
            {[
              ["Events", eventCount],
              ["Active events", activeCount],
              ["Tickets issued", issuedCount],
            ].map(([label, value]) => (
              <article key={label} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
                <p className="text-sm font-bold text-[#5A5A5A]">{label}</p>
                <p className="mt-3 text-3xl font-extrabold">{value}</p>
              </article>
            ))}
          </section>
          <p className="text-sm text-[#5A5A5A]">{usedCount} issued {usedCount === 1 ? "ticket has" : "tickets have"} been checked in.</p>
          {eventList.length === 0 ? (
            <section className="rounded-xl border border-[#E4E4E1] bg-white p-6">
              <h2 className="font-extrabold">No events yet</h2>
              <p className="mt-2 text-sm text-[#5A5A5A]">Create your first event draft to get started.</p>
              <Link className="primary-button mt-4" href="/organizer/events/new">Create event</Link>
            </section>
          ) : (
            <section className="space-y-3" aria-labelledby="upcoming-events-heading">
              <div className="flex items-center justify-between gap-4">
                <h2 id="upcoming-events-heading" className="text-xl font-extrabold">Your events</h2>
                <Link className="text-sm font-bold text-[#C95712] hover:underline" href="/organizer/events">View all</Link>
              </div>
              {eventList.map((event) => (
                <article key={event.id} className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="font-extrabold">{event.name}</h3>
                    <p className="mt-1 text-sm text-[#5A5A5A]">{formatDate(event.starts_at)} · {event.venue}</p>
                    <p className="mt-1 text-xs text-[#5A5A5A]">{event.issued_count} issued · {event.used_count} checked in</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{event.status}</span>
                    <Link className="secondary-button" href={`/organizer/events/${event.id}`}>Details</Link>
                  </div>
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
