import { describe, expect, it } from "vitest";

import {
  checkProfileLeave,
  leaveChoiceFrom,
  leaveNameOn,
  leaveRequestTypeName,
  leaveTermsOn,
  planAssignment,
  profileImpact,
  profileVersionState,
  termChangeDays,
  type ProfileAssignmentInUse,
  type ProfileLeaveRow,
  type ProfilePersonLeave,
} from "./employment-profile";

const row = (leaveTypeId: string, values: Partial<ProfileLeaveRow> = {}): ProfileLeaveRow => ({ leaveTypeId, isOffered: true, displayName: null, helpText: null, sortOrder: 0, ...values });

const officer = (values: Partial<ProfileAssignmentInUse> = {}): ProfileAssignmentInUse => ({
  profileId: "officers",
  profileName: "Officers",
  startsOn: "2027-01-01",
  endsOn: null,
  versions: [
    { id: "v1", version: 1, effectiveFrom: "2027-01-01", leave: [row("vac", { displayName: "Annual leave" }), row("sick"), row("personal", { isOffered: false })] },
    { id: "v2", version: 2, effectiveFrom: "2027-06-01", leave: [row("vac", { displayName: "Vacation leave" }), row("personal", { displayName: "Casual leave" })] },
  ],
  ...values,
});

describe("terms on a day", () => {
  it("nobody without a profile is changed", () => {
    expect(leaveTermsOn([], "2027-03-01")).toBeNull();
    expect(leaveChoiceFrom([], "anything", "2027-03-01")).toEqual({ name: null, helpText: null, sortOrder: 0 });
    expect(leaveNameOn([], { id: "vac", name: "Vacation" }, "2027-03-01")).toBe("Vacation");
  });

  it("uses the version in force on the day, first and last days included", () => {
    const one = [officer({ endsOn: "2027-08-31" })];
    expect(leaveTermsOn(one, "2026-12-31")).toBeNull();
    expect(leaveTermsOn(one, "2027-01-01")?.versionId).toBe("v1");
    expect(leaveTermsOn(one, "2027-05-31")?.versionId).toBe("v1");
    expect(leaveTermsOn(one, "2027-06-01")?.versionId).toBe("v2");
    expect(leaveTermsOn(one, "2027-08-31")?.versionId).toBe("v2");
    expect(leaveTermsOn(one, "2027-09-01")).toBeNull();
  });

  it("offers only ticked leave; a type with no row is not offered", () => {
    const terms = leaveTermsOn([officer()], "2027-02-01")!;
    expect([...terms.offered.keys()]).toEqual(["vac", "sick"]);
    expect(terms.offered.has("jury")).toBe(false);
  });

  it("the same leave type has a different name under each profile", () => {
    const daily = officer({ profileId: "daily", versions: [{ id: "d1", version: 1, effectiveFrom: "2027-01-01", leave: [row("vac", { displayName: "Vacation with pay" })] }] });
    const vacation = { id: "vac", name: "Vacation" };
    expect(leaveNameOn([officer()], vacation, "2027-02-01")).toBe("Annual leave");
    expect(leaveNameOn([daily], vacation, "2027-02-01")).toBe("Vacation with pay");
  });
});

describe("what the request form lists", () => {
  it("keeps leave offered later so it can be booked ahead, and drops the rest", () => {
    expect(termChangeDays([officer()], "2027-02-01")).toEqual(["2027-02-01", "2027-06-01"]);
    expect(leaveChoiceFrom([officer()], "personal", "2027-02-01")?.name).toBe("Casual leave");
    expect(leaveChoiceFrom([officer()], "vac", "2027-02-01")?.name).toBe("Annual leave");
    expect(leaveChoiceFrom([officer()], "sick", "2027-07-01")).toBeNull();
    expect(leaveChoiceFrom([officer()], "jury", "2027-02-01")).toBeNull();
  });

  it("lists everything again when the profile has a last day", () => {
    expect(leaveChoiceFrom([officer({ endsOn: "2027-03-31" })], "jury", "2027-02-01")).not.toBeNull();
  });
});

