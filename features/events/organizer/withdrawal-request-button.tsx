"use client";

import { useState } from "react";

type RequestStatus = "none" | "requested" | "awaiting_second_confirmation" | "approved" | "paid";

const requestStatusDetails: Record<Exclude<RequestStatus, "none">, { label: string; detail: string; tone: string }> = {
  requested: {
    label: "Request submitted",
    detail: "Your payout request is with the team for settlement review.",
    tone: "border-[#F2D28F] bg-[#FFF7E6] text-[#8A5A00]",
  },
  awaiting_second_confirmation: {
    label: "Awaiting confirmation",
    detail: "A second Chief Admin must authorize this payout.",
    tone: "border-[#F2D28F] bg-[#FFF7E6] text-[#8A5A00]",
  },
  approved: {
    label: "Transfer in progress",
    detail: "The payout is approved and awaiting transfer to your saved destination.",
    tone: "border-[#C9D7F2] bg-[#F0F5FF] text-[#31569B]",
  },
  paid: {
    label: "Paid",
    detail: "The payout transfer has been completed.",
    tone: "border-[#B9D8C5] bg-[#EAF5EE] text-[#187A45]",
  },
};

export function WithdrawalRequestButton({
  eventId,
  requestStatus,
}: {
  eventId: string;
  requestStatus: RequestStatus;
}) {
  const [status, setStatus] = useState(requestStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function requestWithdrawal() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/organizer/events/${eventId}/payout-request`, {
        method: "POST",
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result
          && typeof result === "object"
          && "error" in result
          && result.error
          && typeof result.error === "object"
          && "message" in result.error
          && typeof result.error.message === "string"
          ? result.error.message
          : "The withdrawal request could not be recorded.";
        setError(message);
        return;
      }
      setStatus("requested");
    } catch {
      setError("The withdrawal service could not be reached. Your request was not confirmed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full sm:w-auto">
      {status === "none" ? (
        <div className="space-y-2 sm:text-right">
          <button
            type="button"
            onClick={() => void requestWithdrawal()}
            disabled={busy}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[#E87524] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#C95712] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C95712] disabled:cursor-wait disabled:opacity-60 sm:w-auto"
          >
            {busy ? "Submitting request…" : "Request payout"}
          </button>
          <p className="text-xs text-[#737373]">Available for completed events</p>
        </div>
      ) : (
        <div role="status" className="max-w-sm rounded-lg border border-[#E4E4E1] bg-[#FAFAF9] p-3 sm:min-w-64">
          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-extrabold ${requestStatusDetails[status].tone}`}>
            {requestStatusDetails[status].label}
          </span>
          <p className="mt-2 text-xs leading-5 text-[#5A5A5A]">{requestStatusDetails[status].detail}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 max-w-sm rounded-md border border-[#F0C4C0] bg-[#FFF1F0] px-3 py-2 text-sm text-[#B42318]">{error}</p>}
    </div>
  );
}
