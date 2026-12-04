import { prisma } from "@/lib/prisma";
import { previewYearEndLoss, utcDay } from "@/src/modules/hr/lib/leave-year";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type YearEndLeavePreviewRow = {
  balanceId: string;
  leaveTypeName: string;
  /** ISO day the leave year ends. */
  cycleEnd: string;
  available: number;
  carried: number;
  lost: number;
  /** ISO day carried leave must be used by (null: no time limit). */
  carryUseBy: string | null;
  /** The contract ends with this cycle, so nothing can carry over. */
  contractEnds: boolean;
};

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * For My Profile → Leave: how much of each current balance will carry into
 * the next leave year and how much will be lost, using the same rules as the
 * carry-forward job (leave type carry-over limit and expiry). Based on the
 * balance today; leave approved or booked before then reduces the loss.
 */
export async function getYearEndLeavePreview(
  employeeId: string,
  asOf: Date = new Date(),
): Promise<YearEndLeavePreviewRow[]> {
  const today = utcDay(asOf);
  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      employeeId,
      cycleStart: { lte: today },
      cycleEnd: { gte: today },
      contract: liveEmploymentContractWhere,
      // Board members never get leave (rows, if any, are ignored).
      employee: staffOnlyEmployeeWhere(),
      leaveType: { isActive: true, requiresBalance: true },
    },
    select: {
      id: true,
      leaveTypeId: true,
      cycleEnd: true,
      availableBalance: true,
      contract: { select: { endDate: true } },
      leaveType: {
        select: {
          name: true,
          sortOrder: true,
          carryForwardAllowed: true,
          carryForwardLimit: true,
          carryForwardExpiryDays: true,
        },
      },
    },
    orderBy: [{ leaveType: { sortOrder: "asc" } }, { cycleEnd: "asc" }],
  });

  const rows: YearEndLeavePreviewRow[] = [];
  const seenTypes = new Set<string>();

  for (const balance of balances) {
    if (seenTypes.has(balance.leaveTypeId)) {
      continue;
    }
    seenTypes.add(balance.leaveTypeId);

    const contractEnd = balance.contract.endDate;
    let hasNextCycle =
      contractEnd == null ||
      utcDay(contractEnd).getTime() > utcDay(balance.cycleEnd).getTime();

    if (!hasNextCycle) {
      // A renewal may already have its own balance to carry into.
      const nextDay = new Date(utcDay(balance.cycleEnd));
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const successor = await prisma.employeeLeaveBalance.findFirst({
        where: {
          employeeId,
          leaveTypeId: balance.leaveTypeId,
          cycleStart: { gte: nextDay },
        },
        select: { id: true },
      });
      hasNextCycle = successor != null;
    }

    const preview = previewYearEndLoss({
      cycleEnd: balance.cycleEnd,
      availableBalance: balance.availableBalance.toString(),
      carryForwardAllowed: balance.leaveType.carryForwardAllowed,
      carryForwardLimit: balance.leaveType.carryForwardLimit?.toString() ?? null,
      carryForwardExpiryDays: balance.leaveType.carryForwardExpiryDays,
      hasNextCycle,
    });

    if (preview.available <= 0) {
      continue;
    }

    rows.push({
      balanceId: balance.id,
      leaveTypeName: balance.leaveType.name,
      cycleEnd: isoDay(preview.cycleEnd),
      available: preview.available,
      carried: preview.carried,
      lost: preview.lost,
      carryUseBy: preview.carryUseBy ? isoDay(preview.carryUseBy) : null,
      contractEnds: !hasNextCycle,
    });
  }

  return rows;
}
