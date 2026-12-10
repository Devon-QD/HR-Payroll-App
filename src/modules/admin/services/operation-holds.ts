import { prisma } from "@/lib/prisma";

/**
 * Pauses on background work. The server's restore helper adds a JOBS and an
 * EMAIL hold after restoring a backup, so no reminders run and no queued
 * email is sent from restored data until an administrator resumes them in
 * Settings → Backups.
 */
export const OPERATION_HOLD_SCOPES = ["JOBS", "EMAIL"] as const;
export type OperationHoldScope = (typeof OPERATION_HOLD_SCOPES)[number];

export type ActiveOperationHold = {
  id: string;
  scope: OperationHoldScope;
  reason: string;
  createdAt: string;
};

export async function isOperationHeld(scope: OperationHoldScope): Promise<boolean> {
  try {
    const hold = await prisma.operationHold.findFirst({ where: { scope, releasedAt: null }, select: { id: true } });
    return Boolean(hold);
  } catch {
    // Table not there yet (before the migration ran): nothing is held.
    return false;
  }
}

export async function getActiveOperationHolds(): Promise<ActiveOperationHold[]> {
  const rows = await prisma.operationHold.findMany({
    where: { releasedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, scope: true, reason: true, createdAt: true },
  });
  return rows
    .filter((row): row is typeof row & { scope: OperationHoldScope } => (OPERATION_HOLD_SCOPES as readonly string[]).includes(row.scope))
    .map((row) => ({ id: row.id, scope: row.scope, reason: row.reason, createdAt: row.createdAt.toISOString() }));
}
