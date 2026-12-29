/** One history for an asset, a person and a place. Pure, client-safe (reads: data/get-resource-history.ts). */

export const HISTORY_GROUPS = ["hands", "moves", "repairs", "counts", "supplies", "other"] as const;
export type HistoryGroup = (typeof HISTORY_GROUPS)[number];
export const HISTORY_GROUP_LABELS: Record<HistoryGroup, string> = {
  hands: "Given and returned",
  moves: "Moved",
  repairs: "Repairs and service",
  counts: "Counted and seen",
  supplies: "Supplies",
  other: "Added and ended",
};

export type HistoryEvent = {
  id: string;
  group: HistoryGroup;
  /** Calendar day, YYYY-MM-DD. */
  on: string;
  /** Orders events within a day; never shown. */
  sort: number;
  title: string;
  /** Said at the time, and what else is known. */
  detail: string | null;
  by: string | null;
  /** The asset it happened to, where the page is not about that asset. */
  asset: { id: string; number: string; name: string } | null;
  href: string | null;
};

const DAY = 86_400_000;

/** A date typed on a form is stored at midnight UTC; it has no time of day to go by. */
export const isDateOnly = (at: Date) => at.getTime() % DAY === 0;

/** When it went out: the moment it was recorded, if that was the same day. */
export function outAt(assignedAt: Date, createdAt: Date): number {
  const sameDay = assignedAt.toISOString().slice(0, 10) === createdAt.toISOString().slice(0, 10);
  return (isDateOnly(assignedAt) && sameDay ? createdAt : assignedAt).getTime();
}

/** It comes back after it went out, also when both have the same date and no time. */
export function backAt(returnedAt: Date, out: number): number {
  return Math.max(returnedAt.getTime(), out + 1);
}

/** Newest first; two things at the same moment keep the order they were given in. */
export function newestFirst(events: readonly HistoryEvent[]): HistoryEvent[] {
  return [...events].sort((a, b) => (a.on === b.on ? b.sort - a.sort : a.on < b.on ? 1 : -1));
}

/** The groups that have something in them, for the filter. */
export function groupsIn(events: readonly HistoryEvent[]): HistoryGroup[] {
  return HISTORY_GROUPS.filter((group) => events.some((event) => event.group === group));
}
