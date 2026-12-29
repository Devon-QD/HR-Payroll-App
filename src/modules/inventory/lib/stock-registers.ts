/**
 * Stock and the registers: each kind of stock may be looked after by an
 * asset register (ICT looks after toner). People given access to that
 * register then reach its stock, and only its stock. Client-safe and pure.
 */
import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";

/** The categories a person is limited to; null = all stock. */
export type Within = readonly string[] | null;

export type StockCategoryNode = { id: string; parentId: string | null; managementGroupId: string | null };

/**
 * What each register level opens on the register's stock. Cost is left out of
 * VIEW, as for assets. MANAGE is the whole stock job; adding new items and
 * changing the stock settings are shared by every register, so they stay with the role.
 */
export const STOCK_LEVEL_PERMISSIONS = {
  VIEW: ["inventory.view"],
  MANAGE: ["inventory.view", "inventory.cost.view", "inventory.receive", "inventory.issue", "inventory.transfer", "inventory.adjust", "inventory.stocktake", "inventory.stocktake.approve", "inventory.thresholds.manage"],
} as const satisfies Record<string, readonly InventoryPermission[]>;

/** The register looking after a category: its own, else its nearest parent's. */
export function stockRegisterOf(categoryId: string, nodes: readonly StockCategoryNode[]): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  let current = byId.get(categoryId);
  while (current && !seen.has(current.id)) {
    if (current.managementGroupId) return current.managementGroupId;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return null;
}

type RegisterGrant = {
  source: string;
  actions: readonly string[];
  categoryCodes: readonly string[];
  locationIds: readonly string[];
  managementGroupIds: readonly string[];
  departmentIds: readonly string[];
};

/**
 * The registers a person was given as a whole, by level. Access from their
 * role is left out (stock has its own role permissions), and so is access
 * narrowed to some places, departments or categories: stock has none of those.
 */
export function wholeRegisters(grants: readonly RegisterGrant[]): { view: Set<string>; manage: Set<string> } {
  const view = new Set<string>();
  const manage = new Set<string>();
  for (const grant of grants) {
    if (grant.source === "permission" || grant.categoryCodes.length + grant.locationIds.length + grant.departmentIds.length > 0) continue;
    if (!grant.actions.includes("view")) continue;
    const manages = REGISTER_LEVEL_ACTIONS.MANAGE.every((action) => grant.actions.includes(action));
    for (const id of grant.managementGroupIds) {
      view.add(id);
      if (manages) manage.add(id);
    }
  }
  return { view, manage };
}

/** Per stock permission, the categories the person's registers open. */
export function registerStockScope(grants: readonly RegisterGrant[], nodes: readonly StockCategoryNode[]): ReadonlyMap<InventoryPermission, readonly string[]> {
  const registers = wholeRegisters(grants);
  const inside = (ids: ReadonlySet<string>) =>
    nodes.filter((node) => {
      const register = stockRegisterOf(node.id, nodes);
      return register !== null && ids.has(register);
    }).map((node) => node.id);
  const out = new Map<InventoryPermission, readonly string[]>();
  const viewed = inside(registers.view);
  if (viewed.length > 0) for (const permission of STOCK_LEVEL_PERMISSIONS.VIEW) out.set(permission, viewed);
  const managed = inside(registers.manage);
  if (managed.length > 0) {
    for (const permission of STOCK_LEVEL_PERMISSIONS.MANAGE) if (!out.has(permission)) out.set(permission, managed);
  }
  return out;
}

export const isWithin = (within: Within, categoryId: string) => within === null || within.includes(categoryId);

/** Both limits together: the wider one when either has none. */
export function unionWithin(a: Within, b: Within): Within {
  return a === null || b === null ? null : [...new Set([...a, ...b])];
}
