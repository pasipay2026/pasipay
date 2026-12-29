"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  calculatePesapalBuyerProcessingFeeUgx,
  calculateCheckoutFees,
  PESAPAL_PROCESSING_FEE_PERCENT,
  type FeeBearer,
} from "@/services/payments/fee-policy";
import { useToastOnMessage } from "@/components/ui/toast-provider";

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
  initialTicketId?: string;
  initialQuantity?: number;
  initialBuyerName?: string;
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

export default function CheckoutForm({
  eventId,
  tickets,
  feeBearer,
  initialTicketId,
  initialQuantity = 1,
  initialBuyerName = "",
}: Props) {
  const [quantities, setQuantities] = useState<Record<string, number>>(
    initialTicketId ? { [initialTicketId]: initialQuantity } : {},
  );
  const [buyerName, setBuyerName] = useState(initialBuyerName);
  const [phone, setPhone] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [paymentState, setPaymentState] = useState<"starting" | "waiting" | "authorization" | "paid" | "expired" | "error">("starting");
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [statusError, setStatusError] = useState(false);
  const idempotencyKey = useRef<string | null>(null);
  useToastOnMessage(error, "error");

  const subtotal = useMemo(
    () => tickets.reduce((sum, ticket) => sum + ticket.price_ugx * (quantities[ticket.id] ?? 0), 0),
    [quantities, tickets],
  );
  const processingFeeUgx = feeBearer === "buyer"
    ? calculatePesapalBuyerProcessingFeeUgx(subtotal)
    : 0;
  const feeBreakdown = calculateCheckoutFees(subtotal, processingFeeUgx, feeBearer);
  const selectedTickets = tickets.filter((ticket) => (quantities[ticket.id] ?? 0) > 0);
  const selectedTicketCount = selectedTickets.reduce(
    (total, ticket) => total + (quantities[ticket.id] ?? 0),
    0,
  );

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
      const paymentData = isRecord(paymentPayload) && isRecord(paymentPayload.data)
        ? paymentPayload.data
        : null;
      const authorization = paymentData && typeof paymentData.authorization_url === "string"
        ? paymentData.authorization_url
        : null;
      if (authorization) {
        setAuthorizationUrl(authorization);
        setPaymentState("authorization");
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
      ? "Payment confirmed. Your ticket QR codes and details are ready on the order page. Download or screenshot them before the event."
      : paymentState === "expired"
        ? "This reservation has expired or needs support review. Do not retry payment for this order."
        : paymentState === "error"
          ? "The reservation is active, but the Mobile Money prompt could not be started."
          : paymentState === "authorization"
            ? "Complete payment in the secure Pesapal checkout page."
          : "Complete payment in Pesapal's secure checkout. Tickets are issued only after payment is independently verified.";

    return (
      <section className="rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6" aria-live="polite">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Reservation created</p>
        <h2 className="mt-2 text-2xl font-extrabold">Order {reservation.order_reference}</h2>
        <p className="mt-3 text-sm leading-6 text-[#5A5A5A]">{statusMessage}</p>
        {paymentState === "authorization" && authorizationUrl && (
          <a
            className="mt-4 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]"
            href={authorizationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Pesapal checkout
          </a>
        )}
        {paymentState !== "paid" && paymentState !== "expired" && (
          <p className="mt-4 rounded-lg bg-[#F7F7F5] p-3 text-sm font-bold" role="timer" aria-label={`${minutes} minutes and ${seconds} seconds remaining`}>
            Reservation expires in {minutes}:{seconds}
          </p>
        )}
        {statusError && <p className="mt-3 text-sm text-[#5A5A5A]" role="status">Order status could not be refreshed. We will keep trying while the reservation is active.</p>}

        <p className="mt-4 text-sm">Amount due: <strong>{formatUGX(reservation.total_paid_ugx)}</strong></p>
        <Link className="mt-5 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]" href={`/order/${encodeURIComponent(reservation.order_reference)}`}>
          View order status
        </Link>
      </section>
    );
  }

  return (
    <form className="checkout-form" onSubmit={submitCheckout} noValidate>
      <fieldset className="checkout-ticket-options">
        <legend>Choose tickets</legend>
        <div className="checkout-ticket-list">
          {tickets.map((ticket) => (
            <div className="checkout-ticket-option" key={ticket.id}>
              <div className="checkout-ticket-copy">
                <p className="checkout-ticket-name">{ticket.name}</p>
                {ticket.description && <p className="checkout-ticket-description">{ticket.description}</p>}
                <p className="checkout-ticket-price">{formatUGX(ticket.price_ugx)}</p>
              </div>
              <label className="checkout-quantity-label">
                <span>Quantity</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={quantities[ticket.id] || ""}
                  placeholder="0"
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
        </div>
      </fieldset>

      <div className="checkout-buyer-fields">
        <label className="checkout-field" htmlFor="buyer-name">
          Name (optional)
          <input
            id="buyer-name"
            className="checkout-input"
            autoComplete="name"
            maxLength={120}
            value={buyerName}
            onChange={(change) => setBuyerName(change.target.value)}
          />
        </label>
        <label className="checkout-field" htmlFor="buyer-phone">
          Mobile number for your order and Pesapal
          <input
            id="buyer-phone"
            className="checkout-input"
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

      <label className="checkout-security-field" htmlFor="security-code">
        Six-digit ticket security code
        <input
          id="security-code"
          className="checkout-input"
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

      <section className="checkout-order-summary" aria-labelledby="checkout-order-summary-heading">
        <div className="checkout-order-summary-heading">
          <h3 id="checkout-order-summary-heading">Order summary</h3>
          <span>{selectedTicketCount} {selectedTicketCount === 1 ? "ticket" : "tickets"}</span>
        </div>
        <div className="checkout-summary-row"><span>Ticket subtotal</span><strong>{formatUGX(subtotal)}</strong></div>
        <div className="checkout-summary-row"><span>PasiPay platform commission (7%)</span><span>{formatUGX(feeBreakdown.platformCommissionUgx)}</span></div>
        <div className="checkout-summary-row checkout-summary-fee">
          <span>
            {feeBearer === "buyer"
              ? `Pesapal processing fee (${PESAPAL_PROCESSING_FEE_PERCENT}% of total charged)`
              : "Pesapal processing fee - organizer-borne"}
          </span>
          <span>{feeBearer === "buyer" ? formatUGX(processingFeeUgx) : "Confirmed during settlement reconciliation"}</span>
        </div>
        <div className="checkout-summary-total">
          <span>Total due</span><span>{formatUGX(feeBreakdown.buyerTotalUgx)}</span>
        </div>
        <p className="checkout-fee-notice">
          {feeBearer === "buyer"
            ? `The ${PESAPAL_PROCESSING_FEE_PERCENT}% Pesapal fee is calculated on the total amount charged and added to checkout.`
            : "The Organizer bears Pesapal fees; the actual amount is taken from the merchant settlement statement and deducted before payout."}
        </p>
        <button
          className="checkout-submit-button"
          type="submit"
          disabled={submitting || tickets.length === 0 || subtotal === 0}
        >
          {submitting ? "Creating reservation..." : "Reserve tickets and pay"}
        </button>
        <p className="checkout-reservation-note">
          Your tickets are held for 15 minutes. No ticket is issued until Pesapal confirms payment.
        </p>
      </section>

    </form>
  );
}
