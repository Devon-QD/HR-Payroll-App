import { describe, expect, it } from "vitest";

import { bankRequestAccounts, bankShareLabel, validateBankSplit } from "@/src/modules/hr/lib/employee-change-request";

const account = (over: Partial<{ isPrimary: boolean; fixedAmount: number | null; accountNumberLastFour: string; bankName: string }>) => ({
  isPrimary: false,
  fixedAmount: 500,
  accountNumberLastFour: "1234",
  bankName: "Republic Bank",
  ...over,
});

describe("bank change with several accounts", () => {
  it("reads requests sent before splits as one main account", () => {
    const old = { bankName: "RBC", accountNumberLastFour: "9876", accountNumber: "v1:x" };
    expect(bankRequestAccounts(old)).toEqual([{ ...old, isPrimary: true, fixedAmount: null }]);
    expect(bankRequestAccounts({ version: 2, accounts: [account({ isPrimary: true })] })).toHaveLength(1);
    expect(bankRequestAccounts(null)).toEqual([]);
  });

  it("needs one main account and a positive amount for each other", () => {
    expect(validateBankSplit([account({ isPrimary: true, fixedAmount: null })])).toBeNull();
    expect(validateBankSplit([account({ isPrimary: true, fixedAmount: null }), account({ accountNumberLastFour: "5555" })])).toBeNull();
    expect(validateBankSplit([account({})])).toMatch(/main account/);
    expect(validateBankSplit([account({ isPrimary: true }), account({ isPrimary: true, accountNumberLastFour: "2" })])).toMatch(/main account/);
    expect(validateBankSplit([account({ isPrimary: true }), account({ fixedAmount: 0, accountNumberLastFour: "2" })])).toMatch(/how much/);
    expect(validateBankSplit([account({ isPrimary: true }), account({ fixedAmount: 10.555, accountNumberLastFour: "2" })])).toMatch(/two decimals/);
    expect(validateBankSplit([account({ isPrimary: true }), account({})])).toMatch(/twice/);
    expect(validateBankSplit([])).toMatch(/Add the account/);
  });

  it("labels each share", () => {
    expect(bankShareLabel({ isPrimary: true, fixedAmount: null })).toBe("rest of pay");
    expect(bankShareLabel({ isPrimary: false, fixedAmount: 500 })).toBe("500.00 each pay");
  });
});

describe("an approved split passes payroll's own allocation rules", () => {
  it("main account gets the rest, others a fixed amount (default flags)", async () => {
    const { bankRowsToAllocationDrafts, validatePayrollAllocations } = await import("@/src/modules/payroll/lib/payroll-allocation-validation");
    const flags = {
      splitDepositEnabled: true,
      fixedAmountEnabled: true,
      percentageEnabled: false,
      remainderEnabled: true,
      multipleAccountsEnabled: true,
    };
    // What approval passes: amount = null for the main account, the fixed amount for the others.
    const drafts = bankRowsToAllocationDrafts([
      { amount: null, percentage: null, isPrimary: true },
      { amount: 250, percentage: null, isPrimary: false },
      { amount: 100, percentage: null, isPrimary: false },
    ]);
    expect(validatePayrollAllocations(drafts, flags)).toEqual({ ok: true });
    expect(drafts.filter((d) => d.receivesRemainder)).toHaveLength(1);
  });
});
