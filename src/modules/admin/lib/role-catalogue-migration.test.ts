import { describe, expect, it } from "vitest";

import {
  detectSeparationOfDutiesConflict,
  legacyRoleRetirementImpact,
  LEGACY_ROLE_MAPPING,
  parseAssignmentSelections,
  proposeCatalogueRoles,
} from "@/src/modules/admin/lib/role-catalogue-migration";
import { catalogueRoleCodes, legacyRoleCodes, retiredCatalogueRoleCodes } from "@/prisma/access-catalog";

describe("proposeCatalogueRoles — the 6 current non-employee assignments", () => {
  // Production today (aggregate): SYSTEM_ADMINISTRATOR ×3, HR_ADMINISTRATOR,
  // LEAVE_APPROVER, PAYROLL_OFFICER (each user also holds EMPLOYEE).
  it.each([
    ["HR_ADMINISTRATOR", ["HR_OFFICER", "ASSET_OFFICER"]],
    ["LEAVE_APPROVER", ["SUPERVISOR"]],
    ["PAYROLL_OFFICER", ["PAYROLL_ACCOUNTS_OFFICER"]],
  ])("%s → %j", (legacy, expected) => {
    const proposal = proposeCatalogueRoles(["EMPLOYEE", legacy]);
    expect(proposal.add.map((item) => item.code).sort()).toEqual(
      [...expected].sort(),
    );
    expect(proposal.untouched).toEqual([]);
  });

  it("never proposes Super Administrator or Finance Manager automatically", () => {
    const everyLegacy = proposeCatalogueRoles(Object.keys(LEGACY_ROLE_MAPPING));
    const codes = everyLegacy.add.map((item) => item.code);
    expect(codes).not.toContain("SUPER_ADMINISTRATOR");
    expect(codes).not.toContain("FINANCE_MANAGER");
  });

  it("keeps System Administrator, and never proposes it for a Super Administrator", () => {
    expect(proposeCatalogueRoles(["SYSTEM_ADMINISTRATOR"]).add).toEqual([]);
    expect(proposeCatalogueRoles(["SUPER_ADMINISTRATOR"]).add).toEqual([]);
    expect(proposeCatalogueRoles(["DEPARTMENT_MANAGER"]).add.map((i) => i.code)).toEqual(["SUPERVISOR"]);
  });

  it("leaves other custom roles untouched", () => {
    const proposal = proposeCatalogueRoles(["EMPLOYEE", "ORG_CUSTOM_ROLE"]);
    expect(proposal.add).toEqual([]);
    expect(proposal.untouched).toEqual(["ORG_CUSTOM_ROLE"]);
  });

  it("maps the hand-made System Administrator (custom) to Administrator (owner decision)", () => {
    expect(
      proposeCatalogueRoles(["SYSTEM_ADMINISTRATOR_CUSTOM"]).add.map((i) => i.code),
    ).toEqual(["ADMINISTRATOR"]);
  });

  it("splits the combo role into HR Officer + Payroll / Accounts Officer", () => {
    expect(
      proposeCatalogueRoles(["HR_PAYROLL_ADMINISTRATOR"]).add.map((i) => i.code),
    ).toEqual(["HR_OFFICER", "PAYROLL_ACCOUNTS_OFFICER"]);
  });

  it("merges sources and skips roles already held", () => {
    const proposal = proposeCatalogueRoles([
      "HR_ADMINISTRATOR",
      "HR_LEAVE_OFFICER",
      "ASSET_OFFICER",
    ]);
    expect(proposal.add).toEqual([
      { code: "HR_OFFICER", because: ["HR_ADMINISTRATOR", "HR_LEAVE_OFFICER"] },
    ]);
    expect(proposal.alreadyHeld).toEqual(["ASSET_OFFICER"]);
  });

  it("maps every legacy template, only onto catalogue roles", () => {
    for (const code of [...legacyRoleCodes, ...retiredCatalogueRoleCodes]) {
      expect(LEGACY_ROLE_MAPPING[code], code).toBeDefined();
    }
    for (const mapping of Object.values(LEGACY_ROLE_MAPPING)) {
      for (const code of mapping.replacements) {
        expect([...catalogueRoleCodes, "SYSTEM_ADMINISTRATOR"]).toContain(code);
      }
    }
  });
});

