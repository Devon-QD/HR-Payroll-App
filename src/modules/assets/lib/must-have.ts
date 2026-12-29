/** Which details an asset must have, and which are missing. Pure and client-safe. */
import { effectiveCostCertainty, effectiveDatePrecision } from "@/src/modules/assets/lib/asset-certainty";

export const DETAIL_KEYS = ["supplier", "purchaseCost", "purchaseDate", "serialNumber", "warranty", "assetTag", "department"] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];

export const DETAIL_LABELS: Record<DetailKey, string> = {
  supplier: "Supplier",
  purchaseCost: "Cost",
  purchaseDate: "Date bought",
  serialNumber: "Serial number",
  warranty: "Warranty end",
  assetTag: "Asset tag",
  department: "Department",
};

/** "Cost is recorded for…": how a report names it. */
export const DETAIL_SENTENCE: Record<DetailKey, string> = {
  supplier: "The supplier",
  purchaseCost: "What it cost",
  purchaseDate: "The date it was bought",
  serialNumber: "The serial number",
  warranty: "The warranty",
  assetTag: "The asset tag",
  department: "The department",
};

export const isDetailKey = (value: unknown): value is DetailKey => typeof value === "string" && (DETAIL_KEYS as readonly string[]).includes(value);

/** A stored choice; null when nothing was chosen (or it can't be read). An empty list means nothing is needed. */
export function parseMustHave(value: unknown): DetailKey[] | null {
  return Array.isArray(value) ? DETAIL_KEYS.filter((key) => value.includes(key)) : null;
}

const TECH_TYPES = new Set(["LAPTOP", "DESKTOP", "PHONE", "TABLET", "PRINTER"]);
const TECH_NAMES = /\b(computers?|laptops?|notebooks?|desktops?|servers?|phones?|mobiles?|tablets?|printers?|copiers?|scanners?|multifunction)\b/i;

/** Supplier and cost for everything; serial number and warranty too for computers, phones and printers. */
export function usualDetails(kind: { assetType?: string | null; names?: readonly string[] }): DetailKey[] {
  const tech = TECH_TYPES.has(kind.assetType ?? "") || (kind.names ?? []).some((name) => TECH_NAMES.test(name));
  return tech ? ["supplier", "purchaseCost", "serialNumber", "warranty"] : ["supplier", "purchaseCost"];
}

type CategoryRule = { id: string; name: string; parentId: string | null; mustHave: DetailKey[] | null };

/** The category's own choice, else its nearest parent's, else the usual ones. */
export function mustHaveFor(asset: { categoryDefinitionId: string | null; assetType: string }, categories: ReadonlyMap<string, CategoryRule>): DetailKey[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let at = asset.categoryDefinitionId ? categories.get(asset.categoryDefinitionId) : undefined;
  while (at && !seen.has(at.id)) {
    if (at.mustHave) return at.mustHave;
    seen.add(at.id);
    names.push(at.name);
    at = at.parentId ? categories.get(at.parentId) : undefined;
  }
  return usualDetails({ assetType: asset.assetType, names });
}

export type DetailValues = {
  supplierName: string | null;
  supplierId: string | null;
  purchaseCost: string | number | null;
  purchaseCostCertainty: string | null;
  purchaseDate: string | null;
  purchaseDatePrecision: string | null;
  serialNumber: string | null;
  warrantyEndsOn: string | null;
  warrantyEndsOnPrecision: string | null;
  assetTag: string | null;
  responsibleDepartmentId: string | null;
};

/** "Unknown" and "Not applicable" are answers, so they are not missing. */
export function isMissing(asset: DetailValues, key: DetailKey): boolean {
  switch (key) {
    case "supplier":
      return !asset.supplierId && !asset.supplierName?.trim();
    case "purchaseCost":
      return effectiveCostCertainty(asset.purchaseCost, asset.purchaseCostCertainty) === null;
    case "purchaseDate":
      return effectiveDatePrecision(asset.purchaseDate, asset.purchaseDatePrecision) === null;
    case "serialNumber":
      return !asset.serialNumber?.trim();
    case "warranty":
      return effectiveDatePrecision(asset.warrantyEndsOn, asset.warrantyEndsOnPrecision) === null;
    case "assetTag":
      return !asset.assetTag?.trim();
    case "department":
      return !asset.responsibleDepartmentId;
  }
}

export type Completeness = { key: DetailKey; needed: number; recorded: number };

export function completenessText(c: Completeness): string {
  const all = c.recorded === c.needed;
  return `${DETAIL_SENTENCE[c.key]} is recorded for ${all ? (c.needed === 1 ? "the 1 asset that needs it" : `all ${c.needed} assets that need it`) : `${c.recorded} of the ${c.needed} assets that need it`}.`;
}
