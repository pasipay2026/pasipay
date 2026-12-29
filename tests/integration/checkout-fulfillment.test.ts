import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  rateLimit: vi.fn(),
  refundProvider: vi.fn(),
  adminRpc: vi.fn(),
  userRpc: vi.fn(),
  createClient: vi.fn(),
  adminClient: vi.fn(),
  ticketRows: [] as Record<string, unknown>[],
  ticketTypes: [] as Record<string, unknown>[],
  ticketQrDataUrl: vi.fn(),
  transaction: null as Record<string, unknown> | null,
  pendingOrder: null as Record<string, unknown> | null,
  pesapalConfigured: false,
  getPesapalStatus: vi.fn(),
  submitPesapalOrder: vi.fn(),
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
  createClient: mocks.createClient,
}));

vi.mock("@/services/payments/pesapal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/payments/pesapal")>();
  return {
    ...actual,
    getPesapalTransactionStatus: mocks.getPesapalStatus,
    pesapalIsConfigured: () => mocks.pesapalConfigured,
    pesapalRefundIsConfigured: () => true,
    requestPesapalRefund: mocks.refundProvider,
    submitPesapalOrder: mocks.submitPesapalOrder,
  };
});

vi.mock("@/services/tickets/qr", () => ({
  createTicketQrDataUrl: mocks.ticketQrDataUrl,
}));

import { GET, POST } from "../../app/api/v1/[...segments]/route";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";
const orderId = "33333333-3333-4333-8333-333333333333";
const transactionId = "44444444-4444-4444-8444-444444444444";
const ticketId = "66666666-6666-4666-8666-666666666666";

