import { createClient } from "@/lib/supabase/server";
import { BadgeCheck, Building2, ShieldCheck } from "lucide-react";
import { KycReviewControls } from "@/features/admin/chief-admin/kyc-approvals/kyc-review-controls";
import { PayoutDestinationReviewControls } from "@/features/admin/chief-admin/kyc-approvals/payout-destination-review-controls";
import {
  ReviewStatusBadge,
  reviewStatusLabel,
} from "@/features/payments/organizer/payout-settings/review-status-badge";

export default async function ChiefAdminKycApprovalsPage() {
  const supabase = await createClient();
  const { data: accounts, error } = await supabase
    .from("organizer_payout_accounts")
    .select("id, organizer_id, legal_entity_type, legal_name, kyc_status, payout_destination_status, payout_destination_type, payout_account_masked, created_at")
    .order("created_at", { ascending: true });

  const organizerIds = [...new Set((accounts ?? []).map((account) => account.organizer_id))];
  const profiles = organizerIds.length
    ? await supabase.from("profiles").select("id, full_name, status").in("id", organizerIds)
    : { data: [], error: null };
  const profileById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]));
  const records = accounts ?? [];
  const pendingCount = records.filter((account) => account.kyc_status === "pending").length;
  const verifiedCount = records.filter((account) => account.kyc_status === "verified").length;

  return (
    <div className="admin-kyc-page">
        <header className="admin-approval-section-heading">
          <div>
            <p>Identity and payout review</p>
            <h3>KYC review</h3>
            <span>Chief Admin reviews private KYC evidence. Document links expire after five minutes. Payout details are collected separately and reviewed before an event can go live.</span>
          </div>
          <BadgeCheck aria-hidden="true" />
        </header>
        <section className="admin-approval-metrics" aria-label="KYC summary">
          <article><span className="is-pending"><ShieldCheck aria-hidden="true" /></span><div><p>Pending review</p><strong>{pendingCount}</strong></div></article>
          <article><span className="is-approved"><BadgeCheck aria-hidden="true" /></span><div><p>Verified</p><strong>{verifiedCount}</strong></div></article>
          <article><span><Building2 aria-hidden="true" /></span><div><p>Total accounts</p><strong>{records.length}</strong></div></article>
        </section>
        <p className="admin-kyc-retention-note">
            Verify identity documents manually. Verified records retain KYC evidence for 7 years after closure or final settlement. Rejected and abandoned documents are purged after 30 days, except the non-PII audit trail.
        </p>
        {error || profiles.error ? (
          <section className="admin-approval-empty is-error" role="alert">
            <h2>KYC records could not be loaded</h2>
            <p>Refresh the page to retry.</p>
          </section>
        ) : records.length === 0 ? (
          <div className="admin-approval-empty">
            <span><ShieldCheck aria-hidden="true" /></span>
            <h2>No payout accounts</h2>
            <p>No Organizer KYC submissions are available for review.</p>
          </div>
        ) : (
          <div className="admin-kyc-list">
            {records.map((account) => (
              <article key={account.id} className="admin-kyc-card">
                <div className="admin-kyc-card-heading">
                  <div className="admin-kyc-name">
                    <h2>{account.legal_name}</h2>
                    <p>
                      {profileById.get(account.organizer_id)?.full_name ?? "Organizer"} · {account.legal_entity_type.replaceAll("_", " ")}
                    </p>
                    <small>Account status: {profileById.get(account.organizer_id)?.status ?? "unknown"}</small>
                  </div>
                </div>
                <KycReviewControls organizerId={account.organizer_id} status={account.kyc_status} />
                <div className="admin-payout-detail-review">
                  <div className="admin-payout-detail-heading">
                    <p>Payout details</p>
                    <div className="admin-payout-kyc-status">
                      <span>KYC</span>
                      <ReviewStatusBadge status={reviewStatusLabel(account.kyc_status)} />
                    </div>
                  </div>
                  <ReviewStatusBadge status={reviewStatusLabel(account.payout_destination_status)} />
                  {account.payout_account_masked && (
                    <p className="mt-1 text-sm text-[#5A5A5A]">
                      {account.payout_destination_type === "paypal"
                        ? "PayPal"
                        : account.payout_destination_type === "bank"
                          ? "Bank account"
                          : account.payout_destination_type?.replaceAll("_", " ")} · {account.payout_account_masked}
                    </p>
                  )}
                  <PayoutDestinationReviewControls
                    organizerId={account.organizer_id}
                    status={account.payout_destination_status}
                    kycStatus={account.kyc_status}
                  />
                </div>
              </article>
            ))}
          </div>
        )}
    </div>
  );
}
