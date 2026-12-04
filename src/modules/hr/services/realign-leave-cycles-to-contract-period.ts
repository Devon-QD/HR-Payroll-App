import { prisma } from "@/lib/prisma";
import {
  assessLeaveCycleContractAlignment,
  leaveCycleNeedsContractRealignment,
} from "@/src/modules/hr/lib/leave-cycle-contract-alignment";
import { createContractLeaveBalances } from "@/src/modules/hr/services/create-contract-leave-balances";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type StaleLeaveCycleRow = {
  balanceId: string;
  contractId: string;
  contractNumber: string | null;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  leaveTypeCode: string;
  cycleStart: string;
  cycleEnd: string;
  contractStartDate: string;
  contractEndDate: string;
  probationEndDate: string | null;
  entitlement: string;
  reasons: string[];
};

export type RealignLeaveCyclesResult = {
  scannedBalances: number;
  staleBalances: number;
  contractsHealed: number;
  balancesCreated: number;
  balancesUpdated: number;
  stale: StaleLeaveCycleRow[];
  healed: Array<{
    contractId: string;
    contractNumber: string | null;
    employeeNumber: string;
    created: number;
    updated: number;
  }>;
  errors: string[];
};

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Find leave balances on current contracts whose cycle window does not match
 * the employment contract period (common after extending endDate past an old
 * 6M / probation-adjacent window without rebuilding leave).
 */
export async function findStaleLeaveCyclesVsContractPeriod(options?: {
  organizationId?: string;
  employeeIds?: string[];
}): Promise<StaleLeaveCycleRow[]> {
  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      supersededAt: null,
      // Leave-year cycles (calendar / anniversary / rolling) are cut on
      // purpose and never "realigned" to the contract period.
      leaveYearBasis: null,
      // Require a linked current contract with an end date (cycle window source).
      contract: {
        is: {
          isCurrent: true,
          endDate: { not: null },
          employee: {
            ...staffOnlyEmployeeWhere(),
            ...(options?.organizationId
              ? { organizationId: options.organizationId }
              : {}),
          },
          ...(options?.employeeIds?.length
            ? { employeeId: { in: options.employeeIds } }
            : {}),
        },
      },
    },
    select: {
      id: true,
      cycleStart: true,
      cycleEnd: true,
      entitlement: true,
      leaveType: { select: { code: true } },
      contract: {
        select: {
          id: true,
          contractNumber: true,
          startDate: true,
          endDate: true,
          probationEndDate: true,
          employee: {
            select: {
              id: true,
              employeeNumber: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      },
    },
    orderBy: [{ cycleEnd: "asc" }],
  });

  const stale: StaleLeaveCycleRow[] = [];

  for (const balance of balances) {
    const contract = balance.contract;
    if (!contract?.endDate) {
      continue;
    }

    const input = {
      cycleStart: balance.cycleStart,
      cycleEnd: balance.cycleEnd,
      contractStartDate: contract.startDate,
      contractEndDate: contract.endDate,
      probationEndDate: contract.probationEndDate,
    };

    if (!leaveCycleNeedsContractRealignment(input)) {
      continue;
    }

    const assessment = assessLeaveCycleContractAlignment(input);
    stale.push({
      balanceId: balance.id,
      contractId: contract.id,
      contractNumber: contract.contractNumber,
      employeeId: contract.employee.id,
      employeeNumber: contract.employee.employeeNumber,
      employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
      leaveTypeCode: balance.leaveType.code,
      cycleStart: iso(balance.cycleStart),
      cycleEnd: iso(balance.cycleEnd),
      contractStartDate: iso(contract.startDate),
      contractEndDate: iso(contract.endDate),
      probationEndDate: contract.probationEndDate
        ? iso(contract.probationEndDate)
        : null,
      entitlement: balance.entitlement.toString(),
      reasons: assessment.reasons,
    });
  }

  return stale;
}

/**
 * Rebuild leave balances for every current contract that still has a cycle
 * window shorter/mismatched vs contract endDate. Uses createContractLeaveBalances
 * so taken/reserved/adjustments are preserved and cycleEnd becomes contract end.
 *
 * Leave seeding already uses contract.endDate (never probationEndDate); this
 * heals rows left behind when endDate was extended without a leave rebuild.
 */
export async function realignLeaveCyclesToContractPeriod(options?: {
  organizationId?: string;
  employeeIds?: string[];
  createdByUserId?: string | null;
  dryRun?: boolean;
}): Promise<RealignLeaveCyclesResult> {
  const stale = await findStaleLeaveCyclesVsContractPeriod({
    organizationId: options?.organizationId,
    employeeIds: options?.employeeIds,
  });

  const byContract = new Map<
    string,
    { contractNumber: string | null; employeeNumber: string }
  >();
  for (const row of stale) {
    byContract.set(row.contractId, {
      contractNumber: row.contractNumber,
      employeeNumber: row.employeeNumber,
    });
  }

  const healed: RealignLeaveCyclesResult["healed"] = [];
  const errors: string[] = [];
  let balancesCreated = 0;
  let balancesUpdated = 0;

  if (options?.dryRun) {
    return {
      scannedBalances: stale.length,
      staleBalances: stale.length,
      contractsHealed: 0,
      balancesCreated: 0,
      balancesUpdated: 0,
      stale,
      healed,
      errors,
    };
  }

  for (const [contractId, meta] of byContract) {
    try {
      const result = await createContractLeaveBalances(
        contractId,
        options?.createdByUserId,
      );
      balancesCreated += result.created;
      balancesUpdated += result.updated;
      healed.push({
        contractId,
        contractNumber: meta.contractNumber,
        employeeNumber: meta.employeeNumber,
        created: result.created,
        updated: result.updated,
      });
    } catch (error) {
      const label = meta.contractNumber ?? contractId;
      errors.push(
        `${meta.employeeNumber} ${label}: ${
          error instanceof Error ? error.message : "Realign failed."
        }`,
      );
    }
  }

  return {
    scannedBalances: stale.length,
    staleBalances: stale.length,
    contractsHealed: healed.length,
    balancesCreated,
    balancesUpdated,
    stale,
    healed,
    errors,
  };
}
