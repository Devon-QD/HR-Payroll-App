import {
  LeaveAccrualMethod,
  LeaveBalanceTransactionType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  applyAccrualQuantity,
  AUTOMATED_ACCRUAL_METHODS,
  isAutomatedAccrualMethod,
  LEAVE_ACCRUAL_REFERENCE_TYPE,
  leaveAccrualPeriodKey,
  leaveAccrualReferenceId,
  resolveAccrualQuantity,
  type AutomatedAccrualMethod,
} from "@/src/modules/hr/lib/leave-accrual";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type LeaveAccrualPostResult = {
  considered: number;
  posted: number;
  skipped: number;
  periodKeys: string[];
};

function quantityDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(4));
}

/**
 * Post scheduled leave accruals for MONTHLY / PER_PAY_PERIOD entitlement
 * rules. Idempotent per balance+period via LeaveBalanceTransaction
 * referenceType/referenceId.
 */
export async function postLeaveAccruals(input?: {
  asOf?: Date;
  organizationId?: string;
}): Promise<LeaveAccrualPostResult> {
  const asOf = input?.asOf ?? new Date();
  const periodKeys = new Set<string>();

  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      supersededAt: null,
      cycleStart: { lte: asOf },
      cycleEnd: { gte: asOf },
      contract: {
        status: {
          in: ["ACTIVE", "APPROVED", "AWAITING_SIGNATURE"],
        },
      },
      // Board members are payroll-only: no accrual (existing rows ignored).
      employee: {
        ...staffOnlyEmployeeWhere(),
        ...(input?.organizationId
          ? { organizationId: input.organizationId }
          : {}),
      },
      leaveType: {
        isActive: true,
        requiresBalance: true,
        entitlementRules: {
          some: {
            isActive: true,
            accrualMethod: { in: [...AUTOMATED_ACCRUAL_METHODS] },
            effectiveFrom: { lte: asOf },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
          },
        },
      },
    },
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      leaveTypeId: true,
      accrued: true,
      availableBalance: true,
      employee: {
        select: {
          organizationId: true,
          employmentType: true,
        },
      },
      leaveType: {
        select: {
          name: true,
          entitlementRules: {
            where: {
              isActive: true,
              accrualMethod: { in: [...AUTOMATED_ACCRUAL_METHODS] },
              effectiveFrom: { lte: asOf },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
            },
            orderBy: [{ priority: "desc" }, { minimumServiceMonths: "desc" }],
            select: {
              accrualMethod: true,
              accrualAmount: true,
              annualEntitlement: true,
              maximumBalance: true,
              employmentType: true,
              organizationId: true,
            },
          },
        },
      },
    },
  });

  let posted = 0;
  let skipped = 0;

  for (const balance of balances) {
    const rule = balance.leaveType.entitlementRules.find((candidate) => {
      if (!isAutomatedAccrualMethod(candidate.accrualMethod)) {
        return false;
      }
      if (
        candidate.employmentType != null &&
        candidate.employmentType !== balance.employee.employmentType
      ) {
        return false;
      }
      return candidate.organizationId === balance.employee.organizationId;
    });

    if (!rule || !isAutomatedAccrualMethod(rule.accrualMethod)) {
      skipped += 1;
      continue;
    }

    const method = rule.accrualMethod as AutomatedAccrualMethod;
    const periodKey = leaveAccrualPeriodKey(method, asOf);
    periodKeys.add(periodKey);
    const referenceId = leaveAccrualReferenceId(balance.id, periodKey);

    const existing = await prisma.leaveBalanceTransaction.findFirst({
      where: {
        leaveBalanceId: balance.id,
        transactionType: LeaveBalanceTransactionType.ACCRUAL,
        referenceType: LEAVE_ACCRUAL_REFERENCE_TYPE,
        referenceId,
      },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    const requested = resolveAccrualQuantity({
      method,
      annualEntitlement: rule.annualEntitlement.toString(),
      accrualAmount: rule.accrualAmount?.toString() ?? null,
    });

    const applied = applyAccrualQuantity({
      availableBalance: balance.availableBalance.toString(),
      accrued: balance.accrued.toString(),
      quantity: requested,
      maximumBalance: rule.maximumBalance?.toString() ?? null,
    });

    if (applied.postedQuantity <= 0) {
      // Still record a zero-quantity sentinel? Prefer skip without writing —
      // re-run after balance drops below max can post later for same period.
      // To keep period idempotent when capped at zero, write a 0 ACCRUAL.
      await prisma.leaveBalanceTransaction.create({
        data: {
          employeeId: balance.employeeId,
          contractId: balance.contractId,
          leaveTypeId: balance.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.ACCRUAL,
          quantity: quantityDecimal(0),
          balanceBefore: balance.availableBalance,
          balanceAfter: balance.availableBalance,
          effectiveDate: asOf,
          referenceType: LEAVE_ACCRUAL_REFERENCE_TYPE,
          referenceId,
          description: `${balance.leaveType.name} accrual skipped for ${periodKey} (maximum balance reached).`,
        },
      });
      skipped += 1;
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const duplicate = await tx.leaveBalanceTransaction.findFirst({
        where: {
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.ACCRUAL,
          referenceType: LEAVE_ACCRUAL_REFERENCE_TYPE,
          referenceId,
        },
        select: { id: true },
      });

      if (duplicate) {
        return;
      }

      await tx.employeeLeaveBalance.update({
        where: { id: balance.id },
        data: {
          accrued: quantityDecimal(applied.nextAccrued),
          availableBalance: quantityDecimal(applied.nextAvailable),
          lastCalculatedAt: asOf,
        },
      });

      await tx.leaveBalanceTransaction.create({
        data: {
          employeeId: balance.employeeId,
          contractId: balance.contractId,
          leaveTypeId: balance.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: LeaveBalanceTransactionType.ACCRUAL,
          quantity: quantityDecimal(applied.postedQuantity),
          balanceBefore: balance.availableBalance,
          balanceAfter: quantityDecimal(applied.nextAvailable),
          effectiveDate: asOf,
          referenceType: LEAVE_ACCRUAL_REFERENCE_TYPE,
          referenceId,
          description:
            `${balance.leaveType.name} ${
              method === LeaveAccrualMethod.MONTHLY ? "monthly" : "pay-period"
            } accrual for ${periodKey}` +
            (applied.capped ? " (capped at maximum balance)." : "."),
        },
      });
    });

    posted += 1;
  }

  return {
    considered: balances.length,
    posted,
    skipped,
    periodKeys: [...periodKeys].sort(),
  };
}
