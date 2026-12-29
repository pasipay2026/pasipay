import Image from "next/image";
import Link from "next/link";
import { ArrowRight, QrCode, TicketCheck, Users } from "lucide-react";
import OfflinePublicCache from "@/components/pwa/offline-public-cache";
import { createClient } from "@/lib/supabase/server";
import {
  getAvailablePublicTicketTypes,
  getPublicTicketTypes,
} from "./public-event-utils";
import LandingHeroSlideshow from "./landing-hero-slideshow";

async function getRandomActiveEvent() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_events")
    .select("id, name, venue, starts_at, ticket_types, banner_image_url")
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return { event: null, error: true };
  }

  return { event: data, error: false };
}

function formatEventDate(value: string) {
  const date = new Date(value);
  return {
    day: new Intl.DateTimeFormat("en-UG", {
      day: "2-digit",
      timeZone: "Africa/Kampala",
    }).format(date),
    month: new Intl.DateTimeFormat("en-UG", {
      month: "short",
      timeZone: "Africa/Kampala",
    }).format(date).toLocaleUpperCase("en-UG"),
    label: new Intl.DateTimeFormat("en-UG", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "Africa/Kampala",
    }).format(date),
    time: new Intl.DateTimeFormat("en-UG", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Africa/Kampala",
    }).format(date),
  };
}

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

