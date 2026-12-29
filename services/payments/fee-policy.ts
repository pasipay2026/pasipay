export const PASIPAY_COMMISSION_PERCENT = 7;
export const UGANDA_MOBILE_MONEY_PROCESSING_FEE_PERCENT = 3;
export const PESAPAL_PROCESSING_FEE_PERCENT = 3.5;

export type FeeBearer = "buyer" | "organizer";

export type CheckoutFeeBreakdown = {
  ticketFaceValueUgx: number;
  platformCommissionUgx: number;
  processingFeeUgx: number;
  buyerProcessingFeeUgx: number;
  organizerProcessingFeeUgx: number;
  buyerTotalUgx: number;
  organizerNetUgx: number;
};

export function calculatePesapalBuyerProcessingFeeUgx(ticketFaceValueUgx: number) {
  if (!Number.isSafeInteger(ticketFaceValueUgx) || ticketFaceValueUgx < 0) {
    throw new RangeError("Ticket face value must be a non-negative integer UGX amount.");
  }

  // Gross up the subtotal so the fee is 3.5% of the final amount paid.
  const feeUgx = Math.round(
    (ticketFaceValueUgx * PESAPAL_PROCESSING_FEE_PERCENT)
      / (100 - PESAPAL_PROCESSING_FEE_PERCENT),
  );
  if (!Number.isSafeInteger(feeUgx)) {
    throw new RangeError("Pesapal processing fee must be a safe integer UGX amount.");
  }
  return feeUgx;
}

export function calculateCheckoutFees(
  ticketFaceValueUgx: number,
  processingFeeUgx: number,
  feeBearer: FeeBearer,
): CheckoutFeeBreakdown {
  if (!Number.isSafeInteger(ticketFaceValueUgx) || ticketFaceValueUgx < 0) {
    throw new RangeError("Ticket face value must be a non-negative integer UGX amount.");
  }
  if (!Number.isSafeInteger(processingFeeUgx) || processingFeeUgx < 0) {
    throw new RangeError("Processing fee must be a non-negative integer UGX amount.");
  }

  const platformCommissionUgx = Math.round(
    (ticketFaceValueUgx * PASIPAY_COMMISSION_PERCENT) / 100,
  );
  const buyerProcessingFeeUgx = feeBearer === "buyer" ? processingFeeUgx : 0;
  const organizerProcessingFeeUgx = feeBearer === "organizer" ? processingFeeUgx : 0;
  const organizerNetUgx =
    ticketFaceValueUgx - platformCommissionUgx - organizerProcessingFeeUgx;

  if (organizerNetUgx < 0) {
    throw new RangeError("Fees cannot exceed the ticket face value.");
  }

  return {
    ticketFaceValueUgx,
    platformCommissionUgx,
    processingFeeUgx,
    buyerProcessingFeeUgx,
    organizerProcessingFeeUgx,
    buyerTotalUgx: ticketFaceValueUgx + buyerProcessingFeeUgx,
    organizerNetUgx,
  };
}
