export function createTimedFetch(timeoutMs = 10_000): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const existingSignal = init?.signal;

    if (existingSignal) {
      if (existingSignal.aborted) controller.abort(existingSignal.reason);
      else existingSignal.addEventListener("abort", () => controller.abort(existingSignal.reason), { once: true });
    }

    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  };
}
