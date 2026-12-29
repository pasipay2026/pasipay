"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getApiErrorMessage } from "@/lib/api/client";
import { useToastOnMessage } from "@/components/ui/toast-provider";

export default function EventDeleteButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useToastOnMessage(error, "error");

  async function removeEvent() {
    if (!window.confirm("Delete this event? This cannot be undone.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/organizer/events/${eventId}`, { method: "DELETE" });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(getApiErrorMessage(result, "The event could not be deleted."));
        return;
      }
      router.replace("/organizer/events");
      router.refresh();
    } catch {
      setError("The event could not be deleted. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="event-delete-control">
      <button type="button" className="event-delete-button" onClick={() => void removeEvent()} disabled={busy}>
        {!busy && (
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
            <path d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .7 9h7.6l.7-9M8.5 8.5v4m3-4v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {busy ? "Deleting…" : "Delete event"}
      </button>
    </div>
  );
}
