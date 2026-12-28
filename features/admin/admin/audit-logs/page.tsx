import { createClient } from "@/lib/supabase/server";
import { History, ShieldCheck } from "lucide-react";

export default async function AdminAuditLogsPage() {
  const supabase = await createClient();
  const { data: logs, error } = await supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity_type, entity_id, created_at, request_id")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="admin-audit-page">
      <header className="admin-monitoring-section-heading">
        <div>
          <p>Restricted history</p>
          <h3>Audit and escalation logs</h3>
          <span>Append-only administrative history. Sensitive metadata is not shown.</span>
        </div>
      </header>
      {error ? (
        <section className="admin-monitoring-empty is-error" role="alert">
          <h3>Audit history could not be loaded</h3>
          <p>Refresh the page to retry.</p>
        </section>
      ) : (logs ?? []).length === 0 ? (
        <div className="admin-monitoring-empty">
          <span><History aria-hidden="true" /></span>
          <h3>No audit records</h3>
          <p>No administrative actions have been recorded.</p>
        </div>
      ) : (
        <div className="admin-audit-list">
          {(logs ?? []).map((log) => (
            <article key={log.id} className="admin-audit-record">
              <span className="admin-audit-record-icon"><ShieldCheck aria-hidden="true" /></span>
              <div className="admin-audit-record-main">
                <div>
                  <p>{log.action.replaceAll("_", " ")}</p>
                  <time dateTime={log.created_at}>
                  {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(log.created_at))}
                  </time>
                </div>
                <p className="admin-audit-record-meta">
                  {log.entity_type} · record {log.entity_id.slice(0, 8)} · actor {log.actor_id?.slice(0, 8) ?? "system"}
                </p>
                {log.request_id && <p className="admin-audit-request">Request {log.request_id.slice(0, 8)}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
