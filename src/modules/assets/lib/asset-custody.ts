import type { Prisma } from "@/generated/prisma/client";
import {
  ConcurrentChangeError,
  lockAdvisoryXact,
} from "@/src/lib/db-concurrency";

/** Shown when another officer changed custody between read and write. */
export const CUSTODY_CHANGED_MESSAGE =
  "This asset was just assigned, returned, or moved by someone else. Refresh to see its current custody and try again.";

/** Paired accessories move with the parent — refuse a direct assign. */
export const PAIRED_CHILD_ASSIGN_MESSAGE =
  "This asset is paired under a parent. Assign the parent asset (paired children move with it), or unpair first.";

export type CustodySnapshot = {
  id: string;
  status: string;
  assignedEmployeeId: string | null;
  locationId: string | null;
  parentAssetId?: string | null;
};

/**
 * Serialise custody changes per asset and refuse to act on a stale view:
 * without this two officers could both assign the same available asset and
 * leave two open assignments.
 */
export async function lockAssetCustody(
  tx: Prisma.TransactionClient,
  expected: Pick<
    CustodySnapshot,
    "id" | "status" | "assignedEmployeeId" | "locationId"
  >,
): Promise<void> {
  await lockAdvisoryXact(tx, "asset-custody", expected.id);
  const current = await tx.asset.findUnique({
    where: { id: expected.id },
    select: { status: true, assignedEmployeeId: true, locationId: true },
  });
  if (
    !current ||
    current.status !== expected.status ||
    current.assignedEmployeeId !== expected.assignedEmployeeId ||
    current.locationId !== expected.locationId
  ) {
    throw new ConcurrentChangeError(CUSTODY_CHANGED_MESSAGE);
  }
}

/**
 * Kit rule: paired children cannot be assigned on their own.
 * Returns an error message, or null when assign is allowed.
 */
export function pairedChildAssignRefusal(
  asset: Pick<CustodySnapshot, "parentAssetId">,
): string | null {
  if (asset.parentAssetId) {
    return PAIRED_CHILD_ASSIGN_MESSAGE;
  }
  return null;
}

/**
 * The status of something a person or office has: with them, or in repair.
 * `asked` is what the edit form sent; anything else keeps how it stands.
 */
export function heldStatus(current: string, asked: string): "ASSIGNED" | "IN_REPAIR" {
  if (asked === "ASSIGNED" || asked === "IN_REPAIR") return asked;
  return current === "IN_REPAIR" ? "IN_REPAIR" : "ASSIGNED";
}
