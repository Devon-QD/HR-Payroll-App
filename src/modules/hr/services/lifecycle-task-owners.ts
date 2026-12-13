/**
 * Who a lifecycle task belongs to, and what an owner who is not HR may do.
 *
 * Owning a task gives exactly that: seeing the task, the person's name and the
 * dates, and saying it is done or that something is in the way. It opens no
 * other record, and never the reason someone is leaving.
 */
import type { Prisma } from "@/generated/prisma/client";
import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { todayIsoDate } from "@/src/lib/today";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { lifecycleTodoHref } from "@/src/modules/hr/lib/lifecycle-task-links";
import { ownedTaskState, waitingFor } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { completeOffboardingTask, completeOnboardingTask } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { beforeManualCompletion, reportTaskBlocked, type LifecycleActor, type TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type OwnerScope = { userId: string; employeeId: string | null; organizationId: string; departmentIds: string[]; roleIds: string[] };

/** Their current seat, and any extra seat that is live today. */
function liveSeatWhere(): Prisma.EmployeeAssignmentWhereInput {
  const today = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  return { OR: [{ isCurrent: true }, { isSecondary: true, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] }] };
}

export async function loadOwnerScope(user: { userId: string; employeeId: string | null; organizationId: string }): Promise<OwnerScope> {
  const [seats, roles] = await Promise.all([
    user.employeeId ? prisma.employeeAssignment.findMany({ where: { employeeId: user.employeeId, AND: liveSeatWhere() }, select: { departmentId: true } }) : [],
    prisma.userRole.findMany({ where: { userId: user.userId, ...effectiveUserRoleWhere(), role: { isActive: true } }, select: { roleId: true } }),
  ]);
  return { ...user, departmentIds: [...new Set(seats.map((s) => s.departmentId))], roleIds: [...new Set(roles.map((r) => r.roleId))] };
}

/**
 * Tasks that are this person's. A named person comes first: once somebody is
 * assigned, the rest of the department or role no longer has it. Nobody gets a
 * department's or role's task about themself.
 *
 * Both task tables have these columns, so it serves either.
 */
export function ownedTaskWhere(scope: OwnerScope): Prisma.EmployeeOnboardingTaskWhereInput & Prisma.EmployeeOffboardingTaskWhereInput {
  const shared = [
    ...(scope.departmentIds.length ? [{ ownerKind: "DEPARTMENT", ownerId: { in: scope.departmentIds } }] : []),
    ...(scope.roleIds.length ? [{ ownerKind: "ROLE", ownerId: { in: scope.roleIds } }] : []),
  ];
  return {
    OR: [
      { assigneeUserId: scope.userId },
      ...(scope.employeeId ? [{ assigneeUserId: null, ownerKind: "EMPLOYEE", case: { employeeId: scope.employeeId } }] : []),
      ...(shared.length
        ? [{ assigneeUserId: null, OR: shared, ...(scope.employeeId ? { NOT: { case: { employeeId: scope.employeeId } } } : {}) }]
        : []),
    ],
  };
}

/** Session-free, for the daily summary email: their own tasks that can be done today. */
export async function countOwnLifecycleTasks(user: { userId: string; employeeId: string | null; organizationId: string }): Promise<number> {
  const scope = await loadOwnerScope(user);
  const today = todayIsoDate();
  const where = { status: { in: ["PENDING", "IN_PROGRESS"] as ("PENDING" | "IN_PROGRESS")[] }, submittedAt: null, AND: ownedTaskWhere(scope) };
  const employee = staffOnlyEmployeeWhere();
  const include = { case: { select: { tasks: { select: { code: true, taskKey: true, status: true, label: true } } } } } as const;
  const [joining, leaving] = await Promise.all([
    prisma.employeeOnboardingTask.findMany({ where: { ...where, case: { organizationId: user.organizationId, employee, status: { in: ["OPEN", "READY"] } } }, include }),
    prisma.employeeOffboardingTask.findMany({ where: { ...where, case: { organizationId: user.organizationId, employee, status: { in: ["OPEN", "CLEARED"] } } }, include }),
  ]);
  return [...joining, ...leaving].filter(
    (t) => ownedTaskState(t, { today, yours: true, userId: user.userId, isHr: false, runsCase: false, waiting: waitingFor(t, t.case.tasks).length > 0 }) === "TODO",
  ).length;
}

type OwnedRow = { id: string; assigneeUserId: string | null; ownerKind: string | null; ownerId: string | null; employeeId: string };

/**
 * The accounts that can act on each task. An empty list means nobody can: no
 * login, an empty department, a role nobody holds. HR is then told.
 */
