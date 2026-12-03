import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function AdminEventDetailsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: event, error } = await supabase
    .from("events")
    .select("id, organizer_id, name, description, venue, starts_at, status")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return <p role="alert">Event details could not be loaded. Refresh and try again.</p>;
  }
  if (!event) notFound();

  const [payoutResult, ticketTypesResult, ticketsResult, checksResult] = await Promise.all([
    supabase.from("organizer_payout_accounts").select("legal_name").eq("organizer_id", event.organizer_id).maybeSingle(),
    supabase.from("ticket_types").select("id, name, description, price_ugx, capacity, status").eq("event_id", eventId).order("created_at"),
    supabase.from("tickets").select("id, status").eq("event_id", eventId),
    supabase.from("check_ins").select("id, result").eq("event_id", eventId),
  ]);
  if (payoutResult.error || ticketTypesResult.error || ticketsResult.error || checksResult.error) {
    return <p role="alert">Event summary could not be loaded. Refresh and try again.</p>;
  }

  const tickets = ticketsResult.data ?? [];
  const checks = checksResult.data ?? [];
  const usedTickets = tickets.filter((ticket) => ticket.status === "used").length;
  const validChecks = checks.filter((check) => check.result === "valid").length;

  return (
    <div className="space-y-6">
      <Link href="/admin/events" className="inline-flex items-center gap-2 text-sm font-bold text-[#5A5A5A] hover:text-[#171717]">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> All events
      </Link>
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Read-only event view</p>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-3xl font-extrabold tracking-tight">{event.name}</h2>
            <p className="mt-2 text-sm text-[#5A5A5A]">Seller: {payoutResult.data?.legal_name ?? "Not provided"}</p>
          </div>
          <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{event.status}</span>
        </div>
        {event.description && <p className="mt-3 max-w-3xl text-sm leading-6 text-[#5A5A5A]">{event.description}</p>}
      </header>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Event summary">
        <article className="rounded-xl border border-[#E4E4E1] bg-white p-4">
          <h3 className="text-sm font-bold text-[#5A5A5A]">Event date</h3>
          <p className="mt-2 font-extrabold">{new Intl.DateTimeFormat("en-UG", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(event.starts_at))}</p>
          <p className="mt-1 text-sm text-[#5A5A5A]">{event.venue}</p>
        </article>
        <article className="rounded-xl border border-[#E4E4E1] bg-white p-4">
          <h3 className="text-sm font-bold text-[#5A5A5A]">Tickets</h3>
          <p className="mt-2 text-2xl font-extrabold">{tickets.length}</p>
          <p className="mt-1 text-sm text-[#5A5A5A]">{usedTickets} currently marked used</p>
        </article>
        <article className="rounded-xl border border-[#E4E4E1] bg-white p-4">
          <h3 className="text-sm font-bold text-[#5A5A5A]">Recorded check-ins</h3>
          <p className="mt-2 text-2xl font-extrabold">{validChecks}</p>
          <p className="mt-1 text-sm text-[#5A5A5A]">Successful check attempts</p>
        </article>
        <article className="rounded-xl border border-[#E4E4E1] bg-white p-4">
          <h3 className="text-sm font-bold text-[#5A5A5A]">Payout readiness</h3>
          <p className="mt-2 font-extrabold capitalize">{payoutResult.data ? "Organizer record available" : "No payout record"}</p>
          <p className="mt-1 text-sm text-[#5A5A5A]">KYC approval requires Chief Admin review.</p>
        </article>
      </section>
      <section className="rounded-xl border border-[#E4E4E1] bg-white p-5">
        <h3 className="font-extrabold">Ticket types</h3>
        {(ticketTypesResult.data ?? []).length === 0 ? (
          <p className="mt-3 text-sm text-[#5A5A5A]">No ticket types are configured.</p>
        ) : (
          <div className="mt-4 divide-y divide-[#E4E4E1]">
            {(ticketTypesResult.data ?? []).map((ticket) => (
              <div key={ticket.id} className="flex flex-wrap justify-between gap-3 py-3">
                <div>
                  <p className="font-bold">{ticket.name} <span className="text-xs font-normal capitalize text-[#5A5A5A]">· {ticket.status}</span></p>
                  {ticket.description && <p className="mt-1 text-sm text-[#5A5A5A]">{ticket.description}</p>}
                  <p className="mt-1 text-xs text-[#5A5A5A]">{ticket.capacity.toLocaleString("en-UG")} capacity configured</p>
                </div>
                <p className="font-bold">UGX {ticket.price_ugx.toLocaleString("en-UG")}</p>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="rounded-lg border border-[#E4E4E1] bg-white p-4 text-sm leading-6 text-[#5A5A5A]">
        Admin access is read-only. This page does not change event, ticket, check-in, or settlement records.
      </p>
    </div>
  );
}
