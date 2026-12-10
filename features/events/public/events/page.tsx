import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PaginationControls from "@/components/ui/pagination-controls";
import PublicEventsList from "./public-events-list";

const PAGE_SIZE = 24;
const MAX_OFFSET = 10_000;

export default async function PublicEventsPage({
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
    .select("id, name, description, venue, starts_at", { count: "exact" })
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + PAGE_SIZE - 1);
  if ((count ?? 0) > 0 && offset >= (count ?? 0)) {
    redirect(`/events?page=${Math.ceil((count ?? 0) / PAGE_SIZE)}`);
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Find events</span>
      </header>
      <section className="public-layout">
        <Link className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Home</Link>
        <div className="public-heading">
          <p className="eyebrow">Upcoming events</p>
          <h1>Explore events</h1>
          <p className="intro">Browse active events and choose tickets as a guest.</p>
        </div>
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
