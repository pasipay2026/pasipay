import Image from "next/image";
import Link from "next/link";
import { Smartphone, TicketCheck, Users } from "lucide-react";

export default function PublicLandingPage() {
  return (
    <main className="page-shell landing-shell">
      <header className="topbar landing-topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <nav className="landing-nav" aria-label="Primary navigation">
          <Link className="secondary-button landing-nav-link" href="/events">Browse events</Link>
          <Link className="secondary-button landing-nav-link" href="/help">Help</Link>
          <Link className="primary-button landing-nav-action" href="/organizer/events/new">Create an event</Link>
        </nav>
      </header>

      <section className="landing-layout">
        <div className="landing-hero">
          <div className="landing-copy">
            <p className="eyebrow">Uganda event ticketing</p>
            <h1>Set up events. Sell tickets. Welcome guests.</h1>
            <p className="landing-intro">
              PasiPay helps organizers set up events and configure ticket types, while attendees
              browse public events and request tickets without creating an account.
            </p>
            <div className="landing-actions">
              <Link className="primary-button" href="/events">Browse events</Link>
              <Link className="secondary-button" href="/organizer/events/new">Create an event</Link>
            </div>
          </div>

          <div className="landing-preview" aria-label="PasiPay overview">
            <div className="landing-preview-header">
              <span>Event setup</span>
              <span className="landing-preview-status">Prototype</span>
            </div>
            <div className="landing-preview-event">
              <div className="landing-preview-date" aria-label="24 January 2027">
                <strong>24</strong>
                <span>JAN</span>
              </div>
              <div className="landing-preview-event-copy">
                <span className="landing-preview-label">UPCOMING EVENT</span>
                <strong>Kampala Food Festival</strong>
                <span>Lugogo Cricket Oval</span>
              </div>
            </div>
            <div className="landing-preview-tickets">
              <div>
                <span>Festival entry</span>
                <strong>UGX 25,000</strong>
              </div>
              <div>
                <span>Available tickets</span>
                <strong>300</strong>
              </div>
            </div>
          </div>
        </div>

        <p className="landing-image-credit">
          Photo by{" "}
          <a
            href="https://unsplash.com/@joshrocklage?utm_source=pasipay&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Josh Rocklage
          </a>{" "}
          on{" "}
          <a
            href="https://unsplash.com/photos/woman-performing-on-stage-HAAsKeZbHAc?utm_source=pasipay&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
          >
            Unsplash
          </a>
        </p>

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
            <h2>Browse without signing up</h2>
            <p>
              Find active public events, review ticket types, and begin guest checkout without
              creating an attendee account.
            </p>
            <Link className="landing-text-link" href="/events">Explore public events →</Link>
          </section>

          <section className="landing-audience-card landing-sms-card">
            <span className="landing-audience-icon" aria-hidden="true"><Smartphone /></span>
            <p className="eyebrow">SMS access</p>
            <h2>Works where mobile data is limited</h2>
            <p>
              SMS can provide a route to event ticketing without mobile data on the attendee’s phone.
              Ticket checks still depend on cellular service and a reachable PasiPay backend.
            </p>
            <span className="landing-service-note">Provider setup and SMS capabilities are not yet live.</span>
          </section>
        </div>
      </section>
    </main>
  );
}
