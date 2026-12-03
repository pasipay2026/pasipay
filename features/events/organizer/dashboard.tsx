import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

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
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return (
      <section className="space-y-4" role="alert">
        <h1 className="text-3xl font-extrabold">Organizer overview</h1>
        <p className="text-sm text-[#5A5A5A]">Your account could not be verified. Sign in again to continue.</p>
        <Link className="secondary-button" href="/auth/sign-in">Sign in</Link>
      </section>
    );
  }

  const { data: events, error: eventsError } = await supabase
    .from("events")
    .select("id, name, starts_at, venue, status")
    .order("starts_at", { ascending: true });

  let ticketCounts = new Map<string, { issued: number; used: number }>();
  let ticketsError = "";
  if (!eventsError && events && events.length > 0) {
    const { data: tickets, error } = await supabase
      .from("tickets")
      .select("event_id, status")
      .in("event_id", events.map((event) => event.id));
    if (error) {
      ticketsError = error.message;
    } else {
      ticketCounts = new Map();
      for (const ticket of tickets ?? []) {
        const totals = ticketCounts.get(ticket.event_id) ?? { issued: 0, used: 0 };
        if (ticket.status !== "cancelled" && ticket.status !== "refunded" && ticket.status !== "replaced") {
          totals.issued += 1;
        }
        if (ticket.status === "used") totals.used += 1;
        ticketCounts.set(ticket.event_id, totals);
      }
    }
  }

  const loadError = eventsError?.message || ticketsError;
  const eventList = events ?? [];
  const activeCount = eventList.filter((event) => event.status === "active").length;
  const issuedCount = [...ticketCounts.values()].reduce((total, item) => total + item.issued, 0);
  const usedCount = [...ticketCounts.values()].reduce((total, item) => total + item.used, 0);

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
              ["Events", eventList.length],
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
              {eventList.slice(0, 5).map((event) => {
                const counts = ticketCounts.get(event.id) ?? { issued: 0, used: 0 };
                return (
                  <article key={event.id} className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="font-extrabold">{event.name}</h3>
                      <p className="mt-1 text-sm text-[#5A5A5A]">{formatDate(event.starts_at)} · {event.venue}</p>
                      <p className="mt-1 text-xs text-[#5A5A5A]">{counts.issued} issued · {counts.used} checked in</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{event.status}</span>
                      <Link className="secondary-button" href={`/organizer/events/${event.id}`}>Details</Link>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}
    </div>
  );
}
