import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/supabase";
import CheckoutForm, { type CheckoutTicket } from "./checkout-form";

type CheckoutEvent = {
  id: string;
  name: string;
  venue: string;
  starts_at: string;
  seller_legal_name: string;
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

export default async function GuestCheckoutPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_events")
    .select("id, name, venue, starts_at, seller_legal_name, ticket_types, gateway_fee_bearer")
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
  const eventDate = new Intl.DateTimeFormat("en-UG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(event.starts_at));

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Checkout</span>
      </header>
      <section className="public-layout checkout-layout">
        <Link className="back-link" href={`/events/${event.id}`}><ArrowLeft aria-hidden="true" /> Back to event</Link>
        <div className="public-heading">
          <p className="eyebrow">Guest checkout</p>
          <h1>{event.name}</h1>
          <p className="intro">{eventDate} · {event.venue}</p>
        </div>
        <section className="ticket-selection-card">
          <h2>Seller and checkout</h2>
          <p className="mt-3 text-sm leading-6">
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
              />
            </div>
          )}
        </section>
      </section>
    </main>
  );
}
