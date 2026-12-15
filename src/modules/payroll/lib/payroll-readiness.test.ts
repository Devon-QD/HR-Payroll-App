import { describe, expect, it } from "vitest";

import {
  bankFixedAmountTotal,
  evaluatePayrollReadiness,
} from "./payroll-readiness";

const achReady = {
  accountHolderName: "Ada Lovelace",
  accountType: "SAVINGS" as const,
  routingNumber: "010100013",
  supportsAchCredits: true,
};

describe("evaluatePayrollReadiness", () => {
  it("is ready with primary remainder and fixed secondary amounts", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 8000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          bankName: "RBL",
          accountNumber: "123",
          amount: null,
          isPrimary: true,
          ...achReady,
        },
        {
          bankName: "RBC",
          accountNumber: "456",
          amount: 1500,
          isPrimary: false,
          ...achReady,
        },
      ],
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
    expect(result.softWarnings).toEqual([]);
  });

  it("flags missing NIS as blocking and missing BIR as a soft warning", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 8000,
      nisNumber: null,
      birNumber: "",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          bankName: "RBL",
          accountNumber: "123",
          amount: 0,
          isPrimary: false,
          ...achReady,
        },
        {
          bankName: "RBC",
          accountNumber: "456",
          amount: 500,
          isPrimary: false,
          ...achReady,
        },
      ],
    });

    expect(result.isReady).toBe(false);
    expect(result.blockingIssues).toEqual(
      expect.arrayContaining([
        "NIS number missing.",
        "Exactly one payment instruction must be marked as primary (remainder).",
        "Each secondary payment instruction needs a fixed amount greater than zero.",
      ]),
    );
    expect(result.softWarnings).toEqual(["BIR number missing."]);
  });

  it("accepts a single primary remainder account with no fixed amount", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          bankName: "RBL",
          accountNumber: "123",
          amount: null,
          isPrimary: true,
          ...achReady,
        },
      ],
    });

    expect(result.isReady).toBe(true);
  });

  it("blocks bank transfer without ACH account holder or account type", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          bankName: "RBL",
          accountNumber: "123",
          amount: null,
          isPrimary: true,
        },
      ],
    });

    expect(result.isReady).toBe(false);
    expect(result.blockingIssues).toEqual(
      expect.arrayContaining([
        "Each ACH payment instruction needs an account holder name (ACH Individual Name).",
        "Each ACH payment instruction needs account type Savings or Chequing (ACH Payment Type).",
      ]),
    );
  });

  it("allows a manual secondary destination without ACH account fields", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          bankName: "FCB",
          accountNumber: "12345678",
          accountHolderName: "Jane Doe",
          accountType: "SAVINGS",
          routingNumber: "999999999",
          amount: null,
          isPrimary: true,
          settlementMethod: "ACH",
        },
        {
          bankName: "Credit Union XYZ",
          accountNumber: "MANUAL",
          amount: 200,
          isPrimary: false,
          settlementMethod: "MANUAL",
        },
      ],
    });

    expect(result.isReady).toBe(true);
    expect(result.softWarnings ?? []).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Credit Union|routing/i),
      ]),
    );
  });

  it("soft-warns when ABA/routing is missing on bank transfer", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          ...achReady,
          bankName: "FCB",
          accountNumber: "123",
          amount: null,
          isPrimary: true,
          routingNumber: null,
          supportsAchCredits: null,
        },
      ],
    });

    expect(result.isReady).toBe(true);
    expect(result.softWarnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/ABA\/routing/i),
      ]),
    );
  });

  it("soft-warns when bank is not ACH-enabled", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "BANK_TRANSFER",
      bankAccounts: [
        {
          ...achReady,
          bankName: "FCB",
          accountNumber: "123",
          amount: null,
          isPrimary: true,
          supportsAchCredits: false,
        },
      ],
    });

    expect(result.isReady).toBe(true);
    expect(result.softWarnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/not enabled for ACH/i)]),
    );
  });

  it("does not require banks for cash payment", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "CASH",
      bankAccounts: [],
    });

    expect(result.isReady).toBe(true);
  });

  it("skips NIS number when exempt from NIS", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: null,
      birNumber: "BIR-1",
      paymentMethod: "CASH",
      bankAccounts: [],
      exemptFromNis: true,
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
  });

  it("skips BIR number when exempt from PAYE", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: null,
      paymentMethod: "CASH",
      bankAccounts: [],
      exemptFromPaye: true,
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
    expect(result.softWarnings).toEqual([]);
  });

  it("warns but stays ready when BIR is missing and employee is not PAYE-exempt", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: "NIS-1",
      birNumber: null,
      paymentMethod: "CASH",
      bankAccounts: [],
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
    expect(result.softWarnings).toEqual(["BIR number missing."]);
  });

  it("defaults month-by-month when there is no active contract", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: false,
      baseSalary: null,
      nisNumber: "NIS-1",
      birNumber: "BIR-1",
      paymentMethod: "CASH",
      bankAccounts: [],
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
    expect(result.softWarnings).toEqual([
      "No active employment contract — paying on month-by-month basis (no contract salary).",
    ]);
  });

  it("warns but stays ready when only NIS-exempt and BIR is missing", () => {
    const result = evaluatePayrollReadiness({
      hasCurrentContract: true,
      baseSalary: 5000,
      nisNumber: null,
      birNumber: null,
      paymentMethod: "CASH",
      bankAccounts: [],
      exemptFromNis: true,
    });

    expect(result.isReady).toBe(true);
    expect(result.blockingIssues).toEqual([]);
    expect(result.softWarnings).toEqual(["BIR number missing."]);
  });
});

describe("bankFixedAmountTotal", () => {
  it("sums secondary amounts and ignores primary remainder", () => {
    expect(
      bankFixedAmountTotal([
        { amount: null, isPrimary: true },
        { amount: 1000.5, isPrimary: false },
        { amount: 499.5, isPrimary: false },
      ]),
    ).toBe(1500);
  });
});

describe("pay basis (Pay engine step 5)", () => {
  const person = {
    hasCurrentContract: true,
    baseSalary: 25,
    nisNumber: "NIS-1",
    birNumber: "BIR-1",
    paymentMethod: "BANK_TRANSFER" as const,
    bankAccounts: [{ bankName: "RBL", accountNumber: "123", amount: null, isPrimary: true, ...achReady }],
  };

  it("holds a daily or hourly contract out of monthly pay, with the reason", () => {
    const hourly = evaluatePayrollReadiness({ ...person, payBasis: "HOURLY" });
    expect(hourly.isReady).toBe(false);
    expect(hourly.blockingIssues.join(" ")).toMatch(/Paid by the hour/);
    expect(evaluatePayrollReadiness({ ...person, payBasis: "DAILY" }).blockingIssues.join(" ")).toMatch(/Paid by the day/);
  });

  it("leaves monthly salaries as they were", () => {
    expect(evaluatePayrollReadiness({ ...person, baseSalary: 8000, payBasis: "SALARIED" }).isReady).toBe(true);
    expect(evaluatePayrollReadiness({ ...person, baseSalary: 8000 }).isReady).toBe(true);
  });
});
