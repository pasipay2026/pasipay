import Image from "next/image";
import Link from "next/link";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-layout">
        <div className="footer-brand">
          <Link href="/" aria-label="PasiPay home">
            <Image className="footer-logo" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
          </Link>
          <p>Uganda-focused event ticketing for organizers and attendees.</p>
        </div>

        <nav className="footer-column" aria-label="Attendee links">
          <h2>Attendees</h2>
          <Link href="/events">Browse events</Link>
          <Link href="/help">Ticket help</Link>
        </nav>

        <nav className="footer-column" aria-label="Organizer links">
          <h2>Organizers</h2>
          <Link href="/organizer/events/new">Create an event</Link>
          <Link href="/organizer/events">My events</Link>
          <Link href="/organizer/payout-settings">Payout & KYC</Link>
          <Link href="/organizer/settings">Profile & security</Link>
        </nav>

        <nav className="footer-column" aria-label="Account links">
          <h2>Account</h2>
          <Link href="/auth/sign-in">Log in</Link>
          <Link href="/auth/sign-up">Sign up as an Organizer</Link>
          <Link href="/usher">Usher dashboard prototype</Link>
        </nav>

        <div className="footer-note">
          <h2>SMS access</h2>
          <p>
            SMS can provide access without mobile data. Ticket checks still depend on cellular
            service and a reachable PasiPay backend.
          </p>
        </div>
      </div>

      <div className="footer-bottom">
        <p>© 2026 PasiPay. Prototype experience.</p>
        <p>Payment, SMS, and payout integrations are not live.</p>
      </div>
    </footer>
  );
}
