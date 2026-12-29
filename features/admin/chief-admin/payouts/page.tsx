"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Banknote, CircleCheck, Clock3, Landmark } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useToastOnMessage } from "@/components/ui/toast-provider";

type Candidate = {
  event_id: string;
  event_name: string;
  organizer_id: string;
  organizer_legal_name: string;
  event_ended_at: string;
  fee_bearer: "buyer" | "organizer";
  gross_amount_ugx: number;
};

type PendingPayout = {
  id: string;
  event_id: string;
  organizer_id: string;
  payout_amount_ugx: number;
  pesapal_fee_ugx: number;
  pesapal_settlement_reference: string;
  organizer_transfer_reference: string | null;
  status: string;
  requested_by: string;
};

type OrganizerPayoutRequest = {
  id: string;
  event_id: string;
  event_name: string;
  event_ended_at: string;
  organizer_id: string;
  organizer_name: string;
  requested_at: string;
};

type PageData = {
  candidates: Candidate[];
  awaiting_confirmation: PendingPayout[];
  organizer_requests: OrganizerPayoutRequest[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatUGX(amount: number) {
  return `UGX ${amount.toLocaleString("en-UG")}`;
}

export function ChiefAdminPayouts({ currentUserId }: { currentUserId: string }) {
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useToastOnMessage(error, "error");
  useToastOnMessage(message);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/chief-admin/event-payouts", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok) {
          const detail = isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
            ? payload.error.message
            : "Payout information could not be loaded.";
          throw new Error(detail);
        }
        if (!isRecord(payload) || !isRecord(payload.data)
          || !Array.isArray(payload.data.candidates)
          || !Array.isArray(payload.data.awaiting_confirmation)
          || !Array.isArray(payload.data.organizer_requests)) {
          throw new Error("Payout information returned an unexpected response.");
        }
        setData(payload.data as PageData);
        setError("");
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Payout information could not be loaded.");
      });
    return () => controller.abort();
  }, [attempt]);

  async function submitPayout(event: FormEvent<HTMLFormElement>, candidate: Candidate) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const fee = Number(form.get("pesapal_fee_ugx"));
    try {
      const response = await fetch("/api/v1/chief-admin/event-payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: candidate.event_id,
          pesapal_fee_ugx: fee,
          pesapal_settlement_reference: form.get("pesapal_settlement_reference"),
          organizer_transfer_reference: form.get("organizer_transfer_reference"),
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail = isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : "The payout could not be recorded.";
        throw new Error(detail);
      }
      setMessage(`Payout for ${candidate.event_name} is awaiting authorization from a different Chief Admin.`);
      setAttempt((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The payout could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayout(payout: PendingPayout) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/v1/chief-admin/event-payouts/${payout.id}/confirm`, { method: "POST" });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail = isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : "The payout could not be confirmed.";
        throw new Error(detail);
      }
      setMessage("The payout was authorized. Make the bank or Mobile Money transfer and record its reference below.");
      setAttempt((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The payout could not be confirmed.");
    } finally {
      setBusy(false);
    }
  }

  async function completePayout(event: FormEvent<HTMLFormElement>, payout: PendingPayout) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/v1/chief-admin/event-payouts/${payout.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizer_transfer_reference: form.get("organizer_transfer_reference") }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail = isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : "The completed payout could not be recorded.";
        throw new Error(detail);
      }
      setMessage("The completed organizer transfer was recorded.");
      setAttempt((value) => value + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The completed payout could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-payout-page">
        <header className="admin-approval-section-heading">
          <div>
            <p>Chief governance</p>
            <h3>Event payout workflow</h3>
            <span>
            First confirm funds have settled into the PasiPay Pesapal merchant account. Record its settlement statement reference and request a second-person authorization. Only after authorization should the bank or Mobile Money transfer be made and recorded.
            </span>
          </div>
          <Landmark aria-hidden="true" />
        </header>
        <p className="admin-payout-policy">
          Only after the event end time and Pesapal settlement reconciliation. Pesapal fees must come from the actual merchant statement. Buyer-borne fees are collected at 3.5% of the final checkout amount and are not deducted from the Organizer payout.
        </p>
        {!data ? (
          !error && <LoadingSpinner label="Loading payout records" size="sm" />
        ) : (
          <>
            <section className="admin-payout-metrics" aria-label="Payout summary">
              <article><span><Clock3 aria-hidden="true" /></span><div><p>Withdrawal requests</p><strong>{data.organizer_requests.length}</strong></div></article>
              <article><span><Banknote aria-hidden="true" /></span><div><p>Eligible events</p><strong>{data.candidates.length}</strong></div></article>
              <article><span className="is-green"><CircleCheck aria-hidden="true" /></span><div><p>Awaiting transfer</p><strong>{data.awaiting_confirmation.filter((payout) => payout.status === "approved").length}</strong></div></article>
            </section>
            <section className="admin-payout-section">
              <div className="admin-payout-section-heading"><div><p>Queue</p><h2>Organizer withdrawal requests</h2></div><span>{data.organizer_requests.length}</span></div>
              <div className="admin-payout-section-body">
              {data.organizer_requests.length === 0 ? (
                <p className="admin-payout-empty">No Organizer withdrawal requests are awaiting payout processing.</p>
              ) : data.organizer_requests.map((request) => (
                <article key={request.id} className="admin-payout-card">
                  <h3>{request.event_name}</h3>
                  <p>{request.organizer_name} · Event ended {new Date(request.event_ended_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</p>
                  <small>Requested {new Date(request.requested_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</small>
                </article>
              ))}
              </div>
            </section>
            <section className="admin-payout-section">
              <div className="admin-payout-section-heading"><div><p>Reconciliation</p><h2>Events eligible for payout</h2></div><span>{data.candidates.length}</span></div>
              <div className="admin-payout-section-body">
              {data.candidates.length === 0 ? (
                <p className="admin-payout-empty">No events currently meet the post-event payout requirements.</p>
              ) : data.candidates.map((candidate) => (
                <article key={candidate.event_id} className="admin-payout-card admin-payout-candidate">
                  <h3>{candidate.event_name}</h3>
                  <p>{candidate.organizer_legal_name} · Event ended {new Date(candidate.event_ended_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</p>
                  <div className="admin-payout-ledger">Organizer ledger <strong>{formatUGX(candidate.gross_amount_ugx)}</strong></div>
                  <form className="admin-payout-form" onSubmit={(event) => void submitPayout(event, candidate)}>
                    <label className="grid gap-1 text-sm font-bold">
                      Pesapal fees from statement (UGX)
                      <input name="pesapal_fee_ugx" type="number" min={0} step={1} max={candidate.fee_bearer === "organizer" ? candidate.gross_amount_ugx - 1 : undefined} defaultValue={0} required className="min-h-11 rounded-lg border border-[#E4E4E1] px-3 font-normal" />
                    </label>
                    <label className="grid gap-1 text-sm font-bold">
                      Pesapal merchant settlement reference
                      <input name="pesapal_settlement_reference" minLength={4} maxLength={120} required className="min-h-11 rounded-lg border border-[#E4E4E1] px-3 font-normal" />
                    </label>
                    <button type="submit" disabled={busy} className="min-h-11 w-fit rounded-lg bg-[#E87524] px-4 text-sm font-bold text-white disabled:opacity-60 sm:col-span-2">
                      {busy ? "Submitting…" : "Request second-person authorization"}
                    </button>
                  </form>
                </article>
              ))}
              </div>
            </section>
            <section className="admin-payout-section">
              <div className="admin-payout-section-heading"><div><p>Two-person approval</p><h2>Awaiting a second Chief Admin</h2></div><span>{data.awaiting_confirmation.filter((payout) => payout.status === "awaiting_second_confirmation").length}</span></div>
              <div className="admin-payout-section-body">
              {data.awaiting_confirmation.filter((payout) => payout.status === "awaiting_second_confirmation").length === 0 ? (
                <p className="admin-payout-empty">No pending payout confirmations.</p>
              ) : data.awaiting_confirmation.filter((payout) => payout.status === "awaiting_second_confirmation").map((payout) => (
                <article key={payout.id} className="admin-payout-card admin-payout-confirm">
                  <div>
                    <h3>Organizer payout {formatUGX(payout.payout_amount_ugx)}</h3>
                    <p>Pesapal fee {formatUGX(payout.pesapal_fee_ugx)} · Settlement {payout.pesapal_settlement_reference}</p>
                  </div>
                  {payout.requested_by === currentUserId ? (
                    <p className="text-sm font-bold text-[#5A5A5A]">You requested this payout; another Chief Admin must confirm.</p>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void confirmPayout(payout)} className="min-h-11 rounded-lg bg-[#187A45] px-4 text-sm font-bold text-white disabled:opacity-60">
                      {busy ? "Confirming…" : "Authorize as second Chief Admin"}
                    </button>
                  )}
                </article>
              ))}
              </div>
            </section>
            <section className="admin-payout-section">
              <div className="admin-payout-section-heading"><div><p>Completion</p><h2>Authorized - transfer not yet recorded</h2></div><span>{data.awaiting_confirmation.filter((payout) => payout.status === "approved").length}</span></div>
              <div className="admin-payout-section-body">
              {data.awaiting_confirmation.filter((payout) => payout.status === "approved").length === 0 ? (
                <p className="admin-payout-empty">No authorized payouts are awaiting transfer.</p>
              ) : data.awaiting_confirmation.filter((payout) => payout.status === "approved").map((payout) => (
                <article key={payout.id} className="admin-payout-card admin-payout-candidate">
                  <h3>Authorized organizer transfer {formatUGX(payout.payout_amount_ugx)}</h3>
                  <p>Transfer only to the Organizer's KYC-verified destination. Authorization is not a completed payment.</p>
                  <form className="admin-payout-form admin-payout-complete-form" onSubmit={(event) => void completePayout(event, payout)}>
                    <label className="grid gap-1 text-sm font-bold">
                      Completed bank or Mobile Money transfer reference
                      <input name="organizer_transfer_reference" minLength={4} maxLength={120} required className="min-h-11 rounded-lg border border-[#E4E4E1] px-3 font-normal" />
                    </label>
                    <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-[#187A45] px-4 text-sm font-bold text-white disabled:opacity-60">
                      {busy ? "Recording…" : "Record completed transfer"}
                    </button>
                  </form>
                </article>
              ))}
              </div>
            </section>
          </>
        )}
    </div>
  );
}
