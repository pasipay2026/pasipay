import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  rateLimit: vi.fn(),
  refundProvider: vi.fn(),
  adminRpc: vi.fn(),
  userRpc: vi.fn(),
  adminClient: vi.fn(),
  transaction: null as Record<string, unknown> | null,
  replacement: null as Record<string, unknown> | null,
  verifiedResult: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/api/v1", () => ({
  apiError: (code: string, message: string, status: number) =>
    Response.json({ error: { code, message } }, { status }),
  apiSuccess: (data: unknown, status = 200, extra?: Record<string, unknown>) =>
    Response.json({ data, ...extra }, { status }),
  enforceRateLimit: mocks.rateLimit,
  isRecord: (value: unknown) => Boolean(value) && typeof value === "object" && !Array.isArray(value),
  isUuid: (value: string) => /^[0-9a-f-]{36}$/i.test(value),
  parsePage: vi.fn(),
  readJsonObject: async (request: Request) => ({ ok: true, value: await request.json() }),
  requestId: () => "integration-test-request",
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.adminClient,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/services/payments/flutterwave", () => ({
  detectUgandaMobileNetwork: () => "MTN",
  flutterwaveIsConfigured: () => true,
  initiateSandboxMobileMoneyCharge: vi.fn(),
  initiateSandboxFlutterwaveRefund: mocks.refundProvider,
  verifyFlutterwaveWebhookHash: () => true,
  verifySandboxFlutterwaveTransaction: vi.fn(async () => mocks.verifiedResult),
}));

import { GET, POST } from "../../app/api/v1/[...segments]/route";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";
const orderId = "33333333-3333-4333-8333-333333333333";
const transactionId = "44444444-4444-4444-8444-444444444444";
const replacementId = "55555555-5555-4555-8555-555555555555";
const ticketId = "66666666-6666-4666-8666-666666666666";

function queryFor(table: string) {
  const query = {
    select: vi.fn(() => query),
    insert: vi.fn(() => query),
    update: vi.fn(() => query),
    eq: vi.fn(() => query),
    neq: vi.fn(() => query),
    in: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({
      data: table === "payment_transactions"
        ? mocks.transaction
        : table === "ticket_replacements"
          ? mocks.replacement
          : null,
      error: null,
    })),
    single: vi.fn(async () => ({ data: { id: transactionId }, error: null })),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null }).then(resolve, reject),
  };
  return query;
}

