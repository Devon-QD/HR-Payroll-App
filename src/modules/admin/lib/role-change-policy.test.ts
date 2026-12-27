import { describe, expect, it } from "vitest";

import {
  roleChangeDeniedReason,
  roleEditDeniedReason,
  superAdministratorChangeDeniedReason,
} from "@/src/modules/admin/lib/role-change-policy";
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

describe("Super Administrator assignment (role catalogue §2.4)", () => {
  const systemAdmin = actor({
    isSystemAdmin: true,
    roleCodes: ["SYSTEM_ADMINISTRATOR"],
  });
  const superAdmin = actor({
    isSystemAdmin: true,
    roleCodes: ["SUPER_ADMINISTRATOR"],
  });
  const administrator = actor({
    roleCodes: ["ADMINISTRATOR"],
    permissions: ["identity.role.manage", "identity.user.update"],
  });
  const grant = (a: UserCapabilities, count?: number, target = "other") =>
    roleChangeDeniedReason({
      actor: a,
      targetUserId: target,
      roleCode: "SUPER_ADMINISTRATOR",
      rolePermissionCodes: [],
      activeSuperAdministratorCount: count,
    });

  it("lets a system administrator bootstrap the first one only", () => {
    expect(grant(systemAdmin, 0)).toBeNull();
    expect(grant(systemAdmin, 1)).toMatch(/super administrator/i);
  });

  it("lets a system administrator take away the retired role, and nobody else", () => {
    const takeAway = (a: UserCapabilities, roleIsRetired: boolean) =>
      roleChangeDeniedReason({
        actor: a,
        targetUserId: "actor",
        roleCode: "SUPER_ADMINISTRATOR",
        rolePermissionCodes: [],
        activeSuperAdministratorCount: Number.POSITIVE_INFINITY,
        roleIsRetired,
      });
    expect(takeAway(systemAdmin, true)).toBeNull();
    expect(takeAway(systemAdmin, false)).toMatch(/super administrator/i);
    expect(takeAway(administrator, true)).toMatch(/super administrator/i);
  });

  it("fails closed when the active count is unknown", () => {
    expect(grant(systemAdmin, undefined)).toMatch(/super administrator/i);
  });

  it("lets a super administrator assign another, but not change their own", () => {
    expect(grant(superAdmin, 1)).toBeNull();
    expect(grant(superAdmin, 1, "actor")).toMatch(/own/);
  });

  it("refuses administrators and anyone whose MFA withholds privileges", () => {
    expect(grant(administrator, 0)).toMatch(/super administrator/i);
    expect(
      superAdministratorChangeDeniedReason({
        // isSystemAdmin is false while MFA withholds privileged access.
        actor: actor({ isSystemAdmin: false, roleCodes: ["SYSTEM_ADMINISTRATOR"] }),
        targetUserId: "other",
        activeSuperAdministratorCount: 0,
      }),
    ).toMatch(/super administrator/i);
  });

  it("administrators manage others' roles but not their own or System Administrator", () => {
    const base = { rolePermissionCodes: ["payroll.manage"] };
    expect(
      roleChangeDeniedReason({ ...base, actor: administrator, targetUserId: "other", roleCode: "FINANCE_MANAGER" }),
    ).toBeNull();
    expect(
      roleChangeDeniedReason({ ...base, actor: administrator, targetUserId: "actor", roleCode: "FINANCE_MANAGER" }),
    ).toMatch(/own roles/);
    expect(
      roleChangeDeniedReason({ ...base, actor: administrator, targetUserId: "other", roleCode: "SYSTEM_ADMINISTRATOR" }),
    ).toMatch(/System Administrator/);
  });
});

describe("roleEditDeniedReason", () => {
  const edit = (who: UserCapabilities, roleCode: string | null, current: string[], next: string[]) =>
    roleEditDeniedReason({ actor: who, roleCode, currentPermissionCodes: current, nextPermissionCodes: next });

  it("refuses changes to a role the person holds, administrators included", () => {
    expect(edit(actor({ roleCodes: ["DESK_LEAD"] }), "DESK_LEAD", [], [])).toMatch(/You hold this role/);
    expect(edit(actor({ roleCodes: ["ADMINISTRATOR", "DESK_LEAD"] }), "DESK_LEAD", [], ["payroll.manage"])).toMatch(/You hold this role/);
  });
  it("lets an administrator set up roles for other people", () => {
    expect(edit(actor({ roleCodes: ["ADMINISTRATOR"] }), null, [], ["payroll.manage"])).toBeNull();
  });
  it("stops anyone else adding what they don't hold, but leaves what is already there", () => {
    expect(edit(actor(), "CLERK", [], ["payroll.manage"])).toMatch(/payroll\.manage/);
    expect(edit(actor(), "CLERK", ["payroll.manage"], ["payroll.manage", "people.manage"])).toBeNull();
    expect(edit(actor(), "CLERK", ["payroll.manage"], [])).toBeNull();
  });
  it("leaves system administrators alone", () => {
    expect(edit(actor({ isSystemAdmin: true, roleCodes: ["X"] }), "X", [], ["payroll.manage"])).toBeNull();
  });
});
