"use client";

import { Copy, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

type Assignment = {
  id: string;
  usher_id: string;
  full_name: string;
  status: "pending" | "active" | "revoked";
  account_status: string;
  created_at: string;
  event_ids: string[];
};

type ActiveEvent = {
  id: string;
  name: string;
  starts_at: string;
};

type AccessStatus = "active" | "revoked";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isAssignment(value: unknown): value is Assignment {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.usher_id === "string"
    && typeof value.full_name === "string"
    && (value.status === "pending" || value.status === "active" || value.status === "revoked")
    && typeof value.account_status === "string"
    && typeof value.created_at === "string"
    && Array.isArray(value.event_ids)
    && value.event_ids.every((id) => typeof id === "string");
}

function isActiveEvent(value: unknown): value is ActiveEvent {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && typeof value.starts_at === "string";
}

function errorMessage(payload: unknown, fallback: string) {
  return isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
    ? payload.error.message
    : fallback;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

export default function OrganizerUsherManagement() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [activeEvents, setActiveEvents] = useState<ActiveEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [organizerCode, setOrganizerCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadAssignments(signal?: AbortSignal) {
    const response = await fetch("/api/v1/organizer/ushers", {
      cache: "no-store",
      signal,
    });
    const payload: unknown = await response.json();
    if (!response.ok || !isRecord(payload) || !isRecord(payload.data)
      || typeof payload.data.organizer_code !== "string"
      || !Array.isArray(payload.data.assignments)
      || !Array.isArray(payload.data.active_events)) {
      throw new Error(errorMessage(payload, "Usher assignments could not be loaded."));
    }
    const activeEvents = payload.data.active_events.filter(isActiveEvent);
    const activeEventIds = new Set(activeEvents.map((event) => event.id));
    setOrganizerCode(payload.data.organizer_code);
    setAssignments(payload.data.assignments.filter(isAssignment).map((assignment) => ({
      ...assignment,
      event_ids: assignment.event_ids.filter((eventId) => activeEventIds.has(eventId)),
    })));
    setActiveEvents(activeEvents);
  }

  useEffect(() => {
    const controller = new AbortController();
    loadAssignments(controller.signal)
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Usher assignments could not be loaded.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  async function updateAssignment(assignmentId: string, status: AccessStatus, eventIds: string[]) {
    setUpdatingId(assignmentId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/organizer/ushers/${assignmentId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, event_ids: eventIds }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(payload, "Usher access could not be updated."));
      setAssignments((current) => current.map((assignment) =>
        assignment.id === assignmentId
          ? { ...assignment, status, event_ids: status === "active" ? eventIds : [] }
          : assignment
      ));
      setNotice(status === "active"
        ? "Usher access was saved for the selected active events."
        : "Usher access has been deactivated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Usher access could not be updated.");
    } finally {
      setUpdatingId(null);
    }
  }

  async function copyOrganizerCode() {
    try {
      await navigator.clipboard.writeText(organizerCode);
      setNotice("Organizer ID copied. Ushers need your approval and event assignments before they can check in.");
    } catch {
      setError("The Organizer ID could not be copied. Select and copy it manually.");
    }
  }

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-[#F2B8B5] bg-[#FFF1F0] p-3 text-sm text-[#B42318]" role="alert">{error}</p>}
      {notice && <p className="rounded-lg bg-[#EAF5EE] p-3 text-sm text-[#187A45]" role="status">{notice}</p>}

      <section className="details-card">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-[#C95712]" aria-hidden="true" />
          <div>
            <h2 className="font-extrabold">Your Organizer ID</h2>
            <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
              Share this ID with Ushers. Their signup creates a pending request; select one or more active events when approving. Access does not extend to other or future events.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input aria-label="Organizer ID" className="min-w-0 flex-1 rounded-md border border-[#E4E4E1] bg-white px-3 py-2 text-sm font-bold" readOnly value={organizerCode} />
          <button type="button" className="secondary-button" onClick={() => void copyOrganizerCode()} disabled={!organizerCode}>
            <Copy aria-hidden="true" /> Copy ID
          </button>
        </div>
      </section>

      <section className="details-card organizer-table-card">
        <h2>Usher access requests</h2>
        {loading ? (
          <LoadingSpinner className="mt-3" label="Loading Usher requests" size="sm" />
        ) : assignments.length === 0 ? (
          <div className="empty-state" role="status">
            <h3>No Usher requests yet</h3>
            <p>Share your Organizer ID with the Ushers you want to assign.</p>
          </div>
        ) : (
          <div className="usher-list">
            {assignments.map((assignment) => (
              <article className="usher-request-card" key={assignment.id}>
                <header className="usher-request-header">
                  <span className="usher-request-avatar" aria-hidden="true">
                    {assignment.full_name.trim().charAt(0).toUpperCase() || "U"}
                  </span>
                  <div className="usher-request-identity">
                    <h3>{assignment.full_name}</h3>
                    <p>
                      {assignment.account_status === "active" ? "Active account" : `Account ${assignment.account_status}`}
                      <span aria-hidden="true"> · </span>
                      Requested {formatDate(assignment.created_at)}
                    </p>
                  </div>
                  <span className={`status-badge status-${assignment.status}`}>
                    {assignment.status === "active" ? "Approved" : assignment.status === "pending" ? "Pending" : "Inactive"}
                  </span>
                </header>
                <fieldset className="usher-event-selection">
                  <legend>Event access</legend>
                  <p className="usher-event-selection-help">
                    Select the active events this Usher should be able to check in.
                  </p>
                  {activeEvents.length === 0 ? (
                    <p className="usher-no-active-events">There are no active events available to assign.</p>
                  ) : (
                    <div className="usher-event-options">
                      {activeEvents.map((event) => (
                        <label
                          className={`usher-event-option${assignment.event_ids.includes(event.id) ? " is-selected" : ""}`}
                          key={event.id}
                        >
                          <input
                            type="checkbox"
                            checked={assignment.event_ids.includes(event.id)}
                            onChange={(change) => setAssignments((current) => current.map((item) =>
                              item.id === assignment.id
                                ? {
                                    ...item,
                                    event_ids: change.target.checked
                                      ? [...new Set([...item.event_ids, event.id])]
                                      : item.event_ids.filter((id) => id !== event.id),
                                  }
                                : item
                            ))}
                            disabled={updatingId === assignment.id || assignment.account_status !== "active"}
                          />
                          <span className="usher-event-option-copy">
                            <strong>{event.name}</strong>
                            <small>{formatDate(event.starts_at)}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>
                <footer className="usher-request-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => void updateAssignment(assignment.id, "active", assignment.event_ids)}
                    disabled={
                      updatingId === assignment.id
                      || assignment.account_status !== "active"
                      || activeEvents.length === 0
                      || assignment.event_ids.length === 0
                    }
                  >
                    {updatingId === assignment.id
                      ? "Saving..."
                      : assignment.status === "pending"
                        ? "Approve and assign"
                        : assignment.status === "active"
                          ? "Save event access"
                          : "Reactivate access"}
                  </button>
                  {assignment.status !== "revoked" && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void updateAssignment(assignment.id, "revoked", [])}
                      disabled={updatingId === assignment.id}
                    >
                      {updatingId === assignment.id ? "Saving..." : assignment.status === "pending" ? "Decline request" : "Deactivate"}
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
