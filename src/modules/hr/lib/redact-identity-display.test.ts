import { describe, expect, it } from "vitest";

import {
  canRevealEmployeeIdentity,
  isRevealableIdentityField,
  maskIdentityForDisplay,
} from "./redact-identity";

describe("maskIdentityForDisplay", () => {
  it("shows only the last four", () => {
    expect(maskIdentityForDisplay("12345849")).toBe("•••• 5849");
  });
  it("never shows a short value in full", () => {
    expect(maskIdentityForDisplay("1234")).toBe("••••");
  });
  it("is null when empty", () => {
    expect(maskIdentityForDisplay("  ")).toBeNull();
    expect(maskIdentityForDisplay(null)).toBeNull();
  });
});

describe("canRevealEmployeeIdentity", () => {
  const none = { isOwnProfile: false, canViewOwnProfile: false, canManagePeople: false, canViewPayroll: false };
  it("lets the employee, HR and payroll reveal", () => {
    expect(canRevealEmployeeIdentity({ ...none, isOwnProfile: true, canViewOwnProfile: true })).toBe(true);
    expect(canRevealEmployeeIdentity({ ...none, canManagePeople: true })).toBe(true);
    expect(canRevealEmployeeIdentity({ ...none, canViewPayroll: true })).toBe(true);
  });

  it("keeps directory-only viewers and other employees to the masked value", () => {
    expect(canRevealEmployeeIdentity(none)).toBe(false);
    expect(canRevealEmployeeIdentity({ ...none, canViewOwnProfile: true })).toBe(false);
    expect(canRevealEmployeeIdentity({ ...none, isOwnProfile: true })).toBe(false);
  });
});

describe("isRevealableIdentityField", () => {
  it("accepts only the three identity fields", () => {
    expect(isRevealableIdentityField("nisNumber")).toBe(true);
    expect(isRevealableIdentityField("birNumber")).toBe(true);
    expect(isRevealableIdentityField("idNumber")).toBe(true);
    expect(isRevealableIdentityField("baseSalary")).toBe(false);
    expect(isRevealableIdentityField(42)).toBe(false);
  });
});
