import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { isDefaultAdministratorUser } from "@/src/modules/admin/lib/protected-administrator";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";
import {
  decidePersonDelete,
  OPEN_PAY_RUN_STATUSES,
  PENDING_LEAVE_STATUSES,
  POSTED_PAY_RUN_STATUSES,
  UNFINISHED_CONTRACT_STATUSES,
  type PersonDeleteDecision,
} from "@/src/modules/hr/lib/person-delete-rules";

export type PersonDeleteActor = {
  userId: string;
  employeeId: string | null;
  canManagePeople: boolean;
};

export type PersonDeleteCheck = {
  employee: {
    id: string;
    employeeNumber: string;
    displayName: string;
    workforceCategory: string;
  };
  decision: PersonDeleteDecision;
} | null;

/** Whether this person can be deleted by this actor, and why not. */
export async function checkPersonDelete(
  employeeId: string,
  organizationId: string,
  actor: PersonDeleteActor,
): Promise<PersonDeleteCheck> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
      deletedAt: true,
      user: { select: { id: true, email: true } },
    },
  });
  if (!employee) return null;

  const [deletionAllowed, postedPayslipCount, openPayslips, openLines] = await Promise.all([
    isRecordDeletionAllowed(organizationId),
    prisma.payslip.count({
      where: { employeeId, payRun: { status: { in: [...POSTED_PAY_RUN_STATUSES] } } },
    }),
    prisma.payslip.count({
      where: { employeeId, payRun: { status: { in: [...OPEN_PAY_RUN_STATUSES] } } },
    }),
    prisma.payrollLineItem.count({
      where: { employeeId, payRun: { status: { in: [...OPEN_PAY_RUN_STATUSES] } } },
    }),
  ]);

  const decision = decidePersonDelete({
    deletionAllowed,
    canManagePeople: actor.canManagePeople,
    alreadyDeleted: employee.deletedAt !== null,
    postedPayslipCount,
    openPayRunCount: openPayslips + openLines,
    isSelf:
      actor.employeeId === employee.id || (employee.user?.id ?? null) === actor.userId,
    isProtectedAdministrator: employee.user ? isDefaultAdministratorUser(employee.user) : false,
  });

  return {
    employee: {
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      displayName: `${employee.firstName} ${employee.lastName}`.trim(),
      workforceCategory: employee.workforceCategory,
    },
    decision,
  };
}

export type DeletePersonResult =
  | { ok: true; employeeNumber: string; displayName: string; workforceCategory: string }
  | { ok: false; message: string };

/**
 * Soft-delete a person added in error. In one transaction, re-checked inside
 * it so a payslip posted meanwhile still stops it:
 * - the audit entry first (what was there, and the reason);
 * - the person is marked deleted (and archived, which every list already
 *   skips); their number stays taken, so it is never given out again;
 * - their sign-in is disabled and every session ended;
 * - leave requests still waiting for a decision, their approval steps and
 *   acknowledgements, and open workflow tasks are cancelled;
 * - contracts not yet ended are cancelled, with pending approval steps;
 * - open onboarding / offboarding cases and pending change requests are
 *   closed.
 * Nothing is hard-deleted. Leave balances, documents and history stay on
 * the hidden record for the audit trail.
 */
