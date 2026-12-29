import Link from "next/link";
import { ArrowRight, CreditCard, QrCode, TicketCheck } from "lucide-react";
import { HelpContactDetails } from "@/components/layout/site-contact-links";

const quickLinks = [
  {
    title: "Tickets and orders",
    text: "Open My Tickets when signed in, or return to your order link to view the ticket and QR.",
    href: "/my-tickets",
    label: "Open My Tickets",
    icon: TicketCheck,
  },
  {
    title: "At the entrance",
    text: "Have your QR ready for the usher. Each valid ticket is checked in once.",
    href: "#entry",
    label: "See entry tips",
    icon: QrCode,
  },
  {
    title: "Payments and refunds",
    text: "Check your order status and the event's terms before taking action.",
    href: "#refunds",
    label: "Read refund guidance",
    icon: CreditCard,
  },
];

const faqs = [
  {
    id: "find-tickets",
    question: "Where can I find my tickets?",
    answer: "After payment is confirmed, open the order link from checkout to see your tickets and QR codes. If you are signed in, check My Tickets for tickets linked to your account. Keep your order reference in case you need help.",
  },
  {
    id: "payment-status",
    question: "My payment is pending or I cannot see my ticket. What should I do?",
    answer: "Keep the order page open and check its latest status; pending orders refresh automatically. Avoid starting another payment while the first order is pending or under review. If the status does not resolve, contact support with your order reference.",
  },
  {
    id: "entry",
    question: "What do I show at the event entrance?",
    answer: "Show the QR code for each ticket to an event usher. Keep the ticket code and your six-digit security code private; if the QR cannot be scanned, ask the usher for help with their manual verification process. Each ticket can be checked in only once.",
  },
  {
    id: "offline",
    question: "Can I view my ticket without internet?",
    answer: "A ticket you saved to your device, or ticket details already available in the app's offline cache, may still be viewable without a connection. Save or print your QR before travelling. Live order updates and the event team's check-in verification need a connection.",
  },
  {
    id: "refunds",
    question: "How do refunds and cancellations work?",
    answer: "The event Organizer is the seller, and the Organizer's published terms determine refund eligibility. Contact the Organizer for event-specific cancellation or refund questions. A submitted request is not a completed refund; rely on a confirmed order or payment update.",
  },
  {
    id: "missing-ticket",
    question: "I lost my ticket or forgot my security code.",
    answer: "First check My Tickets or reopen your original order link. Self-service recovery for the six-digit security code is not available. If you still cannot access your order, contact support through an official channel with your order reference, but never send your security code or QR publicly.",
  },
];

export default function HelpPage() {
  return (
    <main className="help-page">
      <div className="help-shell">
        <header className="help-hero">
          <div className="help-hero-copy">
            <p className="help-eyebrow">PasiPay attendee help</p>
            <h1>Good to go.<br />Here when you need us.</h1>
            <p className="help-hero-description">
              Find your ticket, understand an order update, and get ready for the entrance.
            </p>
            <div className="help-hero-actions">
              <Link className="help-primary-link" href="/my-tickets">
                Open My Tickets
                <ArrowRight aria-hidden="true" />
              </Link>
              <a className="help-secondary-link" href="#common-questions">Browse answers</a>
            </div>
          </div>
          <aside className="help-hero-card" aria-label="Before you go to the event">
            <span className="help-hero-card-icon"><QrCode aria-hidden="true" /></span>
            <p className="help-hero-card-kicker">Before you head out</p>
            <h2>Keep your QR close.</h2>
            <p>Save or print your ticket while you have a connection, and keep your order reference handy.</p>
            <div className="help-hero-card-footer">
              <TicketCheck aria-hidden="true" />
              <span>One scan per valid ticket</span>
            </div>
          </aside>
        </header>

        <section className="help-quick-links" aria-label="Popular help topics">
          {quickLinks.map(({ title, text, href, label, icon: Icon }) => (
            <article className="help-quick-card" key={title}>
              <span className="help-quick-icon"><Icon aria-hidden="true" /></span>
              <h2>{title}</h2>
              <p>{text}</p>
              <Link href={href} className="help-quick-action">
                {label}
                <ArrowRight aria-hidden="true" />
              </Link>
            </article>
          ))}
        </section>

        <section className="help-faq-section" id="common-questions" aria-labelledby="help-faq-heading">
          <div className="help-section-heading">
            <div>
              <p className="help-section-kicker">Quick answers</p>
              <h2 id="help-faq-heading">Common questions</h2>
            </div>
            <p>Practical guidance for your order, ticket, and event entry.</p>
          </div>
          <div className="help-faq-list">
            {faqs.map(({ id, question, answer }, index) => (
              <details className="help-faq" id={id} key={id} open={index === 0}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <aside className="help-support-panel" id="contact-support">
          <div>
            <p className="help-section-kicker">Still need a hand?</p>
            <h2>Need help with an order?</h2>
            <p>
              Email or WhatsApp support with your order reference. For event terms, venue, or cancellation
              questions, contact the Organizer. Never share your six-digit security code or QR publicly.
            </p>
            <HelpContactDetails />
          </div>
          <Link href="/my-tickets" className="help-support-link">
            Open My Tickets
            <ArrowRight aria-hidden="true" />
          </Link>
        </aside>
        <p className="help-disclaimer">
          PasiPay is a disclosed commercial agent. The event Organizer remains the seller, and the
          Organizer&apos;s published terms apply to event cancellations and refunds.
        </p>
      </div>
    </main>
  );
}
