import { describe, expect, it, vi } from "vitest";

import {
  ConcurrentChangeError,
  assertClaimed,
  concurrencyAwareErrorMessage,
  isUniqueConstraintError,
  lockAdvisoryXact,
} from "./db-concurrency";

describe("assertClaimed", () => {
  it("passes when exactly one row matched", () => {
    expect(() => assertClaimed({ count: 1 }, "gone")).not.toThrow();
  });

  it("throws ConcurrentChangeError when nothing matched", () => {
    expect(() => assertClaimed({ count: 0 }, "Already posted.")).toThrow(
      ConcurrentChangeError,
    );
    expect(() => assertClaimed({ count: 0 }, "Already posted.")).toThrow(
      "Already posted.",
    );
  });

  it("supports multi-row claims", () => {
    expect(() => assertClaimed({ count: 3 }, "x", 3)).not.toThrow();
    expect(() => assertClaimed({ count: 2 }, "x", 3)).toThrow();
  });
});

describe("lockAdvisoryXact", () => {
  it("takes a transaction-scoped advisory lock on the joined key", async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    await lockAdvisoryXact({ $executeRaw }, "pay-run", "abc");
    expect($executeRaw).toHaveBeenCalledTimes(1);
    const [strings, key] = $executeRaw.mock.calls[0]!;
    expect((strings as TemplateStringsArray).join("?")).toContain(
      "pg_advisory_xact_lock(hashtextextended(?, 0))",
    );
    expect(key).toBe("pay-run:abc");
  });
});

describe("concurrencyAwareErrorMessage", () => {
  it("keeps ConcurrentChangeError text", () => {
    expect(
      concurrencyAwareErrorMessage(new ConcurrentChangeError("Moved on."), "f"),
    ).toBe("Moved on.");
  });

  it("translates unique violations", () => {
    const error = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    expect(isUniqueConstraintError(error)).toBe(true);
    expect(concurrencyAwareErrorMessage(error, "f")).toMatch(/Someone else/);
  });

  it("translates missing records", () => {
    const error = Object.assign(new Error("No record"), { code: "P2025" });
    expect(concurrencyAwareErrorMessage(error, "f")).toMatch(/changed or removed/);
  });

  it("falls back for non-errors", () => {
    expect(concurrencyAwareErrorMessage("boom", "Fallback")).toBe("Fallback");
  });
});
