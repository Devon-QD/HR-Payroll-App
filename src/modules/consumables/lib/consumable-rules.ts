/**
 * Consumables: the rules every page and action shares (client-safe, no I/O).
 *
 * Stock on hand is never stored. It is the sum of movement quantities for an
 * item in a store, so these helpers take those sums and the store's levels and
 * work everything else out from them.
 */

export const MOVEMENT_KINDS = [
  "RECEIVE",
  "ISSUE",
  "RETURN",
  "ADJUST",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "WRITE_OFF",
] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  RECEIVE: "Received",
  ISSUE: "Issued",
  RETURN: "Returned",
  ADJUST: "Adjusted",
  TRANSFER_OUT: "Moved out",
  TRANSFER_IN: "Moved in",
  WRITE_OFF: "Written off",
};

/** +1: stock comes into the store; −1: it leaves; 0: either (adjustments). */
export const MOVEMENT_DIRECTION: Record<MovementKind, 1 | -1 | 0> = {
  RECEIVE: 1,
  ISSUE: -1,
  RETURN: 1,
  ADJUST: 0,
  TRANSFER_OUT: -1,
  TRANSFER_IN: 1,
  WRITE_OFF: -1,
};

export function isMovementKind(value: unknown): value is MovementKind {
  return typeof value === "string" && (MOVEMENT_KINDS as readonly string[]).includes(value);
}

/** Kinds that count as use (what machines and people consumed). */
export const USAGE_KINDS: readonly MovementKind[] = ["ISSUE", "RETURN"];

export const COLOURS = ["BLACK", "CYAN", "MAGENTA", "YELLOW", "COLOUR", "OTHER"] as const;
export type ConsumableColour = (typeof COLOURS)[number];

export const COLOUR_LABELS: Record<ConsumableColour, string> = {
  BLACK: "Black",
  CYAN: "Cyan",
  MAGENTA: "Magenta",
  YELLOW: "Yellow",
  COLOUR: "Colour (tri-colour)",
  OTHER: "Other",
};

/** Swatch colours (fixed: they name a real ink, not a theme colour). */
export const COLOUR_SWATCH: Record<ConsumableColour, string> = {
  BLACK: "#1f2937",
  CYAN: "#06b6d4",
  MAGENTA: "#db2777",
  YELLOW: "#eab308",
  COLOUR: "conic-gradient(#06b6d4 0 33%, #db2777 0 66%, #eab308 0)",
  OTHER: "#94a3b8",
};

export function parseColour(value: unknown): ConsumableColour | null {
  return typeof value === "string" && (COLOURS as readonly string[]).includes(value)
    ? (value as ConsumableColour)
    : null;
}

export const REORDER_MODES = ["UP_TO_MAX", "FIXED"] as const;
export type ReorderMode = (typeof REORDER_MODES)[number];

export type StockLevels = {
  lowLevel: number;
  reorderPoint: number;
  maxLevel: number;
  reorderMode: string;
  reorderQty: number | null;
  alertsOn: boolean;
};

export type StockStatus = "out" | "low" | "reorder" | "ok" | "over" | "untracked";

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  out: "Out",
  low: "Low",
  reorder: "Reorder",
  ok: "OK",
  over: "Over max",
  untracked: "No levels",
};

export const STOCK_STATUS_TONE: Record<StockStatus, "danger" | "warning" | "success" | "neutral" | "info"> = {
  out: "danger",
  low: "warning",
  reorder: "info",
  ok: "success",
  over: "neutral",
  untracked: "neutral",
};

/**
 * Where stock stands against its levels. Out beats everything; at or below
 * the low level is Low; at or below the reorder point is Reorder; above the
 * maximum (when there is one) is Over. With no levels set, only Out shows.
 */
export function stockStatus(onHand: number, levels: StockLevels | null): StockStatus {
  if (onHand <= 0) return "out";
  if (!levels || (levels.lowLevel === 0 && levels.reorderPoint === 0 && levels.maxLevel === 0)) {
    return "untracked";
  }
  if (onHand <= levels.lowLevel) return "low";
  if (onHand <= levels.reorderPoint) return "reorder";
  if (levels.maxLevel > 0 && onHand > levels.maxLevel) return "over";
  return "ok";
}

/** True when the item needs ordering: what is on hand plus already on order is at or below the reorder point. */
export function needsReorder(onHand: number, onOrder: number, levels: StockLevels | null): boolean {
  if (!levels) return onHand <= 0 && onOrder <= 0;
  const point = Math.max(levels.reorderPoint, levels.lowLevel);
  if (point === 0 && levels.maxLevel === 0) return onHand + onOrder <= 0;
  return onHand + onOrder <= point;
}

