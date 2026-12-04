import "server-only";

import path from "node:path";

import {
  JOB_DESCRIPTION_FILE_MAX_BYTES,
  JOB_DESCRIPTION_FILE_MIME_TYPES,
} from "@/src/modules/hr/lib/job-description-file-rules";
import { readStoredFile, resolveStoredFileAbsolutePath, safeStoredFileName, storeUploadedFile, type StoredFileMeta } from "@/src/lib/stored-file";

const STORAGE_PREFIX = "job-descriptions";

export function resolveJobDescriptionFilePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

/** Store one version's file. Throws a readable message when refused. */
export async function storeJobDescriptionFile(input: { positionId: string; version: number; file: File }): Promise<StoredFileMeta> {
  if (input.file.type && !JOB_DESCRIPTION_FILE_MIME_TYPES.has(input.file.type)) {
    throw new Error("Job descriptions must be PDF or Word files.");
  }
  const fileName = safeStoredFileName(input.file.name || "job-description.pdf");
  const storageKey = path.posix.join(STORAGE_PREFIX, input.positionId, `v${input.version}-${Date.now()}-${fileName}`);
  return storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolveJobDescriptionFilePath,
    maxBytes: JOB_DESCRIPTION_FILE_MAX_BYTES,
    allowedMimeTypes: JOB_DESCRIPTION_FILE_MIME_TYPES,
  });
}

export async function readJobDescriptionFile(storageKey: string): Promise<Buffer> {
  return readStoredFile(storageKey, resolveJobDescriptionFilePath);
}
