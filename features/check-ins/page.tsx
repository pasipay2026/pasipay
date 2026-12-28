import Link from "next/link";
import { CalendarDays, MapPin, ScanLine } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import UsherCheckInForm from "@/features/check-ins/usher-check-in-form";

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

export default async function UsherDashboardPage() {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return <main className="page-shell"><p role="alert">Sign in again to view assigned events.</p></main>;
  }

  const { data: assignments, error: assignmentsError } = await supabase
    .from("usher_assignments")
    .select("event_id, status")
    .eq("usher_id", userData.user.id)
    .in("status", ["active", "pending"]);
  const pendingRequests = (assignments ?? []).filter((assignment) => assignment.status === "pending").length;
  const eventIds = [...new Set((assignments ?? []).flatMap((assignment) =>
    assignment.status === "active" && assignment.event_id ? [assignment.event_id] : []
  ))];
  const eventsResult = eventIds.length
    ? await supabase.from("events").select("id, name, starts_at, venue").in("id", eventIds).eq("status", "active")
    : { data: [], error: null };
  const assignedEventIds = (eventsResult.data ?? []).map((event) => event.id);
  const checksResult = assignedEventIds.length
    ? await supabase.from("check_ins").select("id, event_id, ticket_id, created_at").eq("usher_id", userData.user.id).eq("result", "valid").in("event_id", assignedEventIds).order("created_at", { ascending: false }).limit(20)
    : { data: [], error: null };

  const ticketIds = [...new Set((checksResult.data ?? []).flatMap((check) => check.ticket_id ? [check.ticket_id] : []))];
  const ticketsResult = ticketIds.length
    ? await supabase.from("tickets").select("id, ticket_type_id").in("id", ticketIds)
    : { data: [], error: null };
  const ticketTypeIds = [...new Set((ticketsResult.data ?? []).map((ticket) => ticket.ticket_type_id))];
  const ticketTypesResult = ticketTypeIds.length
    ? await supabase.from("ticket_types").select("id, name").in("id", ticketTypeIds)
    : { data: [], error: null };

  const loadError = assignmentsError || eventsResult.error || checksResult.error || ticketsResult.error || ticketTypesResult.error;
  const events = eventsResult.data ?? [];
  const eventById = new Map(events.map((event) => [event.id, event]));
  const ticketById = new Map((ticketsResult.data ?? []).map((ticket) => [ticket.id, ticket]));
  const typeById = new Map((ticketTypesResult.data ?? []).map((type) => [type.id, type.name]));

  return (
    <main className="page-shell">
      <section className="usher-dashboard-layout">
        <header className="usher-page-heading">
          <div>
            <p className="usher-page-eyebrow">Usher workspace</p>
            <h1>Event check-in</h1>
            <p>Scan tickets at the gate, verify attendees, and review your recent activity.</p>
          </div>
          <span className="usher-page-heading-icon"><ScanLine aria-hidden="true" /></span>
        </header>
        {pendingRequests > 0 && (
          <div className="pending-card" role="status">
            Your Usher signup is awaiting Organizer approval and active event assignments. Check-in access will appear here after both are set.
          </div>
        )}
        {loadError ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Usher data could not be loaded</h2>
            <p>Refresh the page to retry. No ticket status was changed.</p>
          </div>
        ) : (
          <>
            <UsherCheckInForm events={events.map((event) => ({ id: event.id, name: event.name }))} />
            <div className="usher-dashboard-grid">
              <section className="details-card usher-dashboard-card" aria-labelledby="assigned-events-heading">
                <div className="usher-dashboard-card-heading">
                  <div><p className="eyebrow">Your events</p><h2 id="assigned-events-heading">Assigned events</h2></div>
                  <span className="status-badge">{events.length}</span>
                </div>
                {events.length === 0 ? (
                  <div className="empty-state usher-dashboard-empty" role="status">
                    <h3>{pendingRequests > 0 ? "Waiting for Organizer approval" : "No active events assigned"}</h3>
                    <p>{pendingRequests > 0
                      ? "You will be able to check in tickets for this Organizer’s events after they approve your request."
                      : "Ask an Organizer for their Organizer ID, then request access when creating your Usher account."}</p>
                  </div>
                ) : (
                  <div className="usher-event-options">
                    {events.map((event) => (
                      <Link className="usher-event-option" href={`/usher/events/${event.id}/check-ins`} key={event.id}>
                        <strong>{event.name}</strong>
                        <span><CalendarDays aria-hidden="true" /> {formatDate(event.starts_at)}</span>
                        <span><MapPin aria-hidden="true" /> {event.venue}</span>
                        <span className="text-[#C95712]">View check-in records</span>
                      </Link>
                    ))}
                  </div>
                )}
              </section>
              <section className="details-card usher-dashboard-card" aria-labelledby="recent-checkins-heading">
                <div className="usher-dashboard-card-heading">
                  <div><p className="eyebrow">Latest activity</p><h2 id="recent-checkins-heading">Recent check-ins</h2></div>
                </div>
                {(checksResult.data ?? []).length === 0 ? (
                  <div className="empty-state usher-dashboard-empty" role="status">
                    <h3>No check-ins recorded</h3>
                    <p>Successful check-in records will appear here.</p>
                  </div>
                ) : (
                  <div className="usher-record-list">
                    {(checksResult.data ?? []).map((check) => {
                      const ticket = check.ticket_id ? ticketById.get(check.ticket_id) : null;
                      return (
                        <div className="usher-record-row" key={check.id}>
                          <div>
                            <strong className="usher-record-code">Ticket record {check.ticket_id?.slice(0, 8) ?? "unavailable"}</strong>
                            <span>{typeById.get(ticket?.ticket_type_id ?? "") ?? "Ticket type unavailable"} · {eventById.get(check.event_id)?.name ?? "Event unavailable"}</span>
                          </div>
                          <time dateTime={check.created_at}>{formatDate(check.created_at)}</time>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
