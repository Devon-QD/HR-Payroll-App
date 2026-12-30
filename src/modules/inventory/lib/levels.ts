/**
 * Stock levels: which thresholds apply to an item (and at a location), and
 * what the quantity available means against them. Pure.
 *
 * Levels come from reorder policies, most specific first:
 *   the item at that location → the item → its category (nearest first,
 *   then the parent categories) → the organisation default.
 * Each threshold falls back on its own, so an item can set only its reorder
 * point and keep the organisation's early warning.
 */

export type Levels = {
  earlyWarnAt: number | null;
  reorderAt: number | null;
  criticalAt: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  reorderQuantity: number | null;
  alertsOn: boolean;
};

export type PolicyRow = {
  categoryId: string | null;
  itemId: string | null;
  locationId: string | null;
  earlyWarnAt: number | null;
  reorderAt: number | null;
  criticalAt: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  reorderQuantity: number | null;
  alertsOn: boolean;
};

const FIELDS = ["earlyWarnAt", "reorderAt", "criticalAt", "minLevel", "maxLevel", "reorderQuantity"] as const;

export type LevelSource = "location" | "item" | "category" | "organisation" | null;

/** The policies that apply, most specific first. */
export function applicablePolicies(
  policies: PolicyRow[],
  item: { id: string; categoryChain: string[] },
  locationId: string | null,
): { row: PolicyRow; source: Exclude<LevelSource, null> }[] {
  const out: { row: PolicyRow; source: Exclude<LevelSource, null> }[] = [];
  if (locationId) {
    const here = policies.find((p) => p.itemId === item.id && p.locationId === locationId);
    if (here) out.push({ row: here, source: "location" });
  }
  const own = policies.find((p) => p.itemId === item.id && !p.locationId);
  if (own) out.push({ row: own, source: "item" });
  for (const categoryId of item.categoryChain) {
    const cat = policies.find((p) => p.categoryId === categoryId && !p.itemId && !p.locationId);
    if (cat) out.push({ row: cat, source: "category" });
  }
  const org = policies.find((p) => !p.categoryId && !p.itemId && !p.locationId);
  if (org) out.push({ row: org, source: "organisation" });
  return out;
}

export function resolveLevels(
  policies: PolicyRow[],
  item: { id: string; categoryChain: string[] },
  locationId: string | null = null,
): { levels: Levels | null; source: LevelSource } {
  const chain = applicablePolicies(policies, item, locationId);
  if (chain.length === 0) return { levels: null, source: null };
  const levels: Levels = {
    earlyWarnAt: null,
    reorderAt: null,
    criticalAt: null,
    minLevel: null,
    maxLevel: null,
    reorderQuantity: null,
    alertsOn: chain[0].row.alertsOn,
  };
  for (const field of FIELDS) {
    for (const { row } of chain) {
      if (row[field] !== null) {
        levels[field] = row[field];
        break;
      }
    }
  }
  const any = FIELDS.some((f) => levels[f] !== null);
  return { levels: any ? levels : null, source: any ? chain[0].source : null };
}

export type StockStatus = "out" | "critical" | "reorder" | "early" | "ok" | "over" | "untracked";

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  out: "Out of stock",
  critical: "Critical",
  reorder: "Reorder",
  early: "Getting low",
  ok: "In stock",
  over: "Over maximum",
  untracked: "No levels set",
};

/** Worst first, for sorting and for summing up several locations. */
export const STATUS_ORDER: StockStatus[] = ["out", "critical", "reorder", "early", "over", "ok", "untracked"];

export function stockStatus(available: number, levels: Levels | null): StockStatus {
  if (available <= 0) return "out";
  if (!levels) return "untracked";
  const critical = levels.criticalAt ?? levels.minLevel;
  if (critical !== null && available <= critical) return "critical";
  if (levels.reorderAt !== null && available <= levels.reorderAt) return "reorder";
  if (levels.earlyWarnAt !== null && available <= levels.earlyWarnAt) return "early";
  if (levels.maxLevel !== null && levels.maxLevel > 0 && available > levels.maxLevel) return "over";
  return "ok";
}

