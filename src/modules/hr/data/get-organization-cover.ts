import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { CoverDirectory } from "@/src/modules/hr/lib/organization-cover";

/**
 * Each person's backup approver, the people who can be chosen, and who is
 * away today. Feeds the approval paths on the Organization page.
 */
export async function getOrganizationCover(): Promise<CoverDirectory | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;

  const today = todayIsoDate();
  const todayDate = new Date(`${today}T00:00:00.000Z`);

  const [users, backupRows, awayRequests] = await Promise.all([
    prisma.user.findMany({
      where: {
        organizationId,
        isActive: true,
        OR: [{ employee: null }, { employee: staffOnlyEmployeeWhere() }],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employee: {
          select: {
            id: true,
            employmentStatus: true,
            preferredName: true,
            firstName: true,
            lastName: true,
            position: { select: { title: true } },
          },
        },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    prisma.workflowBackupApprover.findMany({
      where: { organizationId, revokedAt: null, OR: [{ workflowKey: null }, { workflowKey: "leave" }] },
      orderBy: { createdAt: "desc" },
      select: { subjectEmployeeId: true, backupUserId: true },
    }),
    prisma.leaveRequest.findMany({
      where: {
        organizationId,
        status: { in: ["APPROVED", "RECEIVED"] },
        startDate: { lte: todayDate },
        endDate: { gte: todayDate },
        employee: staffOnlyEmployeeWhere(),
      },
      select: { employee: { select: { user: { select: { id: true } } } } },
    }),
  ]);

  const people = users.map((user) => {
    const employee = user.employee;
    const name = employee
      ? `${employee.preferredName ?? employee.firstName} ${employee.lastName}`
      : `${user.firstName} ${user.lastName}`;
    return {
      userId: user.id,
      name,
      employeeId: employee?.id ?? null,
      positionTitle: employee?.position?.title ?? null,
    };
  });

  const userIdByEmployeeId: Record<string, string> = {};
  for (const user of users) {
    if (user.employee) userIdByEmployeeId[user.employee.id] = user.id;
  }

  const away = new Set<string>();
  for (const request of awayRequests) {
    const id = request.employee.user?.id;
    if (id) away.add(id);
  }
  for (const user of users) {
    if (user.employee?.employmentStatus === "ON_LEAVE") away.add(user.id);
  }

  // One backup per person: the newest wins, as in the engine.
  const backups: Record<string, string> = {};
  for (const row of backupRows) {
    if (!backups[row.subjectEmployeeId]) backups[row.subjectEmployeeId] = row.backupUserId;
  }

  return {
    today,
    people,
    userIdByEmployeeId,
    backups,
    awayUserIds: [...away],
  };
}
