import { describe, expect, it } from "vitest";
import {
  maskPayoutDestination,
  normalizePayoutDestination,
} from "@/services/payments/payout-validation";

describe("payout destination validation", () => {
  it("normalizes a PayPal address and keeps it masked in summaries", () => {
    const destination = normalizePayoutDestination({
      country: "UG",
      destinationType: "paypal",
      accountBank: "",
      accountNumber: "Organizer.Name@Example.com",
    });

    expect(destination).toEqual({
      accountBank: null,
      accountNumber: "organizer.name@example.com",
    });
    expect(maskPayoutDestination(destination.accountNumber, "paypal")).toBe("***@example.com");
  });

  it("rejects malformed PayPal email addresses", () => {
    expect(() => normalizePayoutDestination({
      country: "UG",
      destinationType: "paypal",
      accountBank: "",
      accountNumber: "not-an-email",
    })).toThrow(/valid PayPal email/i);
  });
});
