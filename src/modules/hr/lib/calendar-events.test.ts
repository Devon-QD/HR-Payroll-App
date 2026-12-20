import { describe, expect, it } from "vitest";

import {
  buildCalendarEvents,
  leaveKind,
  parseHiddenCalendarKinds,
  serializeHiddenCalendarKinds,
  yearlyDatesInRange,
} from "./calendar-events";

describe("yearly dates", () => {
  it("finds the day in a grid that crosses the new year", () => {
    expect(yearlyDatesInRange("1990-12-30", "2026-11-30", "2027-01-03")).toEqual(["2026-12-30"]);
    expect(yearlyDatesInRange("1990-01-02", "2026-11-30", "2027-01-03")).toEqual(["2027-01-02"]);
    expect(yearlyDatesInRange("1990-06-15", "2026-11-30", "2027-01-03")).toEqual([]);
  });

  it("moves 29 February to the 28th outside leap years", () => {
    expect(yearlyDatesInRange("1992-02-29", "2027-02-01", "2027-03-07")).toEqual(["2027-02-28"]);
    expect(yearlyDatesInRange("1992-02-29", "2028-02-01", "2028-03-05")).toEqual(["2028-02-29"]);
  });

  it("never falls before the original date", () => {
    expect(yearlyDatesInRange("2026-12-10", "2025-12-01", "2025-12-31")).toEqual([]);
  });
});

describe("calendar events", () => {
  const range = { from: "2026-11-30", to: "2027-01-03" };

  it("counts years of service and skips the hire day itself", () => {
    const events = buildCalendarEvents({
      ...range,
      anniversaries: [
        { id: "a", name: "Ann Lee", date: "2021-12-14" },
        { id: "b", name: "Bo Roy", date: "2026-12-14" },
      ],
    });
    expect(events.map((e) => [e.title, e.detail, e.startDate])).toEqual([
      ["Ann Lee’s work anniversary", "5 years", "2026-12-14"],
    ]);
  });

  it("never passes on a birth year", () => {
    const events = buildCalendarEvents({
      ...range,
      birthdays: [{ id: "a", name: "Ann Lee", date: "1984-12-20" }],
    });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("1984");
  });

  it("keeps items inside the range, in date order", () => {
    const events = buildCalendarEvents({
      ...range,
      starters: [{ id: "s", name: "Sam", date: "2027-01-04" }],
      leavers: [{ id: "l", name: "Lou", date: "2026-12-31" }],
      probations: [{ id: "c", employeeId: "p", name: "Pat", date: "2026-12-15", positionTitle: "Clerk" }],
      payPeriod: { id: "r", name: "December 2026", date: "2026-12-31" },
    });
    expect(events.map((e) => e.kind)).toEqual(["probation", "payroll", "leaver"]);
    expect(events[0].href).toBe("/people/employees/p/contracts/c");
  });
});

describe("switches", () => {
  it("maps leave categories, with anything unknown under other leave", () => {
    expect(["VACATION", "SICK", "PERSONAL", "OTHER", "X"].map(leaveKind)).toEqual([
      "vacation",
      "sick",
      "personal",
      "other-leave",
      "other-leave",
    ]);
  });

  it("keeps each person's choices apart and ignores bad data", () => {
    const raw = serializeHiddenCalendarKinds("u1", ["sick", "birthday"]);
    expect(parseHiddenCalendarKinds(raw, "u1")).toEqual(["sick", "birthday"]);
    expect(parseHiddenCalendarKinds(raw, "u2")).toEqual([]);
    expect(parseHiddenCalendarKinds("nonsense", "u1")).toEqual([]);
    expect(parseHiddenCalendarKinds("null", "u1")).toEqual([]);
    expect(parseHiddenCalendarKinds('{"u":"u1","off":["sick","nope"]}', "u1")).toEqual(["sick"]);
  });
});

describe("sick leave case reminders", () => {
  it("puts each on its day, within the window", () => {
    const events = buildCalendarEvents({
      from: "2027-03-01",
      to: "2027-03-31",
      sickCases: [
        { id: "sick-review-c1", caseId: "c1", name: "Riley Hart", date: "2027-03-20", title: "Review sick leave · Riley Hart", detail: "Review due" },
        { id: "sick-decide-c1", caseId: "c1", name: "Riley Hart", date: "2027-02-10", title: "Decide extended sick pay · Riley Hart", detail: "Held" },
        { id: "sick-close-c2", caseId: "c2", name: "Sam Lee", date: "2027-04-10", title: "Close", detail: "" },
      ],
    });
    expect(events.map((e) => [e.id, e.kind, e.startDate, e.href])).toEqual([["sick-review-c1", "sick-case", "2027-03-20", "/people/leave/sick-cases/c1"]]);
  });
});
