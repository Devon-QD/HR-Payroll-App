import { describe, expect, it } from "vitest";

import {
  finalPayChange,
  finalPayRows,
  finalPayStateLabel,
  finalPaySteps,
  leftToDecide,
  listWords,
  loanChoiceDetail,
  needsLoanChoice,
  parseExtraLines,
  parseLoanChoices,
  type FinalPayFigures,
} from "@/src/modules/payroll/lib/final-pay";
import { applyRecurringItemsForPeriod } from "@/src/modules/payroll/lib/recurring-payroll-items";

const figures = (over: Partial<FinalPayFigures> = {}): FinalPayFigures => ({
  grossPay: 7774.19,
  totalDeductions: 900,
  netPay: 6874.19,
  earnings: [{ label: "Base salary", amount: 6774.19, code: "BASE_SALARY", detail: "15 of 31 days" }, { label: "Contract gratuity", amount: 1000, code: "GRATUITY" }],
  deductions: [
    { label: "PAYE (income tax)", amount: 250, code: "PAYE" },
    { label: "Gratuity tax withholding", amount: 250, code: "GRATUITY_TAX" },
    { label: "Staff loan", amount: 400, code: "RECURRING_DEDUCTION" },
  ],
  ...over,
});
const loan = { itemId: "l1", name: "Staff loan", owed: 3200, usual: 400, choice: null, agreement: null };

