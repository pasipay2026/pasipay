export type AdminRevenueBreakdown = {
  organizer_ledger_total_ugx: string;
  organizer_pesapal_fees_ugx: string;
  pasipay_net_revenue_ugx: string;
};

export function calculateAdminRevenueTotals(breakdown: AdminRevenueBreakdown) {
  return {
    organizerNetRevenueUgx:
      BigInt(breakdown.organizer_ledger_total_ugx) - BigInt(breakdown.organizer_pesapal_fees_ugx),
    pasipayNetRevenueUgx: BigInt(breakdown.pasipay_net_revenue_ugx),
  };
}
