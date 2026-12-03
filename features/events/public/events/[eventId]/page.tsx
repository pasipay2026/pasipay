import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/supabase";

type PublicTicketType = {
  id: string;
  name: string;
  description: string | null;
  price_ugx: number;
  capacity: number;
};

type PublicEvent = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
  seller_legal_name: string;
  ticket_types: Json;
};

function isPublicTicketType(value: Json): value is PublicTicketType {
  return (
    typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && (typeof value.description === "string" || value.description === null)
    && typeof value.price_ugx === "number"
    && typeof value.capacity === "number"
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

export default async function PublicEventDetailsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_events")
    .select("id, name, description, venue, starts_at, seller_legal_name, ticket_types")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return (
      <main className="page-shell">
        <section className="public-layout" role="alert">
          <h1>Event details could not be loaded</h1>
          <p>Refresh the page to try again.</p>
        </section>
      </main>
    );
  }
  if (!data) notFound();

  const event = data as PublicEvent;
  const ticketTypes = Array.isArray(event.ticket_types)
    ? event.ticket_types.filter(isPublicTicketType)
    : [];

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event</span>
      </header>
      <section className="public-layout details-layout">
        <Link className="back-link" href="/events"><ArrowLeft aria-hidden="true" /> All events</Link>
        <div className="public-details-heading">
          <p className="eyebrow">Upcoming event</p>
          <h1>{event.name}</h1>
          <p className="event-meta">{formatDate(event.starts_at)}</p>
          <p className="event-meta">{event.venue}</p>
          {event.description && <p className="intro">{event.description}</p>}
          <p className="mt-4 rounded-md border border-[#E4E4E1] bg-white p-3 text-sm leading-6">
            Seller: <strong>{event.seller_legal_name}</strong>. PasiPay provides ticketing software as the disclosed collection agent.
          </p>
        </div>

        <section className="ticket-selection-card" aria-labelledby="ticket-types-heading">
          <div className="card-heading">
            <div>
              <h2 id="ticket-types-heading">Ticket types</h2>
              <p>Ticket information published by the Organizer.</p>
            </div>
          </div>
          {ticketTypes.length === 0 ? (
            <p>No ticket types are currently available.</p>
          ) : (
            <div className="public-ticket-list">
              {ticketTypes.map((ticket) => (
                <div className="public-ticket-row" key={ticket.id}>
                  <div>
                    <strong>{ticket.name}</strong>
                    {ticket.description && <span>{ticket.description}</span>}
                    <span>{ticket.capacity.toLocaleString("en-UG")} capacity configured</span>
                  </div>
                  <b>{formatUGX(ticket.price_ugx)}</b>
                </div>
              ))}
            </div>
          )}
          {ticketTypes.length > 0 && (
            <Link
              className="primary-button mt-5 inline-flex"
              href={`/checkout/${event.id}`}
            >
              Continue to guest checkout
            </Link>
          )}
        </section>
      </section>
    </main>
  );
}
