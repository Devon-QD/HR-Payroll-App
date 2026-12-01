import { describe, expect, it } from "vitest";

import {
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
});
