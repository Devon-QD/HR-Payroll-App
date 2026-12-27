"use server";

import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { leaveDocumentHold } from "@/src/modules/hr/services/leave-document-hold";
import { revalidatePath } from "next/cache";

import {
  LeaveApprovalStatus,
  LeaveBalanceTransactionType,
  LeaveRequestStatus,
  NotificationSeverity,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { afterLeaveChange, GOVERNED_MESSAGE, isGovernedLeave } from "@/src/modules/governance/services/leave-entry";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { captureLeaveStaffingSnapshot } from "@/src/modules/hr/data/capture-leave-staffing-snapshot";
import { getLeaveWorkflowSettings } from "@/src/modules/hr/data/get-leave-workflow-settings";
import { resolveLeaveCategoryPipelineStepAssignee } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import { resolveFinalApproverByPosition } from "@/src/modules/hr/data/resolve-leave-reporting-line";
import {
  applyLeaveApprove,
  applyLeaveRelease,
} from "@/src/modules/hr/lib/leave-balance-math";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import {
  resolveCategoryApproveDecisionOutcome,
  type LeaveCategoryPipelineDecisionOutcome,
} from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import {
  isLeaveAwaitingApprovalDecision,
  resolveLeaveDecisionOutcome,
  type LeaveDecisionOutcome,
} from "@/src/modules/hr/lib/leave-decision-outcome";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  assertLeaveRequestSameOrganization,
  isActorOwnLeaveRequest,
  OWN_LEAVE_APPROVE_DENIED_MESSAGE,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";
import { canFinalApproverAct } from "@/src/modules/hr/lib/leave-reporting-line";
import {
  poolCapabilityForStep,
  resolveStepActorAuthority,
  validateOverrideReason,
  type StepActorAuthority,
} from "@/src/modules/hr/lib/workflow-step-authority";
import {
  applyVacationSliceBalanceMovement,
  readPersistedVacationSliceQuantity,
} from "@/src/modules/hr/services/apply-vacation-slice-movement";
import {
  notifyLeavePipelineTerminalOutcome,
  notifyLeaveStepAssignees,
} from "@/src/modules/hr/services/notify-leave-pipeline-events";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import {
  findLeaveDelegatedAuthority,
  getLeaveRequestEngineMode,
  resolveLeaveEngineStepAssignee,
  syncLeaveWorkflow,
} from "@/src/modules/workflow/services/leave-workflow-engine";

export type LeaveDecisionFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

/**
 * Decision semantics:
 * - Assigned pending approver may decide their step.
 * - Unassigned (capability-pool) steps may be decided by holders of the pool
 *   capability (HR confirmation via `leave.manage`).
 * - Deciding someone else's step is an explicit override: `leave.manage`
 *   plus a mandatory `overrideReason`, recorded as its own OVERRIDE
 *   AuditEvent. There is no silent admin / HR bypass.
 * - `leave.approve` alone may NOT override others' steps.
 * - Behaviour depends on org leave.workflow settings (manager→HR,
 *   direct manager, ack-then-final, etc.).
 */
export async function decideLeaveRequest(
  _previousState: LeaveDecisionFormState,
  formData: FormData,
): Promise<LeaveDecisionFormState> {
  const leaveRequestId = textValue(formData, "leaveRequestId");
  const decision = textValue(formData, "decision");
  const decisionComment = nullableText(formData, "decisionComment");
  const overrideReason = nullableText(formData, "overrideReason");

  if (!leaveRequestId) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  if (decision !== "APPROVE" && decision !== "REJECT") {
    return {
      status: "error",
      message: "Choose approve or reject.",
    };
  }

  if (decision === "REJECT" && !decisionComment) {
    return {
      status: "error",
      message: "A comment is required when rejecting leave.",
    };
  }

  let user;

  try {
    user = await assertSession();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  if (await isGovernedLeave(leaveRequestId)) {
    return { status: "error", message: GOVERNED_MESSAGE };
  }

  const request = await prisma.leaveRequest.findUnique({
    where: {
      id: leaveRequestId,
    },
    include: {
      leaveType: {
        select: {
          name: true,
          code: true,
          category: true,
        },
      },
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
      approvalSteps: {
        where: {
          status: LeaveApprovalStatus.PENDING,
        },
        orderBy: {
          stepNumber: "asc",
        },
      },
      acknowledgements: {
        select: {
          status: true,
        },
      },
    },
  });

  if (!request) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    resolveActorOrganizationId(user),
  );

  if (!organizationAccess.ok) {
    return {
      status: "error",
      message: organizationAccess.message,
    };
  }

  if (!isLeaveAwaitingApprovalDecision(request.status)) {
    return {
      status: "error",
      message:
        request.status === LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT
          ? "This leave request is still awaiting acknowledgements."
          : "This leave request has already been decided. Refresh the page to see the result.",
    };
  }

  if (
    decision === "APPROVE" &&
    isActorOwnLeaveRequest(user.employeeId, request.employeeId)
  ) {
    return {
      status: "error",
      message: OWN_LEAVE_APPROVE_DENIED_MESSAGE,
    };
  }

  let assignedStep =
    request.approvalSteps.find((step) => step.approverUserId === user.id) ??
    null;

  // Engine-authoritative requests: a dated delegate (or an alternate while
  // the approver is away) acts on the approver's step as if assigned.
  const engineMode = await getLeaveRequestEngineMode(request.id);
  let delegatedFor: { onBehalfOfUserId: string; delegationId: string } | null =
    null;
  if (!assignedStep && engineMode === "AUTHORITATIVE") {
    delegatedFor = await findLeaveDelegatedAuthority({
      organizationId: request.organizationId,
      leaveRequestId: request.id,
      subjectEmployeeId: request.employeeId,
      actorUserId: user.id,
      actorEmployeeId: user.employeeId ?? null,
      assigneeUserIds: request.approvalSteps.map((step) => step.approverUserId),
    });
    if (delegatedFor) {
      assignedStep =
        request.approvalSteps.find(
          (step) => step.approverUserId === delegatedFor!.onBehalfOfUserId,
        ) ?? null;
    }
  }

  const capabilities = await getUserCapabilities();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;
  const workflow = await getLeaveWorkflowSettings(request.organizationId);
  const pipelineSnapshot = parseLeaveCategoryPipelineSnapshot(
    request.pipelineSnapshot,
  );

  if (pipelineSnapshot?.kind === "ACKNOWLEDGE") {
    return {
      status: "error",
      message:
        "This leave request uses an acknowledgement pipeline and cannot be approved or rejected. Use acknowledge instead.",
    };
  }

  if (
    !pipelineSnapshot &&
    workflow.mode === "REPORTING_LINE_ACK_THEN_FINAL" &&
    !canFinalApproverAct({
      requireAllAcksBeforeFinal: workflow.requireAllAcksBeforeFinal,
      acknowledgements: request.acknowledgements,
    })
  ) {
    return {
      status: "error",
      message:
        "Final approval is blocked until all reporting-line acknowledgements are complete.",
    };
  }

  // Assigned approver first; otherwise the first pending step if the actor
  // is in its capability pool, or holds the override capability (audited,
  // reason required). leave.approve alone cannot override.
  let stepToDecide = assignedStep;
  let authority: StepActorAuthority = assignedStep ? "assigned" : "none";

  if (!stepToDecide) {
    const candidate = request.approvalSteps[0] ?? null;

    if (candidate) {
      authority = resolveStepActorAuthority({
        assigneeUserId: candidate.approverUserId,
        actorUserId: user.id,
        actorPermissions: capabilities?.permissions ?? [],
        poolCapabilityCode: poolCapabilityForStep({
          stepNumber: candidate.stepNumber,
          pipelineSteps: pipelineSnapshot?.steps ?? null,
        }),
      });
      stepToDecide = authority === "none" ? null : candidate;
    }
  }

  if (!stepToDecide) {
    return {
      status: "error",
      message: "This request is waiting for someone else to approve it, not you.",
    };
  }

  const isOverride = authority === "override";

  if (isOverride) {
    const reasonError = validateOverrideReason(overrideReason);

    if (reasonError) {
      return { status: "error", message: reasonError };
    }
  }

  const overrideAudit = {
    override: isOverride,
    pool: authority === "pool",
    ...(isOverride ? { overrideReason } : {}),
    ...(delegatedFor
      ? {
          delegatedFromUserId: delegatedFor.onBehalfOfUserId,
          delegationId: delegatedFor.delegationId,
        }
      : {}),
  };

  const outcome: LeaveDecisionOutcome | LeaveCategoryPipelineDecisionOutcome =
    pipelineSnapshot?.kind === "APPROVE"
      ? resolveCategoryApproveDecisionOutcome({
          decision,
          stepNumber: stepToDecide.stepNumber,
          steps: pipelineSnapshot.steps,
          canManageLeave,
        })
      : resolveLeaveDecisionOutcome({
          decision,
          stepNumber: stepToDecide.stepNumber,
          canManageLeave,
          mode: workflow.mode,
        });

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const quantity = request.requestedQuantity.toString();
  // Extended sick days take nothing from the balance.
  const balanceDays = balanceQuantity(request).toString();
  const staffingSnapshot = await captureLeaveStaffingSnapshot({
    employeeId: request.employeeId,
    organizationId: request.organizationId,
    startDate: request.startDate,
    endDate: request.endDate,
    excludeRequestId: request.id,
  });
  const awaitingStatuses = [
    LeaveRequestStatus.SUBMITTED,
    LeaveRequestStatus.PENDING_APPROVAL,
    LeaveRequestStatus.MANAGER_APPROVED,
  ] as const;

  type AdvanceNextPayload = {
    nextStepNumber: number;
    nextApproverUserId: string | null;
    nextApproverPositionId: string | null;
    nextCapabilityCode: string | null;
    nextUserEmail: string | null;
    nextUserName: string | null;
  };

  try {
    const advanceNext = await prisma.$transaction(async (transaction) => {
      const stepResult = await transaction.leaveApprovalStep.updateMany({
        where: {
          id: stepToDecide.id,
          status: LeaveApprovalStatus.PENDING,
        },
        data: {
          status:
            decision === "APPROVE"
              ? LeaveApprovalStatus.APPROVED
              : LeaveApprovalStatus.REJECTED,
          decidedAt: now,
          decisionComment,
          ...(staffingSnapshot ? { staffingSnapshot } : {}),
          ...(assignedStep
            ? {}
            : {
                approverUserId: user.id,
              }),
        },
      });

      if (stepResult.count !== 1) {
        throw new Error(
          "This leave request was already decided by another approver.",
        );
      }

      if (isOverride) {
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "OVERRIDE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Overrode approval step ${stepToDecide.stepNumber} of leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber} (${decision === "APPROVE" ? "approve" : "reject"}).`,
            oldValues: {
              stepNumber: stepToDecide.stepNumber,
              assignedApproverUserId: stepToDecide.approverUserId,
            },
            newValues: {
              decision,
              overrideReason,
              decidedByUserId: user.id,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });
      }

      if (outcome.kind === "advance_to_next") {
        const resolved =
          engineMode === "AUTHORITATIVE"
            ? await resolveLeaveEngineStepAssignee({
                organizationId: request.organizationId,
                employeeId: request.employeeId,
                step: outcome.nextStep,
                pipelineKind: "APPROVE",
                sequenceNumber: outcome.nextStepNumber,
              })
            : await resolveLeaveCategoryPipelineStepAssignee({
                employeeId: request.employeeId,
                organizationId: request.organizationId,
                step: outcome.nextStep,
                sequenceNumber: outcome.nextStepNumber,
                subjectLabel: `${request.employee.firstName} ${request.employee.lastName}`,
              });

        if (!resolved.ok) {
          throw new Error(resolved.message);
        }

        const requestResult = await transaction.leaveRequest.updateMany({
          where: {
            id: request.id,
            status: {
              in: [...awaitingStatuses],
            },
          },
          data: {
            status: LeaveRequestStatus.PENDING_APPROVAL,
            finalDecisionByUserId: null,
            finalDecisionComment: decisionComment,
          },
        });

        if (requestResult.count !== 1) {
          throw new Error(
            "This leave request has already been decided. Refresh the page to see the result.",
          );
        }

        await transaction.leaveApprovalStep.create({
          data: {
            leaveRequestId: request.id,
            stepNumber: outcome.nextStepNumber,
            approverUserId: resolved.assignee.userId,
            approverPositionId: resolved.assignee.positionId,
            status: LeaveApprovalStatus.PENDING,
          },
        });

        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "APPROVE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Approved leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber}; awaiting next pipeline step.`,
            newValues: {
              decision,
              decisionComment,
              status: LeaveRequestStatus.PENDING_APPROVAL,
              nextStepNumber: outcome.nextStepNumber,
              ...overrideAudit,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return {
          nextStepNumber: outcome.nextStepNumber,
          nextApproverUserId: resolved.assignee.userId,
          nextApproverPositionId: resolved.assignee.positionId,
          nextCapabilityCode: resolved.assignee.capabilityCode,
          nextUserEmail: resolved.assignee.userEmail,
          nextUserName: resolved.assignee.userName,
        } satisfies AdvanceNextPayload;
      }

      if (outcome.kind === "advance_to_hr") {
        const requestResult = await transaction.leaveRequest.updateMany({
          where: {
            id: request.id,
            status: {
              in: [...awaitingStatuses],
            },
          },
          data: {
            status: LeaveRequestStatus.MANAGER_APPROVED,
            finalDecisionByUserId: null,
            finalDecisionComment: decisionComment,
          },
        });

        if (requestResult.count !== 1) {
          throw new Error(
            "This leave request has already been decided. Refresh the page to see the result.",
          );
        }

        await transaction.leaveApprovalStep.create({
          data: {
            leaveRequestId: request.id,
            stepNumber: stepToDecide.stepNumber + 1,
            approverUserId: null,
            approverPositionId: null,
            status: LeaveApprovalStatus.PENDING,
          },
        });

        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "APPROVE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Manager approved leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber}; awaiting HR confirmation.`,
            newValues: {
              decision,
              decisionComment,
              status: LeaveRequestStatus.MANAGER_APPROVED,
              ...overrideAudit,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return null;
      }

      if (outcome.kind === "advance_to_final") {
        if (!workflow.finalApproverPositionId) {
          throw new Error(
            "Final approver position is not configured for this leave workflow.",
          );
        }

        const finalApprover = await resolveFinalApproverByPosition(
          workflow.finalApproverPositionId,
        );

        if (!finalApprover?.userId) {
          throw new Error(
            "The final approver could not be resolved for the next approval step.",
          );
        }

        const requestResult = await transaction.leaveRequest.updateMany({
          where: {
            id: request.id,
            status: {
              in: [...awaitingStatuses],
            },
          },
          data: {
            status: LeaveRequestStatus.PENDING_APPROVAL,
            finalDecisionByUserId: null,
            finalDecisionComment: decisionComment,
          },
        });

        if (requestResult.count !== 1) {
          throw new Error(
            "This leave request has already been decided. Refresh the page to see the result.",
          );
        }

        await transaction.leaveApprovalStep.create({
          data: {
            leaveRequestId: request.id,
            stepNumber: stepToDecide.stepNumber + 1,
            approverUserId: finalApprover.userId,
            approverPositionId: finalApprover.positionId,
            status: LeaveApprovalStatus.PENDING,
          },
        });

        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "APPROVE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Manager approved leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber}; awaiting final approval.`,
            newValues: {
              decision,
              decisionComment,
              status: LeaveRequestStatus.PENDING_APPROVAL,
              finalApproverUserId: finalApprover.userId,
              ...overrideAudit,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return null;
      }

      const finalizedStatus =
        outcome.requestStatus === "APPROVED"
          ? LeaveRequestStatus.APPROVED
          : LeaveRequestStatus.REJECTED;
      const approved = outcome.requestStatus === "APPROVED";
      if (approved) {
        const held = await leaveDocumentHold(transaction, request.id);
        if (held) throw new Error(held);
      }

      const requestResult = await transaction.leaveRequest.updateMany({
        where: {
          id: request.id,
          status: {
            in: [...awaitingStatuses],
          },
        },
        data: {
          status: finalizedStatus,
          approvedAt: approved ? now : null,
          rejectedAt: approved ? null : now,
          finalDecisionByUserId: user.id,
          finalDecisionComment: decisionComment,
        },
      });

      if (requestResult.count !== 1) {
        throw new Error("This leave request has already been decided. Refresh the page to see the result.");
      }

      if (request.leaveBalanceId) {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: {
            id: request.leaveBalanceId,
          },
          select: {
            id: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        });

        if (!balance) {
          throw new Error(
            "We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.",
          );
        }

        const snapshot = {
          reserved: balance.reserved.toString(),
          taken: balance.taken.toString(),
          availableBalance: balance.availableBalance.toString(),
        };

        const next =
          outcome.applyBalance === "approve"
            ? applyLeaveApprove(snapshot, balanceDays)
            : applyLeaveRelease(snapshot, balanceDays);

        const balanceResult = await transaction.employeeLeaveBalance.updateMany(
          {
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
          },
        );

        if (balanceResult.count !== 1) {
          throw new Error(
            "Someone else changed this leave balance at the same time. Refresh the page and try again.",
          );
        }

        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: request.employeeId,
            contractId: request.contractId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType:
              outcome.applyBalance === "approve"
                ? LeaveBalanceTransactionType.LEAVE_TAKEN
                : LeaveBalanceTransactionType.REQUEST_RELEASED,
            quantity: balanceQuantity(request),
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: approved ? request.startDate : now,
            referenceType: "LeaveRequest",
            referenceId: request.id,
            description: approved
              ? `Leave taken for approved request${leaveRequestAuditSuffix(request.requestNumber)}.`
              : `Released reserved leave for rejected request${leaveRequestAuditSuffix(request.requestNumber)}.`,
            createdByUserId: user.id,
          },
        });
      }

      // Persisted vacationSliceQuantity — do not re-read contract year rows.
      const vacationSliceQuantity = readPersistedVacationSliceQuantity(
        request as { vacationSliceQuantity?: Prisma.Decimal | null },
      );
      await applyVacationSliceBalanceMovement({
        transaction,
        movement: outcome.applyBalance === "approve" ? "approve" : "release",
        vacationSliceQuantity,
        employeeId: request.employeeId,
        contractId: request.contractId,
        organizationId: request.organizationId,
        leaveRequestId: request.id,
        requestNumber: request.requestNumber,
        actorUserId: user.id,
        effectiveDate: approved ? request.startDate : now,
        description: approved
          ? `Vacation slice taken for approved personal leave request${leaveRequestAuditSuffix(request.requestNumber)}.`
          : `Released vacation slice for rejected personal leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
      });

      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          organizationId: request.organizationId,
          moduleKey: "hr",
          action: approved ? "APPROVE" : "REJECT",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `${approved ? "Approved" : "Rejected"} leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber}.`,
          newValues: {
            decision,
            decisionComment,
            status: finalizedStatus,
            ...overrideAudit,
            hrConfirmation: stepToDecide.stepNumber > 1,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return null;
    });

    // Mirror onto the engine (history, timeline, shadow comparison).
    await syncLeaveWorkflow(request.id, {
      eventType: decision === "APPROVE" ? "APPROVED" : "REJECTED",
      sequence: stepToDecide.stepNumber,
      actorUserId: user.id,
      comment: decisionComment,
      isOverride,
      overrideReason: isOverride ? overrideReason : null,
      onBehalfOfUserId: delegatedFor?.onBehalfOfUserId ?? null,
      delegationId: delegatedFor?.delegationId ?? null,
    });
    await afterLeaveChange({ organizationId: request.organizationId, leaveRequestId: request.id, actorUserId: user.id, awayChanged: true });

    const employeeDisplayName = `${request.employee.firstName} ${request.employee.lastName}`;
    const stepNotifyBase = {
      leaveRequestId: request.id,
      organizationId: request.organizationId,
      employeeDisplayName,
      leaveTypeName: leaveRequestTypeName(request),
      requestNumber: request.requestNumber,
      startDate: request.startDate,
      endDate: request.endDate,
      chargeableDays: quantity,
      excludeUserIds: [user.id],
    } as const;

    if (outcome.kind === "advance_to_next" && advanceNext) {
      await notifyLeaveStepAssignees({
        ...stepNotifyBase,
        stepKind: "APPROVE",
        recipients: advanceNext.nextApproverUserId
          ? [
              {
                userId: advanceNext.nextApproverUserId,
                email: advanceNext.nextUserEmail,
                name: advanceNext.nextUserName,
                sendEmail: Boolean(advanceNext.nextUserEmail),
              },
            ]
          : [],
        fallbackCapabilityCode: advanceNext.nextCapabilityCode,
      });

      revalidatePath("/people/leave");
      revalidatePath(`/people/leave/${request.id}`);
      revalidatePath("/notifications");

      return {
        status: "success",
        message:
          "Leave request approved. It is now awaiting the next approval step.",
      };
    }

    if (outcome.kind === "advance_to_hr") {
      await notifyLeaveStepAssignees({
        ...stepNotifyBase,
        stepKind: "APPROVE",
        recipients: [],
        fallbackCapabilityCode: "leave.manage",
      });

      const employeeUser = request.employee.user;

      if (employeeUser?.isActive) {
        try {
          await createSystemNotification({
            title: "Leave approved by manager",
            message: `Your ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}) was approved by your manager and is awaiting HR confirmation.`,
            severity: NotificationSeverity.INFORMATION,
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
              subject: `Manager approved · ${request.requestNumber ?? "Leave request"}`,
              actionLabel: "View leave request",
            },
          });
        } catch (notificationError) {
          console.error(
            "Leave advanced to HR but employee notification failed:",
            notificationError,
          );
        }
      }

      revalidatePath("/people/leave");
      revalidatePath(`/people/leave/${request.id}`);
      revalidatePath("/notifications");

      return {
        status: "success",
        message:
          "Leave request approved. It is now awaiting HR confirmation.",
      };
    }

    if (outcome.kind === "advance_to_final") {
      if (workflow.finalApproverPositionId) {
        const finalApprover = await resolveFinalApproverByPosition(
          workflow.finalApproverPositionId,
        );

        if (finalApprover?.userId) {
          await notifyLeaveStepAssignees({
            ...stepNotifyBase,
            stepKind: "APPROVE",
            recipients: [
              {
                userId: finalApprover.userId,
                email: finalApprover.userEmail,
                name: finalApprover.userName,
                sendEmail: Boolean(finalApprover.userEmail),
              },
            ],
          });
        }
      }

      const employeeUser = request.employee.user;

      if (employeeUser?.isActive) {
        try {
          await createSystemNotification({
            title: "Leave approved by manager",
            message: `Your ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}) was approved by your manager and is awaiting final approval.`,
            severity: NotificationSeverity.INFORMATION,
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
              subject: `Manager approved · ${request.requestNumber ?? "Leave request"}`,
              actionLabel: "View leave request",
            },
          });
        } catch (notificationError) {
          console.error(
            "Leave advanced to final but employee notification failed:",
            notificationError,
          );
        }
      }

      revalidatePath("/people/leave");
      revalidatePath(`/people/leave/${request.id}`);
      revalidatePath("/notifications");

      return {
        status: "success",
        message:
          "Leave request approved. It is now awaiting final approval.",
      };
    }

    // Category ACKNOWLEDGE → RECEIVED is handled in acknowledge-leave-request.
    if (outcome.kind !== "finalize") {
      return {
        status: "error",
        message: "Your decision couldn't be saved. Please try again.",
      };
    }

    const approved = outcome.requestStatus === "APPROVED";
    await notifyLeavePipelineTerminalOutcome({
      outcome: approved ? "APPROVED" : "REJECTED",
      leaveRequestId: request.id,
      leaveTypeName: leaveRequestTypeName(request),
      leaveTypeCategory: request.leaveType.category,
      requestNumber: request.requestNumber,
      startDate: request.startDate,
      endDate: request.endDate,
      chargeableDays: quantity,
      leaveBalanceId: request.leaveBalanceId,
      employeeUser: request.employee.user,
      reason: approved ? null : decisionComment,
    });

    revalidatePath("/people/leave");
    revalidatePath(`/people/leave/${request.id}`);
    revalidatePath("/people/leave/balances");
    revalidatePath("/notifications");

    return {
      status: "success",
      message: approved
        ? stepToDecide.stepNumber > 1
          ? "Leave request confirmed by HR."
          : "Leave request approved."
        : "Leave request rejected.",
    };
  } catch (error) {
    console.error("Unable to decide leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave decision could not be saved.",
    };
  }
}
