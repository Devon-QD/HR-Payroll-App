import "server-only";

import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  BACKUP_TIERS,
  isBackupBundleName,
  mergeBackupEntries,
  parseSha256Line,
  type BackupFileEntry,
  type BackupFileRow,
  type BackupTier,
} from "@/src/modules/admin/lib/backup-files";

/**
 * The server's backup folder, mounted read-only into the app container
 * (docker-compose.production.yml). Absent on installs without it.
 */
export function backupFilesRoot(): string {
  return process.env.BACKUP_FILES_DIR?.trim() || "/app/backups";
}

export type BackupFilesListing =
  | { available: true; files: BackupFileRow[] }
  | { available: false; files: [] };

export async function listBackupFiles(): Promise<BackupFilesListing> {
  const root = backupFilesRoot();
  const entries: BackupFileEntry[] = [];
  let anyFolder = false;
  for (const tier of BACKUP_TIERS) {
    let names: string[];
    try {
      names = await readdir(path.join(root, tier));
      anyFolder = true;
    } catch {
      continue;
    }
    for (const name of names) {
      if (!isBackupBundleName(name)) continue;
      try {
        const stat = await lstat(path.join(root, tier, name));
        if (stat.isFile()) entries.push({ name, tier, bytes: stat.size });
      } catch {
        // Pruned between listing and stat; skip it.
      }
    }
  }
  return anyFolder ? { available: true, files: mergeBackupEntries(entries) } : { available: false, files: [] };
}

export type ResolvedBackupFile = { absolutePath: string; tier: BackupTier; bytes: number; sha256: string | null };

/**
 * Finds a bundle by its exact name. The name must match the backup script's
 * pattern, so it can never point outside the backup folders.
 */
export async function resolveBackupFile(name: string): Promise<ResolvedBackupFile | null> {
  if (!isBackupBundleName(name)) return null;
  const root = backupFilesRoot();
  for (const tier of BACKUP_TIERS) {
    const absolutePath = path.join(root, tier, name);
    try {
      const stat = await lstat(absolutePath);
      if (!stat.isFile()) continue;
      let sha256: string | null = null;
      try {
        sha256 = parseSha256Line(await readFile(`${absolutePath}.sha256`, "utf8"));
      } catch {
        sha256 = null;
      }
      return { absolutePath, tier, bytes: stat.size, sha256 };
    } catch {
      continue;
    }
  }
  return null;
}
