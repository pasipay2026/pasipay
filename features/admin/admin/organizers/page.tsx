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
      .select("organizer_id, legal_name, kyc_status, payout_account_masked, flutterwave_subaccount_id")
      .in("organizer_id", organizerIds)
    : { data: [], error: null };
  const payoutByOrganizer = new Map((payoutResult.data ?? []).map((account) => [account.organizer_id, account]));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Read-only KYC view</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Organizers and KYC</h2>
        <p className="mt-2 text-sm text-[#5A5A5A]">This Admin view shows only business identity and payout readiness. KYC approval is restricted to the Chief Admin.</p>
      </header>
      {error || payoutResult.error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Organizer records could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (organizers ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No organizers</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">No Organizer accounts have registered yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {(organizers ?? []).map((organizer) => {
            const payout = payoutByOrganizer.get(organizer.id);
            return (
              <article key={organizer.id} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-extrabold">{payout?.legal_name ?? organizer.full_name}</h3>
                    <p className="mt-1 text-sm text-[#5A5A5A]">Account: {organizer.status}</p>
                    <p className="mt-1 text-xs text-[#5A5A5A]">Registered {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(organizer.created_at))}</p>
                  </div>
                  <span className="rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold">
                    KYC {payout?.kyc_status ?? "not submitted"}
                  </span>
                </div>
                {payout && (
                  <dl className="mt-4 grid gap-3 border-t border-[#E4E4E1] pt-4 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Payout destination</dt><dd className="mt-1 font-bold">{payout.payout_account_masked}</dd></div>
                    <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Subaccount</dt><dd className="mt-1 font-bold">{payout.flutterwave_subaccount_id ?? "Not configured"}</dd></div>
                  </dl>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
