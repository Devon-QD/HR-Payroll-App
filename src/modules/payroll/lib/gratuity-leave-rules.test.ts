import { describe, expect, it } from "vitest";

import {
  calculateContractLeaveEntitlementDays,
  serviceMonthsFor,
} from "@/src/modules/hr/lib/contract-leave-entitlement";
import { buildChargeableLeaveDays, countChargeableLeaveDays } from "@/src/modules/hr/lib/leave-day-math";
import { cycleEntitlementDays, parseLeaveYearSettings, partYearMonths } from "@/src/modules/hr/lib/leave-year";
import {
  calculateContractGratuity,
  earlyExitMonths,
  parseGratuityEarlyExitMonths,
  parseGratuityYearsRounding,
  serviceYearsFrom,
  type GratuityPolicyInput,
} from "@/src/modules/payroll/lib/calculate-gratuity";
import { unpaidLeaveOn } from "@/src/modules/payroll/lib/gratuity-unpaid-leave";
import { buildPayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const daysPolicy: GratuityPolicyInput = {
  formulaKind: "DAYS_PER_YEAR",
  defaultRatePercent: "0",
  taxMode: "NONE",
  flatTaxRatePercent: null,
  applyPersonalAllowance: false,
  minServiceMonths: null,
  daysPerYearOfService: "15",
  daysInYearBasis: 26,
  taxBands: [],
} as GratuityPolicyInput;

describe("gratuity: early exit months", () => {
  it("keeps the part month by default, or drops it, or counts it whole", () => {
    expect(earlyExitMonths(29.4)).toBeCloseTo(29.4);
    expect(earlyExitMonths(29.4, "COMPLETED_MONTHS")).toBe(29);
    expect(earlyExitMonths(29.4, "PART_AS_WHOLE")).toBe(30);
    expect(earlyExitMonths(29, "PART_AS_WHOLE")).toBe(29);
    expect(earlyExitMonths(29, "COMPLETED_MONTHS")).toBe(29);
  });

  it("reads unknown stored values as the old behaviour", () => {
    expect(parseGratuityEarlyExitMonths("nonsense")).toBe("WITH_PART_MONTH");
    expect(parseGratuityYearsRounding(undefined)).toBe("TWO_DECIMALS");
  });
});

describe("gratuity: years of service", () => {
  it("rounds to 2 decimals by default, or exact, or whole years", () => {
    expect(serviceYearsFrom(29)).toBe(2.42);
    expect(serviceYearsFrom(29, "EXACT")).toBeCloseTo(29 / 12, 10);
    expect(serviceYearsFrom(29, "WHOLE_YEARS")).toBe(2);
    expect(serviceYearsFrom(36, "WHOLE_YEARS")).toBe(3);
  });

  it("changes a days-per-year gratuity", () => {
    const base = {
      startDate: d("2025-01-01"),
      endDate: d("2027-05-31"),
      baseSalary: "2600",
      allowances: [],
      ratePercent: null,
    };
    const two = calculateContractGratuity({ ...base, policy: daysPolicy });
    const whole = calculateContractGratuity({ ...base, policy: { ...daysPolicy, serviceYearsRounding: "WHOLE_YEARS" } });
    // 29 months: 2.42 years × 15 days × 100 a day = 3630; whole years: 2 × 15 × 100 = 3000.
    expect(two.estimatedGrossGratuity).toBe(3630);
    expect(whole.estimatedGrossGratuity).toBe(3000);
  });

  it("an early exit counts months the policy's way", () => {
    const base = {
      startDate: d("2025-01-01"),
      endDate: d("2027-05-15"),
      serviceMonths: 28.5,
      baseSalary: "2600",
      allowances: [],
      ratePercent: null,
    };
    const completed = calculateContractGratuity({
      ...base,
      policy: { ...daysPolicy, earlyExitMonths: "COMPLETED_MONTHS", serviceYearsRounding: "EXACT" },
    });
    // 28 months exactly: 28/12 × 15 × 100 = 3500.
    expect(completed.estimatedGrossGratuity).toBe(3500);
  });
});

describe("gratuity: unpaid leave on a posted payslip", () => {
  const slip = (earnings: unknown[], deductions: unknown[]) =>
    buildPayslipSnapshot(
      {
        employee: { id: "e1", employeeNumber: "12", displayName: "Riley Hart", nisNumber: null, birNumber: null },
        period: { label: "June 2027", asOf: "2027-06-30", payFrequency: "Monthly", paymentMethod: "Bank Transfer" },
        currency: "TTD",
        earnings,
        baseSalary: 6_500,
        allowancesTotal: 0,
        grossPay: 6_000,
        monthlyTaxableEarnings: 6_000,
        deductions,
        totalDeductions: 0,
        netPay: 6_000,
        employerContributions: [],
        bankDistribution: null,
        nis: null,
        paye: null,
        health: null,
        readiness: { isReady: true, blockingIssues: [] },
        warnings: [],
        notes: [],
      } as never,
      { organizationName: "Acme", jobTitle: null, departmentName: null },
    );

  it("counts minus earning lines and older deduction lines, not the NIS benefit", () => {
    const snapshot = slip(
      [
        { label: "Base salary", amount: 6_500, code: "BASE_SALARY" },
        { label: "Unpaid leave — 2 days", amount: -500, code: "UNPAID_LEAVE" },
        { label: "NIS benefit for Sick Leave", amount: -600, code: "UNPAID_LEAVE", nisBenefit: { offsetId: "x" } },
      ],
      [{ label: "Sick Leave at reduced pay", amount: 129.03, code: "UNPAID_LEAVE" }],
    );
    expect(unpaidLeaveOn(snapshot)).toBe(629.03);
  });

  it("is nothing for a payslip it can't read", () => {
    expect(unpaidLeaveOn(null)).toBe(0);
  });
});

describe("leave: counting months", () => {
  it("keeps whole months by default and reads old settings", () => {
    expect(parseLeaveYearSettings({ basis: "CALENDAR_YEAR" })).toEqual({
      basis: "CALENDAR_YEAR",
      partMonths: "WHOLE_MONTH",
      serviceMonths: "COMPLETED",
      serviceFrom: "HIRE_DATE",
      serviceBreakDays: 0,
    });
  });

  it("a part year counts a part month whole, or by its days", () => {
    expect(partYearMonths(d("2027-03-20"), d("2027-12-31"))).toBe(10);
    expect(partYearMonths(d("2027-03-20"), d("2027-12-31"), "BY_DAYS")).toBeCloseTo(9.387, 3);
    const cycle = { start: d("2027-03-20"), end: d("2027-12-31"), partialStart: true, partialEnd: false };
    expect(cycleEntitlementDays({ annualEntitlement: 15, cycle, prorateFirstYear: true, prorateFinalYear: false })).toBe(12.5);
    expect(
      cycleEntitlementDays({ annualEntitlement: 15, cycle, prorateFirstYear: true, prorateFinalYear: false, partMonths: "BY_DAYS" }),
    ).toBe(11.73);
  });

  it("a contract's leave counts a part month by its days when chosen", () => {
    const input = { annualEntitlement: 15, contractStart: d("2027-03-20"), contractEnd: d("2027-12-31"), prorate: true };
    expect(calculateContractLeaveEntitlementDays(input)).toBe(12.5);
    expect(calculateContractLeaveEntitlementDays({ ...input, partMonths: "BY_DAYS" })).toBe(11.73);
  });

  it("months of service: completed only, or a started month counts", () => {
    expect(serviceMonthsFor(d("2026-01-10"), d("2027-01-01"))).toBe(11);
    expect(serviceMonthsFor(d("2026-01-10"), d("2027-01-01"), "STARTED")).toBe(12);
    expect(serviceMonthsFor(d("2026-01-10"), d("2027-01-10"), "STARTED")).toBe(12);
    expect(serviceMonthsFor(d("2026-01-10"), d("2026-01-10"), "STARTED")).toBe(0);
  });
});

describe("leave: a weekend between two leave days", () => {
  // Friday 2027-01-08 to Monday 2027-01-11.
  it("follows sick leave only when the leave type has no choice", () => {
    expect(countChargeableLeaveDays("2027-01-08", "2027-01-11", [], "SICK")).toBe(4);
    expect(countChargeableLeaveDays("2027-01-08", "2027-01-11", [], "VACATION")).toBe(2);
  });

  it("follows the leave type's choice", () => {
    expect(countChargeableLeaveDays("2027-01-08", "2027-01-11", [], "VACATION", true)).toBe(4);
    expect(countChargeableLeaveDays("2027-01-08", "2027-01-11", [], "SICK", false)).toBe(2);
    expect(buildChargeableLeaveDays("2027-01-09", "2027-01-10", [], "SICK", true).every((day) => day.quantity === 0)).toBe(true);
  });
});
