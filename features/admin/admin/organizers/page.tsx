import { Building2, CalendarDays, CreditCard, ShieldCheck, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

export default async function AdminOrganizersPage() {
  const supabase = await createClient();
  const { data: organizers, error } = await supabase
    .from("profiles")
    .select("id, full_name, status, created_at")
    .eq("role", "organizer")
    .order("created_at", { ascending: false });

  const organizerIds = (organizers ?? []).map((organizer) => organizer.id);
  const payoutResult = organizerIds.length
    ? await supabase
      .from("organizer_payout_accounts")
      .select("organizer_id, legal_name, kyc_status, payout_account_masked, payout_destination_type")
      .in("organizer_id", organizerIds)
    : { data: [], error: null };
  const payoutByOrganizer = new Map((payoutResult.data ?? []).map((account) => [account.organizer_id, account]));
  const pendingKyc = (payoutResult.data ?? []).filter((account) => account.kyc_status === "pending").length;
  const verifiedKyc = (payoutResult.data ?? []).filter((account) => account.kyc_status === "verified").length;

  return (
    <div className="admin-organizers-page">
      <header className="admin-organizers-heading">
        <div>
          <p className="admin-page-eyebrow">Read-only KYC view</p>
          <h2>Organizers and KYC</h2>
          <p>Business identity and payout readiness. Approval remains restricted to the Chief Admin.</p>
        </div>
        {!error && !payoutResult.error && (
          <div className="admin-organizers-count">
            <strong>{organizers?.length ?? 0}</strong>
            <span>{(organizers?.length ?? 0) === 1 ? "Organizer" : "Organizers"}</span>
          </div>
        )}
      </header>
      {error || payoutResult.error ? (
        <section className="admin-organizers-empty is-error" role="alert">
          <h3>Organizer records could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : (organizers ?? []).length === 0 ? (
        <div className="admin-organizers-empty">
          <span><UserRound aria-hidden="true" /></span>
          <h3>No organizers</h3>
          <p>No Organizer accounts have registered yet.</p>
        </div>
      ) : (
        <>
        <div className="admin-organizer-stat-strip" aria-label="Organizer KYC summary">
          <div><span className="is-pending"><ShieldCheck aria-hidden="true" /></span><p><strong>{pendingKyc}</strong> Pending review</p></div>
          <div><span className="is-verified"><ShieldCheck aria-hidden="true" /></span><p><strong>{verifiedKyc}</strong> Verified</p></div>
          <div><span><Building2 aria-hidden="true" /></span><p><strong>{organizers?.length ?? 0}</strong> Total organizers</p></div>
        </div>
        <div className="admin-organizer-list">
          {(organizers ?? []).map((organizer) => {
            const payout = payoutByOrganizer.get(organizer.id);
            const kycStatus = payout?.kyc_status ?? "not submitted";
            const kycTone = kycStatus === "verified"
              ? "verified"
              : kycStatus === "pending"
                ? "pending"
                : "neutral";
            return (
              <article key={organizer.id} className="admin-organizer-card">
                <div className="admin-organizer-card-heading">
                  <div className="admin-organizer-avatar" aria-hidden="true">
                    {(payout?.legal_name ?? organizer.full_name ?? "O").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="admin-organizer-name">
                    <h3>{payout?.legal_name ?? organizer.full_name}</h3>
                    <p>Account <strong>{organizer.status}</strong></p>
                  </div>
                  <span className={`admin-organizer-kyc is-${kycTone}`}>KYC · {kycStatus}</span>
                </div>
                {payout && (
                  <div className="admin-organizer-details">
                    <div>
                      <span><CreditCard aria-hidden="true" /></span>
                      <p><small>Payout setup</small><strong>{payout.payout_account_masked ? `${payout.payout_destination_type?.replaceAll("_", " ") ?? "Destination"} · ${payout.payout_account_masked}` : "Not set up"}</strong></p>
                    </div>
                    <div>
                      <span><ShieldCheck aria-hidden="true" /></span>
                      <p><small>KYC review</small><strong>{payout.kyc_status === "verified" ? "Verified" : payout.kyc_status}</strong></p>
                    </div>
                  </div>
                )}
                <p className="admin-organizer-registered">
                  <CalendarDays aria-hidden="true" />
                  Registered {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(organizer.created_at))}
                </p>
              </article>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}
