import { prisma } from "@/lib/prisma";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";

/**
 * True while nobody but this person has ever been able to approve a new
 * person, as on a new install. Anyone else given HR access ends it for good,
 * even if they have not signed in yet or their access was later taken away:
 * an administrator can then give access to someone, so nobody is stuck, and
 * suspending a colleague never lets anyone approve their own entries.
 */
export async function isOnlyPeopleApprover(organizationId: string, userId: string): Promise<boolean> {
  const code = DRAFT_PERMISSIONS.EMPLOYEE.approve;
  const [other, decidedByAnother] = await Promise.all([
    prisma.user.findFirst({
      where: { organizationId, id: { not: userId }, roles: { some: { role: { permissions: { some: { permission: { code } } } } } } },
      select: { id: true },
    }),
    prisma.recordDraft.findFirst({
      where: { organizationId, kind: "EMPLOYEE", status: "APPROVED", reviewedByUserId: { not: userId } },
      select: { id: true },
    }),
  ]);
  return other === null && decidedByAnother === null;
}
