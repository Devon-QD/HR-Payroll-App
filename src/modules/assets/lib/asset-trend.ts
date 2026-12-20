import { APP_TIME_ZONE } from "@/src/lib/today";
/**
 * "Since the start of the month" hints for the Assets tiles, from the
 * monthly snapshot. Client-safe and pure.
 */

export type AssetCounts = { total: number; assigned: number; available: number; inRepair: number; overdueLoans: number };

export function periodKeyOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** "+3 since 1 Dec", "−1 since 1 Dec", "No change since 1 Dec"; null without a baseline. */
export function trendHint(current: number, baseline: number | null | undefined, since: string | null): string | null {
  if (baseline == null || !since) return null;
  const delta = current - baseline;
  if (delta === 0) return `No change since ${since}`;
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta)} since ${since}`;
}

/** "1 Dec" for a snapshot taken on the 1st, else its actual day ("3 Dec"). */
export function sinceLabel(takenAt: Date): string {
  return takenAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: APP_TIME_ZONE });
}
