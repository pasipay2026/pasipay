import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

function statusLabel(value: string) {
  const label = value.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default async function OrganizerEventTransactionsPage({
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

  const { data: transactions, error } = await supabase.rpc("get_payment_records", {
    p_event_id: eventId,
    p_limit: 100,
    p_offset: 0,
  });

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event transactions</span>
      </header>

      <section className="organizer-layout">
        <Link className="back-link" href={`/organizer/events/${eventId}`} aria-label="Back to event details" title="Back to event details">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <div className="organizer-heading">
          <div>
            <p className="eyebrow">Live payment records</p>
            <h1>Transactions</h1>
            <p className="intro">Pesapal payment and post-event Organizer payout records for {event.name}.</p>
          </div>
        </div>

        {error ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Transactions could not be loaded</h2>
            <p>Refresh the page to retry.</p>
          </div>
        ) : (
          <section className="details-card organizer-table-card" aria-labelledby="transactions-heading">
            <h2 id="transactions-heading">Recent payments</h2>
            {(transactions ?? []).length === 0 ? (
              <div className="empty-state" role="status">
                <h3>No transactions yet</h3>
                <p>Verified ticket payments will appear here.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <div className="responsive-table transaction-table" role="table" aria-label="Live event transactions">
                    <div className="table-row table-header" role="row">
                      <span role="columnheader">Order reference</span>
                      <span role="columnheader">Amount</span>
                      <span role="columnheader">Payment</span>
                      <span role="columnheader">Settlement</span>
                      <span role="columnheader">Started</span>
                    </div>
                    {transactions?.map((transaction) => (
                      <div className="table-row" role="row" key={transaction.transaction_id}>
                        <span role="cell"><strong>{transaction.order_reference}</strong></span>
                        <span role="cell">{formatUGX(transaction.amount_ugx)}</span>
                        <span role="cell"><span className={`status-badge status-${transaction.status}`}>{statusLabel(transaction.status)}</span></span>
                        <span role="cell"><span className={`status-badge status-${transaction.settlement_status}`}>{statusLabel(transaction.settlement_status)}</span></span>
                        <span role="cell"><time dateTime={transaction.created_at}>{new Date(transaction.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</time></span>
                      </div>
                    ))}
                  </div>
                </div>
                {(transactions ?? []).length === 100 && <p className="mt-4 text-sm text-[#5A5A5A]">Showing the 100 most recent transactions.</p>}
              </>
            )}
          </section>
        )}
        <p className="text-sm leading-6 text-[#5A5A5A]">
          Ticket proceeds are collected into PasiPay's Pesapal merchant account. After the event and settlement reconciliation, an authorized two-person Chief Admin process pays the Organizer to the verified destination.
        </p>
      </section>
    </main>
  );
}
