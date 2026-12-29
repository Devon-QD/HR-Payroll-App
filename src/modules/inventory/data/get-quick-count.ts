import "server-only";

import { prisma } from "@/lib/prisma";
import { listStockLocations } from "@/src/modules/inventory/data/get-inventory";
import { selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import { toMilli } from "@/src/modules/inventory/lib/quantity";
import { isWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";

export type QuickCountItem = {
  id: string;
  name: string;
  barcodes: string[];
  /** On hand, in thousandths. */
  onHand: number;
  unit: { name: string; plural: string | null };
  /** The last time it was counted here, YYYY-MM-DD. */
  countedOn: string | null;
};

/** The things staff just take that this person may count, by the places that keep them. */
export async function getQuickCount(organizationId: string, within: Within, placeId: string | undefined) {
  const categories = await prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, issueStyle: true } });
  const categoryIds = selfServeCategoryIds(categories).filter((id) => isWithin(within, id));
  if (categoryIds.length === 0) return { hasSelfServe: false as const, places: [], place: null, items: [] };
  const [stores, balances] = await Promise.all([
    listStockLocations(organizationId),
    prisma.inventoryBalance.findMany({
      // Tracked by batch, or made for one machine (toner): those need a full count.
      where: { organizationId, batchId: null, item: { categoryId: { in: categoryIds }, status: "ACTIVE", tracksBatches: false, compatibility: { none: {} } } },
      select: {
        locationId: true,
        onHand: true,
        item: { select: { id: true, name: true, barcode: true, units: { select: { barcode: true } }, baseUnit: { select: { name: true, plural: true } } } },
      },
    }),
  ]);
  const kept = new Set(balances.map((b) => b.locationId));
  const places = stores.filter((s) => kept.has(s.locationId)).map((s) => ({ id: s.locationId, label: s.path }));
  const place = places.find((p) => p.id === placeId) ?? places[0] ?? null;
  const here = place ? balances.filter((b) => b.locationId === place.id) : [];
  const last = here.length
    ? await prisma.inventoryStocktakeLine.groupBy({
        by: ["itemId"],
        where: { locationId: place!.id, itemId: { in: here.map((b) => b.item.id) }, counted: { not: null }, stocktake: { organizationId, status: "APPROVED" } },
        _max: { countedAt: true },
      })
    : [];
  const lastOn = new Map(last.map((l) => [l.itemId, l._max.countedAt?.toISOString().slice(0, 10) ?? null]));
  const items: QuickCountItem[] = here
    .map((b) => ({
      id: b.item.id,
      name: b.item.name,
      barcodes: [b.item.barcode, ...b.item.units.map((u) => u.barcode)].filter((code): code is string => Boolean(code)),
      onHand: toMilli(b.onHand) ?? 0,
      unit: b.item.baseUnit,
      countedOn: lastOn.get(b.item.id) ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { hasSelfServe: true as const, places, place, items };
}
