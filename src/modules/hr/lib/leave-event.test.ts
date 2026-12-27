import { describe, expect, it } from "vitest";

import { checkLeaveEventAnswer, checkLeaveEventKinds, checkLeaveEventLimits, describeLeaveEvent, isLeaveEventWithoutPay, leaveEventsOn, maySeeLeaveEvent, readLeaveEventKinds, type LeaveEventKindInUse, type LeaveEventRecord, type LeaveEventVersionInUse } from "./leave-event";

const kind = (more: Partial<LeaveEventKindInUse> = {}): LeaveEventKindInUse => ({
  id: "k1", key: "death", name: "Death in the family", helpText: null, relationships: ["Parent", "Spouse"], asksEventDate: true, daysAllowed: 4, dayBasis: "CHARGEABLE",
  maxEvents: null, period: null, periodMonths: null, startsWithinDaysBefore: null, startsWithinDaysAfter: null, needsDocument: false, documentKindId: null, documentKindName: null, ...more,
});
const version = (effectiveFrom: string, kinds = [kind()]): LeaveEventVersionInUse => ({ id: effectiveFrom, version: 1, effectiveFrom, approversSeeDetails: false, kinds });
const earlier = (more: Partial<LeaveEventRecord> = {}): LeaveEventRecord => ({ leaveTypeId: "t", key: "death", relationship: "Parent", eventDate: "2027-03-01", startDate: "2027-03-02", endDate: "2027-03-03", quantity: 2, contractId: "c1", ...more });
const limits = (more: Partial<Parameters<typeof checkLeaveEventLimits>[0]> = {}) =>
  checkLeaveEventLimits({ kind: kind(), leaveTypeId: "t", relationship: "Parent", eventDate: "2027-03-01", startDate: "2027-03-08", endDate: "2027-03-09", quantity: 2, contractId: "c1", history: [], ...more });

describe("which events apply", () => {
  it("uses the version in force on the first day of leave", () => {
    const versions = [version("2027-01-01"), version("2027-06-01", [])];
    expect(leaveEventsOn(versions, "2026-12-31")).toBeNull();
    expect(leaveEventsOn(versions, "2027-05-31")?.id).toBe("2027-01-01");
    // A later version with no events stops the leave asking.
    expect(leaveEventsOn(versions, "2027-06-01")).toBeNull();
  });

  it("asks for what the event needs, and refuses anything it doesn't list", () => {
    const answer = (more: object) => checkLeaveEventAnswer(version("2027-01-01"), { eventKindId: "k1", relationship: "Parent", eventDate: "2027-03-01", note: null, ...more });
    expect(answer({})).toMatchObject({ ok: true });
    expect(answer({ eventKindId: "" })).toMatchObject({ ok: false, field: "eventKindId" });
    expect(answer({ relationship: "Neighbour" })).toMatchObject({ ok: false, field: "eventRelationship" });
    expect(answer({ eventDate: null })).toMatchObject({ ok: false, field: "eventDate" });
    expect(answer({ eventDate: "2027-02-30" })).toMatchObject({ ok: false, field: "eventDate" });
    expect(answer({ note: "x".repeat(501) })).toMatchObject({ ok: false, field: "eventNote" });
  });
});

describe("days for each event", () => {
  it("adds up requests for the same event, and starts again for another", () => {
    expect(limits({ history: [earlier()] })).toMatchObject({ usedDays: 2, requestedDays: 2, problem: null });
    expect(limits({ history: [earlier({ quantity: 3 })] }).problem?.message).toBe("This event allows 4 working days, and 3 are already asked for or taken. These dates come to 2.");
    expect(limits({ history: [earlier({ quantity: 3, eventDate: "2026-11-01" })] }).problem).toBeNull();
    expect(limits({ history: [earlier({ quantity: 3, relationship: "Spouse" })] }).problem).toBeNull();
    expect(limits({ history: [earlier({ quantity: 3, leaveTypeId: "other" })] }).problem).toBeNull();
  });

  it("counts calendar days when told to, and has no limit when none is set", () => {
    const calendar = kind({ dayBasis: "CALENDAR" });
    expect(limits({ kind: calendar, startDate: "2027-03-05", endDate: "2027-03-08", quantity: 2 })).toMatchObject({ requestedDays: 4, problem: null });
    expect(limits({ kind: calendar, startDate: "2027-03-05", endDate: "2027-03-09", quantity: 3 }).problem).not.toBeNull();
    expect(limits({ kind: kind({ daysAllowed: null }), quantity: 90 }).problem).toBeNull();
  });
});

