import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLoadingDelay } from "@/src/components/layout/loading-delay";

describe("loading delay", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 10_000 }));
  afterEach(() => void vi.useRealTimers());

  it("waits once per page change, then lets the loading screen show", async () => {
    const delay = createLoadingDelay(200);
    const wait = delay("/assets");
    expect(wait).toBeInstanceOf(Promise);
    vi.advanceTimersByTime(100);
    expect(delay("/assets"), "a nested loading screen shares it").toBe(wait);
    vi.advanceTimersByTime(101);
    await wait;
    expect(delay("/assets")).toBeNull();
  });

  it("starts again for another page, and for the same page later", async () => {
    const delay = createLoadingDelay(200);
    const first = delay("/assets");
    expect(delay("/people")).not.toBe(first);
    vi.advanceTimersByTime(5_000);
    expect(delay("/people")).toBeInstanceOf(Promise);
  });
});
