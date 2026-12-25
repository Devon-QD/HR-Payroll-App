import { STATUS_TONE, TONE_BADGE_VARIANT, type ToneBadgeVariant } from "@/src/lib/status-tone";
import type { Milli } from "@/src/modules/inventory/lib/quantity";

/** Stock requests: statuses and the rules for holding stock back. Pure. */

export const REQUEST_STATUSES = ["PENDING", "APPROVED", "ISSUED", "REJECTED", "RETURNED", "CANCELLED", "CLOSED"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  PENDING: "Waiting for approval",
  APPROVED: "Approved, to issue",
  ISSUED: "Issued",
  REJECTED: "Not approved",
  RETURNED: "Sent back",
  CANCELLED: "Withdrawn",
  CLOSED: "Closed",
};

/** Badge colour for each status: shared words follow src/lib/status-tone.ts. */
export const REQUEST_STATUS_TONE: Record<RequestStatus, ToneBadgeVariant> = {
  PENDING: TONE_BADGE_VARIANT[STATUS_TONE.PENDING],
  APPROVED: TONE_BADGE_VARIANT[STATUS_TONE.APPROVED],
  ISSUED: TONE_BADGE_VARIANT[STATUS_TONE.ISSUED],
  REJECTED: TONE_BADGE_VARIANT[STATUS_TONE.REJECTED],
  // Sent back to the requester to fix: needs their attention.
  RETURNED: TONE_BADGE_VARIANT.warning,
  CANCELLED: TONE_BADGE_VARIANT[STATUS_TONE.CANCELLED],
  CLOSED: TONE_BADGE_VARIANT[STATUS_TONE.CLOSED],
};

/** Still open: stock may be held for it or given out. */
export const OPEN_REQUEST_STATUSES: readonly RequestStatus[] = ["PENDING", "APPROVED"];

/** Workflow Studio request type for stock requests. */
export const STOCK_REQUEST_TYPE = "inventory.request";

export type BalanceOption = { locationId: string; batchId: string | null; available: Milli; expiresOn: string | null; locationName: string };
export type Allocation = { locationId: string; batchId: string | null; quantity: Milli };

/**
 * Where to hold `need` from: the requested place first, then the place with
 * the most available; within a place, the batch that expires first. Takes
 * only what is available, so it may come out short (the rest waits).
 */
export function planReservation(need: Milli, options: BalanceOption[], preferredLocationId: string | null): Allocation[] {
  if (need <= 0) return [];
  const byPlace = new Map<string, BalanceOption[]>();
  for (const o of options) if (o.available > 0) byPlace.set(o.locationId, [...(byPlace.get(o.locationId) ?? []), o]);
  const places = [...byPlace.entries()].sort(([a, x], [b, y]) => {
    if (a === preferredLocationId) return -1;
    if (b === preferredLocationId) return 1;
    const total = (list: BalanceOption[]) => list.reduce((s, o) => s + o.available, 0);
    return total(y) - total(x) || x[0]!.locationName.localeCompare(y[0]!.locationName);
  });
  const out: Allocation[] = [];
  let left = need;
  for (const [, list] of places) {
    const batches = [...list].sort((x, y) => (x.expiresOn ?? "9999").localeCompare(y.expiresOn ?? "9999"));
    for (const b of batches) {
      if (left <= 0) return out;
      const take = Math.min(left, b.available);
      out.push({ locationId: b.locationId, batchId: b.batchId, quantity: take });
      left -= take;
    }
  }
  return out;
}

/** Still to hold for a line: asked for, less given out, less already held. */
export function stillToHold(line: { quantity: Milli; issued: Milli; held: Milli }): Milli {
  return Math.max(0, line.quantity - line.issued - line.held);
}

/** The request's status once lines change: everything given out = ISSUED. */
export function settledStatus(lines: { quantity: Milli; issued: Milli }[]): "ISSUED" | "APPROVED" {
  return lines.length > 0 && lines.every((l) => l.issued >= l.quantity) ? "ISSUED" : "APPROVED";
}

/** "2 × A4 paper, 1 × Stapler and 3 more". */
export function itemsSummary(lines: { quantity: { toString(): string }; item: { name: string } }[]): string {
  const shown = lines.slice(0, 2).map((l) => `${Number(l.quantity.toString()).toLocaleString("en-TT")} × ${l.item.name}`);
  return lines.length > 2 ? `${shown.join(", ")} and ${lines.length - 2} more` : shown.join(", ");
}

export function requestPersonName(p: { firstName: string; lastName: string; preferredName?: string | null }): string {
  return `${p.preferredName?.trim() || p.firstName} ${p.lastName}`.trim();
}
