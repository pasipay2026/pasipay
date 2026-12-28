import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getEventStatusInfo } from "@/features/events/event-status";
import { getPublicEventHeroImage } from "@/features/events/public/public-event-utils";
import EventDeleteButton from "./event-delete-button";
import EventPostponementControls from "./event-postponement-controls";
import EventShareQr from "@/features/events/event-share-qr";
import { EventStatusControls } from "./event-status-controls";

type EventRow = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
  ends_at: string | null;
  status: string;
  category: "concert" | "festival" | "match" | "travels" | null;
  gateway_fee_bearer: "organizer" | "buyer";
  banner_image_url: string | null;
  additional_image_urls: string[];
};

type TicketTypeRow = {
  id: string;
  name: string;
  description: string | null;
  price_ugx: number;
  capacity: number;
};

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

export default async function OrganizerEventDetailsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: eventData, error: eventError } = await supabase
    .from("events")
    .select("id, name, description, venue, starts_at, ends_at, status, category, gateway_fee_bearer, banner_image_url, additional_image_urls")
    .eq("id", eventId)
    .maybeSingle();

  if (eventError) {
    return (
      <section className="organizer-layout" role="alert">
        <h1>Event details could not be loaded</h1>
        <p>Refresh the page to try again.</p>
      </section>
    );
  }
  if (!eventData) notFound();

  const event = eventData as EventRow;
  const statusInfo = getEventStatusInfo(event);
  const heroImageUrl = getPublicEventHeroImage(event.banner_image_url, event.additional_image_urls);
  const galleryUrls = (event.banner_image_url
    ? event.additional_image_urls
    : event.additional_image_urls.slice(1))
    .filter((url, index, urls) => url !== heroImageUrl && urls.indexOf(url) === index);
  const { data: ticketData, error: ticketError } = await supabase
    .from("ticket_types")
    .select("id, name, description, price_ugx, capacity")
    .eq("event_id", event.id)
    .order("created_at", { ascending: true });

  if (ticketError) {
    return (
      <section className="organizer-layout" role="alert">
        <h1>Ticket types could not be loaded</h1>
        <p>Refresh the page to try again.</p>
      </section>
    );
  }

  const ticketTypes = (ticketData ?? []) as TicketTypeRow[];
  return (
    <section className="organizer-layout details-layout">
      <Link
        className="back-link"
        href="/organizer/events"
        aria-label="Back to all events"
        title="Back to all events"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
          <path d="M19 12H5m0 0 7-7m-7 7 7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Link>
      {heroImageUrl && (
        <section
          className={`event-hero${galleryUrls.length === 0 ? " event-hero-no-gallery" : ""}`}
          aria-label={`${event.name} event media`}
        >
          <div className="event-hero-main">
            <Image
              className="event-hero-image"
              src={heroImageUrl}
              alt={`${event.name} event banner`}
              fill
              sizes="(max-width: 640px) 100vw, 720px"
              priority
            />
          </div>
          {galleryUrls.length > 0 && (
            <div className={`event-hero-gallery event-hero-gallery-${galleryUrls.length}`}>
              {galleryUrls.map((url, index) => (
                <div className="event-hero-gallery-item" key={url}>
                  <Image
                    className="event-hero-image"
                    src={url}
                    alt={`${event.name} gallery image ${index + 1}`}
                    fill
                    sizes="(max-width: 640px) 33vw, 280px"
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <div className="details-heading">
        <div>
          <p className="eyebrow">Event details</p>
          <h1>{event.name}</h1>
          {event.description && <p className="intro">{event.description}</p>}
        </div>
        <div className={`event-detail-status-card event-detail-status-${statusInfo.style}`}>
          <span className="event-detail-status-dot" aria-hidden="true" />
          <div>
            <span>Event status</span>
            <strong>{statusInfo.label}</strong>
          </div>
        </div>
      </div>

      <div className="details-grid">
        <section className="details-card">
          <h2>Event information</h2>
          <dl>
            <div><dt>Date and time</dt><dd>{formatDate(event.starts_at)}</dd></div>
            <div><dt>Venue</dt><dd>{event.venue}</dd></div>
            <div>
              <dt>Category</dt>
              <dd>{event.category ? `${event.category.charAt(0).toUpperCase()}${event.category.slice(1)}` : "Not set"}</dd>
            </div>
            <div>
              <dt>Gateway processing fee</dt>
              <dd>{event.gateway_fee_bearer === "buyer" ? "Buyer pays on top" : "Organizer absorbs"}</dd>
            </div>
            <div><dt>Ticket access</dt><dd>Paid attendees can view and save QR tickets from their order page.</dd></div>
          </dl>
        </section>

        <section className="details-card">
          <h2>Ticket types</h2>
          {ticketTypes.length === 0 ? (
            <p>No ticket types have been added to this draft.</p>
          ) : (
            <div className="ticket-summary">
              {ticketTypes.map((ticket) => (
                <div className="ticket-summary-row" key={ticket.id}>
                  <div>
                    <strong>{ticket.name}</strong>
                    {ticket.description && <span>{ticket.description}</span>}
                    <span>{ticket.capacity.toLocaleString("en-UG")} tickets configured</span>
                  </div>
                  <b>{formatUGX(ticket.price_ugx)}</b>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <EventShareQr eventId={event.id} />

      <div className="details-actions organizer-event-actions">
        {event.status === "draft" ? (
          <Link className="primary-button" href={`/organizer/events/${event.id}/edit`}>Edit draft details</Link>
        ) : null}
        <div className="organizer-event-actions-right">
          <EventStatusControls eventId={event.id} status={event.status} />
          {(event.status === "draft"
            || event.status === "suspended"
            || event.status === "completed"
            || statusInfo.label === "Ended") && (
            <EventDeleteButton eventId={event.id} />
          )}
        </div>
      </div>
      {event.status === "active" && statusInfo.label !== "Ended" && (
        <EventPostponementControls eventId={event.id} startsAt={event.starts_at} />
      )}
    </section>
  );
}
