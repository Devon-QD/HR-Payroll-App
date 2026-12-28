/** The inventory.* permissions (client-safe). */
export type InventoryPermission =
  | "inventory.view"
  | "inventory.cost.view"
  | "inventory.items.manage"
  | "inventory.receive"
  | "inventory.issue"
  | "inventory.request"
  | "inventory.transfer"
  | "inventory.adjust"
  | "inventory.stocktake"
  | "inventory.stocktake.approve"
  | "inventory.thresholds.manage"
  | "inventory.delete"
  | "inventory.export"
  | "inventory.audit.view"
  | "inventory.settings";
