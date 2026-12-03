import { createClient } from "@/lib/supabase/server";
import { KycSubmissionForm } from "@/features/payments/organizer/payout-settings/kyc-submission-form";

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default async function OrganizerPayoutSettingsPage() {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return <p role="alert">Sign in again to view payout readiness.</p>;
  }

  const { data: payout, error } = await supabase
    .from("organizer_payout_accounts")
    .select("legal_name, kyc_status, flutterwave_subaccount_id, payout_account_masked, verified_at, payout_name_match_score, subaccount_provisioning_status")
    .eq("organizer_id", userData.user.id)
    .maybeSingle();

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Payout readiness</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">KYC and settlement settings</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">
          Ticket proceeds settle directly to a verified Organizer subaccount. PasiPay never holds these proceeds.
        </p>
      </section>

      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Payout status could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry. Your payout settings were not changed.</p>
        </section>
      ) : !payout ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5">
          <h3 className="font-extrabold">No KYC record submitted</h3>
          <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
            Submit identity and payout evidence below. Raw identity numbers and payout account numbers are encrypted server-side and never returned to the browser.
          </p>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <h3 className="font-extrabold">KYC status</h3>
            <p className="mt-2 text-sm text-[#5A5A5A]">{statusLabel(payout.kyc_status)}</p>
          </article>
          <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <h3 className="font-extrabold">Disclosed seller</h3>
            <p className="mt-2 text-sm text-[#5A5A5A]">{payout.legal_name}</p>
          </article>
          <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <h3 className="font-extrabold">Payout destination</h3>
            <p className="mt-2 text-sm text-[#5A5A5A]">{payout.payout_account_masked}</p>
          </article>
          <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <h3 className="font-extrabold">Flutterwave subaccount</h3>
            <p className="mt-2 break-all text-sm text-[#5A5A5A]">
              {payout.flutterwave_subaccount_id ?? "Not configured"}
            </p>
          </article>
          <article className="rounded-xl border border-[#E4E4E1] bg-white p-5">
            <h3 className="font-extrabold">Payout-name match</h3>
            <p className="mt-2 text-sm text-[#5A5A5A]">
              {payout.payout_name_match_score === null ? "Pending account verification" : `${payout.payout_name_match_score}%`}
            </p>
          </article>
        </section>
      )}

      {(!payout || payout.kyc_status === "rejected") && <KycSubmissionForm />}
      {payout && payout.kyc_status === "pending" && (
        <p className="rounded-xl border border-[#E4E4E1] bg-white p-5 text-sm text-[#5A5A5A]" role="status">
          Your KYC submission is awaiting Chief Admin review. Provisioning status: {payout.subaccount_provisioning_status.replaceAll("_", " ")}.
        </p>
      )}

      <aside className="rounded-xl border border-[#E4E4E1] bg-white p-5">
        <h3 className="font-extrabold">Settlement model</h3>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
          Direct T+1 split settlement will support Ugandan bank, MTN Mobile Money, and Airtel Mobile Money destinations.
          PasiPay retains 7% of ticket face value as platform commission. Each event’s Organizer chooses whether the buyer pays
          the modeled 3% Uganda Mobile Money processing fee on top or whether it reduces the Organizer’s split. PasiPay never
          offers a wallet or manual withdrawals.
        </p>
      </aside>
    </div>
  );
}
