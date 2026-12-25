import { describe, expect, it } from "vitest";

import {
  bankDetailFills,
  bankSetupChanged,
  type ExistingBankDestination,
  type SubmittedBankDestination,
} from "@/src/modules/payroll/lib/bank-setup-change";

const existing: ExistingBankDestination = {
  financialInstitutionId: "fi-1",
  bankName: "Republic Bank",
  routingNumber: "123",
  accountNumberLastFour: "4321",
  accountHolderName: "Jane Doe",
  accountType: "SAVINGS",
  settlementMethod: "ACH",
  isPrimary: true,
  sortOrder: 0,
  fixedAmount: null,
  percentage: null,
};

const unchanged: SubmittedBankDestination = {
  financialInstitutionId: "fi-1",
  bankName: "Republic Bank",
  routingNumber: "123",
  accountNumber: "••••4321",
  accountName: "Jane Doe",
  accountType: "SAVINGS",
  settlementMethod: "ACH",
  isPrimary: true,
  amount: null,
  percentage: null,
};

describe("bankSetupChanged", () => {
  it("is false when the masked account comes back untouched", () => {
    expect(bankSetupChanged({ existing: [existing], submitted: [unchanged] })).toBe(
      false,
    );
  });

  it("detects a newly typed account number", () => {
    expect(
      bankSetupChanged({
        existing: [existing],
        submitted: [{ ...unchanged, accountNumber: "9999888877774321" }],
      }),
    ).toBe(true);
  });

  it("detects a different bank, an added account, or clearing", () => {
    expect(
      bankSetupChanged({
        existing: [existing],
        submitted: [{ ...unchanged, financialInstitutionId: "fi-2" }],
      }),
    ).toBe(true);
    expect(
      bankSetupChanged({
        existing: [existing],
        submitted: [
          unchanged,
          { ...unchanged, isPrimary: false, amount: 100 },
        ],
      }),
    ).toBe(true);
    expect(bankSetupChanged({ existing: [existing], submitted: null })).toBe(true);
  });

  it("is false when nothing existed and nothing is submitted", () => {
    expect(bankSetupChanged({ existing: [], submitted: [] })).toBe(false);
  });

  it("is false when the form sends back the full number it showed", () => {
    const shown = { ...existing, accountNumber: "9999888877774321" };
    expect(bankSetupChanged({ existing: [shown], submitted: [{ ...unchanged, accountNumber: "9999 8888 7777 4321" }] })).toBe(false);
    expect(bankSetupChanged({ existing: [shown], submitted: [{ ...unchanged, accountNumber: "1111888877774321" }] })).toBe(true);
  });

  it("ignores blanks the form filled in, and returns them to save", () => {
    const old = { ...existing, financialInstitutionId: null, bankAliases: ["Republic Bank Limited"], routingNumber: null, accountHolderName: null, accountType: "OTHER" };
    const submitted = { ...unchanged, bankName: "Republic Bank Limited" };
    expect(bankSetupChanged({ existing: [old], submitted: [submitted] })).toBe(false);
    expect(bankDetailFills([old], [submitted])).toEqual([
      { index: 0, data: { financialInstitutionId: "fi-1", routingNumber: "123", accountHolderName: "Jane Doe", accountType: "SAVINGS" } },
    ]);
    expect(bankDetailFills([existing], [unchanged])).toEqual([]);
  });

  it("still sees another bank, name or routing number on an old record", () => {
    expect(bankSetupChanged({ existing: [{ ...existing, financialInstitutionId: null }], submitted: [{ ...unchanged, bankName: "Scotiabank" }] })).toBe(true);
    expect(bankSetupChanged({ existing: [existing], submitted: [{ ...unchanged, accountName: "Someone Else" }] })).toBe(true);
    expect(bankSetupChanged({ existing: [existing], submitted: [{ ...unchanged, routingNumber: "999" }] })).toBe(true);
  });
});
