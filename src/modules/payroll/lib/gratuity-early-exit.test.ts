import { describe, expect, it } from "vitest";

import {
  earlyExitBlocker,
  gratuityEnd,
  monthsWorked,
  parseEarlyExitGratuity,
  snapshotEndDate,
} from "@/src/modules/payroll/lib/gratuity-early-exit";
import { TT_DEFAULT_GRATUITY_TAX_BANDS } from "@/src/modules/payroll/lib/statutory-test-values.fixture";
import { computeSettlementAmounts } from "@/src/modules/payroll/services/gratuity-settlement";

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const policy = {
  formulaKind: "PCT_OF_TERM_EARNINGS" as const,
  defaultRatePercent: 20,
  taxMode: "TIERED" as const,
  taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
};
const contract = {
  startDate: day("2026-06-08"),
  endDate: day("2029-06-07"),
  baseSalary: 10_000,
  gratuityEligible: true,
  gratuityRate: 20,
};

describe("gratuityEnd", () => {
  it("is early only when the last day comes before the end date", () => {
    const endDate = day("2029-06-07");
    expect(gratuityEnd({ endDate, terminationDate: day("2026-12-07") })).toEqual({ end: day("2026-12-07"), early: true });
    expect(gratuityEnd({ endDate, terminationDate: endDate })).toEqual({ end: endDate, early: false });
    expect(gratuityEnd({ endDate, terminationDate: null })).toEqual({ end: endDate, early: false });
    expect(gratuityEnd({ endDate: null, terminationDate: day("2026-12-07") }).early).toBe(false);
    expect(gratuityEnd({ endDate: null })).toEqual({ end: null, early: false });
  });
});

describe("monthsWorked", () => {
  it("counts whole months exactly", () => {
    expect(monthsWorked(day("2026-06-08"), day("2026-12-07"))).toBe(6);
    expect(monthsWorked(day("2026-01-01"), day("2026-12-31"))).toBe(12);
    expect(monthsWorked(day("2026-08-31"), day("2026-09-29"))).toBe(1);
  });
  it("adds the days of a part month", () => {
    expect(monthsWorked(day("2026-06-08"), day("2026-12-08"))).toBeCloseTo(6 + 1 / 31, 6);
    expect(monthsWorked(day("2026-06-01"), day("2026-06-15"))).toBeCloseTo(0.5, 6);
    expect(monthsWorked(day("2026-06-01"), day("2026-06-01"))).toBeCloseTo(1 / 30, 6);
  });
  it("is zero when the last day is before the start", () => {
    expect(monthsWorked(day("2026-06-08"), day("2026-06-07"))).toBe(0);
  });
});

describe("gratuity when a contract ends early", () => {
  const early = { ...contract, terminationDate: day("2026-12-07") };
  const asOf = day("2026-12-12");

  it("pays for the time worked, not the full term", () => {
    const full = computeSettlementAmounts(contract, policy, { asOf });
    const worked = computeSettlementAmounts(early, policy, { asOf, earlyExit: "TIME_WORKED" });
    expect(full.estimatedGrossGratuity).toBe(72_000);
    expect(worked.estimatedGrossEarnings).toBe(60_000);
    expect(worked.estimatedGrossGratuity).toBe(12_000);
    expect(worked.endsEarly).toBe(true);
    expect(worked.endDateUsed).toEqual(day("2026-12-07"));
    expect(worked.accruedAmount).toBe(12_000);
  });

  it("shows time worked until a choice is made", () => {
    expect(computeSettlementAmounts(early, policy, { asOf }).estimatedGrossGratuity).toBe(12_000);
  });

  it("uses posted pay when there is some", () => {
    const worked = computeSettlementAmounts(early, policy, {
      asOf,
      earlyExit: "TIME_WORKED",
      actualEligibleGrossEarnings: 58_000,
      actualPayslipCount: 6,
    });
    expect(worked.estimatedGrossGratuity).toBe(11_600);
    expect(worked.contractEstimateGrossGratuity).toBe(12_000);
  });

  it("pays nothing when no gratuity is chosen", () => {
    const none = computeSettlementAmounts(early, policy, { asOf, earlyExit: "NONE", actualEligibleGrossEarnings: 58_000, actualPayslipCount: 6 });
    expect([none.estimatedGrossGratuity, none.estimatedTax, none.estimatedNetGratuity, none.accruedAmount]).toEqual([0, 0, 0, 0]);
    expect(none.ineligibleReason).toMatch(/no gratuity was chosen/);
  });

  it("ignores the choice when the contract runs its full term", () => {
    expect(computeSettlementAmounts(contract, policy, { asOf, earlyExit: "NONE" }).estimatedGrossGratuity).toBe(72_000);
  });

  it("applies minimum service to the time really worked", () => {
    const short = { ...contract, terminationDate: day("2026-12-06") };
    const result = computeSettlementAmounts(short, { ...policy, minServiceMonths: 6 }, { asOf, earlyExit: "TIME_WORKED" });
    expect(result.estimatedGrossGratuity).toBe(0);
    expect(result.ineligibleReason).toMatch(/\(5 months\)/);
  });
});

describe("earlyExitBlocker", () => {
  const dates = { endDate: day("2029-06-07"), terminationDate: day("2026-12-07") };

  it("needs a choice, worked out to the current last day", () => {
    expect(earlyExitBlocker({ contract: dates, choice: null, calculatedTo: "2029-06-07" })).toMatch(/Choose/);
    expect(earlyExitBlocker({ contract: dates, choice: "TIME_WORKED", calculatedTo: "2026-11-30" })).toMatch(/last day changed/);
    expect(earlyExitBlocker({ contract: dates, choice: "TIME_WORKED", calculatedTo: "2026-12-07" })).toBeNull();
  });
  it("catches a decision withdrawn after saving", () => {
    expect(
      earlyExitBlocker({ contract: { ...dates, terminationDate: null }, choice: "TIME_WORKED", calculatedTo: "2026-12-07" }),
    ).toMatch(/last day changed/);
  });
  it("never holds up a full-term contract", () => {
    expect(earlyExitBlocker({ contract: { ...dates, terminationDate: null }, choice: null, calculatedTo: null })).toBeNull();
  });
});

it("reads only known values", () => {
  expect(parseEarlyExitGratuity("NONE")).toBe("NONE");
  expect(parseEarlyExitGratuity("ALL")).toBeNull();
  expect(snapshotEndDate({ contract: { endDate: "2026-12-07" } })).toBe("2026-12-07");
  expect(snapshotEndDate(null)).toBeNull();
});
