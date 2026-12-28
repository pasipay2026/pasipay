import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));

import { enforceRateLimit } from "../../lib/api/v1";

describe("API rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reports missing server rate-limit configuration without allowing the request", async () => {
    mocks.createAdminClient.mockReturnValue(null);

    const response = await enforceRateLimit(new Request("https://pasipay.test"), "auth-login", 10, 900);

    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({
      error: { code: "RATE_LIMIT_CONFIGURATION_MISSING" },
    });
  });

  it("reports a failed rate-limit RPC without allowing the request", async () => {
    mocks.createAdminClient.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: null, error: new Error("RPC unavailable") }),
    });

    const response = await enforceRateLimit(new Request("https://pasipay.test"), "auth-signup", 5, 3600);

    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({
      error: { code: "RATE_LIMIT_UNAVAILABLE" },
    });
  });
});
