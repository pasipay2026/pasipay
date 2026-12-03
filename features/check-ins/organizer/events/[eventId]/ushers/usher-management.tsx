"use client";

import { Copy, UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

type Assignment = {
  id: string;
  usher_id: string;
  full_name: string;
  status: "active" | "revoked";
  account_status: string;
  created_at: string;
};

type Props = { eventId: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(payload: unknown, fallback: string) {
  return isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
    ? payload.error.message
    : fallback;
}

export default function OrganizerUsherManagement({ eventId }: Props) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [invitationUrl, setInvitationUrl] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadAssignments(signal?: AbortSignal) {
    const response = await fetch(`/api/v1/organizer/events/${eventId}/ushers`, {
      cache: "no-store",
      signal,
    });
    const payload: unknown = await response.json();
    if (!response.ok || !isRecord(payload) || !Array.isArray(payload.data)) {
      throw new Error(errorMessage(payload, "Usher assignments could not be loaded."));
    }
    setAssignments(payload.data as Assignment[]);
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
  }, [eventId]);

  async function inviteUsher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    setInvitationUrl("");
    try {
      const response = await fetch(`/api/v1/organizer/events/${eventId}/ushers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName.trim(), email: email.trim() }),
      });
      const payload: unknown = await response.json();
      if (!response.ok || !isRecord(payload) || !isRecord(payload.data)
        || typeof payload.data.invitation_url !== "string") {
        throw new Error(errorMessage(payload, "The Usher invitation could not be created."));
      }
      setInvitationUrl(payload.data.invitation_url);
      setFullName("");
      setEmail("");
      setNotice("Invitation created. Share this one-time link with the Usher using a secure channel.");
      await loadAssignments();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The Usher invitation could not be created.");
    } finally {
      setSubmitting(false);
    }
  }

  async function revokeAssignment(assignmentId: string) {
    setRevokingId(assignmentId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/v1/organizer/ushers/${assignmentId}/revoke`, { method: "POST" });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(payload, "Usher access could not be revoked."));
      setAssignments((current) => current.map((assignment) =>
        assignment.id === assignmentId ? { ...assignment, status: "revoked" } : assignment
      ));
      setNotice("Usher access has been revoked for your events.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Usher access could not be revoked.");
    } finally {
      setRevokingId(null);
    }
  }

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitationUrl);
      setNotice("Invitation link copied. Share it securely; it grants account access.");
    } catch {
      setError("The invitation link could not be copied. Select and copy the link manually.");
    }
  }

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-[#F2B8B5] bg-[#FFF1F0] p-3 text-sm text-[#B42318]" role="alert">{error}</p>}
      {notice && <p className="rounded-lg bg-[#EAF5EE] p-3 text-sm text-[#187A45]" role="status">{notice}</p>}

      <section className="details-card">
        <div className="flex items-start gap-3">
          <UserPlus className="mt-1 h-5 w-5 shrink-0 text-[#C95712]" aria-hidden="true" />
          <div>
            <h2 className="font-extrabold">Invite an Usher</h2>
            <p className="mt-1 text-sm leading-6 text-[#5A5A5A]">
              The invitation grants access to the events assigned to your Organizer account. Ushers cannot view buyer or revenue records.
            </p>
          </div>
        </div>
        <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={inviteUsher}>
          <label className="field">
            <span>Full name</span>
            <input required maxLength={120} value={fullName} onChange={(change) => setFullName(change.target.value)} />
          </label>
          <label className="field">
            <span>Email address</span>
            <input required type="email" autoComplete="email" value={email} onChange={(change) => setEmail(change.target.value)} />
          </label>
          <button type="submit" className="primary-button sm:col-span-2 sm:justify-self-start" disabled={submitting}>
            {submitting ? "Creating invitation..." : "Create Usher invitation"}
          </button>
        </form>
        {invitationUrl && (
          <div className="mt-4 rounded-lg border border-[#E4E4E1] bg-[#F7F7F5] p-4">
            <label className="block text-sm font-bold" htmlFor="usher-invitation">One-time invitation link</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="usher-invitation" className="min-w-0 flex-1 rounded-md border border-[#E4E4E1] bg-white px-3 py-2 text-sm" readOnly value={invitationUrl} />
              <button type="button" className="secondary-button" onClick={copyInvitation}>
                <Copy aria-hidden="true" /> Copy link
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="details-card organizer-table-card">
        <h2>Server-backed Usher assignments</h2>
        {loading ? (
          <p className="mt-3 text-sm text-[#5A5A5A]" role="status">Loading assignments...</p>
        ) : assignments.length === 0 ? (
          <div className="empty-state" role="status">
            <h3>No Ushers assigned</h3>
            <p>Create an invitation above to add an Usher.</p>
          </div>
        ) : (
          <div className="usher-list">
            {assignments.map((assignment) => (
              <div className="usher-list-row" key={assignment.id}>
                <div>
                  <strong>{assignment.full_name}</strong>
                  <span>{assignment.account_status === "active" ? "Active account" : "Invitation pending"}</span>
                </div>
                <span className={`status-badge status-${assignment.status}`}>{assignment.status}</span>
                {assignment.status === "active" ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void revokeAssignment(assignment.id)}
                    disabled={revokingId === assignment.id}
                  >
                    {revokingId === assignment.id ? "Revoking..." : "Revoke access"}
                  </button>
                ) : <span className="action-note">Access revoked</span>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
