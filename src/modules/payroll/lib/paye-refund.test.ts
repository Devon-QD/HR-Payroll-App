import { describe, expect, it } from "vitest";
import { payeRefundThisPeriod } from "@/src/modules/payroll/lib/paye-refund";
import { checkPayRulesVersion, DEFAULT_TRAVEL_LIMIT } from "@/src/modules/payroll/lib/pay-rules";

describe("payeRefundThisPeriod", () => {
  it("cumulative: gives back everything taken beyond tax to date", () => {
    expect(payeRefundThisPeriod({ method: "CUMULATIVE", taxToDate: 1_000, payePaidYtdBefore: 1_450.5 })).toBe(450.5);
  });
  it("cumulative: nothing when not over", () => {
    expect(payeRefundThisPeriod({ method: "CUMULATIVE", taxToDate: 1_000, payePaidYtdBefore: 900 })).toBe(0);
  });
  it("tax-year estimate: spreads the over-deduction over the periods left", () => {
    expect(
      payeRefundThisPeriod({ method: "TAX_YEAR_PROJECTION", remainingTaxLiability: -900, remainingPeriodsIncludingThis: 3 }),
    ).toBe(300);
  });
  it("tax-year estimate: nothing while tax is still due", () => {
    expect(
      payeRefundThisPeriod({ method: "TAX_YEAR_PROJECTION", remainingTaxLiability: 50, remainingPeriodsIncludingThis: 3 }),
    ).toBe(0);
  });
});

describe("pay rules: PAYE refund and travel limit", () => {
  it("defaults to no refund and the TT$1,500 limit", () => {
    const checked = checkPayRulesVersion({ from: "2027-01-01" });
    expect(checked.ok && checked.version.payeRefund).toBe("NONE");
    expect(checked.ok && checked.version.travelLimit).toBe(DEFAULT_TRAVEL_LIMIT);
  });
  it("keeps a chosen refund and limit", () => {
    const checked = checkPayRulesVersion({ from: "2027-01-01", payeRefund: "IN_PAYROLL", travelLimit: "1200.456" });
    expect(checked.ok && checked.version.payeRefund).toBe("IN_PAYROLL");
    expect(checked.ok && checked.version.travelLimit).toBe(1200.46);
  });
  it("refuses a negative limit", () => {
    expect(checkPayRulesVersion({ from: "2027-01-01", travelLimit: -1 }).ok).toBe(false);
  });
});

import { assemblePayslipPreview, payslipLineSecondaryForDisplay } from "@/src/modules/payroll/lib/payslip-preview";
import { TT_HEALTH_SURCHARGE_2026 } from "@/src/modules/payroll/lib/health-surcharge";
import { TT_NIS_2026_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";

describe("payslip: PAYE refund in payroll", () => {
  const base = {
    employee: { id: "emp-1", employeeNumber: "E-100", displayName: "Alex Example", dateOfBirth: "1990-01-15" },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER" as const,
    asOf: new Date("2026-07-16T12:00:00.000Z"),
    earnings: [{ label: "Base salary", amount: 5_000, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" as const }],
    bankAccounts: [{ bankName: "Republic Bank", accountNumber: "1234567890", amount: null, isPrimary: true }],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: TT_NIS_2026_CLASSES,
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: TT_HEALTH_SURCHARGE_2026,
    cumulativePaye: {
      enabled: true,
      currentEmployerTaxableYtd: 180_000,
      currentEmployerPayePaidYtd: 60_000,
      currentEmployerNisPaidYtd: 0,
      priorTaxableYtd: 0,
      priorPayePaidYtd: 0,
      priorNisEmployeeYtd: 0,
      priorOtherApprovedYtd: 0,
      monthsElapsed: 7,
      taxYear: 2026,
      employmentStartDate: "2020-01-01",
    },
  };
  const payeLine = (slip: ReturnType<typeof assemblePayslipPreview>) => slip.deductions.find((line) => line.code === "PAYE");

  it("takes nothing and refunds nothing by default", () => {
    const slip = assemblePayslipPreview(base);
    expect(payeLine(slip)?.amount ?? 0).toBe(0);
  });

  it("gives back the over-deduction as a minus PAYE line when the rules say so", () => {
    const off = assemblePayslipPreview(base);
    const on = assemblePayslipPreview({ ...base, payeRefund: "IN_PAYROLL" });
    const line = payeLine(on)!;
    expect(line.amount).toBeLessThan(0);
    expect(line.detail).toMatch(/^Refund of PAYE taken too much this year/);
    expect(on.netPay).toBeCloseTo(off.netPay - line.amount, 2);
    expect(payslipLineSecondaryForDisplay(line, { showAnnualTd1: false })).toBe("Refund of PAYE taken too much this year");
  });
});
