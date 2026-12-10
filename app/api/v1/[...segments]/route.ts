import { timingSafeEqual } from "node:crypto";
import { randomInt, randomUUID } from "node:crypto";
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
import {
  detectUgandaMobileNetwork,
  createSandboxSubaccount,
  flutterwaveIsConfigured,
  FlutterwaveRequestError,
  initiateSandboxMobileMoneyCharge,
  initiateSandboxFlutterwaveRefund,
  payoutNameMatchScore,
  resolveSandboxPayoutAccount,
  verifySandboxFlutterwaveTransaction,
  verifyFlutterwaveWebhookHash,
} from "@/services/payments/flutterwave";
import { decryptSensitiveValue, encryptSensitiveValue } from "@/services/kyc/encryption";
import { sanitizeKycFile } from "@/services/kyc/sanitize";
import { PASIPAY_COMMISSION_PERCENT } from "@/services/payments/fee-policy";
import { efrisAdapterIsConfigured, submitCommissionInvoice } from "@/services/efris/adapter";
import {
  africanTalkingIsConfigured,
  parsePasiPaySmsCommand,
  sendSandboxSms,
  verifySmsWebhookToken,
} from "@/services/sms/africastalking";

type TicketTypeInput = {
  name: string;
  price_ugx: number;
  capacity: number;
};

const organizerRoles: OperationalRole[] = ["organizer"];
const usherRoles: OperationalRole[] = ["usher"];
const staffRoles: OperationalRole[] = ["admin", "chief_admin"];
const chiefRoles: OperationalRole[] = ["chief_admin"];

function unavailable(message: string) {
  return apiError("PROVIDER_UNAVAILABLE", message, 503);
}

