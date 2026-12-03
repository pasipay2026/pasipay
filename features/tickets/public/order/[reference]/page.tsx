"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { CheckCircle2, Clock3, TriangleAlert } from "lucide-react";
import { SecurityCodeRecoveryForm } from "./security-code-recovery-form";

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

type PageState =
  | { kind: "loading" }
  | { kind: "not_found" }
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

export default function OrderStatusPage({ params }: OrderProps) {
  const { reference } = use(params);
  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });

    async function loadOrderStatus() {
      try {
        const response = await fetch(`/api/v1/public/orders/${encodeURIComponent(reference)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 404) {
          setState({ kind: "not_found" });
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
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ kind: "unavailable" });
      }
    }

    void loadOrderStatus();
    return () => controller.abort();
  }, [attempt, reference]);

  if (state.kind === "loading") return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12" aria-busy="true">
      <div className="mx-auto max-w-2xl animate-pulse space-y-4"><div className="h-8 w-48 rounded bg-[#E4E4E1]" /><div className="h-48 rounded-xl bg-white" /></div>
    </main>
  );

  if (state.kind === "not_found") return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E4E1] bg-white p-6">
        <TriangleAlert className="h-6 w-6 text-[#B42318]" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-extrabold">Order not found</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">No order matches this reference. Check the link or contact support if you already started checkout.</p>
        <Link href="/help" className="mt-5 inline-flex rounded-md border border-[#E4E4E1] px-4 py-2.5 text-sm font-bold">Get help</Link>
      </section>
    </main>
  );

  if (state.kind === "unavailable") return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E4E1] bg-white p-6" role="alert">
        <TriangleAlert className="h-6 w-6 text-[#B42318]" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-extrabold">Order status is temporarily unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-[#5A5A5A]">Refresh to try again. This page does not confirm a payment or ticket while the order status is unavailable.</p>
        <button type="button" onClick={() => setAttempt((current) => current + 1)} className="mt-5 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]">Try again</button>
      </section>
    </main>
  );

  const { order } = state;
  const statusCopy = order.status === "paid"
    ? { label: "Payment confirmed", detail: "This status comes from the order record. Check ticket delivery separately.", icon: CheckCircle2, tone: "text-[#187A45] bg-[#EAF5EE]" }
    : order.status === "disputed"
      ? { label: "Payment dispute under review", detail: "No refund or ticket change is presented as complete.", icon: TriangleAlert, tone: "text-[#B42318] bg-[#FFF1F0]" }
      : order.status === "pending"
        ? { label: "Payment pending", detail: "Payment is not confirmed; do not treat this page as a ticket.", icon: Clock3, tone: "text-[#5A5A5A] bg-[#F7F7F5]" }
        : { label: `Order ${order.status.replaceAll("_", " ")}`, detail: "For help with this order status, contact support.", icon: TriangleAlert, tone: "text-[#5A5A5A] bg-[#F7F7F5]" };
  const StatusIcon = statusCopy.icon;

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-2xl">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#5A5A5A]">Order status</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Order {order.order_reference}</h1>
        <div className="mt-6 rounded-xl border border-[#E4E4E1] bg-white p-5 sm:p-6">
          <div className={`flex gap-3 rounded-lg p-4 ${statusCopy.tone}`} role="status">
            <StatusIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div><p className="text-sm font-extrabold">{statusCopy.label}</p><p className="mt-1 text-sm leading-5">{statusCopy.detail}</p></div>
          </div>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Created</dt><dd className="mt-1 font-bold">{new Date(order.created_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}</dd></div>
            <div><dt className="text-xs font-bold uppercase text-[#5A5A5A]">Paid at</dt><dd className="mt-1 font-bold">{order.paid_at ? new Date(order.paid_at).toLocaleString("en-UG", { timeZone: "Africa/Kampala" }) : "Not recorded"}</dd></div>
          </dl>
          <p className="mt-6 rounded-md border border-[#E4E4E1] px-3 py-2 text-xs leading-5 text-[#5A5A5A]">Buyer security codes are never shown here. PIN recovery verifies your order phone number; ticket delivery and replacement are separate actions.</p>
          {(order.status === "paid" || order.status === "disputed") && (
            <SecurityCodeRecoveryForm orderReference={order.order_reference} />
          )}
          <Link href="/help" className="mt-5 inline-flex rounded-md bg-[#E87524] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#C95712]">View ticket support</Link>
        </div>
      </section>
    </main>
  );
}
