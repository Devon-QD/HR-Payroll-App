import { EmploymentContractStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  isContractInForceOn,
  isFutureStartContract,
} from "@/src/modules/hr/lib/historical-contract";
import { promoteEmploymentContractToCurrentInTransaction } from "@/src/modules/hr/services/activate-employment-contract";
import { syncAssignedEmployeeAccessRoles } from "@/src/modules/hr/services/assign-employee-to-position";

export type CommenceScheduledEmploymentContractsResult = {
  commencedCount: number;
  contractIds: string[];
};

function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

const systemAudit: AuditRequestMetadata = {
  ipAddress: null,
  userAgent: null,
  clientHostName: null,
};

/**
 * Promotes ACTIVE scheduled contracts whose start date has arrived to
 * isCurrent, superseding the previous live term. Salary, JD, and position
 * follow the newly current contract from that day.
 */
export async function commenceScheduledEmploymentContracts(
  employeeId?: string,
): Promise<CommenceScheduledEmploymentContractsResult> {
  const today = startOfUtcDay();

  const candidates = await prisma.employmentContract.findMany({
    where: {
      ...(employeeId ? { employeeId } : {}),
      status: EmploymentContractStatus.ACTIVE,
      isCurrent: false,
      startDate: { lte: today },
      OR: [{ endDate: null }, { endDate: { gte: today } }],
    },
    select: {
      id: true,
      employeeId: true,
      startDate: true,
      endDate: true,
      employee: {
        select: {
          organizationId: true,
        },
      },
    },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
  });

  const commencedIds: string[] = [];
  const needsSync = new Set<string>();

  for (const candidate of candidates) {
    if (
      !isContractInForceOn({
        startDate: candidate.startDate,
        endDate: candidate.endDate,
        asOf: today,
      })
    ) {
      continue;
    }

    const result = await prisma.$transaction((transaction) =>
      promoteEmploymentContractToCurrentInTransaction(
        {
          contractId: candidate.id,
          employeeId: candidate.employeeId,
          organizationId: candidate.employee.organizationId,
          actorUserId: null,
          audit: systemAudit,
          applyAssignment: true,
          action: "COMMENCE",
        },
        transaction,
      ),
    );

    commencedIds.push(candidate.id);
    if (result.needsAccessRoleSync) {
      needsSync.add(candidate.employeeId);
    }
  }

  for (const id of needsSync) {
    try {
      await syncAssignedEmployeeAccessRoles(id);
    } catch (error) {
      console.error(
        "Access-role sync failed after commencing scheduled contract:",
        error,
      );
    }
  }

  return {
    commencedCount: commencedIds.length,
    contractIds: commencedIds,
  };
}

export async function commenceScheduledEmploymentContractsForEmployee(
  employeeId: string,
): Promise<CommenceScheduledEmploymentContractsResult> {
  if (!employeeId) {
    return { commencedCount: 0, contractIds: [] };
  }

  return commenceScheduledEmploymentContracts(employeeId);
}

/**
 * When a future term was wrongly marked current, demote it and restore the
 * in-force period (if any) so salary/position follow today's dates.
 */
export async function healMisflaggedCurrentEmploymentContractsForEmployee(
  employeeId: string,
): Promise<{ healed: boolean }> {
  if (!employeeId) {
    return { healed: false };
  }

  const today = startOfUtcDay();

  const current = await prisma.employmentContract.findFirst({
    where: {
      employeeId,
      isCurrent: true,
      status: EmploymentContractStatus.ACTIVE,
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
    },
  });

  if (!current || !isFutureStartContract(current.startDate, today)) {
    return { healed: false };
  }

  await prisma.employmentContract.update({
    where: { id: current.id },
    data: { isCurrent: false },
  });

  const inForce = await prisma.employmentContract.findFirst({
    where: {
      employeeId,
      id: { not: current.id },
      status: {
        in: [
          EmploymentContractStatus.ACTIVE,
          EmploymentContractStatus.SUPERSEDED,
        ],
      },
      startDate: { lte: today },
      OR: [{ endDate: null }, { endDate: { gte: today } }],
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      status: true,
      employee: { select: { organizationId: true } },
    },
  });

  if (!inForce) {
    return { healed: true };
  }

  await prisma.$transaction(async (transaction) => {
    if (inForce.status === EmploymentContractStatus.SUPERSEDED) {
      await transaction.employmentContract.update({
        where: { id: inForce.id },
        data: {
          status: EmploymentContractStatus.ACTIVE,
          isCurrent: false,
        },
      });
    }

    await promoteEmploymentContractToCurrentInTransaction(
      {
        contractId: inForce.id,
        employeeId,
        organizationId: inForce.employee.organizationId,
        actorUserId: null,
        audit: systemAudit,
        applyAssignment: true,
        action: "COMMENCE",
      },
      transaction,
    );
  });

  return { healed: true };
}
