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
  it("matches who could read the value before masking", () => {
    expect(
      canRevealEmployeeIdentity({ isOwnProfile: true, canViewOwnProfile: true, canViewPeople: false }),
    ).toBe(true);
    expect(
      canRevealEmployeeIdentity({ isOwnProfile: false, canViewOwnProfile: true, canViewPeople: false }),
    ).toBe(false);
    expect(
      canRevealEmployeeIdentity({ isOwnProfile: true, canViewOwnProfile: false, canViewPeople: false }),
    ).toBe(false);
    expect(
      canRevealEmployeeIdentity({ isOwnProfile: false, canViewOwnProfile: false, canViewPeople: true }),
    ).toBe(true);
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
