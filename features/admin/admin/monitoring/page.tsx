import Link from "next/link";
import { BellRing, History } from "lucide-react";
import { redirect } from "next/navigation";
import AdminAuditLogsPage from "@/features/admin/admin/audit-logs/page";
import AdminNotificationsPage from "@/features/admin/admin/notifications/page";
import { getAuthenticatedUser } from "@/lib/auth";

export default async function AdminMonitoringPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const user = await getAuthenticatedUser();
  const { view } = await searchParams;
  const isChiefAdmin = user?.role === "chief_admin";

  if (!isChiefAdmin && view === "audit") redirect("/admin/monitoring");

  const activeView = view === "audit" && isChiefAdmin ? "audit" : "notifications";

  return (
    <div className="admin-monitoring-page">
      <header className="admin-monitoring-heading">
        <div>
          <p className="admin-page-eyebrow">Platform oversight</p>
          <h2>Monitoring</h2>
          <p>Review operational alerts and privileged administrative history.</p>
        </div>
        <span className="admin-monitoring-restricted">Restricted access</span>
      </header>
      <nav className="admin-monitoring-tabs" aria-label="Monitoring views">
        <Link
          href="/admin/monitoring?view=notifications"
          className="admin-monitoring-tab"
          aria-current={activeView === "notifications" ? "page" : undefined}
        >
          <BellRing aria-hidden="true" />
          <span>Notifications</span>
        </Link>
        {isChiefAdmin && (
          <Link
            href="/admin/monitoring?view=audit"
            className="admin-monitoring-tab"
            aria-current={activeView === "audit" ? "page" : undefined}
          >
            <History aria-hidden="true" />
            <span>Audit history</span>
          </Link>
        )}
      </nav>
      {activeView === "audit" ? <AdminAuditLogsPage /> : <AdminNotificationsPage />}
    </div>
  );
}
