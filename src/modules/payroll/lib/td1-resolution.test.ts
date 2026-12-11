import { describe, expect, it } from "vitest";

import {
  countMondaysInMonth,
  countMondaysInTaxYear,
  projectEmployeeNisAnnual,
} from "./contribution-weeks";
import { TT_HEALTH_SURCHARGE_2026 } from "./health-surcharge";
import { TT_NIS_2026_CLASSES } from "./nis-seed-data";
import { TT_PAYE_2026_CONFIG } from "./statutory-test-values.fixture";
import {
  computePayeContribution,
} from "./paye-contribution";
import { computeTaxYearPeriodPaye } from "./tax-year-period-paye";
import {
  annualTd1DeductionsLine,
  limitsFromPayeConfig,
  resolveAnnualTd1,
  TD1_NOT_SUBMITTED_LINE,
  TD1_TAX_EXEMPT_LINE,
  type Td1ClaimInput,
} from "./td1-resolution";
import {
  assemblePayslipPreview,
  payslipDisplayedDeductionTotal,
  payslipLineSecondaryForDisplay,
} from "./payslip-preview";

const limits = limitsFromPayeConfig(TT_PAYE_2026_CONFIG);

function claim(overrides: Partial<Td1ClaimInput>): Td1ClaimInput {
  return {
    mode: "STANDARD_TD1",
    status: "SUBMITTED",
    personalAllowanceEligible: true,
    personalAllowanceClaimed: true,
    nisClaimed: true,
    projectedEmployeeNisAnnual: 8_814,
    ...overrides,
  };
}

describe("resolveAnnualTd1", () => {
  it("builds a standard TD1 from the statutory schedule and projected NIS", () => {
    const result = resolveAnnualTd1({
      claim: claim({}),
      limits,
    });

    expect(result.personalAllowance).toBe(limits.personalAllowanceAnnual);
    expect(result.allowableNis).toBe(6_169.8);
    expect(result.annualDeductionsApplied).toBe(96_169.8);
    expect(result.disclosure).toBe(annualTd1DeductionsLine(96_169.8));
    expect(result.declarationApplied).toBe(true);
  });

  it("does not grant relief when no declaration is in force", () => {
    const result = resolveAnnualTd1({
      claim: claim({ mode: "STATUTORY_DEFAULT", status: "NOT_SUBMITTED" }),
      limits,
    });

    expect(result.annualDeductionsApplied).toBe(0);
    expect(result.personalAllowance).toBe(0);
    expect(result.allowableNis).toBe(0);
    expect(result.disclosure).toBe(TD1_NOT_SUBMITTED_LINE);
  });

  it("uses a custom declared total without adding standard deductions", () => {
    const result = resolveAnnualTd1({
      claim: claim({
        mode: "CUSTOM_TD1",
        status: "APPROVED",
        useDeclaredTotal: true,
        declaredTotalAnnual: 100_000,
        groupPensionAnnual: 12_000,
        taxCreditsAnnual: 500,
      }),
      limits,
    });

    expect(result.annualDeductionsApplied).toBe(100_000);
    expect(result.personalAllowance).toBe(0);
    expect(result.allowableNis).toBe(0);
    expect(result.taxCreditsApplied).toBe(500);
    expect(result.disclosure).toBe("Annual TD1 deductions: TTD 100,000.00");
  });

  it("applies personal allowance only when that is the claim", () => {
    const result = resolveAnnualTd1({
      claim: claim({ nisClaimed: false, projectedEmployeeNisAnnual: 0 }),
      limits,
    });

    expect(result.annualDeductionsApplied).toBe(limits.personalAllowanceAnnual);
    expect(result.allowableNis).toBe(0);
  });

  it("allows zero NIS when the employee is not eligible", () => {
    const result = resolveAnnualTd1({
      claim: claim({ projectedEmployeeNisAnnual: 0 }),
      limits,
    });

    expect(result.allowableNis).toBe(0);
    expect(result.annualDeductionsApplied).toBe(limits.personalAllowanceAnnual);
  });

  it("caps NIS, pension, and annuity together and leaves other claims outside the cap", () => {
    const result = resolveAnnualTd1({
      claim: claim({
        mode: "CUSTOM_TD1",
        status: "APPROVED",
        customPersonalAllowance: limits.personalAllowanceAnnual,
        customAllowableNis: 6_169.8,
        pensionAnnual: 40_000,
        annuityAnnual: 30_000,
        homeAcquisitionAnnual: 25_000,
        tertiaryEducationAnnual: 10_000,
        taxCreditsAnnual: 200,
      }),
      limits: {
        ...limits,
        firstHomeAllowanceAnnual: 30_000,
        tertiaryEducationCapAnnual: 72_000,
      },
    });

    expect(result.qualifyingContributionsApplied).toBe(
      limits.qualifyingContributionCapAnnual,
    );
    expect(result.separateDeductionsApplied).toBe(35_000);
    expect(result.annualDeductionsApplied).toBe(
      limits.personalAllowanceAnnual +
        limits.qualifyingContributionCapAnnual +
        35_000,
    );
    expect(result.taxCreditsApplied).toBe(200);
  });

  it("does not apply BIR-gated claims before approval", () => {
    const result = resolveAnnualTd1({
      claim: claim({
        mode: "CUSTOM_TD1",
        status: "SUBMITTED",
        annuityAnnual: 5_000,
        homeAcquisitionAnnual: 30_000,
        taxCreditsAnnual: 400,
        pensionAnnual: 1_000,
      }),
      limits,
    });

    expect(result.separateDeductionsApplied).toBe(0);
    expect(result.taxCreditsApplied).toBe(0);
    expect(result.qualifyingContributionsApplied).toBe(6_169.8 + 1_000);
  });

  it("withholds the allowance when another current income source has no BIR direction", () => {
    const result = resolveAnnualTd1({
      claim: claim({ multipleCurrentIncomeSources: true }),
      limits,
    });

    expect(result.declarationApplied).toBe(false);
    expect(result.annualDeductionsApplied).toBe(0);
    expect(result.disclosure).toBe(TD1_NOT_SUBMITTED_LINE);
  });

  it("marks PAYE-exempt employees without a deduction amount", () => {
    const result = resolveAnnualTd1({
      claim: claim({ payeExempt: true }),
      limits,
    });

    expect(result.disclosure).toBe(TD1_TAX_EXEMPT_LINE);
    expect(result.annualDeductionsApplied).toBe(0);
  });

  it("does not treat a missing residency flag as eligible", () => {
    const result = resolveAnnualTd1({
      claim: claim({ personalAllowanceEligible: null }),
      limits,
    });

    expect(result.personalAllowance).toBe(0);
    expect(result.annualDeductionsApplied).toBe(6_169.8);
  });
});

