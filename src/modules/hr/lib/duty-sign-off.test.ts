import { describe, expect, it } from "vitest";

import { checkRecallDay, checkResumeDate, contractNeedsForm, dueBack, dutyDeclaration, dutyGap, dutyRights, dutyTodo, firstDayAtWork, isoDate, lastDayOfLeave, leaveNeedsForm, parseDutyDetails, parseDutySettings, type LeaveSpan } from "./duty-sign-off";

const settings = { on: true, vacation: true, otherLeaveDays: 3, contracts: true, popup: true, from: "2026-12-14" };
const HOLIDAYS = new Set(["2026-12-25", "2026-12-28"]);
const leave = (id: string, start: string, end: string, category = "VACATION", returnAsked = false): LeaveSpan => ({ id, start, end, category, returnAsked });
const details = parseDutyDetails({ name: "Ana One", about: "Vacation leave", from: "2026-12-14", to: "2026-12-18" });

describe("assumption of duty", () => {
  it("is needed after any vacation, and after other leave of three working days or more", () => {
    const needs = (l: LeaveSpan, over = {}) => leaveNeedsForm(l, { ...settings, ...over }, HOLIDAYS);
    expect(needs(leave("a", "2026-12-14", "2026-12-14"))).toBe(true);
    expect(needs(leave("a", "2026-12-14", "2026-12-14"), { vacation: false })).toBe(false);
    expect(needs(leave("a", "2026-12-14", "2026-12-15", "SICK"))).toBe(false);
    expect(needs(leave("a", "2026-12-14", "2026-12-16", "PERSONAL"))).toBe(true);
    // Five days on the calendar, two of them worked.
    expect(needs(leave("a", "2026-12-24", "2026-12-29", "SICK"))).toBe(false);
    expect(needs(leave("a", "2026-12-14", "2026-12-18", "SICK"), { otherLeaveDays: 0 })).toBe(false);
    expect(needs(leave("a", "2026-12-14", "2026-12-14", "SICK", true))).toBe(true);
  });

  it("is due on the first working day back, past weekends and holidays", () => {
    const one = leave("a", "2026-12-21", "2026-12-24");
    expect(dueBack(one, [one], settings, HOLIDAYS)).toBe("2026-12-29");
  });

  it("waits for the last of several leaves in a row", () => {
    const first = leave("a", "2026-12-14", "2026-12-18"), next = leave("b", "2026-12-21", "2026-12-23"), short = leave("c", "2026-12-21", "2026-12-21", "SICK");
    expect(dueBack(first, [first, next], settings, HOLIDAYS)).toBeNull();
    expect(dueBack(next, [first, next], settings, HOLIDAYS)).toBe("2026-12-24");
    expect(dueBack(first, [first, short], settings, HOLIDAYS)).toBe("2026-12-22");
    expect(firstDayAtWork("2026-12-19", [], HOLIDAYS).day).toBe("2026-12-21");
  });

  it("is for new engagements, not changes to one", () => {
    expect(["INITIAL", "RENEWAL", "AMENDMENT", "EXTENSION", "SALARY_ADJUSTMENT"].map(contractNeedsForm)).toEqual([true, true, false, false, false]);
  });

  it("takes only days that can be true", () => {
    const check = (day: string | null, today = "2026-12-22") => checkResumeDate("LEAVE", details, day, today);
    expect(check("2026-12-21")).toBeNull();
    expect(check("2026-12-16")).toBeNull();
    expect(check(null)).toBeTruthy();
    expect(check("2026-12-14")).toMatch(/before the leave/);
    expect(check("2026-12-23")).toMatch(/not come yet/);
    expect(checkResumeDate("CONTRACT", { ...details, from: "2027-01-04" }, "2027-01-02", "2027-01-05")).toMatch(/before the contract/);
    expect([isoDate("2026-02-30"), isoDate("2026-2-3"), isoDate("2026-12-21")]).toEqual([null, null, "2026-12-21"]);
  });

  it("tells early and late apart, and leaves a weekend at work alone", () => {
    expect(["2026-12-18", "2026-12-19", "2026-12-21", "2026-12-22"].map((day) => dutyGap("LEAVE", details, "2026-12-21", day))).toEqual(["EARLY", null, null, "LATE"]);
    expect(dutyGap("CONTRACT", { ...details, to: "2027-12-31" }, "2026-12-14", "2026-12-14")).toBeNull();
  });

  const row = { kind: "LEAVE", status: "AWAITING_EMPLOYEE", employeeId: "e1", supervisorUserId: "sup", expectedOn: "2026-12-21" };
  const own = { userId: "u1", employeeId: "e1", isHr: false }, sup = { userId: "sup", employeeId: "e2", isHr: false }, hr = { userId: "hr", employeeId: "e3", isHr: true }, other = { userId: "x", employeeId: "e4", isHr: false };

  it("lets each person do only their own step", () => {
    const can = (viewer: typeof own, status = row.status) => dutyRights({ ...row, status }, viewer, "2026-12-22");
    expect(can(other).view).toBe(false);
    expect([can(own).sign, can(sup).sign, can(hr).sign]).toEqual([true, false, false]);
    expect([own, sup, hr].map((v) => can(v, "AWAITING_SUPERVISOR").confirm)).toEqual([false, true, true]);
    // Someone in HR never confirms, settles or cancels their own.
    expect(can({ ...own, isHr: true }, "AWAITING_SUPERVISOR")).toMatchObject({ confirm: false, paper: false, cancel: false });
    expect(can({ ...own, isHr: true }, "AWAITING_HR").settle).toBe(false);
    expect(can(hr, "COMPLETED")).toMatchObject({ cancel: false, reopen: true });
  });

  it("lets the employee correct it until it is confirmed, and HR alone delete it", () => {
    const can = (viewer: typeof own, over = {}) => dutyRights({ ...row, status: "AWAITING_SUPERVISOR", ...over }, viewer, "2026-12-22");
    expect([can(own).resign, can(sup).resign, can(hr).resign]).toEqual([true, false, false]);
    expect(can(own, { status: "AWAITING_HR", confirmed: true }).resign).toBe(false);
    expect([can(own).remove, can(sup).remove, can(hr).remove, can({ ...own, isHr: true }).remove]).toEqual([false, false, true, false]);
    expect(can(sup, { status: "AWAITING_EMPLOYEE", recalled: true }).dropRecall).toBe(true);
    expect(can(own, { status: "AWAITING_EMPLOYEE", recalled: true }).dropRecall).toBe(false);
  });

  it("ends the leave on the last working day taken", () => {
    expect(lastDayOfLeave("2026-12-14", "2026-12-16", HOLIDAYS)).toBe("2026-12-15");
    // Back on Tuesday 29th, after a weekend with holidays on both sides.
    expect(lastDayOfLeave("2026-12-21", "2026-12-29", HOLIDAYS)).toBe("2026-12-24");
    expect(lastDayOfLeave("2026-12-19", "2026-12-21", HOLIDAYS)).toBeNull();
  });

  it("calls back only to a day inside the leave", () => {
    const check = (day: string | null, today = "2026-12-15") => checkRecallDay({ start: "2026-12-14", end: "2026-12-18" }, day, today);
    expect([check("2026-12-15"), check("2026-12-18")]).toEqual([null, null]);
    expect([null, "2026-12-14", "2026-12-21"].map((d) => Boolean(check(d)))).toEqual([true, true, true]);
    expect(check("2026-12-14", "2026-12-13")).toMatch(/Cancel the leave/);
  });

  it("puts it in the right person's list on the right day", () => {
    const todo = (viewer: typeof own, over: object = {}, today = "2026-12-21") => dutyTodo({ ...row, notBack: false, employeeHasLogin: true, ...over }, viewer, today);
    expect(todo(own)).toEqual({ tab: "todo", ask: "Sign" });
    expect(todo(own, {}, "2026-12-20")).toBeNull();
    expect(todo(sup)).toBeNull();
    expect(todo(sup, {}, "2026-12-22")).toEqual({ tab: "todo", ask: "Not signed" });
    expect(todo(sup, { notBack: true }, "2026-12-22")).toBeNull();
    expect(todo(hr, {}, "2026-12-22")).toBeNull();
    expect(todo(hr, { notBack: true }, "2026-12-22")?.ask).toBe("Not at work");
    expect(todo(hr, { employeeHasLogin: false })?.ask).toBe("Record paper form");
    // Back early: the supervisor is asked at once, not on the day they were due.
    expect(todo(sup, { status: "AWAITING_SUPERVISOR" }, "2026-12-17")).toEqual({ tab: "todo", ask: "Confirm" });
    expect(todo(own, { status: "AWAITING_HR" })).toEqual({ tab: "waiting", ask: "With HR" });
    expect(todo(own, { status: "COMPLETED" })).toBeNull();
  });

  it("reads stored settings, and starts afresh from anything else", () => {
    expect(parseDutySettings(settings)).toEqual(settings);
    expect(parseDutySettings({ from: "2026-12-14", otherLeaveDays: -4 })).toEqual({ ...settings, otherLeaveDays: 1 });
    expect([parseDutySettings(null), parseDutySettings({ on: true })]).toEqual([null, null]);
  });

  it("says what is signed in one sentence", () => {
    expect(dutyDeclaration("LEAVE", details, "2026-12-21")).toMatch(/^I resumed the duties of my position on .*2026.*, after vacation leave from /);
    expect(dutyDeclaration("CONTRACT", { ...details, about: "contract C-1" }, null)).toContain("the date written beside my signature, under contract C-1");
  });
});
