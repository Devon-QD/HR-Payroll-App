import { describe, expect, it } from "vitest";

import { yearPayWithoutBonus } from "@/src/modules/payroll/lib/one-off-pay-tax";
import { TT_NIS_2026_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import type { BonusTaxMethod } from "@/src/modules/payroll/lib/pay-rules";
import { assemblePayslipPreview, type AssemblePayslipPreviewInput } from "@/src/modules/payroll/lib/payslip-preview";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";

type Month = {
  month: number;
  salary?: number;
  bonus?: number;
  bonusTaxable?: boolean;
  bonusCode?: "BONUS" | "RECURRING_EARNING";
  method?: BonusTaxMethod;
  before?: Partial<NonNullable<AssemblePayslipPreviewInput["cumulativePaye"]>>;
  extra?: AssemblePayslipPreviewInput["earnings"];
  more?: Partial<AssemblePayslipPreviewInput>;
};

const line = (label: string, amount: number, code: "BONUS" | "RECURRING_EARNING" | "UNPAID_LEAVE", isTaxable = true) =>
  ({ label, amount, frequency: "Monthly", isTaxable, source: "VARIABLE_EARNING" as const, code });

function slip(input: Month) {
  const mm = String(input.month).padStart(2, "0");
  const last = new Date(Date.UTC(2026, input.month, 0)).getUTCDate();
  const salary = input.salary ?? 7_000;
  return assemblePayslipPreview({
    employee: { id: "emp-1", employeeNumber: "E-100", displayName: "Alex Example", dateOfBirth: "1990-01-15" },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER",
    asOf: new Date(`2026-${mm}-${last}T12:00:00.000Z`),
    periodStart: new Date(`2026-${mm}-01T12:00:00.000Z`),
    periodEnd: new Date(`2026-${mm}-${last}T12:00:00.000Z`),
    bankAccounts: [{ bankName: "Republic Bank", accountNumber: "1234567890", amount: null, isPrimary: true }],
    readiness: { isReady: true, blockingIssues: [] },
    exemptFromNis: true,
    nisClasses: [],
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: null,
    earnings: [
      { label: "Base salary", amount: salary, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" },
      ...(input.extra ?? []),
      ...(input.bonus ? [line("Bonus", input.bonus, input.bonusCode ?? "BONUS", input.bonusTaxable ?? true)] : []),
    ],
    bonusTax: input.method ?? "COUNT_ONCE",
    cumulativePaye: {
      enabled: false,
      taxYear: 2026,
      employmentStartDate: "2020-01-01",
      currentEmployerTaxableYtd: salary * (input.month - 1),
      currentEmployerPayePaidYtd: 0,
      currentEmployerNisPaidYtd: 0,
      monthsPaidBefore: input.month - 1,
      priorTaxableYtd: 0,
      priorPayePaidYtd: 0,
      priorNisEmployeeYtd: 0,
      priorOtherApprovedYtd: 0,
      monthsElapsed: input.month,
      ...input.before,
    },
    ...input.more,
  });
}
const payeLine = (of: ReturnType<typeof slip>) => of.deductions.find((row) => row.code === "PAYE");
const paye = (input: Month) => payeLine(slip(input))?.amount ?? 0;

describe("a bonus counted once for PAYE", () => {
  it.each([
    // salary, bonus, today's way, counted once (usual month + the tax really due on the bonus)
    [6_000, 5_000, 875, 0],
    [7_000, 8_000, 1_875, 500],
    [10_000, 5_000, 1_875, 1_875],
    [80_000, 60_000, 35_583.33, 33_125],
  ])("%i a month with a %i bonus in June", (salary, bonus, today, once) => {
    expect(paye({ month: 6, salary, bonus, method: "AS_MONTHLY_PAY" })).toBe(today);
    expect(paye({ month: 6, salary, bonus })).toBe(once);
  });

  it("the month it is paid in makes no difference", () => {
    for (let month = 1; month <= 12; month += 1) expect(paye({ month, bonus: 8_000 })).toBe(500);
  });

  it("a month without a bonus is the same either way", () => {
    expect(slip({ month: 6, salary: 12_345.67 })).toEqual(slip({ month: 6, salary: 12_345.67, method: "AS_MONTHLY_PAY" }));
  });

  it("a second bonus is taxed on top of the first", () => {
    // 84,000 + 8,000 in June is 92,000, so every dollar of the next one is taxed.
    expect(paye({ month: 12, bonus: 8_000, before: { currentEmployerTaxableYtd: 77_000 + 8_000 } })).toBe(2_000);
  });

  it("uses what was really paid before a raise", () => {
    // 5 × 5,000 + 7 × 10,000 = 95,000: already over 90,000, so the whole bonus is taxed: 625 + 1,000.
    expect(paye({ month: 6, salary: 10_000, bonus: 4_000, before: { currentEmployerTaxableYtd: 25_000 } })).toBe(1_625);
  });

  it("earlier months with nothing on record count at the usual pay", () => {
    expect(paye({ month: 6, salary: 10_000, bonus: 5_000, before: { currentEmployerTaxableYtd: 0, monthsPaidBefore: 0 } })).toBe(1_875);
  });

  it("opening balances cover the earlier months", () => {
    // 30,000 opening + 7 × 7,000 = 79,000; + 12,000 = 91,000 → 1,000 taxed.
    expect(paye({ month: 6, bonus: 12_000, before: { currentEmployerTaxableYtd: 30_000, monthsPaidBefore: null } })).toBe(250);
  });

  it("a month of unpaid leave does not make the rest of the year look unpaid", () => {
    // 12 × 10,000 less 10,000 is still 110,000, so the bonus is taxed in full.
    expect(paye({ month: 6, salary: 10_000, bonus: 4_000, extra: [line("Unpaid leave", -10_000, "UNPAID_LEAVE")] })).toBe(1_000);
  });

  it("an earning that repeats every month is usual pay, and a non-taxable bonus is not taxed", () => {
    expect(paye({ month: 6, bonus: 5_000, bonusCode: "RECURRING_EARNING" })).toBe(paye({ month: 6, bonus: 5_000, method: "AS_MONTHLY_PAY" }));
    expect(paye({ month: 6, bonus: 50_000, bonusTaxable: false })).toBe(0);
  });

  it("someone who does not pay PAYE pays none", () => {
    expect(paye({ month: 6, salary: 20_000, bonus: 50_000, more: { exemptFromPaye: true } })).toBe(0);
  });

  it("the payslip says how it was worked out", () => {
    const row = payeLine(slip({ month: 6, salary: 10_000, bonus: 5_000 }));
    expect(row?.detail).toBe("Usual pay 625.00 + bonus 1250.00");
    expect(slip({ month: 6, salary: 10_000, bonus: 5_000 }).paye).toMatchObject({ annualTaxableIncome: 125_000, chargeableIncome: 35_000, annualTax: 8_750 });
  });
});

describe("a bonus counted once with the tax-year method", () => {
  const joined = (over: Partial<Month> & { month: number }, before: Month["before"] = {}): Month => ({
    salary: 12_000,
    ...over,
    before: { employmentStartDate: "2026-04-01", currentEmployerTaxableYtd: 0, monthsPaidBefore: 0, ...before },
  });

  it("the year comes out exact, with the bonus's tax taken in its month", () => {
    // April to December: 9 × 12,000 + 10,000 = 118,000 → 28,000 × 25% = 7,000.
    let taxable = 0;
    let paid = 0;
    const taken: number[] = [];
    for (let month = 4; month <= 12; month += 1) {
      const bonus = month === 6 ? 10_000 : 0;
      const amount = paye(joined({ month, bonus }, { currentEmployerTaxableYtd: taxable, currentEmployerPayePaidYtd: paid }));
      taken.push(amount);
      taxable += 12_000 + bonus;
      paid += amount;
    }
    expect(taken).toEqual([500, 500, 3_000, 500, 500, 500, 500, 500, 500]);
    expect(paid).toBe(7_000);
  });

  it("PAYE already taken too much is used up first", () => {
    // 108,000 + 10,000 → 7,000 due; 5,000 already taken against 4,500 without it.
    const row = paye(joined({ month: 6, bonus: 10_000 }, { currentEmployerTaxableYtd: 24_000, currentEmployerPayePaidYtd: 5_000 }));
    expect(row).toBe(2_000);
  });

  it("gives back only what is still too much when Pay rules refund it", () => {
    const row = paye(joined({ month: 6, bonus: 2_000, more: { payeRefund: "IN_PAYROLL" } }, { currentEmployerTaxableYtd: 24_000, currentEmployerPayePaidYtd: 5_700 }));
    // 110,000 → 5,000 due, 700 too much, over the 7 months left.
    expect(row).toBe(-100);
  });
});

describe("a bonus counted once with NIS", () => {
  it("the bonus does not lift the NIS expected for the rest of the year", () => {
    const more = {
      exemptFromNis: false,
      nisClasses: TT_NIS_2026_CLASSES,
      td1Claim: { personalAllowanceAnnual: null, payeExempt: false } as unknown as AssemblePayslipPreviewInput["td1Claim"],
    };
    const nisOf = (input: Month) => slip(input).paye?.employeeNisAnnual ?? 0;
    const without = nisOf({ month: 6, salary: 6_000, more });
    const once = nisOf({ month: 6, salary: 6_000, bonus: 8_000, more });
    const today = nisOf({ month: 6, salary: 6_000, bonus: 8_000, method: "AS_MONTHLY_PAY", more });
    const extraThisMonth = (slip({ month: 6, salary: 6_000, bonus: 8_000, more }).nis?.employeeMonthly ?? 0) - (slip({ month: 6, salary: 6_000, more }).nis?.employeeMonthly ?? 0);
    expect(extraThisMonth).toBeGreaterThan(0);
    expect(once - without).toBeCloseTo(extraThisMonth, 2);
    expect(today).toBeGreaterThan(once);
  });
});

describe("the year's pay without the bonus", () => {
  it("adds the months paid, this month and the months to come", () => {
    expect(yearPayWithoutBonus({ taxableBefore: 25_000, taxableThisMonth: 7_000, usualMonth: 7_000, month: 6, monthsPaidBefore: 5 })).toBe(74_000);
    expect(yearPayWithoutBonus({ taxableBefore: 5_000, taxableThisMonth: 7_000, usualMonth: 7_000, month: 6, monthsPaidBefore: 1 })).toBe(82_000);
    expect(yearPayWithoutBonus({ taxableBefore: 25_000, taxableThisMonth: 7_000, usualMonth: 7_000, month: 6, monthsPaidBefore: null })).toBe(74_000);
  });
});
