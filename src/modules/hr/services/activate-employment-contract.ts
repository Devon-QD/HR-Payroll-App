import {
  EmployeeAssignmentType,
  type Prisma,
} from "@/generated/prisma/client";
import {
  createContractLeaveBalances,
  type LeaveEntitlementOverride,
} from "@/src/modules/hr/services/create-contract-leave-balances";
import { entitlementOverridesFromContractFields } from "@/src/modules/hr/lib/contract-leave-overrides";
import {
  dayBeforeUtc,
  isFutureStartContract,
  isHistoricalEndedContract,
} from "@/src/modules/hr/lib/historical-contract";
import {
  assignEmployeeToPosition,
} from "@/src/modules/hr/services/assign-employee-to-position";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  effectiveContractOccupancyEnd,
  findConflictingEmployeeContractPeriod,
} from "@/src/lib/contract-overlap";

export { isHistoricalEndedContract } from "@/src/modules/hr/lib/historical-contract";

type Tx = Prisma.TransactionClient;

function toIsoDate(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export type ActivateEmploymentContractResult = {
  needsAccessRoleSync: boolean;
  historical: boolean;
  /** ACTIVE but not yet current — start date is still in the future. */
  scheduled: boolean;
};

/**
 * Align a still-live predecessor so it ends the day before the next term
 * starts, without taking away its current flag (used when scheduling a
 * future term).
 */
async function closePriorTermBeforeNextStart(
  transaction: Tx,
  input: {
    employeeId: string;
    nextContractId: string;
    nextStartDate: Date;
  },
): Promise<void> {
  const priorEnd = dayBeforeUtc(input.nextStartDate);

  const priors = await transaction.employmentContract.findMany({
    where: {
      employeeId: input.employeeId,
      id: { not: input.nextContractId },
      status: { in: ["ACTIVE", "SUPERSEDED"] },
      OR: [{ endDate: null }, { endDate: { gte: input.nextStartDate } }],
    },
    select: {
      id: true,
      endDate: true,
    },
  });

  for (const prior of priors) {
    if (prior.endDate && prior.endDate.getTime() <= priorEnd.getTime()) {
      continue;
    }

    await transaction.employmentContract.update({
      where: { id: prior.id },
      data: { endDate: priorEnd },
    });
  }
}

/**
 * Align the current assignment + Employee seat cache to the live contract
 * position. Used on activate and on in-place edits of the current ACTIVE term
 * so org-chart seating cannot drift from contract authority.
 */
export async function applyContractAssignment(
  transaction: Tx,
  input: {
    employeeId: string;
    organizationId: string;
    actorUserId: string | null;
    audit: AuditRequestMetadata;
    employeeUpdatedAt?: string | null;
    contract: {
      positionId: string | null;
      departmentId: string | null;
      jobDescriptionId: string | null;
      changeType: string;
      startDate: Date;
    };
    employee: {
      positionId: string | null;
      departmentId: string | null;
      assignments: Array<{ id: string; positionId: string | null }>;
    };
  },
): Promise<boolean> {
  if (!input.contract.positionId) {
    return false;
  }

  // System commence without an actor skips seat moves that require a user id.
  if (!input.actorUserId) {
    if (input.contract.jobDescriptionId && input.employee.assignments[0]?.id) {
      await transaction.employeeAssignment.update({
        where: { id: input.employee.assignments[0].id },
        data: { jobDescriptionId: input.contract.jobDescriptionId },
      });
    }
    return false;
  }

  const selectedPosition = await transaction.position.findFirst({
    where: {
      id: input.contract.positionId,
      isActive: true,
      department: {
        organizationId: input.organizationId,
        isActive: true,
      },
    },
    select: {
      id: true,
      departmentId: true,
    },
  });

  if (!selectedPosition) {
    return false;
  }

  if (
    input.employee.positionId !== selectedPosition.id ||
    input.employee.departmentId !== selectedPosition.departmentId
  ) {
    const hasPositionedAssignment = Boolean(
      input.employee.assignments[0]?.positionId,
    );
    const assignmentType =
      input.contract.changeType === "POSITION_CHANGE"
        ? EmployeeAssignmentType.REASSIGNMENT
        : hasPositionedAssignment
          ? EmployeeAssignmentType.TRANSFER
          : EmployeeAssignmentType.INITIAL_APPOINTMENT;

    await assignEmployeeToPosition(
      {
        employeeId: input.employeeId,
        departmentId: selectedPosition.departmentId,
        positionId: selectedPosition.id,
        assignmentType,
        startDate: input.contract.startDate,
        jobDescriptionId: input.contract.jobDescriptionId,
        reason:
          "Assigned to match the live employment contract position.",
        expectedEmployeeUpdatedAt: input.employeeUpdatedAt ?? null,
        actorUserId: input.actorUserId,
        audit: input.audit,
      },
      transaction,
    );
    return true;
  }

  if (input.contract.jobDescriptionId && input.employee.assignments[0]?.id) {
    await transaction.employeeAssignment.update({
      where: { id: input.employee.assignments[0].id },
      data: { jobDescriptionId: input.contract.jobDescriptionId },
    });
  }

  return false;
}

/**
 * Promote an already-ACTIVE (or newly activated) contract to isCurrent,
 * superseding any previous current term.
 */
export async function promoteEmploymentContractToCurrentInTransaction(
  input: {
    contractId: string;
    employeeId: string;
    organizationId: string;
    actorUserId: string | null;
    audit: AuditRequestMetadata;
    employeeUpdatedAt?: string | null;
    applyAssignment?: boolean;
    /** Audit action label — ACTIVATE vs COMMENCE. */
    action?: "ACTIVATE" | "COMMENCE";
  },
  transaction: Tx,
): Promise<{ needsAccessRoleSync: boolean }> {
  const contract = await transaction.employmentContract.findFirst({
    where: {
      id: input.contractId,
      employeeId: input.employeeId,
    },
    select: {
      id: true,
      status: true,
      isCurrent: true,
      startDate: true,
      endDate: true,
      positionId: true,
      departmentId: true,
      jobDescriptionId: true,
      changeType: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      jobTitle: true,
      contractNumber: true,
      contractType: true,
    },
  });

  if (!contract) {
    throw new Error("CONTRACT_NOT_FOUND");
  }

  if (contract.status === "ACTIVE" && contract.isCurrent) {
    return { needsAccessRoleSync: false };
  }

  if (contract.status !== "ACTIVE") {
    throw new Error("CONTRACT_NOT_PROMOTABLE");
  }

  const employee = await transaction.employee.findUnique({
    where: { id: input.employeeId },
    select: {
      id: true,
      positionId: true,
      departmentId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: { id: true, positionId: true },
      },
    },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  let needsAccessRoleSync = false;

  if (input.applyAssignment !== false) {
    needsAccessRoleSync = await applyContractAssignment(transaction, {
      employeeId: input.employeeId,
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      audit: input.audit,
      employeeUpdatedAt: input.employeeUpdatedAt,
      contract,
      employee,
    });
  }

  const currentContracts = await transaction.employmentContract.findMany({
    where: {
      employeeId: input.employeeId,
      isCurrent: true,
      id: { not: contract.id },
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
    },
  });

  for (const current of currentContracts) {
    const priorEnd =
      contract.startDate.getTime() > current.startDate.getTime()
        ? dayBeforeUtc(contract.startDate)
        : null;

    await transaction.employmentContract.update({
      where: { id: current.id },
      data: {
        isCurrent: false,
        status: "SUPERSEDED",
        ...(priorEnd &&
        (!current.endDate || current.endDate.getTime() > priorEnd.getTime())
          ? { endDate: priorEnd }
          : {}),
      },
    });
  }

  await transaction.employmentContract.update({
    where: { id: contract.id },
    data: {
      status: "ACTIVE",
      isCurrent: true,
      activatedAt: new Date(),
    },
  });

  const entitlementOverrides: LeaveEntitlementOverride[] =
    entitlementOverridesFromContractFields(contract);

  // Always rebuild (create or update) so leave overrides / period changes on
  // re-activation stay in sync. Taken and reserved days are preserved.
  // Open-ended contracts get leave-year cycles (rolling-leave-cycles.ts).
  await createContractLeaveBalances(
    contract.id,
    input.actorUserId,
    entitlementOverrides.length > 0 ? { entitlementOverrides } : undefined,
    transaction,
  );

  const action = input.action ?? "ACTIVATE";

  await transaction.auditEvent.create({
    data: {
      userId: input.actorUserId,
      organizationId: input.organizationId,
      moduleKey: "hr",
      action,
      entityType: "EmploymentContract",
      entityId: contract.id,
      description:
        action === "COMMENCE"
          ? `Commenced scheduled employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`
          : `Activated employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
      newValues: {
        status: "ACTIVE",
        isCurrent: true,
        contractNumber: contract.contractNumber,
        contractType: contract.contractType,
        startDate: toIsoDate(contract.startDate),
      },
      ipAddress: input.audit.ipAddress,
      userAgent: input.audit.userAgent,
      clientHostName: input.audit.clientHostName,
    },
  });

  return { needsAccessRoleSync };
}

/**
 * Make a draft/approved/signed contract ACTIVE.
 * - Past-ended → EXPIRED history (not current)
 * - Future start → ACTIVE scheduled (not current); predecessor stays current
 * - In-force start → ACTIVE current; predecessor superseded
 */
export async function activateEmploymentContractInTransaction(
  input: {
    contractId: string;
    employeeId: string;
    organizationId: string;
    actorUserId: string;
    audit: AuditRequestMetadata;
    employeeUpdatedAt?: string | null;
    /** When true, assign position from contract.positionId if set and different. */
    applyAssignment?: boolean;
  },
  transaction: Tx,
): Promise<ActivateEmploymentContractResult> {
  const contract = await transaction.employmentContract.findFirst({
    where: {
      id: input.contractId,
      employeeId: input.employeeId,
    },
    select: {
      id: true,
      status: true,
      isCurrent: true,
      startDate: true,
      endDate: true,
      positionId: true,
      departmentId: true,
      jobDescriptionId: true,
      changeType: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      jobTitle: true,
      contractNumber: true,
      contractType: true,
    },
  });

  if (!contract) {
    throw new Error("CONTRACT_NOT_FOUND");
  }

  if (contract.status === "ACTIVE" && contract.isCurrent) {
    return {
      needsAccessRoleSync: false,
      historical: false,
      scheduled: false,
    };
  }

  if (
    contract.status !== "DRAFT" &&
    contract.status !== "APPROVED" &&
    contract.status !== "AWAITING_SIGNATURE" &&
    !(contract.status === "ACTIVE" && !contract.isCurrent)
  ) {
    throw new Error("CONTRACT_NOT_ACTIVATABLE");
  }

  const peerContracts = await transaction.employmentContract.findMany({
    where: {
      employeeId: input.employeeId,
      status: { not: "CANCELLED" },
      id: { not: contract.id },
    },
    select: {
      id: true,
      contractNumber: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
      isCurrent: true,
      status: true,
    },
  });

  const proposedPeriod = {
    startDate: toIsoDate(contract.startDate)!,
    endDate: toIsoDate(contract.endDate),
  };

  // Renewals may close the live term the day before the new start — those
  // peers are not conflicts. Any other overlapping row is.
  const peersForOverlap = peerContracts
    .filter((peer) => {
      if (!(peer.isCurrent && peer.status === "ACTIVE")) {
        return true;
      }

      const peerStart = peer.startDate.getTime();
      const nextStart = contract.startDate.getTime();
      return nextStart <= peerStart;
    })
    .map((peer) => ({
      id: peer.id,
      contractNumber: peer.contractNumber,
      startDate: toIsoDate(peer.startDate)!,
      endDate: effectiveContractOccupancyEnd({
        endDate: toIsoDate(peer.endDate),
        terminationDate: toIsoDate(peer.terminationDate),
      }),
    }));

  const conflict = findConflictingEmployeeContractPeriod({
    proposed: proposedPeriod,
    existing: peersForOverlap,
  });

  if (conflict) {
    throw new Error(
      `CONTRACT_PERIOD_OVERLAP:${conflict.contractNumber ?? conflict.id}`,
    );
  }

  const employee = await transaction.employee.findUnique({
    where: { id: input.employeeId },
    select: {
      id: true,
      positionId: true,
      departmentId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: { id: true, positionId: true },
      },
    },
  });

  if (!employee) {
    throw new Error("EMPLOYEE_NOT_FOUND");
  }

  const historical = isHistoricalEndedContract(contract.endDate);

  if (historical) {
    await transaction.employmentContract.update({
      where: { id: contract.id },
      data: {
        status: "EXPIRED",
        isCurrent: false,
        activatedAt: new Date(),
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: input.actorUserId,
        organizationId: input.organizationId,
        moduleKey: "hr",
        action: "ACTIVATE",
        entityType: "EmploymentContract",
        entityId: contract.id,
        description: `Recorded historical employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName} (ended ${contract.endDate!.toISOString().slice(0, 10)}).`,
        newValues: {
          status: "EXPIRED",
          isCurrent: false,
          historical: true,
          contractNumber: contract.contractNumber,
          contractType: contract.contractType,
          startDate: toIsoDate(contract.startDate),
          endDate: toIsoDate(contract.endDate),
        },
        ipAddress: input.audit.ipAddress,
        userAgent: input.audit.userAgent,
        clientHostName: input.audit.clientHostName,
      },
    });

    return {
      needsAccessRoleSync: false,
      historical: true,
      scheduled: false,
    };
  }

  const scheduled = isFutureStartContract(contract.startDate);

  if (scheduled) {
    await closePriorTermBeforeNextStart(transaction, {
      employeeId: input.employeeId,
      nextContractId: contract.id,
      nextStartDate: contract.startDate,
    });

    await transaction.employmentContract.update({
      where: { id: contract.id },
      data: {
        status: "ACTIVE",
        isCurrent: false,
        activatedAt: new Date(),
      },
    });

    const entitlementOverrides: LeaveEntitlementOverride[] =
      entitlementOverridesFromContractFields(contract);

    await createContractLeaveBalances(
      contract.id,
      input.actorUserId,
      entitlementOverrides.length > 0 ? { entitlementOverrides } : undefined,
      transaction,
    );

    await transaction.auditEvent.create({
      data: {
        userId: input.actorUserId,
        organizationId: input.organizationId,
        moduleKey: "hr",
        action: "ACTIVATE",
        entityType: "EmploymentContract",
        entityId: contract.id,
        description: `Scheduled employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName} (starts ${toIsoDate(contract.startDate)}).`,
        newValues: {
          status: "ACTIVE",
          isCurrent: false,
          scheduled: true,
          contractNumber: contract.contractNumber,
          contractType: contract.contractType,
          startDate: toIsoDate(contract.startDate),
          endDate: toIsoDate(contract.endDate),
        },
        ipAddress: input.audit.ipAddress,
        userAgent: input.audit.userAgent,
        clientHostName: input.audit.clientHostName,
      },
    });

    return {
      needsAccessRoleSync: false,
      historical: false,
      scheduled: true,
    };
  }

  // Already ACTIVE scheduled that is now in force, or draft becoming current.
  if (contract.status !== "ACTIVE") {
    await transaction.employmentContract.update({
      where: { id: contract.id },
      data: {
        status: "ACTIVE",
        isCurrent: false,
        activatedAt: new Date(),
      },
    });
  }

  const promoted = await promoteEmploymentContractToCurrentInTransaction(
    {
      contractId: contract.id,
      employeeId: input.employeeId,
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      audit: input.audit,
      employeeUpdatedAt: input.employeeUpdatedAt,
      applyAssignment: input.applyAssignment,
      action: "ACTIVATE",
    },
    transaction,
  );

  return {
    needsAccessRoleSync: promoted.needsAccessRoleSync,
    historical: false,
    scheduled: false,
  };
}
