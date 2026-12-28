import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function statusLabel(value: string) {
  const label = value.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default async function OrganizerEventTicketsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id, name")
    .eq("id", eventId)
    .maybeSingle();

  if (eventError) {
    return <main className="page-shell"><p role="alert">Event details could not be loaded. Refresh and retry.</p></main>;
  }
  if (!event) notFound();

  const { data: tickets, error } = await supabase
    .from("tickets")
    .select("id, ticket_type_id, status, created_at, used_at")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(100);
  const typeIds = [...new Set((tickets ?? []).map((ticket) => ticket.ticket_type_id))];
  const typeResult = typeIds.length
    ? await supabase.from("ticket_types").select("id, name").in("id", typeIds)
    : { data: [], error: null };
  const typeNames = new Map((typeResult.data ?? []).map((type) => [type.id, type.name]));

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Ticket records</span>
      </header>

      <section className="organizer-layout">
        <Link className="back-link" href={`/organizer/events/${eventId}`} aria-label="Back to event details" title="Back to event details">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <div className="organizer-heading">
          <div>
            <p className="eyebrow">Live event records</p>
            <h1>Tickets</h1>
            <p className="intro">Ticket status for {event.name}. Buyer contact details and ticket codes are not shown.</p>
          </div>
        </div>

        {error || typeResult.error ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Ticket records could not be loaded</h2>
            <p>Refresh the page to retry. No ticket status was changed.</p>
          </div>
        ) : (
          <section className="details-card organizer-table-card" aria-labelledby="tickets-heading">
            <h2 id="tickets-heading">Recent tickets</h2>
            {(tickets ?? []).length === 0 ? (
              <div className="empty-state" role="status">
                <h3>No tickets issued</h3>
                <p>Tickets appear here after a payment is verified and fulfilled.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <div className="responsive-table" role="table" aria-label="Live ticket records">
                    <div className="table-row table-header" role="row">
                      <span role="columnheader">Ticket record</span>
                      <span role="columnheader">Ticket type</span>
                      <span role="columnheader">Status</span>
                      <span role="columnheader">Issued</span>
                    </div>
                    {(tickets ?? []).map((ticket) => (
                      <div className="table-row" role="row" key={ticket.id}>
                        <span role="cell"><strong>{ticket.id.slice(0, 8).toUpperCase()}</strong></span>
                        <span role="cell">{typeNames.get(ticket.ticket_type_id) ?? "Ticket type unavailable"}</span>
                        <span role="cell"><span className={`status-badge status-${ticket.status}`}>{statusLabel(ticket.status)}</span></span>
                        <span role="cell"><time dateTime={ticket.created_at}>{new Date(ticket.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</time></span>
                      </div>
                    ))}
                  </div>
                </div>
                {(tickets ?? []).length === 100 && <p className="mt-4 text-sm text-[#5A5A5A]">Showing the 100 most recent tickets.</p>}
              </>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
