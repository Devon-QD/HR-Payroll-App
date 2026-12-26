import { requestCache } from "@/src/lib/request-memo";

import { prisma } from "@/lib/prisma";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { todayIsoDate } from "@/src/lib/today";
import { checkAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { lifecycleTodoHref, requirementLabels, taskLink, type TaskLink } from "@/src/modules/hr/lib/lifecycle-task-links";
import { ownedTaskState, waitingFor, type OwnedTaskState } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { loadOwnerScope, ownedTaskWhere, resolveTaskUsers } from "@/src/modules/hr/services/lifecycle-task-owners";

export type MyLifecycleTask = {
  id: string;
  kind: LifecycleKind;
  label: string;
  instructions: string | null;
  employeeId: string;
  /** Null when the task is about the viewer. */
  employeeName: string | null;
  /** First day of work, or the last one. */
  date: string | null;
  dueAt: string | null;
  /** When it last moved, for ordering. */
  at: string;
  state: OwnedTaskState;
  /** Why it is with the viewer. */
  why: "assigned" | "shared" | "hr";
  /** What has to be in place for it to close by itself. */
  closesWhen: string[];
  /** The viewer may say it is done. */
  canFinish: boolean;
  canReport: boolean;
  /** A reason given when it was put off or blocked. HR and the person who has it. */
  note: string | null;
  deferredUntil: string | null;
  /** To do, with this task open. */
  href: string;
  link: TaskLink | null;
};

const OPEN = ["PENDING", "IN_PROGRESS", "BLOCKED"] as ("PENDING" | "IN_PROGRESS" | "BLOCKED")[];
const DONE_DAYS = 60;

/**
 * Every lifecycle task the signed-in person has: named, as the employee, or
 * through their department or role. HR also gets the ones that need HR: to
 * check, or blocked. To do, Home and Me all read this, so they always agree.
 */
export const getMyLifecycleTasks = requestCache(async function getMyLifecycleTasks(): Promise<MyLifecycleTask[]> {
  const [viewer, organizationId] = await Promise.all([getUserCapabilities(), getSessionOrganizationId()]);
  if (!viewer || !organizationId) return [];
  const isHr = viewer.can("people.manage");
  const scope = await loadOwnerScope({ userId: viewer.userId, employeeId: viewer.employeeId, organizationId });
  const mine = ownedTaskWhere(scope);
  const since = new Date(Date.now() - DONE_DAYS * 86_400_000);
  const notOwn = viewer.employeeId ? { NOT: { case: { employeeId: viewer.employeeId } } } : {};
  const wanted = {
    OR: [
      { status: { in: OPEN }, AND: mine },
      { status: "COMPLETED" as const, completedAt: { gte: since }, OR: [{ completedByUserId: viewer.userId }, { submittedByUserId: viewer.userId }] },
      ...(isHr
        ? [
            { status: { in: OPEN }, submittedAt: { not: null }, ...notOwn },
            { status: "BLOCKED" as const, case: { ownerUserId: viewer.userId } },
          ]
        : []),
    ],
  };
  const person = { select: { firstName: true, lastName: true, preferredName: true } } as const;
  const steps = { select: { code: true, taskKey: true, status: true, label: true } } as const;
  const employee = staffOnlyEmployeeWhere();
  const [joining, leaving, assets] = await Promise.all([
    prisma.employeeOnboardingTask.findMany({
      where: { AND: wanted, case: { organizationId, employee, status: { in: ["OPEN", "READY", "COMPLETED"] } } },
      include: { case: { select: { employeeId: true, status: true, ownerUserId: true, confirmedStartDate: true, proposedStartDate: true, employee: person, tasks: steps } } },
      orderBy: { dueAt: "asc" }, take: 200,
    }),
    prisma.employeeOffboardingTask.findMany({
      where: { AND: wanted, case: { organizationId, employee, status: { in: ["OPEN", "CLEARED", "COMPLETED"] } } },
      include: { case: { select: { employeeId: true, status: true, ownerUserId: true, lastWorkingDate: true, employee: person, tasks: steps } } },
      orderBy: { dueAt: "asc" }, take: 200,
    }),
    checkAssetAccess("view"),
  ]);
  const today = todayIsoDate();
  const rows = [
    ...joining.map((t) => ({ t, kind: "onboarding" as const, date: t.case.confirmedStartDate ?? t.case.proposedStartDate })),
    ...leaving.map((t) => ({ t, kind: "offboarding" as const, date: t.case.lastWorkingDate })),
  ];
  return rows.flatMap(({ t, kind, date }): MyLifecycleTask[] => {
    const about = t.case.employee;
    const self = t.case.employeeId === viewer.employeeId;
    const yours =
      t.assigneeUserId != null ? t.assigneeUserId === viewer.userId
      : t.ownerKind === "EMPLOYEE" ? self
      : t.ownerId != null && !self && (t.ownerKind === "ROLE" ? scope.roleIds : scope.departmentIds).includes(t.ownerId);
    const state = ownedTaskState(t, {
      today, yours, userId: viewer.userId, isHr: isHr && !self, runsCase: t.case.ownerUserId === viewer.userId, waiting: waitingFor(t, t.case.tasks).length > 0,
    });
    // An unfinished task on a case that has closed is nobody's to do.
    if (state !== "DONE" && t.case.status === "COMPLETED") return [];
    const open = state === "TODO" && yours;
    return [{
      id: t.id, kind, label: t.label, instructions: t.instructions,
      employeeId: t.case.employeeId,
      employeeName: self ? null : `${about.preferredName?.trim() || about.firstName} ${about.lastName}`.trim(),
      date: date?.toISOString().slice(0, 10) ?? null,
      dueAt: t.dueAt?.toISOString() ?? null,
      at: (state === "DONE" ? (t.completedAt ?? t.updatedAt) : t.createdAt).toISOString(),
      state,
      why: !yours ? "hr" : t.assigneeUserId || t.ownerKind === "EMPLOYEE" ? "assigned" : "shared",
      closesWhen: requirementLabels(kind, t.requirementKeys),
      canFinish: open && !t.code && t.requirementKeys.length === 0,
      canReport: open,
      note: t.status === "BLOCKED" ? t.notes : t.deferredAt && (isHr || yours) ? t.deferredReason : null,
      deferredUntil: t.deferredUntil?.toISOString().slice(0, 10) ?? null,
      href: lifecycleTodoHref(kind, t.id),
      link: state === "DONE" ? null : taskLink({ code: t.code, requirementKeys: t.requirementKeys, employeeId: t.case.employeeId }, { employeeId: viewer.employeeId, can: viewer.can, assetsView: assets.ok }),
    }];
  });
});

/** HR: open tasks that nobody can act on: no one named, or an owner with no active login. */
export async function countUnreachableLifecycleTasks(organizationId: string): Promise<number> {
  const select = { id: true, assigneeUserId: true, ownerKind: true, ownerId: true, case: { select: { employeeId: true } } } as const;
  const where = { status: { in: OPEN }, assigneeUserId: null };
  const employee = staffOnlyEmployeeWhere();
  const [joining, leaving] = await Promise.all([
    prisma.employeeOnboardingTask.findMany({ where: { ...where, case: { organizationId, employee, status: { in: ["OPEN", "READY"] } } }, select }),
    prisma.employeeOffboardingTask.findMany({ where: { ...where, case: { organizationId, employee, status: { in: ["OPEN", "CLEARED"] } } }, select }),
  ]);
  const rows = [...joining, ...leaving].map((t) => ({ ...t, employeeId: t.case.employeeId }));
  if (rows.length === 0) return 0;
  const users = await resolveTaskUsers(organizationId, rows);
  return rows.filter((t) => users.get(t.id)!.length === 0).length;
}
