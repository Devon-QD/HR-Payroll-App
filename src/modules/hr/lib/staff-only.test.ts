import { describe, expect, it } from "vitest";

import { isBoardLinkedUser } from "@/src/modules/auth/lib/board-no-access";
import { isHrManagedWorkforce } from "@/src/modules/hr/lib/hr-managed-workforce";

import {
  BOARD_NO_ACCESS_MESSAGE,
  boardMemberRecordHref,
  boardOnlyEmployeeWhere,
  isBoardMember,
  isStaffMember,
  staffOnlyEmployeeWhere,
  staffOnlyUserWhere,
} from "./staff-only";

describe("staff-only rule", () => {
  it("excludes Board members by default", () => {
    expect(staffOnlyEmployeeWhere()).toEqual({
      workforceCategory: { notIn: ["BOARD"] },
    });
  });

  it("returns an empty fragment when HR includes Board members", () => {
    expect(staffOnlyEmployeeWhere({ includeBoard: true })).toEqual({});
  });

  it("keeps unlinked users and staff-linked users", () => {
    expect(staffOnlyUserWhere()).toEqual({
      OR: [
        { employeeId: null },
        { employee: { workforceCategory: { notIn: ["BOARD"] } } },
      ],
    });
  });

  it("selects Board members only for Payroll → Board members", () => {
    expect(boardOnlyEmployeeWhere()).toEqual({ workforceCategory: "BOARD" });
    expect(boardMemberRecordHref("abc")).toBe("/payroll/board/abc");
  });

  it("classifies categories", () => {
    expect(isBoardMember("BOARD")).toBe(true);
    expect(isBoardMember("EMPLOYEE")).toBe(false);
    expect(isBoardMember(null)).toBe(false);
    expect(isStaffMember("BOARD")).toBe(false);
    expect(isStaffMember("CONTRACTOR")).toBe(true);
    expect(isStaffMember(undefined)).toBe(true);
    // The older alias follows the same rule.
    expect(isHrManagedWorkforce("BOARD")).toBe(false);
  });
});

describe("Board sign-in block", () => {
  it("flags users linked to a Board employee only", () => {
    expect(isBoardLinkedUser({ employee: { workforceCategory: "BOARD" } })).toBe(true);
    expect(isBoardLinkedUser({ employee: { workforceCategory: "EMPLOYEE" } })).toBe(false);
    expect(isBoardLinkedUser({ employee: null })).toBe(false);
    expect(isBoardLinkedUser({})).toBe(false);
  });

  it("tells the user plainly that the account has no access", () => {
    expect(BOARD_NO_ACCESS_MESSAGE).toMatch(/^This account has no access\./);
  });
});
