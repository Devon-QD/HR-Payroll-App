import "server-only";

import { prisma } from "@/lib/prisma";
import type { SupplyListItem } from "@/src/modules/assets/lib/all-items";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getRegister, type CategoryRow } from "@/src/modules/inventory/data/get-inventory";
import { onOrderText } from "@/src/modules/inventory/lib/on-order";
import { stockRegisterOf } from "@/src/modules/inventory/lib/stock-registers";

/** The stock this person may see, each with the register that looks after it, and the kinds it comes in. */
export async function getSupplyList(stock: InventoryAccess | null, archived = false): Promise<{ items: SupplyListItem[]; categories: CategoryRow[] }> {
  if (!stock?.can("inventory.view")) return { items: [], categories: [] };
  const within = stock.within("inventory.view");
  const [{ rows, categories, locations }, groups] = await Promise.all([
    getRegister(stock.organizationId, { archived }, within),
    prisma.assetManagementGroup.findMany({ where: { organizationId: stock.organizationId }, select: { id: true, code: true, name: true } }),
  ]);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const group = new Map(groups.map((row) => [row.id, row]));
  const place = new Map(locations.map((row) => [row.locationId, row.path]));
  return {
    categories: within ? categories.filter((category) => within.includes(category.id)) : categories,
    items: rows.map((row) => {
      const category = byId.get(row.categoryId);
      return {
        id: row.id,
        name: row.name,
        sku: row.sku,
        barcode: row.barcode,
        brand: row.brand,
        model: row.model,
        categoryId: row.categoryId,
        categoryPath: row.categoryPath,
        photoFileId: row.photoFileId,
        unit: { name: row.unit.name, plural: row.unit.plural },
        available: row.available,
        levels: row.levels,
        stock: row.stock,
        coming: row.onOrder ? onOrderText(row.onOrder, row.unit) : null,
        onTheWay: row.onTheWay,
        suggested: row.suggested,
        places: row.locations.map((at) => ({ id: at.locationId, name: place.get(at.locationId) ?? "Elsewhere" })),
        register: group.get(category?.lookedAfterBy?.id ?? "") ?? null,
        selfServe: category?.givenOut === "SELF_SERVE",
      };
    }),
  };
}

/** How many supplies each register looks after (null = none does), for the menu. Counts only, no stock figures. */
export async function countRegisterSupplies(stock: InventoryAccess | null): Promise<Map<string | null, number>> {
  const out = new Map<string | null, number>();
  if (!stock?.can("inventory.view")) return out;
  const within = stock.within("inventory.view");
  const [nodes, items] = await Promise.all([
    prisma.inventoryCategory.findMany({ where: { organizationId: stock.organizationId }, select: { id: true, parentId: true, managementGroupId: true } }),
    prisma.inventoryItem.groupBy({
      by: ["categoryId"],
      where: { organizationId: stock.organizationId, status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) },
      _count: { _all: true },
    }),
  ]);
  for (const row of items) {
    const register = stockRegisterOf(row.categoryId, nodes);
    out.set(register, (out.get(register) ?? 0) + row._count._all);
  }
  return out;
}
