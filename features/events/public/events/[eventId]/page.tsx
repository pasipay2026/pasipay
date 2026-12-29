import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  MapPin,
  TicketCheck,
} from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OfflinePublicCache from "@/components/pwa/offline-public-cache";
import EventShareQr from "@/features/events/event-share-qr";
import PublicEventTicketSelector from "@/features/events/public/events/public-event-ticket-selector";
import type { Json } from "@/types/supabase";
import {
  getAvailablePublicTicketTypes,
  formatPublicEventCategory,
  getGoogleMapsUrl,
  getPublicEventHeroImage,
  getPublicTicketTypes,
  type PublicTicketType,
} from "@/features/events/public/public-event-utils";

type PublicEvent = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  location_map_url?: string | null;
  starts_at: string;
  banner_image_url: string | null;
  additional_image_urls: string[];
  seller_legal_name: string;
  category: string | null;
  ticket_types: Json;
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

function isLocationMapColumnUnavailable(error: { code: string; message: string }) {
  return (
    (error.code === "42703" || error.code === "PGRST204")
    && error.message.toLowerCase().includes("location_map_url")
  );
}

export default async function PublicEventDetailsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const eventQuery = await supabase
    .from("public_events")
    .select("id, name, description, venue, location_map_url, starts_at, banner_image_url, additional_image_urls, seller_legal_name, category, ticket_types")
    .eq("id", eventId)
    .maybeSingle();
  let data = eventQuery.data as PublicEvent | null;
  let error = eventQuery.error;

  if (error && isLocationMapColumnUnavailable(error)) {
    console.warn(
      "The public_events location_map_url column is unavailable; apply the public event map URL migration to enable venue links.",
    );
    const fallbackQuery = await supabase
      .from("public_events")
      .select("id, name, description, venue, starts_at, banner_image_url, additional_image_urls, seller_legal_name, category, ticket_types")
      .eq("id", eventId)
      .maybeSingle();
    data = fallbackQuery.data as PublicEvent | null;
    error = fallbackQuery.error;
  }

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
  const locationMapUrl = getGoogleMapsUrl(event.location_map_url);
  const ticketTypes = getPublicTicketTypes(event.ticket_types);
  const availableTicketTypes = getAvailablePublicTicketTypes(ticketTypes);
  const lowestPrice = availableTicketTypes.length > 0
    ? Math.min(...availableTicketTypes.map((ticket) => ticket.price_ugx))
    : null;
  const heroImageUrl = getPublicEventHeroImage(event.banner_image_url, event.additional_image_urls);
  const galleryUrls = (event.banner_image_url
    ? event.additional_image_urls
    : event.additional_image_urls.slice(1))
    .filter((url, index, urls) => url !== heroImageUrl && urls.indexOf(url) === index);

  return (
    <main className="page-shell">
      <OfflinePublicCache
        snapshot={{
          type: "event",
          eventId: event.id,
          value: {
            event: {
              id: event.id,
              name: event.name,
              description: event.description,
              venue: event.venue,
              starts_at: event.starts_at,
              category: event.category,
              seller_legal_name: event.seller_legal_name,
              ticket_types: availableTicketTypes.map(({ name, price_ugx }) => ({
                name,
                price_ugx,
              })),
            },
          },
        }}
      />
      <section className="public-layout details-layout event-detail-layout">
        <Link className="back-link event-detail-back-link" href="/events" aria-label="Back to all events" title="Back to all events">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <section
          className={`event-hero event-detail-hero${galleryUrls.length === 0 ? " event-hero-no-gallery" : ""}${heroImageUrl ? "" : " event-detail-hero-placeholder"}`}
          aria-label={`${event.name} event media`}
        >
          <div className="event-hero-main">
            {heroImageUrl ? (
              <Image
                className="event-hero-image"
                src={heroImageUrl}
                alt={`${event.name} event banner`}
                fill
                sizes="(max-width: 640px) 100vw, (max-width: 1100px) 66vw, 900px"
                priority
              />
            ) : (
              <div className="event-detail-hero-icon" aria-hidden="true"><TicketCheck /></div>
            )}
            <div className="event-detail-hero-shade" />
            <div className="event-detail-hero-caption">
              <span>{event.category ? formatPublicEventCategory(event.category) : "Event details"}</span>
              <h1>{event.name}</h1>
            </div>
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
        <div className="event-detail-grid">
          <div className="event-detail-copy">
            <div className="event-detail-meta">
              <div className="event-detail-meta-card">
                <span><CalendarDays aria-hidden="true" /></span>
                <div>
                  <small>Date & time</small>
                  <strong>{formatDate(event.starts_at)}</strong>
                </div>
              </div>
              <div className={`event-detail-meta-card${locationMapUrl ? " event-detail-location-card" : ""}`}>
                <span><MapPin aria-hidden="true" /></span>
                <div>
                  <small>Location</small>
                  <strong>{event.venue}</strong>
                  {locationMapUrl && (
                    <a
                      className="event-location-map-link"
                      href={locationMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open in Maps
                      <ExternalLink aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
            {lowestPrice !== null && (
              <p className="event-from-price"><span>Tickets from</span><strong>{formatUGX(lowestPrice)}</strong></p>
            )}
            {event.description && (
              <section className="event-about" aria-labelledby="event-about-heading">
                <h2 id="event-about-heading">About this event</h2>
                <p>{event.description}</p>
              </section>
            )}
            <p className="event-seller-note">
              <strong>Sold by {event.seller_legal_name}</strong>
              <span>PasiPay provides ticketing software as the disclosed collection agent.</span>
            </p>
            <EventShareQr
              eventId={event.id}
              eventName={event.name}
              eventDate={formatDate(event.starts_at)}
              eventVenue={event.venue}
              showWhatsApp
            />
          </div>

          <PublicEventTicketSelector
            key={event.id}
            eventId={event.id}
            ticketTypes={ticketTypes}
            availableTicketTypes={availableTicketTypes}
          />
        </div>
      </section>
    </main>
  );
}
