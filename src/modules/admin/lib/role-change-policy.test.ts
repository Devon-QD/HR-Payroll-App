import { describe, expect, it } from "vitest";

import { roleChangeDeniedReason } from "@/src/modules/admin/lib/role-change-policy";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

function actor(overrides: Partial<UserCapabilities> = {}): UserCapabilities {
  const permissions = overrides.permissions ?? ["identity.user.update", "people.manage"];
  return {
    userId: "actor",
    employeeId: null,
    permissions,
    roleCodes: [],
    isSystemAdmin: false,
    isHrAdmin: false,
    isEmployeeOnly: false,
    mfa: null,
    can: (p) => permissions.includes(p),
    canAny: (...ps) => ps.some((p) => permissions.includes(p)),
    ...overrides,
  };
}

describe("roleChangeDeniedReason", () => {
  it("lets system administrators do anything", () => {
    expect(
      roleChangeDeniedReason({
        actor: actor({ isSystemAdmin: true }),
        targetUserId: "actor",
        roleCode: "SYSTEM_ADMINISTRATOR",
        rolePermissionCodes: ["x"],
      }),
    ).toBeNull();
  });

  it("blocks self role changes", () => {
    expect(
      roleChangeDeniedReason({
        actor: actor(),
        targetUserId: "actor",
        roleCode: "EMPLOYEE",
        rolePermissionCodes: [],
      }),
    ).toMatch(/own roles/);
  });

  it("blocks granting System Administrator", () => {
    expect(
      roleChangeDeniedReason({
        actor: actor(),
        targetUserId: "other",
        roleCode: "SYSTEM_ADMINISTRATOR",
        rolePermissionCodes: [],
      }),
    ).toMatch(/System Administrator/);
  });

  it("blocks roles with permissions the actor lacks", () => {
    expect(
      roleChangeDeniedReason({
        actor: actor(),
        targetUserId: "other",
        roleCode: "PAYROLL_OFFICER",
        rolePermissionCodes: ["payroll.manage"],
      }),
    ).toMatch(/payroll.manage/);
  });

  it("allows roles within the actor's permissions", () => {
    expect(
      roleChangeDeniedReason({
        actor: actor(),
        targetUserId: "other",
        roleCode: "HR_CLERK",
        rolePermissionCodes: ["people.manage"],
      }),
    ).toBeNull();
  });
});
