import { describe, expect, it } from "vitest";

import {
  buildRemittanceKitFrame,
  remittanceKitHref,
  REMITTANCE_KIT_AGENCIES,
  REMITTANCE_KIT_HREF,
} from "./statutory-remittance-kit";

describe("buildRemittanceKitFrame", () => {
  it("frames July payroll into August remittance cycle", () => {
    const frame = buildRemittanceKitFrame("2026-07");
    expect(frame.periodKey).toBe("2026-07");
    expect(frame.payrollMonthLabel.toLowerCase()).toContain("2026");
    expect(frame.remittanceCycleLabel).not.toBe(frame.payrollMonthLabel);
    expect(frame.guidance).toMatch(/BIR/);
    expect(frame.guidance).toMatch(/NIB/);
    expect(frame.guidance).not.toMatch(/IRS|941|W-2|FICA/i);
  });

  it("rolls December into the next calendar year", () => {
    const frame = buildRemittanceKitFrame("2026-12");
    expect(frame.remittanceCycleLabel.toLowerCase()).toMatch(/2027/);
  });
});

describe("remittanceKitHref", () => {
  it("builds the kit route with month query", () => {
    expect(remittanceKitHref("2026-07")).toBe(
      `${REMITTANCE_KIT_HREF}?month=2026-07`,
    );
  });
});

describe("REMITTANCE_KIT_AGENCIES", () => {
  it("lists TT agencies only", () => {
    const agencies = REMITTANCE_KIT_AGENCIES.map((line) => line.agency);
    expect(agencies).toEqual(["BIR", "NIB", "Health Surcharge"]);
  });
});
