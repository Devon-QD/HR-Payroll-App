import "server-only";

import { prisma } from "@/lib/prisma";
import { parseKitLines, type KitLine } from "@/src/modules/inventory/lib/starter-kit";

export type StarterKit = {
  id: string;
  name: string;
  items: { itemId: string; name: string; quantity: number; unit: string }[];
  /** A kind of equipment to choose from the shelf; `categoryIds` includes the kinds under it. */
  equipment: { categoryId: string; name: string; categoryIds: string[]; quantity: number }[];
};

/** Kits as they stand now: a merged item is the one kept, and what is no longer used is left out. */
export async function getStarterKits(organizationId: string): Promise<StarterKit[]> {
  const kits = await prisma.inventoryStarterKit.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, lines: true } });
  const lines = new Map(kits.map((kit) => [kit.id, parseKitLines(kit.lines) ?? []]));
  const ids = (kind: KitLine["kind"]) => [...new Set([...lines.values()].flat().filter((l) => l.kind === kind).map((l) => l.id))];
  const unit = { select: { name: true } } as const;
  const [items, categories] = await Promise.all([
    ids("item").length
      ? prisma.inventoryItem.findMany({
          where: { organizationId, id: { in: ids("item") } },
          select: { id: true, name: true, status: true, baseUnit: unit, mergedInto: { select: { id: true, name: true, status: true, baseUnit: unit } } },
        })
      : [],
    ids("asset").length ? prisma.assetCategoryDefinition.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true, parentId: true } }) : [],
  ]);
  const itemById = new Map(items.map((item) => [item.id, item.mergedInto ?? item]));
  const under = (id: string): string[] => [id, ...categories.filter((c) => c.parentId === id).flatMap((c) => under(c.id))];
  return kits.map((kit) => ({
    id: kit.id,
    name: kit.name,
    items: (lines.get(kit.id) ?? []).flatMap((line) => {
      const item = line.kind === "item" ? itemById.get(line.id) : undefined;
      return item?.status === "ACTIVE" ? [{ itemId: item.id, name: item.name, quantity: line.quantity, unit: item.baseUnit.name }] : [];
    }),
    equipment: (lines.get(kit.id) ?? []).flatMap((line) => {
      const category = line.kind === "asset" ? categories.find((c) => c.id === line.id) : undefined;
      return category ? [{ categoryId: category.id, name: category.name, categoryIds: under(category.id), quantity: line.quantity }] : [];
    }),
  }));
}

/** What a kit can hold, for the form. */
export async function getStarterKitChoices(organizationId: string) {
  const [items, categories] = await Promise.all([
    prisma.inventoryItem.findMany({ where: { organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, baseUnit: { select: { name: true } } } }),
    prisma.assetCategoryDefinition.findMany({ where: { organizationId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  return { items: items.map((i) => ({ id: i.id, name: i.name, unit: i.baseUnit.name })), categories };
}
