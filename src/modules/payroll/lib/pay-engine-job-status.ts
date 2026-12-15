/**
 * Pay engine step 2: the rules for background pay jobs that don't need the
 * database — retry timing, and the words a pay run page shows about a job.
 * Client-safe: pure.
 */

export const PAY_ENGINE_JOB_KINDS = ["RATE_CHANGE_RECALC", "POST_FOLLOW_UPS"] as const;
export type PayEngineJobKind = (typeof PAY_ENGINE_JOB_KINDS)[number];

/** Kinds that change a run's figures, so the run is held until they finish. */
export const HOLDING_JOB_KINDS: readonly PayEngineJobKind[] = ["RATE_CHANGE_RECALC"];

/** A job still RUNNING this long after its last sign of life was cut short (restart, crash). */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/** Wait before the next try: 30 s, then 2 min, then 5 min. */
export function retryDelayMs(attempt: number): number {
  return [30_000, 120_000, 300_000][Math.min(Math.max(attempt, 1), 3) - 1];
}

export type PayRunJobView = {
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  progressDone: number;
  progressTotal: number;
  progressLabel: string | null;
  lastError: string | null;
  /** This run was one the job could not recalculate. */
  failedThisRun: boolean;
};

/** One line for the pay run page, or null when there is nothing to say. */
export function payRunJobNotice(job: PayRunJobView | null): { tone: "info" | "warning"; text: string; active: boolean } | null {
  if (!job) return null;
  if (job.status === "QUEUED") {
    return { tone: "info", text: "A rate change is waiting to recalculate this pay run. It starts in a moment.", active: true };
  }
  if (job.status === "RUNNING") {
    const step = job.progressTotal > 0 ? ` (${Math.min(job.progressDone + 1, job.progressTotal)} of ${job.progressTotal})` : "";
    return { tone: "info", text: `Recalculating after a rate change${step}${job.progressLabel ? `: ${job.progressLabel}` : ""}.`, active: true };
  }
  if (job.status === "FAILED" || job.failedThisRun) {
    return {
      tone: "warning",
      text: `The background recalculation after a rate change did not finish for this pay run${job.lastError ? ` (${job.lastError})` : ""}. Press Calculate all.`,
      active: false,
    };
  }
  return null;
}