export function worstStatus(statuses: StockStatus[]): StockStatus {
  if (statuses.length === 0) return "untracked";
  return [...statuses].sort((a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b))[0];
}

/** How much to order to get back to the maximum (or the reorder quantity). Null when nothing is due. */
export function suggestedOrder(available: number, levels: Levels | null): number | null {
  if (!levels || levels.reorderAt === null || available > levels.reorderAt) return null;
  if (levels.maxLevel !== null && levels.maxLevel > available) return levels.maxLevel - available;
  return levels.reorderQuantity;
}

/** Threshold problems in plain words (null = fine). Critical ≤ reorder ≤ early warning ≤ maximum. */
export function levelsError(levels: Pick<Levels, "earlyWarnAt" | "reorderAt" | "criticalAt" | "maxLevel" | "minLevel">): string | null {
  const { earlyWarnAt, reorderAt, criticalAt, maxLevel, minLevel } = levels;
  for (const v of [earlyWarnAt, reorderAt, criticalAt, maxLevel, minLevel]) if (v !== null && (!Number.isFinite(v) || v < 0)) return "Levels can't be negative.";
  if (criticalAt !== null && reorderAt !== null && criticalAt > reorderAt) return "The critical level should be at or below the reorder point.";
  if (reorderAt !== null && earlyWarnAt !== null && reorderAt > earlyWarnAt) return "The reorder point should be at or below the early warning level.";
  const top = earlyWarnAt ?? reorderAt ?? criticalAt;
  if (maxLevel !== null && maxLevel > 0 && top !== null && top >= maxLevel) return "The maximum should be above the other levels.";
  if (minLevel !== null && maxLevel !== null && maxLevel > 0 && minLevel > maxLevel) return "The minimum should be below the maximum.";
  return null;
}

/** Positions (0–1) for the level bar; the end is the maximum, or headroom above the highest level. */
export function levelBar(available: number, levels: Levels | null): { fill: number; top: number; marks: { at: number; kind: "critical" | "reorder" | "early" }[] } {
  const highest = Math.max(
    available,
    levels?.maxLevel ?? 0,
    (levels?.earlyWarnAt ?? levels?.reorderAt ?? levels?.criticalAt ?? 0) * 2,
    1,
  );
  const top = levels?.maxLevel && levels.maxLevel > 0 ? Math.max(levels.maxLevel, available) : highest;
  const at = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.min(1, Math.max(0, v / top)));
  const marks: { at: number; kind: "critical" | "reorder" | "early" }[] = [];
  const c = at(levels?.criticalAt ?? levels?.minLevel);
  const r = at(levels?.reorderAt);
  const e = at(levels?.earlyWarnAt);
  if (c !== null) marks.push({ at: c, kind: "critical" });
  if (r !== null) marks.push({ at: r, kind: "reorder" });
  if (e !== null) marks.push({ at: e, kind: "early" });
  return { fill: at(Math.max(0, available)) ?? 0, top, marks };
}

/** "12 each", "1 ream", "2.5 litres". */
export function quantityLabel(quantity: number, unit: { name: string; plural?: string | null } | null): string {
  const n = Number.isInteger(quantity) ? quantity.toLocaleString("en-TT") : quantity.toLocaleString("en-TT", { maximumFractionDigits: 3 });
  if (!unit) return n;
  const name = Math.abs(quantity) === 1 ? unit.name : (unit.plural ?? unit.name);
  return `${n} ${name.toLowerCase()}`;
}

/** "9 left", "3 reams left" or "None left": "9 each left" reads oddly. */
export function leftLabel(available: number, unit: { name: string; plural?: string | null } | null): string {
  if (available <= 0) return "None left";
  return `${quantityLabel(available, unit?.name.trim().toLowerCase() === "each" ? null : unit)} left`;
}
