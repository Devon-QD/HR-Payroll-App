import {
  resolveStoredFileAbsolutePath,
  type StoredFileMeta,
  storeUploadedFile,
  deleteStoredFile,
} from "@/src/lib/stored-file";
import {
  extensionForWatermarkMime,
  PAYSLIP_WATERMARK_MAX_BYTES,
  PAYSLIP_WATERMARK_MIME_TYPES,
  PAYSLIP_WATERMARK_STORAGE_PREFIX,
  payslipWatermarkStorageKey,
} from "@/src/modules/payroll/lib/payslip-appearance";

export function resolvePayslipWatermarkAbsolutePath(storageKey: string): string {
  return resolveStoredFileAbsolutePath(
    storageKey,
    PAYSLIP_WATERMARK_STORAGE_PREFIX,
  );
}

export async function storePayslipWatermarkFile(input: {
  organizationId: string;
  file: File;
}): Promise<StoredFileMeta> {
  const mimeType = input.file.type || "image/png";
  if (!PAYSLIP_WATERMARK_MIME_TYPES.has(mimeType)) {
    throw new Error("Watermark must be a PNG, JPEG, or WebP image.");
  }

  const storageKey = payslipWatermarkStorageKey(
    input.organizationId,
    extensionForWatermarkMime(mimeType),
  );

  return storeUploadedFile({
    storageKey,
    file: input.file,
    resolveAbsolutePath: resolvePayslipWatermarkAbsolutePath,
    maxBytes: PAYSLIP_WATERMARK_MAX_BYTES,
    allowedMimeTypes: PAYSLIP_WATERMARK_MIME_TYPES,
  });
}

export async function deletePayslipWatermarkFile(
  storageKey: string | null | undefined,
): Promise<void> {
  if (!storageKey) {
    return;
  }
  await deleteStoredFile(storageKey, resolvePayslipWatermarkAbsolutePath);
}
