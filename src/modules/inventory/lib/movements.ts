/**
 * The four everyday stock movements (receive, issue, transfer, return):
 * what each posts, how their form lines are read, and the weighted average
 * cost. Pure, so the client forms and the server share it.
 */
import { APP_TIME_ZONE } from "@/src/lib/today";
import type { TransactionType } from "@/src/modules/inventory/lib/ledger-rules";

export const MOVEMENT_KINDS = ["receive", "issue", "transfer", "return", "adjust", "damaged", "expired", "writeoff"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export function isMovementKind(value: unknown): value is MovementKind {
  return typeof value === "string" && (MOVEMENT_KINDS as readonly string[]).includes(value);
}

export const KIND_TYPE: Record<MovementKind, TransactionType> = {
  receive: "RECEIPT",
  issue: "ISSUE",
  transfer: "TRANSFER",
  return: "RETURN",
  adjust: "ADJUSTMENT",
  damaged: "DAMAGED",
  expired: "EXPIRED",
  writeoff: "WRITE_OFF",
};

/** Corrections: they need inventory.adjust and a reason. */
export const CORRECTION_KINDS: readonly MovementKind[] = ["adjust", "damaged", "expired", "writeoff"];

/** Where each kind takes stock from and puts it to ("adjust" goes either way, chosen on the form). */
export function kindTakesFrom(kind: MovementKind, direction: "add" | "remove" = "remove"): boolean {
  if (kind === "adjust") return direction === "remove";
  return kind === "issue" || kind === "transfer" || kind === "damaged" || kind === "expired" || kind === "writeoff";
}
export function kindPutsTo(kind: MovementKind, direction: "add" | "remove" = "remove"): boolean {
  if (kind === "adjust") return direction === "add";
  return kind === "receive" || kind === "transfer" || kind === "return";
}

export const KIND_TITLE: Record<MovementKind, string> = {
  receive: "Receive stock",
  issue: "Issue stock",
  transfer: "Move stock",
  return: "Take back stock",
  adjust: "Correct stock",
  damaged: "Record damaged stock",
  expired: "Record expired stock",
  writeoff: "Write off stock",
};

/** The printable note for each movement type. */
export const DOCUMENT_TITLE: Partial<Record<TransactionType, string>> = {
  RECEIPT: "Goods received note",
  ISSUE: "Issue receipt",
  TRANSFER: "Transfer note",
  RETURN: "Return note",
  OPENING: "Opening stock",
  ADJUSTMENT: "Stock correction",
  DAMAGED: "Damaged stock note",
  EXPIRED: "Expired stock note",
  WRITE_OFF: "Write-off note",
  STOCKTAKE: "Stocktake adjustment",
};

export const RECIPIENT_TYPES = ["EMPLOYEE", "DEPARTMENT", "ASSET", "LOCATION", "PROJECT", "OTHER"] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];
export const RECIPIENT_LABELS: Record<RecipientType, string> = {
  EMPLOYEE: "A person",
  DEPARTMENT: "A department",
  ASSET: "An asset (e.g. a printer)",
  LOCATION: "A place",
  PROJECT: "A project or event",
  OTHER: "Something else",
};

export function isRecipientType(value: unknown): value is RecipientType {
  return typeof value === "string" && (RECIPIENT_TYPES as readonly string[]).includes(value);
}

/** A line as the form sends it. */
export type MovementLineDraft = {
  itemId: string;
  unitId: string;
  quantity: string;
  /** Receive: cost of one of the entered unit. */
  unitCost?: string | null;
  /** Receive: batch or lot number (found or created). */
  batchNumber?: string | null;
  /** Receive: YYYY-MM-DD. */
  expiresOn?: string | null;
  /** Issue, transfer, return: an existing batch. */
  batchId?: string | null;
  /** Issue: why it is needed so soon. */
  reason?: string | null;
};

