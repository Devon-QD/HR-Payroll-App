import "server-only";

import { readFile } from "node:fs/promises";

import { cleanBackupPassphrase } from "@/src/modules/admin/lib/backup-passphrase";

/**
 * Where the server's backup poller leaves a copy of the backup passphrase for
 * the app (deploy/backup/hr-backup-poll.sh → share_passphrase_with_app). Only
 * system administrators see it, after a recent two-step check, from
 * Settings → Backups; every view is audited.
 */
export function backupPassphraseFile(): string {
  return process.env.BACKUP_PASSPHRASE_FILE?.trim() || "/app/backup-secret/passphrase";
}

/** The passphrase, or null when this server hasn't shared it with the app. */
export async function readBackupPassphrase(): Promise<string | null> {
  try {
    return cleanBackupPassphrase(await readFile(backupPassphraseFile(), "utf8"));
  } catch {
    return null;
  }
}