function queryFor(table: string) {
  const query = {
    select: vi.fn(() => query),
    insert: vi.fn(() => query),
    update: vi.fn(() => query),
    eq: vi.fn(() => query),
    neq: vi.fn(() => query),
    in: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({
      data: table === "payment_transactions"
        ? mocks.transaction
        : table === "orders"
          ? mocks.pendingOrder
          : table === "events"
            ? { name: "Test event", starts_at: "2030-01-01T18:00:00.000Z", venue: "Kampala" }
        : null,
      error: null,
    })),
    single: vi.fn(async () => ({ data: { id: transactionId }, error: null })),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({
        data: table === "tickets"
          ? mocks.ticketRows
          : table === "ticket_types"
            ? mocks.ticketTypes
            : null,
        error: null,
      }).then(resolve, reject),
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
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_transaction_id: "pesapal-tracking-123",
      provider_reference: "PP-TEST-REFERENCE",
      replacement_id: null,
      kind: "ticket_sale",
      amount_ugx: 103000,
      status: "succeeded",
    };
    mocks.pesapalConfigured = false;
    mocks.getPesapalStatus.mockResolvedValue({
      amount: 103000,
      currency: "UGX",
      confirmation_code: "PESAPAL-CONFIRM-123",
      merchant_reference: "PP-TEST-REFERENCE",
      payment_status_description: "Completed",
      status_code: 1,
    });
    mocks.submitPesapalOrder.mockResolvedValue({
      trackingId: "pesapal-tracking-123",
      redirectUrl: "https://checkout.pesapal.test/pay",
    });
    mocks.pendingOrder = {
      id: orderId,
      total_paid_ugx: 103000,
    };
    mocks.ticketRows = [];
    mocks.ticketTypes = [];
    mocks.ticketQrDataUrl.mockImplementation(async (code: string) => `mock-qr:${code}`);
    mocks.rateLimit.mockResolvedValue(null);
    mocks.refundProvider.mockResolvedValue({ status: "accepted" });
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: { user: { id: userId, role: "attendee" }, supabase: { rpc: mocks.userRpc } },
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
    mocks.createClient.mockResolvedValue({
      rpc: mocks.userRpc,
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

  it("creates and links a signed-in ticket buyer's 15-minute reservation", async () => {
    const response = await POST(post("/public/orders", {
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Guest",
      security_code: "123456",
      items: [{ ticket_type_id: eventId, quantity: 2 }],
    }, { "idempotency-key": "guest-checkout-request-0001" }));

    expect(response.status).toBe(201);
    expect(mocks.requireUser).toHaveBeenCalledWith(["attendee", "organizer", "usher", "admin", "chief_admin"]);
    expect(mocks.adminRpc).toHaveBeenCalledWith("create_reserved_order", expect.objectContaining({
      p_event_id: eventId,
      p_security_code: "123456",
      p_idempotency_key: "guest-checkout-request-0001",
      p_channel: "web",
    }));
    expect(mocks.adminRpc).toHaveBeenCalledWith("attach_order_to_attendee", {
      p_order_id: orderId,
      p_attendee_id: userId,
    });
    expect((await response.json()).data.expires_at).toBe("2030-01-01T00:15:00.000Z");
  });

  it("does not create a reservation unless the buyer is signed in with an allowed role", async () => {
    mocks.requireUser.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: { code: "FORBIDDEN", message: "Sign in required" } }, { status: 403 }),
    });

    const response = await POST(post("/public/orders", {
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Buyer",
      security_code: "123456",
      items: [{ ticket_type_id: eventId, quantity: 1 }],
    }, { "idempotency-key": "ticket-checkout-request-01" }));

    expect(response.status).toBe(403);
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });

  it("does not return a successful reservation when account linking fails", async () => {
    mocks.adminRpc
      .mockResolvedValueOnce({
        data: [{
          order_id: orderId,
          order_reference: "PP-ORDER-REFERENCE",
          expires_at: "2030-01-01T00:15:00.000Z",
          total_paid_ugx: 103000,
        }],
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: { message: "account link failed" } });

    const response = await POST(post("/public/orders", {
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Buyer",
      security_code: "123456",
      items: [{ ticket_type_id: eventId, quantity: 1 }],
    }, { "idempotency-key": "attendee-checkout-link-0001" }));

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("ORDER_ACCOUNT_LINK_FAILED");
  });

  it("retires automated ticket messaging and self-service PIN recovery", async () => {
    const outboxResponse = await POST(post("/operations/whatsapp-outbox", {}));
    const recoveryResponse = await POST(post("/public/security-code/recovery", {
      phase: "request",
      order_reference: "PP-0123456789ABCDEF0123456789ABCDEF0123",
      phone_e164: "+256771234567",
    }));

    expect(outboxResponse.status).toBe(410);
    expect(recoveryResponse.status).toBe(410);
    expect(mocks.adminRpc).not.toHaveBeenCalled();
  });

  it("shows the underlying database error when attendee reservation creation fails", async () => {
    mocks.adminRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "create_reserved_order: payout account is incomplete" },
    });

    const response = await POST(post("/public/orders", {
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Guest",
      security_code: "123456",
      items: [{ ticket_type_id: eventId, quantity: 2 }],
    }, { "idempotency-key": "guest-checkout-error-0001" }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual({
      code: "ORDER_CREATE_FAILED",
      message: "create_reserved_order: payout account is incomplete",
    });
  });

  it("prevents another ticket buyer from starting payment on a linked order", async () => {
    mocks.pesapalConfigured = true;
    mocks.pendingOrder = {
      id: orderId,
      attendee_id: "55555555-5555-4555-8555-555555555555",
      status: "pending",
      expires_at: "2030-01-01T00:15:00.000Z",
    };

    const response = await POST(post(`/public/orders/${orderId}/payment`, {}));

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("ORDER_NOT_FOUND");
    expect(mocks.requireUser).toHaveBeenCalledWith(["attendee", "organizer", "usher", "admin", "chief_admin"]);
    expect(mocks.submitPesapalOrder).not.toHaveBeenCalled();
  });

  it("allows a non-attendee buyer to start payment for their own linked order", async () => {
    mocks.pesapalConfigured = true;
    mocks.transaction = null;
    mocks.pendingOrder = {
      id: orderId,
      attendee_id: userId,
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Organizer",
      status: "pending",
      expires_at: "2030-01-01T00:15:00.000Z",
      total_paid_ugx: 103000,
      order_reference: "PP-ORDER-REFERENCE",
    };
    mocks.requireUser.mockResolvedValueOnce({
      ok: true,
      context: { user: { id: userId, role: "organizer" }, supabase: { rpc: mocks.userRpc } },
    });

    const response = await POST(post(`/public/orders/${orderId}/payment`, {}));

    expect(response.status).toBe(200);
    expect(mocks.requireUser).toHaveBeenCalledWith(["attendee", "organizer", "usher", "admin", "chief_admin"]);
    expect(mocks.submitPesapalOrder).toHaveBeenCalledWith(expect.objectContaining({
      reference: "PP-ORDER-REFERENCE",
      amountUgx: 103000,
    }));
  });

  it("keeps legacy unlinked orders payable without an account session", async () => {
    mocks.pesapalConfigured = true;
    mocks.transaction = null;
    mocks.pendingOrder = {
      id: orderId,
      attendee_id: null,
      event_id: eventId,
      buyer_phone_e164: "+256771234567",
      buyer_name: "Legacy buyer",
      status: "pending",
      expires_at: "2030-01-01T00:15:00.000Z",
      total_paid_ugx: 103000,
      order_reference: "PP-ORDER-REFERENCE",
    };

    const response = await POST(post(`/public/orders/${orderId}/payment`, {}));

    expect(response.status).toBe(200);
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(mocks.submitPesapalOrder).toHaveBeenCalledWith(expect.objectContaining({
      reference: "PP-ORDER-REFERENCE",
      amountUgx: 103000,
    }));
  });

  it.each([
    "/webhooks/flutterwave",
    "/webhooks/africastalking/inbound-sms",
    "/webhooks/africastalking/delivery",
  ])("returns a disabled response for legacy provider route %s", async (path) => {
    const response = await POST(post(path, {}));

    expect(response.status).toBe(410);
    expect((await response.json()).error.code).toBe("LEGACY_PROVIDER_DISABLED");
    expect(mocks.adminRpc).not.toHaveBeenCalledWith("fulfill_paid_order", expect.anything());
  });

  it("verifies Pesapal IPNs before fulfilling and retains the awaiting-settlement state", async () => {
    mocks.pesapalConfigured = true;
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_reference: "PP-TEST-REFERENCE",
      amount_ugx: 103000,
      provider_transaction_id: null,
      kind: "ticket_sale",
    };

    const response = await GET(new Request(
      "https://pasipay.test/api/v1/webhooks/pesapal?OrderTrackingId=pesapal-track-123&OrderMerchantReference=PP-TEST-REFERENCE",
    ));

    expect(response.status).toBe(200);
    expect(mocks.getPesapalStatus).toHaveBeenCalledWith("pesapal-track-123");
    expect(mocks.adminRpc).toHaveBeenCalledWith("fulfill_paid_order", {
      p_order_id: orderId,
      p_provider_transaction_id: "pesapal-track-123",
      p_provider_reference: "PP-TEST-REFERENCE",
    });
    expect((await response.json()).data.status).toBe("succeeded");
  });

  it("routes the registered Pesapal IPN alias to the webhook handler", async () => {
    mocks.pesapalConfigured = true;

    const response = await GET(new Request("https://pasipay.test/pesapal/ipn"));

    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_PESAPAL_IPN");
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("keeps a Pesapal order pending when the provider reports Pending Payment", async () => {
    mocks.pesapalConfigured = true;
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider_reference: "PP-TEST-REFERENCE",
      amount_ugx: 103000,
      provider_transaction_id: "pesapal-track-pending",
      kind: "ticket_sale",
      status: "pending",
    };
    mocks.getPesapalStatus.mockResolvedValueOnce({
      status: "500",
      status_code: 0,
      error: {
        code: "payment_details_not_found",
        message: "Pending Payment",
      },
    });
    mocks.userRpc.mockImplementation(async (name: string) => (
      name === "get_public_order_status"
        ? {
          data: [{
            order_reference: "PP-TEST-REFERENCE",
            status: "pending",
            created_at: "2030-01-01T00:00:00.000Z",
            paid_at: null,
          }],
          error: null,
        }
        : { data: null, error: null }
    ));

    const response = await GET(new Request(
      "https://pasipay.test/api/v1/public/orders/PP-TEST-REFERENCE",
    ));

    expect(response.status).toBe(200);
    expect((await response.json()).data.status).toBe("pending");
    expect(mocks.rateLimit).toHaveBeenCalledWith(
      expect.any(Request),
      "public-order-status",
      120,
      900,
      "PP-TEST-REFERENCE",
    );
    expect(mocks.adminRpc).not.toHaveBeenCalledWith("fulfill_paid_order", expect.anything());
  });

  it("does not reconcile a pending order when Pesapal is not configured", async () => {
    mocks.userRpc.mockResolvedValueOnce({
      data: [{
        order_reference: "PP-ORDER-REFERENCE",
        status: "pending",
        total_paid_ugx: 103000,
        created_at: "2030-01-01T00:00:00.000Z",
        paid_at: null,
      }],
      error: null,
    });
    const response = await GET(new Request(
      "https://pasipay.test/api/v1/public/orders/PP-ORDER-REFERENCE",
    ));

    expect(response.status).toBe(200);
    expect((await response.json()).data.status).toBe("pending");
    expect(mocks.adminRpc).not.toHaveBeenCalledWith("fulfill_paid_order", expect.anything());
  });

  it("checks a QR ticket without requesting or returning the attendee security code", async () => {
    const shortCode = "K7D-M4R-NP8";
    const response = await POST(post("/usher/check-ins", {
      ticket_code: shortCode,
      event_id: eventId,
      method: "qr",
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.userRpc).toHaveBeenCalledWith("check_ticket_qr", {
      p_ticket_code: shortCode,
      p_event_id: eventId,
      p_request_id: "integration-test-request",
    });
    expect(payload.data.result).toBe("valid");
    expect(JSON.stringify(payload)).not.toContain("123456");
  });

  it("uses the short ticket code for both the displayed code and generated QR", async () => {
    const shortCode = "K7D-M4R-NP8";
    const ticketTypeId = "55555555-5555-4555-8555-555555555555";
    mocks.pendingOrder = { id: orderId, status: "paid" };
    mocks.ticketRows = [{
      id: ticketId,
      short_code: shortCode,
      status: "active",
      ticket_type_id: ticketTypeId,
    }];
    mocks.ticketTypes = [{ id: ticketTypeId, name: "General" }];

    const response = await GET(new Request(
      `https://pasipay.test/api/v1/public/orders/PP-${"A".repeat(36)}/tickets`,
    ));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data.tickets[0]).toMatchObject({
      ticket_code: shortCode,
      qr_code_data_url: `mock-qr:${shortCode}`,
    });
    expect(mocks.ticketQrDataUrl).toHaveBeenCalledWith(shortCode);
  });

  it("does not return ticket details for a QR check before the event date", async () => {
    mocks.userRpc.mockResolvedValueOnce({
      data: [{
        ticket_id: ticketId,
        event_id: eventId,
        ticket_type_name: "General",
        result: "event_not_started",
      }],
      error: null,
    });
    const response = await POST(post("/usher/check-ins", {
      ticket_code: "PP-TICKET-CODE",
      event_id: eventId,
      method: "qr",
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ result: "event_not_started" });
  });

  it("does not return ticket details or security-code status for a manual pre-event check", async () => {
    mocks.userRpc.mockResolvedValueOnce({
      data: [{
        ticket_id: ticketId,
        event_id: eventId,
        ticket_type_name: "General",
        result: "event_not_started",
        security_code_matches: true,
      }],
      error: null,
    });
    const response = await POST(post("/usher/check-ins", {
      ticket_code: "PP-TICKET-CODE",
      event_id: eventId,
      security_code: "123456",
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ result: "event_not_started" });
  });

  it("submits only a full, confirmed Pesapal refund without marking it complete", async () => {
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider: "pesapal",
      provider_confirmation_code: "PESAPAL-CONFIRM-123",
      provider_reference: "PP-TEST-REFERENCE",
      kind: "ticket_sale",
      amount_ugx: 103000,
      status: "succeeded",
    };
    const previousUsername = process.env.PESAPAL_REFUND_USERNAME;
    process.env.PESAPAL_REFUND_USERNAME = "pesapal-refunds";
    try {
      const response = await POST(post(`/chief-admin/payments/${transactionId}/refund`, {
        amount_ugx: 103000,
        reason: "Event cancelled by the organizer.",
      }));

      expect(response.status).toBe(202);
      expect(mocks.refundProvider).toHaveBeenCalledWith({
        confirmationCode: "PESAPAL-CONFIRM-123",
        amountUgx: 103000,
        username: "pesapal-refunds",
        reason: "Event cancelled by the organizer.",
      });
      expect((await response.json()).data.status).toBe("submitted");
    } finally {
      if (previousUsername === undefined) delete process.env.PESAPAL_REFUND_USERNAME;
      else process.env.PESAPAL_REFUND_USERNAME = previousUsername;
    }
  });

  it("rejects partial Pesapal refunds before contacting the provider", async () => {
    mocks.transaction = {
      id: transactionId,
      order_id: orderId,
      provider: "pesapal",
      provider_confirmation_code: "PESAPAL-CONFIRM-123",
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
