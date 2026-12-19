"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import {
  getAssignmentCorrection,
  isDayBefore,
} from "@/src/modules/hr/data/get-assignment-correction";
import { syncAssignedEmployeeAccessRoles } from "@/src/modules/hr/services/assign-employee-to-position";

export type AssignmentCorrectionResult = { ok: true; message: string } | { ok: false; message: string };

function parseDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function day(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function dayBefore(value: Date): Date {
  const previous = new Date(value);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous;
}

function revalidatePerson(
  employeeId: string,
  positionIds: Array<string | null | undefined>,
  departmentIds: Array<string | null | undefined>,
) {
  revalidatePath("/people");
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/people/structure");
  revalidatePath("/people/structure/chart");
  for (const id of new Set(positionIds.filter(Boolean))) {
    revalidatePath(`/people/structure/positions/${id}`);
  }
  for (const id of new Set(departmentIds.filter(Boolean))) {
    revalidatePath(`/people/structure/departments/${id}`);
  }
}

/**
 * Correct a person's current (or most recent) position: the position, the
 * start date and who they report to. The row is fixed in place, so no false
 * "moved" history is left behind; the old values stay in the audit trail with
 * the reason. Same permission as assigning a position.
 */
export async function correctEmployeeAssignment(input: {
  employeeId: string;
  assignmentId: string;
  updatedAt: string;
  /** Empty = department only, no position. */
  positionId: string;
  /** Only read when positionId is empty. */
  departmentId: string;
  startDate: string;
  /** Empty = the position's own reporting line. */
  reportsToPositionId: string;
  reason: string;
}): Promise<AssignmentCorrectionResult> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { ok: false, message: actor.message };

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, message: "Say briefly what was wrong." };

  const startDate = parseDay(input.startDate);
  if (!startDate) return { ok: false, message: "Enter a valid start date." };

  const context = await getAssignmentCorrection(organizationId, input.employeeId);
  if (!context || context.assignment.id !== input.assignmentId) {
    return { ok: false, message: "This position record has changed. Refresh the page and try again." };
  }
  if (context.assignment.updatedAt !== input.updatedAt) {
    return { ok: false, message: "This position record was changed elsewhere. Refresh the page and try again." };
  }
  if (input.startDate < context.earliestStart) {
    return {
      ok: false,
      message: `The start date can't be before ${context.earliestStart} (their hire date or the start of the position before).`,
    };
  }
  if (context.assignment.endDate && input.startDate > context.assignment.endDate) {
    return { ok: false, message: "The start date can't be after the day this position ended." };
  }

  // The department always follows the position (one source for each fact).
  const positionId = input.positionId.trim() || null;
  let departmentId: string;
  let positionTitle: string | null = null;
  if (positionId) {
    const position = await prisma.position.findFirst({
      where: {
        id: positionId,
        department: { organizationId },
        OR: [{ isActive: true }, { id: context.assignment.positionId ?? "" }],
      },
      select: { id: true, title: true, departmentId: true },
    });
    if (!position) return { ok: false, message: "Choose an active position in this organisation." };
    departmentId = position.departmentId;
    positionTitle = position.title;
  } else {
    const department = await prisma.department.findFirst({
      where: {
        id: input.departmentId,
        organizationId,
        OR: [{ isActive: true }, { id: context.assignment.departmentId }],
      },
      select: { id: true },
    });
    if (!department) return { ok: false, message: "Choose a department." };
    departmentId = department.id;
  }

  let reportsToPositionId = input.reportsToPositionId.trim() || null;
  if (reportsToPositionId) {
    if (reportsToPositionId === positionId) {
      return { ok: false, message: "Nobody reports to their own position. Choose another, or leave it on the position's line." };
    }
    const manager = await prisma.position.findFirst({
      where: { id: reportsToPositionId, isActive: true, department: { organizationId } },
      select: { id: true },
    });
    if (!manager) return { ok: false, message: "Choose an active reporting position." };
  } else {
    reportsToPositionId = null;
  }

  const current = await prisma.employeeAssignment.findUniqueOrThrow({ where: { id: input.assignmentId } });
  const unchanged =
    current.positionId === positionId &&
    current.departmentId === departmentId &&
    current.reportsToPositionId === reportsToPositionId &&
    day(current.startDate) === input.startDate;
  if (unchanged) return { ok: false, message: "Nothing has changed." };

  const metadata = await getAuditRequestMetadata();
  const employee = await prisma.employee.findUniqueOrThrow({
    where: { id: input.employeeId },
    select: { employeeNumber: true, firstName: true, lastName: true },
  });

  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.employeeAssignment.updateMany({
        where: { id: current.id, updatedAt: current.updatedAt },
        data: { positionId, departmentId, reportsToPositionId, startDate },
      });
      if (updated.count !== 1) throw new Error("CONFLICT");

      // The position before ended the day before this one began; keep it so.
      let previousMoved: { id: string; from: string | null; to: string } | null = null;
      if (day(current.startDate) !== input.startDate) {
        const previous = await tx.employeeAssignment.findFirst({
          where: {
            employeeId: input.employeeId,
            isSecondary: false,
            id: { not: current.id },
            startDate: { lt: current.startDate },
          },
          orderBy: { startDate: "desc" },
          select: { id: true, endDate: true },
        });
        if (previous && isDayBefore(previous.endDate, current.startDate)) {
          const newEnd = dayBefore(startDate);
          await tx.employeeAssignment.update({ where: { id: previous.id }, data: { endDate: newEnd } });
          previousMoved = { id: previous.id, from: day(previous.endDate), to: day(newEnd)! };
        }
      }

      if (current.isCurrent) {
        await tx.employee.update({
          where: { id: input.employeeId },
          data: { departmentId, positionId },
        });
        if (positionTitle && positionId !== current.positionId) {
          await tx.employmentContract.updateMany({
            where: { employeeId: input.employeeId, isCurrent: true },
            data: { jobTitle: positionTitle },
          });
        }
      }

      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "CORRECT",
        entityType: "EmployeeAssignment",
        entityId: current.id,
        description: `Corrected the position record of ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}: ${reason}`,
        oldValues: {
          departmentId: current.departmentId,
          positionId: current.positionId,
          reportsToPositionId: current.reportsToPositionId,
          startDate: day(current.startDate),
          ...(previousMoved ? { previousAssignmentId: previousMoved.id, previousEndDate: previousMoved.from } : {}),
        },
        newValues: {
          departmentId,
          positionId,
          reportsToPositionId,
          startDate: input.startDate,
          ...(previousMoved ? { previousAssignmentId: previousMoved.id, previousEndDate: previousMoved.to } : {}),
          reason,
        },
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT") {
      return { ok: false, message: "This position record changed while saving. Refresh the page and try again." };
    }
    console.error("Unable to correct assignment:", error);
    return { ok: false, message: "The correction could not be saved." };
  }

  if (current.isCurrent) await syncAssignedEmployeeAccessRoles(input.employeeId);
  await recheckAfterStructureChange(organizationId);
  revalidatePerson(input.employeeId, [current.positionId, positionId], [current.departmentId, departmentId]);
  return { ok: true, message: "Position record corrected." };
}

