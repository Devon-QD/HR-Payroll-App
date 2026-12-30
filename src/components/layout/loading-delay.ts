/** A page that arrives sooner than this never shows its loading screen. */
export const LOADING_DELAY_MS = 200;

/** How long a finished wait still counts as the same page change. */
const SAME_CHANGE_MS = 1000;

/**
 * One wait per page change. While it runs the loading screen is not ready, so
 * React keeps the old page up; when it ends the loading screen may show.
 * Every loading screen of the same page change shares the wait. Returns null
 * when there is nothing (more) to wait for.
 */
export function createLoadingDelay(delayMs = LOADING_DELAY_MS, clock: () => number = Date.now) {
  let current: { path: string; endsAt: number; wait: Promise<void> } | null = null;
  return (path: string): Promise<void> | null => {
    const now = clock();
    if (current?.path === path) {
      if (now < current.endsAt) return current.wait;
      if (now < current.endsAt + SAME_CHANGE_MS) return null;
    }
    current = { path, endsAt: now + delayMs, wait: new Promise((resolve) => setTimeout(resolve, delayMs + 1)) };
    return current.wait;
  };
}
