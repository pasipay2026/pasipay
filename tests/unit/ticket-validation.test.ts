import { describe, expect, it } from "vitest";
import { isValidTicketPrice } from "@/features/events/ticket-validation";

describe("isValidTicketPrice", () => {
  it("accepts positive whole UGX amounts", () => {
    expect(isValidTicketPrice("25000")).toBe(true);
  });

  it("rejects zero, negatives, decimals, and unsafe numbers", () => {
    expect(isValidTicketPrice("0")).toBe(false);
    expect(isValidTicketPrice("-100")).toBe(false);
    expect(isValidTicketPrice("100.50")).toBe(false);
    expect(isValidTicketPrice("9007199254740992")).toBe(false);
  });
});
