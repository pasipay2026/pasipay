"use client";

import { useState, type FormEvent } from "react";

export function RefundControl({
  paymentId,
  amountUgx,
}: {
  paymentId: string;
  amountUgx: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submitRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/payments/${paymentId}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The refund request could not be submitted.");
        return;
      }

      setSubmitted(true);
      setExpanded(false);
      setConfirmed(false);
      setMessage(result.data?.idempotent
        ? `An existing refund request is ${String(result.data.status).replaceAll("_", " ")}.`
        : "Full refund request submitted. The transaction will be marked refunded after provider confirmation.");
    } catch {
      setError("The refund service could not be reached. Check the transaction status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  if (submitted) {
    return <p role="status" className="max-w-64 text-sm text-[#187A45]">{message}</p>;
  }

  return (
    <div className="min-w-52 space-y-2">
      {!expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-lg border border-[#E4E4E1] px-3 py-2 text-sm font-bold hover:border-[#C95712]"
        >
          Request full refund
        </button>
      ) : (
        <form onSubmit={submitRefund} className="w-72 max-w-[80vw] space-y-2">
          <p className="text-sm font-bold">Refund UGX {amountUgx.toLocaleString("en-UG")}</p>
          <p className="text-xs leading-5 text-[#5A5A5A]">
            This requests a full refund through the configured sandbox provider. It cannot be reversed here.
          </p>
          <label className="block space-y-1 text-xs font-bold">
            Reason (at least 10 characters)
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              minLength={10}
              maxLength={1000}
              rows={3}
              className="w-full rounded-lg border border-[#E4E4E1] p-2 text-sm font-normal"
            />
          </label>
          <label className="flex items-start gap-2 text-xs leading-5 text-[#5A5A5A]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-1"
            />
            Confirm I intend to request the full refund amount shown above.
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !confirmed || reason.trim().length < 10}
              className="rounded-lg bg-[#E87524] px-3 py-2 text-xs font-bold text-white hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? "Submitting…" : "Submit refund"}
            </button>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              disabled={busy}
              className="rounded-lg border border-[#E4E4E1] px-3 py-2 text-xs font-bold disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="max-w-64 text-xs text-red-700">{error}</p>}
      {message && <p role="status" className="max-w-64 text-xs text-[#187A45]">{message}</p>}
    </div>
  );
}
