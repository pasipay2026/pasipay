import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { PATCH, POST } from "../../app/api/v1/[...segments]/route";

function request(path: string, method: "POST" | "PATCH" = "POST", body = "{}") {
  return new Request(`https://pasipay.test/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body,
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
  ])("rejects %s with an authentication error before reading the payload", async (path) => {
    const incoming = request(path);
    const jsonReader = vi.spyOn(incoming, "json");
    const textReader = vi.spyOn(incoming, "text");

    const response = await POST(incoming);

    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toMatch(/^INVALID_/);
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
    ["/public/ticket-replacements", 400, "INVALID_REPLACEMENT"],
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
});
