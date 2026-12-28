import "server-only";

import { prisma } from "@/lib/prisma";
import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { attributeInputName } from "@/src/modules/assets/lib/asset-fields";
import { normalizeModel } from "@/src/modules/inventory/lib/fits";
import { sameModel } from "@/src/modules/assets/lib/same-model";
import { summarizeModelStock, type ModelStock } from "@/src/modules/assets/lib/model-stock";

const who = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();
const num = (v: { toString(): string } | null) => (v === null ? 0 : Number(v.toString()));

/**
 * The details a second machine of the same model shares with this one, as a
 * New asset prefill. Serial number, tag, computer name, dates, custody and
 * notes belong to each machine and are left blank.
 */
export async function getModelTemplate(access: AssetAccess, assetId: string): Promise<{ payload: DraftPayload; label: string } | null> {
  const a = await prisma.asset.findFirst({
    where: { AND: [{ id: assetId, organizationId: access.organizationId }, access.where("view")] },
    select: {
      assetNumber: true, category: true, assetType: true, categoryDefinitionId: true, manufacturer: true, modelName: true, description: true,
      supplierName: true, purchaseCost: true, purchaseCostCertainty: true, currencyCode: true, responsibleDepartmentId: true, attributes: true, locationId: true,
    },
  });
  if (!a) return null;
  const showsCost = access.canOn("view_cost", a);
  const payload: DraftPayload = { category: a.category, assetType: a.assetType, currencyCode: a.currencyCode };
  const put = (k: string, v: string | null | undefined) => {
    if (v !== null && v !== undefined && v !== "") payload[k] = v;
  };
  put("categoryDefinitionId", a.categoryDefinitionId);
  put("manufacturer", a.manufacturer);
  put("modelName", a.modelName);
  put("description", a.description);
  put("supplierName", a.supplierName);
  put("responsibleDepartmentId", a.responsibleDepartmentId);
  if (showsCost && a.purchaseCost !== null) put("purchaseCost", a.purchaseCost.toString());
  if (showsCost) put("purchaseCostCertainty", a.purchaseCostCertainty);
  const attributes = a.attributes && typeof a.attributes === "object" && !Array.isArray(a.attributes) ? (a.attributes as Record<string, unknown>) : {};
  for (const [key, value] of Object.entries(attributes)) {
    if (typeof value === "string" || typeof value === "number") put(attributeInputName(key), String(value));
    else if (typeof value === "boolean" && value) put(attributeInputName(key), "on");
  }
  return { payload, label: [a.manufacturer, a.modelName].filter(Boolean).join(" ") || a.assetNumber };
}

export type SameModelRow = {
  id: string;
  /** The asset whose page this is. */
  isThis: boolean;
  assetNumber: string;
  serialNumber: string | null;
  status: string;
  /** Who has it, or where it is. */
  whereabouts: string | null;
  issues: number;
  /** Value of stock issued to it; null without View stock costs. */
  value: number | null;
};

/** A stock item set to fit one machine of the model only: worth widening to the model. */
export type NarrowFit = { ruleId: string; itemName: string; assetNumber: string };

export type SameModelView = {
  label: string;
  rows: SameModelRow[];
  showsCost: boolean;
  narrowFits: NarrowFit[];
  /** On the shelf, deployed and away, over every machine of the model the viewer may see. */
  counts: ModelStock;
} | null;

/**
 * Every machine of this model the viewer may see, this one included (archived ones left
 * out), each with where it is and the stock issued to it, so the heavy users
 * stand out.
 */
export async function listSameModel(
  access: AssetAccess,
  asset: { id: string; manufacturer: string | null; modelName: string | null },
  stock: { showsCost: boolean } | null,
): Promise<SameModelView> {
  if (!normalizeModel(asset.modelName)) return null;
  const candidates = await prisma.asset.findMany({
    where: { AND: [{ organizationId: access.organizationId, archivedAt: null, modelName: { not: null } }, access.where("view")] },
    select: {
      id: true, assetNumber: true, serialNumber: true, status: true, manufacturer: true, modelName: true,
      location: { select: { name: true } },
      assignments: {
        where: { returnedAt: null },
        take: 1,
        select: { employee: { select: { firstName: true, lastName: true, preferredName: true } }, location: { select: { name: true } } },
      },
    },
    orderBy: { assetNumber: "asc" },
    take: 500,
  });
  const same = candidates.filter((c) => c.id === asset.id || sameModel(asset, c));
  const label = [asset.manufacturer, asset.modelName].filter(Boolean).join(" ");
  const counts = summarizeModelStock(same.map((s) => ({ status: s.status, place: s.location?.name ?? null })));
  if (!same.some((s) => s.id !== asset.id)) return { label, rows: [], showsCost: Boolean(stock?.showsCost), narrowFits: [], counts };
  const ids = same.map((s) => s.id);
  const lines = stock
    ? await prisma.inventoryTransactionLine.findMany({
        where: { transaction: { organizationId: access.organizationId, recipientAssetId: { in: ids }, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null } } },
        select: { quantity: true, unitCost: true, transactionId: true, transaction: { select: { recipientAssetId: true } } },
      })
    : [];
  // One-machine fits on any of these machines, for items not already fitting the whole model.
  const fits = stock
    ? await prisma.inventoryCompatibility.findMany({
        where: { organizationId: access.organizationId, item: { status: "ACTIVE" }, OR: [{ assetId: { in: ids } }, { assetId: null, modelName: { not: null } }] },
        select: { id: true, itemId: true, assetId: true, manufacturer: true, modelName: true, item: { select: { name: true } }, asset: { select: { assetNumber: true } } },
      })
    : [];
  const modelWide = new Set(fits.filter((f) => !f.assetId && sameModel(asset, f)).map((f) => f.itemId));
  const narrowFits: NarrowFit[] = fits
    .filter((f) => f.assetId && f.asset && !modelWide.has(f.itemId))
    .map((f) => ({ ruleId: f.id, itemName: f.item.name, assetNumber: f.asset!.assetNumber }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName));
  const use = new Map<string, { tx: Set<string>; value: number }>();
  for (const l of lines) {
    const id = l.transaction.recipientAssetId!;
    const u = use.get(id) ?? { tx: new Set<string>(), value: 0 };
    u.tx.add(l.transactionId);
    u.value += num(l.quantity) * num(l.unitCost);
    use.set(id, u);
  }
  const rows: SameModelRow[] = same.map((s) => {
    const open = s.assignments[0];
    const whereabouts = open?.employee ? who(open.employee) : (open?.location?.name ?? s.location?.name ?? null);
    const u = use.get(s.id);
    return {
      id: s.id,
      isThis: s.id === asset.id,
      assetNumber: s.assetNumber,
      serialNumber: s.serialNumber,
      status: s.status,
      whereabouts,
      issues: u?.tx.size ?? 0,
      value: stock?.showsCost ? Math.round((u?.value ?? 0) * 100) / 100 : null,
    };
  });
  // Heaviest users first, so the printer eating toner stands out.
  rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.issues - a.issues || a.assetNumber.localeCompare(b.assetNumber));
  return { label, rows, showsCost: Boolean(stock?.showsCost), narrowFits, counts };
}
