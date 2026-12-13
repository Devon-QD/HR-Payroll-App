/**
 * The progress window of a restore (Settings → Backups). The server's helper
 * writes `stage` and `progress` on the run (deploy/backup/hr-restore.sh); the
 * window asks for them every few seconds. Pure and client-safe.
 */
export const RESTORE_STAGES = [
  { code: "CHECK", label: "Open and check the backup" },
  { code: "SAVE_CURRENT", label: "Save this install's current data first" },
  { code: "LOAD", label: "Load people, payroll, settings and other records" },
  { code: "FILES", label: "Copy documents and photos" },
  { code: "SWITCH", label: "Switch over and restart the app" },
] as const;

export type RestoreStageCode = (typeof RESTORE_STAGES)[number]["code"];

export type RestoreProgress = {
  status: "REQUESTED" | "RUNNING" | "OK" | "FAILED";
  stage: RestoreStageCode | null;
  percent: number;
  /** Why it stopped; only on FAILED. */
  message: string | null;
};

/** No sign of the helper for this long after asking: say so instead of waiting silently. */
export const RESTORE_PICKUP_WARNING_MS = 6 * 60 * 1000;

const RUN_ID = /^[a-f0-9]{32}$/;

/** Restore runs get a random id: it is the key to the public progress address. */
export function isRestoreRunId(value: string): boolean {
  return RUN_ID.test(value);
}

export function toRestoreProgress(run: { status: string; stage: string | null; progress: number | null; detail: string | null }): RestoreProgress {
  const stage = RESTORE_STAGES.find((s) => s.code === run.stage)?.code ?? null;
  const percent = Math.min(100, Math.max(0, run.progress ?? 0));
  switch (run.status) {
    case "REQUESTED":
      return { status: "REQUESTED", stage: null, percent: 0, message: null };
    case "RUNNING":
      return { status: "RUNNING", stage, percent: Math.min(percent, 99), message: null };
    case "OK":
    case "PARTIAL":
      return { status: "OK", stage: null, percent: 100, message: null };
    default:
      return { status: "FAILED", stage, percent, message: run.detail ?? "The restore did not finish." };
  }
}

export type StageState = "done" | "current" | "waiting";

export function stageStates(progress: RestoreProgress): StageState[] {
  if (progress.status === "OK") return RESTORE_STAGES.map(() => "done");
  const at = RESTORE_STAGES.findIndex((s) => s.code === progress.stage);
  return RESTORE_STAGES.map((_, index) => (index < at ? "done" : index === at ? "current" : "waiting"));
}

/** The helper marks itself at every look; a restore or backup can keep it busy for a while. */
export const BACKUP_HELPER_MAX_AGE_MS = 15 * 60 * 1000;
/** Servers whose helper predates the marker: a nightly backup this recent shows it works. */
export const NIGHTLY_MAX_AGE_MS = 36 * 60 * 60 * 1000;

/** Whether anything on the server will pick up a backup, test or restore. */
export function isBackupHelperReady(
  seen: { marker: Date | null; busy: boolean; lastNightly: Date | null },
  now: Date = new Date(),
): boolean {
  if (seen.busy) return true;
  if (seen.marker) return now.getTime() - seen.marker.getTime() <= BACKUP_HELPER_MAX_AGE_MS;
  return Boolean(seen.lastNightly) && now.getTime() - seen.lastNightly!.getTime() <= NIGHTLY_MAX_AGE_MS;
}

export const NO_BACKUP_HELPER_MESSAGE =
  "This server's backup helper isn't running, so nothing would happen. Start it first: see Backups in the install guide.";
