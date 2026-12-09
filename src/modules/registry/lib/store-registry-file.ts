import path from "node:path";

import {
  readStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";

const STORAGE_PREFIX = "registry-file";

export function resolveRegistryFileAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

export async function readRegistryFile(storageKey: string): Promise<Buffer> {
  return readStoredFile(storageKey, resolveRegistryFileAbsolutePath);
}

/** Writes an upload under uploads/registry-file/<org>/<record>/ (type, size and malware checked). */
export async function storeRegistryFile(input: { organizationId: string; recordId: string; file: File }): Promise<StoredFileMeta> {
  const fileName = safeStoredFileName(input.file.name || "attachment");
  const storageKey = path.posix.join(
    STORAGE_PREFIX,
    safeStoredFileName(input.organizationId),
    safeStoredFileName(input.recordId),
    `${Date.now()}-${fileName}`,
  );
  return storeUploadedFile({ storageKey, file: input.file, resolveAbsolutePath: resolveRegistryFileAbsolutePath });
}
