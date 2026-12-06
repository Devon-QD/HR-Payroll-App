import "server-only";

import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import {
  departmentPathLabel,
  departmentRoleIsCurrent,
  departmentSubtree,
  departmentTreeOrder,
  effectiveCustodianDepartment,
  type DepartmentNode,
} from "@/src/modules/assets/lib/department-tree";

/** Every department in the organisation (inactive ones too). */
export const loadDepartmentNodes = cache(async function loadDepartmentNodes(
  organizationId: string,
): Promise<DepartmentNode[]> {
  return prisma.department.findMany({
    where: { organizationId },
    select: { id: true, parentId: true, name: true, code: true, kind: true, isActive: true },
  });
});

/**
 * Active departments as pickers show them: tree order, full path. `keepId`
 * (an asset's current department) stays listed even when inactive.
 */
export async function getDepartmentOptions(
  organizationId: string,
  keepId: string | null = null,
): Promise<Array<{ id: string; label: string; depth: number }>> {
  const nodes = await loadDepartmentNodes(organizationId);
  return departmentTreeOrder(nodes.filter((n) => n.isActive || n.id === keepId)).map((node) => ({
    id: node.id,
    // The path, because "Administration" can exist under two divisions.
    label: departmentPathLabel(node.id, nodes),
    depth: node.depth,
  }));
}

export type DepartmentRoleView = {
  id: string;
  role: string;
  employee: { id: string; name: string; employeeNumber: string };
  effectiveFrom: string;
  effectiveUntil: string | null;
  note: string | null;
  endedAt: string | null;
  endReason: string | null;
  current: boolean;
};

const roleSelect = {
  id: true,
  departmentId: true,
  role: true,
  effectiveFrom: true,
  effectiveUntil: true,
  note: true,
  endedAt: true,
  endReason: true,
  employee: { select: { id: true, firstName: true, lastName: true, employeeNumber: true } },
} as const;

function roleView(row: {
  id: string;
  role: string;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  note: string | null;
  endedAt: Date | null;
  endReason: string | null;
  employee: { id: string; firstName: string; lastName: string; employeeNumber: string };
}): DepartmentRoleView {
  return {
    id: row.id,
    role: row.role,
    employee: {
      id: row.employee.id,
      name: `${row.employee.firstName} ${row.employee.lastName}`.trim(),
      employeeNumber: row.employee.employeeNumber,
    },
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
    note: row.note,
    endedAt: row.endedAt?.toISOString() ?? null,
    endReason: row.endReason,
    current: departmentRoleIsCurrent(row),
  };
}

export type DepartmentDirectoryRow = DepartmentNode & {
  depth: number;
  path: string;
  custodians: Array<{ role: string; name: string }>;
  /** Where the custodian comes from when the department has none of its own. */
  inheritsCustodianFrom: string | null;
  /** Assets responsible to exactly this department (not archived). */
  assetCount: number;
};

