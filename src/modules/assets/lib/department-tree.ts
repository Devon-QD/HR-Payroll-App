/**
 * Department hierarchy and asset contacts (asset platform slice 1d). Pure and
 * client-safe.
 *
 * A department keeps its id through renames (history in DepartmentName), so
 * assets, grants and custody stay attached. Deactivating or restructuring a
 * department never moves assets; that is always an explicit transfer.
 */
import {
  locationAncestry,
  locationPathLabel,
  locationSubtree,
  locationTreeOrder,
  locationWouldCreateCycle,
  type TreeNode,
} from "@/src/modules/assets/lib/location-tree";

export const DEPARTMENT_KINDS = ["DIVISION", "DEPARTMENT", "UNIT", "SECTION", "TEAM"] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

export const DEPARTMENT_KIND_LABELS: Record<DepartmentKind, string> = {
  DIVISION: "Division",
  DEPARTMENT: "Department",
  UNIT: "Unit",
  SECTION: "Section",
  TEAM: "Team",
};

export function isDepartmentKind(value: string): value is DepartmentKind {
  return (DEPARTMENT_KINDS as readonly string[]).includes(value);
}

export const DEPARTMENT_ASSET_ROLES = ["CUSTODIAN", "ALTERNATE", "ASSET_OFFICER", "TECH_AUTHORITY"] as const;
export type DepartmentAssetRoleCode = (typeof DEPARTMENT_ASSET_ROLES)[number];

/** Contacts: who to ask about a department's assets. They give no access; registers do. */
export const DEPARTMENT_ASSET_ROLE_LABELS: Record<DepartmentAssetRoleCode, string> = {
  CUSTODIAN: "Custodian",
  ALTERNATE: "Alternate custodian",
  ASSET_OFFICER: "Day-to-day contact",
  TECH_AUTHORITY: "Technical contact",
};

export function isDepartmentAssetRole(value: string): value is DepartmentAssetRoleCode {
  return (DEPARTMENT_ASSET_ROLES as readonly string[]).includes(value);
}

export type DepartmentNode = TreeNode & {
  code: string | null;
  kind: string | null;
  isActive: boolean;
};

export const departmentAncestry = <T extends TreeNode>(id: string, nodes: readonly T[]) =>
  locationAncestry(id, nodes);
export const departmentPathLabel = (id: string, nodes: readonly TreeNode[]) => locationPathLabel(id, nodes);
export const departmentSubtree = (id: string, nodes: readonly TreeNode[]) => locationSubtree(id, nodes);
export const departmentTreeOrder = <T extends TreeNode>(nodes: readonly T[]) => locationTreeOrder(nodes);
export const departmentWouldCreateCycle = (id: string, parentId: string | null, nodes: readonly TreeNode[]) =>
  locationWouldCreateCycle(id, parentId, nodes);

/** Why `parentId` cannot hold department `id`, or null when it can. */
export function departmentParentBlocker(
  id: string | null,
  parentId: string | null,
  nodes: readonly DepartmentNode[],
): string | null {
  if (!parentId) return null;
  const parent = nodes.find((n) => n.id === parentId);
  if (!parent) return "We couldn't find the department you chose for it to sit inside. It may have been removed — refresh the page and choose again.";
  if (id && departmentWouldCreateCycle(id, parentId, nodes)) {
    return "A department cannot sit inside itself or one of its own sub-departments.";
  }
  if (!parent.isActive) return "Choose an active department to sit inside.";
  return null;
}

export type DepartmentRoleRow = {
  role: string;
  effectiveFrom: Date | string;
  effectiveUntil: Date | string | null;
  endedAt: Date | string | null;
};

/** In force on the date: started, not ended, not past its end date. */
export function departmentRoleIsCurrent(row: DepartmentRoleRow, at: Date = new Date()): boolean {
  const now = at.getTime();
  if (row.endedAt !== null) return false;
  if (new Date(row.effectiveFrom).getTime() > now) return false;
  return row.effectiveUntil === null || new Date(row.effectiveUntil).getTime() > now;
}

/**
 * Who answers for a department's assets: its own current custodian, else
 * the nearest parent's (a team without one falls back to its section, and
 * so on). Returns the department that supplied it, or null.
 */
export function effectiveCustodianDepartment(
  id: string,
  nodes: readonly DepartmentNode[],
  hasCurrentCustodian: (departmentId: string) => boolean,
): string | null {
  const chain = departmentAncestry(id, nodes).reverse();
  return chain.find((node) => hasCurrentCustodian(node.id))?.id ?? null;
}

/** What blocks deleting a department in HR (the tree and asset links). */
export function departmentDeleteBlocker(counts: {
  children: number;
  assetRoles: number;
  assets: number;
  grants: number;
}): string | null {
  if (counts.children > 0) return "Move or delete its sub-departments first.";
  if (counts.assets > 0) return "Assets are recorded against this department. Transfer them first, or deactivate it instead.";
  if (counts.assetRoles > 0) return "This department has asset custodian history. Deactivate it instead.";
  if (counts.grants > 0) return "Asset access grants name this department. Change or revoke them first.";
  return null;
}
