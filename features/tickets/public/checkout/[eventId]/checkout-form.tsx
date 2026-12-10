"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  calculateCheckoutFees,
  UGANDA_MOBILE_MONEY_PROCESSING_FEE_PERCENT,
  type FeeBearer,
} from "@/services/payments/fee-policy";

export type CheckoutTicket = {
  id: string;
  name: string;
  description: string | null;
  price_ugx: number;
};

type Reservation = {
  order_id: string;
  order_reference: string;
  expires_at: string;
  subtotal_ugx: number;
  platform_fee_ugx: number;
  provider_fee_ugx: number;
  organizer_share_ugx: number;
  total_paid_ugx: number;
  disclosed_seller_name: string;
};

type Props = {
  eventId: string;
  tickets: CheckoutTicket[];
  feeBearer: FeeBearer;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

function normalizeUgandaPhone(value: string) {
  const phone = value.replace(/[\s()-]/g, "");
  if (/^0\d{9}$/.test(phone)) return `+256${phone.slice(1)}`;
  if (/^256\d{9}$/.test(phone)) return `+${phone}`;
  if (/^\+256\d{9}$/.test(phone)) return phone;
  return null;
}

function createIdempotencyKey() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readReservation(value: unknown): Reservation | null {
  if (!isRecord(value)) return null;
  if (typeof value.order_id !== "string"
    || typeof value.order_reference !== "string"
    || typeof value.expires_at !== "string"
    || typeof value.disclosed_seller_name !== "string"
    || typeof value.subtotal_ugx !== "number"
    || typeof value.platform_fee_ugx !== "number"
    || typeof value.provider_fee_ugx !== "number"
    || typeof value.organizer_share_ugx !== "number"
    || typeof value.total_paid_ugx !== "number") return null;
  return {
    order_id: value.order_id,
    order_reference: value.order_reference,
    expires_at: value.expires_at,
    disclosed_seller_name: value.disclosed_seller_name,
    subtotal_ugx: value.subtotal_ugx,
    platform_fee_ugx: value.platform_fee_ugx,
    provider_fee_ugx: value.provider_fee_ugx,
    organizer_share_ugx: value.organizer_share_ugx,
    total_paid_ugx: value.total_paid_ugx,
  };
}

export default function CheckoutForm({ eventId, tickets, feeBearer }: Props) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [buyerName, setBuyerName] = useState("");
  const [phone, setPhone] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [paymentState, setPaymentState] = useState<"starting" | "waiting" | "paid" | "expired" | "error">("starting");
  const [timeLeft, setTimeLeft] = useState(0);
  const [statusError, setStatusError] = useState(false);
  const idempotencyKey = useRef<string | null>(null);

  const subtotal = useMemo(
    () => tickets.reduce((sum, ticket) => sum + ticket.price_ugx * (quantities[ticket.id] ?? 0), 0),
    [quantities, tickets],
  );
  const estimatedProviderFee = Math.round(
    subtotal * UGANDA_MOBILE_MONEY_PROCESSING_FEE_PERCENT / 100,
  );
  const feeBreakdown = calculateCheckoutFees(subtotal, estimatedProviderFee, feeBearer);
  const selectedTickets = tickets.filter((ticket) => (quantities[ticket.id] ?? 0) > 0);

  useEffect(() => {
    if (!reservation || paymentState === "paid" || paymentState === "expired") return;
    const updateTimeLeft = () => {
      const remaining = Math.max(0, Math.ceil((Date.parse(reservation.expires_at) - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) setPaymentState((current) => current === "paid" ? current : "expired");
    };
    updateTimeLeft();
    const interval = window.setInterval(updateTimeLeft, 1000);
    return () => window.clearInterval(interval);
  }, [paymentState, reservation]);

  useEffect(() => {
    if (!reservation || paymentState === "paid" || paymentState === "expired") return;
    let active = true;
    let checking = false;
    let timer: number | undefined;
    let delay = 3000;

    const scheduleNextCheck = () => {
      if (active) {
        timer = window.setTimeout(() => void checkStatus(), delay);
      }
    };

    const checkStatus = async () => {
      if (!active || checking) return;
      if (document.visibilityState === "hidden") {
        delay = Math.min(delay * 2, 15000);
        scheduleNextCheck();
        return;
      }

      checking = true;
      let terminal = false;
      try {
        const response = await fetch(
          `/api/v1/public/orders/${encodeURIComponent(reservation.order_reference)}`,
          { cache: "no-store" },
        );
        if (!response.ok) throw new Error("Order status is temporarily unavailable.");
        const payload: unknown = await response.json();
        if (!isRecord(payload) || !isRecord(payload.data)) {
          throw new Error("Order status is temporarily unavailable.");
        }
        if (!active) return;
        const status = payload.data.status;
        if (status === "paid") {
          terminal = true;
          setPaymentState("paid");
        } else if (status === "expired" || status === "disputed" || status === "failed") {
          terminal = true;
          setPaymentState("expired");
        } else {
          delay = Math.min(delay * 1.5, 15000);
        }
        setStatusError(false);
      } catch {
        if (active) {
          setStatusError(true);
          delay = Math.min(delay * 2, 15000);
        }
      } finally {
        checking = false;
        if (!terminal) scheduleNextCheck();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (timer !== undefined) window.clearTimeout(timer);
      void checkStatus();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void checkStatus();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [paymentState, reservation]);

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || reservation) return;
    const buyerPhone = normalizeUgandaPhone(phone);
    if (!buyerPhone) {
      setError("Enter a valid Uganda mobile number, such as 0771234567.");
      return;
    }
    if (!/^\d{6}$/.test(securityCode)) {
      setError("Enter a six-digit security code.");
      return;
    }
    if (selectedTickets.length === 0) {
      setError("Choose at least one ticket.");
      return;
    }

    setSubmitting(true);
    setError("");
    idempotencyKey.current ??= createIdempotencyKey();

    try {
      const orderResponse = await fetch("/api/v1/public/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey.current,
        },
        body: JSON.stringify({
          event_id: eventId,
          buyer_name: buyerName.trim() || null,
          buyer_phone_e164: buyerPhone,
          security_code: securityCode,
          items: selectedTickets.map((ticket) => ({
            ticket_type_id: ticket.id,
            quantity: quantities[ticket.id],
          })),
        }),
      });
      const orderPayload: unknown = await orderResponse.json();
      if (!orderResponse.ok) {
        const message = isRecord(orderPayload) && isRecord(orderPayload.error)
          && typeof orderPayload.error.message === "string"
          ? orderPayload.error.message
          : "Your reservation could not be created.";
        throw new Error(message);
      }
      const newReservation = isRecord(orderPayload) ? readReservation(orderPayload.data) : null;
      if (!newReservation) throw new Error("The reservation response was incomplete. Please contact support before retrying.");
      setReservation(newReservation);
      setSecurityCode("");

      const paymentResponse = await fetch(
        `/api/v1/public/orders/${encodeURIComponent(newReservation.order_id)}/payment`,
        { method: "POST" },
      );
      const paymentPayload: unknown = await paymentResponse.json();
      if (!paymentResponse.ok) {
        const message = isRecord(paymentPayload) && isRecord(paymentPayload.error)
          && typeof paymentPayload.error.message === "string"
          ? paymentPayload.error.message
          : "The Mobile Money payment prompt could not be started.";
        setError(message);
        setPaymentState("error");
        return;
      }
      setPaymentState("waiting");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Checkout could not be started. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const minutes = Math.floor(timeLeft / 60).toString().padStart(2, "0");
  const seconds = (timeLeft % 60).toString().padStart(2, "0");

  if (reservation) {
    const statusMessage = paymentState === "paid"
      ? "Payment confirmed. Your ticket details are being sent by SMS."
      : paymentState === "expired"
        ? "This reservation has expired or needs support review. Do not retry payment for this order."
        : paymentState === "error"
          ? "The reservation is active, but the Mobile Money prompt could not be started."
          : "Approve the Mobile Money prompt on your phone. Tickets are issued only after payment is verified.";

    return (
      <section className="rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6" aria-live="polite">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Reservation created</p>
        <h2 className="mt-2 text-2xl font-extrabold">Order {reservation.order_reference}</h2>
        <p className="mt-3 text-sm leading-6 text-[#5A5A5A]">{statusMessage}</p>
        {paymentState !== "paid" && paymentState !== "expired" && (
          <p className="mt-4 rounded-lg bg-[#F7F7F5] p-3 text-sm font-bold" role="timer" aria-label={`${minutes} minutes and ${seconds} seconds remaining`}>
            Reservation expires in {minutes}:{seconds}
          </p>
        )}
        {statusError && <p className="mt-3 text-sm text-[#5A5A5A]" role="status">Order status could not be refreshed. We will keep trying while the reservation is active.</p>}
        {error && <p className="mt-3 text-sm text-[#B42318]" role="alert">{error}</p>}
        <p className="mt-4 text-sm">Amount due: <strong>{formatUGX(reservation.total_paid_ugx)}</strong></p>
        <Link className="mt-5 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]" href={`/order/${encodeURIComponent(reservation.order_reference)}`}>
          View order status
        </Link>
      </section>
    );
  }

  return (
    <form className="space-y-5" onSubmit={submitCheckout} noValidate>
      <fieldset className="space-y-3">
        <legend className="text-lg font-extrabold">Choose tickets</legend>
        {tickets.map((ticket) => (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#E4E4E1] p-4" key={ticket.id}>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{ticket.name}</p>
              {ticket.description && <p className="mt-1 text-sm text-[#5A5A5A]">{ticket.description}</p>}
              <p className="mt-1 text-sm">{formatUGX(ticket.price_ugx)}</p>
            </div>
            <label className="flex items-center gap-2 text-sm font-bold">
              <span>Quantity</span>
              <input
                className="w-20 rounded-md border border-[#E4E4E1] px-3 py-2"
                type="number"
                min={0}
                max={20}
                value={quantities[ticket.id] ?? 0}
                onChange={(change) => {
                  const quantity = Number(change.target.value);
                  setQuantities((current) => ({
                    ...current,
                    [ticket.id]: Number.isInteger(quantity) ? Math.min(20, Math.max(0, quantity)) : 0,
                  }));
                  setError("");
                }}
                aria-label={`${ticket.name} quantity`}
              />
            </label>
          </div>
        ))}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-bold" htmlFor="buyer-name">
          Name (optional)
          <input
            id="buyer-name"
            className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-normal"
            autoComplete="name"
            maxLength={120}
            value={buyerName}
            onChange={(change) => setBuyerName(change.target.value)}
          />
        </label>
        <label className="block text-sm font-bold" htmlFor="buyer-phone">
          Uganda mobile number
          <input
            id="buyer-phone"
            className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-normal"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            value={phone}
            onChange={(change) => setPhone(change.target.value)}
            placeholder="0771234567"
          />
        </label>
      </div>

      <label className="block max-w-sm text-sm font-bold" htmlFor="security-code">
        Six-digit ticket security code
        <input
          id="security-code"
          className="mt-2 w-full rounded-md border border-[#E4E4E1] px-3 py-2.5 font-normal tracking-[0.25em]"
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          pattern="[0-9]{6}"
          minLength={6}
          maxLength={6}
          required
          value={securityCode}
          onChange={(change) => setSecurityCode(change.target.value.replace(/\D/g, "").slice(0, 6))}
          aria-describedby="security-code-help"
        />
        <span id="security-code-help" className="mt-1 block font-normal text-[#5A5A5A]">
          Keep this code private. Ushers only receive a match or no-match result.
        </span>
      </label>

      <section className="rounded-lg bg-[#F7F7F5] p-4" aria-label="Order total">
        <div className="flex justify-between gap-4 text-sm"><span>Ticket subtotal</span><strong>{formatUGX(subtotal)}</strong></div>
        <div className="mt-2 flex justify-between gap-4 text-sm"><span>PasiPay platform commission (7%)</span><span>{formatUGX(feeBreakdown.platformCommissionUgx)}</span></div>
        <div className="mt-2 flex justify-between gap-4 text-sm">
          <span>Mobile Money processing fee (3%){feeBearer === "organizer" ? " - organizer-borne" : ""}</span>
          <span>{formatUGX(estimatedProviderFee)}</span>
        </div>
        <div className="mt-3 flex justify-between gap-4 border-t border-[#E4E4E1] pt-3 font-extrabold">
          <span>Total due</span><span>{formatUGX(feeBreakdown.buyerTotalUgx)}</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-[#5A5A5A]">
          {feeBearer === "buyer"
            ? "The buyer pays the Mobile Money processing fee in addition to the ticket subtotal."
            : "The event Organizer absorbs the Mobile Money processing fee from their settlement."}
        </p>
      </section>

      {error && <p className="text-sm text-[#B42318]" role="alert">{error}</p>}
      <button
        className="w-full rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#C95712] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        type="submit"
        disabled={submitting || tickets.length === 0 || subtotal === 0}
      >
        {submitting ? "Creating reservation..." : "Reserve tickets and pay"}
      </button>
      <p className="text-xs leading-5 text-[#5A5A5A]">Your tickets are held for 15 minutes. No ticket is issued until Flutterwave confirms payment.</p>
    </form>
  );
}
