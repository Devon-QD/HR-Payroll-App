import "server-only";

import { loadItemFacts } from "@/src/modules/consumables/data/stock-facts";
import { STOCK_STATUS_LABELS } from "@/src/modules/consumables/lib/consumable-rules";

/** Every item in every store: on hand, levels, value. Vendor-supplied items have no value. */
export async function getStockReport(organizationId: string, locationId: string | null) {
  const { items, stores } = await loadItemFacts(organizationId);
  const rows = items.flatMap((item) =>
    item.stores
      .filter((s) => !locationId || s.locationId === locationId)
      .map((s) => ({
        key: `${item.id}:${s.locationId}`,
        itemId: item.id,
        name: item.name,
        colour: item.colour,
        category: item.categoryName,
        partNumber: item.partNumber,
        unit: item.unit,
        store: s.storeName,
        shelf: s.shelf,
        onHand: s.onHand,
        onOrder: s.onOrder,
        low: s.levels?.lowLevel ?? null,
        reorderPoint: s.levels?.reorderPoint ?? null,
        max: s.levels?.maxLevel ?? null,
        status: item.vendorSupplied ? "Vendor supplied" : STOCK_STATUS_LABELS[s.status],
        statusKey: item.vendorSupplied ? "untracked" : s.status,
        vendorSupplied: item.vendorSupplied,
        unitCost: item.vendorSupplied ? null : item.unitCost,
        value: item.vendorSupplied ? 0 : Math.max(0, s.onHand) * (item.unitCost ?? 0),
      })),
  );
  return {
    stores,
    store: stores.find((s) => s.locationId === locationId) ?? null,
    rows,
    totals: {
      value: rows.reduce((sum, r) => sum + r.value, 0),
      units: rows.reduce((n, r) => n + Math.max(0, r.onHand), 0),
      low: rows.filter((r) => r.statusKey === "low").length,
      out: rows.filter((r) => r.statusKey === "out").length,
    },
  };
}

export type StockReport = Awaited<ReturnType<typeof getStockReport>>;
