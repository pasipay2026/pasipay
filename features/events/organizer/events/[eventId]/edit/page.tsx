import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OrganizerEventDraftEditor from "./edit-event-form";

type EventRow = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
  status: string;
  gateway_fee_bearer: "organizer" | "buyer";
};

type TicketTypeRow = {
  id: string;
  name: string;
  price_ugx: number;
  capacity: number;
};

export default async function EditOrganizerEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const supabase = await createClient();
  const { data: eventData, error: eventError } = await supabase
    .from("events")
    .select("id, name, description, venue, starts_at, status, gateway_fee_bearer")
    .eq("id", eventId)
    .maybeSingle();

  if (eventError) {
    return <p role="alert">The event could not be loaded. Refresh and try again.</p>;
  }
  if (!eventData) notFound();

  const event = eventData as EventRow;
  if (event.status !== "draft") {
    return (
      <section className="organizer-layout">
        <h1>This event can no longer be edited as a draft</h1>
        <p>Changes to events with sales are restricted to protect ticket history.</p>
      </section>
    );
  }

  const { data: ticketData, error: ticketError } = await supabase
    .from("ticket_types")
    .select("id, name, price_ugx, capacity")
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });

  if (ticketError) {
    return <p role="alert">Ticket types could not be loaded. Refresh and try again.</p>;
  }

  return (
    <OrganizerEventDraftEditor
      event={{
        ...event,
        tickets: (ticketData ?? []) as TicketTypeRow[],
      }}
    />
  );
}
