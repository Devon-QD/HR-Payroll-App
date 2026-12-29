import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { getRegistrationCategories } from "@/src/modules/assets/data/get-asset-categories";
import type { AddChoice, EquipmentChoice, ItemChoice, SuppliesChoice } from "@/src/modules/assets/lib/add-anything";
import { loadAssetListChoices } from "@/src/modules/assets/services/asset-list";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { listCategories } from "@/src/modules/inventory/data/get-inventory";
import { getMovementOptions } from "@/src/modules/inventory/data/get-movements";
import { isWithin } from "@/src/modules/inventory/lib/stock-registers";

export type AddOptions = {
  choices: AddChoice[];
  /** Places for equipment, by the name the list saver reads. */
  places: string[];
  storeRooms: { id: string; label: string; isDefault: boolean }[];
  suppliers: { id: string; name: string }[];
  makes: string[];
  canEquipment: boolean;
  canReceive: boolean;
  canNewItem: boolean;
  showCost: boolean;
};

/** Everything "What came in?" can find, limited to what this person may add to. */
export async function getAddOptions(organizationId: string, access: AssetAccess | null, stock: InventoryAccess | null): Promise<AddOptions> {
  const canEquipment = Boolean(access && canSubmitAssetDrafts(access));
  const canReceive = stock?.can("inventory.receive") ?? false;
  const canNewItem = stock?.can("inventory.items.manage") ?? false;
  const showCost = stock?.can("inventory.cost.view") ?? false;
  const within = stock && canReceive ? stock.within("inventory.receive") : [];
  const [kinds, list, models, movement, categories, bought, codes] = await Promise.all([
    canEquipment && access
      ? getRegistrationCategories(organizationId, null, entersAnyAsset(access) ? undefined : (category) => access.canInCategory("register", category))
      : Promise.resolve([]),
    canEquipment ? loadAssetListChoices(organizationId) : null,
    canEquipment && access
      ? prisma.asset.groupBy({
          by: ["categoryDefinitionId", "manufacturer", "modelName"],
          where: { AND: [{ organizationId, archivedAt: null, categoryDefinitionId: { not: null }, modelName: { not: null } }, access.where("view")] },
          _count: { _all: true },
          orderBy: { _count: { modelName: "desc" } },
          take: 300,
        })
      : Promise.resolve([]),
    canReceive ? getMovementOptions(organizationId, "receive", { within, visibleAssets: {} }) : null,
    canReceive || canNewItem ? listCategories(organizationId) : Promise.resolve([]),
    canReceive && showCost
      ? prisma.inventoryItemSupplier.findMany({
          where: { item: { organizationId, status: "ACTIVE" }, supplier: { isActive: true } },
          orderBy: [{ lastPurchasedOn: { sort: "desc", nulls: "last" } }],
          select: { itemId: true, supplierId: true, lastPrice: true },
        })
      : Promise.resolve([]),
    canReceive ? prisma.inventoryItem.findMany({ where: { organizationId, status: "ACTIVE" }, select: { id: true, categoryId: true } }) : Promise.resolve([]),
  ]);

  const kindById = new Map(kinds.map((kind) => [kind.id, kind]));
  // The saver reads a kind by name; one used twice is sent by its whole path.
  const labels = new Map((list?.kinds ?? []).map((kind) => [kind.id, (list?.kinds ?? []).some((other) => other.id !== kind.id && other.name === kind.name) ? kind.label : kind.name]));
  const equipment: EquipmentChoice[] = [
    ...kinds.map((kind) => ({ type: "equipment" as const, key: `kind:${kind.id}`, id: kind.id, name: kind.name, kind: labels.get(kind.id) ?? kind.name, make: "", model: "", register: kind.groupName, registerId: kind.groupId })),
    ...models.flatMap((row) => {
      const kind = row.categoryDefinitionId ? kindById.get(row.categoryDefinitionId) : undefined;
      if (!kind || !row.modelName) return [];
      const make = row.manufacturer ?? "";
      const name = make && !row.modelName.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${row.modelName}` : row.modelName;
      return [{ type: "equipment" as const, key: `model:${kind.id}:${make}:${row.modelName}`, id: kind.id, name, kind: labels.get(kind.id) ?? kind.name, make, model: row.modelName, register: kind.groupName, registerId: kind.groupId }];
    }),
  ];

  const categoryOf = new Map(codes.map((item) => [item.id, item.categoryId]));
  const category = new Map(categories.map((row) => [row.id, row]));
  const last = new Map<string, { supplierId: string; lastPrice: number | null }>();
  for (const row of bought) if (!last.has(row.itemId)) last.set(row.itemId, { supplierId: row.supplierId, lastPrice: row.lastPrice === null ? null : Number(row.lastPrice) });
  const items: ItemChoice[] = (movement?.items ?? []).map((item) => {
    const kind = category.get(categoryOf.get(item.id) ?? "");
    const onHand: Record<string, number> = {};
    for (const row of item.stock) onHand[row.locationId] = (onHand[row.locationId] ?? 0) + row.onHand;
    const unit = (id: string, name: string, plural: string | null, factor: number, whole: boolean) => ({ id, name, plural: plural ?? name, factor, whole });
    return {
      type: "item", key: `item:${item.id}`, id: item.id, name: item.name, sku: item.sku, barcode: item.barcode,
      kind: kind?.name ?? item.categoryPath, register: kind?.lookedAfterBy?.name ?? null, registerId: kind?.lookedAfterBy?.id ?? null, style: kind?.givenOut ?? "RECORDED",
      units: [unit(item.baseUnit.id, item.baseUnit.name, item.baseUnit.plural, 1, !item.baseUnit.allowsFraction), ...item.packs.map((pack) => unit(pack.unitId, pack.name, pack.plural, pack.factor, true))],
      onHand, lastPrice: last.get(item.id)?.lastPrice ?? null, supplierId: last.get(item.id)?.supplierId ?? item.preferredSupplierId,
      needsMore: item.tracksBatches || item.tracksExpiry,
    };
  });
  const supplies: SuppliesChoice[] = canNewItem
    ? categories
        .filter((row) => row.isActive && isWithin(stock!.within("inventory.items.manage"), row.id))
        .map((row) => ({ type: "supplies" as const, key: `supplies:${row.id}`, id: row.id, name: row.name, register: row.lookedAfterBy?.name ?? null, registerId: row.lookedAfterBy?.id ?? null, style: row.givenOut }))
    : [];

  return {
    choices: [...items, ...equipment, ...supplies],
    places: list?.locations.map((place) => place.label) ?? [],
    storeRooms: movement?.locations.map((place) => ({ id: place.id, label: place.path, isDefault: place.isDefault })) ?? [],
    suppliers: movement?.suppliers ?? [],
    makes: [...new Set(models.flatMap((row) => row.manufacturer ?? []))],
    canEquipment,
    canReceive,
    canNewItem,
    showCost,
  };
}
