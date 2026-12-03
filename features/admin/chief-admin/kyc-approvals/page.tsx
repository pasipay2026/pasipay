import { createClient } from "@/lib/supabase/server";
import { KycReviewControls } from "@/features/admin/chief-admin/kyc-approvals/kyc-review-controls";

export default async function ChiefAdminKycApprovalsPage() {
  const supabase = await createClient();
  const { data: accounts, error } = await supabase
    .from("organizer_payout_accounts")
    .select("id, organizer_id, legal_entity_type, legal_name, kyc_status, payout_bank_code, payout_account_masked, flutterwave_subaccount_id, payout_account_name, payout_name_match_score, created_at")
    .order("created_at", { ascending: true });

  const organizerIds = [...new Set((accounts ?? []).map((account) => account.organizer_id))];
  const profiles = organizerIds.length
    ? await supabase.from("profiles").select("id, full_name, status").in("id", organizerIds)
    : { data: [], error: null };
  const profileById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]));

  return (
    <main className="min-h-screen bg-[#F7F7F5] px-5 py-8 text-[#171717] sm:px-6">
      <section className="mx-auto max-w-[1080px] space-y-6">
        <header>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#187A45]">Chief governance</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">KYC and payout approvals</h1>
          <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">Only Chief Admin can review private documents, make a documented decision, and provision a Flutterwave sandbox subaccount. Document links expire after five minutes.</p>
          <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
            Verified records retain KYC evidence for 7 years after closure or final settlement. Rejected and abandoned documents
            are purged after 30 days, except the non-PII audit trail. Payout-name mismatches below 85% require documented
            beneficial ownership and an explicit Chief Admin override.
          </p>
        </header>
        {error || profiles.error ? (
          <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
            <h2 className="font-extrabold">KYC records could not be loaded</h2>
            <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
          </section>
        ) : (accounts ?? []).length === 0 ? (
          <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
            <h2 className="font-extrabold">No payout accounts</h2>
            <p className="mt-2 text-sm text-[#5A5A5A]">No Organizer KYC submissions are available for review.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {(accounts ?? []).map((account) => (
              <article key={account.id} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="font-extrabold">{account.legal_name}</h2>
                    <p className="mt-1 text-sm text-[#5A5A5A]">
                      {profileById.get(account.organizer_id)?.full_name ?? "Organizer"} · {account.legal_entity_type.replaceAll("_", " ")}
                    </p>
                    <p className="mt-1 text-xs text-[#5A5A5A]">Account status: {profileById.get(account.organizer_id)?.status ?? "unknown"}</p>
                  </div>
                  <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{account.kyc_status}</span>
                </div>
                <dl className="mt-4 grid gap-3 border-t border-[#E4E4E1] pt-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Payout bank code</dt><dd className="mt-1 font-bold">{account.payout_bank_code}</dd></div>
                  <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Masked destination</dt><dd className="mt-1 font-bold">{account.payout_account_masked}</dd></div>
                  <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Resolved account name</dt><dd className="mt-1 font-bold">{account.payout_account_name ?? "Not resolved"}</dd></div>
                  <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Name match score</dt><dd className="mt-1 font-bold">{account.payout_name_match_score === null ? "Not checked" : `${account.payout_name_match_score}%`}</dd></div>
                  <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Subaccount</dt><dd className="mt-1 break-all font-bold">{account.flutterwave_subaccount_id ?? "Not configured"}</dd></div>
                </dl>
                <KycReviewControls organizerId={account.organizer_id} status={account.kyc_status} />
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
