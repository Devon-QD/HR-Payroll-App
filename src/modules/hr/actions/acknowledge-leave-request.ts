"use server";

import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { leaveDocumentHold } from "@/src/modules/hr/services/leave-document-hold";
import { revalidatePath } from "next/cache";

import {
  LeaveAcknowledgementStatus,
  LeaveApprovalStatus,
  LeaveBalanceTransactionType,
  LeaveRequestStatus,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { afterLeaveChange, GOVERNED_MESSAGE, isGovernedLeave } from "@/src/modules/governance/services/leave-entry";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { captureLeaveStaffingSnapshot } from "@/src/modules/hr/data/capture-leave-staffing-snapshot";
import { getLeaveWorkflowSettings } from "@/src/modules/hr/data/get-leave-workflow-settings";
import { resolveLeaveCategoryPipelineStepAssignee } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import { resolveFinalApproverByPosition } from "@/src/modules/hr/data/resolve-leave-reporting-line";
import { applyLeaveApprove } from "@/src/modules/hr/lib/leave-balance-math";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import { resolveCategoryAcknowledgeTerminal } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import {
  allAcknowledgementsComplete,
  canAcknowledgeLeaveRequest,
} from "@/src/modules/hr/lib/leave-reporting-line";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  poolCapabilityForStep,
  resolveStepActorAuthority,
  validateOverrideReason,
} from "@/src/modules/hr/lib/workflow-step-authority";
import {
  assertLeaveRequestSameOrganization,
  isActorOwnLeaveRequest,
  OWN_LEAVE_ACKNOWLEDGE_DENIED_MESSAGE,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";
import {
  applyVacationSliceBalanceMovement,
  readPersistedVacationSliceQuantity,
} from "@/src/modules/hr/services/apply-vacation-slice-movement";
import {
  notifyLeavePipelineTerminalOutcome,
  notifyLeaveStepAssignees,
} from "@/src/modules/hr/services/notify-leave-pipeline-events";

import {
  findLeaveDelegatedAuthority,
  getLeaveRequestEngineMode,
  syncLeaveWorkflow,
} from "@/src/modules/workflow/services/leave-workflow-engine";
export type LeaveAcknowledgeFormState = {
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

export async function acknowledgeLeaveRequest(
  _previousState: LeaveAcknowledgeFormState,
  formData: FormData,
): Promise<LeaveAcknowledgeFormState> {
  const leaveRequestId = textValue(formData, "leaveRequestId");
  const comment = nullableText(formData, "comment");
  const overrideReason = nullableText(formData, "overrideReason");

  if (!leaveRequestId) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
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
    where: { id: leaveRequestId },
    include: {
      leaveType: { select: { name: true, category: true } },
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
      acknowledgements: {
        orderBy: { sequenceNumber: "asc" },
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

  if (request.status !== LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT) {
    return {
      status: "error",
      message: "This leave request isn't waiting for an acknowledgement. Refresh the page to see its status.",
    };
  }

  if (isActorOwnLeaveRequest(user.employeeId, request.employeeId)) {
    return {
      status: "error",
      message: OWN_LEAVE_ACKNOWLEDGE_DENIED_MESSAGE,
    };
  }

  const capabilities = await getUserCapabilities();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;
  const workflow = await getLeaveWorkflowSettings(request.organizationId);
  const pipelineSnapshot = parseLeaveCategoryPipelineSnapshot(
    request.pipelineSnapshot,
  );
  const isCategoryAckPipeline = pipelineSnapshot?.kind === "ACKNOWLEDGE";
  // Category ACK pipelines are always sequential.
  const ackOrder = isCategoryAckPipeline ? "SEQUENTIAL" : workflow.ackOrder;

  // Engine-authoritative requests: a dated delegate (or an alternate while
  // the acknowledger is away) acts on that person's step.
  let delegatedFor: { onBehalfOfUserId: string; delegationId: string } | null =
    null;
  const pendingAcks = request.acknowledgements.filter(
    (item) => item.status === LeaveAcknowledgementStatus.PENDING,
  );
  if (
    !pendingAcks.some((item) => item.acknowledgerUserId === user.id) &&
    (await getLeaveRequestEngineMode(request.id)) === "AUTHORITATIVE"
  ) {
    delegatedFor = await findLeaveDelegatedAuthority({
      organizationId: request.organizationId,
      leaveRequestId: request.id,
      subjectEmployeeId: request.employeeId,
      actorUserId: user.id,
      actorEmployeeId: user.employeeId ?? null,
      assigneeUserIds: pendingAcks.map((item) => item.acknowledgerUserId),
    });
  }
  const effectiveActorUserId = delegatedFor?.onBehalfOfUserId ?? user.id;

  const permission = canAcknowledgeLeaveRequest({
    acknowledgements: request.acknowledgements.map((item) => ({
      sequenceNumber: item.sequenceNumber,
      status: item.status,
      acknowledgerUserId: item.acknowledgerUserId,
    })),
    actorUserId: effectiveActorUserId,
    ackOrder,
    canManageLeave,
  });

  if (!permission.ok) {
    return {
      status: "error",
      message: permission.reason,
    };
  }

  const target =
    request.acknowledgements.find(
      (item) =>
        item.sequenceNumber === permission.targetSequence &&
        item.status === LeaveAcknowledgementStatus.PENDING,
    ) ?? null;

  if (!target) {
    return {
      status: "error",
      message: "This acknowledgement step isn't open any more. Refresh the page to see where the request is.",
    };
  }

  // Own step, capability pool, or an explicit audited override — never a
  // silent leave.manage bypass of someone else's acknowledgement.
  const authority = resolveStepActorAuthority({
    assigneeUserId: target.acknowledgerUserId,
    actorUserId: effectiveActorUserId,
    actorPermissions: capabilities?.permissions ?? [],
    poolCapabilityCode: poolCapabilityForStep({
      stepNumber: target.sequenceNumber,
      pipelineSteps: isCategoryAckPipeline ? (pipelineSnapshot?.steps ?? null) : null,
    }),
  });

  if (authority === "none") {
    return {
      status: "error",
      message: "This request is waiting for someone else to acknowledge it, not you.",
    };
  }

  const isOverride = authority === "override";

  if (isOverride) {
    const reasonError = validateOverrideReason(overrideReason);

    if (reasonError) {
      return { status: "error", message: reasonError };
    }
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const staffingSnapshot = await captureLeaveStaffingSnapshot({
    employeeId: request.employeeId,
    organizationId: request.organizationId,
    startDate: request.startDate,
    endDate: request.endDate,
    excludeRequestId: request.id,
  });

  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      await lockAdvisoryXact(transaction, "leave-request", request.id);
      const ackResult = await transaction.leaveRequestAcknowledgement.updateMany(
        {
          where: {
            id: target.id,
            status: LeaveAcknowledgementStatus.PENDING,
          },
          data: {
            status: LeaveAcknowledgementStatus.ACKNOWLEDGED,
            acknowledgedAt: now,
            comment,
            ...(staffingSnapshot ? { staffingSnapshot } : {}),
            ...(target.acknowledgerUserId !== user.id
              ? { acknowledgerUserId: user.id }
              : {}),
          },
        },
      );

      if (ackResult.count !== 1) {
        throw new Error("This acknowledgement was already recorded.");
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
            description: `Overrode acknowledgement step ${target.sequenceNumber} of leave request${leaveRequestAuditSuffix(request.requestNumber)} for ${request.employee.employeeNumber}.`,
            oldValues: {
              acknowledgementId: target.id,
              sequenceNumber: target.sequenceNumber,
              override: isOverride,
              assignedAcknowledgerUserId: target.acknowledgerUserId,
            },
            newValues: {
              overrideReason,
              acknowledgedByUserId: user.id,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });
      }

      const remaining = await transaction.leaveRequestAcknowledgement.findMany({
        where: { leaveRequestId: request.id },
        select: { status: true, sequenceNumber: true, acknowledgerUserId: true },
        orderBy: { sequenceNumber: "asc" },
      });

      const complete = allAcknowledgementsComplete(remaining);

      if (complete && isCategoryAckPipeline) {
        const held = await leaveDocumentHold(transaction, request.id);
        if (held) throw new Error(held);
        const terminal = resolveCategoryAcknowledgeTerminal();
        const requestResult = await transaction.leaveRequest.updateMany({
          where: {
            id: request.id,
            status: LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
          },
          data: {
            status: LeaveRequestStatus.RECEIVED,
            receivedAt: now,
            finalDecisionByUserId: user.id,
            finalDecisionComment: comment,
          },
        });

        if (requestResult.count !== 1) {
          throw new Error(
            "This leave request is no longer awaiting acknowledgement.",
          );
        }

        if (request.leaveBalanceId && terminal.applyBalance === "approve") {
          const balance = await transaction.employeeLeaveBalance.findUnique({
            where: { id: request.leaveBalanceId },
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

          const quantity = balanceQuantity(request).toString();
          const snapshot = {
            reserved: balance.reserved.toString(),
            taken: balance.taken.toString(),
            availableBalance: balance.availableBalance.toString(),
          };
          const next = applyLeaveApprove(snapshot, quantity);

          const balanceResult =
            await transaction.employeeLeaveBalance.updateMany({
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
              transactionType: LeaveBalanceTransactionType.LEAVE_TAKEN,
              quantity: balanceQuantity(request),
              balanceBefore: balance.availableBalance,
              balanceAfter: new Prisma.Decimal(next.availableBalance),
              effectiveDate: request.startDate,
              referenceType: "LeaveRequest",
              referenceId: request.id,
              description: `Leave taken for received request${leaveRequestAuditSuffix(request.requestNumber)}.`,
              createdByUserId: user.id,
            },
          });
        }

        const vacationSliceQuantity = readPersistedVacationSliceQuantity(
          request as { vacationSliceQuantity?: Prisma.Decimal | null },
        );
        await applyVacationSliceBalanceMovement({
          transaction,
          movement: "approve",
          vacationSliceQuantity,
          employeeId: request.employeeId,
          contractId: request.contractId,
          organizationId: request.organizationId,
          leaveRequestId: request.id,
          requestNumber: request.requestNumber,
          actorUserId: user.id,
          effectiveDate: request.startDate,
          description: `Vacation slice taken for received personal leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
        });

        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            moduleKey: "hr",
            action: "UPDATE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Acknowledged leave request${leaveRequestAuditSuffix(request.requestNumber)}; marked received.`,
            newValues: {
              acknowledgementId: target.id,
              sequenceNumber: target.sequenceNumber,
              override: isOverride,
              status: LeaveRequestStatus.RECEIVED,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return { kind: "received" as const };
      }

      if (complete) {
        // Legacy ack-then-final workflow (no category pipeline snapshot).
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
            "The final approver could not be resolved after acknowledgements.",
          );
        }

        const requestResult = await transaction.leaveRequest.updateMany({
          where: {
            id: request.id,
            status: LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
          },
          data: {
            status: LeaveRequestStatus.PENDING_APPROVAL,
          },
        });

        if (requestResult.count !== 1) {
          throw new Error(
            "This leave request is no longer awaiting acknowledgement.",
          );
        }

        const existingSteps = await transaction.leaveApprovalStep.count({
          where: { leaveRequestId: request.id },
        });

        await transaction.leaveApprovalStep.create({
          data: {
            leaveRequestId: request.id,
            stepNumber: existingSteps + 1,
            approverUserId: finalApprover.userId,
            approverPositionId: finalApprover.positionId,
            status: LeaveApprovalStatus.PENDING,
          },
        });

        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            moduleKey: "hr",
            action: "UPDATE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Acknowledged leave request${leaveRequestAuditSuffix(request.requestNumber)}; ready for final approval.`,
            newValues: {
              acknowledgementId: target.id,
              sequenceNumber: target.sequenceNumber,
              override: isOverride,
              status: LeaveRequestStatus.PENDING_APPROVAL,
              finalApproverUserId: finalApprover.userId,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return {
          kind: "legacy_final" as const,
          finalApprover,
        };
      }

      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `Acknowledged leave request${leaveRequestAuditSuffix(request.requestNumber)} (step ${target.sequenceNumber}).`,
          newValues: {
            acknowledgementId: target.id,
            sequenceNumber: target.sequenceNumber,
            status: LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      const nextPending = remaining.find(
        (item) =>
          item.status === LeaveAcknowledgementStatus.PENDING &&
          item.sequenceNumber > target.sequenceNumber,
      );

      return {
        kind: "continue" as const,
        nextSequence: nextPending?.sequenceNumber ?? null,
        nextAcknowledgerUserId: nextPending?.acknowledgerUserId ?? null,
      };
    });

    await syncLeaveWorkflow(request.id, {
      eventType: "ACKNOWLEDGED",
      sequence: target.sequenceNumber,
      actorUserId: user.id,
      comment,
      isOverride,
      overrideReason: isOverride ? overrideReason : null,
      onBehalfOfUserId: delegatedFor?.onBehalfOfUserId ?? null,
      delegationId: delegatedFor?.delegationId ?? null,
    });
    await afterLeaveChange({ organizationId: request.organizationId, leaveRequestId: request.id, actorUserId: user.id, awayChanged: true });

    if (outcome.kind === "received") {
      await notifyLeavePipelineTerminalOutcome({
        outcome: "RECEIVED",
        leaveRequestId: request.id,
        leaveTypeName: leaveRequestTypeName(request),
        leaveTypeCategory: request.leaveType.category,
        requestNumber: request.requestNumber,
        startDate: request.startDate,
        endDate: request.endDate,
        chargeableDays: request.requestedQuantity.toString(),
        leaveBalanceId: request.leaveBalanceId,
        employeeUser: request.employee.user,
      });
    } else if (outcome.kind === "legacy_final") {
      await notifyLeaveStepAssignees({
        leaveRequestId: request.id,
        organizationId: request.organizationId,
        stepKind: "APPROVE",
        employeeDisplayName: `${request.employee.firstName} ${request.employee.lastName}`,
        leaveTypeName: leaveRequestTypeName(request),
        requestNumber: request.requestNumber,
        startDate: request.startDate,
        endDate: request.endDate,
        chargeableDays: request.requestedQuantity.toString(),
        recipients: [
          {
            userId: outcome.finalApprover.userId!,
            email: outcome.finalApprover.userEmail,
            name: outcome.finalApprover.userName,
            sendEmail: Boolean(outcome.finalApprover.userEmail),
          },
        ],
        excludeUserIds: [user.id],
      });
    } else if (outcome.nextSequence != null) {
      const nextAck = request.acknowledgements.find(
        (item) => item.sequenceNumber === outcome.nextSequence,
      );
      const nextStep =
        pipelineSnapshot?.steps[(outcome.nextSequence ?? 1) - 1] ?? null;

      let recipients: Array<{
        userId: string;
        email: string | null;
        name: string | null;
        sendEmail: boolean;
      }> = nextAck?.acknowledgerUserId
        ? [
            {
              userId: nextAck.acknowledgerUserId,
              // Email/name hydrated inside notifyLeaveStepAssignees.
              email: null,
              name: null,
              sendEmail: true,
            },
          ]
        : [];

      if (
        recipients.length === 0 &&
        nextStep &&
        nextStep.assigneeKind !== "CAPABILITY" &&
        isCategoryAckPipeline
      ) {
        const resolved = await resolveLeaveCategoryPipelineStepAssignee({
          employeeId: request.employeeId,
          organizationId: request.organizationId,
          step: nextStep,
          sequenceNumber: outcome.nextSequence,
        });
        if (resolved.ok && resolved.assignee.userId) {
          recipients = [
            {
              userId: resolved.assignee.userId,
              email: resolved.assignee.userEmail,
              name: resolved.assignee.userName,
              sendEmail: Boolean(resolved.assignee.userEmail),
            },
          ];
        }
      }

      await notifyLeaveStepAssignees({
        leaveRequestId: request.id,
        organizationId: request.organizationId,
        stepKind: "ACKNOWLEDGE",
        employeeDisplayName: `${request.employee.firstName} ${request.employee.lastName}`,
        leaveTypeName: leaveRequestTypeName(request),
        requestNumber: request.requestNumber,
        startDate: request.startDate,
        endDate: request.endDate,
        chargeableDays: request.requestedQuantity.toString(),
        recipients,
        // CAPABILITY (or unresolved person) → leave.manage / step capability pool.
        fallbackCapabilityCode: nextStep?.capabilityCode ?? null,
        excludeUserIds: [user.id],
      });
    }

    revalidatePath("/people/leave");
    revalidatePath("/me/leave");
    revalidatePath(`/people/leave/${request.id}`);
    revalidatePath("/people/leave/balances");
    revalidatePath("/notifications");

    return {
      status: "success",
      message:
        outcome.kind === "received"
          ? "Acknowledged. The leave request has been marked received."
          : outcome.kind === "legacy_final"
            ? "Acknowledged. The request is now awaiting final approval."
            : "Leave request acknowledged.",
    };
  } catch (error) {
    console.error("Unable to acknowledge leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The acknowledgement could not be saved.",
    };
  }
}
