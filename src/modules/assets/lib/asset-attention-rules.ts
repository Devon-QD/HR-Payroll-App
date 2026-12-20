import { isoDateInTimeZone } from "@/src/lib/today";

/**
 * Attention flags that already have a stored rule.
 * Warranty "expiring soon" uses the 90-day window shared by the register
 * badge, hub metric (`/assets?warranty=90`), and warranty reminder job.
 * Optional identifiers (serial, asset tag, supplier) are not flagged.
 * Assignment is overdue only when expectedReturnAt is stored and past.
 */

export const WARRANTY_EXPIRING_SOON_DAYS = 90;

export type WarrantyAttention = {
  kind: "expired" | "expiring";
  /** Whole calendar days until warrantyEndsOn. Negative when expired. */
  daysUntilEnd: number;
  endsOn: string;
};

export function warrantyAttention(
  warrantyEndsOn: string | null | undefined,
  now: Date = new Date(),
): WarrantyAttention | null {
  if (!warrantyEndsOn) return null;
  const endsOn = warrantyEndsOn.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return null;

  const end = new Date(`${endsOn}T00:00:00`);
  if (Number.isNaN(end.getTime())) return null;

  // Today's calendar date in the business time zone, not the server's.
  const today = new Date(`${isoDateInTimeZone(now)}T00:00:00`);
  const daysUntilEnd = Math.round(
    (end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (daysUntilEnd < 0) {
    return { kind: "expired", daysUntilEnd, endsOn };
  }
  if (daysUntilEnd <= WARRANTY_EXPIRING_SOON_DAYS) {
    return { kind: "expiring", daysUntilEnd, endsOn };
  }
  return null;
}

export type WarrantyRegisterLabel =
  | { kind: "active"; endsOn: string }
  | { kind: "expired"; endsOn: string }
  | { kind: "missing" };

/**
 * Register/detail warranty copy from warrantyEndsOn only.
 * A blank date is "missing", never "expired".
 */
export function warrantyRegisterLabel(
  warrantyEndsOn: string | null | undefined,
  now: Date = new Date(),
): WarrantyRegisterLabel {
  if (!warrantyEndsOn?.trim()) return { kind: "missing" };
  const endsOn = warrantyEndsOn.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { kind: "missing" };
  const attention = warrantyAttention(warrantyEndsOn, now);
  if (attention?.kind === "expired") return { kind: "expired", endsOn };
  return { kind: "active", endsOn };
}

/** Open loan is overdue only when a return date was stored and is before today (business time zone). */
export function isOpenLoanOverdue(
  expectedReturnAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!expectedReturnAt) return false;
  const due = expectedReturnAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  return due < isoDateInTimeZone(now);
}
