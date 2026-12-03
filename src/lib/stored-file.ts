import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";

import { assertCleanUpload } from "@/src/lib/virus-scan";
import path from "node:path";

/** Shared metadata shape for on-disk attachments (leave, credentials, etc.). */
export type StoredFileMeta = {
  fileName: string;
  storageKey: string;
  mimeType: string | null;
  fileSize: number;
};

export const DEFAULT_STORED_FILE_MAX_BYTES = 15 * 1024 * 1024;

export const DEFAULT_STORED_FILE_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const UPLOADS_ROOT = path.join(process.cwd(), "uploads");

export type EmployeeStorageIdentity = {
  employeeNumber: string;
  firstName: string;
  lastName: string;
};

export function safeStoredFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export function storedFileContentDisposition(
  fileName: string,
  request?: Request,
): string {
  const safe = fileName.replace(/["\r\n]/g, "_");
  const inline =
    request != null &&
    new URL(request.url).searchParams.get("inline") === "1";
  return `${inline ? "inline" : "attachment"}; filename="${safe}"`;
}

/**
 * Folder label under uploads/ for an employee file, e.g. `19-Dumas_Devon`.
 */
export function employeeStorageFolderLabel(
  employee: EmployeeStorageIdentity,
): string {
  const number = safeStoredFileName(
    employee.employeeNumber.trim() || "unknown",
  );
  const last = safeStoredFileName(employee.lastName.trim() || "Unknown");
  const first = safeStoredFileName(employee.firstName.trim() || "Unknown");
  return `${number}-${last}_${first}`;
}

export function formatStoredFileMaxBytesLabel(maxBytes: number): string {
  const mb = maxBytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}

/**
 * Resolve a relative storage key under uploads/, rejecting traversal and absolute paths.
 * `prefix` is the first path segment (e.g. "leave" or "employee-file").
 */
export function resolveStoredFileAbsolutePath(
  storageKey: string,
  prefix: string,
): string {
  const normalized = path.posix.normalize(storageKey);

  if (
    !normalized.startsWith(`${prefix}/`) ||
    normalized.includes("\0") ||
    path.isAbsolute(normalized)
  ) {
    throw new Error("Invalid attachment storage key.");
  }

  const absolutePath = path.resolve(UPLOADS_ROOT, normalized);
  const rootWithSep = `${UPLOADS_ROOT}${path.sep}`;

  if (absolutePath !== UPLOADS_ROOT && !absolutePath.startsWith(rootWithSep)) {
    throw new Error("Invalid attachment storage key.");
  }

  return absolutePath;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((value, index) => bytes[offset + index] === value);
}

/**
 * The browser-reported MIME type is untrusted. Check the file's leading
 * bytes match it, so e.g. an HTML file renamed to .pdf is rejected.
 * Types without a known signature are allowed through.
 */
export function contentMatchesMimeType(
  bytes: Uint8Array,
  mimeType: string,
): boolean {
  switch (mimeType) {
    case "application/pdf":
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case "image/png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return (
        startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
      );
    case "application/msword":
      // OLE2 compound document.
      return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]); // ZIP
    default:
      return true;
  }
}

export async function storeUploadedFile(input: {
  storageKey: string;
  file: File;
  resolveAbsolutePath: (storageKey: string) => string;
  maxBytes?: number;
  allowedMimeTypes?: Set<string>;
}): Promise<StoredFileMeta> {
  const maxBytes = input.maxBytes ?? DEFAULT_STORED_FILE_MAX_BYTES;
  const allowedMimeTypes =
    input.allowedMimeTypes ?? DEFAULT_STORED_FILE_MIME_TYPES;

  if (input.file.size <= 0) {
    throw new Error("The uploaded file is empty.");
  }

  if (input.file.size > maxBytes) {
    throw new Error(
      `Attachments must be ${formatStoredFileMaxBytesLabel(maxBytes)} or smaller.`,
    );
  }

  const mimeType = input.file.type || null;

  if (mimeType && !allowedMimeTypes.has(mimeType)) {
    throw new Error("Attachments must be PDF, Word, or image files.");
  }

  if (!mimeType) {
    throw new Error("Attachments must include a recognized file type.");
  }

  const fileName = safeStoredFileName(input.file.name || "attachment");
  const absolutePath = input.resolveAbsolutePath(input.storageKey);

  await mkdir(path.dirname(absolutePath), { recursive: true });
  const bytes = Buffer.from(await input.file.arrayBuffer());

  if (!contentMatchesMimeType(bytes, mimeType)) {
    throw new Error(
      "The file contents don't match its type. Upload the original PDF, Word, or image file.",
    );
  }

  // Scanned before anything is written (fails closed when a scanner is set).
  await assertCleanUpload(bytes);

  await writeFile(absolutePath, bytes);

  return {
    fileName,
    storageKey: input.storageKey,
    mimeType,
    fileSize: input.file.size,
  };
}

export async function readStoredFile(
  storageKey: string,
  resolveAbsolutePath: (storageKey: string) => string,
): Promise<Buffer> {
  return readFile(resolveAbsolutePath(storageKey));
}

/** Best-effort delete. Missing files are ignored. */
export async function deleteStoredFile(
  storageKey: string,
  resolveAbsolutePath: (storageKey: string) => string,
): Promise<void> {
  const absolutePath = resolveAbsolutePath(storageKey);

  try {
    await unlink(absolutePath);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
}
