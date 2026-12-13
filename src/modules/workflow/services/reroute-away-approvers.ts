/**
 * Background job: away cover for steps already waiting.
 *
 * A leave step routed to someone who has since gone away (approved leave
 * covering today) moves by the same rule as a new route: to their standing
 * alternate, else to the next available person up the organisation chart
 * (owner decision, 2 Dec 2026). Only AUTHORITATIVE instances; shadow
 * instances never move anyone. The legacy step row moves together with the
 * engine task, so leave decisions keep working unchanged. Each move is one
 * workflow event, one audit line (metadata only) and a notice to the new
 * approver.
 *
 * Runs on every scheduler tick, independent of the reminder / escalation
 * switches: it only acts when an approver is away.
 */

import { prisma } from "@/lib/prisma";
import { notifyLeaveStepAssignees } from "@/src/modules/hr/services/notify-leave-pipeline-events";
import { loadRoutingDirectory } from "@/src/modules/workflow/data/load-routing-directory";
import { awayCoverTarget } from "@/src/modules/workflow/lib/route-resolver";
import {
  LEAVE_SUBJECT_TYPE,
  LEAVE_WORKFLOW_KEY,
} from "@/src/modules/workflow/leave/leave-definitions";

export type AwayCoverRunResult = { checked: number; moved: number; skipped: number };

export async function rerouteAwayApprovers(now = new Date()): Promise<AwayCoverRunResult> {
  const result: AwayCoverRunResult = { checked: 0, moved: 0, skipped: 0 };
  const tasks = await prisma.workflowTask.findMany({
    where: {
      status: "PENDING",
      assigneeUserId: { not: null },
      instance: { engineVersion: 1, mode: "AUTHORITATIVE", status: "ACTIVE", subjectType: LEAVE_SUBJECT_TYPE },
    },
    include: { instance: { select: { id: true, organizationId: true, subjectId: true, subjectEmployeeId: true } } },
  });

  for (const task of tasks) {
    result.checked += 1;
    const request = await prisma.leaveRequest.findUnique({
      where: { id: task.instance.subjectId },
      select: {
        id: true,
        organizationId: true,
        employeeId: true,
        requestNumber: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        leaveType: { select: { name: true } },
        employee: { select: { firstName: true, lastName: true } },
        approvalSteps: { where: { stepNumber: task.sequence, status: "PENDING" } },
        acknowledgements: { where: { sequenceNumber: task.sequence, status: "PENDING" } },
      },
    });
    if (!request) continue;

    const directory = await loadRoutingDirectory({
      organizationId: request.organizationId,
      subjectEmployeeId: request.employeeId,
      workflowKey: LEAVE_WORKFLOW_KEY,
      asOf: now,
    });
    if (!directory) continue;
    const target = awayCoverTarget(task.assigneeUserId!, task.assigneePositionId, directory, {
      useSubjectBackup: task.assigneeRule === "REPORTING_LINE",
    });
    if (!target) continue;

    const legacyRow = task.action === "APPROVE" ? request.approvalSteps[0] : request.acknowledgements[0];
    const legacyAssignee =
      task.action === "APPROVE"
        ? (request.approvalSteps[0]?.approverUserId ?? null)
        : (request.acknowledgements[0]?.acknowledgerUserId ?? null);
    if (!legacyRow || legacyAssignee !== task.assigneeUserId) {
      result.skipped += 1;
      continue;
    }

    const to = target.assignee;
    const moved = await prisma.$transaction(async (tx) => {
      const legacyUpdate =
        task.action === "APPROVE"
          ? await tx.leaveApprovalStep.updateMany({
              where: { id: legacyRow.id, status: "PENDING", approverUserId: task.assigneeUserId },
              data: { approverUserId: to.userId, approverPositionId: to.positionId, assignedAt: now },
            })
          : await tx.leaveRequestAcknowledgement.updateMany({
              where: { id: legacyRow.id, status: "PENDING", acknowledgerUserId: task.assigneeUserId },
              data: {
                acknowledgerUserId: to.userId,
                acknowledgerEmployeeId: to.employeeId,
                positionId: to.positionId,
                assignedAt: now,
              },
            });
      if (legacyUpdate.count !== 1) return false;

      await tx.workflowTask.update({
        where: { id: task.id },
        data: {
          originalAssigneeUserId: task.originalAssigneeUserId ?? task.assigneeUserId,
          assigneeUserId: to.userId,
          assigneeEmployeeId: to.employeeId,
          assigneePositionId: to.positionId,
          capabilityCode: null,
          delegationId: target.delegationId,
          activatedAt: now,
          remindedAt: null,
        },
      });
      await tx.workflowEvent.create({
        data: {
          instanceId: task.instance.id,
          taskId: task.id,
          eventType: "DELEGATED",
          data: {
            reason: "AWAY_COVER",
            fromUserId: task.assigneeUserId,
            toUserId: to.userId,
            delegationKind: target.delegationKind,
            note: target.note,
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId: request.organizationId,
          moduleKey: "hr",
          action: "REASSIGN",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `Step ${task.sequence} of leave request ${request.requestNumber ?? request.id} moved: the approver is away${target.delegationKind === "ALTERNATE" ? " (to their alternate)" : " (to the next person up)"}.`,
          oldValues: { assigneeUserId: task.assigneeUserId },
          newValues: { assigneeUserId: to.userId, delegationKind: target.delegationKind },
        },
      });
      return true;
    });
    if (!moved) {
      result.skipped += 1;
      continue;
    }

    await notifyLeaveStepAssignees({
      leaveRequestId: request.id,
      organizationId: request.organizationId,
      stepKind: task.action === "ACKNOWLEDGE" ? "ACKNOWLEDGE" : "APPROVE",
      employeeDisplayName: `${request.employee.firstName} ${request.employee.lastName}`,
      leaveTypeName: request.leaveType.name,
      requestNumber: request.requestNumber,
      startDate: request.startDate,
      endDate: request.endDate,
      chargeableDays: request.requestedQuantity.toString(),
      recipients: [{ userId: to.userId, email: to.email, name: to.name ?? "", sendEmail: Boolean(to.email) }],
      fallbackCapabilityCode: "leave.manage",
    }).catch((error) => console.error("[workflow] away-cover notify failed:", error));
    result.moved += 1;
  }
  return result;
}
