import {
  LeaveBalanceTransactionType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCarryWindowUsage } from "@/src/modules/hr/data/get-carry-window-usage";
import {
  carryForwardExpiryOn,
  isCarryForwardExpired,
  LEAVE_CARRY_EXPIRY_REFERENCE_TYPE,
  LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
  planCarryForward,
  unusedCarriedDays,
} from "@/src/modules/hr/lib/leave-accrual";
import { leaveIsLostAtContractEnd } from "@/src/modules/hr/lib/leave-year";
import { carriesIntoRenewal, findRenewal } from "@/src/modules/hr/services/contract-renewal";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type LeaveCarryForwardPostResult = {
  considered: number;
  closed: number;
  carried: number;
  expiredCarry: number;
  skipped: number;
};

function quantityDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(4));
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addUtcDays(date: Date, days: number): Date {
  const next = startOfUtcDay(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * Close ended leave cycles (carry-forward + expiry) and expire aged
 * carried-forward balances. Idempotent via LeaveBalanceTransaction
 * referenceType/referenceId.
 */
export async function postLeaveCarryForwards(input?: {
  asOf?: Date;
  organizationId?: string;
}): Promise<LeaveCarryForwardPostResult> {
  const asOf = input?.asOf ?? new Date();
  const asOfDay = startOfUtcDay(asOf);

  let considered = 0;
  let closed = 0;
  let carried = 0;
  let expiredCarry = 0;
  let skipped = 0;

  const endedBalances = await prisma.employeeLeaveBalance.findMany({
    where: {
      cycleEnd: { lt: asOfDay },
      // Replaced by contract-year rows: history only.
      supersededAt: null,
      // Board members are payroll-only: no carry-forward (rows ignored).
      employee: {
        ...staffOnlyEmployeeWhere(),
        ...(input?.organizationId
          ? { organizationId: input.organizationId }
          : {}),
      },
      leaveType: { isActive: true, requiresBalance: true },
    },
    // Oldest first: a year's carry lands before the next year is closed.
    orderBy: [{ cycleStart: "asc" }],
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      leaveTypeId: true,
      cycleStart: true,
      cycleEnd: true,
      availableBalance: true,
      expired: true,
      accrued: true,
      carriedForward: true,
      openingBalance: true,
      entitlement: true,
      adjustments: true,
      reserved: true,
      taken: true,
      leaveYearBasis: true,
      leaveType: {
        select: {
          name: true,
          carryForwardAllowed: true,
          carryForwardLimit: true,
          carryIntoRenewal: true,
        },
      },
      contract: { select: { endDate: true } },
      employee: { select: { organizationId: true } },
    },
  });

  // Leave year settings, read only when a leave type carries into renewals.
  const breaks = new Map<string, number>();
  const breakDaysFor = async (organizationId: string) => {
    if (!breaks.has(organizationId)) breaks.set(organizationId, (await loadOrganizationLeaveCounting(prisma, organizationId)).serviceBreakDays);
    return breaks.get(organizationId)!;
  };

  for (const listed of endedBalances) {
    considered += 1;

    // Re-read the figures: an earlier close in this run may have carried
    // leave into this row.
    const fresh = await prisma.employeeLeaveBalance.findUnique({
      where: { id: listed.id },
      select: {
        availableBalance: true,
        expired: true,
        carriedForward: true,
        reserved: true,
        taken: true,
      },
    });
    if (!fresh) {
      skipped += 1;
      continue;
    }
    const balance = { ...listed, ...fresh };

    const alreadyClosed = await prisma.leaveBalanceTransaction.findFirst({
      where: {
        leaveBalanceId: balance.id,
        referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
        referenceId: balance.id,
      },
      select: { id: true },
    });

    if (alreadyClosed) {
      skipped += 1;
      continue;
    }

    const available = Number(balance.availableBalance.toString());
    if (!Number.isFinite(available) || available <= 0) {
      // Mark closed so we do not re-scan forever.
      await prisma.leaveBalanceTransaction.create({
        data: {
          employeeId: balance.employeeId,
          contractId: balance.contractId,
          leaveTypeId: balance.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.EXPIRY,
          quantity: quantityDecimal(0),
          balanceBefore: balance.availableBalance,
          balanceAfter: balance.availableBalance,
          effectiveDate: asOfDay,
          referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
          referenceId: balance.id,
          description: `${balance.leaveType.name} cycle closed with no remaining balance.`,
        },
      });
      closed += 1;
      continue;
    }

    // Keep reserved days intact — only close the unreserved remainder.
    const reserved = Number(balance.reserved.toString());
    const closable = Math.max(0, available);

    if (reserved > 0) {
      skipped += 1;
      continue;
    }

    const plan = planCarryForward({
      availableBalance: closable,
      carryForwardAllowed: balance.leaveType.carryForwardAllowed,
      carryForwardLimit:
        balance.leaveType.carryForwardLimit?.toString() ?? null,
    });

    // Contract years: carry stays inside the contract, so the last contract
    // year has no successor and everything unused is lost, unless the leave
    // type carries into a renewal and there is one.
    const contractOnly = leaveIsLostAtContractEnd(balance.leaveYearBasis);
    let renewalId: string | null = null;
    const contractEnd = balance.contract.endDate;
    if (contractOnly && carriesIntoRenewal(balance.leaveType) && contractEnd && balance.cycleEnd >= startOfUtcDay(contractEnd)) {
      const breakDays = await breakDaysFor(balance.employee.organizationId);
      const renewal = await findRenewal(prisma, balance.contractId, breakDays);
      renewalId = renewal?.agreed ? renewal.id : null;
      const opened = renewalId ? await findSuccessorBalance({ employeeId: balance.employeeId, leaveTypeId: balance.leaveTypeId, contractId: renewalId }) : null;
      // Not lost while a renewal is being agreed or may still come, or its leave is not open yet.
      if (!opened && (renewal || asOfDay <= addUtcDays(contractEnd, breakDays + 1))) {
        skipped += 1;
        continue;
      }
    }
    const successor = await findSuccessorBalance({
      employeeId: balance.employeeId,
      leaveTypeId: balance.leaveTypeId,
      // A renewal can start before the old contract's last leave year was due to end.
      afterCycleEnd: renewalId ? undefined : balance.cycleEnd,
      organizationId: input?.organizationId,
      contractId: contractOnly ? (renewalId ?? balance.contractId) : undefined,
    });

    await prisma.$transaction(async (tx) => {
      const duplicate = await tx.leaveBalanceTransaction.findFirst({
        where: {
          leaveBalanceId: balance.id,
          referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
          referenceId: balance.id,
        },
        select: { id: true },
      });
      if (duplicate) {
        return;
      }

      const nextExpired = Number(balance.expired.toString()) + plan.expireQuantity;
      const nextAvailable = 0;

      await tx.employeeLeaveBalance.update({
        where: { id: balance.id },
        data: {
          expired: quantityDecimal(nextExpired),
          availableBalance: quantityDecimal(nextAvailable),
          lastCalculatedAt: asOf,
        },
      });

      if (plan.expireQuantity > 0) {
        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: balance.employeeId,
            contractId: balance.contractId,
            leaveTypeId: balance.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.EXPIRY,
            quantity: quantityDecimal(plan.expireQuantity),
            balanceBefore: balance.availableBalance,
            balanceAfter: quantityDecimal(
              Math.max(0, available - plan.expireQuantity - plan.carryQuantity),
            ),
            effectiveDate: asOfDay,
            referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
            referenceId: balance.id,
            description: `${balance.leaveType.name} unused balance expired at cycle end.`,
          },
        });
      } else {
        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: balance.employeeId,
            contractId: balance.contractId,
            leaveTypeId: balance.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.CARRY_FORWARD,
            quantity: quantityDecimal(-plan.carryQuantity),
            balanceBefore: balance.availableBalance,
            balanceAfter: quantityDecimal(0),
            effectiveDate: asOfDay,
            referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
            referenceId: balance.id,
            description: `${balance.leaveType.name} balance carried forward at cycle end.`,
          },
        });
      }

      if (plan.carryQuantity > 0 && successor) {
        const before = Number(successor.availableBalance.toString());
        const nextCarried =
          Number(successor.carriedForward.toString()) + plan.carryQuantity;
        const nextAvail = before + plan.carryQuantity;

        await tx.employeeLeaveBalance.update({
          where: { id: successor.id },
          data: {
            carriedForward: quantityDecimal(nextCarried),
            availableBalance: quantityDecimal(nextAvail),
            lastCalculatedAt: asOf,
          },
        });

        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: successor.employeeId,
            contractId: successor.contractId,
            leaveTypeId: successor.leaveTypeId,
            leaveBalanceId: successor.id,
            transactionType: LeaveBalanceTransactionType.CARRY_FORWARD,
            quantity: quantityDecimal(plan.carryQuantity),
            balanceBefore: quantityDecimal(before),
            balanceAfter: quantityDecimal(nextAvail),
            effectiveDate: asOfDay,
            referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
            referenceId: balance.id,
            description: `${balance.leaveType.name} carried forward from prior cycle.`,
          },
        });
      } else if (plan.carryQuantity > 0 && !successor) {
        // No open successor — expire the would-be carry as well.
        await tx.employeeLeaveBalance.update({
          where: { id: balance.id },
          data: {
            expired: quantityDecimal(nextExpired + plan.carryQuantity),
          },
        });
        await tx.leaveBalanceTransaction.create({
          data: {
            employeeId: balance.employeeId,
            contractId: balance.contractId,
            leaveTypeId: balance.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.EXPIRY,
            quantity: quantityDecimal(plan.carryQuantity),
            balanceBefore: quantityDecimal(0),
            balanceAfter: quantityDecimal(0),
            effectiveDate: asOfDay,
            referenceType: LEAVE_CYCLE_CLOSE_REFERENCE_TYPE,
            referenceId: `${balance.id}:orphan-carry`,
            description: contractOnly
              ? `${balance.leaveType.name} unused leave lost at the end of the contract.`
              : `${balance.leaveType.name} carry-forward expired (no successor cycle).`,
          },
        });
      }
    });

    closed += 1;
    if (plan.carryQuantity > 0 && successor) {
      carried += 1;
    }
  }

  // Age out carried-forward leave past leaveType.carryForwardExpiryDays.
  const carryBalances = await prisma.employeeLeaveBalance.findMany({
    where: {
      carriedForward: { gt: 0 },
      supersededAt: null,
      cycleStart: { lte: asOfDay },
      cycleEnd: { gte: asOfDay },
      // Board members are payroll-only: no carry-forward (rows ignored).
      employee: {
        ...staffOnlyEmployeeWhere(),
        ...(input?.organizationId
          ? { organizationId: input.organizationId }
          : {}),
      },
      leaveType: {
        isActive: true,
        carryForwardAllowed: true,
        carryForwardExpiryDays: { not: null },
      },
    },
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      leaveTypeId: true,
      cycleStart: true,
      carriedForward: true,
      availableBalance: true,
      taken: true,
      reserved: true,
      expired: true,
      leaveType: {
        select: {
          name: true,
          carryForwardExpiryDays: true,
        },
      },
    },
  });

  const usedInWindow = await getCarryWindowUsage(
    carryBalances.map((balance) => ({
      id: balance.id,
      taken: balance.taken,
      reserved: balance.reserved,
      expiresOn: carryForwardExpiryOn(balance.cycleStart, balance.leaveType.carryForwardExpiryDays ?? 0),
    })),
  );

  for (const balance of carryBalances) {
    considered += 1;

    if (
      !isCarryForwardExpired({
        cycleStart: balance.cycleStart,
        carryForwardExpiryDays: balance.leaveType.carryForwardExpiryDays,
        asOf: asOfDay,
      })
    ) {
      skipped += 1;
      continue;
    }

    const alreadyExpired = await prisma.leaveBalanceTransaction.findFirst({
      where: {
        leaveBalanceId: balance.id,
        referenceType: LEAVE_CARRY_EXPIRY_REFERENCE_TYPE,
        referenceId: balance.id,
      },
      select: { id: true },
    });

    if (alreadyExpired) {
      skipped += 1;
      continue;
    }

    const carryQty = Number(balance.carriedForward.toString());
    if (!Number.isFinite(carryQty) || carryQty <= 0) {
      skipped += 1;
      continue;
    }

    const available = Number(balance.availableBalance.toString());
    // Leave taken in the year uses the carried days first, so only the rest is lost.
    const expireQty = unusedCarriedDays({
      carriedForward: carryQty,
      used: usedInWindow.get(balance.id) ?? 0,
      available,
    });
    if (expireQty <= 0) {
      skipped += 1;
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const duplicate = await tx.leaveBalanceTransaction.findFirst({
        where: {
          leaveBalanceId: balance.id,
          referenceType: LEAVE_CARRY_EXPIRY_REFERENCE_TYPE,
          referenceId: balance.id,
        },
        select: { id: true },
      });
      if (duplicate) {
        return;
      }

      await tx.employeeLeaveBalance.update({
        where: { id: balance.id },
        data: {
          carriedForward: quantityDecimal(carryQty - expireQty),
          expired: quantityDecimal(
            Number(balance.expired.toString()) + expireQty,
          ),
          availableBalance: quantityDecimal(available - expireQty),
          lastCalculatedAt: asOf,
        },
      });

      await tx.leaveBalanceTransaction.create({
        data: {
          employeeId: balance.employeeId,
          contractId: balance.contractId,
          leaveTypeId: balance.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.EXPIRY,
          quantity: quantityDecimal(expireQty),
          balanceBefore: balance.availableBalance,
          balanceAfter: quantityDecimal(available - expireQty),
          effectiveDate: asOfDay,
          referenceType: LEAVE_CARRY_EXPIRY_REFERENCE_TYPE,
          referenceId: balance.id,
          description: `${balance.leaveType.name} carried-forward leave expired after policy window.`,
        },
      });
    });

    expiredCarry += 1;
  }

  return {
    considered,
    closed,
    carried,
    expiredCarry,
    skipped,
  };
}

async function findSuccessorBalance(input: {
  employeeId: string;
  leaveTypeId: string;
  /** Left out: the first cycle of the contract. */
  afterCycleEnd?: Date;
  organizationId?: string;
  /** Only a cycle of this contract (contract years). */
  contractId?: string;
}) {
  return prisma.employeeLeaveBalance.findFirst({
    where: {
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      ...(input.afterCycleEnd ? { cycleStart: { gte: addUtcDays(input.afterCycleEnd, 1) } } : {}),
      supersededAt: null,
      ...(input.contractId ? { contractId: input.contractId } : {}),
      ...(input.organizationId
        ? { employee: { organizationId: input.organizationId } }
        : {}),
    },
    orderBy: [{ cycleStart: "asc" }],
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      leaveTypeId: true,
      availableBalance: true,
      carriedForward: true,
    },
  });
}
