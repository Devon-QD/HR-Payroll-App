import { describe, expect, it } from "vitest";

import {
  accountsAfterRemoval,
  bankChangeIsStale,
  isPayrollBankChange,
  payrollAccountLabel,
  payrollBankChangeSummary,
} from "@/src/modules/payroll/lib/payroll-bank-change";

const main = { bankName: "First Citizens", accountNumberLastFour: "6789", isPrimary: true, amount: null, percentage: null };

describe("payroll bank changes", () => {
  it("are told apart from an employee's own request", () => {
    expect(isPayrollBankChange({ version: 4, accounts: [] })).toBe(true);
    expect(isPayrollBankChange({ version: 3 })).toBe(false);
    expect(isPayrollBankChange(null)).toBe(false);
  });

  it("say where the pay goes without the full number", () => {
    expect(payrollAccountLabel(main)).toBe("First Citizens ••••6789 (rest of pay)");
    expect(payrollAccountLabel({ ...main, isPrimary: false, amount: 250 })).toBe("First Citizens ••••6789 (250.00 each pay)");
    expect(payrollAccountLabel({ ...main, isPrimary: false, percentage: 20 })).toBe("First Citizens ••••6789 (20% of pay)");
    expect(payrollBankChangeSummary({ accounts: [] })).toBe("no bank account");
  });

  it("are out of date once the accounts on file differ", () => {
    expect(bankChangeIsStale({ basedOn: ["a", "b"] }, ["b", "a"])).toBe(false);
    expect(bankChangeIsStale({ basedOn: ["a"] }, ["c"])).toBe(true);
    expect(bankChangeIsStale({ basedOn: [] }, ["a"])).toBe(true);
  });

  it("can't take the main account away while others are left", () => {
    const rows = [{ id: "a", isPrimary: true }, { id: "b", isPrimary: false }];
    expect(accountsAfterRemoval(rows, "a").ok).toBe(false);
    expect(accountsAfterRemoval(rows, "b")).toEqual({ ok: true, accounts: [rows[0]] });
    expect(accountsAfterRemoval([rows[0]!], "a")).toEqual({ ok: true, accounts: [] });
  });
});
