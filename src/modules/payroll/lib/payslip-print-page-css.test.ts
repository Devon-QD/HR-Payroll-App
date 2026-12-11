import { describe, expect, it } from "vitest";

import {
  PAYSLIP_PAGE_STYLE,
  PAYSLIP_PDF_OPTIONS,
  PAYSLIP_PRINT_HEIGHT_MM,
  PAYSLIP_PRINT_WIDTH_MM,
} from "@/src/modules/payroll/lib/payslip-print-page-css";

describe("payslip print page size", () => {
  it("asks the browser for A4 with 12 mm margins", () => {
    expect(PAYSLIP_PAGE_STYLE).toMatch(/size:\s*A4\b/);
    expect(PAYSLIP_PAGE_STYLE).toMatch(/margin:\s*12mm/);
    expect(PAYSLIP_PAGE_STYLE).not.toMatch(/letter/i);
  });

  it("asks Playwright for the same A4 page", () => {
    expect(PAYSLIP_PDF_OPTIONS.format).toBe("A4");
    expect(PAYSLIP_PDF_OPTIONS.preferCSSPageSize).toBe(true);
    expect(PAYSLIP_PDF_OPTIONS.margin).toEqual({
      top: "0",
      right: "0",
      bottom: "0",
      left: "0",
    });
  });

  it("sizes the content box to the A4 printable area", () => {
    expect(PAYSLIP_PRINT_WIDTH_MM).toBe(210 - 12 * 2);
    expect(PAYSLIP_PRINT_HEIGHT_MM).toBe(297 - 12 * 2);
  });
});
