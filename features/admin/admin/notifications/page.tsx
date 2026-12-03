import { createClient } from "@/lib/supabase/server";

export default async function AdminNotificationsPage() {
  const supabase = await createClient();
  const { data: items, error } = await supabase
    .from("system_notifications")
    .select("id, severity, category, event_id, message, status, created_at, resolved_at")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Operational alerts</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Notifications</h2>
        <p className="mt-2 text-sm text-[#5A5A5A]">Current platform notifications from Supabase. Disputes cannot be resolved from this view.</p>
      </header>
      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Notifications could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (items ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No notifications</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">There are no platform notifications.</p>
        </div>
      ) : (
        <div className="divide-y divide-[#E4E4E1] overflow-hidden rounded-xl border border-[#E4E4E1] bg-white">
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
      )}
    </div>
  );
}
