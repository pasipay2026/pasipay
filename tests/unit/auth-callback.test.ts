import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

import { NextRequest } from "next/server";
import { GET } from "../../app/auth/callback/route";

describe("auth callback routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createClient.mockResolvedValue({
      auth: { exchangeCodeForSession: mocks.exchangeCodeForSession },
    });
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
  });

  it("shows registration status only after exchanging the signup confirmation code", async () => {
    const request = new NextRequest(
      "https://pasipay.test/auth/callback?code=verified-code&signup=1&next=%2Fmy-tickets",
    );

    const response = await GET(request);
    const location = new URL(response.headers.get("location")!);

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("verified-code");
    expect(location.pathname).toBe("/auth/registration-confirmed");
    expect(location.searchParams.get("next")).toBe("/my-tickets");
  });

  it("keeps non-signup callback redirects on their requested path", async () => {
    const request = new NextRequest(
      "https://pasipay.test/auth/callback?code=verified-code&next=%2Fauth%2Fchange-password",
    );

    const response = await GET(request);
    const location = new URL(response.headers.get("location")!);

    expect(location.pathname).toBe("/auth/change-password");
  });
});
