import { prisma } from "@/lib/prisma";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";
import type { WorkflowGraph } from "@/src/modules/governance/lib/model";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { deliverOutbox, enqueue } from "@/src/modules/governance/services/outbox";
import { workflowSubject } from "@/src/modules/governance/services/subjects";
import { activateScheduledTemplates } from "@/src/modules/governance/services/templates";

/** One reminder per stage interval, for stages that ask for it. */
export async function remindOfficers(now = new Date()): Promise<{ reminded: number }> {
  const tasks = await prisma.workflowTask.findMany({ where: { status: "PENDING", instance: { engineVersion: 2, status: { in: ["ACTIVE", "HELD"] } } }, include: { instance: { include: { definition: { select: { graph: true } } } } } });
  let reminded = 0;
  for (const task of tasks) {
    const stage = (task.instance.definition.graph as unknown as WorkflowGraph | null)?.stages.find((s) => s.key === task.stageKey);
    const since = task.remindedAt ?? task.activatedAt;
    if (!stage?.reminderAfterHours || !since || now.getTime() - since.getTime() < stage.reminderAfterHours * 3_600_000) continue;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.workflowTask.updateMany({ where: { id: task.id, status: "PENDING", reminderCount: task.reminderCount }, data: { remindedAt: now, reminderCount: { increment: 1 } } });
      const info = claimed.count === 1 ? await workflowSubject(task.instance.subjectType).load(tx, task.instance.subjectId) : null;
      if (!info) return;
      await enqueue(tx, task.instance.organizationId, [{ eventKey: `task:${task.id}:reminder:${task.reminderCount + 1}`, topic: "TASK_REMINDER", title: `Still waiting: ${info.label}`, message: `${info.employeeName}, ${info.label}, ${info.detail}, is still waiting for you at "${stage.name}".`, moduleKey: info.moduleKey, actionUrl: info.actionUrl, relatedType: task.instance.subjectType, relatedId: task.instance.subjectId, userIds: task.assigneeUserId ? [task.assigneeUserId] : [], capabilityCode: task.assigneeUserId ? null : task.capabilityCode, excludeUserIds: info.employeeUserId ? [info.employeeUserId] : [] }]);
      reminded += 1;
    });
  }
  return { reminded };
}

export async function runGovernanceUpkeep(now = new Date()) {
  const templates = await activateScheduledTemplates(now);
  const requests = await recheckOpenWorkflows({ now });
  const cover = await refreshLeaveCover(now);
  const reminders = await remindOfficers(now);
  const messages = await deliverOutbox({ now });
  return { templates, requests, cover, reminders, messages };
}

export async function isGovernanceLive(organizationId: string): Promise<boolean> {
  return (await getWorkflowEngineSettings(organizationId)).leaveMode === "GOVERNANCE";
}

/**
 * People, positions or reporting lines changed outside the governance actions.
 * Waiting requests are checked at once. The change itself is already saved, so
 * a problem here is logged and left for the scheduled check.
 */
export async function recheckAfterStructureChange(organizationId: string | null | undefined): Promise<void> {
  if (!organizationId) return;
  try {
    await recheckOpenWorkflows({ organizationId, reason: "The organisation structure changed." });
    await refreshLeaveCover();
  } catch (error) {
    console.error("[governance] check after a structure change failed:", error);
  }
}
