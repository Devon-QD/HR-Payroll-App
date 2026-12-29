import { describe, expect, it, vi } from "vitest";

import { ConcurrentChangeError } from "@/src/lib/db-concurrency";

import {
  heldStatus,
  CUSTODY_CHANGED_MESSAGE,
  PAIRED_CHILD_ASSIGN_MESSAGE,
  lockAssetCustody,
  pairedChildAssignRefusal,
} from "./asset-custody";

describe("pairedChildAssignRefusal", () => {
  it("allows assign when the asset is not paired", () => {
    expect(pairedChildAssignRefusal({ parentAssetId: null })).toBeNull();
  });

  it("refuses assign for a paired child", () => {
    expect(pairedChildAssignRefusal({ parentAssetId: "parent-1" })).toBe(
      PAIRED_CHILD_ASSIGN_MESSAGE,
    );
  });
});

describe("lockAssetCustody", () => {
  const expected = {
    id: "asset-1",
    status: "AVAILABLE",
    assignedEmployeeId: null,
    locationId: null,
  };

  it("takes the asset-custody advisory lock then re-reads the row", async () => {
    const $executeRaw = vi.fn().mockResolvedValue(1);
    const findUnique = vi.fn().mockResolvedValue({
      status: "AVAILABLE",
      assignedEmployeeId: null,
      locationId: null,
    });

    await lockAssetCustody(
      { $executeRaw, asset: { findUnique } } as never,
      expected,
    );

    expect($executeRaw).toHaveBeenCalledTimes(1);
    const [strings, key] = $executeRaw.mock.calls[0]!;
    expect((strings as TemplateStringsArray).join("?")).toContain(
      "pg_advisory_xact_lock(hashtextextended(?, 0))",
    );
    expect(key).toBe("asset-custody:asset-1");
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "asset-1" },
      select: { status: true, assignedEmployeeId: true, locationId: true },
    });
  });

  it("throws ConcurrentChangeError when status changed under the lock", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      asset: {
        findUnique: vi.fn().mockResolvedValue({
          status: "ASSIGNED",
          assignedEmployeeId: "emp-other",
          locationId: null,
        }),
      },
    };

    await expect(lockAssetCustody(tx as never, expected)).rejects.toBeInstanceOf(
      ConcurrentChangeError,
    );
    await expect(lockAssetCustody(tx as never, expected)).rejects.toThrow(
      CUSTODY_CHANGED_MESSAGE,
    );
  });

  it("throws when the asset disappeared under the lock", async () => {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      asset: { findUnique: vi.fn().mockResolvedValue(null) },
    };

    await expect(lockAssetCustody(tx as never, expected)).rejects.toThrow(
      CUSTODY_CHANGED_MESSAGE,
    );
  });

  it("serialises concurrent assign attempts so only the first wins", async () => {
    let status = "AVAILABLE";
    let assignedEmployeeId: string | null = null;
    // Mimic transaction-scoped advisory lock: next waiter blocks until prior txn ends.
    let chain = Promise.resolve();

    async function attemptAssign(employeeId: string) {
      let release!: () => void;
      const heldUntilCommit = new Promise<void>((resolve) => {
        release = resolve;
      });
      const waitForLock = chain;
      chain = chain.then(() => heldUntilCommit);
      await waitForLock;

      const tx = {
        $executeRaw: vi.fn().mockResolvedValue(1),
        asset: {
          findUnique: vi.fn().mockImplementation(async () => ({
            status,
            assignedEmployeeId,
            locationId: null,
          })),
        },
      };

      try {
        await lockAssetCustody(tx as never, {
          id: "asset-1",
          status: "AVAILABLE",
          assignedEmployeeId: null,
          locationId: null,
        });
        status = "ASSIGNED";
        assignedEmployeeId = employeeId;
        return { ok: true as const, employeeId };
      } catch (error) {
        return {
          ok: false as const,
          error:
            error instanceof ConcurrentChangeError
              ? error.message
              : String(error),
        };
      } finally {
        release();
      }
    }

    const results = await Promise.all([
      attemptAssign("emp-a"),
      attemptAssign("emp-b"),
    ]);

    const wins = results.filter((result) => result.ok);
    const losses = results.filter((result) => !result.ok);

    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(1);
    expect(losses[0]).toMatchObject({ error: CUSTODY_CHANGED_MESSAGE });
    expect(assignedEmployeeId).toBe(wins[0]!.employeeId);
  });
});

describe("heldStatus", () => {
  it("keeps something in repair when other details are saved, and changes only when asked", () => {
    expect(heldStatus("IN_REPAIR", "")).toBe("IN_REPAIR");
    expect(heldStatus("ASSIGNED", "AVAILABLE")).toBe("ASSIGNED");
    expect(heldStatus("IN_REPAIR", "ASSIGNED")).toBe("ASSIGNED");
    expect(heldStatus("ASSIGNED", "IN_REPAIR")).toBe("IN_REPAIR");
  });
});