describe("contribution weeks", () => {
  it("counts 53 Mondays in 2024 and 52 in 2026", () => {
    expect(countMondaysInTaxYear(2024)).toBe(53);
    expect(countMondaysInTaxYear(2026)).toBe(52);
  });

  it("distinguishes a 4-Monday month from a 5-Monday month", () => {
    expect(countMondaysInMonth(2026, 2)).toBe(4);
    expect(countMondaysInMonth(2026, 3)).toBe(5);
  });

  it("projects a 53-week year from the weekly rate without hard-coding 52", () => {
    const projected = projectEmployeeNisAnnual({
      taxYear: 2024,
      periodEnd: "2024-01-31",
      employeeWeeklyRemaining: 10,
      periodNisEmployee: 50,
    });

    expect(projected.weeksInTaxYear).toBe(53);
    expect(projected.annualEmployeeNis).toBe(10 * 53);
  });

  it("keeps paid NIS at the old rate and projects the rest at the new rate", () => {
    const projected = projectEmployeeNisAnnual({
      taxYear: 2026,
      periodEnd: "2026-06-30",
      nisPaidBeforePeriod: 1_000,
      periodNisEmployee: 200,
      employeeWeeklyRemaining: 20,
    });

    const remaining = countMondaysInMonth(2026, 7) +
      countMondaysInMonth(2026, 8) +
      countMondaysInMonth(2026, 9) +
      countMondaysInMonth(2026, 10) +
      countMondaysInMonth(2026, 11) +
      countMondaysInMonth(2026, 12);
    expect(projected.remainingWeeksAfterPeriod).toBe(remaining);
    expect(projected.annualEmployeeNis).toBe(1_200 + 20 * remaining);
  });

  it("stops projecting after employment ends", () => {
    const projected = projectEmployeeNisAnnual({
      taxYear: 2026,
      periodEnd: "2026-03-31",
      employmentEnd: "2026-03-31",
      employeeWeeklyRemaining: 169.5,
      periodNisEmployee: 678,
    });

    expect(projected.remainingWeeksAfterPeriod).toBe(0);
    expect(projected.annualEmployeeNis).toBe(678);
  });
});

