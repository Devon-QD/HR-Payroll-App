import { describe, expect, it } from "vitest";

import { classifyEarning } from "@/src/modules/payroll/lib/accounting-export";
import { td4ItemName } from "@/src/modules/payroll/lib/td4-mapping";
import { deductionCode, earningCode, lineItemPayCode } from "@/src/modules/payroll/lib/pay-line-codes";

describe("pay line codes", () => {
  it("trusts a stored code over the label", () => {
    expect(earningCode({ label: "Monthly pay (renamed)", code: "BASE_SALARY" })).toBe("BASE_SALARY");
    expect(deductionCode({ label: "Income tax", code: "PAYE" })).toBe("PAYE");
  });

  it("works out older payslip lines from their labels, as before", () => {
    expect(earningCode({ label: "Base salary — Clerk" })).toBe("BASE_SALARY");
    expect(earningCode({ label: "Salary adjustment" })).toBe("OTHER_EARNING");
    expect(earningCode({ label: "Expense reimbursement · EXP-00012" })).toBe("EXPENSE_REIMBURSEMENT");
    expect(earningCode({ label: "Travel allowance" })).toBe("OTHER_EARNING");
    expect(deductionCode({ label: "PAYE (income tax)" })).toBe("PAYE");
    expect(deductionCode({ label: "NIS (employee)" })).toBe("NIS_EMPLOYEE");
    expect(deductionCode({ label: "Health Surcharge" })).toBe("HEALTH_SURCHARGE");
    expect(deductionCode({ label: "Unpaid leave — Personal" })).toBe("UNPAID_LEAVE");
    expect(deductionCode({ label: "Bank transfer — Republic" })).toBe("PAYMENT_ALLOCATION");
    expect(deductionCode({ label: "Credit union" })).toBe("OTHER_DEDUCTION");
  });

  it("ignores an unknown stored code", () => {
    expect(deductionCode({ label: "PAYE (income tax)", code: "SOMETHING" })).toBe("PAYE");
  });

  it("maps draft pay-run lines, recognising expense claims by their link", () => {
    expect(lineItemPayCode({ lineType: "EARNING", code: "OVERTIME" })).toBe("OVERTIME");
    expect(lineItemPayCode({ lineType: "EARNING", code: "OTHER_EARNING", notes: "expense-claim:abc" })).toBe("EXPENSE_REIMBURSEMENT");
    expect(lineItemPayCode({ lineType: "EARNING", code: "OTHER_EARNING", notes: null })).toBe("OTHER_EARNING");
    expect(lineItemPayCode({ lineType: "EARNING", code: "OTHER_EARNING", label: "Expense reimbursement · EXP-00001" })).toBe("EXPENSE_REIMBURSEMENT");
    expect(lineItemPayCode({ lineType: "DEDUCTION", code: "GRATUITY_TAX" })).toBe("GRATUITY_TAX");
    expect(lineItemPayCode({ lineType: "DEDUCTION", code: "OTHER_DEDUCTION" })).toBe("OTHER_DEDUCTION");
  });
});

describe("readers use the code first", () => {
  it("puts a contract allowance in Allowances whatever it is called", () => {
    expect(classifyEarning({ label: "Duty pay", code: "ALLOWANCE" })).toBe("allowances");
    expect(classifyEarning({ label: "Duty pay" })).toBe("otherEarnings");
    expect(classifyEarning({ label: "Monthly pay", code: "BASE_SALARY" })).toBe("baseSalary");
  });

  it("files a renamed salary line under the locked TD4 Base salary item", () => {
    expect(td4ItemName("Monthly pay", "BASE_SALARY")).toBe("Base salary");
    expect(td4ItemName("Monthly pay")).toBe("Monthly pay");
  });
});
