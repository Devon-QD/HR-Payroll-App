import { describe, expect, it } from "vitest";

import {
  approvalWaitBlocker,
  buildPersonalChanges,
  decisionBlocker,
  maskForDisplay,
  validateBankAccountNumber,
  validateContactDetails,
} from "@/src/modules/hr/lib/employee-change-request";

const current = {
  firstName: "Ana",
  middleName: null,
  lastName: "Ramdass",
  preferredName: null,
  dateOfBirth: "1990-05-01",
  personalEmail: "ana@example.com",
  address: "1 Main St",
  nisNumber: "123456789",
  birNumber: null,
  idType: null,
  idNumber: null,
};

describe("validateContactDetails", () => {
  it("accepts phone numbers and blanks", () => {
    const result = validateContactDetails({ phone: " +1 (868) 555-1234 ", emergencyContactName: "", emergencyContactPhone: null });
    expect(result).toEqual({
      ok: true,
      values: { phone: "+1 (868) 555-1234", emergencyContactName: null, emergencyContactRelationship: null, emergencyContactPhone: null },
    });
  });

  it("rejects a phone with letters", () => {
    expect(validateContactDetails({ phone: "call me" }).ok).toBe(false);
  });
});

describe("buildPersonalChanges", () => {
  it("keeps only fields that change", () => {
    const result = buildPersonalChanges(current, { ...current, lastName: "Ramdass-Ali", address: "1 Main St " }, "2026-12-03");
    expect(result).toEqual({ ok: true, changes: { lastName: { from: "Ramdass", to: "Ramdass-Ali" } } });
  });

  it("says when nothing changed", () => {
    expect(buildPersonalChanges(current, { ...current }, "2026-12-03")).toEqual({ ok: false, message: "Nothing has changed." });
  });

  it("refuses a blank sign-in email, a future birth date and an ID number without a type", () => {
    const result = buildPersonalChanges(
      current,
      { personalEmail: "", dateOfBirth: "2030-01-01", idNumber: "ABC123" },
      "2026-12-03",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(["dateOfBirth", "idType", "personalEmail"]);
    }
  });
});

describe("masks and bank numbers", () => {
  it("masks identity numbers only", () => {
    expect(maskForDisplay("nisNumber", "123456789")).toBe("••••••789");
    expect(maskForDisplay("address", "1 Main St")).toBe("1 Main St");
  });

  it("checks the account number twice", () => {
    expect(validateBankAccountNumber("1234 5678", "12345678")).toEqual({ ok: true, value: "12345678" });
    expect(validateBankAccountNumber("12345678", "12345679").ok).toBe(false);
    expect(validateBankAccountNumber("12a", "12a").ok).toBe(false);
  });
});

describe("who decides, and when", () => {
  const request = {
    kind: "BANK" as const,
    status: "PENDING",
    employeeId: "emp-1",
    requestedByUserId: "user-1",
    availableFrom: new Date("2026-12-08T04:00:00Z"),
  };
  const payroll = { userId: "user-2", employeeId: "emp-2", canDecidePersonal: false, canDecideBank: true };

  it("lets payroll decide a bank change about someone else", () => {
    expect(decisionBlocker(request, payroll, new Date())).toBeNull();
  });

  it("never lets someone decide their own record", () => {
    expect(decisionBlocker(request, { ...payroll, employeeId: "emp-1" }, new Date())).toMatch(/own record/);
    expect(decisionBlocker(request, { ...payroll, userId: "user-1" }, new Date())).toMatch(/own record/);
  });

  it("keeps HR and payroll to their own kind", () => {
    expect(decisionBlocker(request, { ...payroll, canDecideBank: false, canDecidePersonal: true }, new Date())).toMatch(/payroll/);
    expect(decisionBlocker({ ...request, kind: "PERSONAL" }, payroll, new Date())).toMatch(/HR/);
  });

  it("holds bank approval until the wait is over", () => {
    expect(approvalWaitBlocker(request, new Date("2026-12-07T12:00:00Z"))).toMatch(/3 working days/);
    expect(approvalWaitBlocker(request, new Date("2026-12-08T04:00:00Z"))).toBeNull();
    expect(approvalWaitBlocker({ ...request, kind: "PERSONAL" }, new Date("2026-12-01"))).toBeNull();
  });
});
