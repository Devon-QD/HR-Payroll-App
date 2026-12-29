import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { getAssetSetup } from "@/src/modules/assets/data/get-asset-categories";
import { countEvery, type CountKind } from "@/src/modules/assets/lib/count-due";
import { registerSuggestions, type RegisterKind, type RegisterSuggestion } from "@/src/modules/assets/lib/register-kinds";
import { listCategories } from "@/src/modules/inventory/data/get-inventory";

export type RegisterKindsView = {
  equipment: RegisterKind[];
  supplies: RegisterKind[];
  canChangeEquipment: boolean;
  canChangeSupplies: boolean;
  suggestions: RegisterSuggestion[];
  /** How often each register is counted, in months. */
  every: Record<string, Record<CountKind, number>>;
};

/** Kinds decide who sees what, so changing them takes the same right as in Asset setup and Stock settings. */
export const kindRights = (access: AssetAccess) => {
  const equipment = access.canEverywhere("configure_categories");
  return { equipment, supplies: equipment && access.capabilities.can("inventory.items.manage") };
};

/** What belongs to each register (the page checks manage_permissions). */
export async function getRegisterKinds(access: AssetAccess): Promise<RegisterKindsView> {
  const { organizationId } = access;
  const [setup, stock, registers, items] = await Promise.all([
    getAssetSetup(organizationId),
    listCategories(organizationId),
    prisma.assetManagementGroup.findMany({ where: { organizationId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, code: true, name: true, countSelfServeMonths: true, countSuppliesMonths: true, checkEquipmentMonths: true } }),
    prisma.inventoryItem.groupBy({ by: ["categoryId"], where: { organizationId, status: "ACTIVE" }, _count: { _all: true } }),
  ]);
  // Archived items are left out, as in the register's own total.
  const itemsIn = new Map(items.map((row) => [row.categoryId, row._count._all]));
  const equipment = setup.categories.filter((kind) => kind.isActive).map((kind) => ({ ...kind, registerId: kind.groupId ?? kind.inheritedGroupId ?? null }));
  const supplies = stock.map((kind) => ({ ...kind, registerId: kind.lookedAfterBy?.id ?? null }));
  const rights = kindRights(access);
  return {
    equipment: equipment.map((kind) => ({ id: kind.id, parentId: kind.parentId, name: kind.name, registerId: kind.registerId, count: kind.assetCount })),
    supplies: supplies.filter((kind) => kind.isActive).map((kind) => ({ id: kind.id, parentId: kind.parentId, name: kind.name, registerId: kind.registerId, count: itemsIn.get(kind.id) ?? 0, style: kind.givenOut })),
    every: Object.fromEntries(registers.map((register) => [register.id, countEvery(register)])),
    canChangeEquipment: rights.equipment,
    canChangeSupplies: rights.supplies,
    suggestions: rights.equipment ? registerSuggestions({ registers, equipment, supplies: rights.supplies ? supplies : null }) : [],
  };
}
