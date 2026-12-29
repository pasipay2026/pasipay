import { createClient } from "@/lib/supabase/server";
import { KycSubmissionForm } from "@/features/payments/organizer/payout-settings/kyc-submission-form";
import { PayoutDestinationForm } from "@/features/payments/organizer/payout-settings/payout-destination-form";
import {
  ReviewStatusBadge,
  reviewStatusLabel,
} from "@/features/payments/organizer/payout-settings/review-status-badge";
import { formatUgx } from "@/services/payments/format-ugx";

export default async function OrganizerPayoutSettingsPage() {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return <p role="alert">Sign in again to view payout readiness.</p>;
  }

  const [
    { data: payout, error },
    { data: payoutRequests, error: payoutRequestsError },
    { data: eventPayouts, error: eventPayoutsError },
  ] = await Promise.all([
    supabase
      .from("organizer_payout_accounts")
      .select("legal_name, kyc_status, payout_destination_status, payout_destination_type, payout_account_masked, verified_at")
      .eq("organizer_id", userData.user.id)
      .maybeSingle(),
    supabase
      .from("organizer_payout_requests")
      .select("event_id, requested_at")
      .eq("organizer_id", userData.user.id)
      .order("requested_at", { ascending: false }),
    supabase
      .from("event_payouts")
      .select("event_id, payout_amount_ugx, status")
      .eq("organizer_id", userData.user.id),
  ]);
  const requestedEventIds = [...new Set((payoutRequests ?? []).map((request) => request.event_id))];
  const { data: events, error: eventsError } = requestedEventIds.length
    ? await supabase
      .from("events")
      .select("id, name")
      .eq("organizer_id", userData.user.id)
      .in("id", requestedEventIds)
    : { data: [], error: null };
  const payoutRequestHistoryError = payoutRequestsError || eventPayoutsError || eventsError;
  const eventNameById = new Map((events ?? []).map((event) => [event.id, event.name]));
  const payoutByEventId = new Map((eventPayouts ?? []).map((eventPayout) => [eventPayout.event_id, eventPayout]));

  const kycApproved = payout?.kyc_status === "verified";
  const canSubmitPayoutDetails = payout
    && (payout.kyc_status === "pending" || payout.kyc_status === "verified")
    && (payout.payout_destination_status === "not_submitted" || payout.payout_destination_status === "rejected");

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Payout readiness</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">KYC and payout details</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">
          Submit identity verification and payout details separately. Payout details are encrypted and reviewed separately by Chief Admin.
        </p>
      </section>

      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Payout status could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry. Your payout settings were not changed.</p>
        </section>
      ) : (
        <>
          <section id="kyc" className="scroll-mt-6 space-y-4">
            <div className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <h3 className="font-extrabold">KYC status</h3>
              <div className="mt-2">
                <ReviewStatusBadge status={reviewStatusLabel(payout?.kyc_status ?? "not_submitted")} />
              </div>
              {!payout && (
                <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Submit your identity details and required documents below. Identity numbers are encrypted server-side and never returned to the browser.
                </p>
              )}
              {payout?.kyc_status === "pending" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your KYC documents have already been submitted and are pending Chief Admin review.
                </p>
              )}
              {kycApproved && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your KYC has already been submitted and approved. No further KYC action is needed.
                  {payout?.verified_at ? ` Approved ${new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(payout.verified_at))}.` : ""}
                </p>
              )}
              {payout?.kyc_status === "rejected" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your KYC was rejected. Submit corrected identity details and documents below.
                </p>
              )}
              {payout?.kyc_status === "suspended" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your KYC is suspended. Contact support before submitting more documents.
                </p>
              )}
            </div>
            {(!payout || payout.kyc_status === "rejected") && <KycSubmissionForm />}
          </section>

          <section id="payout-details" className="scroll-mt-6 space-y-4">
            <div className="rounded-xl border border-[#E4E4E1] bg-white p-5">
              <h3 className="font-extrabold">Payout details status</h3>
              <div className="mt-2">
                <ReviewStatusBadge status={reviewStatusLabel(payout?.payout_destination_status ?? "not_submitted")} />
              </div>
              {payout?.payout_account_masked && (
                <p className="mt-2 text-sm text-[#5A5A5A]">
                  {payout.payout_destination_type === "paypal"
                    ? "PayPal"
                    : payout.payout_destination_type === "bank"
                      ? "Bank account"
                      : payout.payout_destination_type?.replaceAll("_", " ")} · {payout.payout_account_masked}
                </p>
              )}
              {payout?.payout_destination_status === "pending" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  {payout.kyc_status === "rejected" || payout.kyc_status === "suspended"
                    ? "Your payout details have already been submitted. Review is paused until your KYC status is resolved."
                    : "Your payout details have already been submitted and are pending separate Chief Admin review."}
                </p>
              )}
              {payout?.payout_destination_status === "verified" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your payout details have already been submitted and approved. They cannot be changed while approved.
                </p>
              )}
              {payout?.payout_destination_status === "rejected" && (
                <p role="status" className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Your payout details were rejected. Submit corrected details below.
                </p>
              )}
              {!payout && (
                <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Submit KYC first. You can add payout details here once your identity documents are submitted.
                </p>
              )}
              {payout && payout.kyc_status === "rejected" && payout.payout_destination_status === "not_submitted" && (
                <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Resubmit KYC before adding payout details.
                </p>
              )}
              {payout && payout.kyc_status === "suspended" && payout.payout_destination_status === "not_submitted" && (
                <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                  Contact support to resolve the KYC suspension before adding payout details.
                </p>
              )}
            </div>
            {canSubmitPayoutDetails && <PayoutDestinationForm />}
          </section>
        </>
      )}

      <section className="overflow-hidden rounded-2xl border border-[#E4E4E1] bg-white" aria-labelledby="payout-request-history">
        <div className="border-b border-[#ECECE9] bg-[#FAFAF8] px-5 py-5 sm:px-6">
          <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#8A5A00]">Payout activity</p>
          <h3 id="payout-request-history" className="mt-1 text-lg font-extrabold">Withdrawal requests</h3>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#5A5A5A]">
          Track requests for completed events. A request is marked paid after the transfer is completed and recorded.
          </p>
        </div>
        {payoutRequestHistoryError ? (
          <p className="m-5 rounded-lg border border-[#F0C4C0] bg-[#FFF1F0] px-4 py-3 text-sm text-[#B42318]" role="alert">
            Payout request history could not be loaded. Refresh the page to retry.
          </p>
        ) : payoutRequests?.length ? (
          <div className="divide-y divide-[#ECECE9] px-5 sm:px-6">
            {payoutRequests.map((request) => {
              const payoutForEvent = payoutByEventId.get(request.event_id);
              const isPaid = payoutForEvent?.status === "paid";

              return (
                <article
                  key={`${request.event_id}-${request.requested_at}`}
                  className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <h4 className="truncate font-extrabold">{eventNameById.get(request.event_id) ?? "Event details unavailable"}</h4>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#686863]">
                      <p>
                        Requested {new Intl.DateTimeFormat("en-UG", {
                        dateStyle: "medium",
                        timeZone: "Africa/Kampala",
                      }).format(new Date(request.requested_at))}
                      </p>
                      <p>
                        {payoutForEvent
                          ? formatUgx(payoutForEvent.payout_amount_ugx)
                          : "Amount confirmed after settlement"}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex w-fit shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-extrabold ${
                      isPaid
                        ? "border-[#B9D8C5] bg-[#EAF5EE] text-[#187A45]"
                        : "border-[#F2D28F] bg-[#FFF7E6] text-[#8A5A00]"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isPaid ? "bg-[#187A45]" : "bg-[#C98500]"}`} aria-hidden="true" />
                    {isPaid ? "Paid" : "Pending"}
                  </span>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="px-5 py-9 text-center sm:px-6">
            <p className="font-bold text-[#333330]">No withdrawal requests yet</p>
            <p className="mt-1 text-sm text-[#737373]">Requests for completed events will appear here.</p>
          </div>
        )}
      </section>

      <aside className="rounded-xl border border-[#E4E4E1] bg-white p-5">
        <h3 className="font-extrabold">Settlement model</h3>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
          Attendees pay through Pesapal. After an event finishes and Pesapal settlement is reconciled, an Admin records the payout
          to your approved bank, PayPal, or Mobile Money destination. A different active Chief Admin must confirm it. PasiPay retains 7%
          of ticket face value. Pesapal's actual fees are reconciled from merchant settlement records, not estimated at checkout.
        </p>
      </aside>
    </div>
  );
}
