import { CircleHelp, RotateCcw, ShieldAlert, Smartphone, TicketCheck } from "lucide-react";

const helpTopics = [
  { title: "Ticket delivery", text: "After a real, verified payment, PasiPay may deliver ticket details by web or SMS. Delivery and payment confirmation are separate states.", icon: TicketCheck },
  { title: "Lost-ticket replacement", text: "Replacement requests and fee collection are unavailable until fees, eligibility, phone verification, and recovery rules are approved.", icon: RotateCcw },
  { title: "Refunds", text: "Refund eligibility and timing follow the event terms and authenticated gateway status. PasiPay does not promise refunds or retain organizer funds.", icon: CircleHelp },
  { title: "Payment disputes", text: "Disputed or chargeback transactions must remain visible for review. Settlement or refunds do not complete by opening this page.", icon: ShieldAlert },
  { title: "SMS support", text: "SMS may work without mobile data, but cellular service and PasiPay backend availability are still required. Exact shortcode commands remain unapproved.", icon: Smartphone },
];

export default function HelpPage() {
  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-4xl">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Attendee support</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Ticket and order help</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">Prototype guidance only. PasiPay is a disclosed commercial agent; the Organizer remains the seller.</p>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {helpTopics.map(({ title, text, icon: Icon }) => (
            <article key={title} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <Icon className="h-5 w-5 text-[#E87524]" aria-hidden="true" />
              <h2 className="mt-3 font-extrabold">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">{text}</p>
            </article>
          ))}
        </div>
        <aside className="mt-6 rounded-xl border border-[#E4E4E1] bg-white p-5">
          <h2 className="font-extrabold">Contact support</h2>
          <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">Checkout, payment, SMS delivery, and replacement/refund actions are not available while their provider approvals and policy decisions are pending.</p>
        </aside>
      </section>
    </main>
  );
}
