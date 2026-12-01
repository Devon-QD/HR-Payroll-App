import path from "node:path";

import {
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";

import {
  PROFILE_PHOTO_MAX_BYTES,
  PROFILE_PHOTO_MIME_TYPES,
} from "./profile-photo-shared";

export {
  PROFILE_PHOTO_MAX_BYTES,
  PROFILE_PHOTO_MIME_TYPES,
  PROFILE_PHOTO_SELF_SERVICE_SETTING,
  profilePhotoUrl,
} from "./profile-photo-shared";

const STORAGE_PREFIX = "profile-photo";

export function resolveProfilePhotoAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

/**
 * Writes a cropped square photo under uploads/profile-photo/<org>/<employee>/.
 * Each upload gets its own key, so a replaced photo stays on disk as the
 * previous version (StoredFile chain).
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
    STORAGE_PREFIX,
    safeStoredFileName(input.organizationId),
    safeStoredFileName(input.employeeId),
    `${Date.now()}-photo.${extension}`,
  );

  return storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolveProfilePhotoAbsolutePath,
    maxBytes: PROFILE_PHOTO_MAX_BYTES,
    allowedMimeTypes: PROFILE_PHOTO_MIME_TYPES,
  });
}