describe("PAYE uses the same TD1", () => {
  it("reduces chargeable income by the annual TD1 and tax by credits", () => {
    const td1 = resolveAnnualTd1({
      claim: claim({
        mode: "CUSTOM_TD1",
        status: "APPROVED",
        useDeclaredTotal: true,
        declaredTotalAnnual: 90_000,
        taxCreditsAnnual: 1_000,
        projectedEmployeeNisAnnual: 0,
      }),
      limits,
    });
    const result = computePayeContribution({
      monthlyTaxableEarnings: 30_000,
      config: TT_PAYE_2026_CONFIG,
      td1,
    });

    expect(result.chargeableIncome).toBe(270_000);
    expect(result.annualTax).toBe(67_500 - 1_000);
    expect(result.td1?.annualDeductionsApplied).toBe(90_000);
  });

  it("does not add a second personal allowance inside the tax-year projection", () => {
    const td1 = resolveAnnualTd1({
      claim: claim({ nisClaimed: false, projectedEmployeeNisAnnual: 0 }),
      limits,
    });
    const result = computeTaxYearPeriodPaye({
      taxYear: 2026,
      periodStart: new Date("2026-01-01T00:00:00.000Z"),
      periodEnd: new Date("2026-01-31T00:00:00.000Z"),
      employmentStartDate: "2026-01-01",
      config: TT_PAYE_2026_CONFIG,
      periodTaxableEarnings: 10_000,
      currentEmployerTaxableYtdBefore: 0,
      currentEmployerPayePaidYtdBefore: 0,
      td1,
      personalAllowanceOverride: 1,
      otherApprovedDeductionsAnnual: 50_000,
    });

    expect(result.personalAllowance).toBe(limits.personalAllowanceAnnual);
    expect(result.chargeableIncome).toBe(
      result.projectedAnnualTaxable - limits.personalAllowanceAnnual,
    );
  });
});

describe("payslip TD1 line", () => {
  const base = {
    employee: {
      id: "emp-1",
      employeeNumber: "E-100",
      displayName: "Alex Example",
      dateOfBirth: "1990-01-15",
    },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER" as const,
    asOf: new Date("2026-07-16T12:00:00.000Z"),
    earnings: [
      {
        label: "Base salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY" as const,
      },
    ],
    bankAccounts: [
      {
        bankName: "Republic Bank",
        accountNumber: "1234567890",
        amount: null,
        isPrimary: true,
      },
    ],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: TT_NIS_2026_CLASSES,
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: TT_HEALTH_SURCHARGE_2026,
  };

  it("prints the annual TD1 that the engine used and leaves net pay alone", () => {
    const without = assemblePayslipPreview(base);
    const withTd1 = assemblePayslipPreview({
      ...base,
      td1Claim: claim({}),
      cumulativePaye: {
        enabled: false,
        currentEmployerTaxableYtd: 0,
        currentEmployerPayePaidYtd: 0,
        currentEmployerNisPaidYtd: 0,
        priorTaxableYtd: 0,
        priorPayePaidYtd: 0,
        priorNisEmployeeYtd: 0,
        priorOtherApprovedYtd: 0,
        monthsElapsed: 7,
        taxYear: 2026,
        employmentStartDate: "2020-01-01",
      },
    });

    const paye = withTd1.deductions.find((line) => line.label.includes("PAYE"));
    expect(paye?.disclosure).toBe(
      annualTd1DeductionsLine(withTd1.paye!.td1!.annualDeductionsApplied),
    );
    expect(paye?.disclosure).not.toBe(without.deductions.find((line) => line.label.includes("PAYE"))?.disclosure);
    expect(payslipDisplayedDeductionTotal(withTd1.deductions)).toBe(
      withTd1.totalDeductions,
    );
    expect(withTd1.deductions.some((line) => line.label.includes("TD1"))).toBe(
      false,
    );

    const hidden = payslipLineSecondaryForDisplay(paye!, {
      showAnnualTd1: false,
    });
    const shown = payslipLineSecondaryForDisplay(paye!, {
      showAnnualTd1: true,
    });
    expect(hidden).toBeNull();
    expect(shown).toBe(paye?.disclosure);
    expect(paye?.amount).toBe(withTd1.paye?.monthlyPaye);
  });

  it("says statutory withholding when no TD1 was applied", () => {
    const preview = assemblePayslipPreview({
      ...base,
      td1Claim: claim({
        mode: "STATUTORY_DEFAULT",
        status: "NOT_SUBMITTED",
        personalAllowanceClaimed: false,
        nisClaimed: false,
      }),
    });
    const paye = preview.deductions.find((line) => line.label.includes("PAYE"));
    expect(paye?.disclosure).toBe(TD1_NOT_SUBMITTED_LINE);
    expect(preview.paye?.td1?.annualDeductionsApplied).toBe(0);
  });

  it("shows tax exempt without adding a deduction", () => {
    const preview = assemblePayslipPreview({
      ...base,
      exemptFromPaye: true,
      td1Claim: claim({ payeExempt: true }),
    });
    const paye = preview.deductions.find((line) => line.label.includes("PAYE"));
    expect(paye?.amount).toBe(0);
    expect(paye?.disclosure).toBe(TD1_TAX_EXEMPT_LINE);
    expect(preview.totalDeductions).toBe(
      payslipDisplayedDeductionTotal(preview.deductions),
    );
  });
});
