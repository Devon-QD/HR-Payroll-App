import { describe, expect, it } from "vitest";

import { isPaidOutsideBank, paidOutsideBankBlocker, paymentMethodCode } from "@/src/modules/payroll/lib/payment-method";

describe("payment method", () => {
  it("reads the setting and the words on the payslip the same way", () => {
    expect(["CASH", "Cash", "CHEQUE", "Cheque", "BANK_TRANSFER", "Bank Transfer", "", null].map(paymentMethodCode)).toEqual(["CASH", "CASH", "CHEQUE", "CHEQUE", "BANK_TRANSFER", "BANK_TRANSFER", "BANK_TRANSFER", "BANK_TRANSFER"]);
    expect([isPaidOutsideBank("Cheque"), isPaidOutsideBank("Bank Transfer")]).toEqual([true, false]);
  });

  it("names who should not be in a bank file, once each", () => {
    const ana = { employeeName: "Ana One", paymentMethod: "Bank Transfer" };
    const ben = { employeeName: "Ben Two", paymentMethod: "Cheque" };
    expect(paidOutsideBankBlocker([ana])).toBeNull();
    expect(paidOutsideBankBlocker([ana, ben, ben])).toMatch(/^Ben Two is paid in cash or by cheque, but is in this bank file\./);
  });
});
