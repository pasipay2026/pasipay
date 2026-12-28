import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { CircleDollarSign, Landmark, ReceiptText, ShieldAlert } from "lucide-react";
import { RefundControl } from "./refund-control";

export default async function AdminTransactionsPage() {
  const supabase = await createClient();
  const user = await getAuthenticatedUser();
  const isChiefAdmin = user?.role === "chief_admin";
  const { data: transactions, error } = await supabase
    .from("payment_transactions")
    .select("id, amount_ugx, status, settlement_status, confirmed_at, created_at, kind")
    .order("created_at", { ascending: false })
    .limit(100);
  const records = transactions ?? [];
  const successful = records.filter((item) => item.status === "succeeded").length;
  const disputed = records.filter((item) => item.status === "disputed").length;
  const volume = records.reduce((total, item) => total + item.amount_ugx, 0);

  return (
    <div className="admin-activity-content">
      <header className="admin-activity-section-heading">
        <div>
          <p>{isChiefAdmin ? "Chief Admin refund controls" : "Provider ledger"}</p>
          <h3>Transactions</h3>
          <span>
          {isChiefAdmin
            ? "Verified ticket-sale payments can be submitted for a full refund. No buyer contact or callback data is shown."
            : "Provider transactions and split status are read-only. No buyer contact or callback data is shown."}
          </span>
        </div>
      </header>
      {error ? (
        <section className="admin-activity-empty is-error" role="alert">
          <h3>Transactions could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : records.length === 0 ? (
        <div className="admin-activity-empty">
          <span><ReceiptText aria-hidden="true" /></span>
          <h3>No transactions</h3>
          <p>No payment transaction records are available.</p>
        </div>
      ) : (
        <>
        <section className="admin-activity-metrics" aria-label="Transaction summary">
          <article>
            <span className="is-green"><CircleDollarSign aria-hidden="true" /></span>
            <div><p>Ledger volume</p><strong>UGX {volume.toLocaleString("en-UG")}</strong></div>
          </article>
          <article>
            <span className="is-green"><Landmark aria-hidden="true" /></span>
            <div><p>Successful</p><strong>{successful}</strong></div>
          </article>
          <article>
            <span className="is-red"><ShieldAlert aria-hidden="true" /></span>
            <div><p>Disputed</p><strong>{disputed}</strong></div>
          </article>
        </section>
        <div className="admin-activity-table-wrap">
          <table className="admin-activity-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Amount</th>
                <th>Payment</th>
                <th>Settlement</th>
                <th>Updated</th>
                {isChiefAdmin && <th>Refund</th>}
              </tr>
            </thead>
            <tbody>
              {records.map((item) => (
                <tr key={item.id}>
                  <td><span className="admin-activity-reference">{item.id.slice(0, 8).toUpperCase()}</span></td>
                  <td><strong>UGX {item.amount_ugx.toLocaleString("en-UG")}</strong></td>
                  <td><span className={`admin-activity-status status-${item.status}`}>{item.status.replaceAll("_", " ")}</span></td>
                  <td><span className="admin-activity-settlement">{item.settlement_status.replaceAll("_", " ")}</span></td>
                  <td>{new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(item.confirmed_at ?? item.created_at))}</td>
                  {isChiefAdmin && (
                    <td>
                      {item.kind === "ticket_sale" && (item.status === "succeeded" || item.status === "disputed")
                        ? <RefundControl paymentId={item.id} amountUgx={item.amount_ugx} />
                        : <span className="admin-activity-ineligible">Not eligible</span>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
