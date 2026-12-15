import { describe, expect, it } from "vitest";

import { describeFigureChanges, payslipFigures, sameFigures } from "@/src/modules/payroll/lib/payslip-figures";

const slip = {
  grossPay: 5000,
  totalDeductions: 1000,
  netPay: 4000,
  earnings: [{ label: "Base salary", amount: 5000 }],
  deductions: [
    { label: "PAYE (income tax)", amount: 600 },
    { label: "NIS (employee)", amount: 300 },
    { label: "Credit union", amount: 100 },
  ],
  employerContributions: [{ label: "NIS (employer)", amount: 600 }],
};

describe("payslip figures", () => {
  it("ignores labels and codes, so renames and new codes are not changes", () => {
    const renamed = {
      ...slip,
      earnings: [{ label: "Monthly pay", amount: 5000, code: "BASE_SALARY" }],
      deductions: [
        { label: "Income tax", amount: 600, code: "PAYE" },
        { label: "NIS (employee)", amount: 300, code: "NIS_EMPLOYEE" },
        { label: "Credit Union", amount: 100, code: "RECURRING_DEDUCTION" },
      ],
    };
    expect(sameFigures(payslipFigures(slip), payslipFigures(renamed))).toBe(true);
  });

  it("sees a tax moving between lines even when the totals match", () => {
    const moved = {
      ...slip,
      deductions: [
        { label: "PAYE (income tax)", amount: 700 },
        { label: "NIS (employee)", amount: 200 },
        { label: "Credit union", amount: 100 },
      ],
    };
    expect(sameFigures(payslipFigures(slip), payslipFigures(moved))).toBe(false);
    expect(describeFigureChanges("Jane Doe", payslipFigures(slip), payslipFigures(moved))).toBe(
      "Jane Doe: PAYE 600.00 → 700.00, NIS 300.00 → 200.00",
    );
  });

  it("says what changed in plain words", () => {
    const raise = { ...slip, grossPay: 5500, netPay: 4500, earnings: [{ label: "Base salary", amount: 5500 }] };
    expect(describeFigureChanges("Jane Doe", payslipFigures(slip), payslipFigures(raise))).toBe(
      "Jane Doe: gross 5,000.00 → 5,500.00, net 4,000.00 → 4,500.00",
    );
    expect(describeFigureChanges("Jane Doe", payslipFigures(slip), payslipFigures(slip))).toBeNull();
  });
});
