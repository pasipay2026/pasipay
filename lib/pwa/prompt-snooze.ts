export type PwaPromptKind = "install" | "update";

export type PwaPromptSnoozes = Record<PwaPromptKind, number>;

export const PWA_PROMPT_SNOOZE_MS = 10 * 60 * 1000;

export function snoozePwaPrompt(
  snoozes: PwaPromptSnoozes,
  prompt: PwaPromptKind,
  now: number,
): PwaPromptSnoozes {
  return {
    ...snoozes,
    [prompt]: now + PWA_PROMPT_SNOOZE_MS,
  };
}

export function getNextPwaPrompt(
  updateAvailable: boolean,
  installAvailable: boolean,
  snoozes: PwaPromptSnoozes,
  now: number,
): PwaPromptKind | null {
  if (updateAvailable && snoozes.update <= now) return "update";
  if (installAvailable && snoozes.install <= now) return "install";
  return null;
}

export function getNextPwaPromptTime(
  updateAvailable: boolean,
  installAvailable: boolean,
  snoozes: PwaPromptSnoozes,
  now: number,
): number | null {
  const futureTimes = [
    updateAvailable ? snoozes.update : 0,
    installAvailable ? snoozes.install : 0,
  ].filter((time) => time > now);
  return futureTimes.length ? Math.min(...futureTimes) : null;
}
