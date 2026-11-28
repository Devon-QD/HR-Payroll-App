import { describe, expect, it, vi } from "vitest";

import {
  ConcurrentChangeError,
  STALE_EDIT_MESSAGE,
  assertClaimed,
  parseExpectedUpdatedAt,
} from "./db-concurrency";

/**
 * Mirrors the claim pattern used by payroll profile / contract / asset edits:
 * conditional updateMany → assertClaimed → proceed only when a row matched.
 */
async function claimPrimaryRecord(args: {
  expectedUpdatedAtRaw: string | null;
  updateMany: (where: {
    id: string;
    updatedAt?: Date;
  }) => Promise<{ count: number }>;
  id: string;
}): Promise<"claimed" | "unconditional"> {
  const expected = parseExpectedUpdatedAt(args.expectedUpdatedAtRaw);
  if (!expected) {
    await args.updateMany({ id: args.id });
    return "unconditional";
  }

  const result = await args.updateMany({
    id: args.id,
    updatedAt: expected,
  });
  assertClaimed(result, STALE_EDIT_MESSAGE);
  return "claimed";
}

describe("optimistic edit claim pattern", () => {
  const iso = "2026-11-26T12:00:00.000Z";

  it("falls back to unconditional write when expectedUpdatedAt is missing", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      claimPrimaryRecord({
        expectedUpdatedAtRaw: null,
        updateMany,
        id: "row-1",
      }),
    ).resolves.toBe("unconditional");

    expect(updateMany).toHaveBeenCalledWith({ id: "row-1" });
  });

  it("claims successfully when updatedAt still matches", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      claimPrimaryRecord({
        expectedUpdatedAtRaw: iso,
        updateMany,
        id: "row-1",
      }),
    ).resolves.toBe("claimed");

    expect(updateMany).toHaveBeenCalledWith({
      id: "row-1",
      updatedAt: new Date(iso),
    });
  });

  it("rejects stale edits with the reload message and skips further work", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const afterClaim = vi.fn();

    await expect(
      (async () => {
        await claimPrimaryRecord({
          expectedUpdatedAtRaw: iso,
          updateMany,
          id: "row-1",
        });
        afterClaim();
      })(),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ConcurrentChangeError &&
        error.message === STALE_EDIT_MESSAGE,
    );

    expect(afterClaim).not.toHaveBeenCalled();
  });
});
