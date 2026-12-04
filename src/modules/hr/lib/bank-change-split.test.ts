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

describe("change an account, or add another", async () => {
  const { planBankChange } = await import("@/src/modules/hr/lib/employee-change-request");
  const main = { id: "m", bankName: "RBC", last4: "1111", isPrimary: true, fixedAmount: null };
  const extra = { id: "x", bankName: "FCB", last4: "2222", isPrimary: false, fixedAmount: 300 };

  it("replacing the main account keeps the extra one", () => {
    const plan = planBankChange([main, extra], { mode: "REPLACE", target: main, account: { fixedAmount: null } });
    expect(plan).toEqual({ ok: true, accounts: [{ source: "new", isPrimary: true, fixedAmount: null }, { source: "existing", id: "x", isPrimary: false, fixedAmount: 300 }] });
  });

  it("replacing an extra account keeps its amount unless a new one is given", () => {
    const same = planBankChange([main, extra], { mode: "REPLACE", target: extra, account: { fixedAmount: null } });
    expect(same.ok && same.accounts[1]).toEqual({ source: "new", isPrimary: false, fixedAmount: 300 });
    const changed = planBankChange([main, extra], { mode: "REPLACE", target: extra, account: { fixedAmount: 450 } });
    expect(changed.ok && changed.accounts[1]).toEqual({ source: "new", isPrimary: false, fixedAmount: 450 });
  });

  it("adding keeps everything and appends the new account with its amount", () => {
    const plan = planBankChange([main], { mode: "ADD", target: null, account: { fixedAmount: 250 } });
    expect(plan).toEqual({ ok: true, accounts: [{ source: "existing", id: "m", isPrimary: true, fixedAmount: null }, { source: "new", isPrimary: false, fixedAmount: 250 }] });
    expect(planBankChange([main], { mode: "ADD", target: null, account: { fixedAmount: null } }).ok).toBe(false);
  });

  it("with nothing on file, either action sets up the main account", () => {
    expect(planBankChange([], { mode: "ADD", target: null, account: { fixedAmount: 100 } })).toEqual({ ok: true, accounts: [{ source: "new", isPrimary: true, fixedAmount: null }] });
    expect(planBankChange([], { mode: "REPLACE", target: null, account: { fixedAmount: null } }).ok).toBe(true);
  });

  it("refuses when the changed account is gone, or there are already four", () => {
    expect(planBankChange([main], { mode: "REPLACE", target: extra, account: { fixedAmount: null } }).ok).toBe(false);
    const four = [main, extra, { ...extra, id: "y" }, { ...extra, id: "z" }];
    expect(planBankChange(four, { mode: "ADD", target: null, account: { fixedAmount: 10 } }).ok).toBe(false);
  });
});
