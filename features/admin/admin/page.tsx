import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardClock,
  Coins,
  MonitorCheck,
  ReceiptText,
  ShieldAlert,
  Users,
  Wallet,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { calculateAdminRevenueTotals } from "@/services/admin/revenue-totals";
import { formatUgx } from "@/services/payments/format-ugx";

export default async function AdminOperationsPage() {
  const supabase = await createClient();
  const [kyc, disputes, alerts, events, revenueResult] = await Promise.all([
    supabase.from("organizer_payout_accounts").select("id", { count: "exact", head: true }).eq("kyc_status", "pending"),
    supabase.from("payment_transactions").select("id", { count: "exact", head: true }).eq("status", "disputed"),
    supabase.from("system_notifications").select("id", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("events").select("id", { count: "exact", head: true }),
    supabase.rpc("get_admin_revenue_totals", {}),
  ]);
  const revenueBreakdown = revenueResult.data?.[0] ?? null;
  const revenue = revenueBreakdown ? calculateAdminRevenueTotals(revenueBreakdown) : null;
  const error = kyc.error || disputes.error || alerts.error || events.error || revenueResult.error || !revenue;
  const metrics = [
    { label: "Pending KYC", value: kyc.count, detail: "Accounts awaiting review", icon: CheckCircle2, tone: "amber" },
    { label: "Active disputes", value: disputes.count, detail: "Transactions flagged", icon: ShieldAlert, tone: "red" },
    { label: "Open alerts", value: alerts.count, detail: "Unresolved notifications", icon: AlertTriangle, tone: "amber" },
    { label: "Events", value: events.count, detail: "Platform-wide records", icon: CalendarDays, tone: "green" },
    {
      label: "Total organizer revenue",
      value: revenue ? formatUgx(revenue.organizerNetRevenueUgx) : "—",
      detail: "Cumulative earnings after PasiPay commission, refunds, disputes and recorded organizer-borne Pesapal fees; excludes payouts.",
      icon: Wallet,
      tone: "green",
      isRevenue: true,
    },
    {
      label: "PasiPay total revenue",
      value: revenue ? formatUgx(revenue.pasipayNetRevenueUgx) : "—",
      detail: "Net platform commissions and ticket-replacement fees after commission refunds; excludes Pesapal fee recovery.",
      icon: Coins,
      tone: "amber",
      isRevenue: true,
    },
  ];
  const quickLinks = [
    { title: "Events", detail: "Review event status and public details.", href: "/admin/events", icon: CalendarDays },
    { title: "Organizers", detail: "View account status and payout readiness.", href: "/admin/organizers", icon: Users },
    { title: "Activity", detail: "Review transactions and ticket records.", href: "/admin/activity", icon: ReceiptText },
    { title: "Monitoring", detail: "Review alerts and privileged actions.", href: "/admin/monitoring", icon: MonitorCheck },
  ];

  return (
    <div className="admin-overview-page">
      <section className="admin-overview-hero">
        <div>
          <p className="admin-page-eyebrow">Operations overview</p>
          <h2>Platform operations</h2>
          <p>Read-only operational visibility backed by Supabase records.</p>
        </div>
        <span className="admin-overview-live">
          <span aria-hidden="true" />
          Live data
        </span>
      </section>
      {error ? (
        <section className="admin-overview-error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <div>
            <h3>Operational metrics could not be loaded</h3>
            <p>Refresh the page to retry.</p>
          </div>
        </section>
      ) : (
        <>
          <section aria-label="Operational and revenue metrics" className="admin-overview-metrics">
            {metrics.map(({ label, value, detail, icon: Icon, tone, isRevenue }) => (
              <article key={label} className={`admin-overview-metric${isRevenue ? " is-revenue" : ""}`}>
                <div className="admin-overview-metric-main">
                  <div>
                    <p>{label}</p>
                    <strong>{value ?? 0}</strong>
                  </div>
                  <span className={`admin-overview-metric-icon is-${tone}`}>
                    <Icon aria-hidden="true" />
                  </span>
                </div>
                <p className="admin-overview-metric-detail">{detail}</p>
              </article>
            ))}
          </section>
          <section className="admin-overview-section" aria-labelledby="admin-quick-access">
            <div className="admin-overview-section-heading">
              <div>
                <p>Workspace</p>
                <h3 id="admin-quick-access">Quick access</h3>
              </div>
              <ClipboardClock aria-hidden="true" />
            </div>
            <div className="admin-overview-links">
            {quickLinks.map(({ title, detail, href, icon: Icon }) => (
              <Link key={href} href={href} className="admin-overview-link">
                <span className="admin-overview-link-icon"><Icon aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{detail}</p></div>
                <ArrowRight aria-hidden="true" className="admin-overview-link-arrow" />
              </Link>
            ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
