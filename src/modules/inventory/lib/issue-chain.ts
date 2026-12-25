/**
 * Issue stock to a machine, one choice at a time: equipment type, then brand
 * (optional), then the machine itself, then the stock that fits it (with its
 * colour, where the item records one). Pure, so the form and the server share it.
 *
 * Type and brand are read from the asset (its category, else its built-in
 * type; its manufacturer): an issue stores only the asset and the department.
 */
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { normalizeModel } from "@/src/modules/inventory/lib/fits";

export type ChainAsset = {
  id: string;
  /** The asset's category (the organisation's own list), if it has one. */
  categoryId: string | null;
  categoryName: string | null;
  /** The built-in type, used when the asset has no category yet. */
  assetType: string;
  manufacturer: string | null;
};

export type ChainOption = { key: string; label: string; count: number };

/** "c:<id>" for a category, "t:<TYPE>" for an asset not yet given one. */
export function equipmentTypeOf(asset: Pick<ChainAsset, "categoryId" | "categoryName" | "assetType">): { key: string; label: string } {
  if (asset.categoryId) return { key: `c:${asset.categoryId}`, label: asset.categoryName?.trim() || "Unnamed category" };
  return { key: `t:${asset.assetType}`, label: labelAssetEnum(asset.assetType) };
}

/** "Kyocera", "KYOCERA " and "kyocera" are one brand. Blank = no brand recorded. */
export function brandKeyOf(manufacturer: string | null | undefined): string {
  return normalizeModel(manufacturer);
}

export const NO_BRAND = "-";

function tally(entries: { key: string; label: string }[]): ChainOption[] {
  const byKey = new Map<string, ChainOption>();
  for (const e of entries) {
    const cur = byKey.get(e.key);
    if (cur) cur.count += 1;
    else byKey.set(e.key, { key: e.key, label: e.label, count: 1 });
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Only the types that have machines, with how many. */
export function typeOptions(assets: ChainAsset[]): ChainOption[] {
  return tally(assets.map(equipmentTypeOf));
}

/** The brands among one type (or all), with how many; "No brand recorded" last. */
export function brandOptions(assets: ChainAsset[], typeKey: string): ChainOption[] {
  const ofType = typeKey ? assets.filter((a) => equipmentTypeOf(a).key === typeKey) : assets;
  const options = tally(
    ofType.map((a) => {
      const key = brandKeyOf(a.manufacturer);
      return key ? { key, label: a.manufacturer!.trim() } : { key: NO_BRAND, label: "No brand recorded" };
    }),
  );
  return [...options.filter((o) => o.key !== NO_BRAND), ...options.filter((o) => o.key === NO_BRAND)];
}

/** The machines that match the chosen type and brand (blank = any). */
export function matchingAssets<T extends ChainAsset>(assets: T[], typeKey: string, brandKey: string): T[] {
  return assets.filter((a) => {
    if (typeKey && equipmentTypeOf(a).key !== typeKey) return false;
    if (!brandKey) return true;
    const key = brandKeyOf(a.manufacturer);
    return brandKey === NO_BRAND ? !key : key === brandKey;
  });
}

/**
 * The departments that have one of these machines assigned, in the list's own
 * order. The one already chosen always stays, so a choice is never lost.
 */
export function departmentsWithAssets<D extends { id: string }>(
  departments: D[],
  assets: { departmentId: string | null }[],
  keepId = "",
): D[] {
  const held = new Set(assets.map((a) => a.departmentId).filter((id): id is string => Boolean(id)));
  return departments.filter((d) => held.has(d.id) || d.id === keepId);
}

/** A custom stock field that holds the colour: labelled or keyed "Colour" / "Color". */
export function isColourField(field: { key: string; label: string }): boolean {
  return [field.key, field.label].some((v) => /^colou?r$/i.test(v.trim()));
}

/** The item's colour, from the first colour field it has a value for. */
export function colourOf(attributes: unknown, colourKeys: string[]): string | null {
  if (!attributes || typeof attributes !== "object") return null;
  const values = attributes as Record<string, unknown>;
  for (const key of colourKeys) {
    const value = values[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** The colours among some items, in order of first appearance by name. */
export function colourOptions(items: { colour: string | null }[]): string[] {
  const seen = new Map<string, string>();
  for (const i of items) if (i.colour && !seen.has(i.colour.toLowerCase())) seen.set(i.colour.toLowerCase(), i.colour);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export type RecordedTarget = {
  recipientText: string | null;
  recipientEmployee?: { firstName: string; lastName: string; preferredName?: string | null } | null;
  recipientDepartment?: { name: string } | null;
  recipientAsset?: { assetNumber: string; description: string | null; manufacturer?: string | null; modelName?: string | null } | null;
  recipientLocation?: { name: string } | null;
};

/** "AST-0042 Kyocera TASKalfa 2554ci" (falls back to the description). */
export function recordedAssetLabel(asset: NonNullable<RecordedTarget["recipientAsset"]>): string {
  const model = [asset.manufacturer, asset.modelName].filter((v) => v && v.trim()).join(" ");
  return [asset.assetNumber, model || asset.description].filter(Boolean).join(" · ");
}

/**
 * Who or what an issue was for, with its department: "AST-0042 · Kyocera
 * TASKalfa 2554ci · Legal". A department alone reads as itself.
 */
export function issueTargetLabel(t: RecordedTarget): string | null {
  const person = t.recipientEmployee
    ? `${t.recipientEmployee.preferredName?.trim() || t.recipientEmployee.firstName} ${t.recipientEmployee.lastName}`
    : null;
  // A toner into the exact printer, for the person who asked: the machine first, then the person.
  const main = t.recipientAsset
    ? [recordedAssetLabel(t.recipientAsset), person].filter(Boolean).join(" · ")
    : (person ?? t.recipientLocation?.name ?? t.recipientText ?? null);
  const dept = t.recipientDepartment?.name ?? null;
  if (main && dept) return `${main} · ${dept}`;
  return main ?? dept;
}
