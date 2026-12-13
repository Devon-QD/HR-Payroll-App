/**
 * Background job: reminders, then escalation, for pending engine steps.
 *
 * Off unless the organisation's `workflow.engine` setting turns it on
 * (`remindersEnabled` / `escalationEnabled`), and only for AUTHORITATIVE
 * instances — shadow instances never notify or move anyone.
 *
 * Escalation moves the pending step to the next available authority above
 * the current approver (Board members and the employee are never chosen),
 * else to the HR pool. The legacy step row is updated together with the
 * engine task, so leave decisions keep working unchanged.
 */

import { prisma } from "@/lib/prisma";
import { notifyLeaveStepAssignees } from "@/src/modules/hr/services/notify-leave-pipeline-events";
import { loadRoutingDirectory } from "@/src/modules/workflow/data/load-routing-directory";
import { planReminderActions } from "@/src/modules/workflow/lib/escalation-planner";
import { resolveEscalationTarget, seatOfUser } from "@/src/modules/workflow/lib/route-resolver";
import {
  LEAVE_SUBJECT_TYPE,
  LEAVE_WORKFLOW_KEY,
} from "@/src/modules/workflow/leave/leave-definitions";
import {
  getWorkflowEngineSettings,
  syncLeaveWorkflow,
} from "@/src/modules/workflow/services/leave-workflow-engine";

export type WorkflowReminderRunResult = {
  organizations: number;
  reminded: number;
  escalated: number;
  skipped: number;
};

