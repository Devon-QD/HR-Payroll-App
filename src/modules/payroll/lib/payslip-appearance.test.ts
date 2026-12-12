import { describe, expect, it } from "vitest";

import {
  DEFAULT_PAYSLIP_WATERMARK_SRC,
  DEFAULT_PAYSLIP_LINE_DETAILS,
  parsePayslipAppearanceSettings,
  resolvePayslipWatermarkSrc,
} from "./payslip-appearance";

describe("payslip appearance", () => {
  it("defaults to the packaged watermark", () => {
    const settings = parsePayslipAppearanceSettings(null);
    expect(settings.watermarkMode).toBe("default");
    expect(settings.displayAnnualTd1Deductions).toBe(true);
    expect(settings.showSoftwareAttribution).toBe(true);
    expect(settings.printFormat).toBe("standard");
    expect(resolvePayslipWatermarkSrc(settings)).toBe(
      DEFAULT_PAYSLIP_WATERMARK_SRC,
    );
  });

  it("keeps display toggles when older watermark JSON omits them", () => {
    const settings = parsePayslipAppearanceSettings({ watermarkMode: "none" });
    expect(settings.displayAnnualTd1Deductions).toBe(true);
    expect(settings.showSoftwareAttribution).toBe(true);
    expect(settings.printFormat).toBe("standard");
  });

  it("keeps standard spacing when the print format is absent or unknown", () => {
    expect(
      parsePayslipAppearanceSettings({ watermarkMode: "default" }).printFormat,
    ).toBe("standard");
    expect(
      parsePayslipAppearanceSettings({ printFormat: "half" }).printFormat,
    ).toBe("standard");
    expect(
      parsePayslipAppearanceSettings({ printFormat: "compact" }).printFormat,
    ).toBe("compact");
  });

  it("stores an explicit choice to hide the TD1 line and the attribution", () => {
    const settings = parsePayslipAppearanceSettings({
      watermarkMode: "default",
      displayAnnualTd1Deductions: false,
      showSoftwareAttribution: false,
    });
    expect(settings.displayAnnualTd1Deductions).toBe(false);
    expect(settings.showSoftwareAttribution).toBe(false);
  });

  it("keeps line details on unless a switch was saved off", () => {
    expect(parsePayslipAppearanceSettings(null).lineDetails).toEqual(
      DEFAULT_PAYSLIP_LINE_DETAILS,
    );
    // Custom mode with no file takes the early return; it must keep choices.
    for (const watermarkMode of ["default", "custom"]) {
      expect(
        parsePayslipAppearanceSettings({
          watermarkMode,
          lineDetails: { nis: false, outsideAch: false, netPayAccount: "no" },
        }).lineDetails,
      ).toEqual({
        ...DEFAULT_PAYSLIP_LINE_DETAILS,
        nis: false,
        outsideAch: false,
      });
    }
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
