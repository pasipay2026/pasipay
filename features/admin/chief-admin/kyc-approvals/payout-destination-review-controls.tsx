"use client";

import { useState } from "react";

type DestinationDetails = {
  country: string;
  destination_type: string;
  bank_or_provider: string | null;
  masked_destination: string | null;
  destination_value: string;
};

export function PayoutDestinationReviewControls({
  organizerId,
  status,
  kycStatus,
}: {
  organizerId: string;
  status: string;
  kycStatus: string;
}) {
  const [details, setDetails] = useState<DestinationDetails | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function openDetails() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/organizers/${organizerId}/payout-destination`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "Payout details could not be opened.");
        return;
      }
      setDetails(result.data);
      setMessage("Access to the full payout destination was audit-logged.");
    } catch {
      setError("The secure payout review service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: "verified" | "rejected") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/organizers/${organizerId}/payout-destination`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: decision, reason }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "The payout review decision could not be recorded.");
        return;
      }
      setMessage(decision === "verified"
        ? "Payout details approved."
        : "Payout details rejected. The Organizer may submit corrected details.");
      setDetails(null);
    } catch {
      setError("The payout review service could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  if (status !== "pending") return null;
  if (kycStatus !== "pending" && kycStatus !== "verified") {
    return <p className="mt-2 text-sm text-[#5A5A5A]">Resolve KYC before reviewing these payout details.</p>;
  }
  const methodLabel = details?.destination_type === "paypal"
    ? "PayPal"
    : details?.destination_type === "bank"
      ? "Bank account"
      : details?.destination_type === "mtn_momo"
        ? "MTN Mobile Money"
        : details?.destination_type === "airtel_momo"
          ? "Airtel Money"
          : details?.destination_type.replaceAll("_", " ");

  return (
    <div className="mt-5 space-y-3 border-t border-[#E4E4E1] pt-4">
      {!details ? (
        <button
          type="button"
          onClick={openDetails}
          disabled={busy}
          className="rounded-lg border border-[#E4E4E1] px-4 py-2 text-sm font-bold disabled:opacity-60"
        >
          {busy ? "Loading…" : "Review payout details"}
        </button>
      ) : (
        <div className="space-y-3 rounded-lg bg-[#F7F7F5] p-4">
          <p className="text-sm"><strong>Country:</strong> {details.country}</p>
          <p className="text-sm"><strong>Method:</strong> {methodLabel}</p>
          {details.bank_or_provider && <p className="text-sm"><strong>Bank/provider:</strong> {details.bank_or_provider}</p>}
          <p className="text-sm"><strong>Destination:</strong> {details.destination_value} ({details.masked_destination})</p>
          <label className="block space-y-1 text-sm font-bold">
            Rejection reason
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              maxLength={1000}
              className="w-full rounded-lg border border-[#E4E4E1] p-3 font-normal"
              placeholder="Required only when rejecting; explain what needs correction."
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => decide("verified")}
              disabled={busy}
              className="rounded-lg bg-[#187A45] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              Approve payout details
            </button>
            <button
              type="button"
              onClick={() => decide("rejected")}
              disabled={busy || reason.trim().length < 10}
              className="rounded-lg border border-red-300 px-4 py-2 text-sm font-bold text-red-700 disabled:opacity-60"
            >
              Reject payout details
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm text-[#5A5A5A]">{message}</p>}
    </div>
  );
}