function matchesConfiguredSecret(supplied: string | null, expected: string | undefined) {
  if (!supplied || !expected) return false;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length
    && timingSafeEqual(suppliedBytes, expectedBytes);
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

function normalizeEventInput(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const venue = typeof body.venue === "string" ? body.venue.trim() : "";
  const description =
    body.description === null || typeof body.description === "string"
      ? body.description
      : undefined;
  const startsAt = typeof body.starts_at === "string" ? body.starts_at : "";
  const gatewayFeeBearer: "organizer" | "buyer" | null =
    body.gateway_fee_bearer === "organizer" || body.gateway_fee_bearer === "buyer"
      ? body.gateway_fee_bearer
      : null;
  const ticketTypes = normalizeTicketTypes(body.ticket_types);

  if (
    !name || name.length > 160 ||
    !venue || venue.length > 240 ||
    description === undefined ||
    (typeof description === "string" && description.length > 2000) ||
    !Number.isFinite(Date.parse(startsAt)) ||
    gatewayFeeBearer === null ||
    !ticketTypes
  ) {
    return null;
  }

  return {
    name,
    venue,
    description,
    startsAt: new Date(startsAt).toISOString(),
    gatewayFeeBearer,
    ticketTypes,
  };
}

async function dispatch(request: Request, method: string) {
  const path = new URL(request.url).pathname
    .replace(/^\/api\/v1\/?/, "")
    .split("/")
    .filter(Boolean);
  const key = `/${path.join("/")}`;
  const url = new URL(request.url);

  if (method === "POST") {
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

    if (key === "/operations/sms-outbox") {
      const cronSecret = process.env.CRON_SECRET;
      if (!matchesConfiguredSecret(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null, cronSecret)) {
        return apiError("INVALID_CRON_SECRET", "The scheduled job authorization is invalid.", 401);
      }
      if (!africanTalkingIsConfigured()) {
        return unavailable("Sandbox Africa's Talking credentials are not configured.");
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side SMS processing is not configured.");
      const now = new Date();
      const retryThreshold = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
      const { data: messages, error: messageError } = await admin
        .from("sms_messages")
        .select("id, phone_e164, related_ticket_id, attempt_count, status")
        .eq("direction", "outbound")
        .lt("attempt_count", 5)
        .or(`status.in.(queued,failed),and(status.eq.sending,last_attempt_at.lt.${retryThreshold})`)
        .or(`next_attempt_at.is.null,next_attempt_at.lte.${now.toISOString()}`)
        .order("created_at", { ascending: true })
        .limit(20);
      if (messageError) return apiError("SMS_OUTBOX_UNAVAILABLE", "Queued confirmation messages could not be loaded.", 503);

      let sent = 0;
      let failed = 0;
      for (const message of messages ?? []) {
        const nextAttempt = message.attempt_count + 1;
        const { data: claim, error: claimError } = await admin
          .from("sms_messages")
          .update({
            status: "sending",
            attempt_count: nextAttempt,
            last_attempt_at: now.toISOString(),
          })
          .eq("id", message.id)
          .eq("attempt_count", message.attempt_count)
          .eq("status", message.status)
          .select("id")
          .maybeSingle();
        if (claimError) return apiError("SMS_OUTBOX_CLAIM_FAILED", "A confirmation message could not be claimed for delivery.", 503);
        if (!claim) continue;

        try {
          if (!message.related_ticket_id) throw new Error("Ticket reference is missing.");
          const { data: ticket, error: ticketError } = await admin
            .from("tickets")
            .select("ticket_code, event_id")
            .eq("id", message.related_ticket_id)
            .maybeSingle();
          if (ticketError || !ticket) throw new Error("Ticket reference could not be loaded.");
          const { data: event, error: eventError } = await admin
            .from("events")
            .select("name")
            .eq("id", ticket.event_id)
            .maybeSingle();
          if (eventError || !event) throw new Error("Event name could not be loaded.");
          const providerResponse = await sendSandboxSms(
            [message.phone_e164],
            `PasiPay: Ticket ${ticket.ticket_code} for ${event.name}. Keep your 6-digit PIN private. Present ticket code and PIN at entry.`,
          );
          const providerMessageId = providerResponse.SMSMessageData?.Recipients?.[0]?.messageId;
          if (!providerMessageId) throw new Error("Provider did not return a message reference.");
          const { error: deliveredError } = await admin
            .from("sms_messages")
            .update({ status: "sent", provider_message_id: providerMessageId, next_attempt_at: null })
            .eq("id", message.id);
          if (deliveredError) return apiError("SMS_OUTBOX_UPDATE_FAILED", "An accepted SMS could not be recorded.", 503);
          sent += 1;
        } catch {
          const retryDelayMinutes = Math.min(60, 2 ** nextAttempt);
          const willRetry = nextAttempt < 5;
          const { error: retryError } = await admin
            .from("sms_messages")
            .update({
              status: "failed",
              failure_code: "provider_delivery_failed",
              next_attempt_at: willRetry
                ? new Date(now.getTime() + retryDelayMinutes * 60 * 1000).toISOString()
                : null,
            })
            .eq("id", message.id);
          if (retryError) return apiError("SMS_OUTBOX_UPDATE_FAILED", "A failed SMS attempt could not be recorded.", 503);
          if (!willRetry) {
            const { error: alertError } = await admin.from("system_notifications").upsert({
              severity: "warning",
              category: "sms_delivery_failure",
              dedupe_key: `sms-delivery-failed:${message.id}`,
              message: `Ticket confirmation SMS ${message.id} failed after five attempts.`,
              status: "open",
            }, { onConflict: "dedupe_key" });
            if (alertError) return apiError("SMS_ALERT_FAILED", "The final SMS delivery failure could not be alerted.", 503);
          }
          failed += 1;
        }
      }
      return apiSuccess({ sent, failed, attempted: (messages ?? []).length });
    }

    if (key === "/webhooks/africastalking/inbound-sms") {
      if (!verifySmsWebhookToken(url.searchParams.get("token"))) {
        return apiError("INVALID_WEBHOOK_TOKEN", "The SMS webhook token is invalid.", 401);
      }
      if (!africanTalkingIsConfigured()) {
        return unavailable("Sandbox Africa's Talking credentials are not configured.");
      }
      let form: URLSearchParams;
      try {
        form = new URLSearchParams(await request.text());
      } catch {
        return apiError("INVALID_SMS_CALLBACK", "The SMS callback body is invalid.", 400);
      }
      const providerMessageId = form.get("id") || form.get("messageId");
      const from = form.get("from");
      const body = form.get("text");
      if (!providerMessageId || !from || !body) {
        return apiError("INVALID_SMS_CALLBACK", "The SMS callback fields are incomplete.", 400);
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side SMS processing is not configured.");
      const normalizedFrom = from.replace(/^0/, "+256");
      const phoneE164 = normalizedFrom.startsWith("+") ? normalizedFrom : `+${normalizedFrom}`;
      const { data: existing, error: existingError } = await admin
        .from("sms_messages")
        .select("id, status, reply_text")
        .eq("provider_message_id", providerMessageId)
        .maybeSingle();
      if (existingError) return apiError("SMS_MESSAGE_LOOKUP_FAILED", "The inbound SMS state could not be checked.", 503);
      if (existing) {
        if (typeof existing.reply_text === "string" && existing.reply_text) {
          return apiSuccess({ reply: existing.reply_text });
        }
        return apiSuccess({ deduplicated: true });
      }
      const command = parsePasiPaySmsCommand(body);
      if (!command) {
        return apiSuccess({
          reply: "PasiPay: Invalid command. Use PASIPAY BUY <EVENT> <TIER> <QTY> <PIN>, PASIPAY LOST <PIN>, or PASIPAY CHECK <TICKET> <PIN>.",
        });
      }
      const { error: inboundInsertError } = await admin.from("sms_messages").insert({
        provider_message_id: providerMessageId,
        direction: "inbound",
        phone_e164: phoneE164,
        message_type: command.action,
        status: "received",
        related_order_id: null,
        related_ticket_id: null,
        failure_code: null,
        delivered_at: null,
      });
      if (inboundInsertError && inboundInsertError.code !== "23505") {
        return apiError("SMS_MESSAGE_RECORD_FAILED", "The inbound SMS could not be recorded.", 503);
      }
      if (command.action === "CHECK") {
        const { data: checkRows, error: checkError } = await admin.rpc("check_ticket_sms", {
          p_ticket_code: command.ticketCode,
          p_phone_e164: phoneE164,
          p_security_code: command.pin,
          p_request_id: providerMessageId,
        });
        if (checkError) return apiError("SMS_CHECK_FAILED", "The ticket check could not be completed. Retry the request.", 503);
        const check = checkRows?.[0];
        if (!check) return apiSuccess({ reply: "PasiPay: NOT FOUND" });
        if (check.result === "unauthorized") return apiSuccess({ reply: "PasiPay: UNAUTHORIZED" });
        if (check.result === "already_used") return apiSuccess({ reply: "PasiPay: ALREADY USED" });
        if (check.result === "valid") {
          return apiSuccess({ reply: `PasiPay: VALID | ${check.ticket_type_name} | PIN: ${check.security_code_matches ? "MATCH" : "NO MATCH"}` });
        }
        return apiSuccess({ reply: "PasiPay: NOT FOUND" });
      }
      if (command.action === "LOST") {
        if (!flutterwaveIsConfigured()) {
          return apiSuccess({ reply: "PasiPay: Lost-ticket replacement is temporarily unavailable. Please try again later." });
        }
        const network = detectUgandaMobileNetwork(phoneE164);
        if (!network) {
          return apiSuccess({ reply: "PasiPay: Replacement fee payment requires an MTN or Airtel Uganda number." });
        }
        const { data: requests, error: replacementError } = await admin.rpc("request_ticket_replacement_sms", {
          p_phone_e164: phoneE164,
          p_security_code: command.pin,
        });
        if (replacementError) {
          return apiError("SMS_REPLACEMENT_FAILED", "The SMS replacement could not be checked.", 503);
        }
        const replacement = requests?.[0];
        if (!replacement) {
          return apiSuccess({ reply: "PasiPay: No eligible ticket matched this phone and PIN." });
        }
        if (replacement.result === "locked") {
          return apiSuccess({ reply: "PasiPay: Too many PIN attempts. Wait 15 minutes before trying again." });
        }
        if (replacement.result === "not_found" || !replacement.replacement_id
          || !replacement.old_ticket_id || typeof replacement.fee_ugx !== "number") {
          return apiSuccess({ reply: "PasiPay: No eligible ticket matched this phone and PIN." });
        }

        const { data: priorPayment, error: priorPaymentError } = await admin
          .from("payment_transactions")
          .select("id, status")
          .eq("replacement_id", replacement.replacement_id)
          .maybeSingle();
        if (priorPaymentError) {
          return apiError("SMS_REPLACEMENT_PAYMENT_LOOKUP_FAILED", "The replacement payment status could not be checked.", 503);
        }
        if (priorPayment) {
          if (priorPayment.status === "initiated" || priorPayment.status === "pending") {
            return apiSuccess({ reply: `PasiPay: Approve the UGX ${Number(replacement.fee_ugx).toLocaleString("en-UG")} replacement-fee prompt on your phone. The old ticket stays valid until payment is verified.` });
          }
          return apiSuccess({ reply: "PasiPay: A prior replacement payment attempt needs support review. The old ticket remains valid." });
        }

        const providerReference = `PP-RPL-${String(replacement.replacement_id).replace(/-/g, "").slice(0, 12).toUpperCase()}-1`;
        const { data: payment, error: paymentError } = await admin
          .from("payment_transactions")
          .insert({
            order_id: null,
            provider: "flutterwave",
            provider_reference: providerReference,
            amount_ugx: replacement.fee_ugx,
            status: "initiated",
            kind: "ticket_replacement",
            replacement_id: replacement.replacement_id,
            provider_transaction_id: null,
            flutterwave_subaccount_id: null,
            settlement_status: "pending_t1",
            callback_payload: null,
            confirmed_at: null,
          })
          .select("id")
          .single();
        if (paymentError || !payment) {
          return apiError("SMS_REPLACEMENT_PAYMENT_FAILED", "The replacement fee payment could not be recorded.", 503);
        }
        const { error: replacementUpdateError } = await admin
          .from("ticket_replacements")
          .update({
            payment_transaction_id: payment.id,
            payer_phone_e164: phoneE164,
          })
          .eq("id", replacement.replacement_id);
        if (replacementUpdateError) {
          return apiError("SMS_REPLACEMENT_PAYMENT_FAILED", "The replacement payment could not be linked to the request.", 503);
        }
        try {
          const charge = await initiateSandboxMobileMoneyCharge({
            txRef: providerReference,
            amountUgx: replacement.fee_ugx,
            phoneE164,
            fullname: "PasiPay Replacement Fee",
            network,
            meta: {
              replacement_id: replacement.replacement_id,
              old_ticket_id: replacement.old_ticket_id,
              channel: "sms",
            },
          });
          if (!isRecord(charge) || charge.status !== "success") {
            const { error: failedPaymentError } = await admin
              .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
            if (failedPaymentError) return apiError("SMS_REPLACEMENT_PAYMENT_STATE_FAILED", "The unsuccessful replacement payment could not be recorded.", 503);
            return apiSuccess({ reply: "PasiPay: The replacement fee prompt could not be started. The old ticket remains valid." });
          }
          const chargeData = isRecord(charge.data) ? charge.data : null;
          const providerTransactionId = chargeData && (typeof chargeData.id === "string" || typeof chargeData.id === "number")
            ? String(chargeData.id)
            : null;
          const { error: pendingPaymentError } = await admin
            .from("payment_transactions")
            .update({ status: "pending", provider_transaction_id: providerTransactionId })
            .eq("id", payment.id);
          if (pendingPaymentError) {
            return apiError("SMS_REPLACEMENT_PAYMENT_STATE_FAILED", "The replacement payment prompt started but its state could not be recorded.", 503);
          }
          return apiSuccess({ reply: `PasiPay: Approve the UGX ${Number(replacement.fee_ugx).toLocaleString("en-UG")} replacement-fee prompt on your phone. One ticket is replaced per request; the old ticket stays valid until payment is verified.` });
        } catch {
          const { error: failedPaymentError } = await admin
            .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
          if (failedPaymentError) return apiError("SMS_REPLACEMENT_PAYMENT_STATE_FAILED", "The unsuccessful replacement payment could not be recorded.", 503);
          return apiSuccess({ reply: "PasiPay: The replacement fee prompt could not be started. The old ticket remains valid." });
        }
      }
      const { data: event } = await admin
        .from("events")
        .select("id, organizer_id, name")
        .ilike("keyword", command.eventCode)
        .eq("status", "active")
        .maybeSingle();
      if (!event) return apiSuccess({ reply: "PasiPay: EVENT NOT FOUND or not active." });
      const { data: ticketType } = await admin
        .from("ticket_types")
        .select("id")
        .eq("event_id", event.id)
        .ilike("name", command.tier)
        .eq("status", "active")
        .maybeSingle();
      if (!ticketType) return apiSuccess({ reply: "PasiPay: TICKET TIER NOT FOUND." });
      const { data: reserved, error: reservationError } = await admin.rpc("create_reserved_order", {
        p_event_id: event.id,
        p_buyer_phone_e164: phoneE164,
        p_buyer_name: null,
        p_security_code: command.pin,
        p_items: [{ ticket_type_id: ticketType.id, quantity: command.quantity }],
        p_idempotency_key: `SMS-${providerMessageId}`.slice(0, 128),
        p_channel: "sms",
      });
      if (reservationError || !reserved?.[0]) {
        return apiSuccess({ reply: "PasiPay: Order not created. Capacity or event status unavailable." });
      }
      if (!flutterwaveIsConfigured()) {
        return apiSuccess({
          reply: "PasiPay: Reservation created, but sandbox payment credentials are not configured.",
          order: reserved[0],
        });
      }
      const network = detectUgandaMobileNetwork(phoneE164);
      if (!network) {
        return apiSuccess({
          reply: "PasiPay: Reservation created, but the sending phone is not a supported Uganda Mobile Money number.",
          order: reserved[0],
        });
      }
      const { data: payout } = await admin
        .from("organizer_payout_accounts")
        .select("flutterwave_subaccount_id, legal_name")
        .eq("organizer_id", event.organizer_id)
        .maybeSingle();
      if (!payout?.flutterwave_subaccount_id) {
        return apiSuccess({
          reply: "PasiPay: Reservation created, but organizer payout verification is incomplete.",
          order: reserved[0],
        });
      }
      const providerReference = `PP-SMS-${reserved[0].order_id.replace(/-/g, "").slice(0, 12).toUpperCase()}-1`;
      const { data: payment, error: paymentError } = await admin
        .from("payment_transactions")
        .insert({
          order_id: reserved[0].order_id,
          provider: "flutterwave",
          provider_reference: providerReference,
          flutterwave_subaccount_id: payout.flutterwave_subaccount_id,
          amount_ugx: reserved[0].total_paid_ugx,
          status: "initiated",
          kind: "ticket_sale",
          provider_transaction_id: null,
          settlement_status: "pending_t1",
          callback_payload: null,
          confirmed_at: null,
          replacement_id: null,
        })
        .select("id")
        .single();
      if (paymentError || !payment) {
        return apiSuccess({
          reply: "PasiPay: Reservation created, but payment could not be started.",
          order: reserved[0],
        });
      }
      try {
        const charge = await initiateSandboxMobileMoneyCharge({
          txRef: providerReference,
          amountUgx: reserved[0].total_paid_ugx,
          phoneE164,
          fullname: "PasiPay SMS Ticket Buyer",
          network,
          subaccounts: [{
            id: payout.flutterwave_subaccount_id,
            transaction_charge_type: "flat",
            transaction_charge: reserved[0].platform_fee_ugx + reserved[0].provider_fee_ugx,
          }],
          meta: {
            order_id: reserved[0].order_id,
            channel: "sms",
            disclosed_seller: payout.legal_name,
          },
        });
        if (!isRecord(charge) || charge.status !== "success") {
          const { error: failedPaymentError } = await admin
            .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
          if (failedPaymentError) return apiError("SMS_PAYMENT_STATE_FAILED", "The unsuccessful SMS payment attempt could not be recorded.", 503);
          return apiSuccess({
            reply: "PasiPay: Reservation created, but the Mobile Money prompt could not be started.",
            order: reserved[0],
          });
        }
        const chargeData = isRecord(charge.data) ? charge.data : null;
        const providerTransactionId = chargeData && (typeof chargeData.id === "string" || typeof chargeData.id === "number")
          ? String(chargeData.id)
          : null;
        const { error: pendingPaymentError } = await admin
          .from("payment_transactions")
          .update({ status: "pending", provider_transaction_id: providerTransactionId })
          .eq("id", payment.id);
        if (pendingPaymentError) return apiError("SMS_PAYMENT_STATE_FAILED", "The payment prompt started but its state could not be recorded.", 503);
      } catch {
        const { error: failedPaymentError } = await admin
          .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
        if (failedPaymentError) return apiError("SMS_PAYMENT_STATE_FAILED", "The unsuccessful SMS payment attempt could not be recorded.", 503);
        return apiSuccess({
          reply: "PasiPay: Reservation created, but the Mobile Money prompt could not be started.",
          order: reserved[0],
        });
      }
      return apiSuccess({
        reply: "PasiPay: Reserve created. Approve the Mobile Money prompt to complete payment. Ticket issuance occurs only after verified payment.",
        order: reserved[0],
      });
    }
    if (key === "/webhooks/africastalking/delivery") {
      if (!verifySmsWebhookToken(url.searchParams.get("token"))) {
        return apiError("INVALID_WEBHOOK_TOKEN", "The SMS webhook token is invalid.", 401);
      }
      let form: URLSearchParams;
      try {
        form = new URLSearchParams(await request.text());
      } catch {
        return apiError("INVALID_SMS_CALLBACK", "The SMS callback body is invalid.", 400);
      }
      const providerMessageId = form.get("id");
      const status = form.get("status");
      if (!providerMessageId || providerMessageId.length > 128 || !status) {
        return apiError("INVALID_SMS_CALLBACK", "The delivery callback fields are incomplete.", 400);
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side SMS processing is not configured.");
      const deliveryStatus = status.toLowerCase();
      if (!["success", "failed", "rejected"].includes(deliveryStatus)) {
        return apiError("INVALID_SMS_CALLBACK", "The SMS delivery status is not recognized.", 400);
      }
      const { data: delivery, error: deliveryError } = await admin
        .from("sms_messages")
        .update({
          status: deliveryStatus === "success" ? "delivered" : "failed",
          failure_code: deliveryStatus === "failed" || deliveryStatus === "rejected"
            ? (/^[A-Za-z0-9._:-]{1,80}$/.test(form.get("failureCode") ?? "")
              ? form.get("failureCode")
              : "delivery_failed")
            : null,
          delivered_at: deliveryStatus === "success" ? new Date().toISOString() : null,
        })
        .eq("provider_message_id", providerMessageId)
        .select("id, attempt_count, message_type")
        .maybeSingle();
      if (deliveryError) return apiError("SMS_DLR_UPDATE_FAILED", "The SMS delivery receipt could not be recorded.", 503);
      if (!delivery) return apiError("SMS_DLR_UNKNOWN_MESSAGE", "The SMS delivery reference is not recognized.", 404);
      if (deliveryStatus !== "success"
        && (delivery.attempt_count >= 5 || delivery.message_type === "inbound_reply" || delivery.message_type === "security_code_recovery")) {
        const { error: alertError } = await admin.from("system_notifications").upsert({
          severity: "warning",
          category: "sms_delivery_failure",
          dedupe_key: `sms-delivery-failed:${delivery.id}`,
          message: `Outbound SMS ${delivery.id} failed after five attempts.`,
          status: "open",
        }, { onConflict: "dedupe_key" });
        if (alertError) return apiError("SMS_ALERT_FAILED", "The final SMS delivery failure could not be alerted.", 503);
      }
      return apiSuccess({ updated: true });
    }
    if (key === "/webhooks/flutterwave") {
      if (!verifyFlutterwaveWebhookHash(request)) {
        return apiError("INVALID_WEBHOOK_SIGNATURE", "The webhook signature is invalid.", 401);
      }
      const parsed = await readJsonObject(request);
      if (!parsed.ok) return apiError("INVALID_WEBHOOK", "The webhook body is invalid.", 400);
      const eventName = typeof parsed.value.event === "string" ? parsed.value.event : "";
      if (![
        "charge.completed",
        "charge.dispute",
        "charge.dispute.create",
        "charge.dispute.lost",
        "charge.refunded",
        "refund.completed",
        "transfer.completed",
        "transfer.failed",
      ].includes(eventName)) {
        return apiSuccess({ ignored: true });
      }
      const data = isRecord(parsed.value.data) ? parsed.value.data : null;
      if (!data) {
        return apiSuccess({ ignored: true });
      }
      const transactionId = typeof data.id === "string" || typeof data.id === "number"
        ? String(data.id)
        : "";
      const txRef = typeof data.tx_ref === "string" ? data.tx_ref : "";
      const transferReference = typeof data.reference === "string" ? data.reference : "";
      const providerReference = txRef || transferReference;
      if (!providerReference || !transactionId) {
        return apiError("INVALID_WEBHOOK", "The webhook transaction reference is missing.", 400);
      }
      if (!flutterwaveIsConfigured()) {
        return unavailable("Sandbox Flutterwave verification is not configured.");
      }
      const admin = createAdminClient();
      if (!admin) return unavailable("Server-side payment processing is not configured.");
      const { data: transaction, error: transactionError } = await admin
        .from("payment_transactions")
        .select("id, order_id, replacement_id, kind, amount_ugx, status, provider_transaction_id")
        .eq("provider_reference", providerReference)
        .maybeSingle();
      if (transactionError) {
        return apiError("PAYMENT_LOOKUP_FAILED", "The payment reference could not be checked.", 503);
      }
      if (!transaction) {
        return apiError("PAYMENT_REFERENCE_NOT_FOUND", "The payment reference is not recognized.", 404);
      }

      const webhookStatus = typeof data.status === "string" ? data.status : "";
      const eventKey = `${eventName}:${transactionId}:${webhookStatus}`.slice(0, 200);
      const { error: eventInsertError } = await admin
        .from("flutterwave_webhook_events")
        .insert({ event_key: eventKey, event_type: eventName, status: "processing" });
      if (eventInsertError) {
        if (eventInsertError.code !== "23505") {
          return apiError("WEBHOOK_EVENT_RECORD_FAILED", "The webhook event could not be recorded.", 503);
        }
        const { data: priorEvent, error: priorEventError } = await admin
          .from("flutterwave_webhook_events")
          .select("status")
          .eq("event_key", eventKey)
          .maybeSingle();
        if (priorEventError) {
          return apiError("WEBHOOK_EVENT_LOOKUP_FAILED", "The webhook event state could not be loaded.", 503);
        }
        if (!priorEvent || priorEvent.status === "processed" || priorEvent.status === "processing") {
          return apiSuccess({ deduplicated: true });
        }
        const { error: retryEventError } = await admin
          .from("flutterwave_webhook_events")
          .update({ status: "processing", processed_at: null })
          .eq("event_key", eventKey);
        if (retryEventError) return apiError("WEBHOOK_EVENT_RETRY_FAILED", "A failed webhook event could not be retried.", 503);
      }

      const markWebhookEvent = async (status: "processed" | "failed") => {
        const { error } = await admin
          .from("flutterwave_webhook_events")
          .update({ status, processed_at: status === "processed" ? new Date().toISOString() : null })
          .eq("event_key", eventKey);
        return error;
      };
      const finalizeWebhookEvent = async (status: "processed" | "failed", response: Response) => {
        const error = await markWebhookEvent(status);
        return error
          ? apiError("WEBHOOK_EVENT_UPDATE_FAILED", "The webhook event outcome could not be recorded.", 503)
          : response;
      };

      if (eventName === "charge.dispute" || eventName === "charge.dispute.create" || eventName === "charge.dispute.lost") {
        const { error } = await admin.rpc("apply_payment_dispute", {
          p_payment_transaction_id: transaction.id,
          p_provider_reference: providerReference,
          p_dispute_lost: eventName === "charge.dispute.lost",
        });
        if (error) {
          return finalizeWebhookEvent("failed", apiError("DISPUTE_PROCESSING_FAILED", "The payment dispute could not be recorded.", 503));
        }
        return finalizeWebhookEvent("processed", apiSuccess({ disputed: true }));
      }

      if (eventName === "charge.refunded" || eventName === "refund.completed") {
        const { error } = await admin.rpc("apply_full_payment_refund", {
          p_payment_transaction_id: transaction.id,
          p_provider_reference: providerReference,
        });
        if (error) {
          return finalizeWebhookEvent("failed", apiError("REFUND_PROCESSING_FAILED", "The verified refund could not be recorded.", 503));
        }
        return finalizeWebhookEvent("processed", apiSuccess({ refunded: true }));
      }

      if (eventName === "transfer.completed" || eventName === "transfer.failed") {
        const settled = eventName === "transfer.completed";
        const { error } = await admin
          .from("payment_transactions")
          .update({
            settlement_status: settled ? "settled_split" : "failed_transfer",
            settled_at: settled ? new Date().toISOString() : null,
            settlement_reference: transferReference || transactionId,
          })
          .eq("id", transaction.id);
        if (error) {
          return finalizeWebhookEvent("failed", apiError("SETTLEMENT_UPDATE_FAILED", "The settlement callback could not be recorded.", 503));
        }
        return finalizeWebhookEvent("processed", apiSuccess({ settled }));
      }

      if (eventName !== "charge.completed") {
        return finalizeWebhookEvent("processed", apiSuccess({ ignored: true }));
      }

      let verification: unknown;
      try {
        verification = await verifySandboxFlutterwaveTransaction(transactionId);
      } catch {
        return finalizeWebhookEvent("failed", apiError("WEBHOOK_VERIFICATION_FAILED", "The payment could not be verified.", 502));
      }
      if (!isRecord(verification) || verification.status !== "success" || !isRecord(verification.data)) {
        return finalizeWebhookEvent("failed", apiError("WEBHOOK_VERIFICATION_FAILED", "The payment verification was unsuccessful.", 502));
      }
      const verified = verification.data;
      if (verified.currency !== "UGX"
        || verified.tx_ref !== providerReference
        || typeof verified.amount !== "number"
        || verified.amount !== transaction.amount_ugx
        || (transaction.provider_transaction_id !== null && transaction.provider_transaction_id !== transactionId)) {
        return finalizeWebhookEvent("failed", apiError("WEBHOOK_PAYMENT_REJECTED", "The verified payment did not match the transaction.", 400));
      }
      if (verified.status === "refunded") {
        const { error } = await admin.rpc("apply_full_payment_refund", {
          p_payment_transaction_id: transaction.id,
          p_provider_reference: providerReference,
        });
        if (error) {
          return finalizeWebhookEvent("failed", apiError("REFUND_PROCESSING_FAILED", "The verified refund could not be recorded.", 503));
        }
        return finalizeWebhookEvent("processed", apiSuccess({ refunded: true }));
      }
      if (verified.status !== "successful") {
        if (verified.status === "failed") {
          const { error } = await admin.from("payment_transactions")
            .update({ status: "failed" })
            .eq("id", transaction.id)
            .in("status", ["initiated", "pending"]);
          if (error) {
            return finalizeWebhookEvent("failed", apiError("PAYMENT_FAILURE_UPDATE_FAILED", "The failed payment could not be recorded.", 503));
          }
        }
        return finalizeWebhookEvent("processed", apiSuccess({ payment_status: verified.status }));
      }

      if (transaction.kind === "ticket_replacement") {
        if (!transaction.replacement_id) {
          return apiError("REPLACEMENT_REFERENCE_NOT_FOUND", "The replacement reference is missing.", 404);
        }
        const { data: replacement, error: replacementError } = await admin
          .from("ticket_replacements")
          .select("old_ticket_id")
          .eq("id", transaction.replacement_id)
          .maybeSingle();
        if (replacementError || !replacement) {
          return finalizeWebhookEvent("failed", apiError("REPLACEMENT_REFERENCE_NOT_FOUND", "The replacement request is not recognized.", 404));
        }
        const { error: paymentUpdateError } = await admin
          .from("payment_transactions")
          .update({
            status: "succeeded",
            provider_transaction_id: transactionId,
            confirmed_at: new Date().toISOString(),
          })
          .eq("id", transaction.id);
        if (paymentUpdateError) {
          return finalizeWebhookEvent("failed", apiError("PAYMENT_CONFIRMATION_FAILED", "The replacement payment could not be recorded.", 503));
        }
        const { data: completed, error: completedError } = await admin.rpc("complete_ticket_replacement", {
          p_old_ticket_id: replacement.old_ticket_id,
          p_payment_transaction_id: transaction.id,
          p_request_id: requestId(request),
        });
        if (completedError) {
          return finalizeWebhookEvent("failed", apiError("REPLACEMENT_FAILED", "The verified fee was received but the ticket replacement failed.", 503));
        }
        return finalizeWebhookEvent("processed", apiSuccess({ fulfilled: true, replacement: completed?.[0] ?? null }));
      }
      if (!transaction.order_id) {
        return apiError("PAYMENT_REFERENCE_NOT_FOUND", "The payment reference is not recognized.", 404);
      }
      const { data: fulfillment, error: fulfillmentError } = await admin.rpc("fulfill_paid_order", {
        p_order_id: transaction.order_id,
        p_provider_transaction_id: transactionId,
        p_provider_reference: txRef,
      });
      if (fulfillmentError) {
        return finalizeWebhookEvent("failed", apiError("FULFILLMENT_FAILED", "The payment was verified but ticket fulfillment failed.", 503));
      }
      return finalizeWebhookEvent("processed", apiSuccess({ fulfilled: true, result: fulfillment?.[0] ?? null }));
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
    const limited = await enforceRateLimit(request, "security-code-recovery", 3, 900);
    if (limited) return limited;
    const parsed = await readJsonObject(request);
    if (!parsed.ok) return apiError("INVALID_JSON", "Request body must be a JSON object.", 400);
    const phase = parsed.value.phase;
    const orderReference = parsed.value.order_reference;
    const phone = parsed.value.phone_e164;
    if (typeof orderReference !== "string"
      || !/^[A-Za-z0-9_-]{32,128}$/.test(orderReference)
      || typeof phone !== "string"
      || !/^\+[1-9][0-9]{7,14}$/.test(phone)) {
      return apiError("INVALID_RECOVERY_REQUEST", "Provide a valid order reference and phone number.", 400);
    }

    const admin = createAdminClient();
    if (!admin) return unavailable("Security-code recovery is not configured.");

    if (phase === "request") {
      const phoneLimited = await enforceRateLimit(request, "security-code-recovery-phone", 3, 900, phone);
      if (phoneLimited) return phoneLimited;
      if (!africanTalkingIsConfigured()) {
        return unavailable("Sandbox Africa's Talking credentials are not configured.");
      }
      const otp = String(randomInt(100000, 1000000));
      const { data: eligible, error: challengeError } = await admin.rpc("create_security_code_recovery_challenge", {
        p_order_reference: orderReference,
        p_phone_e164: phone,
        p_otp: otp,
      });
      if (challengeError) {
        return apiError("RECOVERY_REQUEST_FAILED", "A recovery code could not be requested.", 503);
      }
      if (eligible) {
        try {
          const sent = await sendSandboxSms([phone], `PasiPay PIN reset code: ${otp}. Expires in 5 minutes. Do not share this code.`);
          const providerMessageId = sent.SMSMessageData?.Recipients?.[0]?.messageId;
          if (!providerMessageId) {
            return apiError("RECOVERY_CODE_DELIVERY_FAILED", "The SMS provider did not accept the recovery code.", 502);
          }
          const { error: logError } = await admin.from("sms_messages").insert({
            provider_message_id: providerMessageId,
            direction: "outbound",
            phone_e164: phone,
            message_type: "security_code_recovery",
            related_order_id: null,
            related_ticket_id: null,
            status: "sent",
            failure_code: null,
            delivered_at: null,
            attempt_count: 1,
            idempotency_key: `security-code-recovery:${randomUUID()}`,
          });
          if (logError) {
            return apiError("RECOVERY_CODE_RECORD_FAILED", "The accepted recovery SMS could not be recorded.", 503);
          }
        } catch {
          return apiError("RECOVERY_CODE_DELIVERY_FAILED", "The recovery code could not be sent. Wait before requesting another.", 502);
        }
      }
      return apiSuccess({
        message: "If an eligible order matches those details, a recovery code has been sent to its phone number.",
      });
    }

    if (phase === "confirm") {
      const otp = parsed.value.otp;
      const newSecurityCode = parsed.value.new_security_code;
      if (typeof otp !== "string" || !/^\d{6}$/.test(otp)
        || typeof newSecurityCode !== "string" || !/^\d{6}$/.test(newSecurityCode)) {
        return apiError("INVALID_RECOVERY_CONFIRMATION", "Provide the six-digit phone code and a new six-digit PIN.", 400);
      }
      const { data: outcome, error: confirmationError } = await admin.rpc("confirm_security_code_recovery", {
        p_order_reference: orderReference,
        p_phone_e164: phone,
        p_otp: otp,
        p_new_security_code: newSecurityCode,
      });
      if (confirmationError) {
        return apiError("RECOVERY_CONFIRMATION_FAILED", "The PIN could not be updated. Request a new recovery code and try again.", 503);
      }
      if (outcome !== "updated") {
        return apiError("RECOVERY_CODE_INVALID", "The recovery code is invalid, expired, or has reached its attempt limit.", 400);
      }
      return apiSuccess({ message: "Your PIN was updated. Use the new PIN for this order's tickets." });
    }
    return apiError("INVALID_RECOVERY_PHASE", "Choose request or confirm.", 400);
  }

  if (path[0] === "public" && path[1] === "orders" && method === "POST" && path.length === 2) {
    const limited = await enforceRateLimit(request, "guest-order", 5, 900);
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
    if (!admin) return unavailable("Guest checkout requires server-side Supabase processing to be configured.");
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
      if (message.includes("idempotency_key_reused")) return apiError("IDEMPOTENCY_KEY_REUSED", "This checkout request was already submitted with different details.", 409);
      return apiError("ORDER_CREATE_FAILED", "The ticket reservation could not be created.", 400);
    }
    if (!data?.[0]) return apiError("ORDER_CREATE_FAILED", "The ticket reservation could not be created.", 503);
    return apiSuccess(data[0], 201);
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
    if (!flutterwaveIsConfigured()) {
      return unavailable("Sandbox Flutterwave credentials are not configured.");
    }
    const orderId = path[2];
    if (!isUuid(orderId)) return apiError("INVALID_ORDER_ID", "The order ID is invalid.", 400);
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side payment processing is not configured.");
    const { data: order, error: orderError } = await admin
      .from("orders")
      .select("id, event_id, buyer_phone_e164, buyer_name, status, expires_at, subtotal_ugx, platform_fee_ugx, provider_fee_ugx, total_paid_ugx")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) return apiError("ORDER_UNAVAILABLE", "The order could not be loaded.", 503);
    if (!order) return apiError("ORDER_NOT_FOUND", "The order was not found.", 404);
    if (order.status !== "pending") return apiError("ORDER_NOT_PENDING", "This order is no longer pending.", 409);
    if (new Date(order.expires_at).getTime() <= Date.now()) {
      await admin.from("orders").update({ status: "expired" }).eq("id", orderId).eq("status", "pending");
      return apiError("ORDER_EXPIRED", "The reservation expired. Please start a new order.", 410);
    }
    const { data: event } = await admin
      .from("events")
      .select("organizer_id, name")
      .eq("id", order.event_id)
      .maybeSingle();
    const { data: payout } = event
      ? await admin
          .from("organizer_payout_accounts")
          .select("flutterwave_subaccount_id, legal_name")
          .eq("organizer_id", event.organizer_id)
          .maybeSingle()
      : { data: null };
    if (!event || !payout?.flutterwave_subaccount_id) {
      return apiError("PAYOUT_NOT_VERIFIED", "This event cannot accept live payments until payout verification is complete.", 409);
    }
    const network = detectUgandaMobileNetwork(order.buyer_phone_e164);
    if (!network) {
      return apiError("MOBILE_NETWORK_UNSUPPORTED", "Use an MTN or Airtel Uganda number for direct Mobile Money payment.", 400);
    }
    const attempt = 1;
    const providerReference = `PP-ORD-${orderId.replace(/-/g, "").slice(0, 12).toUpperCase()}-${attempt}`;
    const existing = await admin
      .from("payment_transactions")
      .select("id, status")
      .eq("order_id", orderId)
      .eq("provider_reference", providerReference)
      .maybeSingle();
    if (existing.data) {
      if (existing.data.status === "initiated" || existing.data.status === "pending") {
        return apiSuccess({
          order_id: orderId,
          provider_reference: providerReference,
          status: existing.data.status,
          expires_at: order.expires_at,
        });
      }
      return apiError("PAYMENT_ALREADY_INITIATED", "A payment attempt already exists for this reservation. Check its status before trying again.", 409);
    }
    const { data: transaction, error: transactionError } = await admin
      .from("payment_transactions")
      .insert({
        order_id: orderId,
        provider: "flutterwave",
        provider_reference: providerReference,
        flutterwave_subaccount_id: payout.flutterwave_subaccount_id,
        amount_ugx: order.total_paid_ugx,
        status: "initiated",
        kind: "ticket_sale",
        provider_transaction_id: null,
        settlement_status: "pending_t1",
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
      const charge = await initiateSandboxMobileMoneyCharge({
        txRef: providerReference,
        amountUgx: order.total_paid_ugx,
        phoneE164: order.buyer_phone_e164,
        fullname: order.buyer_name || "PasiPay Ticket Buyer",
        network,
        subaccounts: [{
          id: payout.flutterwave_subaccount_id,
          transaction_charge_type: "flat",
          transaction_charge: order.platform_fee_ugx + order.provider_fee_ugx,
        }],
        meta: {
          order_id: orderId,
          disclosed_seller: payout.legal_name,
          channel: "web",
        },
      });
      if (!isRecord(charge) || charge.status !== "success") {
        const { error: failedPaymentError } = await admin
          .from("payment_transactions").update({ status: "failed" }).eq("id", transaction.id);
        if (failedPaymentError) return apiError("PAYMENT_STATE_UPDATE_FAILED", "The unsuccessful payment attempt could not be recorded.", 503);
        return apiError("PAYMENT_INITIATION_FAILED", "The Mobile Money prompt could not be started.", 502);
      }
      const chargeData = isRecord(charge.data) ? charge.data : null;
      const providerTransactionId = chargeData && (typeof chargeData.id === "string" || typeof chargeData.id === "number")
        ? String(chargeData.id)
        : null;
      const { error: pendingPaymentError } = await admin
        .from("payment_transactions")
        .update({ status: "pending", provider_transaction_id: providerTransactionId })
        .eq("id", transaction.id);
      if (pendingPaymentError) return apiError("PAYMENT_STATE_UPDATE_FAILED", "The payment prompt started but its state could not be recorded.", 503);
      return apiSuccess({
        order_id: orderId,
        provider_reference: providerReference,
        status: "pending",
        expires_at: order.expires_at,
      });
    } catch {
      const { error: failedPaymentError } = await admin
        .from("payment_transactions").update({ status: "failed" }).eq("id", transaction.id);
      if (failedPaymentError) return apiError("PAYMENT_STATE_UPDATE_FAILED", "The unsuccessful payment attempt could not be recorded.", 503);
      return apiError("PAYMENT_INITIATION_FAILED", "The Mobile Money prompt could not be started.", 502);
    }
  }

  if (
    path[0] === "public" &&
    path[1] === "orders" &&
    path.length === 3 &&
    method === "GET"
  ) {
    const limited = await enforceRateLimit(request, "public-order-status", 10, 900);
    if (limited) return limited;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_public_order_status", { p_reference: path[2] });
    if (error) return apiError("ORDER_STATUS_UNAVAILABLE", "Order status could not be loaded.", 503);
    if (!data?.length) return apiError("ORDER_NOT_FOUND", "The order reference is invalid or unavailable.", 404);
    return apiSuccess(data[0]);
  }

  if (key === "/public/ticket-replacements" && method === "POST") {
    const limited = await enforceRateLimit(request, "ticket-replacement", 3, 3600);
    if (limited) return limited;
    const parsed = await readJsonObject(request);
    if (!parsed.ok
      || typeof parsed.value.ticket_code !== "string"
      || typeof parsed.value.phone_e164 !== "string"
      || typeof parsed.value.security_code !== "string") {
      return apiError("INVALID_REPLACEMENT", "Provide the ticket code, holder phone number, and six-digit security code.", 400);
    }
    const payerPhone = typeof parsed.value.payer_phone_e164 === "string"
      ? parsed.value.payer_phone_e164
      : (typeof parsed.value.phone_e164 === "string" ? parsed.value.phone_e164 : "");
    if (!payerPhone) return apiError("INVALID_REPLACEMENT", "Provide a valid payer phone number.", 400);
    const supabase = await createClient();
    const { data: requests, error: requestError } = await supabase.rpc("request_ticket_replacement", {
      p_ticket_code: parsed.value.ticket_code,
      p_phone_e164: parsed.value.phone_e164,
      p_security_code: parsed.value.security_code,
    });
    if (requestError) return apiError("REPLACEMENT_REQUEST_FAILED", "The replacement request could not be validated.", 400);
    const replacement = requests?.[0];
    if (!replacement) return apiError("REPLACEMENT_NOT_FOUND", "The ticket could not be found.", 404);
    if (replacement.result === "locked") {
      return apiError("SECURITY_CODE_RATE_LIMITED", "Too many security-code attempts. Wait 15 minutes before trying again.", 429);
    }
    if (replacement.result === "pin_mismatch") {
      return apiError("SECURITY_CODE_MISMATCH", "The security code does not match.", 403);
    }
    if (replacement.result === "not_found") {
      return apiError("REPLACEMENT_NOT_FOUND", "The ticket could not be found.", 404);
    }
    if (replacement.result === "not_eligible") {
      return apiError("REPLACEMENT_NOT_ELIGIBLE", "This ticket is not eligible for replacement.", 409);
    }
    if (!flutterwaveIsConfigured()) {
      return unavailable("Sandbox Flutterwave credentials are not configured.");
    }
    const network = detectUgandaMobileNetwork(payerPhone);
    if (!network) {
      return apiError("MOBILE_NETWORK_UNSUPPORTED", "Use an MTN or Airtel Uganda number for the replacement fee.", 400);
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side payment processing is not configured.");
    const providerReference = `PP-RPL-${replacement.replacement_id.replace(/-/g, "").slice(0, 12).toUpperCase()}-1`;
    const { data: payment, error: paymentError } = await admin
      .from("payment_transactions")
      .insert({
        order_id: null,
        provider: "flutterwave",
        provider_reference: providerReference,
        amount_ugx: replacement.fee_ugx,
        status: "initiated",
        kind: "ticket_replacement",
        replacement_id: replacement.replacement_id,
        provider_transaction_id: null,
        flutterwave_subaccount_id: null,
        settlement_status: "pending_t1",
        callback_payload: null,
        confirmed_at: null,
      })
      .select("id")
      .single();
    if (paymentError || !payment) {
      return apiError("REPLACEMENT_PAYMENT_FAILED", "The replacement fee payment could not be started.", 503);
    }
    await admin
      .from("ticket_replacements")
      .update({ payment_transaction_id: payment.id, payer_phone_e164: payerPhone })
      .eq("id", replacement.replacement_id);
    try {
      const charge = await initiateSandboxMobileMoneyCharge({
        txRef: providerReference,
        amountUgx: replacement.fee_ugx,
        phoneE164: payerPhone,
        fullname: "PasiPay Replacement Fee",
        network,
        meta: {
          replacement_id: replacement.replacement_id,
          old_ticket_id: replacement.old_ticket_id,
          channel: "web",
        },
      });
      if (!isRecord(charge) || charge.status !== "success") {
        const { error: failedPaymentError } = await admin
          .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
        if (failedPaymentError) return apiError("REPLACEMENT_PAYMENT_STATE_FAILED", "The unsuccessful replacement payment could not be recorded.", 503);
        return apiError("REPLACEMENT_PAYMENT_FAILED", "The Mobile Money prompt could not be started.", 502);
      }
      const chargeData = isRecord(charge.data) ? charge.data : null;
      const providerTransactionId = chargeData && (typeof chargeData.id === "string" || typeof chargeData.id === "number")
        ? String(chargeData.id)
        : null;
      const { error: pendingPaymentError } = await admin
        .from("payment_transactions")
        .update({ status: "pending", provider_transaction_id: providerTransactionId })
        .eq("id", payment.id);
      if (pendingPaymentError) return apiError("REPLACEMENT_PAYMENT_STATE_FAILED", "The replacement payment prompt started but its state could not be recorded.", 503);
      return apiSuccess({
        replacement_id: replacement.replacement_id,
        fee_ugx: replacement.fee_ugx,
        expires_at: replacement.expires_at,
        status: "fee_pending",
      });
    } catch {
      const { error: failedPaymentError } = await admin
        .from("payment_transactions").update({ status: "failed" }).eq("id", payment.id);
      if (failedPaymentError) return apiError("REPLACEMENT_PAYMENT_STATE_FAILED", "The unsuccessful replacement payment could not be recorded.", 503);
      return apiError("REPLACEMENT_PAYMENT_FAILED", "The Mobile Money prompt could not be started.", 502);
    }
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
      .select("legal_entity_type, legal_name, kyc_status, flutterwave_subaccount_id, payout_bank_code, payout_account_masked, verified_at")
      .eq("organizer_id", auth.context.user.id)
      .maybeSingle();
    if (error) return apiError("PAYOUT_ACCOUNT_UNAVAILABLE", "Payout account details could not be loaded.", 503);
    return apiSuccess(data);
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
    const identityNumber = form.get("identity_number");
    const uraTin = form.get("ura_tin");
    const destinationType = form.get("payout_destination_type");
    const accountBank = form.get("account_bank");
    const accountNumber = form.get("account_number");
    const branchCode = form.get("branch_code");
    const normalizedName = typeof legalName === "string" ? legalName.trim() : "";
    const normalizedIdentity = typeof identityNumber === "string" ? identityNumber.trim() : "";
    const normalizedAccount = typeof accountNumber === "string" ? accountNumber.trim() : "";
    const destinationTypeAllowed = destinationType === "bank"
      || destinationType === "mtn_momo"
      || destinationType === "airtel_momo";
    if ((entityType !== "individual" && entityType !== "registered_business")
      || !normalizedName
      || normalizedName.length > 200
      || normalizedIdentity.length < 4
      || normalizedIdentity.length > 64
      || !destinationTypeAllowed
      || typeof accountBank !== "string"
      || !/^[A-Za-z0-9_-]{1,32}$/.test(accountBank)
      || normalizedAccount.length < 6
      || normalizedAccount.length > 34
      || (destinationType === "bank"
        && (typeof branchCode !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(branchCode)))
      || (destinationType === "mtn_momo" && accountBank.toUpperCase() !== "MTN")
      || (destinationType === "airtel_momo" && accountBank.toUpperCase() !== "AIRTEL")
      || (typeof uraTin === "string" && uraTin.trim().length > 64)
      || (entityType === "registered_business" && (typeof uraTin !== "string" || !uraTin.trim()))) {
      return apiError("INVALID_KYC_SUBMISSION", "Check the legal, identity, and payout destination details.", 400);
    }

    const documentTypes = [
      ["identity_document", "identity_document"],
      ["payout_proof", "payout_proof"],
      ["business_registration", "business_registration"],
      ["beneficial_ownership", "beneficial_ownership"],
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
    if (!providedTypes.has("identity_document")
      || !providedTypes.has("payout_proof")
      || (entityType === "registered_business" && !providedTypes.has("business_registration"))) {
      return apiError("KYC_DOCUMENTS_REQUIRED", "Upload identity, payout-ownership, and (for businesses) registration documents.", 400);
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

    let identityEncrypted: ReturnType<typeof encryptSensitiveValue>;
    let accountEncrypted: ReturnType<typeof encryptSensitiveValue>;
    let tinEncrypted: ReturnType<typeof encryptSensitiveValue> | null = null;
    try {
      identityEncrypted = encryptSensitiveValue(normalizedIdentity);
      accountEncrypted = encryptSensitiveValue(normalizedAccount);
      if (typeof uraTin === "string" && uraTin.trim()) {
        tinEncrypted = encryptSensitiveValue(uraTin.trim());
      }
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

    const lastFour = normalizedAccount.slice(-4);
    const maskedAccount = `****${lastFour}`;
    const { error: payoutUpsertError } = await admin
      .from("organizer_payout_accounts")
      .upsert({
        organizer_id: auth.context.user.id,
        legal_entity_type: entityType,
        legal_name: normalizedName,
        nin_or_reg_number: `****${normalizedIdentity.slice(-4)}`,
        ura_tin: null,
        kyc_status: "pending",
        flutterwave_subaccount_id: null,
        payout_destination_type: destinationType,
        payout_bank_code: accountBank.toUpperCase(),
        payout_branch_code: destinationType === "bank" && typeof branchCode === "string" ? branchCode.trim() : null,
        payout_account_masked: maskedAccount,
        payout_destination_ciphertext: accountEncrypted.ciphertext,
        payout_destination_iv: accountEncrypted.iv,
        payout_destination_auth_tag: accountEncrypted.authTag,
        identity_number_ciphertext: identityEncrypted.ciphertext,
        identity_number_iv: identityEncrypted.iv,
        identity_number_auth_tag: identityEncrypted.authTag,
        ura_tin_ciphertext: tinEncrypted?.ciphertext ?? null,
        ura_tin_iv: tinEncrypted?.iv ?? null,
        ura_tin_auth_tag: tinEncrypted?.authTag ?? null,
        subaccount_provisioning_status: "not_started",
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
    if (!input) return apiError("INVALID_EVENT", "Provide a valid event, fee bearer, and 1–20 unique ticket types.", 400);
    const { data, error } = await auth.context.supabase.rpc("create_event_draft_idempotent", {
      p_name: input.name,
      p_description: typeof input.description === "string" ? input.description : null,
      p_venue: input.venue,
      p_starts_at: input.startsAt,
      p_gateway_fee_bearer: input.gatewayFeeBearer,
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

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "ushers" && method === "GET") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const { data: event, error: eventError } = await auth.context.supabase
      .from("events")
      .select("id")
      .eq("id", path[2])
      .maybeSingle();
    if (eventError) return apiError("EVENT_UNAVAILABLE", "Event ownership could not be verified.", 503);
    if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    const { data, error } = await auth.context.supabase
      .from("usher_assignments")
      .select("id, usher_id, event_id, status, created_at")
      .eq("organizer_id", auth.context.user.id)
      .eq("status", "active")
      .is("event_id", null)
      .order("created_at", { ascending: false });
    if (error) return apiError("USHERS_UNAVAILABLE", "Usher assignments could not be loaded.", 503);
    const admin = createAdminClient();
    if (!admin) return unavailable("Usher assignments require server-side Supabase administration to be configured.");
    const usherIds = [...new Set((data ?? []).map((assignment) => assignment.usher_id))];
    const { data: profiles, error: profilesError } = usherIds.length
      ? await admin.from("profiles").select("id, full_name, status").in("id", usherIds)
      : { data: [], error: null };
    if (profilesError) return apiError("USHERS_UNAVAILABLE", "Usher profile details could not be loaded.", 503);
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    return apiSuccess((data ?? []).map((assignment) => ({
      ...assignment,
      full_name: profileById.get(assignment.usher_id)?.full_name ?? "Invited Usher",
      account_status: profileById.get(assignment.usher_id)?.status ?? "unknown",
    })));
  }

  if (path[0] === "organizer" && path[1] === "events" && path.length === 4 && path[3] === "ushers" && method === "POST") {
    const auth = await requireUser(organizerRoles);
    if (!auth.ok) return auth.response;
    const eventId = path[2];
    if (!isUuid(eventId)) return apiError("INVALID_EVENT_ID", "The event ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.email !== "string" || typeof parsed.value.full_name !== "string") {
      return apiError("INVALID_INVITATION", "Provide an usher name and email address.", 400);
    }
    const name = parsed.value.full_name.trim();
    const email = parsed.value.email.trim().toLowerCase();
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError("INVALID_INVITATION", "Provide a valid usher name and email address.", 400);
    }
    const limited = await enforceRateLimit(request, "usher-invites", 5, 86400, auth.context.user.id);
    if (limited) return limited;
    const { data: event, error: eventError } = await auth.context.supabase
      .from("events")
      .select("id")
      .eq("id", eventId)
      .maybeSingle();
    if (eventError) return apiError("EVENT_UNAVAILABLE", "Event ownership could not be verified.", 503);
    if (!event) return apiError("EVENT_NOT_FOUND", "The event was not found.", 404);
    const admin = createAdminClient();
    if (!admin) return unavailable("Usher invitations require server-side Supabase administration to be configured.");
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    if (!siteUrl) return unavailable("Usher invitations require the canonical site URL to be configured.");
    const { data: invite, error: inviteError } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: {
        redirectTo: new URL("/auth/callback?next=/auth/change-password", siteUrl).toString(),
        data: { full_name: name },
      },
    });
    if (inviteError || !invite.user?.id || !invite.properties?.action_link) {
      return apiError("INVITATION_FAILED", "The usher invitation could not be created.", 503);
    }
    const { error: assignmentError } = await admin.rpc("assign_invited_usher", {
      p_actor_id: auth.context.user.id,
      p_event_id: eventId,
      p_usher_id: invite.user.id,
      p_request_id: requestId(request),
    });
    if (assignmentError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(invite.user.id);
      if (cleanupError) {
        return apiError("INVITATION_CLEANUP_FAILED", "Invitation setup failed and support must remove the unused invited account.", 503);
      }
      return apiError("INVITATION_FAILED", "The usher assignment could not be completed.", 503);
    }
    return apiSuccess({ usher_id: invite.user.id, invitation_url: invite.properties.action_link, scope: "all_events_for_organizer" }, 201);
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
      typeof parsed.value.event_id !== "string" ||
      typeof parsed.value.security_code !== "string") {
      return apiError("INVALID_CHECK_IN", "Provide a ticket code, event ID, and six-digit security code.", 400);
    }
    const ticketCode = parsed.value.ticket_code.trim();
    const eventId = parsed.value.event_id;
    const securityCode = parsed.value.security_code;
    if (!ticketCode || ticketCode.length > 128 || !isUuid(eventId)) {
      return apiError("INVALID_CHECK_IN", "The ticket code or event ID is invalid.", 400);
    }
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
      .eq("role", "admin")
      .order("created_at", { ascending: false });
    if (error) return apiError("ADMINS_UNAVAILABLE", "Admin accounts could not be loaded.", 503);
    return apiSuccess(data ?? []);
  }

  if (key === "/chief-admin/admins" && method === "POST") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    const parsed = await readJsonObject(request);
    if (!parsed.ok || typeof parsed.value.email !== "string" || typeof parsed.value.full_name !== "string") {
      return apiError("INVALID_INVITATION", "Provide an Admin name and email address.", 400);
    }
    const name = parsed.value.full_name.trim();
    const email = parsed.value.email.trim().toLowerCase();
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError("INVALID_INVITATION", "Provide a valid Admin name and email address.", 400);
    }
    const limited = await enforceRateLimit(request, "admin-invites", 3, 86400, auth.context.user.id);
    if (limited) return limited;
    const admin = createAdminClient();
    if (!admin) return unavailable("Admin invitations require server-side Supabase administration to be configured.");
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    if (!siteUrl) return unavailable("Admin invitations require the canonical site URL to be configured.");
    const { data: invite, error: inviteError } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: {
        redirectTo: new URL("/auth/callback?next=/admin", siteUrl).toString(),
        data: { full_name: name },
      },
    });
    if (inviteError || !invite.user?.id || !invite.properties?.action_link) {
      return apiError("INVITATION_FAILED", "The Admin invitation could not be created.", 503);
    }
    const { error: assignmentError } = await admin.rpc("assign_invited_admin", {
      p_actor_id: auth.context.user.id,
      p_admin_id: invite.user.id,
      p_request_id: requestId(request),
    });
    if (assignmentError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(invite.user.id);
      if (cleanupError) {
        return apiError("INVITATION_CLEANUP_FAILED", "Invitation setup failed and support must remove the unused invited account.", 503);
      }
      return apiError("INVITATION_FAILED", "The Admin account could not be assigned.", 503);
    }
    return apiSuccess({ admin_id: invite.user.id, invitation_url: invite.properties.action_link }, 201);
  }

  if (path[0] === "chief-admin" && path[1] === "admins" && path.length === 3 && method === "PATCH") {
    const auth = await requireUser(chiefRoles);
    if (!auth.ok) return auth.response;
    if (!isUuid(path[2])) return apiError("INVALID_ADMIN_ID", "The Admin ID is invalid.", 400);
    const parsed = await readJsonObject(request);
    if (!parsed.ok ||
      (parsed.value.role !== "admin" && parsed.value.role !== "organizer") ||
      (parsed.value.status !== "active" && parsed.value.status !== "suspended" && parsed.value.status !== "locked")) {
      return apiError("INVALID_ADMIN_UPDATE", "Choose an allowed Admin role and account status.", 400);
    }
    const { error } = await auth.context.supabase.rpc("update_admin_account", {
      p_admin_id: path[2],
      p_role: parsed.value.role,
      p_status: parsed.value.status,
      p_request_id: requestId(request),
    });
    if (error) return apiError("ADMIN_UPDATE_FAILED", "The Admin account could not be updated.", 409);
    return apiSuccess({ id: path[2], role: parsed.value.role, status: parsed.value.status });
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
    if (!flutterwaveIsConfigured()) {
      return unavailable("Sandbox Flutterwave refunds are not configured.");
    }
    const admin = createAdminClient();
    if (!admin) return unavailable("Server-side refund processing is not configured.");
    const { data: payment, error: paymentError } = await admin
      .from("payment_transactions")
      .select("id, order_id, provider_transaction_id, provider_reference, amount_ugx, status, kind")
      .eq("id", path[2])
      .maybeSingle();
    if (paymentError) return apiError("PAYMENT_LOOKUP_FAILED", "The payment transaction could not be loaded.", 503);
    if (!payment || !payment.order_id || !payment.provider_transaction_id || payment.kind !== "ticket_sale"
      || (payment.status !== "succeeded" && payment.status !== "disputed")) {
      return apiError("PAYMENT_NOT_REFUNDABLE", "Only verified ticket-sale payments can be refunded.", 409);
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
      providerRefund = await initiateSandboxFlutterwaveRefund(payment.provider_transaction_id, payment.amount_ugx);
    } catch {
      const { error: failedError } = await admin
        .from("payment_refund_requests")
        .update({ status: "failed" })
        .eq("id", refundRequest.id);
      if (failedError) return apiError("REFUND_STATE_UPDATE_FAILED", "The failed refund request could not be recorded.", 503);
      return apiError("PROVIDER_REFUND_FAILED", "Flutterwave did not accept the refund request.", 502);
    }
    if (!isRecord(providerRefund) || providerRefund.status !== "success") {
      const { error: failedError } = await admin
        .from("payment_refund_requests")
        .update({ status: "failed" })
        .eq("id", refundRequest.id);
      if (failedError) return apiError("REFUND_STATE_UPDATE_FAILED", "The failed refund request could not be recorded.", 503);
      return apiError("PROVIDER_REFUND_FAILED", "Flutterwave did not accept the refund request.", 502);
    }
    const providerRefundData = isRecord(providerRefund.data) ? providerRefund.data : null;
    const providerRefundReference = providerRefundData && typeof providerRefundData.flw_ref === "string"
      ? providerRefundData.flw_ref
      : providerRefundData && typeof providerRefundData.id === "string"
        ? providerRefundData.id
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

    if (!flutterwaveIsConfigured()) {
      return unavailable("Sandbox Flutterwave account resolution and subaccount provisioning are not configured.");
    }
    const { data: payout, error: payoutError } = await admin
      .from("organizer_payout_accounts")
      .select("id, legal_entity_type, legal_name, payout_destination_type, payout_bank_code, payout_branch_code, payout_destination_ciphertext, payout_destination_iv, payout_destination_auth_tag, kyc_status, flutterwave_subaccount_id, subaccount_provisioning_status")
      .eq("organizer_id", path[2])
      .maybeSingle();
    if (payoutError) return apiError("KYC_ACCOUNT_UNAVAILABLE", "The payout destination could not be loaded.", 503);
    if (!payout) return apiError("KYC_ACCOUNT_NOT_FOUND", "No Organizer payout account was submitted.", 404);
    if (payout.kyc_status === "verified" && payout.flutterwave_subaccount_id) {
      return apiSuccess({ organizer_id: path[2], status: "verified", subaccount_id: payout.flutterwave_subaccount_id });
    }
    if (payout.subaccount_provisioning_status !== "not_started") {
      return apiError("SUBACCOUNT_PROVISIONING_LOCKED", "Subaccount provisioning is already in progress or requires manual review.", 409);
    }

    const { data: documents, error: docsError } = await admin
      .from("kyc_documents")
      .select("id, doc_type, status, submission_id")
      .eq("organizer_id", path[2])
      .neq("status", "purged")
      .order("submitted_at", { ascending: false });
    if (docsError) return apiError("KYC_DOCUMENTS_UNAVAILABLE", "KYC documents could not be checked.", 503);
    const latestSubmissionId = documents?.[0]?.submission_id;
    const currentDocuments = (documents ?? []).filter((document) => document.submission_id === latestSubmissionId);
    const presentTypes = new Set(currentDocuments.map((document) => document.doc_type));
    if (!latestSubmissionId
      || !presentTypes.has("identity_document")
      || !presentTypes.has("payout_proof")
      || (payout.legal_entity_type === "registered_business" && !presentTypes.has("business_registration"))) {
      return apiError("KYC_DOCUMENTS_INCOMPLETE", "Required documents for this legal entity have not been submitted.", 409);
    }

    if (!payout.payout_destination_ciphertext || !payout.payout_destination_iv || !payout.payout_destination_auth_tag) {
      return apiError("PAYOUT_DESTINATION_MISSING", "The encrypted payout destination is incomplete.", 409);
    }
    let accountNumber: string;
    try {
      accountNumber = decryptSensitiveValue({
        ciphertext: payout.payout_destination_ciphertext,
        iv: payout.payout_destination_iv,
        authTag: payout.payout_destination_auth_tag,
      });
    } catch {
      return unavailable("Payout destination encryption could not be opened.");
    }
    let resolution: unknown;
    try {
      resolution = await resolveSandboxPayoutAccount({
        accountBank: payout.payout_bank_code,
        accountNumber,
      });
    } catch (error) {
      const upstreamStatus = error instanceof FlutterwaveRequestError ? error.status : null;
      console.error("Flutterwave payout-account resolution failed", {
        request_id: requestId(request),
        upstream_status: upstreamStatus,
      });
      if (upstreamStatus === 401 || upstreamStatus === 403) {
        return unavailable("Sandbox Flutterwave credentials were rejected. Check the server-side sandbox configuration.");
      }
      if (upstreamStatus === 400 || upstreamStatus === 422) {
        return apiError(
          "PAYOUT_DESTINATION_REJECTED",
          "Flutterwave rejected the payout destination. Check the bank or operator code and account details.",
          422,
        );
      }
      return apiError("PAYOUT_ACCOUNT_RESOLUTION_FAILED", "Flutterwave could not verify the payout destination.", 502);
    }
    const resolutionData = isRecord(resolution) && isRecord(resolution.data) ? resolution.data : null;
    const officialAccountName = resolutionData && typeof resolutionData.account_name === "string"
      ? resolutionData.account_name.trim()
      : "";
    if (!isRecord(resolution) || resolution.status !== "success" || !officialAccountName) {
      return apiError("PAYOUT_ACCOUNT_UNRESOLVED", "Flutterwave did not return a registered payout-account name.", 422);
    }
    const nameMatchScore = payoutNameMatchScore(officialAccountName, payout.legal_name);
    const { error: matchRecordError } = await admin
      .from("organizer_payout_accounts")
      .update({
        payout_account_name: officialAccountName,
        payout_name_match_score: nameMatchScore,
      })
      .eq("organizer_id", path[2]);
    if (matchRecordError) return apiError("PAYOUT_NAME_MATCH_SAVE_FAILED", "The resolved payout name could not be recorded.", 503);
    const beneficialOwnershipUploaded = presentTypes.has("beneficial_ownership");
    const nameMatchOverride = parsed.value.name_match_override === true;
    if (nameMatchScore < 85 && !(nameMatchOverride && beneficialOwnershipUploaded && reason.length >= 10)) {
      return apiError("PAYOUT_NAME_MISMATCH", `Payout name match is ${nameMatchScore}%; upload beneficial-ownership evidence and provide a documented Chief Admin override.`, 409);
    }

    const { data: claim, error: claimError } = await admin
      .from("organizer_payout_accounts")
      .update({ subaccount_provisioning_status: "in_progress" })
      .eq("organizer_id", path[2])
      .eq("subaccount_provisioning_status", "not_started")
      .select("id")
      .maybeSingle();
    if (claimError) return apiError("SUBACCOUNT_PROVISIONING_FAILED", "The payout account could not be locked for provisioning.", 503);
    if (!claim) return apiError("SUBACCOUNT_PROVISIONING_LOCKED", "Subaccount provisioning is already in progress.", 409);

    let subaccount: unknown;
    try {
      subaccount = await createSandboxSubaccount({
        accountBank: payout.payout_bank_code,
        accountNumber,
        businessName: payout.legal_name,
        splitValue: PASIPAY_COMMISSION_PERCENT,
        meta: {
          branch_code: payout.payout_branch_code ?? "",
          pasipay_organizer_id: path[2],
        },
      });
    } catch {
      await admin.from("organizer_payout_accounts")
        .update({ subaccount_provisioning_status: "failed" })
        .eq("organizer_id", path[2]);
      return apiError("SUBACCOUNT_CREATION_FAILED", "Flutterwave subaccount provisioning failed; manual review is required before retry.", 502);
    }
    const subaccountData = isRecord(subaccount) && isRecord(subaccount.data) ? subaccount.data : null;
    const subaccountId = subaccountData && typeof subaccountData.subaccount_id === "string"
      ? subaccountData.subaccount_id
      : subaccountData && typeof subaccountData.id === "string"
        ? subaccountData.id
        : "";
    if (!isRecord(subaccount) || subaccount.status !== "success" || !subaccountId) {
      await admin.from("organizer_payout_accounts")
        .update({ subaccount_provisioning_status: "failed" })
        .eq("organizer_id", path[2]);
      return apiError("SUBACCOUNT_CREATION_FAILED", "Flutterwave did not return a subaccount reference.", 502);
    }

    const reviewedAt = new Date();
    const { error: approvedError } = await admin
      .from("organizer_payout_accounts")
      .update({
        payout_account_name: officialAccountName,
        payout_name_match_score: nameMatchScore,
        flutterwave_subaccount_id: subaccountId,
        kyc_status: "verified",
        verified_at: reviewedAt.toISOString(),
        kyc_closed_at: null,
        kyc_retention_until: null,
        subaccount_provisioning_status: "completed",
      })
      .eq("organizer_id", path[2]);
    if (approvedError) {
      await admin.from("system_notifications").insert({
        severity: "critical",
        category: "subaccount_persist_failed",
        dedupe_key: `subaccount-persist-failed:${path[2]}`,
        message: "Flutterwave created a subaccount but PasiPay could not save the verified KYC record.",
        status: "open",
      });
      return apiError("KYC_APPROVAL_PERSIST_FAILED", "Flutterwave created a subaccount but verification could not be saved; contact support.", 503);
    }
    const { error: docsUpdateError } = await admin
      .from("kyc_documents")
      .update({
        status: "verified",
        purge_at: null,
        reviewed_at: reviewedAt.toISOString(),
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
      metadata: { name_match_score: nameMatchScore, name_match_override: nameMatchScore < 85 },
      request_id: requestId(request),
    });
    if (approvalAuditError) return apiError("KYC_AUDIT_FAILED", "The KYC approval could not be audit-logged.", 503);
    return apiSuccess({ organizer_id: path[2], status: "verified", subaccount_id: subaccountId, name_match_score: nameMatchScore });
  }

  if (path.length > 0) return apiError("NOT_FOUND", "The API endpoint was not found.", 404);
  return apiError("NOT_FOUND", "The API endpoint was not found.", 404);
}

export async function GET(request: Request) {
  const path = new URL(request.url).pathname;
  if ([
    "/api/v1/operations/maintenance",
    "/api/v1/operations/sms-outbox",
    "/api/v1/operations/efris-invoices",
  ].includes(path)) {
    return dispatch(request, "POST");
  }
  return dispatch(request, "GET");
}

export async function POST(request: Request) {
  const response = await dispatch(request.clone(), "POST");
  if (new URL(request.url).pathname !== "/api/v1/webhooks/africastalking/inbound-sms" || !response.ok) {
    return response;
  }

  const payload: unknown = await response.clone().json().catch(() => null);
  if (!isRecord(payload) || !isRecord(payload.data) || typeof payload.data.reply !== "string") {
    return response;
  }
  const reply = payload.data.reply
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 155);
  if (!reply) return apiError("SMS_REPLY_INVALID", "The SMS reply could not be prepared for delivery.", 500);

  const form = new URLSearchParams(await request.clone().text());
  const inboundMessageId = form.get("id") || form.get("messageId");
  const from = form.get("from");
  if (!inboundMessageId || !from) {
    return apiError("INVALID_SMS_CALLBACK", "The SMS callback fields are incomplete.", 400);
  }
  const normalizedFrom = from.replace(/^0/, "+256");
  const phoneE164 = normalizedFrom.startsWith("+") ? normalizedFrom : `+${normalizedFrom}`;
  const admin = createAdminClient();
  if (!admin) return unavailable("Server-side SMS reply delivery is not configured.");

  const retryThreshold = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: pendingReply, error: pendingError } = await admin.from("sms_messages")
    .update({ status: "reply_pending", reply_text: reply, last_attempt_at: new Date().toISOString() })
    .eq("provider_message_id", inboundMessageId)
    .eq("direction", "inbound")
    .or(`status.in.(received,reply_failed),and(status.eq.reply_pending,last_attempt_at.lt.${retryThreshold})`)
    .select("id")
    .maybeSingle();
  if (pendingError || !pendingReply) {
    return apiError("SMS_REPLY_RECORD_FAILED", "The SMS reply could not be queued for delivery.", 503);
  }

  let providerMessageId: string;
  try {
    const sent = await sendSandboxSms([phoneE164], reply);
    const recipient = sent.SMSMessageData?.Recipients?.[0];
    if (!recipient?.messageId) {
      const { error: failedReplyError } = await admin.from("sms_messages")
        .update({ status: "reply_failed" })
        .eq("provider_message_id", inboundMessageId)
        .eq("direction", "inbound");
      if (failedReplyError) {
        return apiError("SMS_REPLY_RECORD_FAILED", "The failed SMS reply could not be recorded for retry.", 503);
      }
      return apiError("SMS_REPLY_DELIVERY_FAILED", "The SMS provider did not accept the reply.", 502);
    }
    providerMessageId = recipient.messageId;
  } catch {
    const { error: failedReplyError } = await admin.from("sms_messages")
      .update({ status: "reply_failed" })
      .eq("provider_message_id", inboundMessageId)
      .eq("direction", "inbound");
    if (failedReplyError) {
      return apiError("SMS_REPLY_RECORD_FAILED", "The failed SMS reply could not be recorded for retry.", 503);
    }
    return apiError("SMS_REPLY_DELIVERY_FAILED", "The SMS reply could not be sent. Retry the request later.", 502);
  }

  const { error: logError } = await admin.from("sms_messages").insert({
    provider_message_id: providerMessageId,
    direction: "outbound",
    phone_e164: phoneE164,
    message_type: "inbound_reply",
    related_order_id: null,
    related_ticket_id: null,
    status: "sent",
    failure_code: null,
    delivered_at: null,
    attempt_count: 1,
    idempotency_key: `inbound-reply:${inboundMessageId}:${providerMessageId}`,
  });
  if (logError && logError.code !== "23505") {
    return apiError("SMS_REPLY_RECORD_FAILED", "The accepted SMS reply could not be recorded.", 503);
  }
  const { error: sentError } = await admin.from("sms_messages")
    .update({ status: "replied", reply_text: null })
    .eq("provider_message_id", inboundMessageId)
    .eq("direction", "inbound");
  if (sentError) {
    return apiError("SMS_REPLY_RECORD_FAILED", "The accepted SMS reply state could not be recorded.", 503);
  }
  return apiSuccess({ ...payload.data, reply, delivery_status: "accepted" }, response.status);
}

export async function PATCH(request: Request) {
  return dispatch(request, "PATCH");
}
