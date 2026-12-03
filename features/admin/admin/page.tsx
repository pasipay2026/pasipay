import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, ShieldAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

export default async function AdminOperationsPage() {
  const supabase = await createClient();
  const [kyc, disputes, alerts, events] = await Promise.all([
    supabase.from("organizer_payout_accounts").select("id", { count: "exact", head: true }).eq("kyc_status", "pending"),
    supabase.from("payment_transactions").select("id", { count: "exact", head: true }).eq("status", "disputed"),
    supabase.from("system_notifications").select("id", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("events").select("id", { count: "exact", head: true }),
  ]);
  const error = kyc.error || disputes.error || alerts.error || events.error;
  const metrics = [
    { label: "Pending KYC reviews", value: kyc.count, detail: "Organizer payout accounts awaiting review", icon: CheckCircle2, tone: "text-[#E87524]" },
    { label: "Active disputes", value: disputes.count, detail: "Transactions flagged as disputed", icon: ShieldAlert, tone: "text-[#B42318]" },
    { label: "Open alerts", value: alerts.count, detail: "Unresolved platform notifications", icon: AlertTriangle, tone: "text-[#E87524]" },
    { label: "Events", value: events.count, detail: "Platform-wide event records", icon: CalendarDays, tone: "text-[#187A45]" },
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Operations overview</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-[#171717]">Platform operations</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">Read-only operational visibility backed by Supabase records.</p>
      </section>
      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Operational metrics could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (
        <>
          <section aria-label="Operational metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map(({ label, value, detail, icon: Icon, tone }) => (
              <article key={label} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-bold text-[#5A5A5A]">{label}</p>
                    <p className="mt-3 text-4xl font-extrabold tracking-tight">{value ?? 0}</p>
                  </div>
                  <span className={`rounded-lg bg-[#F7F7F5] p-2.5 ${tone}`}><Icon aria-hidden="true" className="h-5 w-5" /></span>
                </div>
                <p className="mt-4 text-xs leading-5 text-[#5A5A5A]">{detail}</p>
              </article>
            ))}
          </section>
          <section className="grid gap-4 md:grid-cols-2">
            {[
              ["Events", "Review platform event status and details.", "/admin/events"],
              ["Organizers", "View account status and payout readiness.", "/admin/organizers"],
              ["Transactions", "Read payment and settlement statuses.", "/admin/transactions"],
              ["Notifications", "Review open operational alerts.", "/admin/notifications"],
              ["Audit history", "Review recorded privileged actions.", "/admin/audit-logs"],
            ].map(([title, detail, href]) => (
              <Link key={href} href={href} className="flex items-center justify-between gap-5 rounded-xl border border-[#E4E4E1] bg-white p-5 hover:border-[#C95712]">
                <div><h3 className="font-extrabold">{title}</h3><p className="mt-1 text-sm text-[#5A5A5A]">{detail}</p></div>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#E87524]" />
              </Link>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