export default async function PublicLandingPage() {
  const featuredEventResult = await getRandomActiveEvent();
  const featuredEvent = featuredEventResult.event;
  const ticketTypes = featuredEvent ? getPublicTicketTypes(featuredEvent.ticket_types) : [];
  const availableTicketTypes = getAvailablePublicTicketTypes(ticketTypes);
  const startingPrice = availableTicketTypes.length > 0
    ? Math.min(...availableTicketTypes.map((ticket) => ticket.price_ugx))
    : null;
  const availableTicketCount = availableTicketTypes.length === 0
    ? "Sold out"
    : availableTicketTypes.every((ticket) => ticket.available_capacity !== undefined)
      ? availableTicketTypes
        .reduce((total, ticket) => total + (ticket.available_capacity ?? 0), 0)
        .toLocaleString("en-UG")
      : "Available";
  const featuredEventDate = featuredEvent ? formatEventDate(featuredEvent.starts_at) : null;

  return (
    <main className="page-shell landing-shell">
      <OfflinePublicCache
        snapshot={{
          type: "home",
          value: {
            featuredEvent: featuredEvent
              ? {
                  id: featuredEvent.id,
                  name: featuredEvent.name,
                  venue: featuredEvent.venue,
                  starts_at: featuredEvent.starts_at,
                }
              : null,
          },
        }}
      />
      <section className="landing-layout">
        <div
          className="landing-hero"
          role="region"
          aria-roledescription="carousel"
          aria-label="PasiPay highlights"
        >
          <LandingHeroSlideshow />

          <div
            className={`landing-preview${featuredEvent?.banner_image_url ? " landing-preview-with-banner" : ""}`}
            aria-label="Featured active event"
          >
            {featuredEvent?.banner_image_url && (
              <Image
                className="landing-preview-banner"
                src={featuredEvent.banner_image_url}
                alt=""
                fill
                sizes="(max-width: 640px) 100vw, 420px"
              />
            )}
            <div className="landing-preview-header">
              <span>Event spotlight</span>
              <span className="landing-preview-status">
                {featuredEvent ? "Active" : featuredEventResult.error ? "Unavailable" : "No events"}
              </span>
            </div>
            {featuredEvent && featuredEventDate ? (
              <>
                <div className="landing-preview-event">
                  <time
                    className="landing-preview-date"
                    dateTime={featuredEvent.starts_at}
                    aria-label={featuredEventDate.label}
                  >
                    <strong>{featuredEventDate.day}</strong>
                    <span>{featuredEventDate.month}</span>
                  </time>
                  <div className="landing-preview-event-copy">
                    <span className="landing-preview-label">FEATURED EVENT</span>
                    <strong>{featuredEvent.name}</strong>
                    <span>{featuredEvent.venue} · {featuredEventDate.time}</span>
                  </div>
                </div>
                <div className="landing-preview-tickets">
                  <div>
                    <span>Starting price</span>
                    <strong>{startingPrice === null ? "No tickets" : formatUGX(startingPrice)}</strong>
                  </div>
                  <div>
                    <span>Tickets available</span>
                    <strong>{availableTicketCount}</strong>
                  </div>
                </div>
              </>
            ) : (
              <div
                className="landing-preview-empty"
                role={featuredEventResult.error ? "alert" : "status"}
              >
                <strong>
                  {featuredEventResult.error ? "Events could not be loaded" : "No live events right now"}
                </strong>
                <span>
                  {featuredEventResult.error
                    ? "Try again later or browse the events page."
                    : "Check back soon or browse all events."}
                </span>
              </div>
            )}
            <Link className="secondary-button landing-preview-more" href="/events">
              More events <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        </div>

        <p className="landing-image-credit">
          Photos by{" "}
          <a
            href="https://unsplash.com/photos/woman-performing-on-stage-HAAsKeZbHAc?utm_source=pasipay&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Josh Rocklage
          </a>,{" "}
          <a
            href="https://unsplash.com/photos/concert-photos-NcdG9mK3PBY?utm_source=pasipay&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Nainoa Shizuru
          </a>, and{" "}
          <a
            href="https://unsplash.com/photos/crowd-and-stage-4_M8uIfPEZw?utm_source=pasipay&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Muneeb S
          </a>{" "}
          on Unsplash.
        </p>

        <section className="landing-about" aria-labelledby="landing-about-heading">
          <div className="landing-about-copy">
            <p className="eyebrow">About PasiPay</p>
            <h2 id="landing-about-heading">Event ticketing, made easier.</h2>
            <p>
              PasiPay is a Uganda-focused event ticketing platform that brings event discovery,
              ticket sales, and check-in together. Attendees can browse public events, choose ticket
              types, and manage paid tickets with their account.
            </p>
            <p>
              Organizers can create events, set ticket types, prices, and capacities, then submit
              their payout details for review before activation. At the gate, Ushers can verify QR
              tickets for events assigned to them, giving everyone a clearer path from finding an
              event to checking in.
            </p>
          </div>
          <Link className="primary-button landing-about-cta" href="/help#contact-support">
            Contact us
          </Link>
        </section>

        <div className="landing-audience-grid" aria-label="PasiPay audiences">
          <section className="landing-audience-card">
            <span className="landing-audience-icon" aria-hidden="true"><Users /></span>
            <p className="eyebrow">For organizers</p>
            <h2>One clear event setup</h2>
            <p>
              Enter event details, add ticket types, set prices and capacities, review the setup,
              and manage draft, active, or suspended events.
            </p>
            <Link className="landing-text-link" href="/organizer/events/new">Start an event setup →</Link>
          </section>

          <section className="landing-audience-card">
            <span className="landing-audience-icon" aria-hidden="true"><TicketCheck /></span>
            <p className="eyebrow">For attendees</p>
            <h2>Browse events and book</h2>
            <p>
              Browse public events, then use an Attendee account to book tickets and access your orders.
            </p>
            <Link className="landing-text-link" href="/events">Explore public events →</Link>
          </section>

          <section className="landing-audience-card landing-ticket-card">
            <span className="landing-audience-icon" aria-hidden="true"><QrCode /></span>
            <p className="eyebrow">Ready for event day</p>
            <h2>Save your QR ticket</h2>
            <p>
              After payment is confirmed, download or screenshot your ticket from the order page.
              Show its QR code at the entrance.
            </p>
            <Link className="landing-text-link" href="/help">Ticket and order help</Link>
          </section>
        </div>

        <section className="landing-how-it-works" aria-labelledby="landing-how-heading">
          <div className="landing-how-heading">
            <p className="eyebrow">Step-by-step guides</p>
            <h2 id="landing-how-heading">How to use PasiPay</h2>
            <p>Choose your role to see how to book tickets, publish an event, or welcome guests at the gate.</p>
          </div>

          <div className="landing-guides-grid">
            <article className="landing-guide-card" aria-labelledby="attendee-guide-heading">
              <div className="landing-guide-image-frame">
                <Image
                  src="/images/guide-attendee-ticket.jpg"
                  alt="Attendees at a concert viewing a PasiPay QR ticket on a phone"
                  fill
                  sizes="(max-width: 640px) 100vw, 1180px"
                />
                <span className="landing-guide-image-caption">Find your next event</span>
              </div>
              <p className="eyebrow">For attendees</p>
              <h3 id="attendee-guide-heading">Buy a ticket</h3>
              <p className="landing-guide-intro">Browse events publicly, then create or sign in to an Attendee account to check out.</p>
              <ol className="landing-guide-steps">
                <li>
                  <div>
                    <strong>Choose an event</strong>
                    <p>Browse public events and open the event you want to attend.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Select your tickets</strong>
                    <p>Choose a ticket type and quantity, enter your name and phone number, and create a six-digit security code. Keep that code private.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Complete checkout</strong>
                    <p>Review the order total and follow the Pesapal payment steps.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Open your order page</strong>
                    <p>After payment is confirmed, open your order from My Tickets and download or screenshot each ticket. Show the QR code at the entrance.</p>
                  </div>
                </li>
              </ol>
              <Link className="landing-guide-link" href="/events">Browse events</Link>
            </article>

            <article className="landing-guide-card" aria-labelledby="organizer-guide-heading">
              <div className="landing-guide-image-frame">
                <Image
                  src="/images/guide-organizer-event.jpg"
                  alt="Guest showing a PasiPay ticket at an outdoor event"
                  fill
                  sizes="(max-width: 640px) 100vw, 1180px"
                />
                <span className="landing-guide-image-caption">Bring your event to life</span>
              </div>
              <p className="eyebrow">For organizers</p>
              <h3 id="organizer-guide-heading">Set up and activate an event</h3>
              <p className="landing-guide-intro">Choose Organizer when creating your account. Events stay unpublished until they are ready for activation.</p>
              <ol className="landing-guide-steps">
                <li>
                  <div>
                    <strong>Create an Organizer account</strong>
                    <p>Choose Organizer at sign-up, then enter your name, email, and password.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Build an event draft</strong>
                    <p>Add the event details, then create ticket types with prices and available quantities. Review and save the draft.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Submit KYC and payout details</strong>
                    <p>Complete payout settings and provide the requested identity and payout documents for review.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Wait for verification</strong>
                    <p>A Chief Admin must verify your KYC and payout account before the event can be activated.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Activate and approve Ushers</strong>
                    <p>Share your Organizer ID with Ushers. Review requests in Settings and assign access to selected active events.</p>
                  </div>
                </li>
              </ol>
              <Link className="landing-guide-link" href="/auth/sign-up">Choose an account type</Link>
            </article>

            <article className="landing-guide-card" aria-labelledby="usher-guide-heading">
              <div className="landing-guide-image-frame">
                <Image
                  src="/images/guide-usher-checkin.jpg"
                  alt="An usher scanning a guest's QR ticket at the event entrance"
                  fill
                  sizes="(max-width: 640px) 100vw, 1180px"
                />
                <span className="landing-guide-image-caption">Scan. Welcome. Enjoy.</span>
              </div>
              <p className="eyebrow">For Ushers</p>
              <h3 id="usher-guide-heading">Check tickets at the gate</h3>
              <p className="landing-guide-intro">Ushers request access with an Organizer ID and can check tickets after the Organizer approves them.</p>
              <ol className="landing-guide-steps">
                <li>
                  <div>
                    <strong>Create an Usher account</strong>
                    <p>Choose Usher at sign-up and enter the Organizer ID shared with you.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Sign in and choose your event</strong>
                    <p>Wait for the Organizer to approve your request and assign you to active events, then choose one to check in tickets.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Scan the ticket QR code</strong>
                    <p>Start the scanner, allow camera access, and scan the QR code for the selected event. A valid scan checks the ticket in immediately.</p>
                  </div>
                </li>
                <li>
                  <div>
                    <strong>Check the result</strong>
                    <p>Admit a valid ticket. If the ticket is already used, do not admit it again. If you cannot scan, enter the ticket code and attendee security code.</p>
                  </div>
                </li>
              </ol>
              <Link className="landing-guide-link" href="/auth/sign-in">Usher sign in</Link>
            </article>
          </div>
        </section>
      </section>
    </main>
  );
}