export async function runWorkflowReminders(now = new Date()): Promise<WorkflowReminderRunResult> {
  const result: WorkflowReminderRunResult = { organizations: 0, reminded: 0, escalated: 0, skipped: 0 };
  const organizations = await prisma.organization.findMany({ select: { id: true } });

  for (const org of organizations) {
    const settings = await getWorkflowEngineSettings(org.id);
    if (!settings.remindersEnabled && !settings.escalationEnabled) continue;
    result.organizations += 1;

    const tasks = await prisma.workflowTask.findMany({
      where: {
        status: "PENDING",
        instance: {
          organizationId: org.id,
          engineVersion: 1,
          mode: "AUTHORITATIVE",
          status: "ACTIVE",
          subjectType: LEAVE_SUBJECT_TYPE,
        },
      },
      include: { instance: { select: { id: true, subjectId: true, subjectEmployeeId: true, definitionId: true } } },
    });
    if (tasks.length === 0) continue;

    const definitionSteps = await prisma.workflowDefinitionStep.findMany({
      where: { definitionId: { in: [...new Set(tasks.map((t) => t.instance.definitionId))] } },
    });
    const stepTimer = (definitionId: string, sequence: number) =>
      definitionSteps.find((s) => s.definitionId === definitionId && s.sequence === sequence);

    const actions = planReminderActions(
      tasks.map((t) => ({
        id: t.id,
        assigneeUserId: t.assigneeUserId,
        activatedAt: t.activatedAt,
        remindedAt: t.remindedAt,
        escalatedAt: t.escalatedAt,
        reminderAfterHours: stepTimer(t.instance.definitionId, t.sequence)?.reminderAfterHours ?? null,
        escalateAfterHours: stepTimer(t.instance.definitionId, t.sequence)?.escalateAfterHours ?? null,
      })),
      settings,
      now,
    );

    for (const action of actions) {
      const task = tasks.find((t) => t.id === action.taskId)!;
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
          status: true,
          leaveType: { select: { name: true } },
          employee: { select: { firstName: true, lastName: true } },
          approvalSteps: { where: { stepNumber: task.sequence, status: "PENDING" } },
          acknowledgements: { where: { sequenceNumber: task.sequence, status: "PENDING" } },
        },
      });
      const legacyRow =
        task.action === "APPROVE" ? request?.approvalSteps[0] : request?.acknowledgements[0];
      const legacyAssignee =
        task.action === "APPROVE"
          ? (request?.approvalSteps[0]?.approverUserId ?? null)
          : (request?.acknowledgements[0]?.acknowledgerUserId ?? null);
      if (!request || !legacyRow || legacyAssignee !== task.assigneeUserId) {
        // Out of step with the record of decision: reconcile, act next run.
        if (request) await syncLeaveWorkflow(request.id);
        result.skipped += 1;
        continue;
      }

      const notifyBase = {
        leaveRequestId: request.id,
        organizationId: request.organizationId,
        stepKind: task.action === "ACKNOWLEDGE" ? ("ACKNOWLEDGE" as const) : ("APPROVE" as const),
        employeeDisplayName: `${request.employee.firstName} ${request.employee.lastName}`,
        leaveTypeName: request.leaveType.name,
        requestNumber: request.requestNumber,
        startDate: request.startDate,
        endDate: request.endDate,
        chargeableDays: request.requestedQuantity.toString(),
      } as const;

      if (action.type === "REMIND") {
        const user = task.assigneeUserId
          ? await prisma.user.findUnique({
              where: { id: task.assigneeUserId },
              select: { id: true, email: true, firstName: true, lastName: true },
            })
          : null;
        await notifyLeaveStepAssignees({
          ...notifyBase,
          recipients: user
            ? [{ userId: user.id, email: user.email, name: `${user.firstName} ${user.lastName}`, sendEmail: Boolean(user.email) }]
            : [],
          fallbackCapabilityCode: task.capabilityCode ?? "leave.manage",
        });
        await prisma.workflowTask.update({
          where: { id: task.id },
          data: { remindedAt: now, reminderCount: { increment: 1 } },
        });
        await prisma.workflowEvent.create({
          data: { instanceId: task.instance.id, taskId: task.id, eventType: "REMINDED", data: { reminderCount: task.reminderCount + 1 } },
        });
        result.reminded += 1;
        continue;
      }

      // ESCALATE
      const directory = await loadRoutingDirectory({
        organizationId: request.organizationId,
        subjectEmployeeId: request.employeeId,
        workflowKey: LEAVE_WORKFLOW_KEY,
        asOf: now,
      });
      // A delegated step escalates from the original approver's seat.
      const fromSeat =
        task.assigneePositionId ??
        (directory ? seatOfUser(task.originalAssigneeUserId, directory) : null);
      const target = directory ? resolveEscalationTarget(fromSeat, directory) : null;
      if (!target || (target.assignee && target.assignee.userId === task.assigneeUserId)) {
        result.skipped += 1;
        continue;
      }

      const moved = await prisma.$transaction(async (tx) => {
        const legacyUpdate =
          task.action === "APPROVE"
            ? await tx.leaveApprovalStep.updateMany({
                where: { id: legacyRow.id, status: "PENDING", approverUserId: task.assigneeUserId },
                data: {
                  approverUserId: target.assignee?.userId ?? null,
                  approverPositionId: target.assignee?.positionId ?? null,
                  assignedAt: now,
                },
              })
            : await tx.leaveRequestAcknowledgement.updateMany({
                where: { id: legacyRow.id, status: "PENDING", acknowledgerUserId: task.assigneeUserId },
                data: {
                  acknowledgerUserId: target.assignee?.userId ?? null,
                  acknowledgerEmployeeId: target.assignee?.employeeId ?? null,
                  positionId: target.assignee?.positionId ?? null,
                  assignedAt: now,
                },
              });
        if (legacyUpdate.count !== 1) return false;

        await tx.workflowTask.update({
          where: { id: task.id },
          data: {
            originalAssigneeUserId: task.originalAssigneeUserId ?? task.assigneeUserId,
            assigneeUserId: target.assignee?.userId ?? null,
            assigneeEmployeeId: target.assignee?.employeeId ?? null,
            assigneePositionId: target.assignee?.positionId ?? null,
            capabilityCode: target.assignee ? null : target.capabilityCode,
            routeSource: target.source,
            escalatedAt: now,
            activatedAt: now,
            remindedAt: null,
          },
        });
        await tx.workflowEvent.create({
          data: {
            instanceId: task.instance.id,
            taskId: task.id,
            eventType: "ESCALATED",
            data: {
              fromUserId: task.assigneeUserId,
              toUserId: target.assignee?.userId ?? null,
              toCapability: target.assignee ? null : target.capabilityCode,
              source: target.source,
            },
          },
        });
        await tx.auditEvent.create({
          data: {
            organizationId: request.organizationId,
            moduleKey: "hr",
            action: "ESCALATE",
            entityType: "LeaveRequest",
            entityId: request.id,
            description: `Escalated step ${task.sequence} of leave request ${request.requestNumber ?? request.id} after no response.`,
            oldValues: { assigneeUserId: task.assigneeUserId },
            newValues: {
              assigneeUserId: target.assignee?.userId ?? null,
              capabilityCode: target.assignee ? null : target.capabilityCode,
              source: target.source,
            },
          },
        });
        return true;
      });

      if (!moved) {
        result.skipped += 1;
        continue;
      }
      await notifyLeaveStepAssignees({
        ...notifyBase,
        recipients: target.assignee
          ? [{ userId: target.assignee.userId, email: target.assignee.email, name: target.assignee.name, sendEmail: Boolean(target.assignee.email) }]
          : [],
        fallbackCapabilityCode: target.assignee ? null : target.capabilityCode,
      });
      result.escalated += 1;
    }
  }
  return result;
}
