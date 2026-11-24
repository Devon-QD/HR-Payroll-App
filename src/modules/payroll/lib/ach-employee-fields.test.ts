import { describe, expect, it } from "vitest";

import {
  isOutsideAchSettlement,
  normalizeAchAccountType,
  validateAchEmployeeInstructionFields,
} from "./ach-employee-fields";

describe("ach employee fields", () => {
  it("normalizes Current to Chequing for ACH Payment Type", () => {
    expect(normalizeAchAccountType("Current")).toBe("CHEQUING");
    expect(normalizeAchAccountType("Savings")).toBe("SAVINGS");
    expect(normalizeAchAccountType("OTHER")).toBeNull();
  });

  it("requires holder, institution, account number, and type", () => {
    const ok = validateAchEmployeeInstructionFields({
      bankName: "First Citizens",
      accountNumber: "12345678",
      accountHolderName: "Jane Doe",
      accountType: "SAVINGS",
    });
    expect(ok.ok).toBe(true);

    const missing = validateAchEmployeeInstructionFields({
      bankName: "",
      accountNumber: "12",
      accountHolderName: "",
      accountType: "OTHER",
    });
    expect(missing.ok).toBe(false);
    expect(missing.errors.length).toBeGreaterThanOrEqual(3);
  });

  it("allows manual settlement without routing or account digits", () => {
    const ok = validateAchEmployeeInstructionFields({
      bankName: "Credit Union XYZ",
      accountNumber: "",
      accountHolderName: "",
      accountType: "OTHER",
      settlementMethod: "MANUAL",
    });
    expect(ok.ok).toBe(true);

    const missing = validateAchEmployeeInstructionFields({
      bankName: "",
      accountNumber: "",
      accountHolderName: "",
      accountType: null,
      settlementMethod: "MANUAL",
    });
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]).toMatch(/Institution name/i);
  });

  it("resolves outside-ACH settlement from link, placeholder, or bank name", () => {
    expect(
      isOutsideAchSettlement({ linkedSettlementMethod: "MANUAL" }),
    ).toBe(true);
    expect(isOutsideAchSettlement({ accountNumber: "MANUAL" })).toBe(true);
    expect(
      isOutsideAchSettlement({
        bankName: "PSCU Credit Union Co-operative Society Limited",
        manualBankNames: new Set([
          "pscu credit union co-operative society limited",
        ]),
      }),
    ).toBe(true);
    expect(
      isOutsideAchSettlement({
        linkedSettlementMethod: "ACH",
        bankName: "PSCU Credit Union Co-operative Society Limited",
        manualBankNames: new Set([
          "pscu credit union co-operative society limited",
        ]),
      }),
    ).toBe(false);
  });
});
