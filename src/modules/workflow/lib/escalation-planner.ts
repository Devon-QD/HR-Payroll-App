/**
 * Reminders, then escalation — pure planner for the background job.
 *
 * For each PENDING task with a named assignee:
 *   - ESCALATE when escalation is on and the task has waited
 *     `escalateAfterHours` since activation (once per task);
 *   - else REMIND when reminders are on and `reminderAfterHours` passed since
 *     activation or the last reminder.
 * Pool tasks (HR) get reminders but never escalate: HR is the top of the route.
 */

import type { WorkflowEngineSettings } from "@/src/modules/workflow/lib/workflow-engine-settings";

export type PlannerTask = {
  id: string;
  assigneeUserId: string | null;
  activatedAt: Date | null;
  remindedAt: Date | null;
  escalatedAt: Date | null;
  reminderAfterHours?: number | null;
  escalateAfterHours?: number | null;
};

export type PlannedAction = { taskId: string; type: "REMIND" | "ESCALATE" };

const HOUR = 60 * 60 * 1000;

export function planReminderActions(
  tasks: PlannerTask[],
  settings: Pick<
    WorkflowEngineSettings,
    "remindersEnabled" | "escalationEnabled" | "reminderAfterHours" | "escalateAfterHours"
  >,
  now: Date,
): PlannedAction[] {
  const actions: PlannedAction[] = [];
  for (const task of tasks) {
    if (!task.activatedAt) continue;
    const waited = now.getTime() - task.activatedAt.getTime();
    const escalateAfter = (task.escalateAfterHours ?? settings.escalateAfterHours) * HOUR;
    const remindAfter = (task.reminderAfterHours ?? settings.reminderAfterHours) * HOUR;

    if (
      settings.escalationEnabled &&
      task.assigneeUserId &&
      !task.escalatedAt &&
      waited >= escalateAfter
    ) {
      actions.push({ taskId: task.id, type: "ESCALATE" });
      continue;
    }

    if (settings.remindersEnabled) {
      const since = (task.remindedAt ?? task.activatedAt).getTime();
      if (now.getTime() - since >= remindAfter) {
        actions.push({ taskId: task.id, type: "REMIND" });
      }
    }
  }
  return actions;
}
