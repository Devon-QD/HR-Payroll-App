import { describe, expect, it } from "vitest";

import {
  allocateByTaxableWeight,
  expandNisRowsByContractPeriods,
  expandPaysheetRowByContractPeriods,
  mapContractPeriodsToNisWeekSlots,
} from "@/src/modules/payroll/lib/paysheet-contract-period-rows";
import type { PayRunPaysheetRow } from "@/src/modules/payroll/data/get-pay-run-paysheet";
import type { PayslipContractPeriodBreakdown } from "@/src/modules/payroll/lib/payslip-contract-periods";
import { buildPayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import { listMondaysInRange } from "@/src/modules/payroll/lib/contribution-weeks";
import { roundToCents } from "@/src/modules/payroll/lib/money";

function period(
  overrides: Partial<PayslipContractPeriodBreakdown> &
    Pick<
      PayslipContractPeriodBreakdown,
      | "contractId"
      | "jobTitle"
      | "startDate"
      | "endDate"
      | "days"
      | "baseSalary"
      | "grossPay"
      | "taxableEarnings"
    >,
): PayslipContractPeriodBreakdown {
  return {
    contractNumber: null,
    periodDays: 31,
    monthlyRate: overrides.baseSalary,
    allowancesTotal: 0,
    allocatedPaye: 0,
    allocatedNisEmployee: 0,
    allocatedNisEmployer: 0,
    allocatedHealth: 0,
    nisClassCode: null,
    nisEmployeeWeekly: 0,
    nisEmployerWeekly: 0,
    nisWeeksInPeriod: 0,
    ...overrides,
  };
}

function basePaysheetRow(
  overrides: Partial<PayRunPaysheetRow> = {},
): PayRunPaysheetRow {
  return {
    employeeNumber: "42",
    employeeName: "Hajaar Sample",
    departmentName: "Admin",
    jobTitle: "Clerical Assistant",
    coverageNote: null,
    baseSalary: 4221.15,
    allowancesTotal: 0,
    grossPay: 4221.15,
    paye: 400,
    nisEmployee: 100,
    healthSurcharge: 41.25,
    otherDeductions: 50,
    totalDeductions: 591.25,
    netPay: 3629.9,
    nisEmployer: 200,
    nisPayment: 300,
    status: "DRAFT",
    isExcluded: false,
    exclusionReason: null,
    ...overrides,
  };
}

function snapshotWithPeriods(
  periods: PayslipContractPeriodBreakdown[],
  options?: {
    includeNisSegmentContributions?: boolean;
    health?: PayslipPreview["health"];
  },
): ReturnType<typeof buildPayslipSnapshot> {
  const includeSegments = options?.includeNisSegmentContributions !== false;
  const payslip = {
    employee: {
      id: "e1",
      employeeNumber: "42",
      displayName: "Hajaar Sample",
      nisNumber: null,
      birNumber: null,
    },
    period: {
      label: "October 2026",
      asOf: "2026-10-31",
      payFrequency: "Monthly",
      paymentMethod: "Bank Transfer",
    },
    currency: "TTD",
    earnings: [],
    baseSalary: 4221.15,
    allowancesTotal: 0,
    grossPay: 4221.15,
    monthlyTaxableEarnings: 4221.15,
    deductions: [],
    totalDeductions: 591.25,
    netPay: 3629.9,
    employerContributions: [{ label: "NIS (employer)", amount: 190.6 }],
    bankDistribution: null,
    nis: {
      classCode: null,
      employeeWeekly: 31.77,
      employerWeekly: 63.53,
      employeeMonthly: 95.3,
      employerMonthly: 190.6,
      totalMonthly: 285.9,
      weeksInPeriod: 3,
      belowMinimum: false,
      category: "NORMAL",
      classZEmployerMonthly: 0,
      classZEmployerWeekly: 0,
      classZCalculatedEmployerMonthly: 0,
      classZOverrideApplied: false,
      eligibilityReason: "Normal",
      transitionAlert: null,
    },
    nisSegmentContributions:
      includeSegments && periods.length > 0
        ? periods.map((period) => ({
            startDate: period.startDate,
            endDate: period.endDate,
            taxableEarnings: period.taxableEarnings,
            lookupEarnings: period.taxableEarnings,
            weeksInPeriod: period.nisWeeksInPeriod,
            contribution: {
              classCode: period.nisClassCode,
              employeeWeekly: period.nisEmployeeWeekly,
              employerWeekly: period.nisEmployerWeekly,
              employeeMonthly: period.allocatedNisEmployee,
              employerMonthly: period.allocatedNisEmployer,
              totalMonthly: roundToCents(
                period.allocatedNisEmployee + period.allocatedNisEmployer,
              ),
              weeksInPeriod: period.nisWeeksInPeriod,
              belowMinimum: false,
              category: "NORMAL" as const,
              classZEmployerMonthly: 0,
              classZEmployerWeekly: 0,
              classZCalculatedEmployerMonthly: 0,
              classZOverrideApplied: false,
              eligibilityReason: "Normal",
              transitionAlert: null,
            },
          }))
        : [],
    paye: null,
    health: options?.health ?? null,
    readiness: { isReady: true, blockingIssues: [] },
    warnings: [],
    notes: [],
    contractPeriods: periods,
    unpaidGapDays: 9,
  } as PayslipPreview;

  return buildPayslipSnapshot(payslip, {
    organizationName: "Acme",
    jobTitle: "Business Operations Assistant I · Clerical Assistant",
    departmentName: "Admin",
  });
}

const hajaarPeriods = [
  period({
    contractId: "a",
    contractNumber: "CON-00043",
    jobTitle: "Business Operations Assistant I",
    startDate: "2026-10-01",
    endDate: "2026-10-09",
    days: 9,
    baseSalary: 1495.05,
    grossPay: 1495.05,
    taxableEarnings: 1495.05,
    allocatedPaye: 141.7,
    allocatedNisEmployee: 21.3,
    allocatedNisEmployer: 42.6,
    allocatedHealth: 14.61,
    nisClassCode: "II",
    nisEmployeeWeekly: 21.3,
    nisEmployerWeekly: 42.6,
    nisWeeksInPeriod: 1,
  }),
  period({
    contractId: "b",
    contractNumber: "CON-00044",
    jobTitle: "Clerical Assistant",
    startDate: "2026-10-19",
    endDate: "2026-10-31",
    days: 13,
    baseSalary: 2726.1,
    grossPay: 2726.1,
    taxableEarnings: 2726.1,
    allocatedPaye: 258.3,
    allocatedNisEmployee: 74,
    allocatedNisEmployer: 148,
    allocatedHealth: 26.64,
    nisClassCode: "IV",
    nisEmployeeWeekly: 37,
    nisEmployerWeekly: 74,
    nisWeeksInPeriod: 2,
  }),
];

describe("allocateByTaxableWeight", () => {
  it("balances cents onto the last period", () => {
    const shares = allocateByTaxableWeight(hajaarPeriods, 200);
    expect(shares).toHaveLength(2);
    expect(shares[0]! + shares[1]!).toBe(200);
  });
});

describe("mapContractPeriodsToNisWeekSlots", () => {
  it("assigns October Mondays to the covering Hajaar segments only", () => {
    // Oct 2026 Mondays: 5, 12, 19, 26 → Wk 1..4
    expect(
      listMondaysInRange("2026-10-01", "2026-10-31").map((date) =>
        date.toISOString().slice(0, 10),
      ),
    ).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]);

    const slots = mapContractPeriodsToNisWeekSlots({
      periods: hajaarPeriods,
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
    });

    // Period 1 (1–9): Mon 5 → Wk 1 only
    expect(slots[0]).toEqual([true, false, false, false, false]);
    // Period 2 (19–31): Mon 19 + 26 → Wk 3 + 4 (gap Mon 12 unassigned)
    expect(slots[1]).toEqual([false, false, true, true, false]);
  });
});

