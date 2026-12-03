import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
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

export default async function UsherEventCheckInsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) notFound();

  const { data: assignment, error: assignmentError } = await supabase
    .from("usher_assignments")
    .select("id")
    .eq("event_id", eventId)
    .eq("usher_id", userData.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (assignmentError) {
    return <main className="page-shell"><p role="alert">Assignment status could not be verified. Refresh and retry.</p></main>;
  }
  if (!assignment) notFound();

  const [eventResult, checksResult] = await Promise.all([
    supabase.from("events").select("id, name, starts_at, venue").eq("id", eventId).maybeSingle(),
    supabase.from("check_ins").select("id, ticket_id, created_at").eq("event_id", eventId).eq("usher_id", userData.user.id).eq("result", "valid").order("created_at", { ascending: false }).limit(100),
  ]);
  if (eventResult.error || checksResult.error) {
    return <main className="page-shell"><p role="alert">Check-in records could not be loaded. Refresh and retry.</p></main>;
  }
  if (!eventResult.data) notFound();

  const ticketIds = [...new Set((checksResult.data ?? []).flatMap((check) => check.ticket_id ? [check.ticket_id] : []))];
  const ticketsResult = ticketIds.length
    ? await supabase.from("tickets").select("id, ticket_type_id").in("id", ticketIds)
    : { data: [], error: null };
  if (ticketsResult.error) {
    return <main className="page-shell"><p role="alert">Ticket types could not be loaded. Refresh and retry.</p></main>;
  }
  const typeIds = [...new Set((ticketsResult.data ?? []).map((ticket) => ticket.ticket_type_id))];
  const typesResult = typeIds.length
    ? await supabase.from("ticket_types").select("id, name").in("id", typeIds)
    : { data: [], error: null };
  if (typesResult.error) {
    return <main className="page-shell"><p role="alert">Ticket types could not be loaded. Refresh and retry.</p></main>;
  }

  const ticketById = new Map((ticketsResult.data ?? []).map((ticket) => [ticket.id, ticket]));
  const typeById = new Map((typesResult.data ?? []).map((ticketType) => [ticketType.id, ticketType.name]));

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event check-ins</span>
      </header>
      <section className="organizer-layout">
        <Link className="back-link" href="/usher"><ArrowLeft aria-hidden="true" /> Usher workspace</Link>
        <div className="organizer-heading">
          <div>
            <p className="eyebrow">Assigned event</p>
            <h1>{eventResult.data.name}</h1>
            <p className="intro">{formatDate(eventResult.data.starts_at)} · {eventResult.data.venue}</p>
          </div>
        </div>
        <p className="prototype-note">Only successful check-ins for your assigned event are shown. Buyer contact details and security codes are not available.</p>
        <section className="details-card organizer-table-card" aria-labelledby="check-ins-heading">
          <h2 id="check-ins-heading">Checked-in tickets</h2>
          {(checksResult.data ?? []).length === 0 ? (
            <div className="empty-state" role="status">
              <h3>No check-ins recorded</h3>
              <p>There are no successful check-in records for this event.</p>
            </div>
          ) : (
            <div className="responsive-table" role="table" aria-label="Checked-in ticket records">
              <div className="table-row table-header" role="row">
                <span role="columnheader">Ticket record</span>
                <span role="columnheader">Ticket type</span>
                <span role="columnheader">Checked in</span>
              </div>
              {(checksResult.data ?? []).map((check) => {
                const ticket = check.ticket_id ? ticketById.get(check.ticket_id) : null;
                return (
                  <div className="table-row" role="row" key={check.id}>
                    <span role="cell"><strong>{check.ticket_id?.slice(0, 8) ?? "Unavailable"}</strong></span>
                    <span role="cell">{typeById.get(ticket?.ticket_type_id ?? "") ?? "Unavailable"}</span>
                    <span role="cell"><time dateTime={check.created_at}>{formatDate(check.created_at)}</time></span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}
