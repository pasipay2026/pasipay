import { describe, expect, it } from "vitest";
import { calculateAdminRevenueTotals } from "@/services/admin/revenue-totals";
import { formatUgx } from "@/services/payments/format-ugx";

describe("admin revenue totals", () => {
  it("subtracts recorded organizer-borne Pesapal fees from earnings after refunds and disputes", () => {
    const totals = calculateAdminRevenueTotals({
      organizer_ledger_total_ugx: "94000",
      organizer_pesapal_fees_ugx: "3000",
      pasipay_net_revenue_ugx: "0",
    });

    expect(totals.organizerNetRevenueUgx).toBe(BigInt(91_000));
  });

  it("uses net PasiPay commissions and replacement-fee income", () => {
    const totals = calculateAdminRevenueTotals({
      organizer_ledger_total_ugx: "0",
      organizer_pesapal_fees_ugx: "0",
      pasipay_net_revenue_ugx: "8650",
    });

    expect(totals.pasipayNetRevenueUgx).toBe(BigInt(8_650));
  });

  it("returns zero when there is no ledger revenue", () => {
    expect(calculateAdminRevenueTotals({
      organizer_ledger_total_ugx: "0",
      organizer_pesapal_fees_ugx: "0",
      pasipay_net_revenue_ugx: "0",
    })).toEqual({
      organizerNetRevenueUgx: BigInt(0),
      pasipayNetRevenueUgx: BigInt(0),
    });
  });

  it("formats revenue amounts to exactly two decimal places", () => {
    expect(formatUgx(BigInt(123_456))).toBe("UGX 123,456.00");
    expect(formatUgx(123_456)).toBe("UGX 123,456.00");
  });
});