describe("expandPaysheetRowByContractPeriods", () => {
  it("keeps a single row when the snapshot has no multi-period breakdown", () => {
    const row = basePaysheetRow();
    const snapshot = snapshotWithPeriods([]);
    expect(expandPaysheetRowByContractPeriods(row, snapshot)).toEqual([row]);
  });

  it("expands Hajaar-style dual periods into two rows that sum to the slip", () => {
    const row = basePaysheetRow({
      nisEmployee: 95.3,
      nisEmployer: 190.6,
      nisPayment: 285.9,
    });
    const snapshot = snapshotWithPeriods(hajaarPeriods);
    const expanded = expandPaysheetRowByContractPeriods(row, snapshot);

    expect(expanded).toHaveLength(2);
    expect(expanded[0]?.jobTitle).toBe("Business Operations Assistant I");
    expect(expanded[1]?.jobTitle).toBe("Clerical Assistant");
    expect(expanded[0]?.nisEmployee).toBe(21.3);
    expect(expanded[1]?.nisEmployee).toBe(74);
    expect(expanded[0]?.nisEmployer).toBe(42.6);
    expect(expanded[1]?.nisEmployer).toBe(148);
    expect(
      expanded.reduce((sum, entry) => sum + entry.nisEmployee, 0),
    ).toBeCloseTo(95.3, 2);
    expect(
      expanded.reduce((sum, entry) => sum + entry.netPay, 0),
    ).toBeCloseTo(row.netPay, 2);
  });

  it("uses the standard weekly health rate times weeks worked on each period row", () => {
    const row = basePaysheetRow({
      healthSurcharge: 24.75,
      nisEmployee: 95.3,
      nisEmployer: 190.6,
      nisPayment: 285.9,
    });
    const snapshot = snapshotWithPeriods(hajaarPeriods, {
      health: {
        exempt: false,
        exemptionReason: null,
        weeklyAmount: 8.25,
        annualAmount: 429,
        averageMonthlyAmount: 35.75,
        weeksInPeriod: 3,
        periodAmount: 24.75,
        tier: "HIGHER",
      },
    });
    const expanded = expandPaysheetRowByContractPeriods(row, snapshot);

    expect(expanded[0]?.healthSurcharge).toBe(8.25);
    expect(expanded[1]?.healthSurcharge).toBe(16.5);
    expect(
      expanded.reduce((sum, entry) => sum + entry.healthSurcharge, 0),
    ).toBe(24.75);
    expect(
      expanded.reduce((sum, entry) => sum + entry.netPay, 0),
    ).toBeCloseTo(row.netPay, 2);
  });
});

