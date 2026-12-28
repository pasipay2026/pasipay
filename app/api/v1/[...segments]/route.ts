import { randomUUID, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  apiError,
  apiSuccess,
  enforceRateLimit,
  isRecord,
  isUuid,
  parsePage,
  readJsonObject,
  requestId,
  requireUser,
} from "@/lib/api/v1";
import type { OperationalRole } from "@/lib/auth";
import { decryptSensitiveValue, encryptSensitiveValue } from "@/services/kyc/encryption";
import { sanitizeKycFile } from "@/services/kyc/sanitize";
import {
  maskPayoutDestination,
  normalizePayoutDestination,
} from "@/services/payments/payout-validation";
import { PASIPAY_COMMISSION_PERCENT } from "@/services/payments/fee-policy";
import { efrisAdapterIsConfigured, submitCommissionInvoice } from "@/services/efris/adapter";
import {
  getPesapalTransactionStatus,
  parsePesapalStatus,
  pesapalIsConfigured,
  pesapalRefundIsConfigured,
  PesapalRequestError,
  requestPesapalRefund,
  submitPesapalOrder,
} from "@/services/payments/pesapal";
import { createTicketQrDataUrl } from "@/services/tickets/qr";
import { isEventCategory } from "@/features/events/event-categories";
import { isEventStartDateAllowed } from "@/features/events/event-date";

type TicketTypeInput = {
  name: string;
  price_ugx: number;
  capacity: number;
};

const organizerRoles: OperationalRole[] = ["organizer"];
const usherRoles: OperationalRole[] = ["usher"];
const ticketBuyerRoles: OperationalRole[] = ["attendee", "organizer", "usher", "admin", "chief_admin"];
const staffRoles: OperationalRole[] = ["admin", "chief_admin"];
const chiefRoles: OperationalRole[] = ["chief_admin"];

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

function unavailable(message: string) {
  return apiError("PROVIDER_UNAVAILABLE", message, 503);
}

function normalizeEventMediaUrl(value: unknown): OptionalUrlResult {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };

  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 2048) return { ok: false };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return { ok: false };
  try {
    const configured = new URL(supabaseUrl);
    const media = new URL(trimmed);
    if (
      media.origin !== configured.origin ||
      !media.pathname.startsWith("/storage/v1/object/public/event-media/")
    ) {
      return { ok: false };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false };
  }
}

function matchesConfiguredSecret(supplied: string | null, expected: string | undefined) {
  if (!supplied || !expected) return false;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length
    && timingSafeEqual(suppliedBytes, expectedBytes);
}

function getPasiPayOrderRedirectUrl(request: Request, orderReference: string) {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    new URL(request.url).origin,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(`/order/${encodeURIComponent(orderReference)}`, candidate);
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]") {
        url.protocol = "http:";
      }
      if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
    } catch {
      continue;
    }
  }
  return null;
}

function normalizeTicketTypes(value: unknown): TicketTypeInput[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return null;
  const result: TicketTypeInput[] = [];
  const names = new Set<string>();

  for (const ticket of value) {
    if (!isRecord(ticket) || typeof ticket.name !== "string") return null;
    const name = ticket.name.trim();
    const price = ticket.price_ugx;
    const capacity = ticket.capacity;
    if (!name || name.length > 120 || names.has(name.toLowerCase())) return null;
    if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 0 || price > 999_999_999_999) return null;
    if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1 || capacity > 999_999_999) return null;
    names.add(name.toLowerCase());
    result.push({ name, price_ugx: price, capacity });
  }
  return result;
}

type OptionalUrlResult =
  | { ok: true; value: string | null | undefined }
  | { ok: false };

function normalizeOptionalHttpsUrl(value: unknown): OptionalUrlResult {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };

  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 2048) return { ok: false };

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") return { ok: false };
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false };
  }
}

function normalizeOptionalGoogleMapsUrl(value: unknown): OptionalUrlResult {
  const normalized = normalizeOptionalHttpsUrl(value);
  if (!normalized.ok || normalized.value == null || normalized.value === undefined) {
    return normalized;
  }

  const hostname = new URL(normalized.value).hostname;
  if (
    hostname !== "maps.app.goo.gl" &&
    hostname !== "maps.google.com" &&
    hostname !== "www.google.com" &&
    hostname !== "google.com"
  ) {
    return { ok: false };
  }
  return normalized;
}

function normalizeOptionalImageUrls(value: unknown):
  | { ok: true; value: string[] | undefined }
  | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: [] };
  if (!Array.isArray(value) || value.length > 3) return { ok: false };

  const urls: string[] = [];
  for (const item of value) {
    const normalized = normalizeEventMediaUrl(item);
    if (!normalized.ok || normalized.value == null) return { ok: false };
    urls.push(normalized.value);
  }
  return { ok: true, value: urls };
}

function normalizeEventInput(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const venue = typeof body.venue === "string" ? body.venue.trim() : "";
  const keyword = typeof body.keyword === "string"
    ? body.keyword.trim().toUpperCase()
    : null;
  const category = isEventCategory(body.category) ? body.category : null;
  const description =
    body.description === null || typeof body.description === "string"
      ? body.description
      : undefined;
  const startsAt = typeof body.starts_at === "string" ? body.starts_at : "";
  const gatewayFeeBearer: "organizer" | "buyer" | null =
    body.gateway_fee_bearer === "organizer" || body.gateway_fee_bearer === "buyer"
      ? body.gateway_fee_bearer
      : null;
  const bannerImageUrl = normalizeEventMediaUrl(body.banner_image_url);
  const additionalImageUrls = normalizeOptionalImageUrls(body.additional_image_urls);
  const locationMapUrl = normalizeOptionalGoogleMapsUrl(body.location_map_url);
  const ticketTypes = normalizeTicketTypes(body.ticket_types);

  if (
    !name || name.length > 160 ||
    !venue || venue.length > 240 ||
    description === undefined ||
    (typeof description === "string" && description.length > 2000) ||
    (keyword !== null && !/^[A-Z0-9_-]{1,32}$/.test(keyword)) ||
    !bannerImageUrl.ok ||
    !additionalImageUrls.ok ||
    !locationMapUrl.ok ||
    !Number.isFinite(Date.parse(startsAt)) ||
    gatewayFeeBearer === null ||
    !ticketTypes
  ) {
    return null;
  }

  return {
    name,
    keyword,
    category,
    venue,
    description,
    startsAt: new Date(startsAt).toISOString(),
    gatewayFeeBearer,
    bannerImageUrl: bannerImageUrl.value,
    additionalImageUrls: additionalImageUrls.value,
    locationMapUrl: locationMapUrl.value,
    ticketTypes,
  };
}

