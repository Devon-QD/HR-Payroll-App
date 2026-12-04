import { prisma } from "@/lib/prisma";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";

/** Active staff users with the permission codes they hold (through active roles). */
export async function permissionHolders(organizationId: string) {
  const users = await prisma.user.findMany({
    where: { organizationId, isActive: true, roles: { some: effectiveUserRoleWhere() }, ...staffOnlyUserWhere() },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      employee: { select: { workforceCategory: true } },
      roles: {
        where: effectiveUserRoleWhere(),
        select: { role: { select: { isActive: true, permissions: { select: { permission: { select: { code: true, isActive: true } } } } } } },
      },
    },
  });
  return users
    .filter((u) => !isBoardWorkforce(u.employee?.workforceCategory ?? null))
    .map((u) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`,
      codes: new Set(
        u.roles
          .filter((r) => r.role.isActive)
          .flatMap((r) => r.role.permissions.filter((p) => p.permission.isActive).map((p) => p.permission.code)),
      ),
    }));
}
