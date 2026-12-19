import {
  EmployeeAssignmentType,
  type Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { syncEmployeeAccessRoles } from "@/src/modules/auth/services/provision-employee-user";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertCurrentSeatMatchesAssignment } from "@/src/modules/hr/lib/current-seat";

export class AssignEmployeeError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "conflict" | "validation" | "invalid_selection",
  ) {
    super(message);
    this.name = "AssignEmployeeError";
  }
}

export type AssignEmployeeToPositionInput = {
  employeeId: string;
  departmentId: string;
  positionId: string | null;
  assignmentType: EmployeeAssignmentType;
  startDate: Date;
  isActing?: boolean;
  referenceNumber?: string | null;
  reason?: string | null;
  notes?: string | null;
  /** Explicit JD for this assignment; otherwise the position's current ACTIVE version. */
  jobDescriptionId?: string | null;
  /**
   * Their own reporting line in the new seat; null = the position's line.
   * Left out, the line they had is carried over (contract activation).
   */
  reportsToPositionId?: string | null;
  /** When set, rejects if the employee row was updated elsewhere. */
  expectedEmployeeUpdatedAt?: string | null;
  actorUserId: string;
  audit: AuditRequestMetadata;
};

export type AssignEmployeeToPositionResult = {
  assignmentId: string;
  employeeId: string;
  departmentId: string;
  positionId: string | null;
  positionTitle: string | null;
  departmentName: string;
  /** False when the employee was already on this seat — no new row written. */
  created: boolean;
};

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Best-effort access-role sync for an employee's linked user account.
 * Non-transactional — call after the seat change has committed.
 */
export async function syncAssignedEmployeeAccessRoles(
  employeeId: string,
): Promise<void> {
  const linkedUser = await prisma.user.findFirst({
    where: {
      employeeId,
    },
    select: {
      id: true,
    },
  });

  if (linkedUser) {
    await syncEmployeeAccessRoles(linkedUser.id, employeeId);
  }
}

/**
 * Sets an employee's current organizational seat (department + optional position)
 * by closing any current EmployeeAssignment and opening a new one, then
 * denormalizing Employee.departmentId / positionId (seat cache) and syncing the
 * live contract jobTitle snapshot from Position.
 *
 * Callers own authz and path revalidation. Use this from org assignment UI and
 * from contract create when the selected Position differs from the current seat.
 *
 * Pass `db` as an open transaction client to make the seat change atomic with
 * the caller's writes. In that case the access-role sync is skipped (it reads
 * committed data via the shared client); the caller must invoke
 * `syncAssignedEmployeeAccessRoles` after the transaction commits.
 */