async function reconcilePesapalTransaction(
  admin: AdminClient,
  payment: {
    id: string;
    order_id: string | null;
    provider_reference: string | null;
    amount_ugx: number;
    provider_transaction_id: string | null;
    kind: string;
  },
  trackingId: string,
) {
  const providerResult = await getPesapalTransactionStatus(trackingId);
  const status = parsePesapalStatus(providerResult);
  if (!status || (payment.provider_transaction_id && payment.provider_transaction_id !== trackingId)) {
    throw new Error("Pesapal transaction details did not match the recorded payment.");
  }
  if (status.isPendingPayment) return { status: "pending" };
  if (status.merchantReference !== payment.provider_reference
    || status.amount !== payment.amount_ugx
    || status.currency !== "UGX") {
    throw new Error("Pesapal transaction details did not match the recorded payment.");
  }

  if (status.statusCode === 2 || status.statusCode === 3) {
    const { error } = await admin.from("payment_transactions")
      .update({
        status: status.statusCode === 3 ? "reversed" : "failed",
        provider_transaction_id: trackingId,
        provider_confirmation_code: status.confirmationCode,
      })
      .eq("id", payment.id)
      .in("status", ["initiated", "pending"]);
    if (error) throw error;
    return { status: status.statusCode === 3 ? "reversed" : "failed" };
  }

  if (status.statusCode !== 1 || status.paymentStatus !== "completed") {
    return { status: "pending" };
  }
  if (payment.kind !== "ticket_sale" || !payment.order_id || !payment.provider_reference) {
    throw new Error("The confirmed Pesapal payment is not a ticket-sale transaction.");
  }

  const { error: paymentUpdateError } = await admin.from("payment_transactions")
    .update({
      status: "succeeded",
      provider_transaction_id: trackingId,
      provider_confirmation_code: status.confirmationCode,
      settlement_status: "pesapal_pending_settlement",
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", payment.id)
    .in("status", ["initiated", "pending", "succeeded"]);
  if (paymentUpdateError) throw paymentUpdateError;

  const { data: fulfillment, error: fulfillmentError } = await admin.rpc("fulfill_paid_order", {
    p_order_id: payment.order_id,
    p_provider_transaction_id: trackingId,
    p_provider_reference: payment.provider_reference,
  });
  if (fulfillmentError) throw fulfillmentError;
  const fulfilled = fulfillment?.[0] ?? null;
  if (fulfilled && fulfilled.ticket_count > 0) {
    const { error: settlementError } = await admin.from("payment_transactions")
      .update({ settlement_status: "pesapal_pending_settlement" })
      .eq("id", payment.id)
      .eq("status", "succeeded");
    if (settlementError) throw settlementError;
  }
  return { status: "succeeded", fulfilled };
}

async function dispatch(request: Request, method: string) {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  const path = pathname === "/pesapal/ipn"
    ? ["webhooks", "pesapal"]
    : pathname
      .replace(/^\/api\/v1\/?/, "")
      .split("/")
      .filter(Boolean);
  const key = `/${path.join("/")}`;
  const url = new URL(request.url);

  if (key === "/webhooks/pesapal" && (method === "GET" || method === "POST")) {
    if (!pesapalIsConfigured()) return unavailable("Pesapal transaction verification is not configured.");
    const trackingId = url.searchParams.get("OrderTrackingId")
      ?? url.searchParams.get("orderTrackingId");
    const merchantReference = url.searchParams.get("OrderMerchantReference")
      ?? url.searchParams.get("orderMerchantReference");
    if (!trackingId || trackingId.length > 200 || !merchantReference || merchantReference.length > 100) {
      return apiError("INVALID_PESAPAL_IPN", "Pesapal IPN transaction details are incomplete.", 400);
    }
    const limited = await enforceRateLimit(request, "pesapal-ipn", 120, 60);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side payment processing is not configured.");
    const { data: payment, error } = await admin.from("payment_transactions")
      .select("id, order_id, provider_reference, amount_ugx, provider_transaction_id, kind")
      .eq("provider", "pesapal")
      .eq("provider_reference", merchantReference)
      .maybeSingle();
    if (error) return apiError("PAYMENT_LOOKUP_FAILED", "The Pesapal transaction could not be loaded.", 503);
    if (!payment) return apiError("PAYMENT_REFERENCE_NOT_FOUND", "The Pesapal payment reference is not recognized.", 404);
    try {
      const result = await reconcilePesapalTransaction(admin, payment, trackingId);
      return apiSuccess({ notification_id: "accepted", order_tracking_id: trackingId, ...result });
    } catch (error) {
      console.error("Pesapal IPN reconciliation failed", {
        request_id: requestId(request),
        payment_id: payment.id,
        error: error instanceof Error ? error.message : "unknown_error",
      });
      return apiError("PESAPAL_RECONCILIATION_FAILED", "The Pesapal IPN could not be verified and recorded.", 503);
    }
  }

  if (
    key.startsWith("/webhooks/flutterwave")
    || key.startsWith("/webhooks/africastalking")
    || key === "/operations/sms-outbox"
    || key === "/public/ticket-replacements"
  ) {
    return apiError("LEGACY_PROVIDER_DISABLED", "The requested legacy provider operation is disabled.", 410);
  }

  if (method === "POST") {
    if (key === "/operations/whatsapp-outbox") {
      return apiError("TICKET_DELIVERY_DISABLED", "Automated ticket messaging is no longer supported. Use the order page to retrieve tickets.", 410);
    }
    if (key === "/operations/maintenance") {
      if (!matchesConfiguredSecret(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null, process.env.CRON_SECRET)) {
        return apiError("INVALID_CRON_SECRET", "The scheduled job authorization is invalid.", 401);
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Scheduled maintenance is not configured.");
      const now = new Date().toISOString();
      const { error: scheduleError } = await admin.rpc("schedule_kyc_document_retention");
      if (scheduleError) return apiError("RETENTION_SCHEDULE_FAILED", "KYC retention deadlines could not be calculated.", 503);
      const { data: expiredDocuments, error: documentQueryError } = await admin
        .from("kyc_documents")
        .select("object_path")
        .in("status", ["submitted", "rejected", "verified"])
        .not("purge_at", "is", null)
        .lte("purge_at", now)
        .limit(500);
      if (documentQueryError) return apiError("RETENTION_QUERY_FAILED", "Expired KYC documents could not be loaded.", 503);
      const objectPaths = [...new Set((expiredDocuments ?? []).map((document) => document.object_path))];
      if (objectPaths.length) {
        const { error: storageError } = await admin.storage.from("kyc-documents").remove(objectPaths);
        if (storageError) return apiError("RETENTION_STORAGE_FAILED", "Expired KYC files could not be removed from private storage.", 503);
      }
      const { data: purgedCount, error: retentionError } = await admin.rpc("apply_kyc_document_retention");
      if (retentionError) return apiError("RETENTION_DATABASE_FAILED", "KYC retention metadata could not be updated.", 503);
      const { data: expiredReservationCount, error: reservationError } = await admin.rpc("expire_ticket_reservations");
      if (reservationError) return apiError("RESERVATION_CLEANUP_FAILED", "Expired ticket reservations could not be finalized.", 503);
      return apiSuccess({
        removed_kyc_objects: objectPaths.length,
        purged_kyc_records: purgedCount ?? 0,
        expired_reservations: expiredReservationCount ?? 0,
      });
    }

    if (key === "/operations/efris-invoices") {
      if (!matchesConfiguredSecret(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null, process.env.CRON_SECRET)) {
        return apiError("INVALID_CRON_SECRET", "The scheduled job authorization is invalid.", 401);
      }
      if (!efrisAdapterIsConfigured()) {
        return unavailable("The approved EFRIS invoice adapter is not configured.");
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side EFRIS processing is not configured.");
      const now = new Date();
      const staleProcessing = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
      const { data: invoices, error: invoiceError } = await admin
        .from("efris_commission_invoices")
        .select("id, order_reference, seller_legal_name, commission_amount_ugx, status, attempt_count")
        .lt("attempt_count", 10)
        .or(`status.in.(pending,failed),and(status.eq.processing,updated_at.lt.${staleProcessing})`)
        .or(`next_attempt_at.is.null,next_attempt_at.lte.${now.toISOString()}`)
        .order("created_at", { ascending: true })
        .limit(20);
      if (invoiceError) return apiError("EFRIS_OUTBOX_UNAVAILABLE", "Commission invoices could not be loaded.", 503);
      let submitted = 0;
      let failed = 0;
      for (const invoice of invoices ?? []) {
        const attemptCount = invoice.attempt_count + 1;
        const { data: claim, error: claimError } = await admin
          .from("efris_commission_invoices")
          .update({ status: "processing", attempt_count: attemptCount, updated_at: now.toISOString() })
          .eq("id", invoice.id)
          .eq("attempt_count", invoice.attempt_count)
          .eq("status", invoice.status)
          .select("id")
          .maybeSingle();
        if (claimError) return apiError("EFRIS_CLAIM_FAILED", "An invoice could not be claimed for submission.", 503);
        if (!claim) continue;
        try {
          const efrisReference = await submitCommissionInvoice({
            invoiceId: invoice.id,
            orderReference: invoice.order_reference,
            sellerLegalName: invoice.seller_legal_name,
            commissionAmountUgx: invoice.commission_amount_ugx,
          });
          const { error: updateError } = await admin
            .from("efris_commission_invoices")
            .update({
              status: "submitted",
              efris_reference: efrisReference,
              failure_code: null,
              next_attempt_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", invoice.id);
          if (updateError) return apiError("EFRIS_UPDATE_FAILED", "An accepted commission invoice could not be recorded.", 503);
          submitted += 1;
        } catch {
          const willRetry = attemptCount < 10;
          const delayMinutes = Math.min(24 * 60, 2 ** attemptCount);
          const { error: retryError } = await admin
            .from("efris_commission_invoices")
            .update({
              status: "failed",
              failure_code: "adapter_submission_failed",
              next_attempt_at: willRetry
                ? new Date(now.getTime() + delayMinutes * 60 * 1000).toISOString()
                : null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", invoice.id);
          if (retryError) return apiError("EFRIS_RETRY_UPDATE_FAILED", "A failed invoice attempt could not be recorded.", 503);
          if (!willRetry) {
            const { error: alertError } = await admin.from("system_notifications").upsert({
              severity: "critical",
              category: "efris_invoice_failure",
              dedupe_key: `efris-invoice-failed:${invoice.id}`,
              message: `Commission invoice ${invoice.id} failed after ten attempts.`,
              status: "open",
            }, { onConflict: "dedupe_key" });
            if (alertError) return apiError("EFRIS_ALERT_FAILED", "The final invoice failure could not be alerted.", 503);
          }
          failed += 1;
        }
      }
      return apiSuccess({ submitted, failed, attempted: (invoices ?? []).length });
    }

  }

  const globalLimit = await enforceRateLimit(request, "api-v1-global", 600, 60);
  if (globalLimit) return globalLimit;

  if (method === "GET" && key === "/public/events") {
    const page = parsePage(url, 50);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 50 and a non-negative offset.", 400);
    const limited = await enforceRateLimit(request, "public-events", 120, 60);
    if (limited) return limited;
    const supabase = await createClient();
    const { data, error, count } = await supabase
      .from("public_events")
      .select("*", { count: "exact" })
      .order("starts_at", { ascending: true })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("EVENTS_UNAVAILABLE", "Public events could not be loaded.", 503);
    return apiSuccess(
      data ?? [],
      200,
      {
        pagination: {
          limit: page.limit,
          offset: page.offset,
          total: count ?? 0,
          next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null,
        },
      },
    );
  }

  if (method === "GET" && path.length === 3 && path[0] === "public" && path[1] === "events") {
    const eventId = path[2];
    if (!isUuid(eventId)) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "public-event-details", 120, 60);
    if (limited) return limited;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("public_events")
      .select("*")
      .eq("id", eventId)
      .maybeSingle();
    if (error) return apiError("EVENT_UNAVAILABLE", "Event details could not be loaded.", 503);
    if (!data) return apiError("EVENT_NOT_FOUND", "This event is not available.", 404);
    return apiSuccess(data);
  }

  if (path[0] === "public" && path[1] === "security-code" && path[2] === "recovery" && method === "POST") {
    return apiError("PIN_RECOVERY_UNAVAILABLE", "Self-service PIN recovery is unavailable. Contact support for assistance.", 410);
  }

  if (path[0] === "public" && path[1] === "orders" && method === "POST" && path.length === 2) {
    const auth = await requireUser(ticketBuyerRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "attendee-order", 5, 900, auth.context.user.id);
    if (limited) return limited;
    const parsed = await readJsonObject(request);
    if (!parsed.ok) return apiError("INVALID_JSON", "Request body must be a JSON object.", 400);
    const eventId = parsed.value.event_id;
    const buyerPhone = parsed.value.buyer_phone_e164;
    const buyerName = typeof parsed.value.buyer_name === "string" ? parsed.value.buyer_name : null;
    const securityCode = parsed.value.security_code;
    const items = parsed.value.items;
    const idempotencyKey = request.headers.get("idempotency-key");
    if (typeof eventId !== "string"
      || !isUuid(eventId)
      || typeof buyerPhone !== "string"
      || typeof securityCode !== "string"
      || !Array.isArray(items)
      || typeof idempotencyKey !== "string") {
      return apiError("INVALID_ORDER", "Provide a valid event, phone number, six-digit security code, ticket items, and idempotency key.", 400);
    }
    const normalizedItems: Array<{ ticket_type_id: string; quantity: number }> = items.flatMap((item) => {
      if (!isRecord(item) || typeof item.ticket_type_id !== "string" || typeof item.quantity !== "number") return [];
      if (!isUuid(item.ticket_type_id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) return [];
      return [{ ticket_type_id: item.ticket_type_id, quantity: item.quantity }];
    });
    if (normalizedItems.length !== items.length) {
      return apiError("INVALID_ORDER_ITEMS", "Ticket item IDs and quantities are invalid.", 400);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Ticket checkout requires server-side Supabase processing to be configured.");
    const { data, error } = await admin.rpc("create_reserved_order", {
      p_event_id: eventId,
      p_buyer_phone_e164: buyerPhone,
      p_buyer_name: buyerName,
      p_security_code: securityCode,
      p_items: normalizedItems,
      p_idempotency_key: idempotencyKey,
      p_channel: "web",
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("insufficient_capacity")) return apiError("INSUFFICIENT_CAPACITY", "Not enough tickets are available at the requested quantity.", 409);
      if (message.includes("event_not_active")) return apiError("EVENT_NOT_ACTIVE", "This event is not available for purchase.", 409);
      if (message.includes("event_payout_not_verified")) return apiError("PAYOUT_NOT_VERIFIED", "This event cannot accept live payments until payout verification is complete.", 409);
      if (message.includes("pesapal_buyer_processing_fee_unconfigured")) return apiError("BUYER_FEE_UNAVAILABLE", "Checkout is temporarily unavailable for this event because Pesapal's buyer processing fee has not been configured.", 409);
      if (message.includes("idempotency_key_reused")) return apiError("IDEMPOTENCY_KEY_REUSED", "This checkout request was already submitted with different details.", 409);
      return apiError(
        "ORDER_CREATE_FAILED",
        message || "The ticket reservation could not be created.",
        400,
      );
    }
    if (!data?.[0]) return apiError("ORDER_CREATE_FAILED", "The ticket reservation could not be created.", 503);
    const { error: linkError } = await admin.rpc("attach_order_to_attendee", {
      p_order_id: data[0].order_id,
      p_attendee_id: auth.context.user.id,
    });
    if (linkError) {
      return apiError("ORDER_ACCOUNT_LINK_FAILED", "The reservation could not be linked to your account. Retry checkout with the same page open or contact support.", 503);
    }
    return apiSuccess(data[0], 201);
  }

  if (
    path[0] === "public" &&
    path[1] === "orders" &&
    path.length === 4 &&
    path[3] === "tickets" &&
    method === "GET"
  ) {
    const limited = await enforceRateLimit(request, "public-order-tickets", 30, 900);
    if (limited) return limited;
    const reference = path[2];
    if (!/^PP-[A-F0-9]{36}$/.test(reference)) {
      return apiError("ORDER_NOT_FOUND", "The order reference is invalid or unavailable.", 404);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Order ticket retrieval is not configured.");
    const { data: order, error: orderError } = await admin.from("orders")
      .select("id, event_id, status")
      .eq("order_reference", reference)
      .maybeSingle();
    if (orderError) return apiError("ORDER_TICKETS_UNAVAILABLE", "Ticket details could not be loaded.", 503);
    if (!order) return apiError("ORDER_NOT_FOUND", "The order reference is invalid or unavailable.", 404);
    if (order.status !== "paid") {
      return apiError("ORDER_NOT_PAID", "Tickets are available only after payment is confirmed.", 409);
    }
    const [{ data: tickets, error: ticketError }, { data: event, error: eventError }] = await Promise.all([
      admin.from("tickets").select("id, ticket_code, status, ticket_type_id")
        .eq("order_id", order.id)
        .in("status", ["active", "used"])
        .order("created_at", { ascending: true }),
      admin.from("events").select("name, starts_at, venue").eq("id", order.event_id).maybeSingle(),
    ]);
    if (ticketError || eventError) return apiError("ORDER_TICKETS_UNAVAILABLE", "Ticket details could not be loaded.", 503);
    if (!event) return apiError("ORDER_TICKETS_UNAVAILABLE", "The event details could not be loaded.", 503);
    const ticketTypes = [...new Set((tickets ?? []).map((ticket) => ticket.ticket_type_id))];
    const { data: types, error: typesError } = ticketTypes.length
      ? await admin.from("ticket_types").select("id, name").in("id", ticketTypes)
      : { data: [], error: null };
    if (typesError) return apiError("ORDER_TICKETS_UNAVAILABLE", "Ticket type details could not be loaded.", 503);
    const typeNames = new Map((types ?? []).map((type) => [type.id, type.name]));
    const result = await Promise.all((tickets ?? []).map(async (ticket) => ({
      id: ticket.id,
      ticket_code: ticket.ticket_code,
      status: ticket.status,
      ticket_type: typeNames.get(ticket.ticket_type_id) ?? "Ticket",
      qr_code_data_url: await createTicketQrDataUrl(ticket.ticket_code),
    })));
    return apiSuccess({ event, tickets: result });
  }

  if (
    path[0] === "public" &&
    path[1] === "orders" &&
    path.length === 4 &&
    path[3] === "payment" &&
    method === "POST"
  ) {
    const limited = await enforceRateLimit(request, "guest-payment", 5, 900);
    if (limited) return limited;
    if (!pesapalIsConfigured()) {
      return unavailable("Pesapal sandbox credentials and registered IPN ID are not configured.");
    }
    const orderId = path[2];
    if (!isUuid(orderId)) return apiError("INVALID_ORDER_ID", "The order ID is invalid.", 400);
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side payment processing is not configured.");
    const { data: order, error: orderError } = await admin
      .from("orders")
      .select("id, attendee_id, event_id, buyer_phone_e164, buyer_name, status, expires_at, total_paid_ugx, order_reference")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) return apiError("ORDER_UNAVAILABLE", "The order could not be loaded.", 503);
    if (!order) return apiError("ORDER_NOT_FOUND", "The order was not found.", 404);
    if (order.attendee_id) {
      const auth = await requireUser(ticketBuyerRoles);
      if (!auth.ok) return auth.response;
      if (auth.context.user.id !== order.attendee_id) {
        return apiError("ORDER_NOT_FOUND", "The order was not found.", 404);
      }
    }
    if (order.status !== "pending") return apiError("ORDER_NOT_PENDING", "This order is no longer pending.", 409);
    if (new Date(order.expires_at).getTime() <= Date.now()) {
      await admin.from("orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
      return apiError("ORDER_EXPIRED", "The reservation expired. Please start a new order.", 410);
    }
    const { data: event, error: eventError } = await admin
      .from("events")
      .select("name")
      .eq("id", order.event_id)
      .maybeSingle();
    if (eventError) return apiError("EVENT_UNAVAILABLE", "The event could not be loaded.", 503);
    if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    const attempt = 1;
    const providerReference = order.order_reference;
    const existing = await admin
      .from("payment_transactions")
      .select("id, status, provider_transaction_id, provider_checkout_url")
      .eq("order_id", orderId)
      .eq("provider", "pesapal")
      .eq("provider_reference", providerReference)
      .maybeSingle();
    if (existing.error) return apiError("PAYMENT_LOOKUP_FAILED", "The existing Pesapal payment could not be checked.", 503);
    if (existing.data) {
      if (existing.data.status === "pending" && existing.data.provider_checkout_url) {
        return apiSuccess({
          order_id: orderId,
          provider_reference: providerReference,
          status: existing.data.status,
          expires_at: order.expires_at,
          authorization_url: existing.data.provider_checkout_url,
        });
      }
      return apiError("PAYMENT_ALREADY_INITIATED", "A payment attempt already exists for this reservation. Check its status before trying again.", 409);
    }
    const { data: transaction, error: transactionError } = await admin
      .from("payment_transactions")
      .insert({
        order_id: orderId,
        provider: "pesapal",
        provider_reference: providerReference,
        amount_ugx: order.total_paid_ugx,
        status: "initiated",
        kind: "ticket_sale",
        provider_transaction_id: null,
        settlement_status: "pesapal_pending_settlement",
        callback_payload: null,
        confirmed_at: null,
        replacement_id: null,
      })
      .select("id")
      .single();
    if (transactionError || !transaction) {
      return apiError("PAYMENT_INITIATION_FAILED", "The payment record could not be created.", 503);
    }
    try {
      const callbackOrigin = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
      const callbackUrl = new URL("/api/v1/webhooks/pesapal", callbackOrigin).toString();
      const cancellationUrl = getPasiPayOrderRedirectUrl(request, order.order_reference);
      if (!callbackUrl || !cancellationUrl) throw new Error("A valid Pesapal callback URL could not be prepared.");
      const checkout = await submitPesapalOrder({
        reference: providerReference,
        amountUgx: order.total_paid_ugx,
        description: `${event.name} ticket purchase`,
        callbackUrl,
        cancellationUrl,
        phone: order.buyer_phone_e164,
        buyerName: order.buyer_name,
      });
      const { error: pendingPaymentError } = await admin
        .from("payment_transactions")
        .update({
          status: "pending",
          provider_transaction_id: checkout.trackingId,
          provider_checkout_url: checkout.redirectUrl,
        })
        .eq("id", transaction.id);
      if (pendingPaymentError) return apiError("PAYMENT_STATE_UPDATE_FAILED", "Pesapal created a checkout, but its transaction reference could not be saved.", 503);
      return apiSuccess({
        order_id: orderId,
        provider_reference: providerReference,
        status: "pending",
        expires_at: order.expires_at,
        authorization_url: checkout.redirectUrl,
      });
    } catch (error) {
      const { error: failedPaymentError } = await admin
        .from("payment_transactions").update({ status: "failed" }).eq("id", transaction.id);
      if (failedPaymentError) return apiError("PAYMENT_STATE_UPDATE_FAILED", "The unsuccessful payment attempt could not be recorded.", 503);
      const status = error instanceof PesapalRequestError ? error.status : null;
      console.error("Pesapal checkout submission failed", {
        request_id: requestId(request),
        payment_id: transaction.id,
        upstream_status: status,
      });
      return apiError("PAYMENT_INITIATION_FAILED", "Pesapal checkout could not be started.", 502);
    }
  }

  if (
    path[0] === "public" &&
    path[1] === "orders" &&
    path.length === 3 &&
    method === "GET"
  ) {
    const limited = await enforceRateLimit(request, "public-order-status", 120, 900, path[2]);
    if (limited) return limited;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_public_order_status", { p_reference: path[2] });
    if (error) return apiError("ORDER_STATUS_UNAVAILABLE", "Order status could not be loaded.", 503);
    if (!data?.length) return apiError("ORDER_NOT_FOUND", "The order reference is invalid or unavailable.", 404);
    if (data[0].status === "pending" && pesapalIsConfigured()) {
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side payment processing is not configured.");
      const { data: payment, error: paymentError } = await admin.from("payment_transactions")
        .select("id, order_id, provider_reference, amount_ugx, provider_transaction_id, kind, status")
        .eq("provider", "pesapal")
        .eq("provider_reference", path[2])
        .in("status", ["initiated", "pending", "succeeded"])
        .maybeSingle();
      if (paymentError) return apiError("PAYMENT_LOOKUP_FAILED", "The Pesapal transaction could not be loaded.", 503);
      if (payment?.provider_transaction_id && payment.status !== "succeeded") {
        try {
          await reconcilePesapalTransaction(admin, payment, payment.provider_transaction_id);
        } catch (error) {
          console.error("Pesapal order status reconciliation failed", {
            request_id: requestId(request),
            payment_id: payment.id,
            error: error instanceof Error ? error.message : "unknown_error",
          });
          return apiError("PAYMENT_STATUS_UNAVAILABLE", "Pesapal payment status could not be verified.", 503);
        }
        const { data: refreshed, error: refreshError } = await supabase.rpc(
          "get_public_order_status",
          { p_reference: path[2] },
        );
        if (refreshError || !refreshed?.[0]) {
          return apiError("ORDER_STATUS_UNAVAILABLE", "The updated order status could not be loaded.", 503);
        }
        return apiSuccess(refreshed[0]);
      }
    }
    return apiSuccess(data[0]);
  }

  if (method === "GET" && key === "/organizer/dashboard") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const statuses = ["draft", "active", "suspended", "completed", "cancelled"] as const;
    const [eventCounts, ledger] = await Promise.all([
      Promise.all(statuses.map((status) =>
        auth.context.supabase
          .from("events")
          .select("id", { count: "exact", head: true })
          .eq("organizer_id", auth.context.user.id)
          .eq("status", status)
      )),
      auth.context.supabase.rpc("get_ledger_totals", { p_event_id: null }),
    ]);
    if (eventCounts.some((result) => result.error) || ledger.error) {
      return apiError("DASHBOARD_UNAVAILABLE", "Organizer dashboard data could not be loaded.", 503);
    }
    const totals = Object.fromEntries((ledger.data ?? []).map((row) => [row.entry_type, row.total_ugx]));
    return apiSuccess({
      event_counts: Object.fromEntries(statuses.map((status, index) => [status, eventCounts[index].count ?? 0])),
      ledger_totals_ugx: totals,
    });
  }

  if (key === "/organizer/payout-account" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const { data, error } = await auth.context.supabase
      .from("organizer_payout_accounts")
      .select("legal_entity_type, legal_name, kyc_status, payout_destination_status, payout_country, payout_destination_type, payout_bank_code, payout_account_masked, verified_at")
      .eq("organizer_id", auth.context.user.id)
      .maybeSingle();
    if (error) return apiError("PAYOUT_ACCOUNT_UNAVAILABLE", "Payout account details could not be loaded.", 503);
    return apiSuccess(data);
  }

  if (key === "/organizer/payout-destination" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "organizer-payout-destination-submit", 5, 3600, auth.context.user.id);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Secure payout-details storage is not configured.");

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return apiError("INVALID_PAYOUT_DETAILS", "Submit payout details as multipart form data.", 400);
    }

    const country = form.get("payout_country");
    const destinationType = form.get("payout_destination_type");
    const accountBank = form.get("payout_bank_code");
    const accountNumber = form.get("account_number");
    if ((country !== "UG" && country !== "NG")
      || typeof destinationType !== "string"
      || (destinationType !== "bank"
        && destinationType !== "mtn_momo"
        && destinationType !== "airtel_momo"
        && destinationType !== "paypal")
      || typeof accountBank !== "string"
      || typeof accountNumber !== "string") {
      return apiError("INVALID_PAYOUT_DETAILS", "Provide a country, destination type, and account details.", 400);
    }

    let normalized: ReturnType<typeof normalizePayoutDestination>;
    try {
      normalized = normalizePayoutDestination({
        country,
        destinationType,
        accountBank,
        accountNumber,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The payout details are invalid.";
      return apiError("INVALID_PAYOUT_DETAILS", message, 400);
    }

    const { data: payout, error: payoutError } = await admin
      .from("organizer_payout_accounts")
      .select("id, kyc_status, payout_destination_status")
      .eq("organizer_id", auth.context.user.id)
      .maybeSingle();
    if (payoutError) return apiError("PAYOUT_STATUS_UNAVAILABLE", "Your payout status could not be checked.", 503);
    if (!payout) return apiError("KYC_REQUIRED", "Submit KYC before adding payout details.", 409);
    if (payout.kyc_status !== "pending" && payout.kyc_status !== "verified") {
      return apiError("KYC_NOT_READY", "Payout details can be submitted after KYC is submitted and before it is suspended or rejected.", 409);
    }
    if (payout.payout_destination_status === "pending" || payout.payout_destination_status === "verified") {
      return apiError("PAYOUT_DETAILS_ALREADY_SUBMITTED", "Your payout details have already been submitted and cannot be changed while pending or approved.", 409);
    }

    let encrypted: ReturnType<typeof encryptSensitiveValue>;
    try {
      encrypted = encryptSensitiveValue(normalized.accountNumber);
    } catch {
      return unavailable("Payout encryption is not configured correctly.");
    }

    const { data: updated, error: updateError } = await admin
      .from("organizer_payout_accounts")
      .update({
        payout_country: country,
        payout_destination_type: destinationType,
        payout_bank_code: normalized.accountBank,
        payout_account_masked: maskPayoutDestination(normalized.accountNumber, destinationType),
        payout_destination_ciphertext: encrypted.ciphertext,
        payout_destination_iv: encrypted.iv,
        payout_destination_auth_tag: encrypted.authTag,
        payout_destination_status: "pending",
      })
      .eq("organizer_id", auth.context.user.id)
      .in("payout_destination_status", ["not_submitted", "rejected"])
      .in("kyc_status", ["pending", "verified"])
      .select("id")
      .maybeSingle();
    if (updateError) return apiError("PAYOUT_DETAILS_SUBMISSION_FAILED", "Your payout details could not be submitted.", 503);
    if (!updated) return apiError("PAYOUT_DETAILS_ALREADY_SUBMITTED", "Your payout details have already been submitted and cannot be changed while pending or approved.", 409);

    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.context.user.id,
      action: "payout_destination_submitted",
      entity_type: "organizer_payout_account",
      entity_id: payout.id,
      metadata: {
        country,
        destination_type: destinationType,
        masked_destination: maskPayoutDestination(normalized.accountNumber, destinationType),
      },
      request_id: requestId(request),
    });
    if (auditError) return apiError("PAYOUT_DETAILS_AUDIT_FAILED", "Payout details were saved but could not be audit-logged.", 503);
    return apiSuccess({ status: "pending" }, 201);
  }

  if (key === "/organizer/event-media" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "organizer-event-media-upload", 30, 3600, auth.context.user.id);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side event media storage is not configured.");

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return apiError("INVALID_EVENT_MEDIA", "Submit event media as multipart form data.", 400);
    }

    const kind = form.get("kind");
    const file = form.get("file");
    if (kind !== "banner" && kind !== "gallery") {
      return apiError("INVALID_EVENT_MEDIA_KIND", "Choose a valid event media type.", 400);
    }
    if (!(file instanceof File) || file.size === 0) {
      return apiError("EVENT_MEDIA_REQUIRED", "Choose a JPEG or PNG image.", 400);
    }
    if (file.size > 5 * 1024 * 1024) {
      return apiError("EVENT_MEDIA_TOO_LARGE", "Each event image must be no larger than 5 MB.", 400);
    }
    if (file.type !== "image/jpeg" && file.type !== "image/png") {
      return apiError("INVALID_EVENT_MEDIA_TYPE", "Only JPEG and PNG images are accepted.", 400);
    }

    let bytes: Buffer;
    try {
      bytes = sanitizeKycFile(file.type, new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The image could not be validated.";
      return apiError("INVALID_EVENT_MEDIA", message, 400);
    }

    const extension = file.type === "image/png" ? "png" : "jpg";
    const objectPath = `${auth.context.user.id}/${kind}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage
      .from("event-media")
      .upload(objectPath, bytes, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });
    if (uploadError) {
      return apiError("EVENT_MEDIA_UPLOAD_FAILED", "The event image could not be stored.", 503);
    }

    const { data: publicUrl } = admin.storage
      .from("event-media")
      .getPublicUrl(objectPath);
    return apiSuccess({ url: publicUrl.publicUrl });
  }

  if (key === "/organizer/event-media" && method === "DELETE") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const parsed = await readJsonObject(request);
    if (!parsed.ok) return apiError("INVALID_EVENT_MEDIA_DELETE", "Provide the stored image URL.", 400);
    const normalized = normalizeEventMediaUrl(parsed.value.url);
    if (!normalized.ok || !normalized.value) {
      return apiError("INVALID_EVENT_MEDIA_URL", "The stored image URL is invalid.", 400);
    }

    let objectPath: string;
    try {
      const mediaUrl = new URL(normalized.value);
      const prefix = "/storage/v1/object/public/event-media/";
      objectPath = decodeURIComponent(mediaUrl.pathname.slice(prefix.length));
    } catch {
      return apiError("INVALID_EVENT_MEDIA_URL", "The stored image URL is invalid.", 400);
    }
    if (!objectPath.startsWith(`${auth.context.user.id}/`)) {
      return apiError("EVENT_MEDIA_FORBIDDEN", "You cannot remove another organizer's image.", 403);
    }

    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side event media storage is not configured.");
    const { error: deleteError } = await admin.storage
      .from("event-media")
      .remove([objectPath]);
    if (deleteError) {
      return apiError("EVENT_MEDIA_DELETE_FAILED", "The stored image could not be removed.", 503);
    }
    return apiSuccess({ removed: true });
  }

  if (key === "/organizer/payout-account" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "organizer-kyc-submit", 5, 3600, auth.context.user.id);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side KYC storage is not configured.");

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return apiError("INVALID_KYC_SUBMISSION", "Submit KYC details as multipart form data.", 400);
    }

    const entityType = form.get("legal_entity_type");
    const legalName = form.get("legal_name");
    const nin = form.get("nin");
    const identityNumber = nin ?? form.get("identity_number");
    const normalizedName = typeof legalName === "string" ? legalName.trim() : "";
    const normalizedIdentity = typeof identityNumber === "string" ? identityNumber.trim() : "";
    if (entityType !== "individual" && entityType !== "registered_business") {
      return apiError("INVALID_LEGAL_ENTITY", "Choose a valid legal entity type.", 400);
    }
    if (!normalizedName || normalizedName.length > 200) {
      return apiError("INVALID_LEGAL_NAME", "Enter a valid legal name.", 400);
    }
    if (normalizedIdentity.length < 4 || normalizedIdentity.length > 64) {
      return apiError("INVALID_NIN", "Enter the organiser's valid NIN.", 400);
    }
    const documentTypes = [
      ["identity_document", "identity_document"],
      ["national_id_front", "national_id_front"],
      ["national_id_back", "national_id_back"],
      ["business_registration", "business_registration"],
      ["certificate_of_incorporation", "certificate_of_incorporation"],
    ] as const;
    const uploadedFiles: Array<{ docType: string; mimeType: string; bytes: Buffer }> = [];
    try {
      for (const [field, docType] of documentTypes) {
        const file = form.get(field);
        if (!(file instanceof File) || file.size === 0) continue;
        if (file.size > 5 * 1024 * 1024) {
          return apiError("KYC_DOCUMENT_TOO_LARGE", "Each document must be no larger than 5 MB.", 400);
        }
        const bytes = sanitizeKycFile(file.type, new Uint8Array(await file.arrayBuffer()));
        uploadedFiles.push({ docType, mimeType: file.type, bytes });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "A KYC document could not be validated.";
      return apiError("INVALID_KYC_DOCUMENT", message, 400);
    }
    const providedTypes = new Set(uploadedFiles.map((file) => file.docType));
    const hasNationalId = (providedTypes.has("national_id_front") && providedTypes.has("national_id_back"))
      || providedTypes.has("identity_document");
    const hasCertificate = providedTypes.has("certificate_of_incorporation")
      || providedTypes.has("business_registration");
    if (!hasNationalId
      || (entityType === "registered_business" && !hasCertificate)) {
      return apiError(
        "KYC_DOCUMENTS_REQUIRED",
        entityType === "registered_business"
          ? "Upload the organiser's National ID front and back and certificate of incorporation."
          : "Upload the organiser's National ID front and back.",
        400,
      );
    }

    const { data: existingPayout, error: existingPayoutError } = await admin
      .from("organizer_payout_accounts")
      .select("kyc_status")
      .eq("organizer_id", auth.context.user.id)
      .maybeSingle();
    if (existingPayoutError) return apiError("KYC_STATUS_UNAVAILABLE", "Existing KYC status could not be checked.", 503);
    if (existingPayout?.kyc_status === "verified" || existingPayout?.kyc_status === "suspended") {
      return apiError("KYC_SUBMISSION_LOCKED", "Contact support to update an approved or suspended KYC record.", 409);
    }

    const maskedEntityNumber = `****${normalizedIdentity.slice(-4)}`;
    let identityEncrypted: ReturnType<typeof encryptSensitiveValue>;
    try {
      identityEncrypted = encryptSensitiveValue(normalizedIdentity);
    } catch {
      return unavailable("KYC encryption is not configured correctly.");
    }

    const submissionId = randomUUID();
    const extensionForMime: Record<string, string> = {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
    };
    const uploadedPaths: string[] = [];
    const documentRows = [];
    for (const document of uploadedFiles) {
      const objectPath = `${auth.context.user.id}/${submissionId}/${document.docType}_${randomUUID()}.${extensionForMime[document.mimeType]}`;
      const { error: storageError } = await admin.storage
        .from("kyc-documents")
        .upload(objectPath, document.bytes, { contentType: document.mimeType, upsert: false });
      if (storageError) {
        if (uploadedPaths.length) await admin.storage.from("kyc-documents").remove(uploadedPaths);
        return apiError("KYC_UPLOAD_FAILED", "A KYC document could not be stored securely.", 503);
      }
      uploadedPaths.push(objectPath);
      documentRows.push({
        organizer_id: auth.context.user.id,
        submission_id: submissionId,
        doc_type: document.docType,
        object_path: objectPath,
        mime_type: document.mimeType,
        byte_size: document.bytes.length,
        status: "submitted" as const,
      });
    }

    const { error: payoutUpsertError } = await admin
      .from("organizer_payout_accounts")
      .upsert({
        organizer_id: auth.context.user.id,
        legal_entity_type: entityType,
        legal_name: normalizedName,
        nin_or_reg_number: maskedEntityNumber,
        ura_tin: null,
        kyc_status: "pending",
        identity_number_ciphertext: identityEncrypted.ciphertext,
        identity_number_iv: identityEncrypted.iv,
        identity_number_auth_tag: identityEncrypted.authTag,
        ura_tin_ciphertext: null,
        ura_tin_iv: null,
        ura_tin_auth_tag: null,
        kyc_submitted_at: new Date().toISOString(),
        kyc_closed_at: null,
        kyc_retention_until: null,
      }, { onConflict: "organizer_id" });
    if (payoutUpsertError) {
      await admin.storage.from("kyc-documents").remove(uploadedPaths);
      return apiError("KYC_SUBMISSION_FAILED", "The KYC submission could not be saved.", 503);
    }

    const { error: documentsError } = await admin.from("kyc_documents").insert(documentRows);
    if (documentsError) {
      await admin.storage.from("kyc-documents").remove(uploadedPaths);
      return apiError("KYC_DOCUMENT_RECORD_FAILED", "KYC document metadata could not be saved.", 503);
    }
    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.context.user.id,
      action: "kyc_submitted",
      entity_type: "organizer_payout_account",
      entity_id: auth.context.user.id,
      metadata: { submission_id: submissionId, document_count: documentRows.length },
      request_id: requestId(request),
    });
    if (auditError) return apiError("KYC_AUDIT_FAILED", "The KYC submission could not be audit-logged.", 503);
    return apiSuccess({ status: "pending", submission_id: submissionId, uploaded_document_count: documentRows.length }, 201);
  }

  if (key === "/organizer/events" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("events")
      .select("id, name, venue, starts_at, status, gateway_fee_bearer, created_at", { count: "exact" })
      .eq("organizer_id", auth.context.user.id)
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("EVENTS_UNAVAILABLE", "Organizer events could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (key === "/organizer/events" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "organizer-event-create", 20, 3600, auth.context.user.id);
    if (limited) return limited;
    const idempotencyKey = request.headers.get("idempotency-key");
    if (!idempotencyKey || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return apiError("IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header with 16–128 safe characters.", 400);
    }
    const parsed = await readJsonObject(request);
    if (!parsed.ok) return apiError("INVALID_JSON", "Request body must be a JSON object.", 400);
    const input = normalizeEventInput(parsed.value);
    if (!input || !input.keyword || !input.category || !isEventStartDateAllowed(input.startsAt)) {
      return apiError("INVALID_EVENT", "Provide a future event date, valid category, fee bearer, and 1–20 unique ticket types.", 400);
    }
    const { data, error } = await auth.context.supabase.rpc("create_event_draft_idempotent", {
      p_name: input.name,
      p_description: typeof input.description === "string" ? input.description : null,
      p_venue: input.venue,
      p_starts_at: input.startsAt,
      p_gateway_fee_bearer: input.gatewayFeeBearer,
      p_keyword: input.keyword,
      p_category: input.category,
      p_banner_image_url: input.bannerImageUrl ?? null,
      p_additional_image_urls: input.additionalImageUrls ?? [],
      p_location_map_url: input.locationMapUrl ?? null,
      p_ticket_types: input.ticketTypes,
      p_idempotency_key: idempotencyKey,
    });
    if (error || !data) {
      console.error("Organizer event draft RPC failed", {
        request_id: requestId(request),
        error_code: error?.code ?? null,
      });
      return apiError("EVENT_CREATE_FAILED", "The event draft could not be created. Please try again.", 503);
    }
    return apiSuccess({ id: data, status: "draft" }, 201);
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 3 && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const eventId = path[2];
    if (!isUuid(eventId)) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const { data: event, error: eventError } = await auth.context.supabase
      .from("events")
      .select("id, organizer_id, name, description, venue, starts_at, status, gateway_fee_bearer, created_at, updated_at")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) return apiError("EVENT_UNAVAILABLE", "Event details could not be loaded.", 503);
    if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    const { data: ticketTypes, error: ticketsError } = await auth.context.supabase
      .from("ticket_types")
      .select("id, name, description, price_ugx, capacity, status")
      .eq("event_id", eventId)
      .order("created_at", { ascending: true });
    if (ticketsError) return apiError("TICKET_TYPES_UNAVAILABLE", "Ticket types could not be loaded.", 503);
    return apiSuccess({ ...event, ticket_types: ticketTypes ?? [] });
  }

  if (path[0] === "organizer" && path[1] === "events"
    && path.length === 4 && path[3] === "postponement" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const { data: latestRequest, error } = await auth.context.supabase
      .from("event_postponement_requests")
      .select("id, requested_starts_at, reason, status, created_at, reviewed_at, review_note")
      .eq("event_id", path[2])
      .eq("organizer_id", auth.context.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return apiError("POSTPONEMENT_UNAVAILABLE", "The postponement request status could not be loaded.", 503);
    return apiSuccess({ request: latestRequest });
  }

  if (path[0] === "organizer" && path[1] === "events"
    && path.length === 4 && path[3] === "postponement" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.starts_at !== "string"
      || typeof parsed.value.reason !== "string"
      || parsed.value.reason.trim().length < 10
      || parsed.value.reason.trim().length > 1000) {
      return apiError("INVALID_POSTPONEMENT", "Provide a new event date and a reason of 10–1,000 characters.", 400);
    }
    if (!isEventStartDateAllowed(parsed.value.starts_at)) {
      return apiError("INVALID_POSTPONEMENT_DATE", "Choose a new event date from tomorrow onward in Kampala time.", 400);
    }
    const limited = await enforceRateLimit(request, "organizer-event-postponement", 5, 3600, auth.context.user.id);
    if (limited) return limited;
    const { data, error } = await auth.context.supabase.rpc("request_event_postponement", {
      p_event_id: path[2],
      p_requested_starts_at: parsed.value.starts_at,
      p_reason: parsed.value.reason.trim(),
      p_request_id: requestId(request),
    });
    if (error) {
      const message = error.message.includes("pending")
        ? "This event already has a postponement request awaiting review."
        : "The postponement request could not be submitted. Only upcoming active events can be postponed.";
      return apiError("POSTPONEMENT_REQUEST_FAILED", message, 409);
    }
    return apiSuccess({ id: data, status: "pending" }, 201);
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 3 && method === "DELETE") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "organizer-event-delete", 5, 3600, auth.context.user.id);
    if (limited) return limited;
    const { error } = await auth.context.supabase.rpc("delete_organizer_event", {
      p_event_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) {
      const message = error.message.includes("ticket or financial records")
        ? "This event cannot be deleted because it has ticket orders or financial records."
        : error.message.includes("active events cannot be deleted")
          ? "Active events cannot be deleted. Suspend the event first, or wait until it has ended."
          : "The event could not be deleted. Check that it belongs to you and is eligible for deletion.";
      return apiError("EVENT_DELETE_FAILED", message, 409);
    }
    return apiSuccess({ id: path[2], deleted: true });
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 3 && method === "PATCH") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok) return apiError("INVALID_JSON", "Request body must be a JSON object.", 400);
    const input = normalizeEventInput(parsed.value);
    if (!input) return apiError("INVALID_EVENT", "Provide a valid event, fee bearer, and 1–20 unique ticket types.", 400);
    const { error } = await auth.context.supabase.rpc("update_event_draft", {
      p_event_id: path[2],
      p_name: input.name,
      p_description: typeof input.description === "string" ? input.description : null,
      p_venue: input.venue,
      p_starts_at: input.startsAt,
      p_gateway_fee_bearer: input.gatewayFeeBearer,
      p_ticket_types: input.ticketTypes,
    });
    if (error) return apiError("EVENT_UPDATE_FAILED", "Only an owned draft without completed sales can be updated.", 409);
    return apiSuccess({ id: path[2], status: "draft" });
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && ["activate", "suspend"].includes(path[3]) && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const oldStatus = path[3] === "activate" ? "draft" : "active";
    const newStatus = path[3] === "activate" ? "active" : "suspended";
    const { data, error } = await auth.context.supabase
      .from("events")
      .update({ status: newStatus })
      .eq("id", path[2])
      .eq("status", oldStatus)
      .select("id, status")
      .maybeSingle();
    if (error) return apiError("EVENT_STATUS_CHANGE_FAILED", "The event cannot change to that status. Activation requires verified KYC and an approved payout account.", 409);
    if (!data) {
      const { data: current, error: currentError } = await auth.context.supabase
        .from("events")
        .select("id, status")
        .eq("id", path[2])
        .maybeSingle();
      if (currentError) return apiError("EVENT_UNAVAILABLE", "The event status could not be checked.", 503);
      if (!current) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
      if (current.status === newStatus) return apiSuccess(current);
      return apiError("EVENT_NOT_FOUND", "The event is not in the required status.", 404);
    }
    return apiSuccess(data);
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "tickets" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("tickets")
      .select("id, ticket_type_id, status, created_at, used_at", { count: "exact" })
      .eq("event_id", path[2])
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("TICKETS_UNAVAILABLE", "Ticket records could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "transactions" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error } = await auth.context.supabase.rpc("get_payment_records", {
      p_event_id: path[2],
      p_limit: page.limit,
      p_offset: page.offset,
    });
    if (error) return apiError("TRANSACTIONS_UNAVAILABLE", "Payment records could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, { pagination: { ...page, next_offset: (data?.length ?? 0) === page.limit ? page.offset + page.limit : null } });
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "revenue" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const { data, error } = await auth.context.supabase.rpc("get_event_revenue", { p_event_id: path[2] });
    if (error) return apiError("REVENUE_UNAVAILABLE", "Event revenue data could not be loaded.", 503);
    return apiSuccess(data?.[0] ?? {
      gross_face_value_ugx: "0",
      platform_commission_ugx: "0",
      provider_fee_ugx: "0",
      organizer_net_allocated_ugx: "0",
      organizer_net_settled_ugx: "0",
    });
  }

  const isOrganizerUshersRoute = key === "/organizer/ushers" && method === "GET";
  const isLegacyEventUshersRoute = path[0] === "organizer"
    && path[1] === "events"
    && path.length === 4
    && path[3] === "ushers"
    && method === "GET";
  if (isOrganizerUshersRoute || isLegacyEventUshersRoute) {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (isLegacyEventUshersRoute) {
      if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
      const { data: event, error: eventError } = await auth.context.supabase
        .from("events")
        .select("id")
        .eq("id", path[2])
        .maybeSingle();
      if (eventError) return apiError("EVENT_UNAVAILABLE", "Event ownership could not be verified.", 503);
      if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    }
    const { data: organizerProfile, error: organizerProfileError } = await auth.context.supabase
      .from("profiles")
      .select("organizer_code")
      .eq("id", auth.context.user.id)
      .maybeSingle();
    if (organizerProfileError || !organizerProfile?.organizer_code) {
      return apiError("ORGANIZER_ID_UNAVAILABLE", "Your Organizer ID could not be loaded.", 503);
    }
    const { data, error } = await auth.context.supabase
      .from("usher_assignments")
      .select("id, usher_id, event_id, status, created_at")
      .eq("organizer_id", auth.context.user.id)
      .in("status", ["pending", "active", "revoked"])
      .is("event_id", null)
      .order("created_at", { ascending: false });
    if (error) return apiError("USHERS_UNAVAILABLE", "Usher assignments could not be loaded.", 503);
    const activeUsherIds = [...new Set((data ?? [])
      .filter((assignment) => assignment.status === "active")
      .map((assignment) => assignment.usher_id))];
    const { data: eventAssignments, error: eventAssignmentsError } = activeUsherIds.length
      ? await auth.context.supabase
        .from("usher_assignments")
        .select("usher_id, event_id")
        .eq("organizer_id", auth.context.user.id)
        .eq("status", "active")
        .in("usher_id", activeUsherIds)
        .not("event_id", "is", null)
      : { data: [], error: null };
    if (eventAssignmentsError) return apiError("USHERS_UNAVAILABLE", "Usher event access could not be loaded.", 503);
    const eventIdsByUsher = new Map<string, string[]>();
    for (const assignment of eventAssignments ?? []) {
      if (!assignment.event_id) continue;
      const eventIds = eventIdsByUsher.get(assignment.usher_id) ?? [];
      eventIds.push(assignment.event_id);
      eventIdsByUsher.set(assignment.usher_id, eventIds);
    }
    const { data: events, error: eventsError } = await auth.context.supabase
      .from("events")
      .select("id, name, starts_at, ends_at")
      .eq("organizer_id", auth.context.user.id)
      .eq("status", "active")
      .order("starts_at", { ascending: true });
    if (eventsError) return apiError("USHERS_UNAVAILABLE", "Active events could not be loaded.", 503);
    const now = Date.now();
    const activeEvents = (events ?? []).filter((event) => {
      const endTime = event.ends_at
        ? Date.parse(event.ends_at)
        : Date.parse(event.starts_at) + 12 * 60 * 60 * 1000;
      return Number.isFinite(endTime) && endTime > now;
    }).map(({ id, name, starts_at }) => ({ id, name, starts_at }));
    const admin = createAdminClient();
    if (!admin) return unavailable("Usher assignments require server-side Supabase administration to be configured.");
    const usherIds = [...new Set((data ?? []).map((assignment) => assignment.usher_id))];
    const { data: profiles, error: profilesError } = usherIds.length
      ? await admin.from("profiles").select("id, full_name, status").in("id", usherIds)
      : { data: [], error: null };
    if (profilesError) return apiError("USHERS_UNAVAILABLE", "Usher profile details could not be loaded.", 503);
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    return apiSuccess({
      organizer_code: organizerProfile.organizer_code,
      active_events: activeEvents,
      assignments: (data ?? []).map((assignment) => ({
        ...assignment,
        full_name: profileById.get(assignment.usher_id)?.full_name ?? "Usher",
        account_status: profileById.get(assignment.usher_id)?.status ?? "unknown",
        event_ids: eventIdsByUsher.get(assignment.usher_id) ?? [],
      })),
    });
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "ushers" && method === "POST") {
    return apiError("USHER_INVITATIONS_RETIRED", "Ushers create their own account with your Organizer ID. Review requests and assign active events from Organizer settings.", 410);
  }

  if (path[0] === "organizer" && path[1] === "ushers" && path.length === 4 && path[3] === "status" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ASSIGNMENT_ID", "The assignment ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || (parsed.value.status !== "active" && parsed.value.status !== "revoked")) {
      return apiError("INVALID_USHER_STATUS", "Choose whether to activate or deactivate this Usher.", 400);
    }
    const requestedEventIds = parsed.value.event_ids;
    let eventIds: string[] = [];
    if (parsed.value.status === "active") {
      if (!Array.isArray(requestedEventIds) || requestedEventIds.length === 0 || !requestedEventIds.every(isUuid)) {
        return apiError("INVALID_USHER_EVENTS", "Select one or more active events for this Usher.", 400);
      }
      eventIds = [...new Set(requestedEventIds)];
    }
    const limited = await enforceRateLimit(request, "usher-access-updates", 20, 3600, auth.context.user.id);
    if (limited) return limited;
    const { error } = await auth.context.supabase.rpc("set_organizer_usher_access", {
      p_assignment_id: path[2],
      p_status: parsed.value.status,
      p_event_ids: eventIds,
      p_request_id: requestId(request),
    });
    if (error) return apiError("USHER_ACCESS_UPDATE_FAILED", "The Usher access request could not be updated.", 409);
    return apiSuccess({
      assignment_id: path[2],
      status: parsed.value.status,
      event_ids: eventIds,
    });
  }

  if (path[0] === "organizer" && path[1] === "ushers" && path.length === 4 && path[3] === "revoke" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ASSIGNMENT_ID", "The assignment ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "usher-revocation", 20, 3600, auth.context.user.id);
    if (limited) return limited;
    const { error } = await auth.context.supabase.rpc("revoke_organizer_usher", {
      p_assignment_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) return apiError("USHER_REVOCATION_FAILED", "The active usher assignment could not be revoked.", 409);
    return apiSuccess({ assignment_id: path[2], status: "revoked" });
  }

  if (key === "/usher/check-ins" && method === "POST") {
    const auth = await requireUser(usherRoles);
    if (!auth.ok) return auth.response;
    const limited = await enforceRateLimit(request, "usher-ticket-checks", 30, 60, auth.context.user.id);
    if (limited) return limited;
    const parsed = await readJsonObject(request);
    if (!parsed.ok ||
      typeof parsed.value.ticket_code !== "string" ||
      typeof parsed.value.event_id !== "string") {
      return apiError("INVALID_CHECK_IN", "Provide a ticket code and event ID.", 400);
    }
    const ticketCode = parsed.value.ticket_code.trim();
    const eventId = parsed.value.event_id;
    if (!ticketCode || ticketCode.length > 128 || !isUuid(eventId)) {
      return apiError("INVALID_CHECK_IN", "The ticket code or event ID is invalid.", 400);
    }
    if (parsed.value.method === "qr") {
      const { data, error } = await auth.context.supabase.rpc("check_ticket_qr", {
        p_ticket_code: ticketCode,
        p_event_id: eventId,
        p_request_id: requestId(request),
      });
      if (error) return apiError("CHECK_IN_UNAVAILABLE", "QR ticket verification could not be completed. Retry without marking the ticket as used.", 503);
      if (!data?.length) return apiError("CHECK_IN_UNAVAILABLE", "QR ticket verification returned no result.", 503);
      const check = data[0];
      if (check.result === "unauthorized") return apiError("EVENT_NOT_ASSIGNED", "You are not assigned to check tickets for this event.", 403);
      return apiSuccess({
        ticket_id: check.ticket_id,
        event_id: check.event_id,
        ticket_type: check.ticket_type_name,
        result: check.result,
      });
    }
    if (typeof parsed.value.security_code !== "string") {
      return apiError("INVALID_CHECK_IN", "Provide the attendee's six-digit security code.", 400);
    }
    const securityCode = parsed.value.security_code;
    if (!/^[0-9]{6}$/.test(securityCode)) {
      return apiError("INVALID_SECURITY_CODE", "Enter the six-digit attendee security code.", 400);
    }
    const { data, error } = await auth.context.supabase.rpc("check_ticket_with_code", {
      p_ticket_code: ticketCode,
      p_event_id: eventId,
      p_security_code: securityCode,
    });
    if (error) return apiError("CHECK_IN_UNAVAILABLE", "Ticket verification could not be completed. Retry without marking the ticket as used.", 503);
    if (!data?.length) return apiError("CHECK_IN_UNAVAILABLE", "Ticket verification returned no result.", 503);
    const check = data[0];
    if (check.result === "security_code_locked") {
      return apiError("SECURITY_CODE_RATE_LIMITED", "Too many security-code attempts. Wait 15 minutes before trying again.", 429);
    }
    if (check.result === "security_code_mismatch") {
      return apiSuccess({ security_code_matches: false, result: "invalid" });
    }
    if (check.result === "not_found") {
      return apiSuccess({ security_code_matches: false, result: "not_found" });
    }
    if (check.result === "unauthorized") return apiError("EVENT_NOT_ASSIGNED", "You are not assigned to check tickets for this event.", 403);
    return apiSuccess({
      ticket_id: check.ticket_id,
      event_id: check.event_id,
      ticket_type: check.ticket_type_name,
      result: check.result,
      security_code_matches: check.security_code_matches,
    });
  }

  if (path[0] === "usher" && path[1] === "events" && path.length === 4 && path[3] === "check-ins" && method === "GET") {
    const auth = await requireUser(usherRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("check_ins")
      .select("id, ticket_id, result, created_at", { count: "exact" })
      .eq("event_id", path[2])
      .eq("usher_id", auth.context.user.id)
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("CHECK_INS_UNAVAILABLE", "Check-in records could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (key === "/usher/password/change" && method === "POST") {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return apiError("UNAUTHENTICATED", "Sign in to change your password.", 401);
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role, status")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) return apiError("PROFILE_UNAVAILABLE", "Your account profile could not be loaded.", 503);
    if (!profile || profile.role !== "usher" || profile.status !== "active") {
      return apiError("FORBIDDEN", "An active Usher account is required.", 403);
    }
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.password !== "string" || parsed.value.password.length < 10) {
      return apiError("INVALID_PASSWORD", "Use a password with at least 10 characters.", 400);
    }
    const { error: passwordError } = await supabase.auth.updateUser({ password: parsed.value.password });
    if (passwordError) return apiError("PASSWORD_CHANGE_FAILED", "The password could not be changed.", 400);
    const { error: completeError } = await supabase.rpc("complete_password_change");
    if (completeError) return apiError("ACCOUNT_SETUP_INCOMPLETE", "The password changed, but account setup could not be completed. Contact support.", 503);
    return apiSuccess({ password_changed: true });
  }

  if (method === "GET" && key === "/admin/dashboard") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const statuses = ["draft", "active", "suspended", "completed", "cancelled"] as const;
    const [eventCounts, payments, ledger] = await Promise.all([
      Promise.all(statuses.map((status) =>
        auth.context.supabase.from("events").select("id", { count: "exact", head: true }).eq("status", status)
      )),
      auth.context.supabase.from("payment_transactions").select("id", { count: "exact", head: true }),
      auth.context.supabase.rpc("get_ledger_totals", { p_event_id: null }),
    ]);
    if (eventCounts.some((result) => result.error) || payments.error || ledger.error) {
      return apiError("DASHBOARD_UNAVAILABLE", "Platform dashboard data could not be loaded.", 503);
    }
    const totalEvents = eventCounts.reduce((total, result) => total + (result.count ?? 0), 0);
    return apiSuccess({
      event_counts: Object.fromEntries(statuses.map((status, index) => [status, eventCounts[index].count ?? 0])),
      total_events: totalEvents,
      total_payment_transactions: payments.count ?? 0,
      ledger_totals_ugx: Object.fromEntries((ledger.data ?? []).map((row) => [row.entry_type, row.total_ugx])),
    });
  }

  if (method === "GET" && key === "/admin/organizers") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data: profiles, error, count } = await auth.context.supabase
      .from("profiles")
      .select("id, full_name, status, created_at", { count: "exact" })
      .eq("role", "organizer")
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("ORGANIZERS_UNAVAILABLE", "Organizer records could not be loaded.", 503);
    const ids = (profiles ?? []).map((profile) => profile.id);
    const { data: payouts, error: payoutError } = ids.length
      ? await auth.context.supabase.from("organizer_payout_accounts").select("organizer_id, kyc_status").in("organizer_id", ids)
      : { data: [], error: null };
    if (payoutError) return apiError("ORGANIZERS_UNAVAILABLE", "Organizer KYC status could not be loaded.", 503);
    const kyc = new Map((payouts ?? []).map((account) => [account.organizer_id, account.kyc_status]));
    return apiSuccess((profiles ?? []).map((profile) => ({
      ...profile,
      kyc_status: kyc.get(profile.id) ?? "not_started",
    })), 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (method === "GET" && key === "/admin/events") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("events")
      .select("id, organizer_id, name, starts_at, status, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("EVENTS_UNAVAILABLE", "Platform events could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (method === "GET" && key === "/admin/event-postponements") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const admin = createAdminClient();
    if (!admin) return unavailable("Event postponement review is not configured.");
    const { data: requests, error } = await admin
      .from("event_postponement_requests")
      .select("id, event_id, organizer_id, previous_starts_at, requested_starts_at, reason, status, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) return apiError("POSTPONEMENTS_UNAVAILABLE", "Postponement requests could not be loaded.", 503);
    const eventIds = [...new Set((requests ?? []).map((item) => item.event_id))];
    const organizerIds = [...new Set((requests ?? []).map((item) => item.organizer_id))];
    const [eventsResult, profilesResult] = await Promise.all([
      eventIds.length
        ? admin.from("events").select("id, name, venue, status, starts_at, ends_at").in("id", eventIds)
        : Promise.resolve({ data: [], error: null }),
      organizerIds.length
        ? admin.from("profiles").select("id, full_name").in("id", organizerIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (eventsResult.error || profilesResult.error) {
      return apiError("POSTPONEMENTS_UNAVAILABLE", "Event details for postponement requests could not be loaded.", 503);
    }
    const eventById = new Map((eventsResult.data ?? []).map((event) => [event.id, event]));
    const organizerById = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
    return apiSuccess((requests ?? []).map((item) => ({
      ...item,
      event: eventById.get(item.event_id) ?? null,
      organizer_name: organizerById.get(item.organizer_id)?.full_name ?? "Organizer",
    })));
  }

  if (path[0] === "admin" && path[1] === "event-postponements" && path.length === 3 && method === "PATCH") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_POSTPONEMENT_ID", "The postponement request ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok
      || (parsed.value.decision !== "approved" && parsed.value.decision !== "rejected")
      || (parsed.value.review_note !== undefined
        && typeof parsed.value.review_note !== "string")
      || (typeof parsed.value.review_note === "string" && parsed.value.review_note.length > 1000)) {
      return apiError("INVALID_POSTPONEMENT_REVIEW", "Choose approve or reject and provide no more than 1,000 characters of review notes.", 400);
    }
    const limited = await enforceRateLimit(request, "admin-event-postponement-review", 20, 3600, auth.context.user.id);
    if (limited) return limited;
    const { error } = await auth.context.supabase.rpc("review_event_postponement", {
      p_postponement_id: path[2],
      p_decision: parsed.value.decision,
      p_review_note: typeof parsed.value.review_note === "string" ? parsed.value.review_note : "",
      p_request_id: requestId(request),
    });
    if (error) {
      const message = error.message.includes("pending postponement request")
        ? "This postponement request has already been reviewed."
        : "The postponement decision could not be saved. The event may no longer be eligible for the requested change.";
      return apiError("POSTPONEMENT_REVIEW_FAILED", message, 409);
    }
    return apiSuccess({ id: path[2], status: parsed.value.decision });
  }

  if (path[0] === "admin" && path[1] === "events" && path.length === 3 && method === "GET") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const { data: event, error } = await auth.context.supabase
      .from("events")
      .select("id, organizer_id, name, description, venue, starts_at, status")
      .eq("id", path[2])
      .maybeSingle();
    if (error) return apiError("EVENT_UNAVAILABLE", "Event details could not be loaded.", 503);
    if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    const [types, tickets, checkIns] = await Promise.all([
      auth.context.supabase.from("ticket_types").select("id, name, price_ugx, capacity, status").eq("event_id", path[2]),
      auth.context.supabase.from("tickets").select("id", { count: "exact", head: true }).eq("event_id", path[2]),
      auth.context.supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_id", path[2]),
    ]);
    if (types.error || tickets.error || checkIns.error) return apiError("EVENT_SUMMARY_UNAVAILABLE", "Event summary could not be loaded.", 503);
    return apiSuccess({
      ...event,
      ticket_types: types.data ?? [],
      ticket_count: tickets.count ?? 0,
      check_in_count: checkIns.count ?? 0,
    });
  }

  if (method === "GET" && key === "/admin/transactions") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error } = await auth.context.supabase.rpc("get_payment_records", {
      p_event_id: null,
      p_limit: page.limit,
      p_offset: page.offset,
    });
    if (error) return apiError("TRANSACTIONS_UNAVAILABLE", "Payment records could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, { pagination: { ...page, next_offset: (data?.length ?? 0) === page.limit ? page.offset + page.limit : null } });
  }

  if (method === "GET" && key === "/admin/tickets") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    let query = auth.context.supabase
      .from("tickets")
      .select("id, event_id, ticket_type_id, status, created_at, used_at", { count: "exact" })
      .order("created_at", { ascending: false });
    const eventId = url.searchParams.get("event_id");
    if (eventId) {
      if (!isUuid(eventId)) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
      query = query.eq("event_id", eventId);
    }
    const { data, error, count } = await query.range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("TICKETS_UNAVAILABLE", "Ticket records could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (method === "GET" && key === "/admin/notifications") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("system_notifications")
      .select("id, severity, category, event_id, message, status, created_at, resolved_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("NOTIFICATIONS_UNAVAILABLE", "Notifications could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (path[0] === "admin" && path[1] === "notifications" && path.length === 3 && method === "PATCH") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_NOTIFICATION_ID", "The notification ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || parsed.value.status !== "resolved") {
      return apiError("INVALID_NOTIFICATION_UPDATE", "Only notification resolution is supported.", 400);
    }
    const { error } = await auth.context.supabase.rpc("resolve_system_notification", {
      p_notification_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) return apiError("NOTIFICATION_UPDATE_FAILED", "The notification could not be resolved.", 409);
    return apiSuccess({ id: path[2], status: "resolved" });
  }

  if (method === "GET" && key === "/admin/audit-logs") {
    const auth = await requireUser(staffRoles);
    if (!auth.ok) return auth.response;
    const page = parsePage(url);
    if (!page) return apiError("INVALID_PAGINATION", "Use a limit from 1 to 100 and a non-negative offset.", 400);
    const { data, error, count } = await auth.context.supabase
      .from("audit_logs")
      .select("id, actor_id, action, entity_type, entity_id, metadata, created_at, request_id", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);
    if (error) return apiError("AUDIT_LOGS_UNAVAILABLE", "Audit history could not be loaded.", 503);
    return apiSuccess(data ?? [], 200, {
      pagination: { ...page, total: count ?? 0, next_offset: (count ?? 0) > page.offset + page.limit ? page.offset + page.limit : null },
    });
  }

  if (method === "GET" && key === "/chief-admin/admins") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    const { data, error } = await auth.context.supabase
      .from("profiles")
      .select("id, full_name, status, created_at")
      .in("role", ["admin", "chief_admin"])
      .order("created_at", { ascending: false });
    if (error) return apiError("ADMINS_UNAVAILABLE", "Admin accounts could not be loaded.", 503);
    return apiSuccess(data ?? []);
  }

  if (key === "/chief-admin/admins" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.email !== "string") {
      return apiError("INVALID_ADMIN_PROMOTION", "Provide the email address of a registered account.", 400);
    }
    const email = parsed.value.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError("INVALID_ADMIN_PROMOTION", "Provide a valid registered email address.", 400);
    }
    const limited = await enforceRateLimit(request, "admin-role-promotions", 10, 3600, auth.context.user.id);
    if (limited) return limited;
    const { data: promotedId, error } = await auth.context.supabase.rpc("promote_registered_admin", {
      p_email: email,
      p_request_id: requestId(request),
    });
    if (error) {
      if (error.message === "registered account not found") {
        return apiError("REGISTERED_ACCOUNT_NOT_FOUND", "No registered account was found for that email address.", 404);
      }
      if (error.message === "account is already an Admin" || error.message === "account is already a Chief Admin") {
        return apiError("ACCOUNT_ALREADY_HAS_ADMIN_ROLE", error.message, 409);
      }
      if (error.message === "cannot promote own account") {
        return apiError("CANNOT_PROMOTE_SELF", "A Chief Admin cannot promote their own account.", 409);
      }
      return apiError("ADMIN_PROMOTION_FAILED", "The registered account could not be promoted to Admin.", 409);
    }
    return apiSuccess({ id: promotedId, role: "admin" });
  }

  if (method === "GET" && key === "/chief-admin/event-payouts") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    const { data, error } = await auth.context.supabase.rpc("get_event_payout_candidates");
    if (error) return apiError("PAYOUT_CANDIDATES_UNAVAILABLE", "Eligible event payouts could not be loaded.", 503);
    const { data: awaiting, error: awaitingError } = await auth.context.supabase
      .from("event_payouts")
      .select("id, event_id, organizer_id, payout_amount_ugx, pesapal_fee_ugx, pesapal_settlement_reference, organizer_transfer_reference, status, requested_by")
      .in("status", ["awaiting_second_confirmation", "approved"])
      .order("requested_at", { ascending: true });
    if (awaitingError) return apiError("PAYOUTS_UNAVAILABLE", "Pending payout confirmations could not be loaded.", 503);
    const { data: payoutRequests, error: payoutRequestsError } = await auth.context.supabase
      .from("organizer_payout_requests")
      .select("id, event_id, organizer_id, requested_at")
      .order("requested_at", { ascending: true });
    if (payoutRequestsError) return apiError("PAYOUT_REQUESTS_UNAVAILABLE", "Organizer withdrawal requests could not be loaded.", 503);
    const eventIds = [...new Set((payoutRequests ?? []).map((payoutRequest) => payoutRequest.event_id))];
    const organizerIds = [...new Set((payoutRequests ?? []).map((payoutRequest) => payoutRequest.organizer_id))];
    const [eventsResult, profilesResult, existingPayoutsResult] = await Promise.all([
      eventIds.length
        ? auth.context.supabase.from("events").select("id, name, starts_at, ends_at").in("id", eventIds)
        : Promise.resolve({ data: [], error: null }),
      organizerIds.length
        ? auth.context.supabase.from("profiles").select("id, full_name").in("id", organizerIds)
        : Promise.resolve({ data: [], error: null }),
      eventIds.length
        ? auth.context.supabase.from("event_payouts").select("event_id").in("event_id", eventIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (eventsResult.error || profilesResult.error || existingPayoutsResult.error) {
      return apiError("PAYOUT_REQUESTS_UNAVAILABLE", "Withdrawal request details could not be loaded.", 503);
    }
    const eventById = new Map((eventsResult.data ?? []).map((event) => [event.id, event]));
    const profileById = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
    const payoutEventIds = new Set((existingPayoutsResult.data ?? []).map((payout) => payout.event_id));
    const openPayoutRequests = (payoutRequests ?? [])
      .filter((payoutRequest) => !payoutEventIds.has(payoutRequest.event_id));
    const organizerRequests = openPayoutRequests.flatMap((payoutRequest) => {
      const event = eventById.get(payoutRequest.event_id);
      const profile = profileById.get(payoutRequest.organizer_id);
      if (!event || !profile) return [];
      return [{
        id: payoutRequest.id,
        event_id: payoutRequest.event_id,
        event_name: event.name,
        event_ended_at: event.ends_at
          ?? new Date(Date.parse(event.starts_at) + 12 * 60 * 60 * 1000).toISOString(),
        organizer_id: payoutRequest.organizer_id,
        organizer_name: profile.full_name,
        requested_at: payoutRequest.requested_at,
      }];
    });
    if (organizerRequests.length !== openPayoutRequests.length) {
      return apiError("PAYOUT_REQUESTS_UNAVAILABLE", "A withdrawal request refers to an unavailable event.", 503);
    }
    return apiSuccess({
      candidates: data ?? [],
      awaiting_confirmation: awaiting ?? [],
      organizer_requests: organizerRequests,
    });
  }

  if (path[0] === "organizer" && path[1] === "events"
    && path.length === 4 && path[3] === "payout-request" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "organizer-payout-request", 5, 3600, auth.context.user.id);
    if (limited) return limited;

    const { data, error } = await auth.context.supabase.rpc("request_organizer_event_payout", {
      p_event_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) {
      const knownErrors: Record<string, string> = {
        event_not_eligible_for_payout: "A withdrawal request is available only after the event has ended.",
        event_has_unresolved_payments: "The event still has unresolved payments. Request a withdrawal after payment reconciliation.",
        organizer_payout_destination_unverified: "Complete KYC and payout setup before requesting a withdrawal.",
        no_organizer_revenue: "There is no organizer revenue available to withdraw for this event.",
        payout_already_in_progress: "A payout is already in progress for this event.",
      };
      const knownMessage = Object.entries(knownErrors)
        .find(([code]) => error.message.includes(code))?.[1];
      if (error.code === "23505") {
        return apiError("PAYOUT_REQUEST_EXISTS", "A withdrawal request already exists for this event.", 409);
      }
      if (knownMessage) return apiError("PAYOUT_REQUEST_NOT_AVAILABLE", knownMessage, 409);
      return apiError("PAYOUT_REQUEST_FAILED", "The withdrawal request could not be recorded.", 503);
    }
    return apiSuccess({ payout_request_id: data, status: "requested" }, 201);
  }

  if (key === "/chief-admin/event-payouts" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    const parsed = await readJsonObject(request);
    if (!parsed.ok
      || typeof parsed.value.event_id !== "string"
      || !isUuid(parsed.value.event_id)
      || typeof parsed.value.pesapal_fee_ugx !== "number"
      || !Number.isSafeInteger(parsed.value.pesapal_fee_ugx)
      || typeof parsed.value.pesapal_settlement_reference !== "string") {
      return apiError("INVALID_PAYOUT_REQUEST", "Provide a valid event, reconciled Pesapal fee, and settlement statement reference.", 400);
    }
    const { data, error } = await auth.context.supabase.rpc("request_event_payout", {
      p_event_id: parsed.value.event_id,
      p_pesapal_fee_ugx: parsed.value.pesapal_fee_ugx,
      p_pesapal_settlement_reference: parsed.value.pesapal_settlement_reference,
      p_request_id: requestId(request),
    });
    if (error) return apiError("PAYOUT_REQUEST_FAILED", error.message || "The payout request could not be recorded.", 409);
    return apiSuccess({ payout_id: data, status: "awaiting_second_confirmation" }, 201);
  }

  if (path[0] === "chief-admin" && path[1] === "event-payouts"
    && path.length === 4 && path[3] === "confirm" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_PAYOUT_ID", "The payout ID is invalid.", 400);
    const { error } = await auth.context.supabase.rpc("confirm_event_payout", {
      p_payout_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) return apiError("PAYOUT_CONFIRMATION_FAILED", error.message || "The second-person payout confirmation failed.", 409);
    return apiSuccess({ payout_id: path[2], status: "approved" });
  }

  if (path[0] === "chief-admin" && path[1] === "event-payouts"
    && path.length === 4 && path[3] === "complete" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_PAYOUT_ID", "The payout ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.organizer_transfer_reference !== "string") {
      return apiError("INVALID_PAYOUT_COMPLETION", "Provide the completed bank or Mobile Money transfer reference.", 400);
    }
    const { error } = await auth.context.supabase.rpc("complete_event_payout", {
      p_payout_id: path[2],
      p_organizer_transfer_reference: parsed.value.organizer_transfer_reference,
      p_request_id: requestId(request),
    });
    if (error) return apiError("PAYOUT_COMPLETION_FAILED", error.message || "The completed payout could not be recorded.", 409);
    return apiSuccess({ payout_id: path[2], status: "paid" });
  }

  if (path[0] === "chief-admin" && path[1] === "admins" && path.length === 3 && method === "DELETE") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ADMIN_ID", "The Admin ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "admin-role-removals", 10, 3600, auth.context.user.id);
    if (limited) return limited;
    const { data: restoredRole, error } = await auth.context.supabase.rpc("remove_admin_role", {
      p_admin_id: path[2],
      p_request_id: requestId(request),
    });
    if (error) {
      if (error.message === "Admin account not found") {
        return apiError("ADMIN_ACCOUNT_NOT_FOUND", "The Admin account could not be found.", 404);
      }
      if (error.message === "cannot remove own account") {
        return apiError("CANNOT_REMOVE_SELF", "A Chief Admin cannot remove their own account.", 409);
      }
      return apiError("ADMIN_ROLE_REMOVAL_FAILED", "The Admin role could not be removed.", 409);
    }
    return apiSuccess({ id: path[2], role: restoredRole });
  }

  if (path[0] === "chief-admin" && path[1] === "organizers" && path.length === 4 && path[3] === "kyc-files" && method === "GET") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ORGANIZER_ID", "The Organizer ID is invalid.", 400);
    const admin = createAdminClient();
    if (!admin) return unavailable("Private KYC document access is not configured.");
    const { data: documents, error: documentsError } = await admin
      .from("kyc_documents")
      .select("id, doc_type, status, submitted_at, object_path")
      .eq("organizer_id", path[2])
      .neq("status", "purged")
      .order("submitted_at", { ascending: false });
    if (documentsError) return apiError("KYC_DOCUMENTS_UNAVAILABLE", "KYC documents could not be loaded.", 503);
    const reviewedDocuments = [];
    for (const document of documents ?? []) {
      const { data: signed, error: signedError } = await admin.storage
        .from("kyc-documents")
        .createSignedUrl(document.object_path, 300);
      if (signedError || !signed?.signedUrl) {
        return apiError("KYC_DOCUMENT_SIGNING_FAILED", "A five-minute document review URL could not be created.", 503);
      }
      reviewedDocuments.push({
        id: document.id,
        doc_type: document.doc_type,
        status: document.status,
        submitted_at: document.submitted_at,
        url: signed.signedUrl,
      });
    }
    if (reviewedDocuments.length) {
      const { error: auditError } = await admin.from("audit_logs").insert(reviewedDocuments.map((document) => ({
        actor_id: auth.context.user.id,
        action: "kyc_document_viewed",
        entity_type: "kyc_document",
        entity_id: document.id,
        metadata: { organizer_id: path[2], doc_type: document.doc_type },
        request_id: requestId(request),
      })));
      if (auditError) return apiError("KYC_REVIEW_AUDIT_FAILED", "Document access could not be audit-logged.", 503);
    }
    return apiSuccess({ documents: reviewedDocuments, expires_in_seconds: 300 });
  }

  if (path[0] === "chief-admin" && path[1] === "payments" && path.length === 4 && path[3] === "refund" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_PAYMENT_ID", "The payment transaction ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.reason !== "string" || parsed.value.reason.trim().length < 10) {
      return apiError("REFUND_REASON_REQUIRED", "Provide a plain-language refund reason of at least 10 characters.", 400);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side refund processing is not configured.");
    const { data: payment, error: paymentError } = await admin
      .from("payment_transactions")
      .select("id, order_id, provider, provider_transaction_id, provider_confirmation_code, provider_reference, amount_ugx, status, kind")
      .eq("id", path[2])
      .maybeSingle();
    if (paymentError) return apiError("PAYMENT_LOOKUP_FAILED", "The payment transaction could not be loaded.", 503);
    if (!payment || payment.provider !== "pesapal" || !payment.order_id
      || !payment.provider_confirmation_code || payment.kind !== "ticket_sale"
      || (payment.status !== "succeeded" && payment.status !== "disputed")) {
      return apiError("PAYMENT_NOT_REFUNDABLE", "Only confirmed Pesapal ticket-sale payments can be refunded.", 409);
    }
    if (Object.prototype.hasOwnProperty.call(parsed.value, "amount_ugx")
      && parsed.value.amount_ugx !== payment.amount_ugx) {
      return apiError("PARTIAL_REFUND_UNSUPPORTED", "Only full transaction refunds are supported.", 400);
    }

    const { data: existingRefund, error: existingRefundError } = await admin
      .from("payment_refund_requests")
      .select("id, status, provider_reference")
      .eq("payment_transaction_id", payment.id)
      .maybeSingle();
    if (existingRefundError) return apiError("REFUND_STATUS_UNAVAILABLE", "The existing refund request could not be checked.", 503);
    if (existingRefund) {
      if (existingRefund.status === "failed") {
        return apiError("REFUND_REQUIRES_MANUAL_REVIEW", "A prior refund attempt failed; review it before requesting another provider refund.", 409);
      }
      return apiSuccess({ refund_request_id: existingRefund.id, status: existingRefund.status, idempotent: true });
    }
    if (!pesapalRefundIsConfigured()) {
      return unavailable("Pesapal refund processing is not configured.");
    }
    const pesapalRefundUsername = process.env.PESAPAL_REFUND_USERNAME?.trim();
    if (!pesapalRefundUsername) return unavailable("Pesapal refund processing is not configured.");

    const { data: refundRequest, error: requestError } = await admin
      .from("payment_refund_requests")
      .insert({
        payment_transaction_id: payment.id,
        order_id: payment.order_id,
        requester_id: auth.context.user.id,
        amount_ugx: payment.amount_ugx,
        reason: parsed.value.reason.trim(),
        status: "pending",
      })
      .select("id")
      .single();
    if (requestError || !refundRequest) {
      return apiError("REFUND_REQUEST_FAILED", "The refund request could not be recorded.", 503);
    }

    let providerRefund: unknown;
    try {
      providerRefund = await requestPesapalRefund({
        confirmationCode: payment.provider_confirmation_code,
        amountUgx: payment.amount_ugx,
        username: pesapalRefundUsername,
        reason: parsed.value.reason.trim(),
      });
    } catch {
      const { error: failedError } = await admin
        .from("payment_refund_requests")
        .update({ status: "failed" })
        .eq("id", refundRequest.id);
      if (failedError) return apiError("REFUND_STATE_UPDATE_FAILED", "The failed refund request could not be recorded.", 503);
      return apiError("PROVIDER_REFUND_FAILED", "Pesapal did not accept the refund request.", 502);
    }
    if (!isRecord(providerRefund)) {
      const { error: failedError } = await admin
        .from("payment_refund_requests")
        .update({ status: "failed" })
        .eq("id", refundRequest.id);
      if (failedError) return apiError("REFUND_STATE_UPDATE_FAILED", "The failed refund request could not be recorded.", 503);
      return apiError("PROVIDER_REFUND_FAILED", "Pesapal did not accept the refund request.", 502);
    }
    const providerRefundData = isRecord(providerRefund.data) ? providerRefund.data : providerRefund;
    const providerRefundReference = typeof providerRefundData.refund_reference === "string"
      ? providerRefundData.refund_reference
      : typeof providerRefundData.reference === "string"
        ? providerRefundData.reference
        : null;
    const { error: submittedError } = await admin
      .from("payment_refund_requests")
      .update({ status: "submitted", provider_reference: providerRefundReference })
      .eq("id", refundRequest.id);
    if (submittedError) return apiError("REFUND_STATE_UPDATE_FAILED", "The accepted provider refund could not be recorded.", 503);
    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.context.user.id,
      action: "payment_refund_requested",
      entity_type: "payment_transaction",
      entity_id: payment.id,
      metadata: { refund_request_id: refundRequest.id, amount_ugx: payment.amount_ugx, reason: parsed.value.reason.trim() },
      request_id: requestId(request),
    });
    if (auditError) return apiError("REFUND_AUDIT_FAILED", "The accepted refund request could not be audit-logged.", 503);
    return apiSuccess({ refund_request_id: refundRequest.id, status: "submitted" }, 202);
  }

  if (path[0] === "chief-admin"
    && path[1] === "organizers"
    && path.length === 4
    && path[3] === "payout-destination"
    && method === "GET") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ORGANIZER_ID", "The Organizer ID is invalid.", 400);
    const limited = await enforceRateLimit(request, "chief-admin-payout-destination-review", 20, 3600, auth.context.user.id);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Payout review is not configured.");

    const { data: payout, error } = await admin.from("organizer_payout_accounts")
      .select("id, kyc_status, payout_destination_status, payout_country, payout_destination_type, payout_bank_code, payout_account_masked, payout_destination_ciphertext, payout_destination_iv, payout_destination_auth_tag")
      .eq("organizer_id", path[2])
      .maybeSingle();
    if (error) return apiError("PAYOUT_REVIEW_UNAVAILABLE", "Payout details could not be loaded.", 503);
    if (!payout) return apiError("PAYOUT_DETAILS_NOT_FOUND", "No payout details were submitted.", 404);
    if (payout.payout_destination_status !== "pending") {
      return apiError("PAYOUT_DETAILS_NOT_PENDING", "Only pending payout details can be reviewed.", 409);
    }
    if (payout.kyc_status !== "pending" && payout.kyc_status !== "verified") {
      return apiError("KYC_NOT_READY", "Resolve the Organizer's KYC status before reviewing payout details.", 409);
    }
    if (!payout.payout_destination_ciphertext || !payout.payout_destination_iv || !payout.payout_destination_auth_tag) {
      return apiError("PAYOUT_DETAILS_INCOMPLETE", "The submitted payout details are incomplete.", 409);
    }

    let accountNumber: string;
    try {
      accountNumber = decryptSensitiveValue({
        ciphertext: payout.payout_destination_ciphertext,
        iv: payout.payout_destination_iv,
        authTag: payout.payout_destination_auth_tag,
      });
    } catch {
      return unavailable("Payout details could not be securely decrypted.");
    }

    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.context.user.id,
      action: "payout_destination_review_opened",
      entity_type: "organizer_payout_account",
      entity_id: payout.id,
      metadata: { masked_destination: payout.payout_account_masked },
      request_id: requestId(request),
    });
    if (auditError) return apiError("PAYOUT_REVIEW_AUDIT_FAILED", "Payout details could not be audit-logged.", 503);

    return apiSuccess({
      country: payout.payout_country,
      destination_type: payout.payout_destination_type,
      bank_or_provider: payout.payout_bank_code,
      masked_destination: payout.payout_account_masked,
      destination_value: accountNumber,
    });
  }

  if (path[0] === "chief-admin"
    && path[1] === "organizers"
    && path.length === 4
    && path[3] === "payout-destination"
    && method === "PATCH") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ORGANIZER_ID", "The Organizer ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || (parsed.value.status !== "verified" && parsed.value.status !== "rejected")) {
      return apiError("INVALID_PAYOUT_REVIEW", "Choose approved or rejected for the payout details.", 400);
    }
    const reason = typeof parsed.value.reason === "string" ? parsed.value.reason.trim() : "";
    if (parsed.value.status === "rejected" && reason.length < 10) {
      return apiError("PAYOUT_REJECTION_REASON_REQUIRED", "Provide a reason of at least 10 characters for rejecting payout details.", 400);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Payout review is not configured.");

    const { data: payout, error: payoutError } = await admin.from("organizer_payout_accounts")
      .select("id, kyc_status")
      .eq("organizer_id", path[2])
      .eq("payout_destination_status", "pending")
      .maybeSingle();
    if (payoutError) return apiError("PAYOUT_REVIEW_UNAVAILABLE", "Payout details could not be loaded.", 503);
    if (!payout) return apiError("PAYOUT_DETAILS_NOT_PENDING", "Only pending payout details can be reviewed.", 409);
    if (payout.kyc_status !== "pending" && payout.kyc_status !== "verified") {
      return apiError("KYC_NOT_READY", "Resolve the Organizer's KYC status before reviewing payout details.", 409);
    }

    const { data: updated, error: updateError } = await admin.from("organizer_payout_accounts")
      .update({ payout_destination_status: parsed.value.status })
      .eq("organizer_id", path[2])
      .eq("payout_destination_status", "pending")
      .in("kyc_status", ["pending", "verified"])
      .select("id")
      .maybeSingle();
    if (updateError) return apiError("PAYOUT_REVIEW_UPDATE_FAILED", "The payout review decision could not be saved.", 503);
    if (!updated) return apiError("PAYOUT_DETAILS_NOT_PENDING", "Only pending payout details can be reviewed.", 409);

    const { error: auditError } = await admin.from("audit_logs").insert({
      actor_id: auth.context.user.id,
      action: parsed.value.status === "verified" ? "payout_destination_verified" : "payout_destination_rejected",
      entity_type: "organizer_payout_account",
      entity_id: payout.id,
      metadata: { reason: reason || null },
      request_id: requestId(request),
    });
    if (auditError) return apiError("PAYOUT_REVIEW_AUDIT_FAILED", "The payout review was saved but could not be audit-logged.", 503);
    return apiSuccess({ organizer_id: path[2], status: parsed.value.status });
  }

  if (path[0] === "chief-admin" && path[1] === "organizers" && path.length === 4 && path[3] === "kyc" && method === "PATCH") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ORGANIZER_ID", "The Organizer ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.status !== "string") {
      return apiError("INVALID_KYC_UPDATE", "Provide an allowed KYC status.", 400);
    }
    if (parsed.value.status !== "verified" && parsed.value.status !== "rejected" && parsed.value.status !== "suspended") {
      return apiError("INVALID_KYC_UPDATE", "Choose verified, rejected, or suspended.", 400);
    }
    const reason = typeof parsed.value.reason === "string" ? parsed.value.reason.trim() : "";
    if (parsed.value.status !== "verified" && reason.length < 10) {
      return apiError("KYC_REASON_REQUIRED", "Provide a plain-language review reason of at least 10 characters.", 400);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side KYC review is not configured.");

    if (parsed.value.status === "rejected" || parsed.value.status === "suspended") {
      const { error } = await auth.context.supabase.rpc("update_organizer_kyc_status", {
        p_organizer_id: path[2],
        p_status: parsed.value.status,
        p_request_id: requestId(request),
      });
      if (error) return apiError("KYC_UPDATE_FAILED", "The Organizer KYC status could not be updated.", 409);
      if (parsed.value.status === "rejected") {
        const purgeAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const { error: docsError } = await admin
          .from("kyc_documents")
          .update({
            status: "rejected",
            purge_at: purgeAt,
            reviewed_at: new Date().toISOString(),
            reviewed_by: auth.context.user.id,
            review_note: reason,
          })
          .eq("organizer_id", path[2])
          .neq("status", "purged");
        if (docsError) return apiError("KYC_DOCUMENT_REVIEW_FAILED", "The rejected document records could not be updated.", 503);
      }
      const { error: auditError } = await admin.from("audit_logs").insert({
        actor_id: auth.context.user.id,
        action: `kyc_${parsed.value.status}`,
        entity_type: "organizer_payout_account",
        entity_id: path[2],
        metadata: { reason },
        request_id: requestId(request),
      });
      if (auditError) return apiError("KYC_AUDIT_FAILED", "The KYC decision could not be audit-logged.", 503);
      return apiSuccess({ organizer_id: path[2], status: parsed.value.status });
    }

    if (method === "PATCH") {
      const { data: payout, error: payoutError } = await admin.from("organizer_payout_accounts")
        .select("id, legal_entity_type")
        .eq("organizer_id", path[2])
        .maybeSingle();
      if (payoutError) return apiError("KYC_ACCOUNT_UNAVAILABLE", "The Organizer payout details could not be loaded.", 503);
      if (!payout) return apiError("KYC_ACCOUNT_NOT_FOUND", "No Organizer KYC submission was found.", 404);
      const { data: documents, error: docsError } = await admin.from("kyc_documents")
        .select("id, doc_type, status, submission_id")
        .eq("organizer_id", path[2])
        .neq("status", "purged")
        .order("submitted_at", { ascending: false });
      if (docsError) return apiError("KYC_DOCUMENTS_UNAVAILABLE", "KYC documents could not be checked.", 503);
      const latestSubmissionId = documents?.[0]?.submission_id;
      const currentDocuments = (documents ?? []).filter((document) => document.submission_id === latestSubmissionId);
      const presentTypes = new Set(currentDocuments.map((document) => document.doc_type));
      const hasNationalId = (presentTypes.has("national_id_front") && presentTypes.has("national_id_back"))
        || presentTypes.has("identity_document");
      const hasCertificate = presentTypes.has("certificate_of_incorporation")
        || presentTypes.has("business_registration");
      if (!latestSubmissionId
        || !hasNationalId
        || (payout.legal_entity_type === "registered_business" && !hasCertificate)) {
        return apiError("KYC_DOCUMENTS_INCOMPLETE", "Required documents for this legal entity have not been submitted.", 409);
      }
      const reviewedAt = new Date().toISOString();
      const { error: approvalError } = await admin.from("organizer_payout_accounts")
        .update({
          kyc_status: "verified",
          verified_at: reviewedAt,
          kyc_closed_at: null,
          kyc_retention_until: null,
        })
        .eq("organizer_id", path[2]);
      if (approvalError) return apiError("KYC_APPROVAL_FAILED", "The KYC status could not be approved.", 503);
      const { error: docsUpdateError } = await admin.from("kyc_documents")
        .update({
          status: "verified",
          purge_at: null,
          reviewed_at: reviewedAt,
          reviewed_by: auth.context.user.id,
          review_note: reason || null,
        })
        .eq("organizer_id", path[2])
        .eq("submission_id", latestSubmissionId)
        .neq("status", "purged");
      if (docsUpdateError) return apiError("KYC_DOCUMENT_REVIEW_FAILED", "The verified account was saved but its document retention schedule could not be recorded.", 503);
      const { error: approvalAuditError } = await admin.from("audit_logs").insert({
        actor_id: auth.context.user.id,
        action: "kyc_verified",
        entity_type: "organizer_payout_account",
        entity_id: path[2],
        metadata: {
          review_mode: "manual_kyc_review",
          review_notes: reason || null,
        },
        request_id: requestId(request),
      });
      if (approvalAuditError) return apiError("KYC_AUDIT_FAILED", "The KYC approval could not be audit-logged.", 503);
      return apiSuccess({ organizer_id: path[2], status: "verified" });
    }

  }

  if (path.length > 0) return apiError("NOT_FOUND", "The API endpoint was not found.", 404);
  return apiError("NOT_FOUND", "The API endpoint was not found.", 404);
}

export async function GET(request: Request) {
  const path = new URL(request.url).pathname;
  if ([
    "/api/v1/operations/maintenance",
    "/api/v1/operations/efris-invoices",
  ].includes(path)) {
    return dispatch(request, "POST");
  }
  return dispatch(request, "GET");
}

export async function POST(request: Request) {
  return dispatch(request, "POST");
}

export async function PATCH(request: Request) {
  return dispatch(request, "PATCH");
}

export async function DELETE(request: Request) {
  return dispatch(request, "DELETE");
}