/** The department tree for the assets departments page. */
export async function getDepartmentDirectory(
  organizationId: string,
  includeAssetCounts: boolean,
): Promise<DepartmentDirectoryRow[]> {
  const now = new Date();
  const [nodes, roles, counts] = await Promise.all([
    loadDepartmentNodes(organizationId),
    prisma.departmentAssetRole.findMany({
      where: {
        department: { organizationId },
        endedAt: null,
        effectiveFrom: { lte: now },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
      },
      orderBy: { effectiveFrom: "asc" },
      select: roleSelect,
    }),
    includeAssetCounts
      ? prisma.asset.groupBy({
          by: ["responsibleDepartmentId"],
          where: { organizationId, archivedAt: null, responsibleDepartmentId: { not: null } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const count = new Map(counts.map((c) => [c.responsibleDepartmentId, c._count._all]));
  const custodianHolders = new Set(roles.filter((r) => r.role === "CUSTODIAN").map((r) => r.departmentId));
  return departmentTreeOrder(nodes).map((node) => {
    const own = roles.filter((r) => r.departmentId === node.id);
    const source = custodianHolders.has(node.id)
      ? null
      : effectiveCustodianDepartment(node.id, nodes, (id) => custodianHolders.has(id));
    return {
      ...node,
      path: departmentPathLabel(node.id, nodes),
      custodians: own.map((r) => ({
        role: r.role,
        name: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
      })),
      inheritsCustodianFrom: source ? departmentPathLabel(source, nodes) : null,
      assetCount: count.get(node.id) ?? 0,
    };
  });
}

export type DepartmentAssetDetail = {
  node: DepartmentNode;
  path: string;
  costCentre: string | null;
  budgetRef: string | null;
  managerPosition: { id: string; title: string } | null;
  children: Array<{ id: string; name: string; isActive: boolean }>;
  names: Array<{ id: string; name: string; code: string | null; effectiveFrom: string; effectiveUntil: string | null; reason: string | null }>;
  roles: DepartmentRoleView[];
  inheritsCustodianFrom: { id: string; path: string } | null;
  /** Assets responsible to this department or a sub-department, inside the viewer's scope. */
  assets: Array<{ id: string; assetNumber: string; label: string; department: string }>;
};

export async function getDepartmentAssetDetail(
  organizationId: string,
  id: string,
  access: AssetAccess,
): Promise<DepartmentAssetDetail | null> {
  const nodes = await loadDepartmentNodes(organizationId);
  const node = nodes.find((n) => n.id === id);
  if (!node) return null;
  const subtree = [...departmentSubtree(id, nodes)];
  const now = new Date();
  const [row, names, roles, inheritedRoles, assets] = await Promise.all([
    prisma.department.findUniqueOrThrow({
      where: { id },
      select: {
        costCentre: true,
        budgetRef: true,
        managerPosition: { select: { id: true, title: true } },
      },
    }),
    prisma.departmentName.findMany({
      where: { departmentId: id },
      orderBy: { effectiveFrom: "asc" },
      select: { id: true, name: true, code: true, effectiveFrom: true, effectiveUntil: true, reason: true },
    }),
    prisma.departmentAssetRole.findMany({
      where: { departmentId: id },
      orderBy: [{ endedAt: { sort: "asc", nulls: "first" } }, { effectiveFrom: "desc" }],
      select: roleSelect,
    }),
    prisma.departmentAssetRole.findMany({
      where: {
        role: "CUSTODIAN",
        department: { organizationId },
        endedAt: null,
        effectiveFrom: { lte: now },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
      },
      select: { departmentId: true },
    }),
    prisma.asset.findMany({
      where: {
        AND: [
          { organizationId, archivedAt: null, responsibleDepartmentId: { in: subtree } },
          access.where("view"),
        ],
      },
      orderBy: { assetNumber: "asc" },
      take: 200,
      select: {
        id: true,
        assetNumber: true,
        manufacturer: true,
        modelName: true,
        assetType: true,
        responsibleDepartmentId: true,
      },
    }),
  ]);
  const holders = new Set(inheritedRoles.map((r) => r.departmentId));
  const source = holders.has(id) ? null : effectiveCustodianDepartment(id, nodes, (d) => holders.has(d));
  return {
    node,
    path: departmentPathLabel(id, nodes),
    costCentre: row.costCentre,
    budgetRef: row.budgetRef,
    managerPosition: row.managerPosition,
    children: departmentTreeOrder(nodes.filter((n) => n.parentId === id)).map((n) => ({
      id: n.id,
      name: n.name,
      isActive: n.isActive,
    })),
    names: names.map((n) => ({
      id: n.id,
      name: n.name,
      code: n.code,
      effectiveFrom: n.effectiveFrom.toISOString(),
      effectiveUntil: n.effectiveUntil?.toISOString() ?? null,
      reason: n.reason,
    })),
    roles: roles.map(roleView),
    inheritsCustodianFrom: source ? { id: source, path: departmentPathLabel(source, nodes) } : null,
    assets: assets.map((asset) => ({
      id: asset.id,
      assetNumber: asset.assetNumber,
      label: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetType,
      department: asset.responsibleDepartmentId ? departmentPathLabel(asset.responsibleDepartmentId, nodes) : "",
    })),
  };
}

/** Active employees for the custodian picker. */
export async function getCustodianCandidates(
  organizationId: string,
): Promise<Array<{ id: string; label: string }>> {
  const rows = await prisma.employee.findMany({
    // Custodians are staff; Board members hold assets but do not keep departments' registers.
    where: {
      organizationId,
      isArchived: false,
      employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      ...staffOnlyEmployeeWhere(),
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: { id: true, firstName: true, lastName: true, employeeNumber: true },
  });
  return rows.map((e) => ({ id: e.id, label: `${e.firstName} ${e.lastName} · ${e.employeeNumber}` }));
}
