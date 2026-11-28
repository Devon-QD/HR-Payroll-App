import path from "node:path";

import {
  deleteStoredFile,
  readStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";

const STORAGE_PREFIX = "asset-file";

export function resolveAssetDocumentAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

export async function readAssetDocumentFile(
  storageKey: string,
): Promise<Buffer> {
  return readStoredFile(storageKey, resolveAssetDocumentAbsolutePath);
}

export async function storeAssetDocumentFile({
  organizationId,
  assetId,
  file,
}: {
  organizationId: string;
  assetId: string;
  file: File;
}): Promise<StoredFileMeta> {
  const fileName = safeStoredFileName(file.name || "attachment");
  const storageKey = path.posix.join(
    STORAGE_PREFIX,
    safeStoredFileName(organizationId),
    safeStoredFileName(assetId),
    `${Date.now()}-${fileName}`,
  );

  return storeUploadedFile({
    storageKey,
    file,
    resolveAbsolutePath: resolveAssetDocumentAbsolutePath,
  });
}

/** Best-effort delete. Missing files are ignored. */
export async function deleteAssetDocumentFile(
  storageKey: string,
): Promise<void> {
  return deleteStoredFile(storageKey, resolveAssetDocumentAbsolutePath);
}
