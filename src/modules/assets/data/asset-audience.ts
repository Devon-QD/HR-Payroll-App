import { prisma } from "@/lib/prisma";
import { isAssetAction, type AssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  canActOnAsset,
  expandDepartmentIds,
  type AssetGrant,
  type AssetScopeFacts,
} from "@/src/modules/assets/authz/asset-scope";
import {
  activeGrantWhere,
  activeMembershipWhere,
  loadAssetGroupIndex,
  worksHereWhere,
} from "@/src/modules/assets/authz/get-asset-access";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { staffOnlyEmployeeWhere, staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";

export type AudienceUser = { id: string; email: string; firstName: string; lastName: string };

const userSelect = { id: true, email: true, firstName: true, lastName: true } as const;

/** Sign-ins of the people working in these departments and the ones under them. */
export async function usersInDepartments(organizationId: string, departmentIds: readonly string[]): Promise<Array<AudienceUser & { departmentId: string | null }>> {
  if (departmentIds.length === 0) return [];
  const users = await prisma.user.findMany({
    where: {
      organizationId,
      isActive: true,
      employee: { is: { organizationId, departmentId: { in: [...departmentIds] }, ...worksHereWhere(), ...staffOnlyEmployeeWhere() } },
    },
    select: { ...userSelect, employee: { select: { departmentId: true } } },
  });
  return users.map(({ employee, ...user }) => ({ ...user, departmentId: employee?.departmentId ?? null }));
}

/** Access given now, each with the people it reaches. */
export async function loadGrantUsers(organizationId: string) {
  const now = new Date();
  const active = activeGrantWhere(now);
  const [rows, index] = await Promise.all([
    prisma.assetAccessGrant.findMany({
      where: { organizationId, ...active, AND: [{ OR: [{ delegatedFromGrantId: null }, { delegatedFrom: active }] }] },
      select: {
        id: true,
        userId: true,
        roleId: true,
        memberGroupId: true,
        subjectDepartmentId: true,
        subjectDepartment: { select: { isActive: true } },
        actions: true,
        organisationWide: true,
        categoryCodes: true,
        locationIds: true,
        managementGroupIds: true,
        departmentIds: true,
      },
    }),
    loadAssetGroupIndex(organizationId),
  ]);
  const ids = (key: "userId" | "roleId" | "memberGroupId") => [...new Set(rows.flatMap((row) => row[key] ?? []))];
  const roleIds = ids("roleId");
  const groupIds = ids("memberGroupId");
  const subjectDepartments = [
    ...new Set(rows.flatMap((row) => (row.subjectDepartmentId && row.subjectDepartment?.isActive ? [row.subjectDepartmentId] : []))),
  ];
  const [named, holders, members, inDepartments] = await Promise.all([
    prisma.user.findMany({ where: { organizationId, isActive: true, id: { in: ids("userId") }, ...staffOnlyUserWhere() }, select: userSelect }),
    prisma.user.findMany({
      where: { organizationId, isActive: true, roles: { some: { ...effectiveUserRoleWhere(), roleId: { in: roleIds }, role: { isActive: true } } } },
      select: { ...userSelect, roles: { where: { ...effectiveUserRoleWhere(), roleId: { in: roleIds } }, select: { roleId: true } } },
    }),
    prisma.assetGroupMember.findMany({
      where: { groupId: { in: groupIds }, ...activeMembershipWhere(now), user: { isActive: true, organizationId } },
      select: { groupId: true, user: { select: userSelect } },
    }),
    usersInDepartments(organizationId, expandDepartmentIds(subjectDepartments, index)),
  ]);

  const grants = rows.map((row) => {
    const grant: AssetGrant = {
      id: row.id,
      source: row.userId ? "user" : row.roleId ? "role" : row.subjectDepartmentId ? "department" : "group",
      actions: row.actions.filter(isAssetAction),
      organisationWide: row.organisationWide,
      categoryCodes: row.categoryCodes,
      locationIds: row.locationIds,
      managementGroupIds: row.managementGroupIds,
      departmentIds: row.departmentIds,
    };
    const within = row.subjectDepartmentId && row.subjectDepartment?.isActive ? new Set(expandDepartmentIds([row.subjectDepartmentId], index)) : null;
    const users: AudienceUser[] = row.userId
      ? named.filter((user) => user.id === row.userId)
      : row.roleId
        ? holders.filter((user) => user.roles.some((role) => role.roleId === row.roleId))
        : row.memberGroupId
          ? members.filter((member) => member.groupId === row.memberGroupId).map((member) => member.user)
          : inDepartments.filter((user) => user.departmentId !== null && within?.has(user.departmentId));
    return { grant, users };
  });

  return { grants, index };
}

/**
 * For jobs and notifications (no session): who may do something to a given
 * asset through access given to them, their role, group or department. Role
 * permissions (assets.manage) are not included; callers already ask for those.
 */
export async function loadAssetAudience(organizationId: string): Promise<(action: AssetAction, asset: AssetScopeFacts) => AudienceUser[]> {
  const { grants, index } = await loadGrantUsers(organizationId);
  return (action, asset) => {
    const found = new Map<string, AudienceUser>();
    for (const { grant, users } of grants) {
      if (!canActOnAsset([grant], action, asset, index)) continue;
      for (const { id, email, firstName, lastName } of users) found.set(id, { id, email, firstName, lastName });
    }
    return [...found.values()];
  };
}
