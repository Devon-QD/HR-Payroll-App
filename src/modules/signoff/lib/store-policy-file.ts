import { createHash } from "node:crypto";
import path from "node:path";

import {
  readStoredFile,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
  type StoredFileMeta,
} from "@/src/lib/stored-file";
import { POLICY_FILE_MAX_BYTES, POLICY_FILE_MIME_TYPES } from "@/src/modules/signoff/lib/sign-off";

const STORAGE_PREFIX = "policies";

export function resolvePolicyFileAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(storageKey, STORAGE_PREFIX);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Store one policy version's PDF (type checked, virus-scanned) and its SHA-256. */
export async function storePolicyFile(input: {
  policyId: string;
  version: number;
  file: File;
}): Promise<StoredFileMeta & { sha256: string }> {
  if (input.file.type && !POLICY_FILE_MIME_TYPES.has(input.file.type)) {
    throw new Error("Policies must be PDF files, so everyone can read them in the browser.");
  }
  const fileName = safeStoredFileName(input.file.name || "policy.pdf");
  const storageKey = path.posix.join(STORAGE_PREFIX, input.policyId, `v${input.version}-${Date.now()}-${fileName}`);
  const sha256 = sha256Hex(new Uint8Array(await input.file.arrayBuffer()));
  const meta = await storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolvePolicyFileAbsolutePath,
    maxBytes: POLICY_FILE_MAX_BYTES,
    allowedMimeTypes: POLICY_FILE_MIME_TYPES,
  });
  return { ...meta, sha256 };
}

export async function readPolicyFile(storageKey: string): Promise<Buffer> {
  return readStoredFile(storageKey, resolvePolicyFileAbsolutePath);
}
