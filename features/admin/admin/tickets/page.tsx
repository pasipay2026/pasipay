import { CalendarCheck, TicketCheck, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

export default async function AdminTicketsPage() {
  const supabase = await createClient();
  const { data: tickets, error } = await supabase
    .from("tickets")
    .select("id, event_id, ticket_type_id, status, used_at")
    .order("created_at", { ascending: false })
    .limit(100);

  const eventIds = [...new Set((tickets ?? []).map((ticket) => ticket.event_id))];
  const typeIds = [...new Set((tickets ?? []).map((ticket) => ticket.ticket_type_id))];
  const [eventsResult, typesResult] = await Promise.all([
    eventIds.length
      ? supabase.from("events").select("id, name").in("id", eventIds)
      : Promise.resolve({ data: [], error: null }),
    typeIds.length
      ? supabase.from("ticket_types").select("id, name").in("id", typeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const eventsById = new Map((eventsResult.data ?? []).map((event) => [event.id, event.name]));
  const typesById = new Map((typesResult.data ?? []).map((ticketType) => [ticketType.id, ticketType.name]));
  const usedTickets = (tickets ?? []).filter((ticket) => ticket.status === "used").length;
  const activeTickets = (tickets ?? []).filter((ticket) => ticket.status === "active").length;

  return (
    <div className="admin-activity-content">
      <header className="admin-activity-section-heading">
        <div>
          <p>Data-minimized records</p>
          <h3>Tickets</h3>
          <span>Ticket status is read-only. Ticket codes and buyer identities are not exposed.</span>
        </div>
      </header>
      {error || eventsResult.error || typesResult.error ? (
        <section className="admin-activity-empty is-error" role="alert">
          <h3>Ticket records could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : (tickets ?? []).length === 0 ? (
        <div className="admin-activity-empty">
          <span><TicketCheck aria-hidden="true" /></span>
          <h3>No tickets</h3>
          <p>No ticket records are available.</p>
        </div>
      ) : (
        <>
          <section className="admin-activity-metrics" aria-label="Ticket summary">
            <article>
              <span className="is-green"><TicketCheck aria-hidden="true" /></span>
              <div><p>Records shown</p><strong>{tickets?.length ?? 0}</strong></div>
            </article>
            <article>
              <span className="is-green"><UserRound aria-hidden="true" /></span>
              <div><p>Active</p><strong>{activeTickets}</strong></div>
            </article>
            <article>
              <span><CalendarCheck aria-hidden="true" /></span>
              <div><p>Checked in</p><strong>{usedTickets}</strong></div>
            </article>
          </section>
          <div className="admin-ticket-record-list">
            {(tickets ?? []).map((ticket) => (
              <article key={ticket.id} className="admin-ticket-record-card">
                <div className="admin-ticket-record-main">
                  <span className="admin-ticket-record-icon"><TicketCheck aria-hidden="true" /></span>
                  <div>
                    <p>{eventsById.get(ticket.event_id) ?? "Event unavailable"}</p>
                    <span>{typesById.get(ticket.ticket_type_id) ?? "Ticket type unavailable"} · Record {ticket.id.slice(0, 8).toUpperCase()}</span>
                  </div>
                  <span className={`admin-activity-status status-${ticket.status}`}>{ticket.status}</span>
                </div>
                {ticket.used_at && <p className="admin-ticket-record-used">Checked in {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(ticket.used_at))}</p>}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
