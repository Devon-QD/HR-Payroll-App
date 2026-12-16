import { describe, expect, it } from "vitest";

import { TT_DEFAULT_GRATUITY_TAX_BANDS } from "@/src/modules/payroll/lib/statutory-test-values.fixture";

import {
  calculateContractGratuity,
  calculateContractGratuityEstimate,
  calculateGratuityTax,
  inclusiveContractMonths,
} from "@/src/modules/payroll/lib/calculate-gratuity";

describe("inclusiveContractMonths", () => {
  it("counts a full year as 12 months", () => {
    expect(
      inclusiveContractMonths(
        new Date("2026-01-01T00:00:00.000Z"),
        new Date("2026-12-31T00:00:00.000Z"),
      ),
    ).toBe(12);
  });
});

describe("calculateGratuityTax (IRD tiers)", () => {
  it("applies 25% under 1,000,000", () => {
    expect(
      calculateGratuityTax({
        grossGratuity: 38_400,
        taxMode: "TIERED",
        taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
      }),
    ).toBe(9_600);
  });

  it("applies 30% above 1,000,000", () => {
    // 1_000_000 @ 25% = 250_000; 200_000 @ 30% = 60_000 → 310_000
    expect(
      calculateGratuityTax({
        grossGratuity: 1_200_000,
        taxMode: "TIERED",
        taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
      }),
    ).toBe(310_000);
  });
});

describe("TT MoF example", () => {
  it("matches 16,000 × 12 × 20% with 25% tax", () => {
    const result = calculateContractGratuity({
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      baseSalary: 16_000,
      ratePercent: 20,
      policy: {
        formulaKind: "PCT_OF_TERM_EARNINGS",
        defaultRatePercent: 20,
        taxMode: "TIERED",
        taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
      },
    });

    expect(result.estimatedGrossEarnings).toBe(192_000);
    expect(result.estimatedGrossGratuity).toBe(38_400);
    expect(result.estimatedTax).toBe(9_600);
    expect(result.estimatedNetGratuity).toBe(28_800);
  });

  it("uses base salary × term months (allowances excluded by default)", () => {
    const result = calculateContractGratuity({
      startDate: new Date("2025-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      baseSalary: 16_000,
      allowances: [
        {
          amount: 2_000,
          frequency: "MONTHLY",
          includedInGratuity: true,
        },
      ],
      ratePercent: 20,
      policy: {
        formulaKind: "PCT_OF_TERM_EARNINGS",
        defaultRatePercent: 20,
        taxMode: "TIERED",
        taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
      },
    });

    // monthly eligible = base only 16_000; inclusive months = 24 → 384_000
    expect(result.contractMonths).toBe(24);
    expect(result.monthlyEligibleEarnings).toBe(16_000);
    expect(result.estimatedGrossEarnings).toBe(384_000);
    expect(result.estimatedGrossGratuity).toBe(76_800);
  });
});

describe("calculateContractGratuityEstimate (legacy flat tax)", () => {
  it("still supports flat tax rate callers", () => {
    const result = calculateContractGratuityEstimate({
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      baseSalary: 16_000,
      gratuityRate: 20,
      gratuityTaxRate: 25,
    });

    expect(result.estimatedGrossGratuity).toBe(38_400);
    expect(result.estimatedTax).toBe(9_600);
    expect(result.estimatedNetGratuity).toBe(28_800);
  });
});

describe("gratuity policy choices", () => {
  const policy = {
    formulaKind: "PCT_OF_TERM_EARNINGS" as const,
    defaultRatePercent: 20,
    taxMode: "TIERED" as const,
    taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
  };
  const allowances = [
    { amount: 2_000, frequency: "MONTHLY", includedInGratuity: true },
    { amount: 600, frequency: "ANNUAL", includedInGratuity: true },
    { amount: 1_500, frequency: "MONTHLY", includedInGratuity: false },
    { amount: 9_999, frequency: "ONE_TIME", includedInGratuity: true },
  ];

  it("counts only the allowances marked included, monthly, when the policy says so", () => {
    const result = calculateContractGratuity({
      startDate: new Date("2025-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      baseSalary: 16_000,
      allowances,
      policy: { ...policy, includeAllowances: true },
    });
    // 16,000 + 2,000 + 600 ÷ 12 = 18,050 a month × 24 = 433,200; 20% = 86,640
    expect(result.monthlyEligibleEarnings).toBe(18_050);
    expect(result.estimatedGrossEarnings).toBe(433_200);
    expect(result.estimatedGrossGratuity).toBe(86_640);
  });

  it("a part month counts whole by default, or by its days", () => {
    const dates = { startDate: new Date("2026-01-01T00:00:00.000Z"), endDate: new Date("2026-03-15T00:00:00.000Z") };
    const whole = calculateContractGratuity({ ...dates, baseSalary: 10_000, policy });
    expect(whole.estimatedGrossEarnings).toBe(30_000);
    const byDays = calculateContractGratuity({ ...dates, baseSalary: 10_000, policy: { ...policy, partMonthBasis: "BY_DAYS" } });
    // 2 whole months + 15 of March's 31 days
    expect(byDays.estimatedGrossEarnings).toBeCloseTo(10_000 * (2 + 15 / 31), 2);
    expect(byDays.contractMonths).toBe(3);
  });

  it("a full term is the same either way", () => {
    const dates = { startDate: new Date("2026-01-15T00:00:00.000Z"), endDate: new Date("2027-01-14T00:00:00.000Z") };
    const byDays = calculateContractGratuity({ ...dates, baseSalary: 10_000, policy: { ...policy, partMonthBasis: "BY_DAYS" } });
    expect(byDays.estimatedGrossEarnings).toBe(120_000);
  });
});
