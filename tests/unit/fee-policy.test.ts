import { describe, expect, it } from "vitest";
import {
  calculateCheckoutFees,
  calculatePesapalBuyerProcessingFeeUgx,
} from "@/services/payments/fee-policy";

describe("event-selected gateway fee bearer", () => {
  it("grosses up the buyer fee so it is 3.5% of the final checkout amount", () => {
    const processingFeeUgx = calculatePesapalBuyerProcessingFeeUgx(100_000);

    expect(processingFeeUgx).toBe(3_627);
    expect(calculateCheckoutFees(100_000, processingFeeUgx, "buyer")).toMatchObject({
      buyerProcessingFeeUgx: 3_627,
      buyerTotalUgx: 103_627,
      organizerNetUgx: 93_000,
    });
  });

  it("rejects a negative ticket subtotal when calculating the Pesapal fee", () => {
    expect(() => calculatePesapalBuyerProcessingFeeUgx(-1)).toThrow(RangeError);
  });

  it("adds the processing fee to a buyer-borne checkout without reducing the organizer allocation", () => {
    expect(calculateCheckoutFees(100_000, 3_000, "buyer")).toEqual({
      ticketFaceValueUgx: 100_000,
      platformCommissionUgx: 7_000,
      processingFeeUgx: 3_000,
      buyerProcessingFeeUgx: 3_000,
      organizerProcessingFeeUgx: 0,
      buyerTotalUgx: 103_000,
      organizerNetUgx: 93_000,
    });
  });

  it("deducts the processing fee from the organizer split when the event selects organizer-borne fees", () => {
    expect(calculateCheckoutFees(100_000, 3_000, "organizer")).toEqual({
      ticketFaceValueUgx: 100_000,
      platformCommissionUgx: 7_000,
      processingFeeUgx: 3_000,
      buyerProcessingFeeUgx: 0,
      organizerProcessingFeeUgx: 3_000,
      buyerTotalUgx: 100_000,
      organizerNetUgx: 90_000,
    });
  });

  it("rejects a fee breakdown that would produce a negative organizer share", () => {
    expect(() => calculateCheckoutFees(100, 94, "organizer")).toThrow(RangeError);
  });
});
