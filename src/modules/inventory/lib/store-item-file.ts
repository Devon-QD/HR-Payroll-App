import path from "node:path";

import {
  readStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";

const STORAGE_PREFIX = "inventory-file";
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function resolveInventoryFileAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

export async function readInventoryFile(storageKey: string): Promise<Buffer> {
  return readStoredFile(storageKey, resolveInventoryFileAbsolutePath);
}

/** An item's photo or document, under uploads/inventory-file/<org>/<item>/. */
export async function storeInventoryItemFile({
  organizationId,
  itemId,
  file,
  photo,
}: {
  organizationId: string;
  itemId: string;
  file: File;
  photo: boolean;
}): Promise<StoredFileMeta> {
  const fileName = safeStoredFileName(file.name || (photo ? "photo" : "attachment"));
  const storageKey = path.posix.join(STORAGE_PREFIX, safeStoredFileName(organizationId), safeStoredFileName(itemId), `${Date.now()}-${fileName}`);
  return storeUploadedFile({
    storageKey,
    file,
    resolveAbsolutePath: resolveInventoryFileAbsolutePath,
    ...(photo ? { allowedMimeTypes: PHOTO_TYPES, maxBytes: 8 * 1024 * 1024 } : {}),
  });
}

/** A delivery note, invoice or other paper for one movement, under uploads/inventory-file/<org>/movements/. */
export async function storeInventoryMovementFile({ organizationId, file }: { organizationId: string; file: File }): Promise<StoredFileMeta> {
  const fileName = safeStoredFileName(file.name || "attachment");
  const storageKey = path.posix.join(STORAGE_PREFIX, safeStoredFileName(organizationId), "movements", `${Date.now()}-${fileName}`);
  return storeUploadedFile({ storageKey, file, resolveAbsolutePath: resolveInventoryFileAbsolutePath, maxBytes: 15 * 1024 * 1024 });
}
