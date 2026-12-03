import { describe, expect, it } from "vitest";
import {
  getAvailableWithdrawalBalance,
  isValidWithdrawalAmount,
  type MockWithdrawal,
} from "../support/withdrawal";

describe("withdrawal validation", () => {
  it("accepts positive whole UGX amounts", () => {
    expect(isValidWithdrawalAmount("50000")).toBe(true);
  });

  it("rejects zero, negatives, decimals, and unsafe numbers", () => {
    expect(isValidWithdrawalAmount("0")).toBe(false);
    expect(isValidWithdrawalAmount("-1")).toBe(false);
    expect(isValidWithdrawalAmount("25.5")).toBe(false);
    expect(isValidWithdrawalAmount("9007199254740992")).toBe(false);
  });

  it("subtracts only outstanding withdrawal reservations", () => {
    const withdrawals: MockWithdrawal[] = [
      { id: "WD-1", amountUGX: 100000, status: "requested", requestedAt: "2026-11-30" },
      { id: "WD-2", amountUGX: 50000, status: "paid", requestedAt: "2026-11-29" },
      { id: "WD-3", amountUGX: 25000, status: "cancelled", requestedAt: "2026-11-28" },
    ];

    expect(getAvailableWithdrawalBalance(225000, withdrawals)).toBe(125000);
  });
});
