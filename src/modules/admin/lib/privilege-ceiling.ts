import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import {
  ADMINISTRATOR_ROLE_CODE,
  SUPER_ADMINISTRATOR_ROLE_CODE,
} from "@/src/modules/admin/lib/role-change-policy";
import { PLATFORM_ADMINISTRATOR_ROLE_CODES } from "@/src/modules/auth/lib/role-capabilities";

type DbClient = Prisma.TransactionClient | typeof prisma;

export {
  roleChangeDeniedReason,
  SUPER_ADMINISTRATOR_ROLE_CODE,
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
      role: {
        code: { in: [...PLATFORM_ADMINISTRATOR_ROLE_CODES] },
        isActive: true,
      },
    },
  });
  return count > 0;
}

async function userHoldsActiveRole(
  userId: string,
  roleCode: string,
  db: DbClient,
): Promise<boolean> {
  const count = await db.userRole.count({
    where: {
      userId,
      ...effectiveUserRoleWhere(),
      role: { code: roleCode, isActive: true },
    },
  });
  return count > 0;
}

/** Active super administrators in the organisation (bootstrap check). */
export async function countActiveSuperAdministrators(
  organizationId: string,
  db: DbClient = prisma,
): Promise<number> {
  return db.userRole.count({
    where: {
      ...effectiveUserRoleWhere(),
      user: { organizationId, isActive: true },
      role: { code: SUPER_ADMINISTRATOR_ROLE_CODE, isActive: true },
    },
  });
}

/** Message when a non-system-admin targets a system administrator account. */
export const SYSTEM_ADMIN_TARGET_DENIED =
  "Only a system administrator can change a system administrator's account.";

export const ADMINISTRATOR_TARGET_DENIED =
  "Only an administrator can change an administrator's account.";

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

  if (
    !actor.roleCodes.includes(ADMINISTRATOR_ROLE_CODE) &&
    (await userHoldsActiveRole(targetUserId, ADMINISTRATOR_ROLE_CODE, db))
  ) {
    return ADMINISTRATOR_TARGET_DENIED;
  }

  return null;
}

