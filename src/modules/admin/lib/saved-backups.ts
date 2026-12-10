import type { BackupFileRow } from "@/src/modules/admin/lib/backup-files";
import type { BackupRunRow } from "@/src/modules/admin/data/backup-settings";

/** A backup on the server, with the run that made it (when still recorded). */
export type SavedBackupRow = BackupFileRow & {
  run: Pick<BackupRunRow, "id" | "status" | "trigger" | "usbState" | "networkState" | "requestedBy"> | null;
};

/**
 * One list instead of two: saved files joined to the backup runs that made
 * them (by file name, or the nightly id bk_<stamp>). Runs without a saved file
 * (tests, restores, failed or pruned backups, anything still waiting) are
 * returned as `activity`.
 */
export function mergeSavedBackups(files: BackupFileRow[], runs: BackupRunRow[]): { saved: SavedBackupRow[]; activity: BackupRunRow[] } {
  const byName = new Map<string, BackupRunRow>();
  for (const run of runs) {
    if (run.kind !== "BACKUP") continue;
    const name = run.fileName ?? (/^bk_(\d{8}T\d{6}Z)$/.exec(run.id)?.[1] ? `hr-payroll-${run.id.slice(3)}.tar.gpg` : null);
    if (name && !byName.has(name)) byName.set(name, run);
  }
  const used = new Set<string>();
  const saved = files.map((file) => {
    const run = byName.get(file.name) ?? null;
    if (run) used.add(run.id);
    return {
      ...file,
      run: run
        ? { id: run.id, status: run.status, trigger: run.trigger, usbState: run.usbState, networkState: run.networkState, requestedBy: run.requestedBy }
        : null,
    };
  });
  return { saved, activity: runs.filter((run) => !used.has(run.id)) };
}