describe("final pay", () => {
  it("asks for the gratuity of an early exit and every loan", () => {
    expect(leftToDecide({ gratuity: { early: true, choice: null }, loans: [loan] })).toEqual(["gratuity", "staff loan"]);
    expect(leftToDecide({ gratuity: { early: false, choice: null }, loans: [] })).toEqual([]);
  });

  it("needs what was agreed before the whole loan is taken", () => {
    expect(leftToDecide({ gratuity: null, loans: [{ ...loan, choice: "ALL" }] })).toEqual(["staff loan"]);
    expect(leftToDecide({ gratuity: null, loans: [{ ...loan, choice: "ALL", agreement: "Signed letter" }] })).toEqual([]);
    expect(leftToDecide({ gratuity: null, loans: [{ ...loan, choice: "NONE" }] })).toEqual([]);
  });

  it("never offers a choice about a court order or something with no balance", () => {
    expect(needsLoanChoice({ kind: "DEDUCTION", category: "LOAN", remainingBalance: 10 })).toBe(true);
    expect(needsLoanChoice({ kind: "DEDUCTION", category: "GARNISHMENT", remainingBalance: 10 })).toBe(false);
    expect(needsLoanChoice({ kind: "DEDUCTION", category: "UNION", remainingBalance: null })).toBe(false);
    expect(needsLoanChoice({ kind: "EARNING", category: "LOAN", remainingBalance: 10 })).toBe(false);
  });

  it("notices any figure that changed after it was sent, to the cent", () => {
    expect(finalPayChange(figures(), figures())).toBeNull();
    expect(finalPayChange(null, figures())).toBeNull();
    expect(finalPayChange(figures(), figures({ netPay: 6874.18, totalDeductions: 900.01 }))).toContain("6,874.1");
  });

  it("walks through the four steps", () => {
    const states = (status: "DRAFT" | "SENT" | "APPROVED" | "PAID", finished = false) => finalPaySteps({ status, left: [], month: "January", finished }).map((step) => step.state);
    expect(states("DRAFT")).toEqual(["now", "next", "next", "next"]);
    expect(states("SENT")).toEqual(["done", "now", "next", "next"]);
    expect(states("APPROVED")).toEqual(["done", "done", "now", "next"]);
    expect(states("PAID", true)).toEqual(["done", "done", "done", "done"]);
    expect(finalPaySteps({ status: "DRAFT", left: ["gratuity", "staff loan"], month: "January", finished: false })[0]!.detail).toBe("Gratuity and staff loan");
  });

  it("names where it is", () => {
    expect(finalPayStateLabel({ status: "DRAFT", left: 1, changed: false })).toBe("To decide");
    expect(finalPayStateLabel({ status: "DRAFT", left: 0, changed: false })).toBe("Ready to send");
    expect(finalPayStateLabel({ status: "APPROVED", left: 0, changed: true })).toBe("Changed since approval");
  });

  it("shows the payslip's own amounts in plain words", () => {
    const { pay, off } = finalPayRows({
      figures: figures(),
      days: { from: "2027-01-01", to: "2027-01-15" },
      gratuity: { how: "20% of 5,000.00", choice: "TIME_WORKED", undecided: false },
      loans: [{ ...loan, choice: "USUAL" }],
    });
    expect(pay.map((row) => [row.name, row.amount])).toEqual([["Salary, 1 Jan to 15 Jan", 6774.19], ["Gratuity", 1000]]);
    expect(off.map((row) => [row.name, row.how, row.amount])).toEqual([["PAYE", null, 250], ["Tax on gratuity", "25% of the gratuity", 250], ["Staff loan", "Usual monthly amount", 400]]);
  });

  it("shows a dash for what is not chosen, and zero for nothing taken", () => {
    const plain = figures({ earnings: [{ label: "Base salary", amount: 100, code: "BASE_SALARY" }], deductions: [] });
    const open = finalPayRows({ figures: plain, days: null, gratuity: { how: null, choice: null, undecided: true }, loans: [loan] });
    expect(open.pay.at(-1)).toMatchObject({ name: "Gratuity", how: "Not chosen yet", amount: null });
    expect(open.off).toEqual([{ key: "l1", name: "Staff loan", how: "Not chosen yet", amount: null }]);
    const none = finalPayRows({ figures: plain, days: null, gratuity: { how: null, choice: "NONE", undecided: false }, loans: [{ ...loan, choice: "NONE" }] });
    expect(none.pay.at(-1)).toMatchObject({ how: "None chosen", amount: 0 });
    expect(none.off[0]).toMatchObject({ how: "Nothing taken", amount: 0 });
  });

  it("says what each loan choice means", () => {
    expect(loanChoiceDetail("USUAL", loan, "Kerry")).toBe("400.00. 2,800.00 stays owed");
    expect(loanChoiceDetail("USUAL", { owed: 250, usual: 400 }, "Kerry")).toBe("250.00. Nothing stays owed");
    expect(loanChoiceDetail("ALL", loan, "Kerry")).toBe("3,200.00, if Kerry agreed");
  });

  it("ignores saved choices and lines that make no sense", () => {
    expect(parseLoanChoices([{ itemId: "a", choice: "MOST" }, { itemId: "b", choice: "ALL", agreement: "  " }, 4])).toEqual([{ itemId: "b", choice: "ALL", agreement: null }]);
    expect(parseExtraLines([{ id: "1", kind: "EARNING", label: "Bonus", amount: -5 }, { id: "2", kind: "DEDUCTION", label: "Key", amount: 5, isTaxable: true }])).toEqual([{ id: "2", kind: "DEDUCTION", label: "Key", amount: 5, isTaxable: false }]);
    expect(listWords(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("a loan on the last payslip", () => {
  type Item = Parameters<typeof applyRecurringItemsForPeriod>[0][number];
  const item = (choice: "ALL" | "USUAL" | "NONE" | null) =>
    ({
      id: "l1", amount: 400, startDate: "2026-01-01", endDate: null, isActive: true, remainingBalance: 3200,
      definition: { code: "STAFF_LOAN", name: "Staff loan", kind: "DEDUCTION", category: "LOAN", isTaxable: false, isActive: true },
      finalPay: choice ? { choice, lastDay: "2027-01-15" } : null,
    }) as unknown as Item;
  const taken = (choice: "ALL" | "USUAL" | "NONE" | null, month = "2027-01") => {
    const end = month === "2027-01" ? "2027-01-31" : "2026-12-31";
    const result = applyRecurringItemsForPeriod([item(choice)], `${month}-01`, end);
    return JSON.stringify(result);
  };

  it("takes all, the usual amount or nothing, only in the month of the last day", () => {
    expect(taken("ALL")).toContain("3200");
    expect(taken("ALL")).not.toEqual(taken("USUAL"));
    expect(taken("USUAL")).toEqual(taken(null));
    expect(taken("NONE")).not.toContain('"amount":400');
    expect(taken("ALL", "2026-12")).toEqual(taken(null, "2026-12"));
  });
});
