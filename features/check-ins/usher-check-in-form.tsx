"use client";

import { useState, type FormEvent } from "react";

type AssignedEvent = { id: string; name: string };
type Result = {
  result: string;
  ticket_type?: string;
  security_code_matches?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getErrorMessage(payload: unknown) {
  return isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
    ? payload.error.message
    : "Ticket check could not be completed. Retry without marking the ticket as used.";
}

export default function UsherCheckInForm({ events }: { events: AssignedEvent[] }) {
  const [eventId, setEventId] = useState(events[0]?.id ?? "");
  const [ticketCode, setTicketCode] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function checkTicket(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    setSubmitting(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch("/api/v1/usher/check-ins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          ticket_code: ticketCode.trim().toUpperCase(),
          security_code: securityCode,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(payload));
      if (!isRecord(payload) || !isRecord(payload.data) || typeof payload.data.result !== "string") {
        throw new Error("Ticket check returned an unexpected response. Retry or contact support.");
      }
      setResult({
        result: payload.data.result,
        ticket_type: typeof payload.data.ticket_type === "string" ? payload.data.ticket_type : undefined,
        security_code_matches: typeof payload.data.security_code_matches === "boolean"
          ? payload.data.security_code_matches
          : undefined,
      });
      setTicketCode("");
      setSecurityCode("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ticket check could not be completed.");
    } finally {
      setSubmitting(false);
    }
  }

  const resultPresentation = result?.result === "valid"
    ? {
      title: "Ticket valid - admit attendee",
      tone: "bg-[#EAF5EE] text-[#187A45]",
      detail: `${result.ticket_type ?? "Ticket"} · Security code: ${result.security_code_matches ? "MATCH" : "NO MATCH"}`,
    }
    : result?.result === "already_used"
      ? {
        title: "Ticket already used",
        tone: "bg-[#FFF1F0] text-[#B42318]",
        detail: `${result.ticket_type ?? "Ticket"} · Security code: ${result.security_code_matches ? "MATCH" : "NO MATCH"}`,
      }
      : result
        ? {
          title: result.result === "not_found" ? "Ticket not found or invalid" : "Ticket check requires attention",
          tone: "bg-[#F7F7F5] text-[#5A5A5A]",
          detail: result.security_code_matches === false ? "Security code: NO MATCH" : "No ticket was admitted.",
        }
        : null;

  return (
    <section className="rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6" aria-labelledby="check-ticket-heading">
      <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Gate check</p>
      <h2 id="check-ticket-heading" className="mt-2 text-xl font-extrabold">Check a ticket</h2>
      {events.length === 0 ? (
        <div className="mt-4 rounded-lg bg-[#F7F7F5] p-4" role="status">
          <p className="font-bold">No active assigned event</p>
          <p className="mt-1 text-sm text-[#5A5A5A]">Ticket checking is available after an Organizer assigns you to an active event.</p>
        </div>
      ) : (
        <form className="mt-4 space-y-4" onSubmit={checkTicket}>
          <label className="block text-sm font-bold" htmlFor="check-event">
            Assigned event
            <select id="check-event" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-normal" value={eventId} onChange={(change) => setEventId(change.target.value)} required>
              {events.map((event) => <option value={event.id} key={event.id}>{event.name}</option>)}
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold" htmlFor="check-ticket-code">
              Ticket code
              <input id="check-ticket-code" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-mono font-normal uppercase" value={ticketCode} onChange={(change) => setTicketCode(change.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" maxLength={128} required />
            </label>
            <label className="block text-sm font-bold" htmlFor="check-security-code">
              Attendee security code
              <input id="check-security-code" className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-normal tracking-[0.25em]" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" minLength={6} maxLength={6} value={securityCode} onChange={(change) => setSecurityCode(change.target.value.replace(/\D/g, "").slice(0, 6))} required />
            </label>
          </div>
          <p className="text-xs leading-5 text-[#5A5A5A]">The attendee's raw security code is never shown or returned. Only match/no-match is available.</p>
          {error && <p className="text-sm text-[#B42318]" role="alert">{error}</p>}
          {resultPresentation && (
            <div className={`rounded-lg p-4 ${resultPresentation.tone}`} role="status" aria-live="polite">
              <p className="font-extrabold">{resultPresentation.title}</p>
              <p className="mt-1 text-sm">{resultPresentation.detail}</p>
            </div>
          )}
          <button className="rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60" type="submit" disabled={submitting || !eventId}>
            {submitting ? "Checking ticket..." : "Check ticket"}
          </button>
        </form>
      )}
    </section>
  );
}
