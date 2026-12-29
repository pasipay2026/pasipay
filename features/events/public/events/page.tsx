import { Suspense } from "react";
import { CalendarDays, ShieldCheck, TicketCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OfflinePublicCache from "@/components/pwa/offline-public-cache";
import PaginationControls from "@/components/ui/pagination-controls";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import OfflineEventsNotice from "@/components/pwa/offline-events-notice";
import PublicEventsList from "./public-events-list";

const PAGE_SIZE = 24;
const MAX_OFFSET = 10_000;

async function PublicEventsContent({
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
  const { data, error, count } = await supabase
    .from("public_events")
    .select("id, name, description, venue, starts_at, category, banner_image_url, additional_image_urls", { count: "exact" })
    .order("starts_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + PAGE_SIZE - 1);
  if ((count ?? 0) > 0 && offset >= (count ?? 0)) {
    redirect(`/events?page=${Math.ceil((count ?? 0) / PAGE_SIZE)}`);
  }

  return (
    <main className="page-shell">
      <OfflinePublicCache
        snapshot={{ type: "events", page, value: data ?? [] }}
      />
      <section className="public-layout">
        <header className="public-events-hero">
          <div className="public-events-hero-copy">
            <h1>Find your next great experience.</h1>
            <p>Browse upcoming events, choose your tickets, and keep everything ready for the big day.</p>
            <div className="public-events-hero-points">
              <span><ShieldCheck aria-hidden="true" /> Secure checkout</span>
              <span><TicketCheck aria-hidden="true" /> QR tickets</span>
            </div>
          </div>
          <div className="public-events-hero-art" aria-hidden="true">
            <div className="public-events-hero-art-card">
              <span><CalendarDays /></span>
              <small>MAKE A PLAN</small>
              <strong>See you<br />out there.</strong>
            </div>
          </div>
        </header>
        <OfflineEventsNotice />
        {error ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Events could not be loaded</h2>
            <p>Refresh the page to try again.</p>
          </div>
        ) : (
          <>
            <PublicEventsList events={data ?? []} />
            {(count ?? 0) > PAGE_SIZE && (
              <PaginationControls
                href="/events"
                page={page}
                hasNextPage={offset + PAGE_SIZE < (count ?? 0)}
              />
            )}
          </>
        )}
      </section>
    </main>
  );
}

export default function PublicEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="page-shell loading-stage" aria-busy="true">
          <LoadingSpinner label="Loading active events" size="lg" />
        </main>
      }
    >
      <PublicEventsContent searchParams={searchParams} />
    </Suspense>
  );
}
