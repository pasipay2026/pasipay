import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth";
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

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">
          {isChiefAdmin ? "Read-only ledger view · Chief Admin refund controls" : "Read-only ledger view"}
        </p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Transactions</h2>
        <p className="mt-2 text-sm text-[#5A5A5A]">
          {isChiefAdmin
            ? "Verified ticket-sale payments can be submitted for a full refund. No buyer contact or callback data is shown."
            : "Provider transactions and split status are read-only. No buyer contact or callback data is shown."}
        </p>
      </header>
      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Transactions could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (transactions ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No transactions</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">No payment transaction records are available.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E4E4E1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E4E4E1] text-xs uppercase text-[#5A5A5A]">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Settlement</th>
                <th className="px-4 py-3">Updated</th>
                {isChiefAdmin && <th className="px-4 py-3">Refund</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E1]">
              {(transactions ?? []).map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-4 font-bold">{item.id.slice(0, 8)}</td>
                  <td className="px-4 py-4">UGX {item.amount_ugx.toLocaleString("en-UG")}</td>
                  <td className="px-4 py-4 capitalize">{item.status}</td>
                  <td className="px-4 py-4">{item.settlement_status.replaceAll("_", " ")}</td>
                  <td className="px-4 py-4">{new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(item.confirmed_at ?? item.created_at))}</td>
                  {isChiefAdmin && (
                    <td className="px-4 py-4">
                      {item.kind === "ticket_sale" && (item.status === "succeeded" || item.status === "disputed")
                        ? <RefundControl paymentId={item.id} amountUgx={item.amount_ugx} />
                        : <span className="text-xs text-[#5A5A5A]">Not eligible</span>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