describe("the name on a request", () => {
  it("keeps the name it was asked for under, whatever the type is called now", () => {
    expect(leaveRequestTypeName({ leaveTypeLabel: "Annual leave", leaveType: { name: "Vacation" } })).toBe("Annual leave");
    expect(leaveRequestTypeName({ leaveTypeLabel: null, leaveType: { name: "Vacation" } })).toBe("Vacation");
  });
});

describe("checks before activating", () => {
  const types = [
    { id: "vac", name: "Vacation", isActive: true },
    { id: "sick", name: "Sick leave", isActive: true },
    { id: "old", name: "Old leave", isActive: false },
  ];
  it("passes a plain set", () => {
    expect(checkProfileLeave([row("vac"), row("sick")], types)).toEqual([]);
  });
  it("refuses nothing offered, a switched-off type, a missing type and two leaves with one name", () => {
    expect(checkProfileLeave([row("vac", { isOffered: false })], types)[0]).toMatch(/at least one/);
    expect(checkProfileLeave([row("old")], types)[0]).toMatch(/switched off/);
    expect(checkProfileLeave([row("gone")], types)[0]).toMatch(/no longer exists/);
    expect(checkProfileLeave([row("vac", { displayName: "sick LEAVE" }), row("sick")], types)[0]).toMatch(/both be called/);
  });
});

describe("who a change touches", () => {
  it("names people with days or requests in leave left out, and nobody else", () => {
    const people: ProfilePersonLeave[] = [
      { employeeId: "a", name: "Ana", daysLeft: { vac: 5, personal: 2 }, openRequests: {} },
      { employeeId: "b", name: "Ben", daysLeft: { vac: 5, personal: 0 }, openRequests: {} },
      { employeeId: "c", name: "Cy", daysLeft: {}, openRequests: { personal: 1 } },
    ];
    expect(profileImpact(people, new Set(["vac"]))).toEqual([
      { employeeId: "a", name: "Ana", lost: [{ leaveTypeId: "personal", daysLeft: 2, openRequests: 0 }] },
      { employeeId: "c", name: "Cy", lost: [{ leaveTypeId: "personal", daysLeft: 0, openRequests: 1 }] },
    ]);
  });
});

describe("giving someone a profile", () => {
  it("closes the current one the day before", () => {
    expect(planAssignment([{ id: "x", startsOn: "2027-01-01", endsOn: null }], "2027-03-01")).toEqual({ ok: true, close: { id: "x", endsOn: "2027-02-28" } });
  });
  it("leaves one already over alone", () => {
    expect(planAssignment([{ id: "x", startsOn: "2027-01-01", endsOn: "2027-02-28" }], "2027-03-01")).toEqual({ ok: true, close: null });
  });
  it("refuses while one starts on or after the day", () => {
    expect(planAssignment([{ id: "x", startsOn: "2027-04-01", endsOn: null }], "2027-03-01")).toEqual({ ok: false, reason: "later", startsOn: "2027-04-01" });
    expect(planAssignment([{ id: "x", startsOn: "2027-03-01", endsOn: null }], "2027-03-01").ok).toBe(false);
  });
});

it("says where each version stands", () => {
  const versions = [
    { id: "1", status: "ACTIVATED" as const, effectiveFrom: "2027-01-01" },
    { id: "2", status: "ACTIVATED" as const, effectiveFrom: "2027-02-01" },
    { id: "3", status: "ACTIVATED" as const, effectiveFrom: "2027-09-01" },
    { id: "4", status: "DRAFT" as const, effectiveFrom: null },
  ];
  expect(versions.map((version) => profileVersionState(version, versions, "2027-03-01"))).toEqual(["SUPERSEDED", "IN_FORCE", "SCHEDULED", "DRAFT"]);
});
