import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

const state: { setting: { value: unknown; status: string } | null } = {
  setting: null,
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    domainSetting: { findUnique: vi.fn(async () => state.setting) },
  },
}));

const { canChangeProfilePhoto, canViewProfilePhoto } = await import(
  "./profile-photo"
);
const { profilePhotoUrl } = await import(
  "@/src/modules/hr/lib/profile-photo-shared"
);

function caps(employeeId: string | null, permissions: string[]): UserCapabilities {
  return {
    employeeId,
    can: (permission: string) => permissions.includes(permission),
  } as unknown as UserCapabilities;
}

describe("profile photo rules", () => {
  beforeEach(() => {
    state.setting = null;
  });

  it("lets HR with people.manage change anyone's photo except board members", async () => {
    const hr = caps("hr-1", ["people.manage"]);
    expect(
      await canChangeProfilePhoto({ capabilities: hr, employeeId: "e-1", organizationId: "o" }),
    ).toBe(true);
    expect(
      await canChangeProfilePhoto({
        capabilities: hr,
        employeeId: "board-1",
        organizationId: "o",
        isBoardMember: true,
      }),
    ).toBe(false);
  });

  it("keeps self-service photo changes off unless the setting is true", async () => {
    const self = caps("e-1", ["people.profile.view_own"]);
    const input = { capabilities: self, employeeId: "e-1", organizationId: "o" };
    expect(await canChangeProfilePhoto(input)).toBe(false);

    state.setting = { value: false, status: "ACTIVE" };
    expect(await canChangeProfilePhoto(input)).toBe(false);

    state.setting = { value: true, status: "INACTIVE" };
    expect(await canChangeProfilePhoto(input)).toBe(false);

    state.setting = { value: true, status: "ACTIVE" };
    expect(await canChangeProfilePhoto(input)).toBe(true);
  });

  it("never lets an employee change someone else's photo", async () => {
    state.setting = { value: true, status: "ACTIVE" };
    const other = caps("e-2", ["people.profile.view_own"]);
    expect(
      await canChangeProfilePhoto({ capabilities: other, employeeId: "e-1", organizationId: "o" }),
    ).toBe(false);
  });

  it("shows photos to the person and to People viewers only", () => {
    expect(canViewProfilePhoto(caps("e-1", []), "e-1")).toBe(true);
    expect(canViewProfilePhoto(caps("e-2", ["people.directory.view"]), "e-1")).toBe(true);
    expect(canViewProfilePhoto(caps("e-2", ["payroll.manage"]), "e-1")).toBe(false);
  });

  it("builds a versioned photo URL", () => {
    expect(profilePhotoUrl("e 1", "f1")).toBe("/people/employees/e%201/photo?v=f1");
  });
});
