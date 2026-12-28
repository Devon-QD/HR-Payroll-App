import "server-only";

import { colourOf, isColourField } from "@/src/modules/inventory/lib/issue-chain";

import { prisma } from "@/lib/prisma";
import { categoryChain, listCategories, listPolicies } from "@/src/modules/inventory/data/get-inventory";
import { distinctModels, modelLabel, ruleFitsAsset } from "@/src/modules/inventory/lib/fits";
import { averageDaysBetween, consumableSpend, type ConsumableSpend } from "@/src/modules/inventory/lib/cost-of-ownership";
import { resolveLevels, stockStatus, type StockStatus } from "@/src/modules/inventory/lib/levels";

const num0 = (v: { toString(): string } | null | undefined): number => (v === null || v === undefined ? 0 : Number(v.toString()));
const assetLabel = (a: { assetNumber: string; manufacturer: string | null; modelName: string | null; description: string | null }) =>
  [a.assetNumber, modelLabel(a.manufacturer, a.modelName) || a.description].filter(Boolean).join(" · ");

export type ItemFitRow = {
  id: string;
  kind: "asset" | "model";
  label: string;
  /** The asset's page, for a one-asset rule. */
  assetId: string | null;
  /** For a model rule: how many assets in the register are that model today. */
  assetCount: number | null;
};

/** The machines an item fits, for its item page. */
export async function listItemFits(organizationId: string, itemId: string): Promise<ItemFitRow[]> {
  const rules = await prisma.inventoryCompatibility.findMany({
    where: { organizationId, itemId },
    orderBy: { createdAt: "asc" },
    include: { asset: { select: { id: true, assetNumber: true, manufacturer: true, modelName: true, description: true } } },
  });
  const modelRules = rules.filter((r) => !r.assetId);
  const assets = modelRules.length
    ? await prisma.asset.findMany({ where: { organizationId, archivedAt: null, modelName: { not: null } }, select: { id: true, manufacturer: true, modelName: true } })
    : [];
  return rules.map((r) =>
    r.asset
      ? { id: r.id, kind: "asset", label: assetLabel(r.asset), assetId: r.asset.id, assetCount: null }
      : {
          id: r.id,
          kind: "model",
          label: `Every ${modelLabel(r.manufacturer, r.modelName)}`,
          assetId: null,
          assetCount: assets.filter((a) => ruleFitsAsset(r, a)).length,
        },
  );
}

/** What the "Add a machine" form offers: register assets and the models found on them. */
export async function getFitOptions(organizationId: string) {
  const assets = await prisma.asset.findMany({
    where: { organizationId, archivedAt: null },
    orderBy: { assetNumber: "asc" },
    take: 2000,
    select: { id: true, assetNumber: true, manufacturer: true, modelName: true, description: true },
  });
  return {
    assets: assets.map((a) => ({ id: a.id, label: assetLabel(a) })),
    models: distinctModels(assets).map((m) => ({ ...m, label: `${modelLabel(m.manufacturer, m.modelName)} (${m.count} in the register)` })),
  };
}

export type AssetConsumableRow = {
  itemId: string;
  categoryId: string;
  name: string;
  sku: string;
  available: number;
  unit: { name: string; plural: string | null };
  status: StockStatus;
  /** "This printer" or "Every HP 4301". */
  via: string;
  lastIssuedAt: Date | null;
  issuedQuantity: number;
  /** Average days between issues to this asset (two issues on). */
  everyDays: number | null;
  /** From the item's Colour field, if it has one. */
  colour: string | null;
};

/** The stock items that fit one asset, with stock and what this asset has been given. */
export async function listAssetConsumables(organizationId: string, asset: { id: string; manufacturer: string | null; modelName: string | null }): Promise<AssetConsumableRow[]> {
  const candidates = await prisma.inventoryCompatibility.findMany({
    where: {
      organizationId,
      item: { status: "ACTIVE" },
      OR: [{ assetId: asset.id }, ...(asset.modelName?.trim() ? [{ assetId: null, modelName: { not: null } }] : [])],
    },
    select: { itemId: true, assetId: true, manufacturer: true, modelName: true },
  });
  const rules = candidates.filter((r) => ruleFitsAsset(r, asset));
  if (rules.length === 0) return [];
  const itemIds = [...new Set(rules.map((r) => r.itemId))];

  const [items, policies, categories, issued, fieldDefs] = await Promise.all([
    prisma.inventoryItem.findMany({
      where: { id: { in: itemIds }, organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, sku: true, categoryId: true, attributes: true, baseUnit: { select: { name: true, plural: true } }, balances: { select: { onHand: true, reserved: true } } },
    }),
    listPolicies(organizationId),
    listCategories(organizationId),
    prisma.inventoryTransactionLine.findMany({
      // Issues that stand: not a reversal, and not reversed since (a reversal is also an ISSUE to the same asset).
      where: { itemId: { in: itemIds }, transaction: { organizationId, recipientAssetId: asset.id, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null } } },
      select: { itemId: true, quantity: true, transaction: { select: { occurredAt: true } } },
    }),
    prisma.inventoryFieldDefinition.findMany({ where: { organizationId, isActive: true }, select: { key: true, label: true } }),
  ]);
  const colourKeys = [...new Set(fieldDefs.filter(isColourField).map((f) => f.key))];

  return items.map((item) => {
    const available = item.balances.reduce((n, b) => n + num0(b.onHand) - num0(b.reserved), 0);
    const { levels } = resolveLevels(policies, { id: item.id, categoryChain: categoryChain(item.categoryId, categories) });
    const mine = issued.filter((l) => l.itemId === item.id);
    const own = rules.find((r) => r.itemId === item.id && r.assetId);
    const model = rules.find((r) => r.itemId === item.id && !r.assetId);
    return {
      itemId: item.id,
      categoryId: item.categoryId,
      name: item.name,
      sku: item.sku,
      available,
      unit: item.baseUnit,
      status: stockStatus(available, levels),
      via: own ? "This asset" : `Every ${modelLabel(model?.manufacturer ?? null, model?.modelName ?? null)}`,
      lastIssuedAt: mine.reduce<Date | null>((d, l) => (!d || l.transaction.occurredAt > d ? l.transaction.occurredAt : d), null),
      issuedQuantity: mine.reduce((n, l) => n + num0(l.quantity), 0),
      everyDays: averageDaysBetween(mine.map((l) => l.transaction.occurredAt)),
      colour: colourOf(item.attributes, colourKeys),
    };
  });
}

/**
 * What has been given to one asset from stock, at the cost recorded on each
 * issue: every item, also ones no longer listed as fitting it. Issues that
 * were reversed (and the reversals) are left out.
 */
export async function getAssetConsumableSpend(organizationId: string, assetId: string): Promise<ConsumableSpend> {
  const lines = await prisma.inventoryTransactionLine.findMany({
    where: { transaction: { organizationId, recipientAssetId: assetId, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null } } },
    select: { quantity: true, unitCost: true, transaction: { select: { occurredAt: true } } },
  });
  return consumableSpend(lines.map((l) => ({ quantity: num0(l.quantity), unitCost: l.unitCost === null ? null : num0(l.unitCost), at: l.transaction.occurredAt })));
}
