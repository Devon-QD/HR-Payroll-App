import "server-only";

import { prisma } from "@/lib/prisma";
import { entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { leftOf } from "@/src/modules/inventory/lib/on-order";
import type { RequisitionDetail } from "@/src/modules/registry/services/registry-requisitions";

export type StockItemOption = { id: string; name: string; sku: string; unit: string; price: string | null };

/** What a requisition page needs from stock: items to choose while it is a draft, and where to receive it once approved. */
export async function getOrderContext(detail: RequisitionDetail): Promise<{ stockItems: StockItemOption[]; receiveHref: string | null }> {
  const none = { stockItems: [], receiveHref: null };
  if (detail.mode !== "DIGITAL") return none;
  if ((detail.status === "DRAFT" || detail.status === "RETURNED") && detail.canChange) {
    const stock = await getStockAccess();
    if (!stock) return none;
    const within = stock.within("inventory.view");
    const showPrice = stock.can("inventory.cost.view");
    const items = await prisma.inventoryItem.findMany({
      where: { organizationId: stock.organizationId, status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, sku: true, baseUnit: { select: { name: true } }, suppliers: { where: { lastPrice: { not: null } }, orderBy: { isPreferred: "desc" }, take: 1, select: { lastPrice: true } } },
    });
    return { stockItems: items.map((i) => ({ id: i.id, name: i.name, sku: i.sku, unit: i.baseUnit.name, price: showPrice ? (i.suppliers[0]?.lastPrice?.toFixed(2) ?? null) : null })), receiveHref: null };
  }
  if (detail.status !== "APPROVED") return none;
  const coming = detail.lines.filter((l) => leftOf({ ordered: Number(l.quantity), arrived: Number(l.arrived), closed: l.closed }) > 0);
  const supplies = coming.some((l) => l.inventoryItemId);
  const equipment = coming.some((l) => l.isEquipment);
  if (!supplies && !equipment) return none;
  const [stock, assets] = await Promise.all([getStockAccess(), getAssetAccess()]);
  const may = (supplies && stock?.can("inventory.receive")) || (equipment && assets !== null && entersAnyAsset(assets));
  return { stockItems: [], receiveHref: may ? `/assets/attention?view=orders&order=${detail.recordId}` : null };
}