export async function deletePerson(input: {
  employeeId: string;
  organizationId: string;
  actor: PersonDeleteActor;
  reason: string;
  metadata?: AuditRequestMetadata;
}): Promise<DeletePersonResult> {
  const check = await checkPersonDelete(input.employeeId, input.organizationId, input.actor);
  if (!check) return { ok: false, message: "We couldn't find this person. Their record may have been deleted — refresh the page." };
  if (!check.decision.ok) return { ok: false, message: check.decision.message };

  const now = new Date();
  const note = `Person deleted (added in error): ${input.reason}`;
  const { employee } = check;

  try {
    await prisma.$transaction(async (tx) => {
      // Re-check pay history inside the transaction.
      const payHistory = await tx.payslip.count({
        where: {
          employeeId: employee.id,
          payRun: { status: { in: [...POSTED_PAY_RUN_STATUSES, ...OPEN_PAY_RUN_STATUSES] } },
        },
      });
      const openLines = await tx.payrollLineItem.count({
        where: { employeeId: employee.id, payRun: { status: { in: [...OPEN_PAY_RUN_STATUSES] } } },
      });
      if (payHistory + openLines > 0) {
        throw new PersonDeleteConflict(
          "This person was just added to a pay run, so they can't be deleted. Reload and check.",
        );
      }

      const user = await tx.user.findUnique({
        where: { employeeId: employee.id },
        select: { id: true, status: true, isActive: true },
      });

      await recordAuditEvent(tx, {
        userId: input.actor.userId,
        organizationId: input.organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "Employee",
        entityId: employee.id,
        description: `Deleted ${employee.displayName} (${employee.employeeNumber}), added in error: ${input.reason}`,
        oldValues: {
          employeeNumber: employee.employeeNumber,
          deletedAt: null,
          ...(user ? { signIn: { status: user.status, isActive: user.isActive } } : {}),
        },
        newValues: {
          deletedAt: now.toISOString(),
          deleteReason: input.reason,
          ...(user ? { signIn: { status: "DISABLED", isActive: false } } : {}),
        },
        ...input.metadata,
      });

      const marked = await tx.employee.updateMany({
        where: { id: employee.id, organizationId: input.organizationId, deletedAt: null },
        data: {
          deletedAt: now,
          deletedByUserId: input.actor.userId,
          deleteReason: input.reason,
          isArchived: true,
        },
      });
      if (marked.count !== 1) {
        throw new PersonDeleteConflict("This person has already been deleted.");
      }

      if (user) {
        await tx.user.update({
          where: { id: user.id },
          data: { isActive: false, status: "DISABLED" },
        });
        await revokeAllUserSessions(user.id, "account_status_changed", { db: tx });
      }

      const pendingLeave = await tx.leaveRequest.findMany({
        where: { employeeId: employee.id, status: { in: [...PENDING_LEAVE_STATUSES] } },
        select: { id: true },
      });
      const leaveIds = pendingLeave.map((row) => row.id);
      if (leaveIds.length > 0) {
        await tx.leaveRequest.updateMany({
          where: { id: { in: leaveIds } },
          data: { status: "CANCELLED", cancelledAt: now, finalDecisionComment: note },
        });
        await tx.leaveApprovalStep.updateMany({
          where: { leaveRequestId: { in: leaveIds }, status: "PENDING" },
          data: { status: "CANCELLED", decidedAt: now, decisionComment: note },
        });
        await tx.leaveRequestAcknowledgement.updateMany({
          where: { leaveRequestId: { in: leaveIds }, status: "PENDING" },
          data: { status: "CANCELLED", comment: note },
        });
      }

      const openInstances = await tx.workflowInstance.findMany({
        where: { subjectEmployeeId: employee.id, status: { in: ["ACTIVE", "HELD"] } },
        select: { id: true },
      });
      if (openInstances.length > 0) {
        const instanceIds = openInstances.map((row) => row.id);
        await tx.workflowTask.updateMany({
          where: { instanceId: { in: instanceIds }, status: { in: ["WAITING", "PENDING", "HELD"] } },
          data: { status: "CANCELLED" },
        });
        await tx.workflowInstance.updateMany({
          where: { id: { in: instanceIds } },
          data: { status: "CANCELLED", completedAt: now },
        });
      }

      const openContracts = await tx.employmentContract.findMany({
        where: { employeeId: employee.id, status: { in: [...UNFINISHED_CONTRACT_STATUSES] } },
        select: { id: true },
      });
      if (openContracts.length > 0) {
        const contractIds = openContracts.map((row) => row.id);
        await tx.employmentContractApprovalStep.updateMany({
          where: { contractId: { in: contractIds }, status: "PENDING" },
          data: { status: "CANCELLED", decidedAt: now, decisionComment: note },
        });
        await tx.employmentContract.updateMany({
          where: { id: { in: contractIds } },
          data: { status: "CANCELLED" },
        });
      }

      await tx.employeeOnboardingCase.updateMany({
        where: { employeeId: employee.id, status: { in: ["OPEN", "READY"] } },
        data: { status: "CANCELLED" },
      });
      await tx.employeeOffboardingCase.updateMany({
        where: { employeeId: employee.id, status: { in: ["OPEN", "CLEARED"] } },
        data: { status: "CANCELLED" },
      });
      await tx.employeeChangeRequest.updateMany({
        where: { employeeId: employee.id, status: "PENDING" },
        data: { status: "WITHDRAWN" },
      });
    });
  } catch (error) {
    if (error instanceof PersonDeleteConflict) return { ok: false, message: error.message };
    throw error;
  }

  return {
    ok: true,
    employeeNumber: employee.employeeNumber,
    displayName: employee.displayName,
    workforceCategory: employee.workforceCategory,
  };
}

class PersonDeleteConflict extends Error {}
