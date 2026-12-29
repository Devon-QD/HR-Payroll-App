import type { HistoryEvent } from "@/src/modules/assets/lib/resource-history";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const valid = (value: string | undefined): value is string => Boolean(value && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
const back = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The days Activity shows: what was asked for, else the last 30 days. Never past today, never back to front. */
export function activityRange(asked: { from?: string; to?: string }, today: string): { from: string; to: string } {
  const to = valid(asked.to) && asked.to < today ? asked.to : today;
  const from = valid(asked.from) ? asked.from : back(to, 29);
  return from <= to ? { from, to } : { from: to, to: from > today ? today : from };
}

/** Every word typed is somewhere in what the line says. */
export function findEvents(events: readonly HistoryEvent[], query: string): HistoryEvent[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...events];
  return events.filter((event) => {
    const text = [event.title, event.detail, event.by, event.asset?.name, event.asset?.number].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
