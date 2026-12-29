"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getMinimumEventDate } from "@/features/events/event-date";
import { getApiErrorMessage } from "@/lib/api/client";
import { useToastOnMessage } from "@/components/ui/toast-provider";

type TicketType = {
  id: string;
  name: string;
  price_ugx: number;
  capacity: number;
};

type EventData = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
  status: string;
  gateway_fee_bearer: "organizer" | "buyer";
  tickets: TicketType[];
};

type EditableTicket = {
  id: string;
  name: string;
  price: string;
  capacity: string;
};

function ugandaDateTime(timestamp: string) {
  const date = new Date(timestamp);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";

  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const timePart = (type: string) => timeParts.find((value) => value.type === type)?.value ?? "";

  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${timePart("hour")}:${timePart("minute")}`,
  };
}

export default function OrganizerEventDraftEditor({ event }: { event: EventData }) {
  const router = useRouter();
  const initialDateTime = ugandaDateTime(event.starts_at);
  const [name, setName] = useState(event.name);
  const [description, setDescription] = useState(event.description ?? "");
  const [venue, setVenue] = useState(event.venue);
  const [date, setDate] = useState(initialDateTime.date);
  const [time, setTime] = useState(initialDateTime.time);
  const [gatewayFeeBearer, setGatewayFeeBearer] = useState(event.gateway_fee_bearer);
  const [tickets, setTickets] = useState<EditableTicket[]>(
    event.tickets.map((ticket) => ({
      id: ticket.id,
      name: ticket.name,
      price: String(ticket.price_ugx),
      capacity: String(ticket.capacity),
    })),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useToastOnMessage(error, "error");

  function updateTicket(id: string, field: "name" | "price" | "capacity", value: string) {
    setTickets((current) =>
      current.map((ticket) => ticket.id === id ? { ...ticket, [field]: value } : ticket),
    );
  }

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setError("");

    if (!name.trim() || !venue.trim() || !date || !time || tickets.length === 0) {
      setError("Complete the event details and at least one ticket type.");
      return;
    }

    if (date !== initialDateTime.date && date < getMinimumEventDate()) {
      setError("A changed event date must be tomorrow or later.");
      return;
    }

    if (tickets.some((ticket) =>
      !ticket.name.trim()
      || !/^\d+$/.test(ticket.price)
      || !/^\d+$/.test(ticket.capacity)
      || Number(ticket.price) < 0
      || Number(ticket.capacity) < 1
    )) {
      setError("Enter a ticket name, whole-number price, and capacity of at least one.");
      return;
    }

    const names = tickets.map((ticket) => ticket.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      setError("Ticket type names must be unique within the event.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/v1/organizer/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          venue: venue.trim(),
          starts_at: new Date(`${date}T${time}:00+03:00`).toISOString(),
          gateway_fee_bearer: gatewayFeeBearer,
          ticket_types: tickets.map((ticket) => ({
            name: ticket.name.trim(),
            price_ugx: Number(ticket.price),
            capacity: Number(ticket.capacity),
          })),
        }),
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        setError(getApiErrorMessage(result, "The draft could not be updated. Check the details and try again."));
        return;
      }

      router.replace(`/organizer/events/${event.id}`);
      router.refresh();
    } catch {
      setError("The draft could not be updated. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="organizer-layout">
      <div className="organizer-heading">
        <div>
          <p className="eyebrow">Edit draft</p>
          <h1>{event.name}</h1>
          <p className="intro">Draft changes are saved together to your PasiPay account.</p>
        </div>
        <Link className="secondary-button" href={`/organizer/events/${event.id}`}>Cancel</Link>
      </div>

      <form className="space-y-5" onSubmit={submit}>
        <section className="form-card">
          <div className="field-grid">
            <label className="field field-wide">
              <span>Event name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} required />
            </label>
            <label className="field">
              <span>Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="field">
              <span>Start time (Uganda time)</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
            <label className="field field-wide">
              <span>Venue</span>
              <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={240} required />
            </label>
            <label className="field field-wide">
              <span>Description</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
            </label>
            <fieldset className="field field-wide">
              <legend>Who pays the gateway processing fee?</legend>
              <label className="flex items-start gap-3">
                <input
                  type="radio"
                  name="gateway-fee-bearer"
                  value="organizer"
                  checked={gatewayFeeBearer === "organizer"}
                  onChange={() => setGatewayFeeBearer("organizer")}
                />
                <span>Organizer absorbs the fee</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="radio"
                  name="gateway-fee-bearer"
                  value="buyer"
                  checked={gatewayFeeBearer === "buyer"}
                  onChange={() => setGatewayFeeBearer("buyer")}
                />
                <span>Buyer pays the fee on top of the ticket price</span>
              </label>
              <small className="field-help">
                If the buyer pays, Pesapal's 3.5% processing fee is grossed up so it is 3.5% of the final checkout amount.
              </small>
            </fieldset>
          </div>
        </section>

        <section className="form-card">
          <h2 className="mb-4 text-lg font-extrabold">Ticket types</h2>
          <div className="space-y-4">
            {tickets.map((ticket, index) => (
              <div className="grid gap-3 md:grid-cols-3" key={ticket.id}>
                <label className="field">
                  <span>Ticket {index + 1} name</span>
                  <input value={ticket.name} maxLength={120} onChange={(e) => updateTicket(ticket.id, "name", e.target.value)} required />
                </label>
                <label className="field">
                  <span>Price (UGX)</span>
                  <input type="number" min="0" step="1" value={ticket.price} onChange={(e) => updateTicket(ticket.id, "price", e.target.value)} required />
                </label>
                <label className="field">
                  <span>Capacity</span>
                  <input type="number" min="1" step="1" value={ticket.capacity} onChange={(e) => updateTicket(ticket.id, "capacity", e.target.value)} required />
                </label>
              </div>
            ))}
          </div>
        </section>

        <button type="submit" className="primary-button" disabled={saving}>
          {saving ? "Saving changes..." : "Save draft changes"}
        </button>
      </form>
    </section>
  );
}
