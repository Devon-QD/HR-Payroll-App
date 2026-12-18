import { cache } from "react";

import { EmploymentContractStatus, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";

export type ExpireEndedEmploymentContractsResult = {
  expiredCount: number;
  contractIds: string[];
};

export const liveEmploymentContractWhere = {
  isCurrent: true,
  status: EmploymentContractStatus.ACTIVE,
} as const satisfies Prisma.EmploymentContractWhereInput;

export {
  isLiveCurrentEmploymentContract,
  shouldAutoExpireEmploymentContract,
} from "@/src/modules/hr/lib/should-auto-expire-employment-contract";

type ExpireClient = Prisma.TransactionClient | typeof prisma;

function endedContractWhere(
  employeeId?: string,
): Prisma.EmploymentContractWhereInput {
  return {
    ...(employeeId ? { employeeId } : {}),
    status: {
      in: [
        EmploymentContractStatus.ACTIVE,
        EmploymentContractStatus.SUPERSEDED,
      ],
    },
    endDate: {
      not: null,
      lt: startOfUtcDay(),
    },
  };
}

function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

async function expireMatchingContracts(
  client: ExpireClient,
  employeeId?: string,
): Promise<ExpireEndedEmploymentContractsResult> {
  const candidates = await client.employmentContract.findMany({
    where: endedContractWhere(employeeId),
    select: {
      id: true,
      status: true,
      isCurrent: true,
      endDate: true,
      employeeId: true,
      contractNumber: true,
      employee: {
        select: {
          organizationId: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (candidates.length === 0) {
    return { expiredCount: 0, contractIds: [] };
  }

  const contractIds = candidates.map((contract) => contract.id);

  await client.employmentContract.updateMany({
    where: {
      id: { in: contractIds },
      status: {
        in: [
          EmploymentContractStatus.ACTIVE,
          EmploymentContractStatus.SUPERSEDED,
        ],
      },
    },
    data: {
      status: EmploymentContractStatus.EXPIRED,
      isCurrent: false,
    },
  });

  for (const contract of candidates) {
    await recordAuditEvent(client, {
      organizationId: contract.employee.organizationId,
      moduleKey: "hr",
      action: "EXPIRE",
      entityType: "EmploymentContract",
      entityId: contract.id,
      description: `Auto-expired employment contract for ${contract.employee.employeeNumber} — ${contract.employee.firstName} ${contract.employee.lastName} (contract status only; employment not terminated).`,
      oldValues: {
        status: contract.status,
        isCurrent: contract.isCurrent,
        endDate: contract.endDate,
        contractNumber: contract.contractNumber,
      },
      newValues: {
        status: EmploymentContractStatus.EXPIRED,
        isCurrent: false,
        endDate: contract.endDate,
        reason: "end_date_passed",
        employmentTerminated: false,
      },
    });
  }

  return {
    expiredCount: contractIds.length,
    contractIds,
  };
}

/**
 * Marks past-end ACTIVE and SUPERSEDED contracts as EXPIRED and clears
 * isCurrent so history shows Expired and live surfaces stop treating them
 * as the current term.
 *
 * Product policy (`docs/contract-expire-policy.md`): this is contract status
 * hygiene only. It must never terminate employment, disable user access, or
 * open offboarding — those require an approved human workflow.
 */
export async function expireEndedEmploymentContracts(): Promise<ExpireEndedEmploymentContractsResult> {
  return prisma.$transaction((transaction) =>
    expireMatchingContracts(transaction),
  );
}

export async function expireEndedEmploymentContractsForEmployee(
  employeeId: string,
): Promise<ExpireEndedEmploymentContractsResult> {
  if (!employeeId) {
    return { expiredCount: 0, contractIds: [] };
  }

  return prisma.$transaction((transaction) =>
    expireMatchingContracts(transaction, employeeId),
  );
}

/**
 * True when any reconcile step below would act for this employee. Each
 * clause is the starting query of one step, so skipping when this is false
 * changes nothing:
 * - probation close: an END decision not applied whose last working day has passed;
 * - expire: an active or superseded term whose end date has passed;
 * - heal: the current active term starts in the future;
 * - commence: an active, not-current term in force today.
 */
export async function hasContractWorkDue(employeeId: string): Promise<boolean> {
  const today = startOfUtcDay();
  const probationDay = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const [contract, probation] = await Promise.all([
    prisma.employmentContract.findFirst({
      where: {
        employeeId,
        OR: [
          endedContractWhere(employeeId),
          {
            isCurrent: true,
            status: EmploymentContractStatus.ACTIVE,
            startDate: { gt: today },
          },
          {
            isCurrent: false,
            status: EmploymentContractStatus.ACTIVE,
            startDate: { lte: today },
            OR: [{ endDate: null }, { endDate: { gte: today } }],
          },
        ],
      },
      select: { id: true },
    }),
    prisma.employmentProbationDecision.findFirst({
      where: {
        outcome: "END",
        voidedAt: null,
        appliedAt: null,
        lastWorkingDay: { lt: probationDay },
        contract: { employeeId },
      },
      select: { id: true },
    }),
  ]);
  return contract !== null || probation !== null;
}

/**
 * Keep employment currency aligned to today's period:
 * expire ended terms, demote wrongly current future terms, commence
 * scheduled terms whose start date has arrived.
 *
 * Cached per React request — `/me` layout + profile + leave extras otherwise
 * each run a full expire/heal/commence pass for the same employee.
 */
export const reconcileEmploymentContractsForEmployee = cache(
  async (employeeId: string): Promise<void> => {
    if (!employeeId) {
      return;
    }

    // Most opens have nothing due: one read-only check skips the four
    // write passes (each of which starts with the same kind of query).
    if (!(await hasContractWorkDue(employeeId))) {
      return;
    }

    // Before expiry, so a "do not continue" decision closes as terminated.
    const { closeEndedProbationContracts } = await import(
      "@/src/modules/hr/services/probation-decisions"
    );
    await closeEndedProbationContracts(employeeId);
    await expireEndedEmploymentContractsForEmployee(employeeId);

    const { healMisflaggedCurrentEmploymentContractsForEmployee } = await import(
      "@/src/modules/hr/services/commence-scheduled-employment-contracts"
    );
    const { commenceScheduledEmploymentContractsForEmployee } = await import(
      "@/src/modules/hr/services/commence-scheduled-employment-contracts"
    );

    await healMisflaggedCurrentEmploymentContractsForEmployee(employeeId);
    await commenceScheduledEmploymentContractsForEmployee(employeeId);
  },
);
