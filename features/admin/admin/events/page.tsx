import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PaginationControls from "@/components/ui/pagination-controls";

const PAGE_SIZE = 50;
const MAX_OFFSET = 10_000;

export default async function AdminEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page: pageParam } = await searchParams;
  const requestedPage = Number(pageParam);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(requestedPage, Math.floor(MAX_OFFSET / PAGE_SIZE) + 1)
    : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const supabase = await createClient();
  const { data: events, error, count } = await supabase
    .from("events")
    .select("id, organizer_id, name, starts_at, venue, status", { count: "exact" })
    .order("starts_at", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + PAGE_SIZE - 1);
  if ((count ?? 0) > 0 && offset >= (count ?? 0)) {
    redirect(`/admin/events?page=${Math.ceil((count ?? 0) / PAGE_SIZE)}`);
  }

  const organizerIds = [...new Set((events ?? []).map((event) => event.organizer_id))];
  const payoutResult = organizerIds.length
    ? await supabase
      .from("organizer_payout_accounts")
      .select("organizer_id, legal_name")
      .in("organizer_id", organizerIds)
    : { data: [], error: null };
  const sellers = new Map((payoutResult.data ?? []).map((account) => [account.organizer_id, account.legal_name]));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Read-only event view</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Events</h2>
      </header>
      {error || payoutResult.error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h3 className="font-extrabold">Events could not be loaded</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (events ?? []).length === 0 ? (
        <div className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <h3 className="font-extrabold">No events</h3>
          <p className="mt-2 text-sm text-[#5A5A5A]">There are no event records in the platform yet.</p>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {(events ?? []).map((event) => (
              <Link
                key={event.id}
                href={`/admin/events/${event.id}`}
                className="block rounded-xl border border-[#E4E4E1] bg-white p-5 hover:border-[#C95712]"
              >
                <div className="flex flex-wrap justify-between gap-4">
                  <div>
                    <h3 className="font-extrabold">{event.name}</h3>
                    <p className="mt-1 text-sm text-[#5A5A5A]">Seller: {sellers.get(event.organizer_id) ?? "Not provided"}</p>
                    <p className="mt-1 text-xs text-[#5A5A5A]">
                      {new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeZone: "Africa/Kampala" }).format(new Date(event.starts_at))}
                      {" · "}{event.venue}
                    </p>
                  </div>
                  <span className="h-fit rounded-full bg-[#F7F7F5] px-3 py-1 text-xs font-bold capitalize">{event.status}</span>
                </div>
                <span className="mt-4 inline-block text-sm font-bold text-[#C95712]">View event details</span>
              </Link>
            ))}
          </div>
          {(count ?? 0) > PAGE_SIZE && (
            <PaginationControls
              href="/admin/events"
              page={page}
              hasNextPage={offset + PAGE_SIZE < (count ?? 0)}
            />
          )}
        </>
      )}
    </div>
  );
}
