import { describe, expect, it } from "vitest";
import { deductionRoom, takeWithinRoom } from "@/src/modules/payroll/lib/deduction-limit";
import { checkPayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";
import { assemblePayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import { TT_HEALTH_SURCHARGE_2026 } from "@/src/modules/payroll/lib/health-surcharge";
import { TT_NIS_2026_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";

const rule = (deductionLimit: "NONE" | "SHARE_OF_PAY" | "MINIMUM_NET", value = 0) => ({
  deductionLimit,
  deductionLimitPercent: deductionLimit === "SHARE_OF_PAY" ? value : 50,
  deductionMinimumNet: deductionLimit === "MINIMUM_NET" ? value : 0,
});

describe("deduction limit", () => {
  it("room: none, a share, or what is above the take-home", () => {
    expect(deductionRoom(rule("NONE"), 4_000)).toBeNull();
    expect(deductionRoom(rule("SHARE_OF_PAY", 50), 4_000.01)).toBe(2_000);
    expect(deductionRoom(rule("MINIMUM_NET", 3_000), 4_000)).toBe(1_000);
    expect(deductionRoom(rule("MINIMUM_NET", 5_000), 4_000)).toBe(0);
  });
  it("takes in order until the room runs out", () => {
    expect(takeWithinRoom([600, 500, 300], 1_000)).toEqual([600, 400, 0]);
    expect(takeWithinRoom([600, 500], null)).toEqual([600, 500]);
  });
  it("is a checked pay rule, off by default", () => {
    const off = checkPayRulesVersion({ from: "2027-01-01" });
    expect(off.ok && off.version.deductionLimit).toBe("NONE");
    const on = checkPayRulesVersion({ from: "2027-01-01", deductionLimit: "SHARE_OF_PAY", deductionLimitPercent: "33.333" });
    expect(on.ok && on.version.deductionLimitPercent).toBe(33.33);
    expect(checkPayRulesVersion({ from: "2027-01-01", deductionLimitPercent: 101 }).ok).toBe(false);
    expect(checkPayRulesVersion({ from: "2027-01-01", deductionMinimumNet: -1 }).ok).toBe(false);
  });
});

describe("payslip: limit on deductions", () => {
  const base = {
    employee: { id: "emp-1", employeeNumber: "E-100", displayName: "Alex Example", dateOfBirth: "1990-01-15" },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER" as const,
    asOf: new Date("2026-07-16T12:00:00.000Z"),
    earnings: [{ label: "Base salary", amount: 5_000, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" as const }],
    deductions: [
      { label: "Car loan", amount: 3_000, code: "RECURRING_DEDUCTION" as const, recurringItemId: "loan-1" },
      { label: "Credit union", amount: 1_500, code: "RECURRING_DEDUCTION" as const, recurringItemId: "cu-1" },
      { label: "Uniform", amount: 200, code: "OTHER_DEDUCTION" as const },
    ],
    bankAccounts: [{ bankName: "Republic Bank", accountNumber: "1234567890", amount: null, isPrimary: true }],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: TT_NIS_2026_CLASSES,
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: TT_HEALTH_SURCHARGE_2026,
  };
  const statutory = (slip: ReturnType<typeof assemblePayslipPreview>) =>
    slip.deductions.filter((line) => ["PAYE", "NIS_EMPLOYEE", "HEALTH_SURCHARGE"].includes(line.code ?? "")).reduce((sum, line) => sum + line.amount, 0);

  it("takes everything when there is no limit, and says nothing", () => {
    const slip = assemblePayslipPreview(base);
    expect(slip.recurringTaken).toBeUndefined();
    expect(slip.deductions.find((line) => line.label === "Car loan")?.amount).toBe(3_000);
  });

  it("a take-home amount: trims in order, tells payroll, and records what each item took", () => {
    const slip = assemblePayslipPreview({ ...base, deductionLimit: rule("MINIMUM_NET", 1_000) });
    expect(slip.netPay).toBeCloseTo(1_000, 2);
    const room = 5_000 - statutory(slip) - 1_000;
    expect(slip.deductions.find((line) => line.label === "Car loan")?.amount).toBe(3_000);
    const cu = slip.deductions.find((line) => line.label === "Credit union")!;
    expect(cu.amount).toBeCloseTo(room - 3_000, 2);
    expect(cu.detail).toMatch(/of 1500\.00 taken: limit on deductions/);
    expect(slip.deductions.find((line) => line.label === "Uniform")).toBeUndefined();
    expect(slip.warnings.some((text) => text.startsWith("Uniform: 200.00 not taken"))).toBe(true);
    expect(slip.recurringTaken).toEqual({ "loan-1": 3_000, "cu-1": cu.amount });
  });

  it("a share of pay after PAYE, NIS and Health Surcharge", () => {
    const slip = assemblePayslipPreview({ ...base, deductionLimit: rule("SHARE_OF_PAY", 50) });
    const limited = slip.deductions.filter((line) => line.code === "RECURRING_DEDUCTION" || line.code === "OTHER_DEDUCTION");
    expect(limited.reduce((sum, line) => sum + line.amount, 0)).toBeCloseTo(Math.floor((5_000 - statutory(slip)) * 50) / 100, 2);
  });
});
