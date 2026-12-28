import Link from "next/link";
import { ReceiptText, TicketCheck } from "lucide-react";
import AdminTicketsPage from "@/features/admin/admin/tickets/page";
import AdminTransactionsPage from "@/features/admin/admin/transactions/page";

export default async function AdminActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
  const activeView = view === "tickets" ? "tickets" : "transactions";

  return (
    <div className="admin-activity-page">
      <header className="admin-activity-heading">
        <div>
          <p className="admin-page-eyebrow">Financial and ticket records</p>
          <h2>Activity</h2>
          <p>Review platform transactions and the latest ticket records.</p>
        </div>
        <span className="admin-activity-readonly">Read-only ledger</span>
      </header>
      <nav className="admin-activity-tabs" aria-label="Activity views">
        <Link
          href="/admin/activity?view=transactions"
          className="admin-activity-tab"
          aria-current={activeView === "transactions" ? "page" : undefined}
        >
          <ReceiptText aria-hidden="true" />
          <span>Transactions</span>
        </Link>
        <Link
          href="/admin/activity?view=tickets"
          className="admin-activity-tab"
          aria-current={activeView === "tickets" ? "page" : undefined}
        >
          <TicketCheck aria-hidden="true" />
          <span>Ticket records</span>
        </Link>
      </nav>
      {activeView === "tickets" ? <AdminTicketsPage /> : <AdminTransactionsPage />}
    </div>
  );
}
