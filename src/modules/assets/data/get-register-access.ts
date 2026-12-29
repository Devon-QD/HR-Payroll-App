import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { expandDepartmentIds } from "@/src/modules/assets/authz/asset-scope";
import { activeGrantWhere, activeMembershipWhere } from "@/src/modules/assets/authz/get-asset-access";
import { usersInDepartments } from "@/src/modules/assets/data/asset-audience";
import { getAssetRegisters, NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { getDepartmentOptions, loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { getLeavingManagers } from "@/src/modules/assets/data/get-leaving-managers";
import { registerLevelOf, type RegisterLevel, simpleRegisterGrant } from "@/src/modules/assets/lib/asset-registers";
import { ASSET_GROUP_MEMBER_ROLE_LABELS, isAssetGroupMemberRole } from "@/src/modules/assets/lib/asset-groups";
import { registerCover } from "@/src/modules/assets/lib/register-cover";
import { departmentPathLabel } from "@/src/modules/assets/lib/department-tree";
import { isoDateInTimeZone } from "@/src/lib/today";
import { findUserIdsWithAllPermissions, findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { STOCK_LEVEL_PERMISSIONS, stockRegisterOf } from "@/src/modules/inventory/lib/stock-registers";
import { staffOnlyUserWhere } from "@/src/modules/hr/lib/staff-only";

export type RegisterAccessLine = {
  grantId: string;
  kind: "department" | "user";
  id: string;
  name: string;
  /** "6 people", or the person's department. */
  detail: string;
  level: RegisterLevel;
};

export type RegisterListedPerson = {
  memberId: string;
  userId: string;
  name: string;
  as: string;
  /** Older access given to "group members" reaches them. */
  hasAccess: boolean;
  /** They can be given the register here (a current member of staff with a sign-in). */
  canGive: boolean;
};

export type RegisterAccessCard = {
  id: string;
  code: string;
  name: string;
  assets: number;
  categories: number;
  /** Kinds of stock it looks after, and the items in them. */
  stockKinds: number;
  stockItems: number;
  lines: RegisterAccessLine[];
  /** People recorded for it before registers were given out, who have not been given it. */
  listed: RegisterListedPerson[];
  /** People who manage it for a while, now or soon (days as YYYY-MM-DD, both included). */
  cover: { grantId: string; name: string; from: string; until: string; started: boolean }[];
  /** Everyone who manages it is leaving. */
  leaving: { names: string[]; lastDay: string } | null;
  /** Access to this register that only the full list shows (a role, some places, an end date). */
  otherCount: number;
};

export type RegisterSubjectOption = { id: string; name: string; detail: string };

export type RegisterAccessView = {
  registers: RegisterAccessCard[];
  departments: RegisterSubjectOption[];
  people: RegisterSubjectOption[];
  /** People whose role, or access to every asset, already covers every register. */
  fullAccess: Array<{ id: string; name: string; may: string }>;
  /** What a person's role already covers on every register, assets and stock both. */
  roleCovers: Record<string, RegisterLevel>;
  /** Assets in no register. */
  loose: number;
  today: string;
};

const people = (count: number) => (count === 0 ? "Nobody with a sign-in yet" : `${count} ${count === 1 ? "person" : "people"}`);
const fullName = (user: { firstName: string; lastName: string }) => `${user.firstName} ${user.lastName}`.trim();

/** What access to every asset lets a person do, in a word or two. */
function everywhereLabel(actions: string[]): string {
  if (registerLevelOf(actions) === "MANAGE") return "Manage";
  if (actions.includes("edit")) return "View and edit";
  return actions.includes("view_cost") ? "View, with cost" : "View only";
}

/** Everything the Who manages what page shows (the page checks manage_permissions). */
export async function getRegisterAccess(access: AssetAccess): Promise<RegisterAccessView> {
  const { organizationId, groups: index } = access;
  const now = new Date();
  const [registers, groups, grants, nodes, departmentOptions, users, managers, viewers, coming, leaving, members, stockNodes, stockItems, roleManages, roleViews] = await Promise.all([
    getAssetRegisters(access, undefined),
    prisma.assetManagementGroup.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true },
    }),
    prisma.assetAccessGrant.findMany({
      where: { organizationId, ...activeGrantWhere(now) },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        userId: true,
        roleId: true,
        subjectDepartmentId: true,
        actions: true,
        organisationWide: true,
        categoryCodes: true,
        locationIds: true,
        managementGroupIds: true,
        departmentIds: true,
        effectiveUntil: true,
        delegatedFromGrantId: true,
        memberGroupId: true,
      },
    }),
    loadDepartmentNodes(organizationId),
    getDepartmentOptions(organizationId),
    prisma.user.findMany({
      where: { organizationId, isActive: true, ...staffOnlyUserWhere() },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, employee: { select: { department: { select: { name: true } } } } },
    }),
    findUsersWithPermission(organizationId, "assets.manage"),
    findUsersWithPermission(organizationId, "assets.view"),
    // Cover, also when it has not started yet.
    prisma.assetAccessGrant.findMany({ where: { organizationId, revokedAt: null, userId: { not: null }, effectiveUntil: { gt: now } }, orderBy: { effectiveFrom: "asc" } }),
    getLeavingManagers(access),
    prisma.assetGroupMember.findMany({
      where: { group: { organizationId }, user: { isActive: true }, ...activeMembershipWhere(now) },
      orderBy: { createdAt: "asc" },
      select: { id: true, groupId: true, userId: true, memberRole: true, user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.inventoryCategory.findMany({ where: { organizationId, isActive: true }, select: { id: true, parentId: true, managementGroupId: true } }),
    prisma.inventoryItem.groupBy({ by: ["categoryId"], where: { organizationId, status: "ACTIVE" }, _count: { _all: true } }),
    findUserIdsWithAllPermissions(organizationId, ["assets.manage", ...STOCK_LEVEL_PERMISSIONS.MANAGE]),
    findUserIdsWithAllPermissions(organizationId, ["assets.view", ...STOCK_LEVEL_PERMISSIONS.VIEW]),
  ]);
  const signedIn = await usersInDepartments(organizationId, nodes.map((node) => node.id));
  const headcount = (departmentId: string) => {
    const within = new Set(expandDepartmentIds([departmentId], index));
    return signedIn.filter((user) => user.departmentId !== null && within.has(user.departmentId)).length;
  };
  const personOptions = users.map((user) => ({ id: user.id, name: fullName(user), detail: user.employee?.department?.name ?? "No department" }));
  const personById = new Map(personOptions.map((person) => [person.id, person]));

  const lines = new Map<string, RegisterAccessLine[]>();
  const cover = new Map<string, RegisterAccessCard["cover"]>();
  for (const grant of coming) {
    const covers = registerCover({ ...grant, subjectKind: "user" });
    const person = personById.get(grant.userId ?? "");
    if (!covers || !person) continue;
    const line = { grantId: grant.id, name: person.name, from: isoDateInTimeZone(grant.effectiveFrom), until: isoDateInTimeZone(grant.effectiveUntil!), started: grant.effectiveFrom <= now };
    cover.set(covers.groupId, [...(cover.get(covers.groupId) ?? []), line]);
  }
  const others = new Map<string, number>();
  const everywhere = new Map<string, string>();
  for (const grant of grants) {
    const kind = grant.userId ? "user" : grant.roleId ? "role" : grant.subjectDepartmentId ? "department" : "group";
    const simple = simpleRegisterGrant({ ...grant, subjectKind: kind });
    const person = grant.userId ? personById.get(grant.userId) : undefined;
    if (simple && grant.subjectDepartmentId) {
      const line: RegisterAccessLine = {
        grantId: grant.id,
        kind: "department",
        id: grant.subjectDepartmentId,
        name: departmentPathLabel(grant.subjectDepartmentId, nodes),
        detail: people(headcount(grant.subjectDepartmentId)),
        level: simple.level,
      };
      lines.set(simple.groupId, [...(lines.get(simple.groupId) ?? []), line]);
    } else if (simple && person) {
      const line: RegisterAccessLine = { grantId: grant.id, kind: "user", ...person, level: simple.level };
      lines.set(simple.groupId, [...(lines.get(simple.groupId) ?? []), line]);
    } else if (person && registerCover({ ...grant, subjectKind: kind })) {
      // Listed as cover.
    } else if (grant.organisationWide && person) {
      if (grant.actions.includes("view")) everywhere.set(person.id, everywhereLabel([...grant.actions]));
    } else {
      const covered = grant.organisationWide ? groups.map((group) => group.id) : grant.managementGroupIds;
      for (const groupId of covered) others.set(groupId, (others.get(groupId) ?? 0) + 1);
    }
  }

  const itemsIn = new Map(stockItems.map((row) => [row.categoryId, row._count._all]));
  const stockOf = (groupId: string) => stockNodes.filter((node) => stockRegisterOf(node.id, stockNodes) === groupId);
  const groupsWithAccess = new Set(grants.flatMap((grant) => grant.memberGroupId ?? []));
  const listedFor = (groupId: string): RegisterListedPerson[] =>
    members
      .filter((member) => member.groupId === groupId)
      .map((member) => ({
        memberId: member.id,
        userId: member.userId,
        name: fullName(member.user),
        as: isAssetGroupMemberRole(member.memberRole) ? ASSET_GROUP_MEMBER_ROLE_LABELS[member.memberRole] : member.memberRole,
        hasAccess: groupsWithAccess.has(groupId),
        canGive: personById.has(member.userId),
      }))
      // Once given the register, the list above says it.
      .filter((person) => person.hasAccess || !(lines.get(groupId) ?? []).some((line) => line.kind === "user" && line.id === person.userId));

  const count = new Map(registers.tabs.map((tab) => [tab.id, tab.count]));
  const full = new Map<string, { id: string; name: string; may: string }>();
  for (const user of viewers) full.set(user.id, { id: user.id, name: fullName(user), may: "View, with cost" });
  for (const [id, may] of everywhere) full.set(id, { id, name: personById.get(id)?.name ?? "", may });
  for (const user of managers) full.set(user.id, { id: user.id, name: fullName(user), may: "Manage" });

  return {
    registers: groups.map((group) => ({
      id: group.id,
      code: group.code,
      name: group.name,
      assets: count.get(group.id) ?? 0,
      categories: [...index.definitionGroups.values()].filter((groupId) => groupId === group.id).length,
      stockKinds: stockOf(group.id).length,
      stockItems: stockOf(group.id).reduce((sum, node) => sum + (itemsIn.get(node.id) ?? 0), 0),
      listed: listedFor(group.id),
      lines: (lines.get(group.id) ?? []).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)),
      cover: cover.get(group.id) ?? [],
      leaving: leaving.get(group.id) ?? null,
      otherCount: others.get(group.id) ?? 0,
    })),
    departments: departmentOptions.map((option) => ({ id: option.id, name: option.label, detail: people(headcount(option.id)) })),
    people: personOptions,
    fullAccess: [...full.values()].sort((a, b) => a.name.localeCompare(b.name)),
    roleCovers: Object.fromEntries([...roleViews.map((id) => [id, "VIEW"] as const), ...roleManages.map((id) => [id, "MANAGE"] as const)]),
    loose: count.get(NO_REGISTER) ?? 0,
    today: isoDateInTimeZone(now),
  };
}
