import { createClient } from "@/lib/supabase/server";
import { AlertTriangle, BellRing, CalendarClock } from "lucide-react";
import EventPostponementsPage from "@/features/admin/admin/event-postponements/page";

export default async function AdminNotificationsPage() {
  const supabase = await createClient();
  const { data: items, error } = await supabase
    .from("system_notifications")
    .select("id, severity, category, event_id, message, status, created_at, resolved_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const openCount = (items ?? []).filter((item) => item.status === "open").length;
  const criticalCount = (items ?? []).filter((item) => item.severity === "critical").length;

  return (
    <div className="admin-notifications-page">
      <header className="admin-monitoring-section-heading">
        <div>
          <p>Operational alerts</p>
          <h3>Notifications</h3>
          <span>Platform notifications from Supabase. Disputes cannot be resolved from this view.</span>
        </div>
      </header>
      <section className="admin-monitoring-metrics" aria-label="Notification summary">
        <article>
          <span><BellRing aria-hidden="true" /></span>
          <div><p>Open alerts</p><strong>{openCount}</strong></div>
        </article>
        <article>
          <span className="is-red"><AlertTriangle aria-hidden="true" /></span>
          <div><p>Critical</p><strong>{criticalCount}</strong></div>
        </article>
        <article>
          <span><CalendarClock aria-hidden="true" /></span>
          <div><p>Postponements</p><strong>Review below</strong></div>
        </article>
      </section>
      <section className="admin-notification-request-panel" aria-labelledby="event-request-notifications">
        <div className="admin-notification-request-heading">
          <div>
            <p>Event approval</p>
            <h3 id="event-request-notifications">Postponement requests</h3>
          </div>
        </div>
        <EventPostponementsPage compact />
      </section>
      {error ? (
        <section className="admin-monitoring-empty is-error" role="alert">
          <h3>Notifications could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : (items ?? []).length === 0 ? (
        <div className="admin-monitoring-empty">
          <span><BellRing aria-hidden="true" /></span>
          <h3>No notifications</h3>
          <p>There are no platform notifications.</p>
        </div>
      ) : (
        <section className="admin-platform-notifications" aria-label="Platform notifications">
          <div className="divide-y divide-[#E4E4E1]">
          {(items ?? []).map((item) => (
            <article key={item.id} className="p-5">
              <div className="flex flex-wrap justify-between gap-3">
                <h3 className="font-extrabold">{item.category} · {item.severity}</h3>
                <time className="text-xs text-[#5A5A5A]" dateTime={item.created_at}>
                  {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(item.created_at))}
                </time>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">{item.message}</p>
              <p className="mt-3 text-xs font-bold uppercase text-[#E87524]">Status: {item.status}</p>
              {item.resolved_at && <p className="mt-1 text-xs text-[#5A5A5A]">Resolved {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(item.resolved_at))}</p>}
            </article>
          ))}
          </div>
        </section>
      )}
    </div>
  );
}