/**
 * How many to order. Fixed mode orders the fixed amount; "up to max" orders
 * the gap to the maximum (allowing for what is already on order), or, with no
 * maximum, back up to one above the reorder point. Rounded up to whole
 * purchase packs (a box of 10 is bought as a box).
 */
export function suggestedOrderQty(
  onHand: number,
  onOrder: number,
  levels: StockLevels | null,
  unitsPerPurchase = 1,
): number {
  const pack = Math.max(1, Math.floor(unitsPerPurchase));
  let qty: number;
  if (levels?.reorderMode === "FIXED" && levels.reorderQty && levels.reorderQty > 0) {
    qty = levels.reorderQty;
  } else {
    const target = levels && levels.maxLevel > 0
      ? levels.maxLevel
      : Math.max(levels?.reorderPoint ?? 0, levels?.lowLevel ?? 0) + 1;
    qty = target - Math.max(0, onHand) - Math.max(0, onOrder);
  }
  if (qty <= 0) return 0;
  return Math.ceil(qty / pack) * pack;
}

/** Fill of the level bar (0–1) and where its markers sit, against max (or 2× reorder point). */
export function levelBar(onHand: number, levels: StockLevels | null) {
  const top = Math.max(
    1,
    levels && levels.maxLevel > 0
      ? levels.maxLevel
      : Math.max((levels?.reorderPoint ?? 0) * 2, (levels?.lowLevel ?? 0) * 2, onHand, 1),
  );
  const clamp = (n: number) => Math.min(1, Math.max(0, n / top));
  return {
    fill: clamp(onHand),
    low: levels && levels.lowLevel > 0 ? clamp(levels.lowLevel) : null,
    reorder: levels && levels.reorderPoint > 0 ? clamp(levels.reorderPoint) : null,
    top,
  };
}

/**
 * Days until it runs out at the recent pace (units used in the last
 * `windowDays`). Null when nothing was used, so there is no pace to go by.
 */
export function daysOfCover(onHand: number, usedInWindow: number, windowDays = 90): number | null {
  if (usedInWindow <= 0 || windowDays <= 0) return null;
  if (onHand <= 0) return 0;
  return Math.floor(onHand / (usedInWindow / windowDays));
}

/** "~6 days", "~3 weeks", "~4 months". */
export function coverLabel(days: number | null): string {
  if (days === null) return "No recent use";
  if (days <= 0) return "Now";
  if (days < 14) return `~${days} day${days === 1 ? "" : "s"}`;
  if (days < 90) return `~${Math.round(days / 7)} weeks`;
  return `~${Math.round(days / 30.4)} months`;
}

export function coverTone(days: number | null, leadTimeDays = 7): "danger" | "warning" | "success" | "neutral" {
  if (days === null) return "neutral";
  if (days <= leadTimeDays) return "danger";
  if (days <= leadTimeDays * 3) return "warning";
  return "success";
}

/**
 * Levels suggested from use: low covers the supplier's lead time, the reorder
 * point a week more, and the maximum a month on top.
 */
export function suggestLevels(usedInWindow: number, windowDays: number, leadTimeDays: number) {
  const perDay = windowDays > 0 ? usedInWindow / windowDays : 0;
  if (perDay <= 0) return null;
  const lowLevel = Math.max(1, Math.ceil(perDay * Math.max(1, leadTimeDays)));
  const reorderPoint = Math.max(lowLevel + 1, Math.ceil(perDay * (Math.max(1, leadTimeDays) + 7)));
  const maxLevel = Math.max(reorderPoint + 1, Math.ceil(perDay * (Math.max(1, leadTimeDays) + 37)));
  return { lowLevel, reorderPoint, maxLevel };
}

/**
 * Pages printed by the cartridge that was taken out, from the machine's page
 * count at this swap and at the previous swap of the same item. Early when it
 * printed less than `earlyPercent` of its rated yield.
 */
export function swapYield(
  previousReading: number | null,
  currentReading: number | null,
  ratedYield: number | null,
  earlyPercent = 60,
): { pages: number; share: number | null; early: boolean } | null {
  if (previousReading === null || currentReading === null) return null;
  const pages = currentReading - previousReading;
  if (pages < 0) return null;
  if (!ratedYield || ratedYield <= 0) return { pages, share: null, early: false };
  const share = pages / ratedYield;
  return { pages, share, early: share * 100 < earlyPercent };
}

