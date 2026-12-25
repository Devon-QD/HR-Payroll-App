import { describe, expect, it } from "vitest";

import { bankFileKindLabel, describeBankChecks } from "@/src/modules/payroll/lib/bank-check-results";

const money = (value: number) => `TTD ${value.toFixed(2)}`;

describe("bank payment check results", () => {
  it("reads the checks made when a batch is prepared, leaving out zeros", () => {
    const result = describeBankChecks(
      { issues: [], difference: 0, achBatchTotal: 7230.54, employeeCount: 1, payrollNetTotal: 7230.54, missingBankingCount: 2, readyForApproval: true },
      money,
    );
    expect(result?.figures).toEqual([
      { label: "People", value: "1" },
      { label: "Net pay on the pay run", value: "TTD 7230.54" },
      { label: "Total of these payments", value: "TTD 7230.54" },
      { label: "Bank details missing", value: "2" },
    ]);
    expect(result?.problems).toEqual([]);
  });

  it("reads the salary file's checks and never shows an account number", () => {
    const result = describeBankChecks(
      {
        employeeCount: 1,
        validCount: 1,
        totalAmount: 100,
        blockingErrors: [{ message: "No bank for Jo Bell.", severity: "error" }],
        advisoryNotes: ["Check one line."],
        rows: [{ accountNumber: "123456789", issues: [{ message: "Code not confirmed.", recommendedCorrection: "Ask the bank.", severity: "warning" }] }],
      },
      money,
    );
    expect(result?.problems).toEqual(["No bank for Jo Bell."]);
    expect(result?.notes).toEqual(["Code not confirmed. Ask the bank.", "Check one line."]);
    expect(JSON.stringify(result)).not.toContain("123456789");
  });

  it("gives nothing for anything it can't read, and names every kind", () => {
    expect(describeBankChecks(null, money)).toBeNull();
    expect(describeBankChecks({}, money)).toBeNull();
    expect(bankFileKindLabel("GENERIC_CSV")).toBe("Spreadsheet file (CSV)");
    expect(bankFileKindLabel("SOMETHING_NEW")).toBe("Other");
  });
});
