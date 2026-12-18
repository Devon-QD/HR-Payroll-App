import { LeaveOverrideKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { keptDaysStillToMove } from "@/src/modules/hr/lib/leave-rules";

/**
 * Approved carry-over: days per balance that HR recorded as kept (approved
 * outside the app) and that have not been moved to the next contract yet.
 * Warnings leave these days out: they will not be lost.
 */
export async function getKeptDaysByBalance(balanceIds: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (balanceIds.length === 0) return result;
  const rows = await prisma.leaveOverride.findMany({
    where: {
      fromBalanceId: { in: balanceIds },
      kind: { in: [LeaveOverrideKind.KEEP_AT_CONTRACT_END, LeaveOverrideKind.MOVE_TO_CONTRACT] },
    },
    select: { fromBalanceId: true, kind: true, quantity: true },
  });
  const byBalance = new Map<string, { kept: number; moved: number }>();
  for (const row of rows) {
    if (!row.fromBalanceId) continue;
    const entry = byBalance.get(row.fromBalanceId) ?? { kept: 0, moved: 0 };
    const quantity = Number(row.quantity?.toString() ?? 0) || 0;
    if (row.kind === LeaveOverrideKind.KEEP_AT_CONTRACT_END) entry.kept += quantity;
    else entry.moved += quantity;
    byBalance.set(row.fromBalanceId, entry);
  }
  for (const [id, entry] of byBalance) {
    const left = keptDaysStillToMove(entry);
    if (left > 0) result.set(id, left);
  }
  return result;
}

/** Available days less the days kept on approval (never below zero). */
export function lessKept(available: { toString(): string }, kept: number | undefined): string {
  const value = Number(available.toString()) - (kept ?? 0);
  return String(Math.max(0, Number(value.toFixed(2))));
}