describe("when it may start", () => {
  const near = kind({ startsWithinDaysBefore: 2, startsWithinDaysAfter: 7 });
  it.each([["2027-02-27", true], ["2027-02-26", false], ["2027-03-08", true], ["2027-03-09", false]])("leave starting %s: %s", (startDate, allowed) => {
    expect(limits({ kind: near, startDate, endDate: startDate, quantity: 1 }).problem == null).toBe(allowed);
  });
});

describe("how often", () => {
  const once = (more: Partial<LeaveEventKindInUse>) => kind({ maxEvents: 1, ...more });
  const other = (more: Partial<LeaveEventRecord> = {}) => earlier({ eventDate: "2026-10-01", startDate: "2026-10-05", endDate: "2026-10-06", ...more });

  it("a second request for the same event is not a second event", () => {
    expect(limits({ kind: once({ period: "EVER" }), history: [earlier()] }).problem).toBeNull();
    expect(limits({ kind: once({ period: "EVER" }), history: [other()] }).problem?.message).toContain("once while employed here");
  });
  it("counts by calendar year and by contract", () => {
    expect(limits({ kind: once({ period: "CALENDAR_YEAR" }), history: [other()] }).problem).toBeNull();
    expect(limits({ kind: once({ period: "CALENDAR_YEAR" }), history: [other({ startDate: "2027-01-04" })] }).problem).not.toBeNull();
    expect(limits({ kind: once({ period: "CONTRACT" }), history: [other({ contractId: "c0" })] }).problem).toBeNull();
    expect(limits({ kind: once({ period: "CONTRACT" }), history: [other()] }).problem).not.toBeNull();
  });
  it("counts any stretch of months, whichever leave was booked first", () => {
    const months = once({ period: "LAST_MONTHS", periodMonths: 6 });
    expect(limits({ kind: months, history: [other()] }).problem).not.toBeNull();
    expect(limits({ kind: months, history: [other({ startDate: "2026-09-08" })] }).problem).toBeNull();
    expect(limits({ kind: months, history: [other({ startDate: "2027-06-01", eventDate: "2027-05-30" })] }).problem).not.toBeNull();
    expect(limits({ kind: { ...months, maxEvents: 2 }, history: [other(), other({ startDate: "2027-06-01", eventDate: "2027-05-30" })] }).problem).toBeNull();
  });
});

describe("setting the rules up", () => {
  it("finds what would not work", () => {
    expect(checkLeaveEventKinds([kind()], [])).toEqual([]);
    const text = (more: Partial<LeaveEventKindInUse>) => checkLeaveEventKinds([kind(more)], []).join(" ");
    expect(text({ name: " " })).toContain("name");
    expect(text({ daysAllowed: 0 })).toContain("days");
    expect(text({ maxEvents: 2 })).toContain("over which time");
    expect(text({ maxEvents: 1, period: "LAST_MONTHS" })).toContain("how many months");
    expect(text({ asksEventDate: false, startsWithinDaysAfter: 3 })).toContain("date of the event");
    expect(text({ needsDocument: true, documentKindId: "gone" })).toContain("no longer exists");
    expect(checkLeaveEventKinds([kind(), kind({ key: "b" })], [])).toHaveLength(1);
  });
  it("tidies what the editor sends and refuses what it can't read", () => {
    const { id: _id, documentKindName: _name, ...row } = kind();
    expect(readLeaveEventKinds(JSON.stringify([{ ...row, relationships: [" Parent ", "Parent", ""], documentKindId: "d", periodMonths: 3 }]))).toEqual([{ ...row, relationships: ["Parent"], minimumServiceMonths: null, minimumDaysWorked: null, daysWorkedMonths: null, noticeDaysBeforeEvent: null, statement: null, paidOnceInMonths: null }]);
    expect(readLeaveEventKinds("nope")).toBeNull();
    expect(readLeaveEventKinds(JSON.stringify([row, row]))).toBeNull();
  });
  it("says the rules in plain words", () => {
    expect(describeLeaveEvent(kind({ maxEvents: 2, period: "LAST_MONTHS", periodMonths: 12, needsDocument: true, documentKindName: "Death certificate", startsWithinDaysAfter: 1 }))).toEqual([
      "Up to 4 working days for each event", "2 times in any 12 months", "For: Parent, Spouse", "Starts at most 1 day after the event", "Needs a document: Death certificate",
    ]);
  });
});

