"use client";

import { useState } from "react";

type ReviewDocument = {
  id: string;
  doc_type: string;
  status: string;
  submitted_at: string;
  url: string;
};

export function KycReviewControls({
  organizerId,
  status,
}: {
  organizerId: string;
  status: string;
}) {
  const [documents, setDocuments] = useState<ReviewDocument[]>([]);
  const [reason, setReason] = useState("");
  const [nameMatchOverride, setNameMatchOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadDocuments() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/organizers/${organizerId}/kyc-files`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "KYC documents could not be opened.");
        return;
      }
      setDocuments(result.data.documents);
      setMessage("Review links expire in five minutes. Opening a document is audit-logged.");
    } catch {
      setError("The secure KYC review service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "verified" | "rejected") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/organizers/${organizerId}/kyc`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: decision,
          reason,
          name_match_override: nameMatchOverride,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The KYC decision could not be recorded.");
        return;
      }
      setMessage(decision === "verified"
        ? `Approved. Name match: ${result.data.name_match_score}%.`
        : "KYC submission rejected and retention cleanup scheduled.");
      if (decision === "verified") setNameMatchOverride(false);
    } catch {
      setError("The KYC review service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 space-y-3 border-t border-[#E4E4E1] pt-4">
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={loadDocuments}
          disabled={busy}
          className="rounded-lg border border-[#E4E4E1] px-4 py-2 text-sm font-bold disabled:opacity-60"
        >
          {busy ? "Loading…" : "Open private documents"}
        </button>
        {status !== "verified" && (
          <>
            <button
              type="button"
              onClick={() => decide("verified")}
              disabled={busy || status === "suspended"}
              className="rounded-lg bg-[#187A45] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              Approve and provision
            </button>
            <button
              type="button"
              onClick={() => decide("rejected")}
              disabled={busy}
              className="rounded-lg border border-red-300 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-60"
            >
              Reject
            </button>
          </>
        )}
      </div>
      {status !== "verified" && (
        <label className="block space-y-1 text-sm font-bold">
          Decision notes
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={1000}
            className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
            placeholder="Required for rejection or a below-threshold name-match override."
          />
        </label>
      )}
      {status !== "verified" && (
        <label className="flex items-center gap-2 text-sm text-[#5A5A5A]">
          <input
            type="checkbox"
            checked={nameMatchOverride}
            onChange={(event) => setNameMatchOverride(event.target.checked)}
          />
          Override a payout-name match below 85% (beneficial-ownership evidence and notes required)
        </label>
      )}
      {documents.length > 0 && (
        <ul className="space-y-2">
          {documents.map((document) => (
            <li key={document.id} className="text-sm">
              <a href={document.url} target="_blank" rel="noreferrer" className="font-bold text-[#187A45] underline">
                {document.doc_type.replaceAll("_", " ")} · {document.status}
              </a>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-[#5A5A5A]">{message}</p>}
    </div>
  );
}
