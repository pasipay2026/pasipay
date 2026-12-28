"use client";

import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { getMinimumEventDate, isEventStartDateAllowed } from "@/features/events/event-date";
import { getApiErrorMessage } from "@/lib/api/client";

type PostponementRequest = {
  id: string;
  requested_starts_at: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPostponementRequest(value: unknown): value is PostponementRequest {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.requested_starts_at === "string"
    && typeof value.reason === "string"
    && (value.status === "pending" || value.status === "approved" || value.status === "rejected")
    && typeof value.created_at === "string"
    && (typeof value.reviewed_at === "string" || value.reviewed_at === null)
    && (typeof value.review_note === "string" || value.review_note === null);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

export default function EventPostponementControls({
  eventId,
  startsAt,
}: {
  eventId: string;
  startsAt: string;
}) {
  const [request, setRequest] = useState<PostponementRequest | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/organizer/events/${eventId}/postponement`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result: unknown = await response.json();
        if (!response.ok || !isRecord(result) || !isRecord(result.data)) {
          throw new Error(getApiErrorMessage(result, "Postponement status could not be loaded."));
        }
        const pending = result.data.request;
        if (pending !== null && !isPostponementRequest(pending)) {
          throw new Error("Postponement status could not be read.");
        }
        setRequest(pending);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Postponement status could not be loaded.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [eventId]);

  async function submit() {
    setError("");
    setNotice("");
    const requestedDate = new Date(`${date}T${time}:00+03:00`);
    if (!date || !time || !Number.isFinite(requestedDate.getTime())
      || !isEventStartDateAllowed(requestedDate.toISOString())
      || requestedDate.getTime() <= Date.parse(startsAt)) {
      setError("Choose a new event date later than the current date and from tomorrow onward.");
      return;
    }
    if (reason.trim().length < 10 || reason.trim().length > 1000) {
      setError("Explain why the event needs to be postponed (10–1,000 characters).");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/v1/organizer/events/${eventId}/postponement`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ starts_at: requestedDate.toISOString(), reason: reason.trim() }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(getApiErrorMessage(result, "The postponement request could not be submitted."));
        return;
      }
      const requestResult: PostponementRequest = {
        id: "",
        requested_starts_at: requestedDate.toISOString(),
        reason: reason.trim(),
        status: "pending",
        created_at: new Date().toISOString(),
        reviewed_at: null,
        review_note: null,
      };
      setRequest(requestResult);
      setReason("");
      setNotice("Request sent to Admin for review. The event date will change only if it is approved.");
    } catch {
      setError("The postponement service could not be reached. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="event-postponement-card">
      <div className="event-postponement-header">
        <div>
          <p className="eyebrow">Need to change the schedule?</p>
          <h2>Request event postponement</h2>
          <p className="event-postponement-copy">
            Admin must approve the new date. If approved, ticket holders will see an update in My Tickets.
          </p>
        </div>
        <span className="event-postponement-approval">
          <CalendarClock aria-hidden="true" />
          Admin approval required
        </span>
      </div>
      {loading ? (
        <LoadingSpinner label="Checking postponement request status" size="sm" />
      ) : request?.status === "pending" ? (
        <div className="event-postponement-status" role="status">
          <strong>Request pending review</strong>
          <span>Requested date: {formatDate(request.requested_starts_at)}</span>
        </div>
      ) : (
        <div className="event-postponement-form">
          {request?.status === "rejected" && (
            <p className="event-postponement-status is-rejected" role="status">
              Previous request was declined{request.review_note ? `: ${request.review_note}` : "."}
            </p>
          )}
          {request?.status === "approved" && (
            <p className="event-postponement-status is-approved" role="status">
              The latest postponement request was approved.
            </p>
          )}
          <div className="event-postponement-fields">
            <label className="field">
              <span>Requested date</span>
              <input type="date" min={getMinimumEventDate()} value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <label className="field">
              <span>Requested start time (Uganda time)</span>
              <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
            <label className="field field-wide">
              <span>Reason for postponement</span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="Tell Admin why this event needs a new date."
              />
            </label>
          </div>
          {error && <p className="event-postponement-error" role="alert">{error}</p>}
          {notice && <p className="event-postponement-notice" role="status">{notice}</p>}
          <button type="button" className="primary-button" onClick={() => void submit()} disabled={saving}>
            {saving ? "Submitting request..." : "Request postponement"}
          </button>
        </div>
      )}
      {error && !loading && request?.status === "pending" && <p className="event-postponement-error" role="alert">{error}</p>}
      {notice && request?.status === "pending" && <p className="event-postponement-notice" role="status">{notice}</p>}
    </section>
  );
}
