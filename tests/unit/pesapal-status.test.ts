import { afterEach, describe, expect, it, vi } from "vitest";

const envKeys = [
  "PESAPAL_CONSUMER_KEY",
  "PESAPAL_CONSUMER_SECRET",
  "PESAPAL_IPN_ID",
] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of envKeys) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.unstubAllGlobals();
});

describe("Pesapal transaction status", () => {
  function configurePesapal() {
    process.env.PESAPAL_CONSUMER_KEY = "test-consumer-key";
    process.env.PESAPAL_CONSUMER_SECRET = "test-consumer-secret";
    process.env.PESAPAL_IPN_ID = "11111111-1111-4111-8111-111111111111";
  }

  function tokenResponse() {
    return new Response(JSON.stringify({
      status: "200",
      token: "test-token",
      expiryDate: new Date(Date.now() + 240_000).toISOString(),
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  it("accepts Pesapal's documented Pending Payment response", async () => {
    vi.resetModules();
    configurePesapal();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "500",
        status_code: 0,
        error: {
          code: "payment_details_not_found",
          message: "Pending Payment",
        },
      }), { status: 500, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const { getPesapalTransactionStatus } = await import("@/services/payments/pesapal");
    const result = await getPesapalTransactionStatus("pending-tracking-id");

    expect(result).toMatchObject({
      status: "500",
      status_code: 0,
      error: { code: "payment_details_not_found", message: "Pending Payment" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://pay.pesapal.com/v3/api/Auth/RequestToken");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://pay.pesapal.com/v3/api/Transactions/GetTransactionStatus?orderTrackingId=pending-tracking-id",
    );
  });

  it("uses the live API and only allows live checkout redirects", async () => {
    vi.resetModules();
    configurePesapal();

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "200" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const {
      getPesapalTransactionStatus,
      isAllowedPesapalRedirect,
      pesapalIsConfigured,
    } = await import("@/services/payments/pesapal");
    await getPesapalTransactionStatus("live-tracking-id");

    expect(pesapalIsConfigured()).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://pay.pesapal.com/v3/api/Auth/RequestToken");
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://pay.pesapal.com/v3/api/Transactions/GetTransactionStatus?orderTrackingId=live-tracking-id",
    );
    expect(isAllowedPesapalRedirect("https://pay.pesapal.com/checkout")).toBe(true);
    expect(isAllowedPesapalRedirect("https://cybqa.pesapal.com/checkout")).toBe(false);
  });
});
