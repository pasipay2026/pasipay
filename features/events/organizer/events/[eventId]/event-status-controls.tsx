"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function EventStatusControls({
  eventId,
  status,
}: {
  eventId: string;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function changeStatus(action: "activate" | "suspend") {
    if (action === "suspend" && !window.confirm("Suspend this event and stop new ticket sales?")) return;

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/organizer/events/${eventId}/${action}`, {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The event status could not be changed.");
        return;
      }

      setMessage(action === "activate" ? "Event activated." : "Event suspended. New ticket sales are stopped.");
      router.refresh();
    } catch {
      setError("The event service could not be reached. Check the event status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="event-status-controls">
      {status === "draft" ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => changeStatus("activate")}
            disabled={busy}
            className="event-status-action-button event-status-action-button--activate"
          >
            {busy ? "Activating…" : "Activate event"}
          </button>
          <span className="action-note">Activation requires verified KYC and an approved payout account.</span>
        </div>
      ) : status === "active" ? (
        <button
          type="button"
          onClick={() => changeStatus("suspend")}
          disabled={busy}
          className="event-status-action-button event-status-action-button--suspend"
        >
          {!busy && (
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
              <path d="M7 5.5v9m6-9v9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
          {busy ? "Suspending…" : "Suspend event"}
        </button>
      ) : (
        <span className="action-note">
          {status === "suspended"
            ? "This event is suspended and is not accepting new sales. Contact support for reactivation."
            : "This event is not accepting new sales."}
        </span>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-[#187A45]">{message}</p>}
    </div>
  );
}
