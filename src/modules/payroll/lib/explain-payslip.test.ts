import { describe, expect, it } from "vitest";

import { explainPayslip, payslipChanges } from "@/src/modules/payroll/lib/explain-payslip";
import { DEDUCTION_CODES, EARNING_CODES } from "@/src/modules/payroll/lib/pay-line-codes";

const slip = (over: Partial<Parameters<typeof payslipChanges>[0]> = {}) => ({
  earnings: [{ label: "Base salary — Clerk", amount: 5000, code: "BASE_SALARY" as const }],
  deductions: [{ label: "PAYE (income tax)", amount: 100 }, { label: "NIS (employee)", amount: 200 }],
  grossPay: 5000,
  totalDeductions: 300,
  netPay: 4700,
  ...over,
});

describe("explainPayslip", () => {
  it("has words for every kind of line, old payslips included", () => {
    const all = explainPayslip({
      earnings: EARNING_CODES.map((code) => ({ label: code, amount: 1, code })),
      deductions: DEDUCTION_CODES.map((code) => ({ label: code, amount: 1, code })),
    });
    expect([...all.earnings, ...all.deductions].every((l) => l.meaning.length > 10)).toBe(true);
    const old = explainPayslip(slip());
    expect(old.earnings[0]!.label).toBe("Base salary");
    expect(old.deductions[0]!.meaning).toMatch(/Income tax/);
  });

  it("adds up lines with the same name", () => {
    const { earnings } = explainPayslip({ earnings: [{ label: "Base salary", amount: 2000.1 }, { label: "Base salary", amount: 2999.95 }], deductions: [] });
    expect(earnings).toHaveLength(1);
    expect(earnings[0]!.amount).toBe(5000.05);
  });
});

describe("payslipChanges", () => {
  it("lists what moved, biggest first, and leaves out what did not", () => {
    const now = slip({ earnings: [...slip().earnings, { label: "Overtime", amount: 400, code: "OVERTIME" as const }], deductions: [{ label: "PAYE (income tax)", amount: 200 }, { label: "NIS (employee)", amount: 200 }], netPay: 5000 });
    const changes = payslipChanges(now, slip());
    expect(changes.netDifference).toBe(300);
    expect(changes.lines.map((l) => [l.label, l.side, l.before, l.now, l.difference])).toEqual([
      ["Overtime", "earning", null, 400, 400],
      ["PAYE (income tax)", "deduction", 100, 200, 100],
    ]);
  });

  it("names a line that is gone, and says nothing when all is the same", () => {
    const before = slip({ deductions: [...slip().deductions, { label: "Loan", amount: 50 }], netPay: 4650 });
    expect(payslipChanges(slip(), before).lines).toEqual([{ label: "Loan", side: "deduction", before: 50, now: null, difference: -50 }]);
    expect(payslipChanges(slip(), slip())).toEqual({ netDifference: 0, lines: [] });
  });
});
