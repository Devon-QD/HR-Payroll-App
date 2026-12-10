import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";

import { renderProfilePhotoVariant } from "./profile-photo-image";
import {
  PROFILE_PHOTO_DEFAULT_MAX_UPLOAD_BYTES,
  PROFILE_PHOTO_MIME_TYPES,
  type ProfilePhotoVariant,
} from "./profile-photo-shared";

export {
  PROFILE_PHOTO_MIME_TYPES,
  PROFILE_PHOTO_SELF_SERVICE_SETTING,
  profilePhotoUrl,
} from "./profile-photo-shared";

const STORAGE_PREFIX = "profile-photo";
const VARIANT_DIR = "variants";

/**
 * Largest photo upload, in bytes. `PROFILE_PHOTO_MAX_UPLOAD_MB` overrides
 * the 10 MB default (1–50 MB; anything else falls back to the default).
 */
export function profilePhotoMaxUploadBytes(
  env: Record<string, string | undefined> = process.env,
): number {
  const mb = Number(env.PROFILE_PHOTO_MAX_UPLOAD_MB);
  if (Number.isFinite(mb) && mb >= 1 && mb <= 50) {
    return Math.round(mb * 1024 * 1024);
  }
  return PROFILE_PHOTO_DEFAULT_MAX_UPLOAD_BYTES;
}

export function resolveProfilePhotoAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

function employeeFolder(organizationId: string, employeeId: string): string {
  return path.posix.join(
    STORAGE_PREFIX,
    safeStoredFileName(organizationId),
    safeStoredFileName(employeeId),
  );
}

/**
 * Writes an already-sanitised photo under
 * uploads/profile-photo/<org>/<employee>/. Each upload gets its own key, so
 * a replaced photo stays on disk as the previous version (StoredFile chain)
 * and a failed save never touches the current photo.
 */
export async function storeProfilePhotoFile(input: {
  organizationId: string;
  employeeId: string;
  file: File;
}): Promise<StoredFileMeta> {
  const extension =
    input.file.type === "image/png"
      ? "png"
      : input.file.type === "image/webp"
        ? "webp"
        : "jpg";
  const storageKey = path.posix.join(
    employeeFolder(input.organizationId, input.employeeId),
    `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-photo.${extension}`,
  );

  return storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolveProfilePhotoAbsolutePath,
    maxBytes: profilePhotoMaxUploadBytes(),
    allowedMimeTypes: PROFILE_PHOTO_MIME_TYPES,
  });
}

/* ── Resized copies ─────────────────────────────────────────────────────
 * Made on first request and kept next to the photo as
 * variants/<storedFileId>-<size>.webp. They are derived data: deleting them
 * is always safe (they are made again), and they are removed when the photo
 * is replaced or removed. */

function variantKey(
  organizationId: string,
  employeeId: string,
  storedFileId: string,
  size: ProfilePhotoVariant,
): string {
  return path.posix.join(
    employeeFolder(organizationId, employeeId),
    VARIANT_DIR,
    `${safeStoredFileName(storedFileId)}-${size}.webp`,
  );
}

const pending = new Map<string, Promise<Buffer>>();

/**
 * The resized copy of a stored photo, from the disk cache or made now.
 * Concurrent requests for the same copy share one render.
 */
export async function getProfilePhotoVariant(input: {
  organizationId: string;
  employeeId: string;
  storedFileId: string;
  storageKey: string;
  size: ProfilePhotoVariant;
}): Promise<Buffer> {
  const key = variantKey(
    input.organizationId,
    input.employeeId,
    input.storedFileId,
    input.size,
  );
  const absolute = resolveProfilePhotoAbsolutePath(key);
  try {
    return await readFile(absolute);
  } catch {
    // Not made yet.
  }

  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const job = (async () => {
    const source = await readFile(resolveProfilePhotoAbsolutePath(input.storageKey));
    const bytes = await renderProfilePhotoVariant(source, input.size);
    try {
      await mkdir(path.dirname(absolute), { recursive: true });
      const temp = `${absolute}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temp, bytes);
      await rename(temp, absolute);
    } catch (error) {
      // The copy is still served; only caching failed.
      console.error("Profile photo variant cache write failed:", error);
    }
    return bytes;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

/**
 * Removes resized copies that don't belong to `keepStoredFileId` (all of
 * them when it is null). Best-effort; never throws.
 */
export async function pruneProfilePhotoVariants(input: {
  organizationId: string;
  employeeId: string;
  keepStoredFileId: string | null;
}): Promise<number> {
  const folder = path.posix.join(
    employeeFolder(input.organizationId, input.employeeId),
    VARIANT_DIR,
  );
  let removed = 0;
  try {
    const dir = resolveProfilePhotoAbsolutePath(folder);
    const keepPrefix = input.keepStoredFileId
      ? `${safeStoredFileName(input.keepStoredFileId)}-`
      : null;
    for (const name of await readdir(dir)) {
      if (keepPrefix && name.startsWith(keepPrefix) && !name.endsWith(".tmp")) {
        continue;
      }
      try {
        await unlink(path.join(dir, name));
        removed += 1;
      } catch {
        // Already gone.
      }
    }
  } catch {
    // No variants folder.
  }
  return removed;
}
