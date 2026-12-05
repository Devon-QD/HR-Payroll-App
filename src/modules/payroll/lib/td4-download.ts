/** Year from a query string, defaulting to last year (the TD4 season runs Jan–Feb). */
export function resolveTd4Year(raw: string | null | undefined, now: Date = new Date()): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100 ? parsed : now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);
}
