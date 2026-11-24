import { describe, expect, it } from "vitest";

import {
  buildPayslipBatchZipFileName,
  buildPayslipPdfDocumentTitle,
  buildPayslipPdfFileName,
  resolvePayslipPeriodLabelParts,
} from "./payslip-pdf-filename";

describe("payslip pdf filenames", () => {
  it("builds name-month-year PDF names from periodKey", () => {
    expect(
      buildPayslipPdfFileName({
        employeeName: "Joan Paulson-Wilson",
        periodKey: "2026-11",
      }),
    ).toBe("Joan_Paulson-Wilson-November-2026.pdf");
  });

  it("builds a human PDF document title", () => {
    expect(
      buildPayslipPdfDocumentTitle({
        employeeName: "Joan Paulson-Wilson",
        periodKey: "2026-11",
      }),
    ).toBe("Joan Paulson-Wilson · November 2026");
  });

  it("resolves month parts from period end when key is missing", () => {
    expect(
      resolvePayslipPeriodLabelParts({
        periodEnd: new Date(Date.UTC(2026, 7, 31)),
      }),
    ).toMatchObject({
      monthName: "August",
      year: "2026",
      monthYearLabel: "August 2026",
    });
  });

  it("builds the batch ZIP name from the run number", () => {
    expect(buildPayslipBatchZipFileName("PAY-000019")).toBe(
      "PAY-000019-payslips.zip",
    );
  });
});
