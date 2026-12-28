"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Check, X } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { getApiErrorMessage } from "@/lib/api/client";

type ReviewRequest = {
  id: string;
  previous_starts_at: string;
  requested_starts_at: string;
  reason: string;
  created_at: string;
  organizer_name: string;
  event: {
    id: string;
    name: string;
    venue: string;
    status: string;
    starts_at: string;
    ends_at: string | null;
  } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isReviewRequest(value: unknown): value is ReviewRequest {
  if (!isRecord(value) || typeof value.id !== "string"
    || typeof value.previous_starts_at !== "string"
    || typeof value.requested_starts_at !== "string"
    || typeof value.reason !== "string"
    || typeof value.created_at !== "string"
    || typeof value.organizer_name !== "string") return false;
  if (value.event === null) return true;
  return isRecord(value.event)
    && typeof value.event.id === "string"
    && typeof value.event.name === "string"
    && typeof value.event.venue === "string"
    && typeof value.event.status === "string"
    && typeof value.event.starts_at === "string"
    && (typeof value.event.ends_at === "string" || value.event.ends_at === null);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

export default function EventPostponementsPage({ compact = false }: { compact?: boolean }) {
  const [requests, setRequests] = useState<ReviewRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadRequests(signal?: AbortSignal) {
    const response = await fetch("/api/v1/admin/event-postponements", {
      cache: "no-store",
      signal,
    });
    const result: unknown = await response.json();
    if (!response.ok || !isRecord(result) || !Array.isArray(result.data)) {
      throw new Error(getApiErrorMessage(result, "Postponement requests could not be loaded."));
    }
    if (!result.data.every(isReviewRequest)) {
      throw new Error("Postponement request data could not be read.");
    }
    setRequests(result.data);
  }

  useEffect(() => {
    const controller = new AbortController();
    loadRequests(controller.signal)
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Postponement requests could not be loaded.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  async function review(request: ReviewRequest, decision: "approved" | "rejected") {
    if (decision === "approved"
      && !window.confirm(`Approve the new date for "${request.event?.name ?? "this event"}"?`)) return;
    setBusyId(request.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/admin/event-postponements/${request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, review_note: notes[request.id] ?? "" }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(getApiErrorMessage(result, "The postponement decision could not be recorded."));
        return;
      }
      setRequests((current) => current.filter((item) => item.id !== request.id));
      setNotice(decision === "approved"
        ? "Postponement approved. The event date was updated and ticket holders were notified in My Tickets."
        : "Postponement request rejected.");
    } catch {
      setError("The postponement review service could not be reached. Check your connection and retry.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className={compact ? "admin-notification-request-section" : "space-y-6"}>
      {!compact && (
        <header>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Event approvals</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight">Postponement requests</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">
            Approving a request updates the event schedule and places an in-app notice on ticket holders’ My Tickets pages.
          </p>
        </header>
      )}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && <p className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800" role="status">{notice}</p>}
      {loading ? (
        <LoadingSpinner label="Loading postponement requests" size="sm" />
      ) : requests.length === 0 ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-6">
          <CalendarClock className="h-6 w-6 text-[#C95712]" aria-hidden="true" />
          <h3 className="mt-3 font-extrabold">No pending postponement requests</h3>
          <p className="mt-1 text-sm text-[#5A5A5A]">New Organizer requests will appear here.</p>
        </section>
      ) : (
        <div className="space-y-4">
          {requests.map((request) => (
            <article key={request.id} className="rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold">{request.event?.name ?? "Event unavailable"}</h3>
                  <p className="mt-1 text-sm text-[#5A5A5A]">Organizer: {request.organizer_name}</p>
                </div>
                <span className="status-badge status-pending">Pending review</span>
              </div>
              <p className="mt-3 text-sm text-[#5A5A5A]">{request.event?.venue ?? "Venue unavailable"}</p>
              <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-[#F7F7F5] p-3">
                  <dt className="text-xs font-bold text-[#5A5A5A]">Current date</dt>
                  <dd className="mt-1 text-sm font-extrabold">{formatDate(request.previous_starts_at)}</dd>
                </div>
                <div className="rounded-lg bg-[#FFF5EC] p-3">
                  <dt className="text-xs font-bold text-[#5A5A5A]">Requested date</dt>
                  <dd className="mt-1 text-sm font-extrabold">{formatDate(request.requested_starts_at)}</dd>
                </div>
              </dl>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{request.reason}</p>
              <label className="mt-4 block space-y-1 text-sm font-bold">
                Review note (optional)
                <textarea
                  value={notes[request.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                  maxLength={1000}
                  rows={2}
                  className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void review(request, "approved")}
                  disabled={busyId === request.id || !request.event}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#187A45] px-4 text-sm font-bold text-white disabled:opacity-60"
                >
                  <Check aria-hidden="true" className="h-4 w-4" />
                  {busyId === request.id ? "Saving..." : "Approve new date"}
                </button>
                <button
                  type="button"
                  onClick={() => void review(request, "rejected")}
                  disabled={busyId === request.id}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#E4E4E1] px-4 text-sm font-bold text-[#5A5A5A] disabled:opacity-60"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                  Reject
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