function apiClient() {
  return {
    from: (table: string) => queryFor(table),
    rpc: mocks.adminRpc,
  };
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://pasipay.test/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("checkout, payment fulfillment, replacement, and check-in integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifiedResult = {
      status: "success",
      data: {
        status: "successful",
        currency: "UGX",
        tx_ref: "PP-TEST-REFERENCE",
        amount: 103000,
      },
    };
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_transaction_id: "flw-transaction-123",
      provider_reference: "PP-TEST-REFERENCE",
      replacement_id: null,
      kind: "ticket_sale",
      amount_ugx: 103000,
      status: "pending",
    };
    mocks.replacement = { old_ticket_id: ticketId };
    mocks.rateLimit.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: { user: { id: userId }, supabase: { rpc: mocks.userRpc } },
    });
    mocks.adminRpc.mockImplementation(async (name: string) => {
      if (name === "create_reserved_order") {
        return {
          data: [{
            order_id: orderId,
            order_reference: "PP-ORDER-REFERENCE",
            expires_at: "2030-01-01T00:15:00.000Z",
            total_paid_ugx: 103000,
          }],
          error: null,
        };
      }
      if (name === "fulfill_paid_order") {
        return { data: [{ already_fulfilled: false, ticket_count: 2, order_reference: "PP-ORDER-REFERENCE" }], error: null };
      }
      if (name === "complete_ticket_replacement") {
        return { data: [{ new_ticket_id: ticketId, new_ticket_code: "PP-NEW-TICKET" }], error: null };
      }
      return { data: null, error: null };
    });
    mocks.refundProvider.mockResolvedValue({
      status: "success",
      data: { flw_ref: "FLW-REFUND-123" },
    });
    mocks.userRpc.mockResolvedValue({
      data: [{
        ticket_id: ticketId,
        event_id: eventId,
        ticket_type_name: "General",
        result: "valid",
        security_code_matches: true,
      }],
      error: null,
    });
    mocks.adminClient.mockReturnValue(apiClient());
  });

  it("routes scheduler GET requests through the protected maintenance handler", async () => {
    const previousCronSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "integration-cron-secret";
    try {
      const response = await GET(new Request("https://pasipay.test/api/v1/operations/maintenance"));
      expect(response.status).toBe(401);
      expect((await response.json()).error.code).toBe("INVALID_CRON_SECRET");
    } finally {
      if (previousCronSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previousCronSecret;
    }
  });

  it("creates a 15-minute guest reservation through the privileged RPC with an idempotency key", async () => {
    const response = await POST(post("/public/orders", {
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Guest",
      security_code: "123456",
      items: [{ ticket_type_id: eventId, quantity: 2 }],
    }, { "idempotency-key": "guest-checkout-request-0001" }));

    expect(response.status).toBe(201);
    expect(mocks.adminRpc).toHaveBeenCalledWith("create_reserved_order", expect.objectContaining({
      p_event_id: eventId,
      p_security_code: "123456",
      p_idempotency_key: "guest-checkout-request-0001",
      p_channel: "web",
    }));
    expect((await response.json()).data.expires_at).toBe("2030-01-01T00:15:00.000Z");
  });

  it("verifies and fulfills a successful Flutterwave webhook idempotently", async () => {
    const response = await POST(post("/webhooks/flutterwave", {
      event: "charge.completed",
      data: { id: "flw-transaction-123", tx_ref: "PP-TEST-REFERENCE", status: "successful" },
    }));

    expect(response.status).toBe(200);
    expect(mocks.adminRpc).toHaveBeenCalledWith("fulfill_paid_order", {
      p_order_id: orderId,
      p_provider_transaction_id: "flw-transaction-123",
      p_provider_reference: "PP-TEST-REFERENCE",
    });
    expect((await response.json()).data.fulfilled).toBe(true);
  });

  it("completes replacement only after a verified replacement-fee webhook", async () => {
    mocks.verifiedResult = {
      status: "success",
      data: {
        status: "successful",
        currency: "UGX",
        tx_ref: "PP-TEST-REFERENCE",
        amount: 5000,
      },
    };
    mocks.transaction = {
      id: transactionId,
      order_id: null,
      provider_transaction_id: "flw-transaction-123",
      provider_reference: "PP-TEST-REFERENCE",
      replacement_id: replacementId,
      kind: "ticket_replacement",
      amount_ugx: 5000,
      status: "pending",
    };

    const response = await POST(post("/webhooks/flutterwave", {
      event: "charge.completed",
      data: { id: "flw-transaction-123", tx_ref: "PP-TEST-REFERENCE", status: "successful" },
    }));

    expect(response.status).toBe(200);
    expect(mocks.adminRpc).toHaveBeenCalledWith("complete_ticket_replacement", expect.objectContaining({
      p_old_ticket_id: ticketId,
      p_payment_transaction_id: transactionId,
    }));
  });

  it("returns check-in match status without echoing the attendee security code", async () => {
    const response = await POST(post("/usher/check-ins", {
      ticket_code: "PP-TICKET-CODE",
      event_id: eventId,
      security_code: "123456",
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.userRpc).toHaveBeenCalledWith("check_ticket_with_code", {
      p_ticket_code: "PP-TICKET-CODE",
      p_event_id: eventId,
      p_security_code: "123456",
    });
    expect(payload.data.security_code_matches).toBe(true);
    expect(JSON.stringify(payload)).not.toContain("123456");
  });

  it("requests only a full, idempotent refund through Flutterwave", async () => {
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_transaction_id: "flw-transaction-123",
      provider_reference: "PP-TEST-REFERENCE",
      kind: "ticket_sale",
      amount_ugx: 103000,
      status: "succeeded",
    };

    const response = await POST(post(`/chief-admin/payments/${transactionId}/refund`, {
      amount_ugx: 103000,
      reason: "Event cancelled by the organizer.",
    }));

    expect(response.status).toBe(202);
    expect(mocks.refundProvider).toHaveBeenCalledWith("flw-transaction-123", 103000);
    expect((await response.json()).data.status).toBe("submitted");
  });

  it("rejects partial refunds before contacting Flutterwave", async () => {
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_transaction_id: "flw-transaction-123",
      provider_reference: "PP-TEST-REFERENCE",
      kind: "ticket_sale",
      amount_ugx: 103000,
      status: "succeeded",
    };

    const response = await POST(post(`/chief-admin/payments/${transactionId}/refund`, {
      amount_ugx: 1000,
      reason: "Partial amount requested.",
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("PARTIAL_REFUND_UNSUPPORTED");
    expect(mocks.refundProvider).not.toHaveBeenCalled();
  });
});
