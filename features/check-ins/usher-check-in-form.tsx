"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { CalendarDays, Camera, ScanLine, ShieldCheck, TicketCheck } from "lucide-react";
import { useToastOnMessage } from "@/components/ui/toast-provider";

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
  const [scanning, setScanning] = useState(false);
  useToastOnMessage(error, "error");
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerControls = useRef<IScannerControls | null>(null);
  const scanInFlight = useRef(false);

  useEffect(() => () => scannerControls.current?.stop(), []);

  async function checkQrTicket(code: string) {
    if (scanInFlight.current) return;
    scanInFlight.current = true;
    scannerControls.current?.stop();
    setScanning(false);
    setSubmitting(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/v1/usher/check-ins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: eventId, ticket_code: code, method: "qr" }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(getErrorMessage(payload));
      if (!isRecord(payload) || !isRecord(payload.data) || typeof payload.data.result !== "string") {
        throw new Error("QR check-in returned an unexpected response.");
      }
      setResult({
        result: payload.data.result,
        ticket_type: typeof payload.data.ticket_type === "string" ? payload.data.ticket_type : undefined,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "QR check-in could not be completed.");
    } finally {
      setSubmitting(false);
      scanInFlight.current = false;
    }
  }

  async function startScanner() {
    setError("");
    setResult(null);
    if (!navigator.mediaDevices?.getUserMedia || !videoRef.current) {
      setError("Camera scanning requires a supported browser and a secure HTTPS connection.");
      return;
    }
    try {
      scannerControls.current?.stop();
      const reader = new BrowserMultiFormatReader();
      scannerControls.current = await reader.decodeFromVideoDevice(
        undefined,
        videoRef.current,
        (decoded, _error, controls) => {
          scannerControls.current = controls;
          if (decoded && !scanInFlight.current) void checkQrTicket(decoded.getText());
        },
      );
      setScanning(true);
    } catch {
      scannerControls.current?.stop();
      setScanning(false);
      setError("The camera could not be started. Check browser permission and camera availability.");
    }
  }

  function stopScanner() {
    scannerControls.current?.stop();
    scannerControls.current = null;
    setScanning(false);
  }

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
      title: result.security_code_matches === undefined ? "Ticket verified and checked in" : "Ticket valid - admit attendee",
      tone: "bg-[#EAF5EE] text-[#187A45]",
      detail: `${result.ticket_type ?? "Ticket"}${result.security_code_matches === undefined ? " · QR verified" : ` · Security code: ${result.security_code_matches ? "MATCH" : "NO MATCH"}`}`,
    }
    : result?.result === "event_not_started"
      ? {
        title: "Check-in opens on the event day",
        tone: "bg-[#FFF7E6] text-[#8A5A00]",
        detail: "Please ask the attendee to return on the event date. Their ticket has not been checked in.",
      }
    : result?.result === "already_used"
      ? {
        title: "Ticket already used",
        tone: "bg-[#FFF1F0] text-[#B42318]",
        detail: `${result.ticket_type ?? "Ticket"}${result.security_code_matches === undefined ? " · QR already scanned" : ` · Security code: ${result.security_code_matches ? "MATCH" : "NO MATCH"}`}`,
      }
      : result
        ? {
          title: result.result === "not_found" ? "Ticket not found or invalid" : "Ticket check requires attention",
          tone: "bg-[#F7F7F5] text-[#5A5A5A]",
          detail: result.security_code_matches === false ? "Security code: NO MATCH" : "No ticket was admitted.",
        }
        : null;

  return (
    <section className="usher-checkin-panel" aria-labelledby="check-ticket-heading">
      <header className="usher-checkin-heading">
        <div className="usher-checkin-title">
          <span className="usher-checkin-title-icon"><ScanLine aria-hidden="true" /></span>
          <div>
            <p className="usher-checkin-eyebrow">Gate check</p>
            <h2 id="check-ticket-heading">Check a ticket</h2>
            <p>Scan a ticket or verify its code before admitting an attendee.</p>
          </div>
        </div>
        <span className="usher-checkin-secure"><ShieldCheck aria-hidden="true" /> Secure validation</span>
      </header>
      {events.length === 0 ? (
        <div className="usher-checkin-empty" role="status">
          <CalendarDays aria-hidden="true" />
          <div>
            <p>No active assigned event</p>
            <span>Ticket checking is available after an Organizer assigns you to an active event.</span>
          </div>
        </div>
      ) : (
        <div className="usher-checkin-body">
          <label className="usher-checkin-event" htmlFor="check-event">
            <span><CalendarDays aria-hidden="true" /> Assigned event</span>
            <select id="check-event" value={eventId} onChange={(change) => setEventId(change.target.value)} required>
              {events.map((event) => <option value={event.id} key={event.id}>{event.name}</option>)}
            </select>
          </label>
          <div className="usher-checkin-methods">
            <section className="usher-checkin-scan">
              <div className="usher-checkin-method-heading">
                <span><Camera aria-hidden="true" /></span>
                <div>
                  <h3>Scan QR code</h3>
                  <p>A valid ticket is checked in immediately. Scan only for the selected event.</p>
                </div>
              </div>
              <video ref={videoRef} className={`usher-checkin-video ${scanning ? "is-visible" : ""}`} muted playsInline />
              <button
                type="button"
                className={`usher-checkin-scan-button${scanning ? " is-active" : ""}`}
                onClick={scanning ? stopScanner : startScanner}
                disabled={submitting || !eventId}
              >
                <Camera aria-hidden="true" />
                {scanning ? "Stop camera" : "Start QR scanner"}
              </button>
            </section>
            <form className="usher-checkin-manual" onSubmit={checkTicket}>
              <div className="usher-checkin-method-heading">
                <span><TicketCheck aria-hidden="true" /></span>
                <div>
                  <h3>Enter ticket details</h3>
                  <p>Check a ticket manually using its code and the attendee's security code.</p>
                </div>
              </div>
              <div className="usher-checkin-fields">
                <label className="usher-checkin-field" htmlFor="check-ticket-code">
                  Ticket code
                  <input id="check-ticket-code" className="is-ticket-code" value={ticketCode} onChange={(change) => setTicketCode(change.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" maxLength={128} required />
                </label>
                <label className="usher-checkin-field" htmlFor="check-security-code">
                  Attendee security code
                  <input id="check-security-code" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" minLength={6} maxLength={6} value={securityCode} onChange={(change) => setSecurityCode(change.target.value.replace(/\D/g, "").slice(0, 6))} required />
                </label>
              </div>
              <p className="usher-checkin-privacy">
                <ShieldCheck aria-hidden="true" />
                The attendee's raw security code is never shown or returned. Only a match result is available.
              </p>
              <button className="usher-checkin-submit" type="submit" disabled={submitting || !eventId}>
                {submitting ? "Checking ticket..." : "Check ticket"}
              </button>
            </form>
          </div>

          {resultPresentation && (
            <div className={`usher-checkin-result ${resultPresentation.tone}`} role="status" aria-live="polite">
              <p>{resultPresentation.title}</p>
              <span>{resultPresentation.detail}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
