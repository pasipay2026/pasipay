import { createClient } from "@/lib/supabase/server";

export default async function AdminTicketsPage() {
  const supabase = await createClient();
  const { data: tickets, error } = await supabase
    .from("tickets")
    .select("id, event_id, ticket_type_id, status, used_at")
    .order("created_at", { ascending: false })
    .limit(100);

  const eventIds = [...new Set((tickets ?? []).map((ticket) => ticket.event_id))];
  const typeIds = [...new Set((tickets ?? []).map((ticket) => ticket.ticket_type_id))];
  const [eventsResult, typesResult] = await Promise.all([
    eventIds.length
      ? supabase.from("events").select("id, name").in("id", eventIds)
      : Promise.resolve({ data: [], error: null }),
    typeIds.length
      ? supabase.from("ticket_types").select("id, name").in("id", typeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const eventsById = new Map((eventsResult.data ?? []).map((event) => [event.id, event.name]));
  const typesById = new Map((typesResult.data ?? []).map((ticketType) => [ticketType.id, ticketType.name]));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Data-minimized records</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Tickets</h2>
        <p className="mt-2 text-sm text-[#5A5A5A]">Ticket status is read-only. Ticket codes and buyer identities are not exposed.</p>
      </header>
      {error || eventsResult.error || typesResult.error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Ticket records could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (tickets ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No tickets</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">No ticket records are available.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-[#5A5A5A]">Showing up to 100 most recent records.</p>
          <div className="grid gap-3">
            {(tickets ?? []).map((ticket) => (
              <article key={ticket.id} className="rounded-xl border border-[#E4E4E1] bg-white p-5">
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <p className="font-extrabold">{eventsById.get(ticket.event_id) ?? "Event unavailable"}</p>
                    <p className="mt-1 text-sm text-[#5A5A5A]">
                      {typesById.get(ticket.ticket_type_id) ?? "Ticket type unavailable"} · Record {ticket.id.slice(0, 8)}
                    </p>
                  </div>
                  <span className="h-fit rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{ticket.status}</span>
                </div>
                {ticket.used_at && <p className="mt-3 text-xs text-[#5A5A5A]">Checked in {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(ticket.used_at))}</p>}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
