import { prisma } from "@/lib/prisma";

/** How long the line stays after the last joining task. */
const DAYS = 14;

/**
 * The teams that helped someone join, while it is still news: the departments
 * the tasks belonged to, and those of the people who did them. Teams only,
 * never who was quick or slow.
 */
export async function getFullySetUp(organizationId: string, employeeId: string): Promise<{ teams: string[] } | null> {
  const done = await prisma.employeeOnboardingCase.findFirst({
    where: { organizationId, employeeId, status: "COMPLETED", completedAt: { gte: new Date(Date.now() - DAYS * 86_400_000) } },
    orderBy: { completedAt: "desc" },
    select: {
      tasks: {
        where: { status: "COMPLETED" },
        select: { ownerKind: true, ownerId: true, completedBy: { select: { employee: { select: { id: true, department: { select: { name: true } } } } } } },
      },
    },
  });
  if (!done) return null;
  const ownerIds = done.tasks.flatMap((task) => (task.ownerKind === "DEPARTMENT" && task.ownerId ? [task.ownerId] : []));
  const owners = ownerIds.length > 0 ? await prisma.department.findMany({ where: { organizationId, id: { in: ownerIds } }, select: { name: true } }) : [];
  const helpers = done.tasks.flatMap((task) => {
    const helper = task.completedBy?.employee;
    return helper && helper.id !== employeeId && helper.department ? [helper.department.name] : [];
  });
  return { teams: [...new Set([...owners.map((owner) => owner.name), ...helpers])].sort((a, b) => a.localeCompare(b)) };
}