export type Receipt = { quantity: number; expiresOn: string | null; occurredAt: string; unitCost: number | null };

/**
 * What is probably still on the shelf from each receipt, assuming the oldest
 * expiry goes out first (then the oldest delivery). Only receipts with
 * something left are returned, soonest expiry first.
 */
export function remainingByReceipt(receipts: Receipt[], onHand: number): (Receipt & { left: number })[] {
  if (onHand <= 0) return [];
  // Stock used goes out of the soonest-expiring receipts, so what is left
  // sits in the latest-expiring ones: fill from the back.
  const order = [...receipts].sort((a, b) => {
    const ea = a.expiresOn ?? "9999-12-31";
    const eb = b.expiresOn ?? "9999-12-31";
    if (ea !== eb) return ea < eb ? -1 : 1;
    return a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : 0;
  });
  let toPlace = onHand;
  const left: (Receipt & { left: number })[] = [];
  for (let i = order.length - 1; i >= 0 && toPlace > 0; i -= 1) {
    const take = Math.min(order[i].quantity, toPlace);
    if (take > 0) left.unshift({ ...order[i], left: take });
    toPlace -= take;
  }
  return left;
}

/** Weighted average cost of priced receipts; null when none had a price. */
export function averageCost(receipts: { quantity: number; unitCost: number | null }[]): number | null {
  let units = 0;
  let total = 0;
  for (const receipt of receipts) {
    if (receipt.unitCost === null || receipt.quantity <= 0) continue;
    units += receipt.quantity;
    total += receipt.quantity * receipt.unitCost;
  }
  return units > 0 ? Math.round((total / units) * 100) / 100 : null;
}

/** Normalised model key for matching fits to assets: lower case, single spaces. */
export function modelKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export type FitRule = { assetId: string | null; manufacturer: string | null; modelName: string | null };
export type FitTarget = { id: string; manufacturer: string | null; modelName: string | null };

/** Does this fit rule cover the machine? One-machine rules match by id; model rules by model (and make, when given). */
export function fitMatches(fit: FitRule, asset: FitTarget): boolean {
  if (fit.assetId) return fit.assetId === asset.id;
  if (!fit.modelName || !asset.modelName) return false;
  if (modelKey(fit.modelName) !== modelKey(asset.modelName)) return false;
  if (fit.manufacturer && asset.manufacturer) {
    return modelKey(fit.manufacturer) === modelKey(asset.manufacturer);
  }
  return true;
}

/** Whole number from a form field; null when blank or not a whole number. */
export function parseWhole(value: FormDataEntryValue | null | undefined, { min = 0, max = 1_000_000 } = {}): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value.trim().replace(/,/g, ""));
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

/** Money from a form field (2 places); null when blank or not a number. */
export function parseMoney(value: FormDataEntryValue | null | undefined): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value.trim().replace(/[,$\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return null;
  return Math.round(n * 100) / 100;
}

/** "3 reams", "1 each" → "1", purchase units: "2 boxes (20)". */
export function quantityLabel(quantity: number, unit: string): string {
  const u = unit.trim() || "each";
  if (u === "each") return String(quantity);
  return `${quantity} ${quantity === 1 ? u : pluralUnit(u)}`;
}

function pluralUnit(unit: string): string {
  if (/(s|x|ch|sh)$/i.test(unit)) return `${unit}es`;
  if (/[^aeiou]y$/i.test(unit)) return `${unit.slice(0, -1)}ies`;
  return `${unit}s`;
}

/** Categories offered with one click when an organisation starts. */
export const STARTER_CATEGORIES: { name: string; hasColour: boolean; hasYield: boolean }[] = [
  { name: "Toner & ink", hasColour: true, hasYield: true },
  { name: "Drums & parts", hasColour: false, hasYield: true },
  { name: "Paper", hasColour: false, hasYield: false },
  { name: "Stationery", hasColour: false, hasYield: false },
  { name: "Cleaning", hasColour: false, hasYield: false },
  { name: "Kitchen", hasColour: false, hasYield: false },
  { name: "Batteries", hasColour: false, hasYield: false },
];

/** Units offered on the item form (any text is allowed). */
export const COMMON_UNITS = ["each", "ream", "box", "pack", "bottle", "roll", "case", "litre"];

export const ADJUST_REASONS = [
  "Found in count",
  "Missing in count",
  "Damaged",
  "Expired",
  "Entered wrongly",
  "Returned to supplier",
  "Other",
];
