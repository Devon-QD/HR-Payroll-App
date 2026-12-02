/**
 * Archive rules (pure, client-safe).
 *
 * Archiving is a per-person hide. Conversations and requests come back on
 * their own when something new happens after they were archived (a new
 * message, a desk reply, a status change), so nothing new is ever hidden.
 * Notifications stay archived until unarchived.
 */
export function stillArchived(archivedAt: Date | string | null | undefined, lastActivityAt: Date | string): boolean {
  if (archivedAt == null) return false;
  const archived = typeof archivedAt === "string" ? Date.parse(archivedAt) : archivedAt.getTime();
  const activity = typeof lastActivityAt === "string" ? Date.parse(lastActivityAt) : lastActivityAt.getTime();
  if (Number.isNaN(archived) || Number.isNaN(activity)) return false;
  return activity <= archived;
}

/** A bulk selection: unique, non-empty ids, at most `limit`. */
export function cleanIds(value: unknown, limit = 200): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 64);
  return [...new Set(ids)].slice(0, limit);
}

/** "2 archived", "1 deleted · 1 can only be withdrawn" … */
export function bulkSummary(verb: string, done: number, skipped: { count: number; reason: string } | null = null): string {
  const head = done === 0 && skipped?.count ? `Nothing ${verb}` : `${done} ${verb}`;
  return skipped && skipped.count > 0 ? `${head} · ${skipped.count} ${skipped.reason}` : head;
}
