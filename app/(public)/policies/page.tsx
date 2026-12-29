import type { Metadata } from "next";
import { HelpContactDetails } from "@/components/layout/site-contact-links";

export const metadata: Metadata = {
  title: "Policies | PasiPay",
  description: "Draft PasiPay terms, ticketing, refund, and privacy policies.",
};

const policyLinks = [
  { href: "#operator", label: "About PasiPay" },
  { href: "#terms", label: "Terms of use" },
  { href: "#payments", label: "Tickets and payments" },
  { href: "#refunds", label: "Cancellations and refunds" },
  { href: "#organizers", label: "Organizers and events" },
  { href: "#privacy", label: "Privacy notice" },
  { href: "#storage", label: "Cookies and offline storage" },
  { href: "#law", label: "Updates and governing law" },
  { href: "#contact", label: "Contact Mastad" },
];

export default function PoliciesPage() {
  return (
    <main className="policies-page">
      <div className="policies-shell">
        <header className="policies-hero">
          <p className="policies-eyebrow">PasiPay · Legal information</p>
          <h1>Policies for every part of your event.</h1>
          <p>
            This page brings together PasiPay&apos;s proposed terms of use, ticketing and payment rules,
            refund guidance, and privacy notice.
          </p>
          <div className="policies-draft-notice" role="note">
            <strong>Draft for legal review</strong>
            <span>
              Prepared December 30, 2026, from current product behavior. It is not final until adopted
              by Mastad. Have qualified Ugandan counsel review it before relying on it as a binding policy.
            </span>
          </div>
          <p className="policies-effective-date">Effective date: to be set after approval</p>
        </header>

        <nav className="policies-toc" aria-label="Policies on this page">
          {policyLinks.map(({ href, label }, index) => (
            <a href={href} key={href}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {label}
            </a>
          ))}
        </nav>

        <div className="policies-sections">
          <section className="policy-section" id="operator" aria-labelledby="policy-operator-heading">
            <p className="policy-section-kicker">01 · About the service</p>
            <h2 id="policy-operator-heading">Who operates PasiPay?</h2>
            <p>
              Mastad operates PasiPay, an event-ticketing platform in Uganda. For each event, the
              Organizer named on the event page and checkout is the seller of that event&apos;s tickets.
              PasiPay supplies ticketing software and acts as the Organizer&apos;s disclosed collection
              agent for payments handled through the platform.
            </p>
            <p>
              The Organizer, not PasiPay, is responsible for producing and running the event, describing
              it accurately, and setting event-specific entry, postponement, cancellation, and refund terms.
            </p>
          </section>

          <section className="policy-section" id="terms" aria-labelledby="policy-terms-heading">
            <p className="policy-section-kicker">02 · Using PasiPay</p>
            <h2 id="policy-terms-heading">Terms of use and account security</h2>
            <ul>
              <li>Events may be browsed publicly; the current ticket checkout requires an account and sign-in.</li>
              <li>Keep your account credentials and six-digit ticket security code private. Do not send the code or ticket QR in public messages.</li>
              <li>Use accurate information and only access accounts and event tools you are authorized to use.</li>
              <li>Do not alter, copy for duplicate entry, or misuse a ticket QR code. Each valid ticket is accepted for check-in once.</li>
              <li>Organizers and Ushers must use their assigned workspaces only for events and actions they are authorized to manage.</li>
            </ul>
            <p>
              If you believe someone has accessed your account or order without permission, contact
              Mastad using the details below and include your order reference where relevant. Never include
              your security code in that message.
            </p>
          </section>

          <section className="policy-section" id="payments" aria-labelledby="policy-payments-heading">
            <p className="policy-section-kicker">03 · Orders and entry</p>
            <h2 id="policy-payments-heading">Ticket purchases and payments</h2>
            <p>
              Ticket availability is reserved for 15 minutes during checkout. A ticket is issued only
              after PasiPay independently verifies successful payment with Pesapal. A pending, failed,
              expired, or disputed payment is not a confirmation that a ticket has been issued.
            </p>
            <p>
              Payments use Pesapal&apos;s hosted checkout. Before you pay, review the order summary: it
              identifies the ticket subtotal, PasiPay&apos;s current 7% platform commission, and the Pesapal
              processing fee. Whether the Organizer or buyer bears the Pesapal fee depends on the event
              settings shown at checkout.
            </p>
            <p>
              After payment is confirmed, the order page and, where linked to your signed-in account,
              My Tickets show the ticket QR and short ticket code. Save or print the QR before travelling.
              Present the QR to an event Usher; if it cannot be scanned, follow the Usher&apos;s manual
              verification steps. Live payment status and check-in records are determined by the service,
              not by a saved screenshot.
            </p>
          </section>

          <section className="policy-section" id="refunds" aria-labelledby="policy-refunds-heading">
            <p className="policy-section-kicker">04 · Changes and refunds</p>
            <h2 id="policy-refunds-heading">Cancellations, postponements, and refunds</h2>
            <p>
              The Organizer&apos;s published event terms determine whether a ticket is eligible for a
              cancellation or refund. Contact the Organizer for event-specific questions about dates,
              venue, postponement, cancellation, or refund eligibility.
            </p>
            <p>
              A refund request is not a completed refund. Refunds are submitted to Pesapal for processing
              and are complete only when the provider confirms the result and the order or payment status
              is updated. The current platform workflow supports full-transaction refunds; partial refunds
              are not available through that workflow. Processing time can depend on provider review and
              financial institutions.
            </p>
            <p>
              If a payment is pending or under review, do not submit another payment for the same order
              until its status is resolved. Keep the order reference when contacting the Organizer or
              support.
            </p>
          </section>

          <section className="policy-section" id="organizers" aria-labelledby="policy-organizers-heading">
            <p className="policy-section-kicker">05 · Event responsibilities</p>
            <h2 id="policy-organizers-heading">Organizer and event responsibilities</h2>
            <p>
              Organizers are responsible for the event information and ticket terms they publish, including
              the event schedule, venue, capacity, admission requirements, and their cancellation and
              refund rules. Organizers must provide required identity and payout information before an
              event can be activated for sales.
            </p>
            <p>
              Organizer payouts are processed manually after the event and Pesapal settlement have been
              reconciled and required approvals are complete. A payout request or settlement record alone
              is not confirmation that a transfer has reached an Organizer.
            </p>
          </section>

          <section className="policy-section" id="privacy" aria-labelledby="policy-privacy-heading">
            <p className="policy-section-kicker">06 · Personal information</p>
            <h2 id="policy-privacy-heading">Privacy notice</h2>
            <h3>Information used by the service</h3>
            <p>
              Depending on how you use PasiPay, information may include account name, email and phone
              number; checkout name and mobile number; order, payment status, and ticket records; and
              support messages you choose to send. Checkout also uses a six-digit ticket security code.
              The code is stored as a hash, and Ushers receive only a match or no-match result during
              manual verification.
            </p>
            <p>
              Organizers may also provide identity-verification documents and business, tax, and payout
              details. Sensitive identity and payout values are encrypted on the server. These details
              are used for account verification, event activation, payout review, security, and legal or
              financial recordkeeping.
            </p>
            <h3>How information is used and shared</h3>
            <p>
              Mastad uses information to operate accounts, reserve and fulfill orders, verify Pesapal
              payments, generate tickets, prevent misuse, support users, administer events, review
              Organizer verification, and reconcile payouts. Payment information needed to complete a
              transaction is shared with Pesapal. Supabase provides database and authentication services;
              Cloudflare hosts the application. Organizers receive event and order information needed to
              administer their events. PasiPay does not expose a buyer&apos;s plain security code to
              Organizers or Ushers.
            </p>
            <h3>Retention, safety, and your choices</h3>
            <p>
              Mastad keeps account, order, payment, KYC, and audit records for as long as needed to provide
              the service, meet legal and financial obligations, resolve disputes, and protect the
              platform. Retention periods depend on the record and applicable requirements; this draft
              does not establish a fixed schedule. Reasonable technical and organizational safeguards are
              used, but no online service can promise absolute security.
            </p>
            <p>
              You may contact Mastad to request access to or correction of your information, or to ask
              about deletion. Requests are subject to identity checks and legal, financial, and audit
              retention requirements. Applicable rights under Ugandan law are not limited by this notice.
            </p>
          </section>

          <section className="policy-section" id="storage" aria-labelledby="policy-storage-heading">
            <p className="policy-section-kicker">07 · Your device</p>
            <h2 id="policy-storage-heading">Cookies and offline storage</h2>
            <p>
              PasiPay uses necessary browser storage for sign-in sessions and app functions. If you use
              offline features, previously viewed public pages and signed-in profile or ticket summaries
              may be saved in local browser storage on your device. The service worker caches static app
              resources; it does not cache payment API responses or ticket QR images.
            </p>
            <p>
              Offline copies can be out of date and do not confirm a live payment or successful check-in.
              User-specific offline snapshots are cleared when you sign out or switch accounts. Anyone
              with access to your unlocked device may be able to view locally saved information; use a
              device lock and clear site data if needed.
            </p>
          </section>

          <section className="policy-section" id="law" aria-labelledby="policy-law-heading">
            <p className="policy-section-kicker">08 · This policy</p>
            <h2 id="policy-law-heading">Updates and governing law</h2>
            <p>
              Mastad may update these policies when the service or applicable requirements change. The
              final version should state its effective date and explain how material changes will be
              communicated. These draft policies are intended for Uganda and remain subject to applicable
              Ugandan law and mandatory consumer and privacy rights.
            </p>
          </section>

          <section className="policy-contact-section" id="contact" aria-labelledby="policy-contact-heading">
            <div>
              <p className="policy-section-kicker">Questions or privacy requests</p>
              <h2 id="policy-contact-heading">Contact Mastad</h2>
              <p>Include your order reference when asking about a purchase. Do not send your security code or ticket QR.</p>
            </div>
            <HelpContactDetails />
          </section>
        </div>
      </div>
    </main>
  );
}