export async function resolveTaskUsers(organizationId: string, tasks: OwnedRow[]): Promise<Map<string, string[]>> {
  const ids = (kind: string) => [...new Set(tasks.filter((t) => !t.assigneeUserId && t.ownerKind === kind).map((t) => t.ownerId!))];
  const [departments, roles] = [ids("DEPARTMENT"), ids("ROLE")];
  const people = tasks.filter((t) => !t.assigneeUserId && t.ownerKind === "EMPLOYEE").map((t) => t.employeeId);
  const named = tasks.flatMap((t) => t.assigneeUserId ?? []);
  const users = await prisma.user.findMany({
    where: {
      organizationId, isActive: true, archivedAt: null,
      OR: [
        { id: { in: named } },
        { employeeId: { in: people } },
        { employee: { ...staffOnlyEmployeeWhere(), assignments: { some: { departmentId: { in: departments }, AND: liveSeatWhere() } } } },
        { roles: { some: { roleId: { in: roles }, ...effectiveUserRoleWhere(), role: { isActive: true } } } },
      ],
    },
    select: {
      id: true, employeeId: true,
      employee: { select: { assignments: { where: liveSeatWhere(), select: { departmentId: true } } } },
      roles: { where: { roleId: { in: roles }, ...effectiveUserRoleWhere() }, select: { roleId: true } },
    },
  });
  return new Map(tasks.map((t) => [t.id, users.filter((u) =>
    t.assigneeUserId ? u.id === t.assigneeUserId
    : t.ownerKind === "EMPLOYEE" ? u.employeeId === t.employeeId
    : u.employeeId === t.employeeId ? false
    : t.ownerKind === "DEPARTMENT" ? Boolean(u.employee?.assignments.some((a) => a.departmentId === t.ownerId))
    : t.ownerKind === "ROLE" ? u.roles.some((r) => r.roleId === t.ownerId)
    : false,
  ).map((u) => u.id)]));
}

const refuse = (message: string): TaskResult => ({ ok: false, message });
const NOT_YOURS = "This task is no longer yours, or it is already settled. Refresh the page to see where it stands.";

async function findOwned(kind: LifecycleKind, actor: LifecycleActor, taskId: string) {
  const scope = await loadOwnerScope(actor);
  const caseSelect = {
    select: {
      ownerUserId: true, employeeId: true,
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
      tasks: { select: { code: true, taskKey: true, status: true, label: true } },
    },
  } as const;
  const base = { id: taskId, status: { in: ["PENDING", "IN_PROGRESS", "BLOCKED"] as ("PENDING" | "IN_PROGRESS" | "BLOCKED")[] }, AND: ownedTaskWhere(scope) };
  const employee = staffOnlyEmployeeWhere();
  return kind === "onboarding"
    ? prisma.employeeOnboardingTask.findFirst({ where: { ...base, case: { organizationId: actor.organizationId, employee, status: { in: ["OPEN", "READY"] } } }, include: { case: caseSelect } })
    : prisma.employeeOffboardingTask.findFirst({ where: { ...base, case: { organizationId: actor.organizationId, employee, status: { in: ["OPEN", "CLEARED"] } } }, include: { case: caseSelect } });
}

/** The owner says it is done. HR's own rules on the task still apply. */
export async function finishOwnTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; note: string }): Promise<TaskResult> {
  const task = await findOwned(kind, actor, input.taskId);
  if (!task) return refuse(NOT_YOURS);
  // Built-in steps do something real (close a login, freeze a file): HR's page only.
  if (task.code) return refuse("HR marks this step done.");
  if (task.requirementKeys.length) return refuse("This closes by itself once the information is in place.");
  if (task.status === "BLOCKED") return refuse("HR has been told something is in the way. They will open it again.");
  // Without naming the other steps, which may not be theirs to know about.
  if (waitingFor(task, task.case.tasks).length) return refuse("An earlier step has to be done first.");
  const note = input.note || null;
  const next = await beforeManualCompletion(kind, actor, task.id, note);
  if (next.next === "STOP") return next.result;
  const done = await (kind === "onboarding" ? completeOnboardingTask : completeOffboardingTask)({ taskId: task.id, completedByUserId: actor.userId, notes: note ?? task.notes });
  return done ? { ok: true, message: "Done. Thank you." } : refuse(NOT_YOURS);
}

/** The owner cannot do it. HR's officer on the case is told why. */
export async function reportOwnTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; reason: string }): Promise<TaskResult> {
  const task = await findOwned(kind, actor, input.taskId);
  if (!task) return refuse(NOT_YOURS);
  const result = await reportTaskBlocked(kind, actor, { taskId: task.id, reason: input.reason });
  const ownerUserId = task.case.ownerUserId;
  if (result.ok && ownerUserId && ownerUserId !== actor.userId) {
    const person = task.case.employee;
    try {
      await createSystemNotification({
        title: `Something is in the way: ${task.label}`,
        message: `${person.preferredName?.trim() || person.firstName} ${person.lastName}: ${input.reason}`,
        severity: NotificationSeverity.WARNING, moduleKey: "hr",
        actionUrl: lifecycleTodoHref(kind, task.id),
        relatedType: kind === "onboarding" ? "EmployeeOnboardingTask" : "EmployeeOffboardingTask", relatedId: task.id,
        recipients: [{ userId: ownerUserId, email: null, name: null, sendEmail: false }],
      });
    } catch (error) {
      // It is on their To do either way.
      console.error("[lifecycle] the case owner could not be notified:", error);
    }
  }
  return result;
}
