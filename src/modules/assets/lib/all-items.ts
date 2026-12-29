/**
 * All items: equipment (tracked one by one) and supplies (tracked by
 * quantity) in one list. Which of the two a set of filters can match, how
 * supplies are narrowed, and which rows fall on a page. Client-safe and pure.
 */
import type { Levels, StockStatus } from "@/src/modules/inventory/lib/levels";

export type ItemPart = "all" | "equipment" | "supplies";

/** What the list shows of a supply. */
export type SupplyListItem = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  brand: string | null;
  model: string | null;
  categoryId: string;
  categoryPath: string;
  photoFileId: string | null;
  unit: { name: string; plural: string | null };
  available: number;
  levels: Levels | null;
  stock: StockStatus;
  /** "24 reams ordered", when some is on its way. */
  coming: string | null;
  /** Low, but what is ordered is enough. */
  onTheWay: boolean;
  suggested: number | null;
  places: { id: string; name: string }[];
  register: { id: string; code: string | null; name: string } | null;
  /** Staff take it themselves; it is counted, not recorded each time. */
  selfServe: boolean;
};

export const SUPPLY_LEVELS = ["attention", "low", "out", "archived"] as const;
export type SupplyLevel = (typeof SUPPLY_LEVELS)[number];
export const SUPPLY_LEVEL_LABELS: Record<SupplyLevel, string> = {
  attention: "Low or out",
  low: "Getting low",
  out: "Out of stock",
  archived: "Archived",
};

export function parseSupplyLevel(value: string | undefined): SupplyLevel | null {
  return SUPPLY_LEVELS.find((level) => level === value) ?? null;
}

export function needsSupply(item: Pick<SupplyListItem, "stock">): boolean {
  return ["out", "critical", "reorder"].includes(item.stock);
}

export type SupplyFilters = {
  query?: string;
  registerId?: string | null;
  /** The picked place and everything inside it. */
  locationIds?: readonly string[] | null;
  /** Only things with no place at all. */
  locationNotSet?: boolean;
  /** The picked kind of supply and everything under it. */
  categoryIds?: readonly string[] | null;
  level?: SupplyLevel | null;
};

export function filterSupplies<T extends SupplyListItem>(items: readonly T[], filters: SupplyFilters): T[] {
  const query = filters.query?.trim().toLowerCase() ?? "";
  return items.filter((item) => {
    if (filters.registerId && item.register?.id !== filters.registerId) return false;
    if (filters.locationNotSet && item.places.length > 0) return false;
    if (filters.locationIds && !item.places.some((place) => filters.locationIds!.includes(place.id))) return false;
    if (filters.categoryIds && !filters.categoryIds.includes(item.categoryId)) return false;
    if (filters.level === "attention" && !needsSupply(item)) return false;
    if (filters.level === "low" && !["critical", "reorder", "early"].includes(item.stock)) return false;
    if (filters.level === "out" && item.stock !== "out") return false;
    if (!query) return true;
    return [item.name, item.sku, item.barcode, item.brand, item.model, item.categoryPath, ...item.places.map((place) => place.name)].some((value) => value?.toLowerCase().includes(query));
  });
}

/** Filters only equipment can answer: with one of them on, supplies are left out. */
export const EQUIPMENT_ONLY_PARAMS = ["status", "assetType", "category", "categoryId", "warranty", "loan", "attention", "department", "seen", "show"] as const;
/** Filters only supplies can answer. */
export const SUPPLY_ONLY_PARAMS = ["stock", "stockCategory"] as const;

/** Which of the two the list holds, from the address and what the viewer may see. */
export function partFor(
  params: Partial<Record<string, string | undefined>>,
  has: { equipment: boolean; supplies: boolean },
): ItemPart {
  if (!has.supplies) return "equipment";
  if (!has.equipment) return "supplies";
  if (EQUIPMENT_ONLY_PARAMS.some((key) => params[key])) return "equipment";
  if (SUPPLY_ONLY_PARAMS.some((key) => params[key])) return "supplies";
  return params.part === "equipment" || params.part === "supplies" ? params.part : "all";
}

export type MixedRow = { id: string; name: string; kind: "asset" | "supply" };

/** Both kinds by name, one page of them. */
export function mixPage(
  equipment: readonly { id: string; name: string }[],
  supplies: readonly { id: string; name: string }[],
  page: number,
  pageSize: number,
): { rows: MixedRow[]; total: number; page: number; totalPages: number } {
  const all: MixedRow[] = [
    ...equipment.map((row) => ({ id: row.id, name: row.name, kind: "asset" as const })),
    ...supplies.map((row) => ({ id: row.id, name: row.name, kind: "supply" as const })),
  ].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
  const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
  const at = Math.min(Math.max(1, page), totalPages);
  return { rows: all.slice((at - 1) * pageSize, at * pageSize), total: all.length, page: at, totalPages };
}

/** The one supply a scanned or typed code names. */
export function supplyByCode<T extends Pick<SupplyListItem, "sku" | "barcode">>(items: readonly T[], code: string): T | null {
  const wanted = code.trim().toLowerCase();
  if (!wanted) return null;
  const hits = items.filter((item) => item.barcode?.toLowerCase() === wanted || item.sku.toLowerCase() === wanted);
  return hits.length === 1 ? hits[0] : null;
}

/** Where a link to the old Stock register lands now. */
export function stockRegisterHref(params: { q?: string; category?: string; location?: string; status?: string; archived?: string; item?: string }): string {
  const next = new URLSearchParams({ part: "supplies" });
  const level = params.archived === "1" ? "archived" : parseSupplyLevel(params.status);
  for (const [key, value] of Object.entries({ query: params.q, stockCategory: params.category, location: params.location, stock: level, item: params.item })) {
    if (value) next.set(key, value);
  }
  return `/assets?${next}`;
}