describe("detectSeparationOfDutiesConflict", () => {
  it("warns when one person prepares and approves payroll", () => {
    expect(
      detectSeparationOfDutiesConflict(["PAYROLL_ACCOUNTS_OFFICER", "FINANCE_MANAGER"]),
    ).toMatchObject({
      preparerRoles: ["PAYROLL_ACCOUNTS_OFFICER"],
      approverRoles: ["FINANCE_MANAGER"],
    });
    expect(
      detectSeparationOfDutiesConflict(["PAYROLL_OFFICER", "FINANCE_MANAGER"]),
    ).not.toBeNull();
  });

  it("is quiet for either role alone", () => {
    expect(detectSeparationOfDutiesConflict(["PAYROLL_ACCOUNTS_OFFICER"])).toBeNull();
    expect(detectSeparationOfDutiesConflict(["FINANCE_MANAGER", "AUDITOR"])).toBeNull();
  });
});

describe("legacyRoleRetirementImpact", () => {
  const a = (userId: string, roleCode: string, source = "MANUAL") => ({
    userId,
    userIsActive: true,
    roleCode,
    source,
  });

  it("blocks while a user depends on the legacy role alone", () => {
    const impact = legacyRoleRetirementImpact({
      legacyCode: "PAYROLL_OFFICER",
      assignments: [a("u1", "PAYROLL_OFFICER"), a("u2", "PAYROLL_OFFICER"), a("u2", "PAYROLL_ACCOUNTS_OFFICER")],
      linkedPositionCount: 0,
    });
    expect(impact.holders).toEqual(["u1", "u2"]);
    expect(impact.dependentUsers).toEqual(["u1"]);
    expect(impact.canRetire).toBe(false);
  });

  it("allows retiring once every holder has a replacement", () => {
    const impact = legacyRoleRetirementImpact({
      legacyCode: "HR_ADMINISTRATOR",
      assignments: [a("u1", "HR_ADMINISTRATOR"), a("u1", "HR_OFFICER")],
      linkedPositionCount: 0,
    });
    expect(impact.canRetire).toBe(true);
    expect(impact.blockers).toEqual([]);
  });

  it("blocks a role with no replacement while anyone holds it", () => {
    const impact = (assignments: ReturnType<typeof a>[]) =>
      legacyRoleRetirementImpact({ legacyCode: "INTAKE_CLERK", assignments, linkedPositionCount: 0 }).canRetire;
    expect(impact([a("u1", "INTAKE_CLERK"), a("u1", "HR_OFFICER")])).toBe(false);
    expect(impact([])).toBe(true);
  });

  it("ignores inactive users", () => {
    const impact = legacyRoleRetirementImpact({
      legacyCode: "HR_CLERK",
      assignments: [{ ...a("gone", "HR_CLERK"), userIsActive: false }],
      linkedPositionCount: 0,
    });
    expect(impact.canRetire).toBe(true);
  });

  it("blocks position links, position auto-grants and SYSTEM_ADMINISTRATOR", () => {
    expect(
      legacyRoleRetirementImpact({
        legacyCode: "PAYROLL_CLERK",
        assignments: [],
        linkedPositionCount: 2,
      }).canRetire,
    ).toBe(false);
    expect(
      legacyRoleRetirementImpact({
        legacyCode: "LEAVE_APPROVER",
        assignments: [],
        linkedPositionCount: 0,
        autoGrantedByPositionSync: true,
      }).canRetire,
    ).toBe(false);
    expect(
      legacyRoleRetirementImpact({
        legacyCode: "SYSTEM_ADMINISTRATOR",
        assignments: [],
        linkedPositionCount: 0,
      }).canRetire,
    ).toBe(false);
  });

  it("refuses non-legacy roles", () => {
    expect(
      legacyRoleRetirementImpact({
        legacyCode: "ORG_CUSTOM_ROLE",
        assignments: [],
        linkedPositionCount: 0,
      }).canRetire,
    ).toBe(false);
  });

  it("lets the unused System Administrator (custom) be retired", () => {
    expect(
      legacyRoleRetirementImpact({
        legacyCode: "SYSTEM_ADMINISTRATOR_CUSTOM",
        assignments: [],
        linkedPositionCount: 0,
      }).canRetire,
    ).toBe(true);
  });
});

describe("parseAssignmentSelections", () => {
  it("keeps only well-formed catalogue selections, deduplicated", () => {
    expect(
      parseAssignmentSelections([
        "u1::HR_OFFICER",
        "u1::HR_OFFICER",
        "u1::SYSTEM_ADMINISTRATOR",
        "u2::SYSTEM_ADMINISTRATOR_CUSTOM",
        "bad",
        "u3::AUDITOR::x",
        "u3::AUDITOR",
      ]),
    ).toEqual([
      { userId: "u1", roleCode: "HR_OFFICER" },
      { userId: "u3", roleCode: "AUDITOR" },
    ]);
  });
});
