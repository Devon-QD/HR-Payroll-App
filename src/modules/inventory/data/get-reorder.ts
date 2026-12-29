import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { getRegister } from "@/src/modules/inventory/data/get-inventory";
import { reorderIds, reorderText } from "@/src/modules/inventory/lib/reorder";
import { getGenerateSetup } from "@/src/modules/registry/data/get-registry";
import type { LineInput } from "@/src/modules/registry/services/registry-requisitions";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";

/** The requisition type this person may issue, or null when they can't raise one. */
export async function getRequisitionTypeId(): Promise<string | null> {
  const [viewer, enabled] = await Promise.all([getRegistryViewer(), isFeatureEnabled("registry")]);
  if (!viewer?.canGenerate || !enabled) return null;
  const setup = await getGenerateSetup(viewer);
  const issuable = new Set(setup.issuableTypeIds);
  return setup.types.find((type) => issuable.has(type.id) && setup.kindByTypeId[type.id] === "REQUISITION")?.id ?? null;
}

/** The low stock being ordered. Only for people who see stock. */
async function reorderRows(organizationId: string, value: string | undefined) {
  const ids = reorderIds(value);
  const access = ids.length > 0 ? await getStockAccess() : null;
  if (!access || access.organizationId !== organizationId) return [];
  const { rows } = await getRegister(organizationId, {}, access.within("inventory.view"));
  return rows.filter((row) => ids.includes(row.id));
}

/** Subject and description for a requisition started from low stock. */
export async function getReorderStart(organizationId: string, value: string | undefined): Promise<{ subject: string; description: string; reorder: string } | null> {
  const rows = await reorderRows(organizationId, value);
  const text = reorderText(rows);
  return text ? { ...text, reorder: rows.map((row) => row.id).join(",") } : null;
}

/** That requisition's lines, linked to the stock, at the last price paid. An amount still to be decided starts at 1. */
export async function getReorderLines(organizationId: string, value: string | undefined): Promise<LineInput[]> {
  const rows = await reorderRows(organizationId, value);
  const showPrice = (await getUserCapabilities())?.can("inventory.cost.view") ?? false;
  const prices = !showPrice ? [] : await prisma.inventoryItemSupplier.findMany({
    where: { itemId: { in: rows.map((row) => row.id) }, lastPrice: { not: null } },
    orderBy: { isPreferred: "asc" },
    select: { itemId: true, lastPrice: true },
  });
  const priceOf = new Map(prices.map((p) => [p.itemId, p.lastPrice!.toDecimalPlaces(2)]));
  return rows.map((row) => ({
    description: row.name,
    quantity: new Prisma.Decimal(row.suggested ?? 1),
    unit: row.unit.name,
    unitPrice: priceOf.get(row.id) ?? new Prisma.Decimal(0),
    inventoryItemId: row.id,
  }));
}
