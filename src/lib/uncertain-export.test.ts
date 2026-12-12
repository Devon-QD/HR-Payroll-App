import { describe, expect, it } from "vitest";

import { countsAsBankWorksheet, isUncertainBankExport } from "@/src/lib/uncertain-export";

const event = {
  action: "EXPORT",
  entityType: "PayRun",
  newValues: { exportKind: "BANK", format: "xlsx" },
  createdAt: "2026-12-11T10:00:00.000Z",
};

describe("isUncertainBankExport", () => {
  it("flags bank exports logged before downloads ran only on click", () => {
    expect(isUncertainBankExport(event)).toBe(true);
    expect(isUncertainBankExport({ ...event, createdAt: new Date(event.createdAt) })).toBe(true);
  });

  it("trusts later ones", () => {
    expect(isUncertainBankExport({ ...event, createdAt: "2026-12-12T11:57:18.000Z" })).toBe(false);
  });

  it("leaves other entries alone", () => {
    expect(isUncertainBankExport({ ...event, newValues: { exportKind: "GL" } })).toBe(false);
    expect(isUncertainBankExport({ ...event, newValues: null })).toBe(false);
    expect(isUncertainBankExport({ ...event, entityType: "AchPaymentBatch" })).toBe(false);
    expect(isUncertainBankExport({ ...event, action: "UPDATE" })).toBe(false);
  });
});

describe("countsAsBankWorksheet", () => {
  it("ignores uncertain exports only while the run is open", () => {
    expect(countsAsBankWorksheet(true, "POSTED")).toBe(false);
    expect(countsAsBankWorksheet(true, "CLOSED")).toBe(true);
    expect(countsAsBankWorksheet(false, "POSTED")).toBe(true);
  });
});
