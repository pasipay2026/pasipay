import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function formatUGX(value: string) {
  return `UGX ${BigInt(value).toLocaleString("en-UG")}`;
}

export default async function OrganizerEventRevenuePage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id, name")
    .eq("id", eventId)
    .maybeSingle();

  if (eventError) {
    return <main className="page-shell"><p role="alert">Event details could not be loaded. Refresh and retry.</p></main>;
  }
  if (!event) notFound();

  const { data, error } = await supabase.rpc("get_event_revenue", { p_event_id: eventId });
  const revenue = data?.[0];

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event revenue</span>
      </header>

      <section className="organizer-layout">
        <Link className="back-link" href={`/organizer/events/${eventId}`}>
          <ArrowLeft aria-hidden="true" /> Event details
        </Link>
        <div className="organizer-heading">
          <div>
            <p className="eyebrow">Live ledger summary</p>
            <h1>Revenue</h1>
            <p className="intro">Ticket payment allocations and direct split settlements for {event.name}.</p>
          </div>
        </div>

        {error || !revenue ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Revenue data could not be loaded</h2>
            <p>Refresh the page to retry. Financial records have not been changed.</p>
          </div>
        ) : (
          <>
            <div className="revenue-grid" aria-label="Live revenue summary">
              <div className="metric-card">
                <span>Gross ticket face value</span>
                <strong>{formatUGX(revenue.gross_face_value_ugx)}</strong>
              </div>
              <div className="metric-card">
                <span>PasiPay commission</span>
                <strong>{formatUGX(revenue.platform_commission_ugx)}</strong>
              </div>
              <div className="metric-card">
                <span>Mobile Money processing-fee allocation</span>
                <strong>{formatUGX(revenue.provider_fee_ugx)}</strong>
              </div>
              <div className="metric-card">
                <span>Organizer net allocation</span>
                <strong>{formatUGX(revenue.organizer_net_allocated_ugx)}</strong>
              </div>
              <div className="metric-card metric-card-success">
                <span>Net confirmed settled to Organizer</span>
                <strong>{formatUGX(revenue.organizer_net_settled_ugx)}</strong>
              </div>
            </div>

            <section className="details-card">
              <h2>Settlement model</h2>
              <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">
                Flutterwave settles the Organizer's share directly to the verified payout subaccount on the T+1 schedule.
                The settlement total includes only transactions with a confirmed split-settlement status.
                PasiPay does not hold Organizer funds or offer manual withdrawals.
              </p>
              <Link className="secondary-button mt-4 inline-flex" href={`/organizer/events/${eventId}/transactions`}>
                View transactions
              </Link>
            </section>
          </>
        )}
      </section>
    </main>
  );
}
