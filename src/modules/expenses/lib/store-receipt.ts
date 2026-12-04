import path from "node:path";

import {
  deleteStoredFile,
  employeeStorageFolderLabel,
  readStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type EmployeeStorageIdentity,
  type StoredFileMeta,
} from "@/src/lib/stored-file";
import { RECEIPT_MAX_BYTES, RECEIPT_MIME_TYPES } from "@/src/modules/expenses/lib/expense-claims";

const STORAGE_PREFIX = "expenses";

export function resolveReceiptAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

/** Store a receipt (type checked against its contents, virus-scanned). */
export async function storeReceiptFile(input: {
  employee: EmployeeStorageIdentity;
  claimKey: string;
  file: File;
}): Promise<StoredFileMeta> {
  const fileName = safeStoredFileName(input.file.name || "receipt");
  const storageKey = path.posix.join(
    STORAGE_PREFIX,
    employeeStorageFolderLabel(input.employee),
    input.claimKey,
    `${Date.now()}-${fileName}`,
  );
  return storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolveReceiptAbsolutePath,
    maxBytes: RECEIPT_MAX_BYTES,
    allowedMimeTypes: RECEIPT_MIME_TYPES,
  });
}

export async function readReceiptFile(storageKey: string): Promise<Buffer> {
  return readStoredFile(storageKey, resolveReceiptAbsolutePath);
}

export async function deleteReceiptFile(storageKey: string): Promise<void> {
  return deleteStoredFile(storageKey, resolveReceiptAbsolutePath);
}
