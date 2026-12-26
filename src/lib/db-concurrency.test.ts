import { describe, expect, it, vi } from "vitest";

import {
  ConcurrentChangeError,
  STALE_EDIT_MESSAGE,
  assertClaimed,
  concurrencyAwareErrorMessage,
  expectedErrorMessage,
  isDeadlockError,
  isUniqueConstraintError,
  lockAdvisoryXact,
  parseExpectedUpdatedAt,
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

describe("isDeadlockError", () => {
  it("recognises only Prisma's deadlock / write-conflict error", () => {
    expect(isDeadlockError(Object.assign(new Error("deadlock"), { code: "P2034" }))).toBe(true);
    expect(isDeadlockError(Object.assign(new Error("unique"), { code: "P2002" }))).toBe(false);
    expect(isDeadlockError(new Error("deadlock"))).toBe(false);
    expect(isDeadlockError(null)).toBe(false);
  });
});

describe("parseExpectedUpdatedAt", () => {
  it("returns null for missing or blank values (fallback to unconditional write)", () => {
    expect(parseExpectedUpdatedAt(null)).toBeNull();
    expect(parseExpectedUpdatedAt(undefined)).toBeNull();
    expect(parseExpectedUpdatedAt("")).toBeNull();
    expect(parseExpectedUpdatedAt("   ")).toBeNull();
  });

  it("returns null for invalid timestamps", () => {
    expect(parseExpectedUpdatedAt("not-a-date")).toBeNull();
  });

  it("parses ISO timestamps used by edit forms", () => {
    const iso = "2026-11-26T18:00:00.000Z";
    expect(parseExpectedUpdatedAt(iso)?.toISOString()).toBe(iso);
  });
});

describe("STALE_EDIT_MESSAGE with assertClaimed", () => {
  it("fresh claim succeeds", () => {
    expect(() => assertClaimed({ count: 1 }, STALE_EDIT_MESSAGE)).not.toThrow();
  });

  it("stale claim surfaces the reload message", () => {
    expect(() => assertClaimed({ count: 0 }, STALE_EDIT_MESSAGE)).toThrow(
      STALE_EDIT_MESSAGE,
    );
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

describe("expectedErrorMessage", () => {
  it("keeps words written for the reader and never passes on technical text", () => {
    expect(expectedErrorMessage(new ConcurrentChangeError("Moved on."))).toBe("Moved on.");
    expect(expectedErrorMessage(new Error("Can't reach database server at 10.0.0.1:5432"))).toBeNull();
    expect(expectedErrorMessage("boom")).toBeNull();
  });
});
