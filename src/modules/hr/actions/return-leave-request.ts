"use server";

import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { revalidatePath } from "next/cache";

import {
  LeaveAcknowledgementStatus,
  LeaveApprovalStatus,
  LeaveBalanceTransactionType,
  LeaveRequestStatus,
  NotificationSeverity,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { GOVERNED_MESSAGE, isGovernedLeave } from "@/src/modules/governance/services/leave-entry";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { applyLeaveRelease } from "@/src/modules/hr/lib/leave-balance-math";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  assertLeaveRequestSameOrganization,
  isActorOwnLeaveRequest,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";
import {
  poolCapabilityForStep,
  resolveStepActorAuthority,
  validateOverrideReason,
} from "@/src/modules/hr/lib/workflow-step-authority";
import {
  applyVacationSliceBalanceMovement,
  readPersistedVacationSliceQuantity,
} from "@/src/modules/hr/services/apply-vacation-slice-movement";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import {
  findLeaveDelegatedAuthority,
  getLeaveRequestEngineMode,
  syncLeaveWorkflow,
} from "@/src/modules/workflow/services/leave-workflow-engine";

export type ReturnLeaveFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

const AWAITING = [
  LeaveRequestStatus.SUBMITTED,
  LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
  LeaveRequestStatus.PENDING_APPROVAL,
  LeaveRequestStatus.MANAGER_APPROVED,
] as const;

const RETURN_COMMENT_MIN_LENGTH = 5;

function text(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Return a pending leave request to the employee for correction.
 *
 * Who: the current step's assignee, their delegate (engine-authoritative
 * requests), the HR pool on a pool step, or `leave.manage` as an audited
 * override with a reason. Never the employee themself.
 *
 * Effect (one transaction): request → RETURNED, pending steps → CANCELLED,
 * the reservation (and any vacation slice) is released exactly as on
 * withdrawal, and an audit event is written. The returned request stays as
 * history; the employee submits a corrected copy, linked in the engine.
 */
export async function returnLeaveRequest(
  _previous: ReturnLeaveFormState,
  formData: FormData,
): Promise<ReturnLeaveFormState> {
  const leaveRequestId = text(formData, "leaveRequestId");
  const comment = text(formData, "comment");
  const overrideReason = text(formData, "overrideReason");

  if (!leaveRequestId) {
    return { status: "error", message: "We couldn't find this leave request. It may have been deleted — refresh the page." };
  }
  if (!comment || comment.length < RETURN_COMMENT_MIN_LENGTH) {
    return {
      status: "error",
      message: "Say what needs correcting (at least a few words). The employee sees this comment.",
    };
  }

  let user;
  try {
    user = await assertSession();
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  if (await isGovernedLeave(leaveRequestId)) {
    return { status: "error", message: GOVERNED_MESSAGE };
  }

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    include: {
      leaveType: { select: { name: true } },
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          user: {
            select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
          },
        },
      },
      approvalSteps: {
        where: { status: LeaveApprovalStatus.PENDING },
        orderBy: { stepNumber: "asc" },
      },
      acknowledgements: {
        where: { status: LeaveAcknowledgementStatus.PENDING },
        orderBy: { sequenceNumber: "asc" },
      },
    },
  });

  if (!request) {
    return { status: "error", message: "We couldn't find this leave request. It may have been deleted — refresh the page." };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    resolveActorOrganizationId(user),
  );
  if (!organizationAccess.ok) {
    return { status: "error", message: organizationAccess.message };
  }

  if (!(AWAITING as readonly string[]).includes(request.status)) {
    return { status: "error", message: "Only a request that is still awaiting a decision can be returned." };
  }

  if (isActorOwnLeaveRequest(user.employeeId, request.employeeId)) {
    return { status: "error", message: "You cannot return your own leave request." };
  }

  // The step in front of the request now.
  const ack = request.acknowledgements[0] ?? null;
  const approval = request.approvalSteps[0] ?? null;
  const current =
    request.status === LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT && ack
      ? { sequence: ack.sequenceNumber, assigneeUserId: ack.acknowledgerUserId }
      : approval
        ? { sequence: approval.stepNumber, assigneeUserId: approval.approverUserId }
        : null;

  if (!current) {
    return { status: "error", message: "This request isn't waiting at any step, so it can't be sent back. Refresh the page to see its status." };
  }

  const capabilities = await getUserCapabilities();
  const pipelineSnapshot = parseLeaveCategoryPipelineSnapshot(request.pipelineSnapshot);

  let delegatedFor: { onBehalfOfUserId: string; delegationId: string } | null = null;
  if (
    current.assigneeUserId &&
    current.assigneeUserId !== user.id &&
    (await getLeaveRequestEngineMode(request.id)) === "AUTHORITATIVE"
  ) {
    delegatedFor = await findLeaveDelegatedAuthority({
      organizationId: request.organizationId,
      leaveRequestId: request.id,
      subjectEmployeeId: request.employeeId,
      actorUserId: user.id,
      actorEmployeeId: user.employeeId ?? null,
      assigneeUserIds: [current.assigneeUserId],
    });
  }

  const authority = resolveStepActorAuthority({
    assigneeUserId: current.assigneeUserId,
    actorUserId: delegatedFor?.onBehalfOfUserId ?? user.id,
    actorPermissions: capabilities?.permissions ?? [],
    poolCapabilityCode: poolCapabilityForStep({
      stepNumber: current.sequence,
      pipelineSteps: pipelineSnapshot?.steps ?? null,
    }),
  });

  if (authority === "none") {
    return { status: "error", message: "This request is waiting for someone else to approve it, not you." };
  }
  const isOverride = authority === "override";
  if (isOverride) {
    const reasonError = validateOverrideReason(overrideReason);
    if (reasonError) return { status: "error", message: reasonError };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const quantity = balanceQuantity(request).toString();
  const stepNote = `Returned for correction: ${comment}`;

  try {
    await prisma.$transaction(async (transaction) => {
      await lockAdvisoryXact(transaction, "leave-request", request.id);

      const updated = await transaction.leaveRequest.updateMany({
        where: { id: request.id, status: { in: [...AWAITING] } },
        data: {
          status: LeaveRequestStatus.RETURNED,
          finalDecisionByUserId: user.id,
          finalDecisionComment: comment,
        },
      });
      if (updated.count !== 1) {
        throw new Error("Someone else just decided this leave request. Refresh the page to see the result.");
      }

      await transaction.leaveApprovalStep.updateMany({
        where: { leaveRequestId: request.id, status: LeaveApprovalStatus.PENDING },
        data: { status: LeaveApprovalStatus.CANCELLED, decidedAt: now, decisionComment: stepNote },
      });
      await transaction.leaveRequestAcknowledgement.updateMany({
        where: { leaveRequestId: request.id, status: LeaveAcknowledgementStatus.PENDING },
        data: { status: LeaveAcknowledgementStatus.CANCELLED, comment: stepNote },
      });

      if (request.leaveBalanceId) {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: { id: request.leaveBalanceId },
          select: { id: true, reserved: true, taken: true, availableBalance: true },
        });
        if (!balance) throw new Error("We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.");

        const next = applyLeaveRelease(
          {
            reserved: balance.reserved.toString(),
            taken: balance.taken.toString(),
            availableBalance: balance.availableBalance.toString(),
          },
          quantity,
        );
        const result = await transaction.employeeLeaveBalance.updateMany({
          where: {
            id: balance.id,
            reserved: balance.reserved,
            taken: balance.taken,
            availableBalance: balance.availableBalance,
          },
          data: {
            reserved: new Prisma.Decimal(next.reserved),
            taken: new Prisma.Decimal(next.taken),
            availableBalance: new Prisma.Decimal(next.availableBalance),
            lastCalculatedAt: now,
          },
        });
        if (result.count !== 1) {
          throw new Error("Someone else changed this leave balance at the same time. Refresh the page and try again.");
        }
        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: request.employeeId,
            contractId: request.contractId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.REQUEST_RELEASED,
            quantity: balanceQuantity(request),
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: now,
            referenceType: "LeaveRequest",
            referenceId: request.id,
            description: `Released reserved leave for request${leaveRequestAuditSuffix(request.requestNumber)} returned for correction.`,
            createdByUserId: user.id,
          },
        });
      }

      await applyVacationSliceBalanceMovement({
        transaction,
        movement: "release",
        vacationSliceQuantity: readPersistedVacationSliceQuantity(
          request as { vacationSliceQuantity?: Prisma.Decimal | null },
        ),
        employeeId: request.employeeId,
        contractId: request.contractId,
        organizationId: request.organizationId,
        leaveRequestId: request.id,
        requestNumber: request.requestNumber,
        actorUserId: user.id,
        effectiveDate: now,
        description: `Released vacation slice for personal leave request${leaveRequestAuditSuffix(request.requestNumber)} returned for correction.`,
      });

      if (isOverride) {
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "OVERRIDE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Overrode step ${current.sequence} of leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber} (return for correction).`,
            oldValues: { stepNumber: current.sequence, assignedUserId: current.assigneeUserId },
            newValues: { decision: "RETURN", overrideReason, decidedByUserId: user.id },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          organizationId: request.organizationId,
          moduleKey: "hr",
          action: "RETURN",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `Returned leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber} for correction.`,
          oldValues: { status: request.status },
          newValues: {
            status: LeaveRequestStatus.RETURNED,
            comment,
            stepNumber: current.sequence,
            override: isOverride,
            pool: authority === "pool",
            ...(delegatedFor
              ? { delegatedFromUserId: delegatedFor.onBehalfOfUserId, delegationId: delegatedFor.delegationId }
              : {}),
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("Unable to return leave request:", error);
    return {
      status: "error",
      message: error instanceof Error ? error.message : "The leave request could not be returned.",
    };
  }

  await syncLeaveWorkflow(request.id, {
    eventType: "RETURNED",
    sequence: current.sequence,
    actorUserId: user.id,
    comment,
    isOverride,
    overrideReason: isOverride ? overrideReason : null,
    onBehalfOfUserId: delegatedFor?.onBehalfOfUserId ?? null,
    delegationId: delegatedFor?.delegationId ?? null,
  });

  const employeeUser = request.employee.user;
  if (employeeUser?.isActive) {
    try {
      await createSystemNotification({
        title: "Leave request returned for correction",
        message: `Your ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}) was returned for correction: ${comment}`,
        severity: NotificationSeverity.WARNING,
        moduleKey: "hr",
        actionUrl: `/people/leave/${request.id}`,
        relatedType: "LeaveRequest",
        relatedId: request.id,
        recipients: [
          {
            userId: employeeUser.id,
            email: employeeUser.email,
            name: `${employeeUser.firstName} ${employeeUser.lastName}`,
            sendEmail: Boolean(employeeUser.email),
          },
        ],
        email: {
          subject: `Returned for correction · ${request.requestNumber ?? "Leave request"}`,
          actionLabel: "Correct and resubmit",
        },
      });
    } catch (notificationError) {
      console.error("Leave returned but employee notification failed:", notificationError);
    }
  }

  revalidatePath("/people/leave");
  revalidatePath("/people/leave/approvals");
  revalidatePath(`/people/leave/${request.id}`);
  revalidatePath("/people/leave/balances");
  revalidatePath("/me/leave");
  revalidatePath("/notifications");

  return { status: "success", message: "Returned to the employee for correction. Their reserved days were released." };
}
