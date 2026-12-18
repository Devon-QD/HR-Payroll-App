/**
 * The stock ledger's rules: what each transaction type may do and how its
 * lines change balances. Pure, so the engine, the reconciliation and the
 * tests all use the same rules. Quantities are thousandths (see quantity.ts).
 */
import { type Milli } from "@/src/modules/inventory/lib/quantity";

export const TRANSACTION_TYPES = [
  "OPENING",
  "RECEIPT",
  "ISSUE",
  "RETURN",
  "TRANSFER",
  "RESERVE",
  "RELEASE",
  "ADJUSTMENT",
  "DAMAGED",
  "EXPIRED",
  "WRITE_OFF",
  "STOCKTAKE",
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export function isTransactionType(value: string): value is TransactionType {
  return (TRANSACTION_TYPES as readonly string[]).includes(value);
}

export const TRANSACTION_LABELS: Record<TransactionType, string> = {
  OPENING: "Opening stock",
  RECEIPT: "Received",
  ISSUE: "Issued",
  RETURN: "Returned",
  TRANSFER: "Transferred",
  RESERVE: "Reserved",
  RELEASE: "Reservation released",
  ADJUSTMENT: "Adjusted",
  DAMAGED: "Damaged",
  EXPIRED: "Expired",
  WRITE_OFF: "Written off",
  STOCKTAKE: "Stocktake correction",
};

/** Document number prefixes (GRN-2027-00012). Reversals use REV. */
export const NUMBER_PREFIX: Record<TransactionType, string> = {
  OPENING: "OPN",
  RECEIPT: "GRN",
  ISSUE: "ISS",
  RETURN: "RTN",
  TRANSFER: "TRF",
  RESERVE: "RSV",
  RELEASE: "RLS",
  ADJUSTMENT: "ADJ",
  DAMAGED: "DMG",
  EXPIRED: "EXP",
  WRITE_OFF: "WOF",
  STOCKTAKE: "STK",
};

/** Which side of a line each type uses. "either": each line is an increase (to) or a decrease (from). */
const SHAPE: Record<TransactionType, "to" | "from" | "both" | "either"> = {
  OPENING: "to",
  RECEIPT: "to",
  RETURN: "to",
  ISSUE: "from",
  DAMAGED: "from",
  EXPIRED: "from",
  WRITE_OFF: "from",
  RESERVE: "from",
  RELEASE: "from",
  TRANSFER: "both",
  ADJUSTMENT: "either",
  STOCKTAKE: "either",
};

/** Types that only hold stock back; they never change what is on hand. */
export const RESERVATION_TYPES: readonly TransactionType[] = ["RESERVE", "RELEASE"];

export type LedgerLine = {
  itemId: string;
  batchId: string | null;
  fromLocationId: string | null;
  toLocationId: string | null;
  /** Base units, always positive. */
  quantity: Milli;
  /** Part of `quantity` that came out of (from line) or goes back into (to line) a reservation. */
  fromReserved: Milli;
};

/** Plain-words problem with a line's shape, or null. Reversals are mirrors and skip this. */
export function lineShapeError(type: TransactionType, line: LedgerLine): string | null {
  if (line.quantity <= 0) return "Every line needs a quantity above zero.";
  if (line.fromReserved < 0 || line.fromReserved > line.quantity) return "The reserved part of a line can't be more than the line.";
  const from = Boolean(line.fromLocationId);
  const to = Boolean(line.toLocationId);
  switch (SHAPE[type]) {
    case "to":
      return to && !from ? null : "Choose where the stock goes.";
    case "from":
      return from && !to ? null : "Choose where the stock comes from.";
    case "both":
      if (!from || !to) return "Choose where the stock moves from and to.";
      return line.fromLocationId === line.toLocationId ? "A transfer needs two different locations." : null;
    case "either":
      return from !== to ? null : "Each correction line either adds to or takes from one location.";
  }
}

/** Reserved parts only make sense on issues (using a reservation) and their reversals. */
export function reservedPartAllowed(type: TransactionType): boolean {
  return type === "ISSUE";
}

export type BalanceKey = string;
export function balanceKey(itemId: string, locationId: string, batchId: string | null): BalanceKey {
  return `${itemId}|${locationId}|${batchId ?? ""}`;
}

export type BalanceDelta = { itemId: string; locationId: string; batchId: string | null; onHand: Milli; reserved: Milli };

/** How a posted transaction changes each balance it touches. */
export function balanceDeltas(type: TransactionType, lines: LedgerLine[]): Map<BalanceKey, BalanceDelta> {
  const out = new Map<BalanceKey, BalanceDelta>();
  const bump = (itemId: string, locationId: string, batchId: string | null, onHand: Milli, reserved: Milli) => {
    const key = balanceKey(itemId, locationId, batchId);
    const current = out.get(key) ?? { itemId, locationId, batchId, onHand: 0, reserved: 0 };
    current.onHand += onHand;
    current.reserved += reserved;
    out.set(key, current);
  };
  for (const line of lines) {
    if (type === "RESERVE" || type === "RELEASE") {
      const location = line.fromLocationId ?? line.toLocationId;
      if (location) bump(line.itemId, location, line.batchId, 0, type === "RESERVE" ? line.quantity : -line.quantity);
      continue;
    }
    if (line.fromLocationId) bump(line.itemId, line.fromLocationId, line.batchId, -line.quantity, -line.fromReserved);
    if (line.toLocationId) bump(line.itemId, line.toLocationId, line.batchId, line.quantity, line.fromReserved);
  }
  return out;
}

export type BalanceState = { onHand: Milli; reserved: Milli };
export type Shortfall = { key: BalanceKey; itemId: string; locationId: string; batchId: string | null; available: Milli; wanted: Milli; reason: "STOCK" | "RESERVED" };

/**
 * Balances after the change must stay sane: never below zero on hand,
 * never more reserved than on hand, never a negative reservation. Returns
 * every line that would break that (empty = fine).
 */
export function findShortfalls(current: Map<BalanceKey, BalanceState>, deltas: Map<BalanceKey, BalanceDelta>): Shortfall[] {
  const out: Shortfall[] = [];
  for (const [key, delta] of deltas) {
    const now = current.get(key) ?? { onHand: 0, reserved: 0 };
    const onHand = now.onHand + delta.onHand;
    const reserved = now.reserved + delta.reserved;
    if (reserved < 0) {
      out.push({ ...pick(delta), key, available: now.reserved, wanted: -delta.reserved, reason: "RESERVED" });
    } else if (onHand < 0 || reserved > onHand) {
      // Free stock, plus any reservation this change itself uses up.
      const usesReserved = Math.max(0, -delta.reserved);
      const available = Math.max(0, now.onHand - now.reserved) + usesReserved;
      const wanted = -delta.onHand + delta.reserved + usesReserved;
      out.push({ ...pick(delta), key, available, wanted, reason: "STOCK" });
    }
  }
  return out;
}

function pick(delta: BalanceDelta) {
  return { itemId: delta.itemId, locationId: delta.locationId, batchId: delta.batchId };
}

/**
 * The lines of a reversal: the same quantities the other way round, so the
 * ledger alone explains every balance. Reservations swap type instead.
 */
export function reversalOf(type: TransactionType, lines: LedgerLine[]): { type: TransactionType; lines: LedgerLine[] } {
  if (type === "RESERVE" || type === "RELEASE") {
    return { type: type === "RESERVE" ? "RELEASE" : "RESERVE", lines: lines.map((l) => ({ ...l })) };
  }
  return {
    type,
    lines: lines.map((l) => ({ ...l, fromLocationId: l.toLocationId, toLocationId: l.fromLocationId })),
  };
}

/** The next document number: GRN-2027-00012. */
export function formatNumber(prefix: string, year: number, value: number): string {
  return `${prefix}-${year}-${String(value).padStart(5, "0")}`;
}
