import { describe, expect, it } from "vitest";

import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";

import {
  TT_HEALTH_SURCHARGE_2026,
  toHealthConfigInput,
  type HealthSurchargeConfigRecord,
} from "./health-surcharge";
import { DEFAULT_NIS_ELIGIBILITY } from "./nis-eligibility";
import { TT_NIS_CLASS_Z_2027_RATES } from "./nis-class-z-seed-data";
import { toNisClassZRateInputs, type NisClassZRateRecord } from "./nis-class-z";
import { toNisClassInputs, type NisEarningsClassRecord } from "./nis-contribution";
import { TT_NIS_2026_CLASSES, TT_NIS_2027_CLASSES } from "./nis-seed-data";
import { toPayeConfigInput, type PayeTaxConfigRecord } from "./paye-contribution";
import { assemblePayslipPreview, type PayslipPreview } from "./payslip-preview";
import {
  buildWhatIfStatutoryBundle,
  compareWhatIf,
  maskWhatIfResult,
  payeDraftFromRecord,
  validateWhatIfPayeDraft,
  whatIfExportTable,
  WHAT_IF_DRAFT_PAYE_ID,
  type WhatIfFigures,
} from "./statutory-what-if";

const PAYE_2026: PayeTaxConfigRecord = {
  id: "paye-2026",
  countryCode: "TT",
  taxYear: 2026,
  currencyCode: "TTD",
  personalAllowanceAnnual: "90000.00",
  nisDeductiblePortion: "0.7000",
  approvedDeductionCapAnnual: "60000.00",
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  versionLabel: "TT 2026",
  sourceReference: null,
  approvedByUserId: null,
  approvedAt: null,
  isActive: true,
  isCurrent: true,
  brackets: [
    { id: "b1", upToAmount: "1000000.00", ratePercent: "25.0000", sortOrder: 0 },
    { id: "b2", upToAmount: null, ratePercent: "30.0000", sortOrder: 1 },
  ],
};

function nisRecords(
  rows: typeof TT_NIS_2026_CLASSES,
  effectiveFrom: string,
): NisEarningsClassRecord[] {
  return rows.map((row) => ({
    id: `${effectiveFrom}-${row.classCode}`,
    classCode: row.classCode,
    monthlyMin: row.monthlyMin.toFixed(2),
    monthlyMax: row.monthlyMax != null ? row.monthlyMax.toFixed(2) : null,
    employeeWeeklyAmount: row.employeeWeeklyAmount.toFixed(2),
    employerWeeklyAmount: row.employerWeeklyAmount.toFixed(2),
    effectiveFrom,
    effectiveTo: null,
    versionLabel: effectiveFrom.slice(0, 4),
    isActive: true,
  }));
}

const CLASS_Z: NisClassZRateRecord[] = TT_NIS_CLASS_Z_2027_RATES.map((row, index) => ({
  id: `z-${index}`,
  monthlyMin: row.monthlyMin.toFixed(2),
  monthlyMax: row.monthlyMax != null ? row.monthlyMax.toFixed(2) : null,
  employerWeeklyAmount: row.employerWeeklyAmount.toFixed(2),
  effectiveFrom: "2027-01-04",
  effectiveTo: null,
  versionLabel: "2027",
  isActive: true,
  notes: null,
}));

const HEALTH: HealthSurchargeConfigRecord = {
  id: "hs-2026",
  higherWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.higherWeeklyAmount),
  lowerWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.lowerWeeklyAmount),
  weeklyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.weeklyEarningsThreshold),
  monthlyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.monthlyEarningsThreshold),
  underAgeExempt: TT_HEALTH_SURCHARGE_2026.underAgeExempt,
  seniorAgeExempt: TT_HEALTH_SURCHARGE_2026.seniorAgeExempt,
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  versionLabel: "2026",
  isActive: true,
  isCurrent: true,
};

const CURRENT: StatutoryConfigBundle = {
  asOf: "2026-12-31",
  taxYear: 2026,
  paye: PAYE_2026,
  nisClasses: nisRecords(TT_NIS_2026_CLASSES, "2026-01-05"),
  classZRates: CLASS_Z,
  nisEligibility: DEFAULT_NIS_ELIGIBILITY,
  health: HEALTH,
};