it("only the person, who sent it and HR see the event, unless HR lets the people deciding", () => {
  const nobody = { isOwner: false, isFiler: false, canManageLeave: false, isOnRoute: false };
  expect(maySeeLeaveEvent({ ...nobody, isOnRoute: true }, false)).toBe(false);
  expect(maySeeLeaveEvent({ ...nobody, isOnRoute: true }, true)).toBe(true);
  expect(maySeeLeaveEvent(nobody, true)).toBe(false);
  for (const who of ["isOwner", "isFiler", "canManageLeave"] as const) expect(maySeeLeaveEvent({ ...nobody, [who]: true }, false)).toBe(true);
});

describe("conditions on an event", () => {
  it("asks for the statement to be confirmed, except for leave already agreed on paper", () => {
    const rules = version("2027-01-01", [kind({ statement: "I intend to return" })]);
    const answer = { eventKindId: "k1", relationship: "Parent", eventDate: "2027-03-01", note: null };
    expect(checkLeaveEventAnswer(rules, answer)).toMatchObject({ ok: false, field: "eventStatement" });
    expect(checkLeaveEventAnswer(rules, { ...answer, confirmed: true }).ok).toBe(true);
    expect(checkLeaveEventAnswer(rules, answer, { pastRecord: true }).ok).toBe(true);
  });

  it("pays again only when the months have passed since the last paid one", () => {
    const paidOnce = kind({ paidOnceInMonths: 24 });
    const birth = (startDate: string) => earlier({ eventDate: startDate, startDate, endDate: startDate });
    const unpaid = (startDate: string, history: LeaveEventRecord[], eventDate = startDate) => isLeaveEventWithoutPay({ kind: paidOnce, leaveTypeId: "t", relationship: "Parent", eventDate, startDate }, history);
    expect(unpaid("2027-03-01", [])).toBe(false);
    expect(unpaid("2027-03-01", [birth("2025-03-02")])).toBe(true);
    expect(unpaid("2027-03-02", [birth("2025-03-02")])).toBe(false);
    // The one between was itself unpaid, so it starts no new count.
    expect(unpaid("2027-03-02", [birth("2025-03-02"), birth("2026-06-01")])).toBe(false);
    // A second request for the same event, and leave booked for later, change nothing.
    expect(unpaid("2027-03-20", [birth("2027-03-01")], "2027-03-01")).toBe(false);
    expect(unpaid("2027-03-01", [birth("2027-09-01")])).toBe(false);
    expect(isLeaveEventWithoutPay({ kind: kind(), leaveTypeId: "t", relationship: "Parent", eventDate: "2027-03-01", startDate: "2027-03-01" }, [birth("2027-02-01")])).toBe(false);
  });

  it("checks and describes them, and reads an older draft without them", () => {
    const full = kind({ minimumServiceMonths: 12, minimumDaysWorked: 150, daysWorkedMonths: 12, noticeDaysBeforeEvent: 56, paidOnceInMonths: 24, statement: "I intend to return" });
    expect(checkLeaveEventKinds([full], [])).toEqual([]);
    expect(describeLeaveEvent(full).join(" | ")).toContain("Needs 12 months of service by the date of the event | Daily-paid: needs 150 days worked in the 12 months before the event | Ask at least 56 days before the event | Paid once in 24 months, then without pay");
    expect(checkLeaveEventKinds([kind({ minimumDaysWorked: 150 })], [])).toHaveLength(1);
    expect(checkLeaveEventKinds([kind({ minimumServiceMonths: 1.5 })], [])).toHaveLength(1);
    expect(checkLeaveEventKinds([kind({ noticeDaysBeforeEvent: 56, asksEventDate: false })], [])).toHaveLength(1);
    expect(readLeaveEventKinds(JSON.stringify([full]))![0]).toMatchObject({ minimumServiceMonths: 12, statement: "I intend to return", paidOnceInMonths: 24 });
    expect(readLeaveEventKinds(JSON.stringify([{ key: "death", name: "Death" }]))![0]).toMatchObject({ minimumServiceMonths: null, statement: null });
  });
});