describe("expandNisRowsByContractPeriods", () => {
  it("returns one sequential row when there is no period split", () => {
    const rows = expandNisRowsByContractPeriods({
      employeeNumber: "42",
      employeeName: "Hajaar Sample",
      snapshot: snapshotWithPeriods([]),
      weekly: {
        classLabel: "VI",
        weeksInPeriod: 4,
        employeeWeekly: 20,
        employerWeekly: 40,
      },
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.weeksInPeriod).toBe(4);
    expect(rows[0]?.activeWeekSlots).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
  });

  it("places Hajaar contributions on the correct week columns", () => {
    const rows = expandNisRowsByContractPeriods({
      employeeNumber: "42",
      employeeName: "Hajaar Sample",
      snapshot: snapshotWithPeriods(hajaarPeriods),
      weekly: {
        classLabel: "VI",
        weeksInPeriod: 4,
        employeeWeekly: 20,
        employerWeekly: 40,
      },
      periodStart: "2026-10-01",
      periodEnd: "2026-10-31",
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.weeksInPeriod).toBe(1);
    expect(rows[0]?.activeWeekSlots).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(rows[1]?.weeksInPeriod).toBe(2);
    expect(rows[1]?.activeWeekSlots).toEqual([
      false,
      false,
      true,
      true,
      false,
    ]);
    expect(rows[0]?.jobTitle).toBe("Business Operations Assistant I");
    expect(rows[1]?.jobTitle).toBe("Clerical Assistant");
    expect(rows[0]?.classLabel).toBe("II");
    expect(rows[0]?.employeeWeekly).toBe(21.3);
    expect(rows[0]?.employerWeekly).toBe(42.6);
    expect(rows[1]?.classLabel).toBe("IV");
    expect(rows[1]?.employeeWeekly).toBe(37);
    expect(rows[1]?.employerWeekly).toBe(74);
  });
});
