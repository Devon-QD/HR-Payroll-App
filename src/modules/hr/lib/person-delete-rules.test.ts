import { describe, expect, it } from "vitest";

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import {
  decidePersonDelete,
  parsePersonDeleteReason,
  PERSON_DELETE_MESSAGES,
  type PersonDeleteFacts,
} from "@/src/modules/hr/lib/person-delete-rules";

const allowed: PersonDeleteFacts = {
  deletionAllowed: true,
  canManagePeople: true,
  alreadyDeleted: false,
  postedPayslipCount: 0,
  openPayRunCount: 0,
  isSelf: false,
  isProtectedAdministrator: false,
};

describe("decidePersonDelete", () => {
  it("allows HR to delete someone with no pay history while deleting is on", () => {
    expect(decidePersonDelete(allowed)).toEqual({ ok: true });
  });

  it("refuses anyone who has been on a posted pay run", () => {
    const decision = decidePersonDelete({ ...allowed, postedPayslipCount: 1 });
    expect(decision).toMatchObject({ ok: false, reason: "posted-pay" });
  });

  it("refuses while they are on a pay run that isn't posted yet", () => {
    expect(decidePersonDelete({ ...allowed, openPayRunCount: 2 })).toMatchObject({ ok: false, reason: "open-pay-run" });
  });

  it("refuses when Settings → Security switches is off, with the usual message", () => {
    const decision = decidePersonDelete({ ...allowed, deletionAllowed: false });
    expect(decision).toEqual({ ok: false, reason: "deletion-off", message: RECORD_DELETION_OFF_MESSAGE });
  });

  it("refuses without people.manage, before anything else", () => {
    expect(
      decidePersonDelete({ ...allowed, canManagePeople: false, deletionAllowed: false, postedPayslipCount: 3 }),
    ).toMatchObject({ ok: false, reason: "no-permission" });
  });

  it("refuses your own record and the main administrator's", () => {
    expect(decidePersonDelete({ ...allowed, isSelf: true })).toMatchObject({ reason: "self" });
    expect(decidePersonDelete({ ...allowed, isProtectedAdministrator: true })).toMatchObject({
      reason: "protected-administrator",
    });
  });

  it("refuses a person already deleted", () => {
    expect(decidePersonDelete({ ...allowed, alreadyDeleted: true })).toMatchObject({ reason: "already-deleted" });
  });

  it("puts posted pay before an open pay run (the stronger reason)", () => {
    expect(decidePersonDelete({ ...allowed, postedPayslipCount: 1, openPayRunCount: 1 })).toMatchObject({
      reason: "posted-pay",
    });
  });

  it("has a message for every refusal", () => {
    for (const message of Object.values(PERSON_DELETE_MESSAGES)) expect(message.length).toBeGreaterThan(10);
  });
});

describe("parsePersonDeleteReason", () => {
  it("requires a reason of at least 3 characters", () => {
    expect(parsePersonDeleteReason(null)).toBeNull();
    expect(parsePersonDeleteReason("")).toBeNull();
    expect(parsePersonDeleteReason("  ab  ")).toBeNull();
    expect(parsePersonDeleteReason("  Added twice  ")).toBe("Added twice");
  });

  it("caps very long reasons", () => {
    expect(parsePersonDeleteReason("x".repeat(900))).toHaveLength(500);
  });
});
