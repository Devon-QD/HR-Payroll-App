import "server-only";

import { randomBytes } from "node:crypto";
import { mkdir, open, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";

import { isRestoreUploadId, restoreUploadFileName } from "@/src/modules/admin/lib/backup-restore";

/**
 * Where uploaded backups wait for the server's restore helper: a volume
 * mounted read-write into the app and read by the helper
 * (docker-compose.production.yml, RESTORE_INCOMING_DIR).
 */
export function restoreIncomingDir(): string {
  return process.env.RESTORE_INCOMING_DIR?.trim() || "/app/restore-incoming";
}

export async function isRestoreIncomingAvailable(): Promise<boolean> {
  try {
    return (await stat(restoreIncomingDir())).isDirectory();
  } catch {
    return false;
  }
}

function uploadPath(id: string): string {
  return path.join(restoreIncomingDir(), restoreUploadFileName(id));
}

export function newRestoreUploadId(): string {
  return randomBytes(16).toString("hex");
}

/** Size so far, or null when there is no such upload. */
export async function restoreUploadSize(id: string): Promise<number | null> {
  if (!isRestoreUploadId(id)) return null;
  try {
    const info = await stat(uploadPath(id));
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

/** Appends one chunk. The caller has checked the offset with chunkFits. */
export async function appendRestoreChunk(id: string, chunk: Uint8Array, create: boolean): Promise<number> {
  await mkdir(restoreIncomingDir(), { recursive: true });
  const handle = await open(uploadPath(id), create ? "wx" : "a", 0o640);
  try {
    await handle.write(chunk);
  } finally {
    await handle.close();
  }
  return (await stat(uploadPath(id))).size;
}

export async function readRestoreUploadStart(id: string, bytes = 4): Promise<Uint8Array> {
  const handle = await open(uploadPath(id), "r");
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Removes uploads older than a day that never became a restore. */
export async function pruneStaleRestoreUploads(keep: Set<string>, now = Date.now()): Promise<void> {
  let names: string[];
  try {
    names = await readdir(restoreIncomingDir());
  } catch {
    return;
  }
  for (const name of names) {
    const id = name.replace(/\.tar\.gpg$/, "");
    if (!isRestoreUploadId(id) || name !== restoreUploadFileName(id) || keep.has(id)) continue;
    try {
      const info = await stat(uploadPath(id));
      if (now - info.mtimeMs > 24 * 60 * 60 * 1000) await unlink(uploadPath(id));
    } catch {
      // Already gone.
    }
  }
}
