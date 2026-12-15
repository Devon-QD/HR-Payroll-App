/**
 * Pay engine step 2: the rules for background pay jobs that don't need the
 * database — retry timing, and the words a pay run page shows about a job.
 * Client-safe: pure.
 */

export const PAY_ENGINE_JOB_KINDS = ["RATE_CHANGE_RECALC", "POST_FOLLOW_UPS", "INPUTS_REFRESH", "INPUTS_CHANGED"] as const;
export type PayEngineJobKind = (typeof PAY_ENGINE_JOB_KINDS)[number];

/** Kinds that change a run's figures, so the run is held until they finish. */
export const HOLDING_JOB_KINDS: readonly PayEngineJobKind[] = ["RATE_CHANGE_RECALC", "INPUTS_REFRESH"];

/** Kinds a pay run page reports on. INPUTS_CHANGED is a note, never queued. */
export const PAY_RUN_NOTICE_KINDS: readonly PayEngineJobKind[] = ["RATE_CHANGE_RECALC", "INPUTS_REFRESH", "INPUTS_CHANGED"];

export const OUT_OF_DATE_REASON = "Pay data changed since this run was approved. Press Calculate all to update it; it then needs approving again.";

/** A job still RUNNING this long after its last sign of life was cut short (restart, crash). */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/** Wait before the next try: 30 s, then 2 min, then 5 min. */
export function retryDelayMs(attempt: number): number {
  return [30_000, 120_000, 300_000][Math.min(Math.max(attempt, 1), 3) - 1];
}

export type PayRunJobView = {
  kind: PayEngineJobKind;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  progressDone: number;
  progressTotal: number;
  progressLabel: string | null;
  lastError: string | null;
  /** This run was one the job could not recalculate. */
  failedThisRun: boolean;
  /** What changed, per person (inputs kinds). */
  changes: string[];
  /** When it finished (ISO), or null. */
  finishedAt: string | null;
};

export type PayRunJobNoticeView = {
  tone: "info" | "warning";
  title: string;
  text: string;
  changes: string[];
  active: boolean;
};

/** What the pay run page says about background work, or null. */
export function payRunJobNotice(job: PayRunJobView | null): PayRunJobNoticeView | null {
  if (!job) return null;
  const changes = job.changes.slice(0, 20);
  if (job.kind === "INPUTS_CHANGED") {
    return { tone: "warning", title: "Pay data changed since approval", text: OUT_OF_DATE_REASON, changes, active: false };
  }
  const what = job.kind === "INPUTS_REFRESH" ? "Pay data changed" : "A rate change";
  if (job.status === "QUEUED") {
    return { tone: "info", title: "Recalculating in the background", text: `${what}, so this pay run is about to be recalculated.`, changes, active: true };
  }
  if (job.status === "RUNNING") {
    const step = job.progressTotal > 1 ? ` (${Math.min(job.progressDone + 1, job.progressTotal)} of ${job.progressTotal})` : "";
    return {
      tone: "info",
      title: "Recalculating in the background",
      text: `${what}, so this pay run is being recalculated${step}${job.progressLabel ? `: ${job.progressLabel}` : ""}.`,
      changes,
      active: true,
    };
  }
  if (job.status === "FAILED" || job.failedThisRun) {
    return {
      tone: "warning",
      title: "Recalculation did not finish",
      text: `${what}, but the background recalculation did not finish for this pay run${job.lastError ? ` (${job.lastError})` : ""}. Press Calculate all.`,
      changes,
      active: false,
    };
  }
  if (job.kind === "INPUTS_REFRESH") {
    return { tone: "info", title: "Updated automatically", text: "Pay data changed, so this draft was recalculated:", changes, active: false };
  }
  return null;
}
