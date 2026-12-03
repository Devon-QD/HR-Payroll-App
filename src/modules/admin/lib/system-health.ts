/**
 * Uptime / health rules for the system-health job. Client-safe and pure.
 */

export type HealthProblem = { code: string; message: string };

/** The scheduler runs every 15 minutes; more than 40 means it wasn't running. */
export const DOWNTIME_GAP_MINUTES = 40;
export const DISK_MIN_FREE_FRACTION = 0.1;
export const DISK_MIN_FREE_BYTES = 5 * 1024 ** 3;
export const HEALTH_RETENTION_DAYS = 30;

export function diskProblem(freeBytes: number, totalBytes: number): HealthProblem | null {
  if (totalBytes <= 0) return null;
  if (freeBytes < DISK_MIN_FREE_BYTES || freeBytes / totalBytes < DISK_MIN_FREE_FRACTION) {
    const gib = (freeBytes / 1024 ** 3).toFixed(1);
    const pct = Math.round((freeBytes / totalBytes) * 100);
    return { code: "DISK_LOW", message: `Uploads storage is nearly full: ${gib} GB (${pct}%) free.` };
  }
  return null;
}

export function gapMinutes(previous: Date | null, now: Date): number | null {
  return previous ? Math.round((now.getTime() - previous.getTime()) / 60_000) : null;
}

export function downtimeProblem(gap: number | null, previous: Date | null): HealthProblem | null {
  if (gap == null || !previous || gap <= DOWNTIME_GAP_MINUTES) return null;
  const hours = gap >= 120 ? `${(gap / 60).toFixed(1)} hours` : `${gap} minutes`;
  return {
    code: "DOWNTIME",
    message: `The app was unavailable or not running its background checks for about ${hours} (since ${previous.toISOString().slice(0, 16).replace("T", " ")} UTC).`,
  };
}

/** What to tell administrators: problems that are new, and ones that cleared. */
export function healthChanges(
  previous: readonly HealthProblem[],
  current: readonly HealthProblem[],
): { appeared: HealthProblem[]; cleared: HealthProblem[] } {
  const before = new Set(previous.map((problem) => problem.code));
  const now = new Set(current.map((problem) => problem.code));
  return {
    // A downtime notice is a one-off report, always new when present.
    appeared: current.filter((problem) => problem.code === "DOWNTIME" || !before.has(problem.code)),
    cleared: previous.filter((problem) => problem.code !== "DOWNTIME" && !now.has(problem.code)),
  };
}