/** Assemble a payslip from a bundle the same way the live preview maps it. */
function payslipFor(bundle: StatutoryConfigBundle, salary: number, dob = "1985-06-01"): PayslipPreview {
  return assemblePayslipPreview({
    employee: {
      id: "emp",
      employeeNumber: "E-1",
      displayName: "Test",
      dateOfBirth: dob,
      nisNumber: "N",
      birNumber: "B",
    },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER",
    asOf: new Date(`${bundle.asOf}T12:00:00.000Z`),
    earnings: [
      { label: "Base salary", amount: salary, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" },
    ],
    bankAccounts: [],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: toNisClassInputs(bundle.nisClasses),
    classZRates: toNisClassZRateInputs(bundle.classZRates),
    nisEligibilityConfig: bundle.nisEligibility,
    payeConfig: bundle.paye ? toPayeConfigInput(bundle.paye) : null,
    healthConfig: bundle.health ? toHealthConfigInput(bundle.health) : null,
  });
}

function figures(payslip: PayslipPreview): WhatIfFigures {
  const deduction = (label: string) =>
    payslip.deductions.find((line) => line.label === label)?.amount ?? 0;
  return {
    grossPay: payslip.grossPay,
    paye: deduction("PAYE (income tax)"),
    nisEmployee: deduction("NIS (employee)"),
    nisEmployer: payslip.nis?.employerMonthly ?? 0,
    healthSurcharge: deduction("Health Surcharge"),
    netPay: payslip.netPay,
  };
}

const SALARIES = [0, 866.99, 867, 3_000, 7_500, 12_000, 30_000, 95_000, 250_000];

describe("what-if with the draft equal to current settings", () => {
  const draftBundle = buildWhatIfStatutoryBundle(CURRENT, {
    paye: payeDraftFromRecord(PAYE_2026),
  });

  it("produces a PAYE config identical to the live one", () => {
    expect(draftBundle.paye?.id).toBe(WHAT_IF_DRAFT_PAYE_ID);
    expect(toPayeConfigInput(draftBundle.paye!)).toEqual(toPayeConfigInput(PAYE_2026));
    expect(draftBundle.nisClasses).toBe(CURRENT.nisClasses);
    expect(draftBundle.classZRates).toBe(CURRENT.classZRates);
    expect(draftBundle.health).toBe(CURRENT.health);
  });

  it("matches the live calculation for every salary, normal and Class Z", () => {
    for (const salary of SALARIES) {
      for (const dob of ["1985-06-01", "1955-06-01"]) {
        const live = payslipFor(CURRENT, salary, dob);
        const whatIf = payslipFor(draftBundle, salary, dob);
        expect(whatIf).toEqual(live);
      }
    }
  });

  it("reports zero differences", () => {
    const result = compareWhatIf(
      SALARIES.map((salary, index) => ({
        employeeId: `e${index}`,
        employeeNumber: `E${index}`,
        employeeName: `Employee ${index}`,
        workforceCategory: "EMPLOYEE",
        current: figures(payslipFor(CURRENT, salary)),
        draft: figures(payslipFor(draftBundle, salary)),
        notes: [],
      })),
    );
    expect(result.changedCount).toBe(0);
    expect(Object.values(result.totals.delta).every((value) => value === 0)).toBe(true);
    expect(result.totals.current).toEqual(result.totals.draft);
  });
});

describe("what-if with changed settings", () => {
  it("a higher personal allowance lowers PAYE and raises net by the same amount", () => {
    const draft = { ...payeDraftFromRecord(PAYE_2026), personalAllowanceAnnual: 120_000 };
    const bundle = buildWhatIfStatutoryBundle(CURRENT, { paye: draft });
    const current = figures(payslipFor(CURRENT, 30_000));
    const next = figures(payslipFor(bundle, 30_000));
    const result = compareWhatIf([
      { employeeId: "a", employeeNumber: "A", employeeName: "A", workforceCategory: "EMPLOYEE", current, draft: next, notes: [] },
    ]);
    // 30,000 extra allowance × 25% / 12 = 625 less PAYE per month.
    expect(result.rows[0].delta.paye).toBe(-625);
    expect(result.rows[0].delta.netPay).toBe(625);
    expect(result.rows[0].delta.nisEmployee).toBe(0);
    expect(result.changedCount).toBe(1);
  });

  it("picking the 2027 NIS schedule changes NIS only", () => {
    const bundle = buildWhatIfStatutoryBundle(CURRENT, {
      nis: { classes: nisRecords(TT_NIS_2027_CLASSES, "2027-01-04"), classZRates: CLASS_Z },
    });
    expect(bundle.paye).toBe(CURRENT.paye);
    const current = figures(payslipFor(CURRENT, 30_000));
    const next = figures(payslipFor(bundle, 30_000));
    expect(next.nisEmployee).not.toBe(current.nisEmployee);
    expect(next.grossPay).toBe(current.grossPay);
  });

  it("totals are cent-exact sums of rows", () => {
    const result = compareWhatIf(
      [0.1, 0.2, 0.7].map((value, index) => ({
        employeeId: `e${index}`,
        employeeNumber: "",
        employeeName: "",
        workforceCategory: "EMPLOYEE",
        current: { grossPay: value, paye: value, nisEmployee: 0, nisEmployer: 0, healthSurcharge: 0, netPay: value },
        draft: { grossPay: value, paye: value * 2, nisEmployee: 0, nisEmployer: 0, healthSurcharge: 0, netPay: value },
        notes: [],
      })),
    );
    expect(result.totals.current.paye).toBe(1);
    expect(result.totals.draft.paye).toBe(2);
    expect(result.totals.delta.paye).toBe(1);
  });
});

describe("validateWhatIfPayeDraft", () => {
  const valid = payeDraftFromRecord(PAYE_2026);

  it("accepts the current configuration", () => {
    expect(validateWhatIfPayeDraft(valid)).toEqual([]);
  });

  it("rejects bad inputs", () => {
    expect(validateWhatIfPayeDraft({ ...valid, personalAllowanceAnnual: Number.NaN })).not.toEqual([]);
    expect(validateWhatIfPayeDraft({ ...valid, nisDeductiblePortion: 1.5 })).not.toEqual([]);
    expect(validateWhatIfPayeDraft({ ...valid, brackets: [] })).not.toEqual([]);
    expect(
      validateWhatIfPayeDraft({ ...valid, brackets: [{ upToAmount: 1_000_000, ratePercent: 25 }] }),
    ).toContain("The last band must be open-ended (no upper limit).");
    expect(
      validateWhatIfPayeDraft({
        ...valid,
        brackets: [
          { upToAmount: 500_000, ratePercent: 25 },
          { upToAmount: 400_000, ratePercent: 28 },
          { upToAmount: null, ratePercent: 30 },
        ],
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe("masking and export", () => {
  const result = compareWhatIf([
    {
      employeeId: "a",
      employeeNumber: "A1",
      employeeName: "Alpha",
      workforceCategory: "BOARD",
      current: { grossPay: 100, paye: 10, nisEmployee: 0, nisEmployer: 0, healthSurcharge: 0, netPay: 90 },
      draft: { grossPay: 100, paye: 12, nisEmployee: 0, nisEmployer: 0, healthSurcharge: 0, netPay: 88 },
      notes: [],
    },
  ]);

  it("hides per-employee rows without salary visibility but keeps totals", () => {
    const masked = maskWhatIfResult(result, false);
    expect(masked.rows).toEqual([]);
    expect(masked.perEmployeeVisible).toBe(false);
    expect(masked.totals).toEqual(result.totals);
    expect(maskWhatIfResult(result, true)).toBe(result);
  });

  it("export carries no employee rows when masked", () => {
    const labels = { paye: "x", nis: "y", health: "z" };
    const open = whatIfExportTable({ periodName: "Jan 2027", result, currentLabels: labels, draftLabels: labels });
    expect(open.rows).toHaveLength(1);
    expect(open.totalsRow?.paye_delta).toBe(2);
    const masked = whatIfExportTable({
      periodName: "Jan 2027",
      result: maskWhatIfResult(result, false),
      currentLabels: labels,
      draftLabels: labels,
    });
    expect(masked.rows).toHaveLength(0);
    expect(JSON.stringify(masked)).not.toContain("Alpha");
  });
});
