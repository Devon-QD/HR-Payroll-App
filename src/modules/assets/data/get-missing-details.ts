import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { DETAIL_KEYS, isMissing, mustHaveFor, parseMustHave, type Completeness, type DetailKey } from "@/src/modules/assets/lib/must-have";

const DISPOSED = ["RETIRED", "LOST", "STOLEN"] as const;
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

export const DETAIL_SELECT = {
  id: true,
  assetNumber: true,
  manufacturer: true,
  modelName: true,
  description: true,
  assetType: true,
  category: true,
  categoryDefinitionId: true,
  categoryDefinition: { select: { name: true } },
  locationId: true,
  responsibleDepartmentId: true,
  supplierName: true,
  supplierId: true,
  purchaseCost: true,
  purchaseCostCertainty: true,
  currencyCode: true,
  purchaseDate: true,
  purchaseDatePrecision: true,
  serialNumber: true,
  warrantyEndsOn: true,
  warrantyEndsOnPrecision: true,
  assetTag: true,
} satisfies Prisma.AssetSelect;

type Row = Prisma.AssetGetPayload<{ select: typeof DETAIL_SELECT }>;

export const detailValues = (a: Row) => ({
  ...a,
  purchaseCost: a.purchaseCost?.toString() ?? null,
  purchaseDate: iso(a.purchaseDate),
  warrantyEndsOn: iso(a.warrantyEndsOn),
});

/** What each category's assets must have, as chosen in Setup. */
export async function loadMustHaveRules(organizationId: string) {
  const rows = await prisma.assetCategoryDefinition.findMany({ where: { organizationId }, select: { id: true, name: true, parentId: true, mustHave: true } });
  return new Map(rows.map((r) => [r.id, { ...r, mustHave: parseMustHave(r.mustHave) }]));
}

export type MissingRow = { id: string; label: string; kind: string; missing: DetailKey[] };

/** Assets in use with details missing, and how complete each detail is. Only the assets in `where`. */
export async function getMissingDetails(organizationId: string, where: Prisma.AssetWhereInput): Promise<{ rows: (MissingRow & { asset: Row })[]; completeness: Completeness[] }> {
  const [assets, rules] = await Promise.all([
    prisma.asset.findMany({
      where: { AND: [{ organizationId, archivedAt: null, status: { notIn: [...DISPOSED] } }, where] },
      orderBy: { assetNumber: "asc" },
      select: DETAIL_SELECT,
    }),
    loadMustHaveRules(organizationId),
  ]);
  const counts = new Map<DetailKey, Completeness>(DETAIL_KEYS.map((key) => [key, { key, needed: 0, recorded: 0 }]));
  const rows = assets.flatMap((asset) => {
    const values = detailValues(asset);
    const missing = mustHaveFor(asset, rules).filter((key) => {
      const c = counts.get(key)!;
      c.needed += 1;
      const gone = isMissing(values, key);
      if (!gone) c.recorded += 1;
      return gone;
    });
    if (missing.length === 0) return [];
    const name = [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.description;
    return [{ id: asset.id, label: name ? `${asset.assetNumber} · ${name}` : asset.assetNumber, kind: asset.categoryDefinition?.name ?? "", missing, asset }];
  });
  return { rows, completeness: [...counts.values()].filter((c) => c.needed > 0) };
}

/** What this person can fill in: assets they may edit, and costs only where they may enter them. */
export async function getFillable(access: AssetAccess) {
  const { rows, completeness } = await getMissingDetails(access.organizationId, access.where("edit"));
  const fillable = rows.flatMap(({ asset, ...row }) => {
    const missing = row.missing.filter((key) => key !== "purchaseCost" || access.canOn("edit_financial", asset));
    return missing.length ? [{ ...row, missing, currency: asset.currencyCode }] : [];
  });
  return { rows: fillable, completeness };
}
