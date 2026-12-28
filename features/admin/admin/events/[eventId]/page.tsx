import Link from "next/link";
import { ArrowLeft, CalendarDays, CheckCircle2, MapPin, ShieldCheck, Ticket, UserRound } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getEventStatusInfo } from "@/features/events/event-status";

export default async function AdminEventDetailsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: event, error } = await supabase
    .from("events")
    .select("id, organizer_id, name, description, venue, starts_at, ends_at, status")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return <p role="alert">Event details could not be loaded. Refresh and try again.</p>;
  }
  if (!event) notFound();
  const statusInfo = getEventStatusInfo(event);

  const [payoutResult, ticketTypesResult, ticketsResult, checksResult] = await Promise.all([
    supabase.from("organizer_payout_accounts").select("legal_name").eq("organizer_id", event.organizer_id).maybeSingle(),
    supabase.from("ticket_types").select("id, name, description, price_ugx, capacity, status").eq("event_id", eventId).order("created_at"),
    supabase.from("tickets").select("id, status").eq("event_id", eventId),
    supabase.from("check_ins").select("id, result").eq("event_id", eventId),
  ]);
  if (payoutResult.error || ticketTypesResult.error || ticketsResult.error || checksResult.error) {
    return <p role="alert">Event summary could not be loaded. Refresh and try again.</p>;
  }

  const tickets = ticketsResult.data ?? [];
  const checks = checksResult.data ?? [];
  const usedTickets = tickets.filter((ticket) => ticket.status === "used").length;
  const validChecks = checks.filter((check) => check.result === "valid").length;

  return (
    <div className="admin-event-detail">
      <Link href="/admin/events" className="admin-event-back" aria-label="Back to all events">
        <ArrowLeft aria-hidden="true" />
        <span>All events</span>
      </Link>
      <header className="admin-event-detail-hero">
        <div className="admin-event-detail-heading">
          <p className="admin-page-eyebrow">Read-only event view</p>
          <div>
            <h2>{event.name}</h2>
            <span className={`status-badge status-${statusInfo.style}`}>{statusInfo.label}</span>
          </div>
          <p className="admin-event-seller">
            <UserRound aria-hidden="true" />
            Seller: <strong>{payoutResult.data?.legal_name ?? "Not provided"}</strong>
          </p>
        </div>
        {event.description && <p className="admin-event-description">{event.description}</p>}
      </header>
      <section className="admin-event-detail-grid" aria-label="Event summary">
        <article className="admin-event-summary-card">
          <span className="admin-event-summary-icon"><CalendarDays aria-hidden="true" /></span>
          <div>
            <h3>Event date</h3>
            <p>{new Intl.DateTimeFormat("en-UG", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(event.starts_at))}</p>
            <span><MapPin aria-hidden="true" />{event.venue}</span>
          </div>
        </article>
        <article className="admin-event-summary-card">
          <span className="admin-event-summary-icon"><Ticket aria-hidden="true" /></span>
          <div>
            <h3>Tickets</h3>
            <p className="admin-event-summary-value">{tickets.length}</p>
            <span>{usedTickets} currently marked used</span>
          </div>
        </article>
        <article className="admin-event-summary-card">
          <span className="admin-event-summary-icon"><CheckCircle2 aria-hidden="true" /></span>
          <div>
            <h3>Recorded check-ins</h3>
            <p className="admin-event-summary-value">{validChecks}</p>
            <span>Successful check attempts</span>
          </div>
        </article>
        <article className="admin-event-summary-card">
          <span className="admin-event-summary-icon"><ShieldCheck aria-hidden="true" /></span>
          <div>
            <h3>Payout readiness</h3>
            <p className="admin-event-summary-status">{payoutResult.data ? "Record available" : "No payout record"}</p>
            <span>KYC approval requires Chief Admin review.</span>
          </div>
        </article>
      </section>
      <section className="admin-event-ticket-section">
        <div className="admin-event-section-heading">
          <div>
            <p>Ticket inventory</p>
            <h3>Ticket types</h3>
          </div>
          <span>{(ticketTypesResult.data ?? []).length} types</span>
        </div>
        {(ticketTypesResult.data ?? []).length === 0 ? (
          <div className="admin-event-ticket-empty">
            <Ticket aria-hidden="true" />
            <p>No ticket types are configured.</p>
          </div>
        ) : (
          <div className="admin-event-ticket-list">
            {(ticketTypesResult.data ?? []).map((ticket) => (
              <div key={ticket.id} className="admin-event-ticket-row">
                <div>
                  <p>{ticket.name}</p>
                  {ticket.description && <span>{ticket.description}</span>}
                  <small>{ticket.capacity.toLocaleString("en-UG")} capacity configured · {ticket.status}</small>
                </div>
                <strong>UGX {ticket.price_ugx.toLocaleString("en-UG")}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="admin-event-readonly-note">
        <ShieldCheck aria-hidden="true" />
        <p><strong>Read-only access.</strong> This page does not change event, ticket, check-in or settlement records.</p>
      </div>
    </div>
  );
}
