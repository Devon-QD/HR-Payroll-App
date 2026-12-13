import { prisma } from "@/lib/prisma";
import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { isSettled } from "@/src/core/lifecycle/requirements";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getMyLifecycleTasks } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import { selfServiceLink, type TaskLink } from "@/src/modules/hr/lib/lifecycle-task-links";

export type MySetUp = {
  startDate: string | null;
  items: { id: string; label: string; done: boolean; detail: string | null; link: TaskLink | null }[];
};

/**
 * What the employee still has to do while they are joining, from the same
 * records HR sees. Only their own part: what waits on HR, payroll or ICT is
 * not theirs to chase, so it is left out.
 */
export async function getMySetUp(employeeId: string): Promise<MySetUp | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const open = await prisma.employeeOnboardingCase.findFirst({
    where: { employeeId, organizationId, status: { in: ["OPEN", "READY"] } },
    orderBy: { openedAt: "desc" },
    select: { id: true, confirmedStartDate: true, proposedStartDate: true, tasks: { where: { ownerKind: "EMPLOYEE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, status: true, requirementKeys: true } } },
  });
  if (!open) return null;
  const [readiness, mine] = await Promise.all([getEmployeeReadiness(organizationId, employeeId), getMyLifecycleTasks()]);
  if (!readiness || readiness.leaving) return null;
  const facts = readiness.facts.filter((f) => f.waitingOn === "EMPLOYEE" && f.state !== "UNKNOWN" && f.state !== "NOT_APPLICABLE");
  const items = [
    ...facts.map((f) => {
      const done = isSettled(f);
      return { id: f.key, label: f.label, done, detail: done ? null : f.reason, link: done ? null : selfServiceLink(f.key) };
    }),
    ...open.tasks
      // Already listed above, from the module that owns it.
      .filter((t) => !t.requirementKeys.some((key) => facts.some((f) => f.key === key)))
      .map((t) => {
        const task = mine.find((m) => m.id === t.id);
        const done = t.status === "COMPLETED" || t.status === "SKIPPED";
        return { id: t.id, label: t.label, done, detail: !done && task?.state === "WAITING" ? "You have done your part. HR has to check it." : null, link: !done && task ? { label: "Open", href: task.href } : null };
      }),
  ];
  if (items.length === 0 || items.every((i) => i.done)) return null;
  return { startDate: (open.confirmedStartDate ?? open.proposedStartDate)?.toISOString().slice(0, 10) ?? null, items };
}
