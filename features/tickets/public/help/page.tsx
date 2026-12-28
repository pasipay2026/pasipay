import { CircleHelp, QrCode, RotateCcw, ShieldAlert, TicketCheck } from "lucide-react";

const helpTopics = [
  { title: "Save your tickets", text: "After verified payment, open your order page and download or print your tickets as a PDF, or take a screenshot. Show each QR code at the entrance.", icon: TicketCheck },
  { title: "Lost-ticket replacement", text: "Replacement requests and fee collection are unavailable until fees, eligibility, phone verification, and recovery rules are approved.", icon: RotateCcw },
  { title: "Refunds", text: "Refund requests are reviewed under the event terms and Pesapal status. A submitted request is not a completed refund.", icon: CircleHelp },
  { title: "Payment disputes", text: "Disputed or chargeback transactions must remain visible for review. Settlement or refunds do not complete by opening this page.", icon: ShieldAlert },
  { title: "QR ticket check-in", text: "Show the QR code on your saved ticket to an event Usher. Each valid ticket can be checked in only once.", icon: QrCode },
];

export default function HelpPage() {
  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-4xl">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Attendee support</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Ticket and order help</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">PasiPay is a disclosed commercial agent; the Organizer remains the seller.</p>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {helpTopics.map(({ title, text, icon: Icon }) => (
            <article key={title} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <Icon className="h-5 w-5 text-[#E87524]" aria-hidden="true" />
              <h2 className="mt-3 font-extrabold">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">{text}</p>
            </article>
          ))}
        </div>
        <aside id="contact-support" className="mt-6 rounded-xl border border-[#E4E4E1] bg-white p-5">
          <h2 className="font-extrabold">Contact support</h2>
          <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">If your order page or saved ticket is unavailable, keep your order reference and contact PasiPay support before the event.</p>
        </aside>
      </section>
    </main>
  );
}
