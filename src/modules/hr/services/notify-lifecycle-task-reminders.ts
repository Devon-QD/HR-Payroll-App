import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isLifecycleTaskInReminderWindow,
  LIFECYCLE_TASK_REMINDER_WINDOW_DAYS,
} from "@/src/modules/hr/lib/lifecycle-progress";
import { lifecycleTodoHref } from "@/src/modules/hr/lib/lifecycle-task-links";
import { waitingFor } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { resolveTaskUsers } from "@/src/modules/hr/services/lifecycle-task-owners";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export type LifecycleTaskReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

/**
 * Reminds whoever has an open lifecycle task that is overdue or due within
 * {@link LIFECYCLE_TASK_REMINDER_WINDOW_DAYS} days: the person named, the
 * employee, or everyone in the department or role. When none of them can sign
 * in, HR's officer on the case is told instead. Tasks that wait for a check, a
 * block to clear or an earlier step are nobody's to do yet, so they are left
 * out. At most one per task and title every 3 days.
 */
export async function notifyLifecycleTaskReminders(): Promise<LifecycleTaskReminderResult> {
  const now = new Date();
  const where = {
    status: { in: ["PENDING", "IN_PROGRESS"] as ("PENDING" | "IN_PROGRESS")[] },
    submittedAt: null,
    dueAt: { not: null, lte: addUtcDays(now, LIFECYCLE_TASK_REMINDER_WINDOW_DAYS) },
    OR: [{ assigneeUserId: { not: null } }, { ownerKind: { not: null } }],
  };
  const person = {
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true },
  } as const;
  const caseSelect = {
    organizationId: true,
    ownerUserId: true,
    owner: { select: { isActive: true } },
    employee: person,
    tasks: { select: { code: true, taskKey: true, status: true, label: true } },
  } as const;
  const employee = staffOnlyEmployeeWhere();
  const [joining, leaving] = await Promise.all([
    prisma.employeeOnboardingTask.findMany({
      where: { ...where, case: { status: { in: ["OPEN", "READY"] }, employee } },
      include: { case: { select: caseSelect } },
    }),
    prisma.employeeOffboardingTask.findMany({
      where: { ...where, case: { status: { in: ["OPEN", "CLEARED"] }, employee } },
      include: { case: { select: caseSelect } },
    }),
  ]);
  const tasks = [
    ...joining.map((t) => ({ ...t, kind: "onboarding" as const })),
    ...leaving.map((t) => ({ ...t, kind: "offboarding" as const })),
  ].filter(
    (t) =>
      isLifecycleTaskInReminderWindow(t, now) &&
      waitingFor(t, t.case.tasks).length === 0,
  );

  const owners = new Map<string, string[]>();
  for (const organizationId of new Set(tasks.map((t) => t.case.organizationId))) {
    const rows = tasks
      .filter((t) => t.case.organizationId === organizationId)
      .map((t) => ({ ...t, employeeId: t.case.employee.id }));
    for (const [id, users] of await resolveTaskUsers(organizationId, rows)) owners.set(id, users);
  }

  const result = { considered: 0, notified: 0, skipped: 0 };
  for (const task of tasks) {
    const own = owners.get(task.id) ?? [];
    const recipients = own.length
      ? own
      : task.case.ownerUserId && task.case.owner?.isActive
        ? [task.case.ownerUserId]
        : [];
    if (recipients.length === 0) continue;
    result.considered += 1;
    const overdue = task.dueAt!.getTime() < now.getTime();
    const title = overdue
      ? `Lifecycle task overdue: ${task.label}`
      : `Lifecycle task due soon: ${task.label}`;
    const relatedType =
      task.kind === "onboarding" ? "EmployeeOnboardingTask" : "EmployeeOffboardingTask";

    const existing = await prisma.notification.findFirst({
      where: { relatedType, relatedId: task.id, title, createdAt: { gte: addUtcDays(now, -3) } },
      select: { id: true },
    });
    if (existing) {
      result.skipped += 1;
      continue;
    }

    const who = task.case.employee;
    await createSystemNotification({
      title,
      message: `${who.employeeNumber} · ${`${who.preferredName ?? who.firstName} ${who.lastName}`.trim()} — due ${task.dueAt!.toISOString().slice(0, 10)}.`,
      severity: overdue ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION,
      moduleKey: "hr",
      // An owner may not open the case; a stand-in from HR does not have it in To do.
      actionUrl: own.length
        ? lifecycleTodoHref(task.kind, task.id)
        : `/people/employees/${who.id}/lifecycle`,
      relatedType,
      relatedId: task.id,
      recipients: recipients.map((userId) => ({ userId, sendEmail: false })),
    });
    result.notified += 1;
  }
  return result;
}
