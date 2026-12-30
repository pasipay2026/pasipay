"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { CheckCircle2, Clock3, Download, Printer, TriangleAlert } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { convertSvgQrToPngDataUrl } from "@/services/qr-png";
import {
  readOfflineOrderSnapshot,
  saveOfflineOrderSnapshot,
} from "@/lib/pwa/offline-data";

type OrderProps = { params: Promise<{ reference: string }> };

type OrderStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "disputed"
  | "partially_refunded"
  | "refunded";

type OrderStatusRecord = {
  order_reference: string;
  status: OrderStatus;
  created_at: string;
  paid_at: string | null;
};

type OrderTicket = {
  id: string;
  ticket_code: string;
  status: "active" | "used";
  ticket_type: string;
  qr_code_data_url: string;
};

type OrderTicketData = {
  event: { name: string; starts_at: string; venue: string };
  tickets: OrderTicket[];
};

type PageState =
  | { kind: "loading" }
  | { kind: "not_found" }
  | { kind: "rate_limited" }
  | { kind: "unavailable" }
  | { kind: "loaded"; order: OrderStatusRecord };

function isOrderStatusRecord(value: unknown): value is OrderStatusRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.order_reference === "string"
    && typeof record.created_at === "string"
    && (record.paid_at === null || typeof record.paid_at === "string")
    && (
      record.status === "pending"
      || record.status === "paid"
      || record.status === "failed"
      || record.status === "expired"
      || record.status === "disputed"
      || record.status === "partially_refunded"
      || record.status === "refunded"
    )
  );
}

function isOrderTicketData(value: unknown): value is OrderTicketData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (
    typeof record.event !== "object"
    || record.event === null
    || Array.isArray(record.event)
    || !Array.isArray(record.tickets)
  ) {
    return false;
  }
  const event = record.event as Record<string, unknown>;
  return (
    typeof event.name === "string"
    && typeof event.starts_at === "string"
    && typeof event.venue === "string"
    && record.tickets.every((ticket: unknown) => {
      if (typeof ticket !== "object" || ticket === null || Array.isArray(ticket)) return false;
      const item = ticket as Record<string, unknown>;
      return (
        typeof item.id === "string"
        && typeof item.ticket_code === "string"
        && (item.status === "active" || item.status === "used")
        && typeof item.ticket_type === "string"
        && typeof item.qr_code_data_url === "string"
      );
    })
  );
}

function getSavedOfflineOrder(reference: string) {
  const snapshot = readOfflineOrderSnapshot(reference);
  if (typeof snapshot !== "object" || snapshot === null || Array.isArray(snapshot)) return null;
  const record = snapshot as Record<string, unknown>;
  if (
    !isOrderStatusRecord(record.order)
    || record.order.order_reference !== reference
  ) {
    return null;
  }
  return {
    order: record.order,
    ticketData: isOrderTicketData(record.ticketData) ? record.ticketData : null,
  };
}

function formatEventDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

function getTicketDisplayName(ticketType: string) {
  return ticketType.replace(/\s*\badmission\b/gi, "").trim() || "Ticket";
}

