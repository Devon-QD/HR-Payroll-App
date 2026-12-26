/**
 * Pure helpers for the Needs you queue: what comes first, what "Later" does,
 * and how many items were dealt with today.
 */

import { mayRotate, rotationKindOf, type AlertRotation } from "@/src/core/dashboard/alert-rotation";

type Queued = {
  id: string;
  urgency: "high" | "medium" | "low";
  dueInDays?: number;
};

/**
 * Where an item with no date sits among dated ones: urgent ones count as due
 * today, the rest come after everything due within a month.
 */
function sortDays(item: Queued): number {
  if (item.dueInDays !== undefined) return item.dueInDays;
  return item.urgency === "high" ? 0 : 30.5;
}

const URGENCY_RANK = { high: 0, medium: 1, low: 2 } as const;

/** Overdue first, then the nearest date. Ties go to the more urgent item. */
export function orderByDeadline<T extends Queued>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      sortDays(a) - sortDays(b) || URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency],
  );
}

/** Splits off the items put off with "Later". They are still waiting, so they still count. */
export function splitLater<T extends { id: string }>(
  items: readonly T[],
  laterIds: readonly string[],
): { open: T[]; later: T[] } {
  const ids = new Set(laterIds);
  return {
    open: items.filter((item) => !ids.has(item.id)),
    later: items.filter((item) => ids.has(item.id)),
  };
}

/**
 * The items the focus card takes turns showing: the one in focus and the others
 * of the same rotating kind, where this person lets that kind take turns, in
 * queue order. Pass only open items: ones put off with "Later" stay out.
 */
export function similarTo<T extends { id: string; category: string; personName?: string; dueInDays?: number }>(
  items: readonly T[],
  current: T,
  rotation: AlertRotation,
): T[] {
  if (!mayRotate(current, rotation)) return [current];
  const kind = rotationKindOf(current);
  return items.filter(
    (item) => item.id === current.id || (rotationKindOf(item) === kind && mayRotate(item, rotation)),
  );
}

/** The item `offset` places along, going round at either end. */
export function stepThrough<T extends { id: string }>(
  items: readonly T[],
  currentId: string,
  offset: 1 | -1,
): T {
  const index = items.findIndex((item) => item.id === currentId);
  return items[(index + offset + items.length) % items.length];
}

export function dueLabel(days: number): string {
  if (days === 0) return "Today";
  if (days < 0) return days === -1 ? "1 day late" : `${Math.abs(days)} days late`;
  return days === 1 ? "1 day left" : `${days} days left`;
}

/** Red once the date has passed; amber up to 30 days before, and for anything urgent. */
export function dueTone(item: Queued): "danger" | "warning" | "default" {
  const days = item.dueInDays;
  if (days !== undefined && days < 0) return "danger";
  return item.urgency === "high" || (days !== undefined && days <= 30) ? "warning" : "default";
}

/** What this person put off today, kept in this browser. Tomorrow it all comes back. */
export const NEEDS_YOU_LATER_KEY = "nx-needs-you-later";

export function parseLaterIds(raw: string | null, today: string): string[] {
  try {
    const value = JSON.parse(raw ?? "") as { day?: unknown; ids?: unknown };
    if (value?.day === today && Array.isArray(value.ids)) {
      return value.ids.filter((id): id is string => typeof id === "string");
    }
  } catch {
    // Missing or unreadable: nothing is put off.
  }
  return [];
}

/** Items seen today, kept in this browser so the count only moves when one is really gone. */
export type NeedsYouDay = { day: string; seen: string[] };

export const NEEDS_YOU_DAY_KEY = "nx-needs-you-day";

export function parseNeedsYouDay(raw: string | null, today: string): NeedsYouDay {
  try {
    const value = JSON.parse(raw ?? "") as Partial<NeedsYouDay>;
    if (value?.day === today && Array.isArray(value.seen)) {
      return { day: today, seen: value.seen.filter((id) => typeof id === "string") };
    }
  } catch {
    // Missing or unreadable: start the day afresh.
  }
  return { day: today, seen: [] };
}

/** Adds what is open now. Anything seen earlier today and no longer open is done. */
export function updateNeedsYouDay(
  stored: NeedsYouDay,
  openIds: readonly string[],
): { next: NeedsYouDay; doneCount: number } {
  const open = new Set(openIds);
  return {
    next: { day: stored.day, seen: [...new Set([...stored.seen, ...openIds])] },
    doneCount: stored.seen.filter((id) => !open.has(id)).length,
  };
}