export async function assignEmployeeToPosition(
  input: AssignEmployeeToPositionInput,
  db: DbClient = prisma,
): Promise<AssignEmployeeToPositionResult> {
  const employee = await db.employee.findUnique({
    where: {
      id: input.employeeId,
    },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      hireDate: true,
      updatedAt: true,
      departmentId: true,
      positionId: true,
    },
  });

  if (!employee) {
    throw new AssignEmployeeError(
      "We couldn't find this employee. Their record may have been deleted — refresh the page.",
      "not_found",
    );
  }

  if (
    input.expectedEmployeeUpdatedAt &&
    employee.updatedAt.toISOString() !== input.expectedEmployeeUpdatedAt
  ) {
    throw new AssignEmployeeError(
      "Someone else changed this employee's record while you were working. Refresh the page, then try again.",
      "conflict",
    );
  }

  if (input.startDate < employee.hireDate) {
    throw new AssignEmployeeError(
      "The assignment start date cannot be before the employee’s hire date.",
      "validation",
    );
  }

  const department = await db.department.findFirst({
    where: {
      id: input.departmentId,
      organizationId: employee.organizationId,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!department) {
    throw new AssignEmployeeError(
      "The selected department is invalid or inactive.",
      "invalid_selection",
    );
  }

  let position: { id: string; title: string } | null = null;

  if (input.positionId) {
    position = await db.position.findFirst({
      where: {
        id: input.positionId,
        departmentId: input.departmentId,
        isActive: true,
      },
      select: {
        id: true,
        title: true,
      },
    });

    if (!position) {
      throw new AssignEmployeeError(
        "The selected position does not belong to the department.",
        "invalid_selection",
      );
    }
  }

  const alreadyOnSeat =
    employee.departmentId === input.departmentId &&
    employee.positionId === (input.positionId ?? null);

  if (alreadyOnSeat) {
    const currentAssignment = await db.employeeAssignment.findFirst({
      where: {
        employeeId: input.employeeId,
        isCurrent: true,
      },
      orderBy: {
        startDate: "desc",
      },
      select: {
        id: true,
      },
    });

    return {
      assignmentId: currentAssignment?.id ?? "",
      employeeId: employee.id,
      departmentId: department.id,
      positionId: position?.id ?? null,
      positionTitle: position?.title ?? null,
      departmentName: department.name,
      created: false,
    };
  }

  const applySeatChange = async (
    transaction: Prisma.TransactionClient,
  ): Promise<string> => {
    const currentAssignment = await transaction.employeeAssignment.findFirst({
      where: {
        employeeId: input.employeeId,
        isCurrent: true,
      },
      orderBy: {
        startDate: "desc",
      },
    });

    const sameUtcDay = (left: Date, right: Date) =>
      left.toISOString().slice(0, 10) === right.toISOString().slice(0, 10);

    // Hire/onboarding often creates a current assignment with no position, and
    // mid-month contract periods may share the assignment start date. Updating
    // that seat in place on the same day must not be blocked by the "must begin
    // after current assignment" rule.
    const sameDaySeatUpdate =
      Boolean(currentAssignment) &&
      sameUtcDay(input.startDate, currentAssignment!.startDate);

    if (
      currentAssignment &&
      !sameDaySeatUpdate &&
      input.startDate <= currentAssignment.startDate
    ) {
      throw new AssignEmployeeError(
        "The new assignment must begin after the current assignment started.",
        "validation",
      );
    }

    // Typed job descriptions were retired in v0.47.0 (the position holds an
    // uploaded document), so assignments no longer link one by default.
    const jobDescriptionId = input.jobDescriptionId ?? null;

    if (sameDaySeatUpdate && currentAssignment) {
      const assignment = await transaction.employeeAssignment.update({
        where: { id: currentAssignment.id },
        data: {
          departmentId: input.departmentId,
          positionId: input.positionId,
          jobDescriptionId,
          ...(input.reportsToPositionId !== undefined
            ? { reportsToPositionId: input.reportsToPositionId }
            : currentAssignment.reportsToPositionId === input.positionId
              ? { reportsToPositionId: null }
              : {}),
          assignmentType: input.assignmentType,
          isActing: input.isActing ?? false,
          referenceNumber: input.referenceNumber ?? null,
          reason:
            input.reason ??
            "Position assigned as part of employment contract activation.",
          notes: input.notes ?? null,
        },
      });

      await transaction.employee.update({
        where: { id: input.employeeId },
        data: {
          departmentId: input.departmentId,
          positionId: input.positionId,
        },
      });

      assertCurrentSeatMatchesAssignment(
        {
          departmentId: input.departmentId,
          positionId: input.positionId,
        },
        {
          departmentId: assignment.departmentId,
          positionId: assignment.positionId,
        },
      );

      if (position?.title) {
        await transaction.employmentContract.updateMany({
          where: {
            employeeId: input.employeeId,
            isCurrent: true,
          },
          data: {
            jobTitle: position.title,
          },
        });
      }

      await recordAuditEvent(transaction, {
        userId: input.actorUserId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "ASSIGN",
        entityType: "EmployeeAssignment",
        entityId: assignment.id,
        description: `Assigned ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName} to ${position?.title ?? department.name}.`,
        newValues: {
          employeeId: input.employeeId,
          departmentId: input.departmentId,
          positionId: input.positionId,
          jobDescriptionId,
          assignmentType: assignment.assignmentType,
          startDate: assignment.startDate,
          isActing: assignment.isActing,
          reportsToPositionId: assignment.reportsToPositionId,
          referenceNumber: assignment.referenceNumber,
          reason: assignment.reason,
          sameDaySeatUpdate: true,
          upgradedUnassignedSeat: currentAssignment.positionId == null,
        },
        ...input.audit,
      });

      return assignment.id;
    }

    // Carry reporting overrides onto the new current assignment so leave /
    // supervisor routing stays intact when only the seat position changes.
    const carried = currentAssignment?.reportsToPositionId ?? null;
    const preservedReportsToPositionId =
      input.reportsToPositionId !== undefined
        ? input.reportsToPositionId
        : // Nobody answers to their own seat.
          carried === input.positionId
          ? null
          : carried;

    if (currentAssignment) {
      const previousEndDate = new Date(input.startDate);
      previousEndDate.setUTCDate(previousEndDate.getUTCDate() - 1);

      await transaction.employeeAssignment.update({
        where: {
          id: currentAssignment.id,
        },
        data: {
          isCurrent: false,
          endDate: previousEndDate,
        },
      });
    }

    const assignment = await transaction.employeeAssignment.create({
      data: {
        employeeId: input.employeeId,
        departmentId: input.departmentId,
        positionId: input.positionId,
        jobDescriptionId,
        reportsToPositionId: preservedReportsToPositionId,
        assignmentType: input.assignmentType,
        startDate: input.startDate,
        isCurrent: true,
        isActing: input.isActing ?? false,
        referenceNumber: input.referenceNumber ?? null,
        reason: input.reason ?? null,
        notes: input.notes ?? null,
      },
    });

    await transaction.employee.update({
      where: {
        id: input.employeeId,
      },
      data: {
        departmentId: input.departmentId,
        positionId: input.positionId,
      },
    });

    assertCurrentSeatMatchesAssignment(
      {
        departmentId: input.departmentId,
        positionId: input.positionId,
      },
      {
        departmentId: assignment.departmentId,
        positionId: assignment.positionId,
      },
    );

    if (position?.title) {
      await transaction.employmentContract.updateMany({
        where: {
          employeeId: input.employeeId,
          isCurrent: true,
        },
        data: {
          jobTitle: position.title,
        },
      });
    }

    await recordAuditEvent(transaction, {
      userId: input.actorUserId,
      organizationId: employee.organizationId,
      moduleKey: "hr",
      action: "ASSIGN",
      entityType: "EmployeeAssignment",
      entityId: assignment.id,
      description: `Assigned ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName} to ${position?.title ?? department.name}.`,
      newValues: {
        employeeId: input.employeeId,
        departmentId: input.departmentId,
        positionId: input.positionId,
        jobDescriptionId,
        assignmentType: assignment.assignmentType,
        startDate: assignment.startDate,
        isActing: assignment.isActing,
        reportsToPositionId: assignment.reportsToPositionId,
        referenceNumber: assignment.referenceNumber,
        reason: assignment.reason,
      },
      ...input.audit,
    });

    return assignment.id;
  };

  // A transaction has `$transaction` too, so ask whether it is the shared
  // client. Inside one, access is brought in line by the caller once saved.
  const isStandaloneClient = db === prisma;
  const assignmentId = isStandaloneClient
    ? await prisma.$transaction(applySeatChange)
    : await applySeatChange(db);

  if (isStandaloneClient) {
    await syncAssignedEmployeeAccessRoles(input.employeeId);
  }

  return {
    assignmentId,
    employeeId: employee.id,
    departmentId: department.id,
    positionId: position?.id ?? null,
    positionTitle: position?.title ?? null,
    departmentName: department.name,
    created: true,
  };
}

export function isEmployeeAssignmentType(
  value: string,
): value is EmployeeAssignmentType {
  return Object.values(EmployeeAssignmentType).includes(
    value as EmployeeAssignmentType,
  );
}
