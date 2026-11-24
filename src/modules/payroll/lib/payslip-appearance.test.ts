import { describe, expect, it } from "vitest";

import {
  DEFAULT_PAYSLIP_WATERMARK_SRC,
  parsePayslipAppearanceSettings,
  resolvePayslipWatermarkSrc,
} from "./payslip-appearance";

describe("payslip appearance", () => {
  it("defaults to the packaged watermark", () => {
    const settings = parsePayslipAppearanceSettings(null);
    expect(settings.watermarkMode).toBe("default");
    expect(resolvePayslipWatermarkSrc(settings)).toBe(
      DEFAULT_PAYSLIP_WATERMARK_SRC,
    );
  });

  it("returns null when watermark is turned off", () => {
    const settings = parsePayslipAppearanceSettings({
      watermarkMode: "none",
    });
    expect(resolvePayslipWatermarkSrc(settings)).toBeNull();
  });

  it("serves a versioned custom watermark URL", () => {
    const settings = parsePayslipAppearanceSettings({
      watermarkMode: "custom",
      customStorageKey: "payslip-branding/org/watermark.png",
      customFileName: "logo.png",
      customMimeType: "image/png",
      updatedAt: "2026-11-23T16:00:00.000Z",
    });
    expect(resolvePayslipWatermarkSrc(settings)).toBe(
      "/payroll/settings/payslip-appearance/watermark?v=2026-11-23T16%3A00%3A00.000Z",
    );
  });

  it("falls back to default when custom mode has no file", () => {
    const settings = parsePayslipAppearanceSettings({
      watermarkMode: "custom",
    });
    expect(settings.watermarkMode).toBe("default");
    expect(resolvePayslipWatermarkSrc(settings)).toBe(
      DEFAULT_PAYSLIP_WATERMARK_SRC,
    );
  });
});
