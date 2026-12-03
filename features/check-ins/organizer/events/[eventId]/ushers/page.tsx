import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OrganizerUsherManagement from "./usher-management";

export default async function OrganizerEventUshersPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: event, error } = await supabase
    .from("events")
    .select("id, name")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    return <main className="page-shell"><p role="alert">Event details could not be loaded. Refresh and retry.</p></main>;
  }
  if (!event) notFound();

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Usher management</span>
      </header>
      <section className="organizer-layout">
        <Link className="back-link" href={`/organizer/events/${eventId}`}>
          <ArrowLeft aria-hidden="true" /> Event details
        </Link>
        <div className="organizer-heading">
          <div>
            <p className="eyebrow">Assigned event</p>
            <h1>Event Ushers</h1>
            <p className="intro">Invite Ushers to all of your events, including {event.name}.</p>
          </div>
        </div>
        <OrganizerUsherManagement eventId={eventId} />
      </section>
    </main>
  );
}
