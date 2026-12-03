import { describe, expect, it } from "vitest";

import { resolveEmployeeFieldAccess, withFieldTiers } from "@/src/modules/hr/lib/employee-field-access";

const record = {
  firstName: "Ana",
  phone: "555-1234",
  personalEmail: "ana@example.com",
  address: "1 Main St",
  dateOfBirth: "1990-05-01",
  emergencyContactName: "Ben",
  emergencyContactPhone: "555-9999",
  emergencyContactRelationship: "Brother",
};

describe("employee field tiers", () => {
  it("shows personal details to the employee and HR only", () => {
    expect(resolveEmployeeFieldAccess({ isOwnProfile: true, canManagePeople: false, canViewPayroll: false })).toEqual({
      personal: true,
      emergency: true,
      identityReveal: true,
    });
    expect(resolveEmployeeFieldAccess({ isOwnProfile: false, canManagePeople: true, canViewPayroll: false }).personal).toBe(true);
    expect(resolveEmployeeFieldAccess({ isOwnProfile: false, canManagePeople: false, canViewPayroll: true })).toEqual({
      personal: false,
      emergency: false,
      identityReveal: true,
    });
    expect(resolveEmployeeFieldAccess({ isOwnProfile: false, canManagePeople: false, canViewPayroll: false })).toMatchObject({
      personal: false,
      emergency: false,
      identityReveal: false,
    });
  });

  it("lets a direct manager see the emergency contact only", () => {
    const access = resolveEmployeeFieldAccess({ isOwnProfile: false, canManagePeople: false, canViewPayroll: false, isDirectManager: true });
    expect(access).toEqual({ personal: false, emergency: true, identityReveal: false });
    expect(withFieldTiers(record, access)).toEqual({
      ...record,
      personalEmail: null,
      address: null,
      dateOfBirth: null,
    });
  });

  it("blanks the personal tier, keeping directory fields", () => {
    const hidden = withFieldTiers(record, { personal: false, identityReveal: false });
    expect(hidden).toEqual({
      firstName: "Ana",
      phone: "555-1234",
      personalEmail: null,
      address: null,
      dateOfBirth: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      emergencyContactRelationship: null,
    });
    expect(withFieldTiers(record, { personal: true, identityReveal: true })).toBe(record);
  });
});
