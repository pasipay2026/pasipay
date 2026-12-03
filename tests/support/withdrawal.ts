export type MockWithdrawalStatus =
  | "requested"
  | "processing"
  | "paid"
  | "failed"
  | "cancelled";

export type MockWithdrawal = {
  id: string;
  amountUGX: number;
  status: MockWithdrawalStatus;
  requestedAt: string;
};

export function isValidWithdrawalAmount(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;

  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0;
}

export function getAvailableWithdrawalBalance(
  startingBalance: number,
  withdrawals: readonly MockWithdrawal[],
): number {
  const reserved = withdrawals.reduce((total, withdrawal) =>
    withdrawal.status === "requested" || withdrawal.status === "processing"
      ? total + withdrawal.amountUGX
      : total,
  0);

  return Math.max(0, startingBalance - reserved);
}