/**
 * Remove a current position that was added in error. Only when nothing has
 * used it yet (see getAssignmentCorrection); the position before it, if this
 * one closed it, becomes current again. Needs a reason and respects the
 * "Allow deleting entries made in error" switch.
 */
export async function removeEmployeeAssignmentInError(input: {
  employeeId: string;
  assignmentId: string;
  updatedAt: string;
  reason: string;
}): Promise<AssignmentCorrectionResult> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { ok: false, message: actor.message };

  const organizationId = await getSessionOrganizationId();
  const allowed = await assertRecordDeletionAllowed(organizationId);
  if (!allowed.ok) return allowed;

  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, message: "Say briefly why it was added in error." };

  const context = await getAssignmentCorrection(organizationId!, input.employeeId);
  if (!context || context.assignment.id !== input.assignmentId || context.assignment.updatedAt !== input.updatedAt) {
    return { ok: false, message: "This position record has changed. Refresh the page and try again." };
  }
  if (!context.removal.allowed) {
    return { ok: false, message: `It can't be removed. ${context.removal.reasons.join(" ")}` };
  }

  const metadata = await getAuditRequestMetadata();
  const employee = await prisma.employee.findUniqueOrThrow({
    where: { id: input.employeeId },
    select: { employeeNumber: true, firstName: true, lastName: true },
  });

  let back: { departmentId: string; positionId: string | null } | null = null;
  try {
    back = await prisma.$transaction(async (tx) => {
      const current = await tx.employeeAssignment.findUnique({ where: { id: input.assignmentId } });
      if (!current || !current.isCurrent || current.updatedAt.toISOString() !== input.updatedAt) {
        throw new Error("CONFLICT");
      }

      const previous = await tx.employeeAssignment.findFirst({
        where: {
          employeeId: input.employeeId,
          isSecondary: false,
          id: { not: current.id },
          startDate: { lt: current.startDate },
        },
        orderBy: { startDate: "desc" },
        select: { id: true, endDate: true, departmentId: true, positionId: true, position: { select: { title: true } } },
      });

      // Delete first: only one current row per person is allowed.
      await tx.employeeAssignment.delete({ where: { id: current.id } });

      const reopen = previous && isDayBefore(previous.endDate, current.startDate) ? previous : null;
      if (reopen) {
        await tx.employeeAssignment.update({
          where: { id: reopen.id },
          data: { isCurrent: true, endDate: null },
        });
        if (reopen.position?.title) {
          await tx.employmentContract.updateMany({
            where: { employeeId: input.employeeId, isCurrent: true },
            data: { jobTitle: reopen.position.title },
          });
        }
      }

      await tx.employee.update({
        where: { id: input.employeeId },
        data: {
          departmentId: reopen?.departmentId ?? null,
          positionId: reopen?.positionId ?? null,
        },
      });

      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "EmployeeAssignment",
        entityId: current.id,
        description: `Removed a position added in error for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}: ${reason}`,
        oldValues: {
          employeeId: current.employeeId,
          departmentId: current.departmentId,
          positionId: current.positionId,
          reportsToPositionId: current.reportsToPositionId,
          assignmentType: current.assignmentType,
          startDate: day(current.startDate),
          isActing: current.isActing,
          referenceNumber: current.referenceNumber,
          reason: current.reason,
          notes: current.notes,
        },
        newValues: {
          reason,
          reopenedAssignmentId: reopen?.id ?? null,
        },
        ...metadata,
      });

      return reopen ? { departmentId: reopen.departmentId, positionId: reopen.positionId } : null;
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONFLICT") {
      return { ok: false, message: "This position record changed. Refresh the page and try again." };
    }
    console.error("Unable to remove assignment:", error);
    return { ok: false, message: "The position could not be removed." };
  }

  await syncAssignedEmployeeAccessRoles(input.employeeId);
  await recheckAfterStructureChange(organizationId);
  revalidatePerson(
    input.employeeId,
    [context.assignment.positionId, back?.positionId],
    [context.assignment.departmentId, back?.departmentId],
  );
  return {
    ok: true,
    message: back
      ? `Removed. ${context.previous?.label ?? "Their previous position"} is current again.`
      : "Removed. They have no position now; assign one when ready.",
  };
}
