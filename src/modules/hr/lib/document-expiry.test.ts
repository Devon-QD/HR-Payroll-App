import { describe, expect, it } from "vitest";

import {
  DEFAULT_DOCUMENT_REMINDERS as D,
  describeDocumentReminders,
  documentInSentence,
  isReminderOwed,
  latestReminderDay,
  newExpiryProblem,
  parseDocumentReminders,
  readDocumentReminders,
  runsOut,
} from "./document-expiry";

const EXPIRY = "2027-03-31";

describe("latestReminderDay", () => {
  it.each([
    ["2027-01-29", null],
    ["2027-01-30", "2027-01-30"],
    ["2027-02-28", "2027-01-30"],
    ["2027-03-01", "2027-03-01"],
    ["2027-03-23", "2027-03-01"],
    ["2027-03-24", "2027-03-24"],
    ["2027-03-31", "2027-03-31"],
    ["2027-04-06", "2027-03-31"],
    ["2027-04-07", "2027-04-07"],
    ["2027-04-20", "2027-04-14"],
  ])("on %s it is %s", (today, due) => expect(latestReminderDay(EXPIRY, today, D)).toBe(due));

  it("follows the switches", () => {
    const quiet = { ...D, at30: false, at7: false, onDay: false, weekly: false };
    expect(latestReminderDay(EXPIRY, "2027-05-30", quiet)).toBe("2027-01-30");
    // A later step never comes before the first one.
    expect(latestReminderDay(EXPIRY, "2027-03-05", { ...D, firstDays: 10 })).toBeNull();
    expect(latestReminderDay(EXPIRY, "2027-03-22", { ...D, firstDays: 10 })).toBe("2027-03-21");
  });
});

describe("isReminderOwed", () => {
  it("sends once per step, and catches up once after a gap", () => {
    expect(isReminderOwed(EXPIRY, "2027-03-02", D, null)).toBe(true);
    expect(isReminderOwed(EXPIRY, "2027-03-02", D, "2027-01-30")).toBe(true);
    expect(isReminderOwed(EXPIRY, "2027-03-02", D, "2027-03-02")).toBe(false);
    expect(isReminderOwed(EXPIRY, "2027-03-20", D, "2027-03-02")).toBe(false);
    expect(isReminderOwed(EXPIRY, "2027-01-01", D, null)).toBe(false);
  });
});

describe("settings", () => {
  it("falls back part by part", () => {
    expect(parseDocumentReminders(null)).toEqual(D);
    expect(parseDocumentReminders({ firstDays: 0, manager: true, at7: "no" })).toEqual({ ...D, manager: true });
  });
  it("reads the form, where an unticked box is absent", () => {
    const form = new FormData();
    form.set("firstDays", "90");
    form.set("person", "on");
    expect(readDocumentReminders(form)).toEqual({
      ok: true,
      settings: { firstDays: 90, at30: false, at7: false, onDay: false, weekly: false, person: true, manager: false },
    });
    form.set("firstDays", "1.5");
    expect(readDocumentReminders(form).ok).toBe(false);
  });
  it("describes itself", () => {
    expect(describeDocumentReminders(D)).toBe("60, 30 and 7 days before, on the day, every week after, to HR and the person");
    expect(describeDocumentReminders({ ...D, firstDays: 7, onDay: false, weekly: false, person: false })).toBe("7 days before, to HR");
  });
});

describe("wording", () => {
  it("lower-cases everyday words only", () => {
    expect(documentInSentence("Driver's permit")).toBe("driver's permit");
    expect(documentInSentence("Driver’s permit")).toBe("driver’s permit");
    expect(documentInSentence("CPR certificate")).toBe("CPR certificate");
    expect(documentInSentence("Microsoft Excel Expert")).toBe("Microsoft Excel Expert");
    expect(documentInSentence("FIRST AID")).toBe("FIRST AID");
  });
  it("says when", () => {
    expect([24, 1, 0, -1, -7].map(runsOut)).toEqual([
      "runs out in 24 days", "runs out tomorrow", "runs out today", "ran out yesterday", "ran out 7 days ago",
    ]);
  });
  it("checks the new date", () => {
    expect(newExpiryProblem(null, EXPIRY, "2027-03-01")).toMatch(/Enter the new/);
    expect(newExpiryProblem("2027-02-01", EXPIRY, "2027-03-01")).toMatch(/passed/);
    expect(newExpiryProblem(EXPIRY, EXPIRY, "2027-03-01")).toMatch(/after the old/);
    expect(newExpiryProblem("2032-03-31", EXPIRY, "2027-03-01")).toBeNull();
  });
});