export type MovementLine = {
  itemId: string;
  unitId: string;
  /** Thousandths of the entered unit. */
  quantity: number;
  unitCost: number | null;
  batchNumber: string | null;
  expiresOn: string | null;
  batchId: string | null;
  reason: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Read and check the form's lines; the same item, unit and batch twice are added together. */
export function parseMovementLines(raw: unknown, kind: MovementKind): { ok: true; lines: MovementLine[] } | { ok: false; message: string } {
  let data: unknown;
  try {
    data = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return { ok: false, message: "The lines could not be read. Reload the page and try again." };
  }
  if (!Array.isArray(data) || data.length === 0) return { ok: false, message: "Add at least one item." };
  if (data.length > 200) return { ok: false, message: "Up to 200 lines at a time." };

  const merged = new Map<string, MovementLine>();
  for (const entry of data) {
    if (!entry || typeof entry !== "object") return { ok: false, message: "A line could not be read." };
    const d = entry as Record<string, unknown>;
    const itemId = typeof d.itemId === "string" ? d.itemId.trim() : "";
    const unitId = typeof d.unitId === "string" ? d.unitId.trim() : "";
    if (!itemId) return { ok: false, message: "Choose an item on every line." };
    if (!unitId) return { ok: false, message: "Choose a unit on every line." };
    const qtyText = String(d.quantity ?? "").replace(/,/g, "").trim();
    const qty = Number(qtyText);
    if (!qtyText || !Number.isFinite(qty) || qty <= 0) return { ok: false, message: "Every line needs a quantity above zero." };
    const milli = Math.round(qty * 1000);
    if (Math.abs(milli - qty * 1000) > 1e-6) return { ok: false, message: "Use at most three decimal places." };
    if (qty > 9_999_999) return { ok: false, message: "That quantity is too large." };

    let unitCost: number | null = null;
    if (kind === "receive") {
      const costText = String(d.unitCost ?? "").replace(/[,\s$]/g, "").trim();
      if (costText) {
        unitCost = Number(costText);
        if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100_000_000) return { ok: false, message: "A cost isn't a valid amount." };
      }
    }
    const batchNumber = kind === "receive" && typeof d.batchNumber === "string" && d.batchNumber.trim() ? d.batchNumber.trim().slice(0, 60) : null;
    const expiresOn = kind === "receive" && typeof d.expiresOn === "string" && d.expiresOn.trim() ? d.expiresOn.trim() : null;
    if (expiresOn && (!DATE.test(expiresOn) || Number.isNaN(Date.parse(`${expiresOn}T00:00:00Z`)))) return { ok: false, message: "An expiry date isn't a valid date." };
    if (expiresOn && !batchNumber) return { ok: false, message: "Give the batch or lot number with its expiry date." };
    const batchId = kind !== "receive" && typeof d.batchId === "string" && d.batchId.trim() ? d.batchId.trim() : null;

    const reason = kind === "issue" && typeof d.reason === "string" && d.reason.trim() ? d.reason.trim().slice(0, 200) : null;

    const key = [itemId, unitId, batchNumber ?? "", batchId ?? "", unitCost ?? "", reason ?? ""].join("|");
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += milli;
      if (expiresOn && !existing.expiresOn) existing.expiresOn = expiresOn;
    } else {
      merged.set(key, { itemId, unitId, quantity: milli, unitCost, batchNumber, expiresOn, batchId, reason });
    }
  }
  return { ok: true, lines: [...merged.values()] };
}

/** A posted line for costing: +1 into stock, -1 out of it (moves inside stock don't count). */
export type CostLine = { sign: 1 | -1; quantity: number; unitCost: number | null };

/**
 * Weighted average cost of one base unit, replaying the item's lines oldest
 * first: stock in with a cost moves the average; stock in without one comes
 * in at the average; stock out leaves at the average. When stock runs out
 * the running value starts again. Falls back to the latest known cost when
 * nothing is on hand; null when no cost was ever recorded.
 */
export function weightedAverageCost(lines: CostLine[]): number | null {
  let quantity = 0;
  let value = 0;
  let lastCost: number | null = null;
  for (const line of lines) {
    if (line.quantity <= 0) continue;
    const average: number | null = quantity > 0 ? value / quantity : lastCost;
    if (line.sign > 0) {
      const cost = line.unitCost ?? average;
      if (line.unitCost !== null) lastCost = line.unitCost;
      quantity += line.quantity;
      if (cost !== null) value += line.quantity * cost;
    } else {
      quantity -= line.quantity;
      value -= line.quantity * (average ?? 0);
    }
    if (quantity <= 0) {
      if (quantity < 0 || value !== 0) lastCost = average ?? lastCost;
      quantity = 0;
      value = 0;
    }
  }
  const result = quantity > 0 && value > 0 ? value / quantity : lastCost;
  return result === null ? null : Math.round(result * 10000) / 10000;
}

/** Stock in (+1), out (-1) or moved within stock (0), from a line's locations. */
export function lineSign(fromLocationId: string | null, toLocationId: string | null): 1 | -1 | 0 {
  if (toLocationId && !fromLocationId) return 1;
  if (fromLocationId && !toLocationId) return -1;
  return 0;
}

/** "2026-12-18" (today) → now; an earlier day → noon Trinidad time that day. Refuses the future and over a year back. */
export function movementDate(value: string | null, now = new Date()): { ok: true; date: Date } | { ok: false; message: string } {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(now);
  if (!value || value === today) return { ok: true, date: now };
  if (!DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return { ok: false, message: "Enter a valid date." };
  if (value > today) return { ok: false, message: "The date can't be in the future." };
  const date = new Date(`${value}T12:00:00-04:00`);
  if (now.getTime() - date.getTime() > 366 * 24 * 3600 * 1000) return { ok: false, message: "The date can't be more than a year ago." };
  return { ok: true, date };
}
