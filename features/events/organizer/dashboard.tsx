import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth";
import type { Json } from "@/types/supabase";
import { WithdrawalRequestButton } from "@/features/events/organizer/withdrawal-request-button";
import { getEventStatusInfo, isEventEnded } from "@/features/events/event-status";
import {
  ReviewStatusBadge,
  reviewStatusLabel,
} from "@/features/payments/organizer/payout-settings/review-status-badge";

type DashboardEvent = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string | null;
  venue: string;
  status: string;
  issued_count: number;
  used_count: number;
};

type OrganizerPayoutEvent = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string | null;
  venue: string;
  status: string;
};

type WithdrawalStatus = "none" | "requested" | "awaiting_second_confirmation" | "approved" | "paid";

function isDashboardEvent(value: Json): value is DashboardEvent {
  return (
    typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && typeof value.starts_at === "string"
    && (typeof value.ends_at === "string" || value.ends_at === null)
    && typeof value.venue === "string"
    && typeof value.status === "string"
    && typeof value.issued_count === "number"
    && typeof value.used_count === "number"
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

function formatUGX(value: bigint) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

export default async function OrganizerDashboardPage() {
  const [supabase, user] = await Promise.all([createClient(), getAuthenticatedUser()]);
  if (!user) redirect("/auth/sign-in");
  const { data, error } = await supabase.rpc("get_organizer_dashboard");
  const summary = data?.[0];
  const eventList = Array.isArray(summary?.recent_events)
    ? summary.recent_events.filter(isDashboardEvent)
    : [];
  const [payoutAccount, ledgerResult, payoutRequestsResult, payoutsResult, eventsResult, ticketTypeCountsResult] = await Promise.all([
    supabase
      .from("organizer_payout_accounts")
      .select("kyc_status, payout_destination_status")
      .eq("organizer_id", user.id)
      .maybeSingle(),
    supabase.rpc("get_ledger_totals", { p_event_id: null }),
    supabase
      .from("organizer_payout_requests")
      .select("event_id")
      .eq("organizer_id", user.id),
    supabase
      .from("event_payouts")
      .select("event_id, status")
      .eq("organizer_id", user.id),
    supabase
      .from("events")
      .select("id, name, starts_at, ends_at, venue, status")
      .eq("organizer_id", user.id)
      .in("status", ["active", "completed"]),
    supabase.rpc("get_organizer_ticket_type_counts"),
  ]);
  const loadError = error?.message
    || (!summary ? "Dashboard summary was unavailable." : "")
    || payoutAccount.error?.message
    || ledgerResult.error?.message
    || payoutRequestsResult.error?.message
    || payoutsResult.error?.message
    || eventsResult.error?.message
    || ticketTypeCountsResult.error?.message
    || "";
  const ticketTypeCounts = ticketTypeCountsResult.data ?? [];
  const totalTicketCapacity = ticketTypeCounts.reduce(
    (total, ticketType) => total + ticketType.capacity,
    0,
  );
  const totalIssuedTickets = ticketTypeCounts.reduce(
    (total, ticketType) => total + ticketType.issued_count,
    0,
  );
  const organizerNetEntryTypes = new Set(["sale_split_credit", "refund_debit", "dispute_debit"]);
  const totalRevenue = (ledgerResult.data ?? []).reduce<bigint>(
    (total, entry) => total + (organizerNetEntryTypes.has(entry.entry_type) ? BigInt(entry.total_ugx) : BigInt(0)),
    BigInt(0),
  );
  const kycStatus = reviewStatusLabel(payoutAccount.data?.kyc_status ?? "not_submitted");
  const payoutStatus = reviewStatusLabel(payoutAccount.data?.payout_destination_status ?? "not_submitted");
  const endedEvents = (eventsResult.data ?? [])
    .filter((event) => isEventEnded(event, Date.now()));
  const requestedEventIds = new Set((payoutRequestsResult.data ?? []).map((request) => request.event_id));
  const payoutStatusByEvent = new Map((payoutsResult.data ?? []).map((payout) => [payout.event_id, payout.status]));

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Organizer workspace</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Hi {user.name}</h1>
          <p className="mt-2 text-sm text-[#5A5A5A]">Track active events, ticket sales, verification, payouts, and organizer net revenue.</p>
        </div>
        <Link className="primary-button w-fit" href="/organizer/events/new">Create event</Link>
      </section>

      {loadError ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h2 className="font-extrabold">Dashboard could not be loaded</h2>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry. Your event data was not changed.</p>
          <p className="sr-only">{loadError}</p>
        </section>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5" aria-label="Organizer dashboard summary">
            <Link
              href="/organizer/payout-settings#kyc"
              className="block rounded-xl border border-[#E4E4E1] bg-white p-5 transition hover:border-[#E87524] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87524]"
            >
              <p className="text-sm font-bold text-[#5A5A5A]">KYC</p>
              <div className="mt-3"><ReviewStatusBadge status={kycStatus} /></div>
              <p className="mt-2 text-xs text-[#5A5A5A]">Complete KYC or view its review status</p>
            </Link>
            <Link
              href="/organizer/payout-settings#payout-details"
              className="block rounded-xl border border-[#E4E4E1] bg-white p-5 transition hover:border-[#E87524] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87524]"
            >
              <p className="text-sm font-bold text-[#5A5A5A]">Payout details</p>
              <div className="mt-3"><ReviewStatusBadge status={payoutStatus} /></div>
              <p className="mt-2 text-xs text-[#5A5A5A]">Add payout details or view their review status</p>
            </Link>
            <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <p className="text-sm font-bold text-[#5A5A5A]">Events</p>
              <p className="mt-3 text-2xl font-extrabold">{(summary?.active_event_count ?? 0).toLocaleString("en-UG")}</p>
              <p className="mt-1 text-xs text-[#5A5A5A]">Active events</p>
            </article>
            <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <p className="text-sm font-bold text-[#5A5A5A]">Tickets issued</p>
              <p className="mt-3 text-2xl font-extrabold">
                {totalIssuedTickets.toLocaleString("en-UG")}/{totalTicketCapacity.toLocaleString("en-UG")}
              </p>
              <p className="mt-1 text-xs text-[#5A5A5A]">Issued / total capacity</p>
            </article>
            <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <p className="text-sm font-bold text-[#5A5A5A]">Total revenue</p>
              <p className="mt-3 text-2xl font-extrabold">{formatUGX(totalRevenue)}</p>
              <p className="mt-1 text-xs text-[#5A5A5A]">Organizer net allocation after fees and adjustments</p>
            </article>
          </section>
          {ticketTypeCounts.length > 0 && (
            <section className="space-y-3" aria-labelledby="ticket-type-counts-heading">
              <h2 id="ticket-type-counts-heading" className="text-xl font-extrabold">Tickets issued by type</h2>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                {ticketTypeCounts.map((ticketType) => (
                  <article
                    key={ticketType.ticket_type_id}
                    className="rounded-xl border border-[#E4E4E1] bg-white p-5"
                  >
                    <p className="text-xs font-bold text-[#5A5A5A]">{ticketType.event_name}</p>
                    <h3 className="mt-1 font-extrabold">{ticketType.ticket_type_name}</h3>
                    <p className="mt-3 text-2xl font-extrabold">
                      {ticketType.issued_count.toLocaleString("en-UG")}/{ticketType.capacity.toLocaleString("en-UG")}
                    </p>
                    <p className="mt-1 text-xs text-[#5A5A5A]">Issued / capacity</p>
                  </article>
                ))}
              </div>
            </section>
          )}
          {eventList.length === 0 ? (
            <section className="rounded-xl border border-[#E4E4E1] bg-white p-6">
              <h2 className="font-extrabold">No events yet</h2>
              <p className="mt-2 text-sm text-[#5A5A5A]">Create your first event draft to get started.</p>
              <Link className="primary-button mt-4" href="/organizer/events/new">Create event</Link>
            </section>
          ) : (
            <section className="space-y-3" aria-labelledby="upcoming-events-heading">
              <div className="flex items-center justify-between gap-4">
                <h2 id="upcoming-events-heading" className="text-xl font-extrabold">Your events</h2>
                <Link className="text-sm font-bold text-[#C95712] hover:underline" href="/organizer/events">View all</Link>
              </div>
              {eventList.map((event) => {
                const statusInfo = getEventStatusInfo(event);
                return (
                  <article key={event.id} className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="font-extrabold">{event.name}</h3>
                      <p className="mt-1 text-sm text-[#5A5A5A]">{formatDate(event.starts_at)} · {event.venue}</p>
                      <p className="mt-1 text-xs text-[#5A5A5A]">{event.issued_count} issued · {event.used_count} checked in</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`status-badge status-${statusInfo.style}`}>{statusInfo.label}</span>
                      <Link className="secondary-button" href={`/organizer/events/${event.id}`}>Details</Link>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
          {endedEvents.length > 0 && (
            <section className="space-y-3" aria-labelledby="ended-events-heading">
              <h2 id="ended-events-heading" className="text-xl font-extrabold">Ended events</h2>
              {endedEvents.map((event) => {
                const payoutStatusForEvent = payoutStatusByEvent.get(event.id);
                const withdrawalStatus: WithdrawalStatus = payoutStatusForEvent === "awaiting_second_confirmation"
                  || payoutStatusForEvent === "approved"
                  || payoutStatusForEvent === "paid"
                  ? payoutStatusForEvent
                  : requestedEventIds.has(event.id)
                    ? "requested"
                    : "none";
                return (
                  <article key={event.id} className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="font-extrabold">{event.name}</h3>
                      <p className="mt-1 text-sm text-[#5A5A5A]">Ended {formatDate(event.ends_at ?? new Date(Date.parse(event.starts_at) + 12 * 60 * 60 * 1000).toISOString())}</p>
                    </div>
                    <WithdrawalRequestButton eventId={event.id} requestStatus={withdrawalStatus} />
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}
    </div>
  );
}
