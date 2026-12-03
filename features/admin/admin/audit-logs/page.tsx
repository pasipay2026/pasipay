import { createClient } from "@/lib/supabase/server";

export default async function AdminAuditLogsPage() {
  const supabase = await createClient();
  const { data: logs, error } = await supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity_type, entity_id, created_at, request_id")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Restricted history</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Audit and escalation logs</h2>
        <p className="mt-2 text-sm text-[#5A5A5A]">Append-only administrative history. Sensitive metadata is not shown.</p>
      </header>
      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Audit history could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (logs ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No audit records</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">No administrative actions have been recorded.</p>
        </div>
      ) : (
        <div className="divide-y divide-[#E4E4E1] overflow-hidden rounded-xl border border-[#E4E4E1] bg-white">
          {(logs ?? []).map((log) => (
            <article key={log.id} className="p-5">
              <div className="flex flex-wrap justify-between gap-3">
                <p className="font-extrabold">{log.action}</p>
                <time className="text-xs text-[#5A5A5A]" dateTime={log.created_at}>
                  {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(log.created_at))}
                </time>
              </div>
              <p className="mt-1 text-sm text-[#5A5A5A]">
                {log.entity_type} · record {log.entity_id.slice(0, 8)} · actor {log.actor_id?.slice(0, 8) ?? "system"}
              </p>
              {log.request_id && <p className="mt-1 text-xs text-[#5A5A5A]">Request {log.request_id.slice(0, 8)}</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
