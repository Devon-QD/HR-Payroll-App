"use server";

import { revalidatePath } from "next/cache";

import { recheckAfterStructureChange } from "@/src/modules/governance/services/upkeep";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { updateAssignmentReporting } from "@/src/modules/hr/actions/update-assignment-reporting";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";

/**
 * One person's approval path, saved from the Organization page: who they
 * report to (their approver) and their backup while the approver is away.
 * Optionally gives the same backup to everyone with the same approver.
 */

export type ApprovalPathFormState = { status: "idle" | "error" | "success"; message: string };

function text(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/** Replace a person's active backup (null = remove). Returns true if changed. */
async function setBackup(input: {
  organizationId: string;
  employeeId: string;
  backupUserId: string | null;
  actorUserId: string;
}): Promise<boolean> {
  const existing = await prisma.workflowBackupApprover.findMany({
    where: { organizationId: input.organizationId, subjectEmployeeId: input.employeeId, revokedAt: null },
    select: { id: true, backupUserId: true },
  });
  if (input.backupUserId && existing.length === 1 && existing[0]!.backupUserId === input.backupUserId) return false;
  if (!input.backupUserId && existing.length === 0) return false;
  await prisma.$transaction(async (tx) => {
    if (existing.length) {
      await tx.workflowBackupApprover.updateMany({
        where: { id: { in: existing.map((row) => row.id) } },
        data: { revokedAt: new Date(), revokedByUserId: input.actorUserId },
      });
    }
    if (input.backupUserId) {
      await tx.workflowBackupApprover.create({
        data: {
          organizationId: input.organizationId,
          subjectEmployeeId: input.employeeId,
          backupUserId: input.backupUserId,
          workflowKey: "leave",
          createdByUserId: input.actorUserId,
        },
      });
    }
  });
  return true;
}

export async function saveApprovalPath(
  _previous: ApprovalPathFormState,
  formData: FormData,
): Promise<ApprovalPathFormState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();
  const organizationId = user.organizationId;

  const assignmentId = text(formData, "assignmentId");
  const backupUserId = text(formData, "backupUserId");
  const applyToTeam = formData.get("applyToTeam") === "on";

  const assignment = assignmentId
    ? await prisma.employeeAssignment.findFirst({
        where: { id: assignmentId, isCurrent: true, employee: { organizationId, ...staffOnlyEmployeeWhere() } },
        select: {
          employeeId: true,
          reportsToPositionId: true,
          position: { select: { id: true, reportsToPositionId: true } },
          employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } },
        },
      })
    : null;
  if (!assignment?.position) return { status: "error", message: "This person's position was not found. Refresh and try again." };

  // 1. Who they report to (only when it was changed in the window).
  if (formData.has("reportsToPositionId")) {
    const reporting = new FormData();
    reporting.set("assignmentId", assignmentId!);
    reporting.set("reportsToPositionId", text(formData, "reportsToPositionId") ?? "");
    const result = await updateAssignmentReporting({ status: "idle", message: "" }, reporting);
    if (result.status === "error") return { status: "error", message: result.message };
  }

  // 2. Their backup.
  if (backupUserId) {
    const backup = await prisma.user.findFirst({
      where: { id: backupUserId, organizationId, isActive: true },
      select: { id: true, firstName: true, employee: { select: { workforceCategory: true } } },
    });
    if (!backup || isBoardWorkforce(backup.employee?.workforceCategory)) {
      return { status: "error", message: "The backup must be an active user who is not a Board member." };
    }
    if (backup.id === assignment.employee.user?.id) {
      return { status: "error", message: "Someone cannot be their own backup approver." };
    }
  }
  const employeeName = `${assignment.employee.firstName} ${assignment.employee.lastName}`;
  const changed = await setBackup({ organizationId, employeeId: assignment.employeeId, backupUserId, actorUserId: user.id });

  // 3. The same backup for everyone with the same approver (same line).
  let teamCount = 0;
  if (applyToTeam && backupUserId) {
    const refreshed = await prisma.employeeAssignment.findFirst({
      where: { id: assignmentId!, isCurrent: true },
      select: { reportsToPositionId: true, position: { select: { reportsToPositionId: true } } },
    });
    const line = refreshed?.reportsToPositionId ?? refreshed?.position?.reportsToPositionId ?? null;
    if (line) {
      const team = await prisma.employeeAssignment.findMany({
        where: {
          isCurrent: true,
          employeeId: { not: assignment.employeeId },
          employee: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
          OR: [
            { reportsToPositionId: line },
            { reportsToPositionId: null, position: { reportsToPositionId: line } },
          ],
        },
        select: { employeeId: true, employee: { select: { user: { select: { id: true } } } } },
      });
      for (const member of team) {
        if (member.employee.user?.id === backupUserId) continue;
        if (await setBackup({ organizationId, employeeId: member.employeeId, backupUserId, actorUserId: user.id })) {
          teamCount += 1;
        }
      }
    }
  }

  if (changed || teamCount) {
    const metadata = await getAuditRequestMetadata(formData);
    await prisma.auditEvent.create({
      data: {
        userId: user.id,
        organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "WorkflowBackupApprover",
        entityId: assignment.employeeId,
        description: backupUserId
          ? `Backup approver for ${employeeName} set${teamCount ? `, and for ${teamCount} others with the same approver` : ""}.`
          : `Backup approver for ${employeeName} removed.`,
        newValues: { backupUserId, applyToTeam, teamCount },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  }

  await recheckAfterStructureChange(organizationId);
  revalidatePath("/people/structure");
  revalidatePath(`/people/employees/${assignment.employeeId}`);
  revalidatePath("/settings/approvals", "layout");
  return {
    status: "success",
    message: teamCount
      ? `Reporting line and cover saved for ${assignment.employee.firstName} and ${teamCount} ${teamCount === 1 ? "other" : "others"}.`
      : `Reporting line and cover saved for ${assignment.employee.firstName}.`,
  };
}
