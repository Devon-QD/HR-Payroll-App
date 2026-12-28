import "server-only";

import { prisma } from "@/lib/prisma";
import { activeGrantWhere } from "@/src/modules/assets/authz/get-asset-access";
import { getDepartmentOptions, loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { departmentPathLabel } from "@/src/modules/assets/lib/department-tree";

export type AssetGrantRow = {
  id: string;
  subject: { kind: "user" | "role" | "group" | "department"; id: string; label: string };
  actions: string[];
  organisationWide: boolean;
  categoryCodes: string[];
  locations: Array<{ id: string; label: string }>;
  groups: Array<{ id: string; label: string }>;
  departments: Array<{ id: string; label: string }>;
  effectiveFrom: string;
  effectiveUntil: string | null;
  reason: string | null;
  delegatedFromGrantId: string | null;
  createdBy: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  /** Active now (not revoked, started, not ended). */
  active: boolean;
};

export type AssetGrantOptions = {
  users: Array<{ id: string; label: string }>;
  roles: Array<{ id: string; label: string }>;
  locations: Array<{ id: string; label: string }>;
  groups: Array<{ id: string; label: string }>;
  departments: Array<{ id: string; label: string }>;
};

const name = (person: { firstName: string; lastName: string } | null) =>
  person ? `${person.firstName} ${person.lastName}`.trim() : null;

/** Every grant in the organisation, newest first (administrators only). */
export async function listAssetGrants(organizationId: string): Promise<AssetGrantRow[]> {
  const now = new Date();
  const [rows, activeIds] = await Promise.all([
    prisma.assetAccessGrant.findMany({
      where: { organizationId },
      orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      take: 500,
      select: {
        id: true,
        userId: true,
        roleId: true,
        memberGroupId: true,
        subjectDepartmentId: true,
        actions: true,
        organisationWide: true,
        categoryCodes: true,
        locationIds: true,
        managementGroupIds: true,
        departmentIds: true,
        effectiveFrom: true,
        effectiveUntil: true,
        reason: true,
        delegatedFromGrantId: true,
        createdByUserId: true,
        revokedAt: true,
        revokeReason: true,
        user: { select: { firstName: true, lastName: true, email: true } },
        role: { select: { name: true } },
        memberGroup: { select: { name: true } },
      },
    }),
    prisma.assetAccessGrant.findMany({
      where: { organizationId, ...activeGrantWhere(now) },
      select: { id: true },
    }),
  ]);

  const locationIds = [...new Set(rows.flatMap((row) => row.locationIds))];
  const creatorIds = [
    ...new Set(rows.flatMap((row) => (row.createdByUserId ? [row.createdByUserId] : []))),
  ];
  const groupIds = [...new Set(rows.flatMap((row) => row.managementGroupIds ?? []))];
  const [locations, creators, groups, departmentNodes] = await Promise.all([
    locationIds.length
      ? prisma.location.findMany({
          where: { organizationId, id: { in: locationIds } },
          select: { id: true, code: true, name: true },
        })
      : Promise.resolve([]),
    creatorIds.length
      ? prisma.user.findMany({
          where: { id: { in: creatorIds } },
          select: { id: true, firstName: true, lastName: true },
        })
      : Promise.resolve([]),
    groupIds.length
      ? prisma.assetManagementGroup.findMany({
          where: { organizationId, id: { in: groupIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    loadDepartmentNodes(organizationId),
  ]);
  const departmentIds = new Set(departmentNodes.map((d) => d.id));
  const groupLabel = new Map(groups.map((g) => [g.id, g.name]));
  const locationLabel = new Map(locations.map((l) => [l.id, `${l.code} — ${l.name}`]));
  const creatorLabel = new Map(creators.map((c) => [c.id, name(c)]));
  const active = new Set(activeIds.map((row) => row.id));

  return rows.map((row) => ({
    id: row.id,
    subject: row.userId
      ? { kind: "user", id: row.userId, label: name(row.user) ?? row.user?.email ?? "User" }
      : row.roleId
        ? { kind: "role", id: row.roleId, label: row.role?.name ?? "Role" }
        : row.subjectDepartmentId
          ? {
              kind: "department",
              id: row.subjectDepartmentId,
              label: departmentPathLabel(row.subjectDepartmentId, departmentNodes),
            }
          : {
            kind: "group",
            id: row.memberGroupId ?? "",
            label: row.memberGroup?.name ?? "Group",
          },
    actions: row.actions,
    organisationWide: row.organisationWide,
    categoryCodes: row.categoryCodes,
    locations: row.locationIds.map((id) => ({
      id,
      label: locationLabel.get(id) ?? "Removed location",
    })),
    groups: (row.managementGroupIds ?? []).map((id) => ({
      id,
      label: groupLabel.get(id) ?? "Removed group",
    })),
    departments: (row.departmentIds ?? []).map((id) => ({
      id,
      label: departmentIds.has(id) ? departmentPathLabel(id, departmentNodes) : "Removed department",
    })),
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
    reason: row.reason,
    delegatedFromGrantId: row.delegatedFromGrantId,
    createdBy: row.createdByUserId ? (creatorLabel.get(row.createdByUserId) ?? null) : null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokeReason: row.revokeReason,
    active: active.has(row.id),
  }));
}

export async function getAssetGrantOptions(organizationId: string): Promise<AssetGrantOptions> {
  const [users, roles, locations, groups, departments] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, email: true },
    }),
    prisma.role.findMany({
      where: { isActive: true, OR: [{ organizationId }, { organizationId: null }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    }),
    getLocationOptions(organizationId),
    prisma.assetManagementGroup.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    getDepartmentOptions(organizationId),
  ]);
  return {
    users: users.map((u) => ({ id: u.id, label: `${name(u)} · ${u.email}` })),
    roles: roles.map((r) => ({ id: r.id, label: `${r.name} (${r.code})` })),
    locations: locations.map((l) => ({ id: l.id, label: `${l.code} — ${l.name}` })),
    groups: groups.map((g) => ({ id: g.id, label: g.name })),
    departments: departments.map((d) => ({ id: d.id, label: d.label })),
  };
}
