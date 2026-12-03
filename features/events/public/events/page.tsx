import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import PublicEventsList from "./public-events-list";

export default async function PublicEventsPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_events")
    .select("id, name, description, venue, starts_at")
    .order("starts_at", { ascending: true });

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
          <PublicEventsList events={data ?? []} />
        )}
      </section>
    </main>
  );
}
