import Link from "next/link";
import { ArrowLeft, CalendarDays, LockKeyhole, MapPin, QrCode, ShieldCheck } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/supabase";
import CheckoutForm, { type CheckoutTicket } from "./checkout-form";

type CheckoutEvent = {
  id: string;
  name: string;
  venue: string;
  starts_at: string;
  seller_legal_name: string;
  keyword: string | null;
  ticket_types: Json;
  gateway_fee_bearer: "buyer" | "organizer";
};

function isCheckoutTicket(value: Json): value is CheckoutTicket {
  return (
    typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && (typeof value.description === "string" || value.description === null)
    && typeof value.price_ugx === "number"
  );
}

export default async function AttendeeCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ ticket?: string | string[]; quantity?: string | string[] }>;
}) {
  const { eventId } = await params;
  const query = await searchParams;
  const selectedTicketId = typeof query.ticket === "string" ? query.ticket : undefined;
  const quantityParam = typeof query.quantity === "string" ? Number(query.quantity) : 1;
  const selectedQuantity = Number.isInteger(quantityParam)
    ? Math.min(20, Math.max(1, quantityParam))
    : 1;
  const user = await getAuthenticatedUser();
  const nextPath = `/checkout/${encodeURIComponent(eventId)}${selectedTicketId ? `?ticket=${encodeURIComponent(selectedTicketId)}&quantity=${selectedQuantity}` : ""}`;
  if (!user) redirect(`/auth/sign-in?next=${encodeURIComponent(nextPath)}`);
  if (user.mustChangePassword) redirect("/auth/change-password");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_events")
    .select("id, name, venue, starts_at, seller_legal_name, keyword, ticket_types, gateway_fee_bearer")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return (
      <main className="page-shell">
        <section className="public-layout" role="alert">
          <h1>Checkout details could not be loaded</h1>
          <p>Refresh the page to try again.</p>
        </section>
      </main>
    );
  }
  if (!data) notFound();

  const event: CheckoutEvent = data;
  const tickets = Array.isArray(event.ticket_types)
    ? event.ticket_types.filter(isCheckoutTicket)
    : [];
  const initialTicketId = tickets.some((ticket) => ticket.id === selectedTicketId)
    ? selectedTicketId
    : undefined;
  const eventDate = new Intl.DateTimeFormat("en-UG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(event.starts_at));

  return (
    <main className="page-shell">
      <section className="public-layout checkout-layout">
        <Link className="back-link" href={`/events/${event.id}`} aria-label="Back to event" title="Back to event">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <div className="public-heading">
          <p className="eyebrow">Secure ticket checkout</p>
          <h1>{event.name}</h1>
          <div className="checkout-event-meta">
            <p className="event-meta event-meta-with-icon"><CalendarDays aria-hidden="true" />{eventDate}</p>
            <p className="event-meta event-meta-with-icon"><MapPin aria-hidden="true" />{event.venue}</p>
          </div>
        </div>
        <section className="ticket-selection-card checkout-page-card" aria-labelledby="checkout-form-heading">
          <div className="checkout-page-heading">
            <div>
              <h2 id="checkout-form-heading">Ticket and attendee details</h2>
              <p>Select your tickets and enter the details needed for checkout.</p>
            </div>
            <span className="checkout-account-badge">Signed in as {user.name}</span>
          </div>
          <p className="checkout-seller-notice">
            Seller: <strong>{event.seller_legal_name}</strong>. PasiPay, a product of PasiTechnologies Limited, provides ticketing software as the disclosed collection agent.
          </p>
          {tickets.length === 0 ? (
            <p className="mt-5">No active ticket types are currently available.</p>
          ) : (
            <div className="mt-6">
              <CheckoutForm
                eventId={event.id}
                tickets={tickets}
                feeBearer={event.gateway_fee_bearer}
                initialTicketId={initialTicketId}
                initialQuantity={selectedQuantity}
                initialBuyerName={user.name}
              />
            </div>
          )}
        </section>
        <div className="checkout-trust-strip checkout-trust-strip-page" aria-label="Payment and ticket security">
          <span><ShieldCheck aria-hidden="true" /> Secure Pesapal payment</span>
          <span><LockKeyhole aria-hidden="true" /> Security code stays private</span>
          <span><QrCode aria-hidden="true" /> QR ticket ready on your order page</span>
        </div>
      </section>
    </main>
  );
}
