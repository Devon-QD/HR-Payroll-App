/**
 * A leaver's login. Closing it never waits for equipment, pay or any other
 * clearance, and nothing here ever opens one again.
 */
import type { Prisma } from "@/generated/prisma/client";
import { assertCanManageUserAccount } from "@/src/modules/admin/lib/privilege-ceiling";
import { isDefaultAdministratorUser } from "@/src/modules/admin/lib/protected-administrator";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";

type Tx = Prisma.TransactionClient;
/** The plain client fits here too. Not a union: checking that takes gigabytes. */
type Db = Prisma.TransactionClient;
export type LoginUser = { id: string; email: string | null };

/** Why this person may not switch off that account, or null. The same protections as the Access page. */
export async function loginProblem(actorUserId: string | null, user: LoginUser, tx: Db): Promise<string | null> {
  if (isDefaultAdministratorUser(user)) return "The main administrator account can't be switched off.";
  if (user.id === actorUserId) return "You can't switch off your own account. Ask another administrator to do this step.";
  const actor = actorUserId ? await getUserCapabilities(actorUserId) : null;
  // Whoever set the day may have left too. An ordinary login still closes; an administrator's needs somebody who may.
  return assertCanManageUserAccount(actor ?? ({ isSystemAdmin: false, roleCodes: [] as string[] } as UserCapabilities), user.id, tx);
}

export function findLogin(tx: Db, of: { organizationId: string; employeeId: string }) {
  return tx.user.findFirst({ where: { employeeId: of.employeeId, organizationId: of.organizationId }, select: { id: true, email: true, isActive: true } });
}

/** End their sessions and close the account. The caller has checked `loginProblem`. Returns the user closed now, or null. */
export async function closeLogin(tx: Tx, of: { caseId: string; organizationId: string; employeeId: string }): Promise<string | null> {
  const user = await findLogin(tx, of);
  if (user) {
    if (user.isActive) await tx.user.update({ where: { id: user.id }, data: { isActive: false, status: "DISABLED", version: { increment: 1 } } });
    await revokeAllUserSessions(user.id, "account_status_changed", { db: tx });
  }
  await tx.employeeOffboardingCase.update({ where: { id: of.caseId }, data: { accessClosedAt: new Date(), accessProblem: null } });
  return user?.isActive ? user.id : null;
}

/** They were taken on again after an exit was finished. */
export async function cameBack(tx: Tx, employeeId: string, since: Date): Promise<boolean> {
  const after = { gte: since };
  return (
    (await tx.employee.count({
      where: {
        id: employeeId,
        OR: [
          { contracts: { some: { isCurrent: true, status: "ACTIVE", createdAt: after } } },
          { previousPeriods: { some: { createdAt: after } } },
          { onboardingCases: { some: { openedAt: after } } },
        ],
      },
    })) > 0
  );
}
