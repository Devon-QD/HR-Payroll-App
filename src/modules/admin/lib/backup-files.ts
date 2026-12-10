/**
 * Backup bundles made by the server's nightly script (deploy/backup/hr-backup.sh):
 * `hr-payroll-<UTC stamp>.tar.gpg` in `daily/`, `weekly/` and `monthly/`.
 * Weekly and monthly entries are hard links of a daily one, so one name is one
 * backup. Pure helpers only; the file-system side is in data/backup-files.ts.
 */

export const BACKUP_TIERS = ["daily", "weekly", "monthly"] as const;
export type BackupTier = (typeof BACKUP_TIERS)[number];

const BUNDLE_NAME = /^hr-payroll-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.gpg$/;

/** Only names the backup script makes; never a path, never anything else. */
export function isBackupBundleName(name: string): boolean {
  return BUNDLE_NAME.test(name);
}

/** When the backup was taken, from its name (UTC). */
export function backupStampDate(name: string): Date | null {
  const match = BUNDLE_NAME.exec(name);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return Number.isNaN(date.getTime()) || date.getUTCMonth() !== mo - 1 ? null : date;
}

/** First 64-hex checksum in a `sha256sum` line ("<hash>  <name>"). */
export function parseSha256Line(text: string): string | null {
  const match = /^([0-9a-f]{64})\b/i.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

export type BackupFileEntry = {
  name: string;
  tier: BackupTier;
  bytes: number;
};

export type BackupFileRow = {
  name: string;
  takenAt: string;
  bytes: number;
  /** Which retention folders hold it (daily, weekly, monthly). */
  tiers: BackupTier[];
};

/** One row per backup, newest first, listing every folder that keeps it. */
export function mergeBackupEntries(entries: BackupFileEntry[]): BackupFileRow[] {
  const byName = new Map<string, BackupFileRow>();
  for (const entry of entries) {
    const takenAt = backupStampDate(entry.name);
    if (!takenAt) continue;
    const row = byName.get(entry.name);
    if (row) {
      if (!row.tiers.includes(entry.tier)) row.tiers.push(entry.tier);
    } else {
      byName.set(entry.name, { name: entry.name, takenAt: takenAt.toISOString(), bytes: entry.bytes, tiers: [entry.tier] });
    }
  }
  return [...byName.values()]
    .map((row) => ({ ...row, tiers: BACKUP_TIERS.filter((tier) => row.tiers.includes(tier)) }))
    .sort((a, b) => b.name.localeCompare(a.name));
}
