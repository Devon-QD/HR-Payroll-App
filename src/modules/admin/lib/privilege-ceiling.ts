import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { SYSTEM_ADMINISTRATOR_ROLE_CODE } from "@/src/modules/admin/lib/role-change-policy";

type DbClient = Prisma.TransactionClient | typeof prisma;

export {
  roleChangeDeniedReason,
  SYSTEM_ADMINISTRATOR_ROLE_CODE,
} from "@/src/modules/admin/lib/role-change-policy";

/**
 * Privilege ceiling for identity administration.
 *
 * Holding `identity.user.update` / `identity.role.manage` lets an admin manage
 * ordinary users — it must not let them become (or take over) a system
 * administrator, or grant permissions they don't hold themselves.
 */
export async function userHoldsSystemAdministrator(
  userId: string,
  db: DbClient = prisma,
): Promise<boolean> {
  const count = await db.userRole.count({
    where: {
      userId,
      ...effectiveUserRoleWhere(),
      role: { code: SYSTEM_ADMINISTRATOR_ROLE_CODE, isActive: true },
    },
  });
  return count > 0;
}

/** Message when a non-system-admin targets a system administrator account. */
export const SYSTEM_ADMIN_TARGET_DENIED =
  "Only a system administrator can change a system administrator's account.";

export async function assertCanManageUserAccount(
  actor: UserCapabilities,
  targetUserId: string,
  db: DbClient = prisma,
): Promise<string | null> {
  if (actor.isSystemAdmin) {
    return null;
  }

  if (await userHoldsSystemAdministrator(targetUserId, db)) {
    return SYSTEM_ADMIN_TARGET_DENIED;
  }

  return null;
}

