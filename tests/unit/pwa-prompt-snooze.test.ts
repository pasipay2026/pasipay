import { describe, expect, it } from "vitest";
import {
  getNextPwaPrompt,
  getNextPwaPromptTime,
  snoozePwaPrompt,
  type PwaPromptSnoozes,
} from "../../lib/pwa/prompt-snooze";

describe("PasiPay install and update prompts", () => {
  it("shows only one prompt at a time and prioritizes an available update", () => {
    const snoozes: PwaPromptSnoozes = { install: 0, update: 0 };

    expect(getNextPwaPrompt(true, true, snoozes, 100)).toBe("update");
    expect(getNextPwaPrompt(false, true, snoozes, 100)).toBe("install");
  });

  it("snoozes a dismissed prompt for ten minutes and allows the other prompt meanwhile", () => {
    const now = 1_000;
    const snoozes = snoozePwaPrompt({ install: 0, update: 0 }, "update", now);

    expect(getNextPwaPrompt(true, true, snoozes, now)).toBe("install");
    expect(getNextPwaPrompt(true, false, snoozes, now + 599_999)).toBeNull();
    expect(getNextPwaPrompt(true, false, snoozes, now + 600_000)).toBe("update");
  });

  it("wakes when the earliest available snooze expires", () => {
    const snoozes: PwaPromptSnoozes = { install: 800, update: 600 };

    expect(getNextPwaPromptTime(true, true, snoozes, 500)).toBe(600);
    expect(getNextPwaPromptTime(false, true, snoozes, 500)).toBe(800);
    expect(getNextPwaPromptTime(false, false, snoozes, 500)).toBeNull();
  });
});