export default function OrderStatusPage({ params }: OrderProps) {
  const { reference } = use(params);
  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [ticketData, setTicketData] = useState<OrderTicketData | null>(null);
  const [ticketError, setTicketError] = useState(false);

  useEffect(() => {
    if (state.kind !== "loaded" || state.order.status !== "paid") return;
    if (!navigator.onLine) {
      const savedOrder = getSavedOfflineOrder(reference);
      setTicketData(savedOrder?.ticketData ?? null);
      setTicketError(!savedOrder?.ticketData);
      return;
    }

    const controller = new AbortController();
    setTicketError(false);
    fetch(`/api/v1/public/orders/${encodeURIComponent(reference)}/tickets`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Ticket details could not be loaded.");
        const payload: unknown = await response.json();
        if (!payload || typeof payload !== "object" || !("data" in payload)
          || !payload.data || typeof payload.data !== "object"
          || !("event" in payload.data) || !("tickets" in payload.data)
          || !Array.isArray(payload.data.tickets)) {
          throw new Error("Ticket response was incomplete.");
        }
        const orderData = payload.data as OrderTicketData;
        const tickets = await Promise.all(orderData.tickets.map(async (ticket) => ({
          ...ticket,
          qr_code_data_url: await convertSvgQrToPngDataUrl(ticket.qr_code_data_url),
        })));
        if (controller.signal.aborted) return;
        setTicketData({ ...orderData, tickets });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setTicketError(true);
      });
    return () => controller.abort();
  }, [attempt, reference, state]);

  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: number | undefined;
    let active = true;
    let delay = 3000;
    setState({ kind: "loading" });

    async function loadOrderStatus() {
      if (!navigator.onLine) {
        const savedOrder = getSavedOfflineOrder(reference);
        if (savedOrder) {
          setState({ kind: "loaded", order: savedOrder.order });
          setTicketData(savedOrder.ticketData);
          setTicketError(savedOrder.order.status === "paid" && !savedOrder.ticketData);
          return;
        }
      }

      try {
        const response = await fetch(`/api/v1/public/orders/${encodeURIComponent(reference)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 404) {
          setState({ kind: "not_found" });
          return;
        }
        if (response.status === 429) {
          setState({ kind: "rate_limited" });
          return;
        }
        if (!response.ok) {
          setState({ kind: "unavailable" });
          return;
        }

        const payload: unknown = await response.json();
        if (
          typeof payload !== "object"
          || payload === null
          || !("data" in payload)
          || !isOrderStatusRecord(payload.data)
        ) {
          setState({ kind: "unavailable" });
          return;
        }
        setState({ kind: "loaded", order: payload.data });
        if (active && payload.data.status === "pending") {
          retryTimer = window.setTimeout(() => {
            void loadOrderStatus();
          }, delay);
          delay = Math.min(delay * 1.5, 15000);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const savedOrder = getSavedOfflineOrder(reference);
        if (savedOrder) {
          setState({ kind: "loaded", order: savedOrder.order });
          setTicketData(savedOrder.ticketData);
          setTicketError(savedOrder.order.status === "paid" && !savedOrder.ticketData);
          return;
        }
        setState({ kind: "unavailable" });
      }
    }

    void loadOrderStatus();
    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [attempt, reference]);

  useEffect(() => {
    if (state.kind !== "loaded") return;
    saveOfflineOrderSnapshot(reference, {
      order: state.order,
      ticketData: state.order.status === "paid" ? ticketData : null,
    });
  }, [reference, state, ticketData]);

  if (state.kind === "loading") return (
    <main className="order-page order-page-state" aria-busy="true">
      <LoadingSpinner label="Loading order status" size="lg" />
    </main>
  );

  if (state.kind === "not_found") return (
    <main className="order-page order-page-state">
      <section className="order-state-card">
        <span className="order-state-icon order-state-icon-error"><TriangleAlert aria-hidden="true" /></span>
        <p className="order-eyebrow">Attendee order</p>
        <h1 className="order-state-title">Order not found</h1>
        <p className="order-state-copy">No order matches this reference. Check the link or contact support if you already started checkout.</p>
        <Link href="/help" className="order-state-action order-state-action-secondary">Get help</Link>
      </section>
    </main>
  );

  if (state.kind === "unavailable") return (
    <main className="order-page order-page-state">
      <section className="order-state-card" role="alert">
        <span className="order-state-icon order-state-icon-error"><TriangleAlert aria-hidden="true" /></span>
        <p className="order-eyebrow">Attendee order</p>
        <h1 className="order-state-title">Order status is temporarily unavailable</h1>
        <p className="order-state-copy">Refresh to try again. This page does not confirm a payment or ticket while the order status is unavailable.</p>
        <button type="button" onClick={() => setAttempt((current) => current + 1)} className="order-state-action">Try again</button>
      </section>
    </main>
  );

  if (state.kind === "rate_limited") return (
    <main className="order-page order-page-state">
      <section className="order-state-card" role="status">
        <span className="order-state-icon"><Clock3 aria-hidden="true" /></span>
        <p className="order-eyebrow">Attendee order</p>
        <h1 className="order-state-title">Too many status checks</h1>
        <p className="order-state-copy">Wait a moment before checking this order again.</p>
        <button type="button" onClick={() => setAttempt((current) => current + 1)} className="order-state-action">Try again</button>
      </section>
    </main>
  );

  const { order } = state;
  const statusCopy = order.status === "paid"
    ? { label: "Payment confirmed", detail: "Your tickets are ready to view and save below.", icon: CheckCircle2, tone: "text-[#187A45] bg-[#EAF5EE]" }
    : order.status === "disputed"
      ? { label: "Payment dispute under review", detail: "No refund or ticket change is presented as complete.", icon: TriangleAlert, tone: "text-[#B42318] bg-[#FFF1F0]" }
      : order.status === "pending"
        ? { label: "Payment pending", detail: "Payment is not confirmed; do not treat this page as a ticket.", icon: Clock3, tone: "text-[#5A5A5A] bg-[#F7F7F5]" }
        : { label: `Order ${order.status.replaceAll("_", " ")}`, detail: "For help with this order status, contact support.", icon: TriangleAlert, tone: "text-[#5A5A5A] bg-[#F7F7F5]" };
  const StatusIcon = statusCopy.icon;

  return (
    <main className="order-page">
      <section className="order-shell">
        <header className="order-page-heading">
          <div>
            <p className="order-eyebrow">Attendee order</p>
            <h1>{order.status === "paid" ? "Your tickets" : "Order status"}</h1>
          </div>
          <p className="order-reference"><span>Reference</span><code>{order.order_reference}</code></p>
        </header>
        <div className="order-content-card">
          <div className={`order-status-banner ${statusCopy.tone}`} role="status">
            <StatusIcon aria-hidden="true" />
            <div>
              <p className="order-status-label">{statusCopy.label}</p>
              <p className="order-status-detail">{statusCopy.detail}</p>
            </div>
          </div>
          <dl className="order-dates">
            <div className="order-date-item">
              <dt>Order created</dt>
              <dd>{new Date(order.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</dd>
            </div>
            <div className="order-date-item">
              <dt>Payment recorded</dt>
              <dd>{order.paid_at ? new Date(order.paid_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" }) : "Not recorded"}</dd>
            </div>
          </dl>
          <p className="order-security-note">Keep your six-digit ticket PIN private. QR check-in is available from the ticket shown below.</p>
          {order.status === "paid" && (
            <section className="order-tickets-section" aria-labelledby="order-tickets-heading">
              <div className="order-section-heading">
                <div>
                  <h2 id="order-tickets-heading">Your tickets</h2>
                  <p>Show each QR code to an assigned usher at the event entrance. Keep ticket codes private.</p>
                </div>
                <div className="order-ticket-heading-actions">
                  {ticketData && <span>{ticketData.tickets.length} {ticketData.tickets.length === 1 ? "ticket" : "tickets"}</span>}
                  {ticketData && ticketData.tickets.length > 0 && (
                    <button className="order-ticket-print-button" type="button" onClick={() => window.print()}>
                      <Printer aria-hidden="true" />
                      Download / print
                    </button>
                  )}
                </div>
              </div>
              <p className="ticket-save-notice" role="note">
                <strong>Save your tickets now.</strong> Download each ticket QR as a PNG, or download/print all tickets as a PDF.
              </p>
              {ticketError ? (
                <div className="order-ticket-error" role="alert">
                  Ticket details or QR images could not be prepared. Refresh to try again.
                  <button type="button" className="ml-2 font-bold underline" onClick={() => setAttempt((current) => current + 1)}>Retry</button>
                </div>
              ) : !ticketData ? (
                <LoadingSpinner className="mt-4" label="Loading ticket details" size="sm" />
              ) : (
                <div className="order-ticket-list">
                  {ticketData.tickets.map((ticket, index) => (
                    <article key={ticket.id} className="order-ticket-card">
                      <div className="order-ticket-qr-panel">
                        <img src={ticket.qr_code_data_url} alt={`QR code for ticket ${index + 1}`} className="order-ticket-qr" />
                        <p>Scan at the entrance</p>
                      </div>
                      <div className="order-ticket-details">
                        <div className="order-ticket-head">
                          <div>
                            <p className="order-ticket-kicker">Ticket {index + 1} of {ticketData.tickets.length}</p>
                            <h3 className="order-ticket-name">{getTicketDisplayName(ticket.ticket_type)}</h3>
                          </div>
                          <span className={`order-ticket-status${ticket.status === "active" ? " is-active" : " is-used"}`}>
                            {ticket.status === "active" ? "Ready to scan" : "Already used"}
                          </span>
                        </div>
                        <div className="order-ticket-code">
                          <span>Ticket code</span>
                          <code>{ticket.ticket_code}</code>
                        </div>
                        <div className="order-ticket-event">
                          <strong>{ticketData.event.name}</strong>
                          <p>
                            {formatEventDate(ticketData.event.starts_at)}
                            <span aria-hidden="true"> · </span>
                            {ticketData.event.venue}
                          </p>
                        </div>
                        <a
                          className="order-ticket-qr-download"
                          href={ticket.qr_code_data_url}
                          download={`pasipay-ticket-${index + 1}-qr.png`}
                        >
                          <Download aria-hidden="true" />
                          Download ticket QR
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
          <Link href="/help" className="order-support-link">View ticket support</Link>
        </div>
      </section>
    </main>
  );
}
