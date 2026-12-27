import { describe, expect, it } from "vitest";

import {
  isDigestDue,
  parseDigestSettings,
  parseNotificationPreferences,
  preferencesFromForm,
} from "./notification-preferences";

describe("notification preferences", () => {
  it("defaults every type to in-app and email on; ignores junk", () => {
    const prefs = parseNotificationPreferences({ leave: { email: false }, bogus: { inApp: false }, payroll: "x" });
    expect(prefs.leave).toEqual({ inApp: true, email: false });
    expect(prefs.payroll).toEqual({ inApp: true, email: true });
    expect(Object.keys(prefs).sort()).toEqual(["announcements", "appraisals", "comments", "helpdesk", "leave", "my_requests", "payroll", "profile_changes", "reminders", "system"]);
  });

  it("reads unchecked boxes as off", () => {
    const form = new FormData();
    form.set("leave.inApp", "on");
    form.set("announcements.email", "on");
    const prefs = preferencesFromForm(form);
    expect(prefs.leave).toEqual({ inApp: true, email: false });
    expect(prefs.announcements).toEqual({ inApp: false, email: true });
    expect(prefs.reminders).toEqual({ inApp: false, email: false });
  });
});

describe("daily digest", () => {
  it("is off unless the organisation switches it on", () => {
    expect(parseDigestSettings(undefined)).toEqual({ enabled: false, hourLocal: 7 });
    expect(parseDigestSettings({ enabled: true, hourLocal: 30 })).toEqual({ enabled: true, hourLocal: 7 });
  });

  it("sends once per Trinidad day, at or after the hour", () => {
    // 10:30 UTC = 06:30 in Trinidad: before 07:00.
    expect(isDigestDue({ now: new Date("2027-01-04T10:30:00Z"), lastSentAt: null, hourLocal: 7 })).toBe(false);
    expect(isDigestDue({ now: new Date("2027-01-04T11:05:00Z"), lastSentAt: null, hourLocal: 7 })).toBe(true);
    // Already sent today (local).
    expect(
      isDigestDue({ now: new Date("2027-01-04T20:00:00Z"), lastSentAt: new Date("2027-01-04T11:05:00Z"), hourLocal: 7 }),
    ).toBe(false);
    // 02:00 UTC on the 5th is still the 4th in Trinidad.
    expect(
      isDigestDue({ now: new Date("2027-01-05T02:00:00Z"), lastSentAt: new Date("2027-01-04T11:05:00Z"), hourLocal: 7 }),
    ).toBe(false);
    expect(
      isDigestDue({ now: new Date("2027-01-05T11:01:00Z"), lastSentAt: new Date("2027-01-04T11:05:00Z"), hourLocal: 7 }),
    ).toBe(true);
  });
});
