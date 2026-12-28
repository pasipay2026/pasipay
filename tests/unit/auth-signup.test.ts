import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  signUp: vi.fn(),
  createClient: vi.fn(),
  getSafeRedirectPathForRole: vi.fn(),
}));

vi.mock("@/lib/api/v1", () => ({
  apiError: (code: string, message: string, status: number) =>
    Response.json({ error: { code, message } }, { status }),
  apiSuccess: (data: unknown, status = 200) => Response.json({ data }, { status }),
  enforceRateLimit: mocks.enforceRateLimit,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("@/lib/auth", () => ({
  getSafeRedirectPathForRole: mocks.getSafeRedirectPathForRole,
}));

import { POST } from "../../app/api/v1/auth/signup/route";

function signupRequest(password: string) {
  return new Request("https://pasipay.test/api/v1/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Test Attendee",
      email: "attendee@example.test",
      password,
      role: "attendee",
    }),
  });
}

describe("signup password length", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforceRateLimit.mockResolvedValue(null);
    mocks.createClient.mockResolvedValue({
      auth: {
        signUp: mocks.signUp,
      },
    });
    mocks.getSafeRedirectPathForRole.mockReturnValue("/my-tickets");
    mocks.signUp.mockResolvedValue({
      data: { user: { id: "attendee-id" }, session: { access_token: "session" } },
      error: null,
    });
  });

  it("accepts a six-character password", async () => {
    const response = await POST(signupRequest("123456"));

    expect(response.status).toBe(200);
    expect(mocks.signUp).toHaveBeenCalledWith(expect.objectContaining({
      password: "123456",
    }));
  });

  it("rejects passwords shorter than six characters before creating the account", async () => {
    const response = await POST(signupRequest("12345"));

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("at least 6 characters");
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
});
