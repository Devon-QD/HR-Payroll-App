/**
 * Org-scoped payslip background / watermark appearance (DomainSetting JSON).
 */

export const PAYSLIP_APPEARANCE_SETTING_CODE = "payroll.payslip.appearance";

export const DEFAULT_PAYSLIP_WATERMARK_SRC = "/branding/payslip-watermark.png";

export const PAYSLIP_WATERMARK_SERVE_PATH =
  "/payroll/settings/payslip-appearance/watermark";

export const PAYSLIP_WATERMARK_STORAGE_PREFIX = "payslip-branding";

export const PAYSLIP_WATERMARK_MAX_BYTES = 2 * 1024 * 1024;

export const PAYSLIP_WATERMARK_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export type PayslipWatermarkMode = "default" | "custom" | "none";

/** Standard keeps the current premium spacing. Compact is the half-page density. */
export type PayslipPrintFormat = "standard" | "compact";

export type PayslipAppearanceSettings = {
  watermarkMode: PayslipWatermarkMode;
  customFileName: string | null;
  customMimeType: string | null;
  customStorageKey: string | null;
  /** ISO timestamp — cache-bust for the serve route. */
  updatedAt: string | null;
  /**
   * Secondary line under PAYE. Hiding it does not change PAYE, deductions,
   * or net pay.
   */
  displayAnnualTd1Deductions: boolean;
  /**
   * EdgeConnect attribution rendered outside the official payslip.
   * Default on, matching printed payslips. Hiding it does not change the
   * payslip itself.
   */
  showSoftwareAttribution: boolean;
  /**
   * Spacing density for the shared payslip. Absent stored values stay
   * standard so existing organisations keep the current layout.
   */
  printFormat: PayslipPrintFormat;
};

export const DEFAULT_PAYSLIP_APPEARANCE: PayslipAppearanceSettings = {
  watermarkMode: "default",
  customFileName: null,
  customMimeType: null,
  customStorageKey: null,
  updatedAt: null,
  displayAnnualTd1Deductions: true,
  showSoftwareAttribution: true,
  printFormat: "standard",
};

export function parsePayslipPrintFormat(value: unknown): PayslipPrintFormat {
  return value === "compact" ? "compact" : "standard";
}

export function parsePayslipAppearanceSettings(
  value: unknown,
): PayslipAppearanceSettings {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_PAYSLIP_APPEARANCE };
  }

  const row = value as Record<string, unknown>;
  const displayAnnualTd1Deductions =
    typeof row.displayAnnualTd1Deductions === "boolean"
      ? row.displayAnnualTd1Deductions
      : true;
  const showSoftwareAttribution =
    typeof row.showSoftwareAttribution === "boolean"
      ? row.showSoftwareAttribution
      : true;
  const printFormat = parsePayslipPrintFormat(row.printFormat);
  const mode = row.watermarkMode;
  const watermarkMode: PayslipWatermarkMode =
    mode === "custom" || mode === "none" || mode === "default"
      ? mode
      : "default";

  const customStorageKey =
    typeof row.customStorageKey === "string" && row.customStorageKey.trim()
      ? row.customStorageKey.trim()
      : null;
  const customFileName =
    typeof row.customFileName === "string" && row.customFileName.trim()
      ? row.customFileName.trim()
      : null;
  const customMimeType =
    typeof row.customMimeType === "string" && row.customMimeType.trim()
      ? row.customMimeType.trim()
      : null;
  const updatedAt =
    typeof row.updatedAt === "string" && row.updatedAt.trim()
      ? row.updatedAt.trim()
      : null;

  // Custom mode without a stored file falls back to the packaged default, but
  // keep any retained upload metadata when the mode is default/none so the
  // image can be re-enabled without re-uploading.
  if (watermarkMode === "custom" && !customStorageKey) {
    return {
      watermarkMode: "default",
      customFileName: null,
      customMimeType: null,
      customStorageKey: null,
      updatedAt,
      displayAnnualTd1Deductions,
      showSoftwareAttribution,
      printFormat,
    };
  }

  return {
    watermarkMode,
    customFileName,
    customMimeType,
    customStorageKey,
    updatedAt,
    displayAnnualTd1Deductions,
    showSoftwareAttribution,
    printFormat,
  };
}

/** URL for <img src>, or null when the watermark is turned off. */
export function resolvePayslipWatermarkSrc(
  settings: PayslipAppearanceSettings,
): string | null {
  if (settings.watermarkMode === "none") {
    return null;
  }
  if (settings.watermarkMode === "custom" && settings.customStorageKey) {
    const version = settings.updatedAt
      ? `?v=${encodeURIComponent(settings.updatedAt)}`
      : "";
    return `${PAYSLIP_WATERMARK_SERVE_PATH}${version}`;
  }
  return DEFAULT_PAYSLIP_WATERMARK_SRC;
}

export function payslipWatermarkStorageKey(
  organizationId: string,
  extension: string,
): string {
  const safeExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "png";
  return `${PAYSLIP_WATERMARK_STORAGE_PREFIX}/${organizationId}/watermark.${safeExt}`;
}

export function extensionForWatermarkMime(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/png":
    default:
      return "png";
  }
}
