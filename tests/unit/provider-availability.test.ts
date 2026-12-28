import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSensitiveValue } from "@/services/kyc/encryption";

const mocks = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  requireUser: vi.fn(),
  readJsonObject: vi.fn(),
  rpc: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/api/v1", () => ({
  apiError: (code: string, message: string, status: number) =>
    Response.json({ error: { code, message } }, { status }),
  apiSuccess: (data: unknown, status = 200, extra?: Record<string, unknown>) =>
    Response.json({ data, ...extra }, { status }),
  enforceRateLimit: mocks.enforceRateLimit,
  isRecord: (value: unknown) => Boolean(value) && typeof value === "object" && !Array.isArray(value),
  isUuid: (value: string) => /^[0-9a-f-]{36}$/i.test(value),
  parsePage: vi.fn(),
  readJsonObject: mocks.readJsonObject,
  requestId: () => "test-request",
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

import { GET, PATCH, POST } from "../../app/api/v1/[...segments]/route";

function request(path: string, method: "GET" | "POST" | "PATCH" = "POST", body = "{}") {
  return new Request(`https://pasipay.test/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(method === "GET" ? {} : { body }),
  });
}

describe("provider-dependent actions remain unavailable", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: {
        user: { id: "11111111-1111-4111-8111-111111111111" },
        supabase: { rpc: mocks.rpc },
      },
    });
    mocks.readJsonObject.mockResolvedValue({ ok: true, value: { status: "verified" } });
  });

  it.each([
    "/webhooks/africastalking/inbound-sms",
    "/webhooks/africastalking/delivery",
    "/webhooks/flutterwave",
  ])("disables %s before reading the payload", async (path) => {
    const incoming = request(path);
    const jsonReader = vi.spyOn(incoming, "json");
    const textReader = vi.spyOn(incoming, "text");

    const response = await POST(incoming);

    expect(response.status).toBe(410);
    expect((await response.json()).error.code).toBe("LEGACY_PROVIDER_DISABLED");
    expect(incoming.bodyUsed).toBe(false);
    expect(jsonReader).not.toHaveBeenCalled();
    expect(textReader).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it.each([
    ["/public/orders", 400, "INVALID_ORDER"],
    ["/public/orders/11111111-1111-4111-8111-111111111111/payment", 503, "PROVIDER_UNAVAILABLE"],
    ["/public/ticket-replacements", 410, "LEGACY_PROVIDER_DISABLED"],
  ])("rejects %s without persisting provider work", async (path, status, code) => {
    const response = await POST(request(path));

    expect(response.status).toBe(status);
    expect((await response.json()).error.code).toBe(code);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("rejects Organizer payout onboarding without persisting KYC details", async () => {
    const response = await POST(request("/organizer/payout-account"));

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects KYC verification without applying a status change", async () => {
    const response = await PATCH(
      request(
        "/chief-admin/organizers/11111111-1111-4111-8111-111111111111/kyc",
        "PATCH",
      ),
    );

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("approves KYC without coupling it to payout destination approval", async () => {
    const submissionId = "22222222-2222-4222-8222-222222222222";
    const payout = {
      id: "33333333-3333-4333-8333-333333333333",
      legal_entity_type: "individual",
    };
    const documents = [
      { id: "identity", doc_type: "identity_document", status: "submitted", submission_id: submissionId },
    ];
    const adminQuery = (table: string) => {
      let updated = false;
      const query = {
        select: () => query,
        update: () => {
          updated = true;
          return query;
        },
        insert: () => query,
        eq: () => query,
        neq: () => query,
        order: () => query,
        maybeSingle: async () => ({ data: payout, error: null }),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({
            data: table === "kyc_documents" && !updated ? documents : null,
            error: null,
          }).then(resolve, reject),
      };
      return query;
    };
    mocks.createAdminClient.mockReturnValue({ from: adminQuery });

    const response = await PATCH(
      request(
        "/chief-admin/organizers/11111111-1111-4111-8111-111111111111/kyc",
        "PATCH",
      ),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({
      organizer_id: "11111111-1111-4111-8111-111111111111",
      status: "verified",
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("Organizer withdrawal requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: {
        user: { id: "11111111-1111-4111-8111-111111111111" },
        supabase: { rpc: mocks.rpc },
      },
    });
  });

  it("records a payout request through the guarded database function", async () => {
    mocks.rpc.mockResolvedValue({
      data: "22222222-2222-4222-8222-222222222222",
      error: null,
    });

    const response = await POST(request(
      "/organizer/events/33333333-3333-4333-8333-333333333333/payout-request",
    ));

    expect(response.status).toBe(201);
    expect((await response.json()).data).toEqual({
      payout_request_id: "22222222-2222-4222-8222-222222222222",
      status: "requested",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("request_organizer_event_payout", {
      p_event_id: "33333333-3333-4333-8333-333333333333",
      p_request_id: "test-request",
    });
  });

  it("explains that payment reconciliation must finish before a withdrawal request", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "event_has_unresolved_payments" },
    });

    const response = await POST(request(
      "/organizer/events/33333333-3333-4333-8333-333333333333/payout-request",
    ));

    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toMatch(/unresolved payments/i);
  });

  it("does not allow a withdrawal request before the event ends", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "event_not_eligible_for_payout" },
    });

    const response = await POST(request(
      "/organizer/events/33333333-3333-4333-8333-333333333333/payout-request",
    ));

    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toMatch(/only after the event has ended/i);
  });
});

describe("Organizer payout destination submissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PAYOUT_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: {
        user: { id: "11111111-1111-4111-8111-111111111111" },
        supabase: { rpc: mocks.rpc },
      },
    });
  });

  it("encrypts payout details and submits them for separate review", async () => {
    const savedAccount = {
      id: "33333333-3333-4333-8333-333333333333",
      kyc_status: "verified",
      payout_destination_status: "not_submitted",
    };
    const updatedValues: { current?: Record<string, unknown> } = {};
    const adminQuery = (table: string) => {
      let isUpdate = false;
      const query = {
        select: () => query,
        update: (values: Record<string, unknown>) => {
          isUpdate = true;
          updatedValues.current = values;
          return query;
        },
        insert: () => query,
        eq: () => query,
        in: () => query,
        maybeSingle: async () => ({
          data: isUpdate ? { id: savedAccount.id } : savedAccount,
          error: null,
        }),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(resolve, reject),
      };
      return query;
    };
    mocks.createAdminClient.mockReturnValue({ from: adminQuery });
    const form = new FormData();
    form.set("payout_country", "UG");
    form.set("payout_destination_type", "mtn_momo");
    form.set("payout_bank_code", "MTN");
    form.set("account_number", "+256 771 234 567");

    const response = await POST(new Request(
      "https://pasipay.test/api/v1/organizer/payout-destination",
      { method: "POST", body: form },
    ));

    expect(response.status).toBe(201);
    expect((await response.json()).data).toEqual({ status: "pending" });
    expect(updatedValues.current).toMatchObject({
      payout_country: "UG",
      payout_destination_type: "mtn_momo",
      payout_bank_code: "MTN",
      payout_account_masked: "****4567",
      payout_destination_status: "pending",
    });
    expect(updatedValues.current?.payout_destination_ciphertext).not.toContain("256771234567");
    expect(updatedValues.current?.payout_destination_ciphertext).toBeTruthy();
  });
});

describe("Chief Admin payout destination review", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("PAYOUT_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.requireUser.mockResolvedValue({
      ok: true,
      context: {
        user: { id: "44444444-4444-4444-8444-444444444444" },
        supabase: { rpc: mocks.rpc },
      },
    });
    mocks.readJsonObject.mockResolvedValue({ ok: true, value: { status: "verified" } });
  });

  it("audit-logs access before returning decrypted pending payout details", async () => {
    const encrypted = encryptSensitiveValue("256771234567");
    const auditRows: Array<Record<string, unknown>> = [];
    const adminQuery = (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        insert: (values: Record<string, unknown>) => {
          if (table === "audit_logs") auditRows.push(values);
          return query;
        },
        maybeSingle: async () => ({
          data: {
            id: "33333333-3333-4333-8333-333333333333",
            kyc_status: "verified",
            payout_destination_status: "pending",
            payout_country: "UG",
            payout_destination_type: "mtn_momo",
            payout_bank_code: "MTN",
            payout_account_masked: "****4567",
            payout_destination_ciphertext: encrypted.ciphertext,
            payout_destination_iv: encrypted.iv,
            payout_destination_auth_tag: encrypted.authTag,
          },
          error: null,
        }),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(resolve, reject),
      };
      return query;
    };
    mocks.createAdminClient.mockReturnValue({ from: adminQuery });

    const response = await GET(request(
      "/chief-admin/organizers/11111111-1111-4111-8111-111111111111/payout-destination",
      "GET",
    ));

    expect(response.status).toBe(200);
    expect((await response.json()).data.destination_value).toBe("256771234567");
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].action).toBe("payout_destination_review_opened");
  });

  it("records payout approval only for a pending destination", async () => {
    const adminQuery = (table: string) => {
      let isUpdate = false;
      const query = {
        select: () => query,
        update: () => {
          isUpdate = true;
          return query;
        },
        insert: () => query,
        eq: () => query,
        in: () => query,
        maybeSingle: async () => ({
          data: isUpdate
            ? { id: "33333333-3333-4333-8333-333333333333" }
            : { id: "33333333-3333-4333-8333-333333333333", kyc_status: "verified" },
          error: null,
        }),
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(resolve, reject),
      };
      return query;
    };
    mocks.createAdminClient.mockReturnValue({ from: adminQuery });

    const response = await PATCH(request(
      "/chief-admin/organizers/11111111-1111-4111-8111-111111111111/payout-destination",
      "PATCH",
    ));

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({
      organizer_id: "11111111-1111-4111-8111-111111111111",
      status: "verified",
    });
  });
});

it.each([
  "/webhooks/africastalking/inbound-sms",
  "/webhooks/flutterwave",
  "/operations/sms-outbox",
])("keeps the legacy %s route disabled for GET requests", async (path) => {
  const response = await GET(request(path, "GET"));

  expect(response.status).toBe(410);
  expect((await response.json()).error.code).toBe("LEGACY_PROVIDER_DISABLED");
});
