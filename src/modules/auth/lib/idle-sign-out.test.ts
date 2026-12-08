import { describe, expect, it } from "vitest";

import {
  IDLE_SIGN_OUT_AFTER_MS,
  IDLE_SIGN_OUT_WARNING_MS,
  latestActivity,
  resolveIdlePhase,
} from "@/src/modules/auth/lib/idle-sign-out";

const NOW = 1_800_000_000_000;

describe("resolveIdlePhase", () => {
  it("is active while there was recent activity", () => {
    expect(resolveIdlePhase(NOW, NOW - 60_000)).toBe("active");
  });

  it("warns in the last two minutes", () => {
    const justInsideWarning = NOW - (IDLE_SIGN_OUT_AFTER_MS - IDLE_SIGN_OUT_WARNING_MS);
    expect(resolveIdlePhase(NOW, justInsideWarning)).toBe("warning");
    expect(resolveIdlePhase(NOW, justInsideWarning + 1)).toBe("active");
  });

  it("expires at the limit, and after a long sleep", () => {
    expect(resolveIdlePhase(NOW, NOW - IDLE_SIGN_OUT_AFTER_MS)).toBe("expired");
    expect(resolveIdlePhase(NOW, NOW - 8 * 60 * 60 * 1000)).toBe("expired");
  });
});

describe("latestActivity", () => {
  it("uses another tab's newer activity", () => {
    expect(latestActivity(NOW - 5000, String(NOW - 1000), NOW)).toBe(NOW - 1000);
  });

  it("keeps this tab's time when storage is older, empty or unreadable", () => {
    expect(latestActivity(NOW - 1000, String(NOW - 5000), NOW)).toBe(NOW - 1000);
    expect(latestActivity(NOW - 1000, null, NOW)).toBe(NOW - 1000);
    expect(latestActivity(NOW - 1000, "abc", NOW)).toBe(NOW - 1000);
  });

  it("ignores a stored time in the future", () => {
    expect(latestActivity(NOW - 1000, String(NOW + 60_000), NOW)).toBe(NOW - 1000);
  });
});
