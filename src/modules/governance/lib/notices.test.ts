import { describe, expect, it } from "vitest";

import { channelsFor, parseNoticeSettings, preferenceFor, shouldWarn } from "./notices";

describe("workflow notices", () => {
  it("everything is on until someone changes it, and some cannot be switched off", () => {
    const s = parseNoticeSettings(null);
    expect(Object.values(s.topics).every((t) => t.app && t.email)).toBe(true);
    expect(s).toMatchObject({ warnHours: 24, maxReminders: null });
    const off = parseNoticeSettings({ topics: { HELD: { app: false, email: false }, TASK_REMINDER: { app: false, email: true } }, warnHours: 0, maxReminders: 3 });
    expect(off.topics.HELD).toEqual({ app: true, email: false });
    expect(off.topics.TASK_REMINDER).toEqual({ app: false, email: true });
    expect(off).toMatchObject({ warnHours: 24, maxReminders: 3 });
  });

  it("a person's own choice narrows it, but never hides a decision or new work", () => {
    const s = parseNoticeSettings(null), none = { inApp: false, email: false };
    expect(channelsFor(s, "TASK_REMINDER", none)).toEqual({ app: false, email: false });
    expect(channelsFor(s, "EMPLOYEE_OUTCOME", none)).toEqual({ app: true, email: false });
    expect(channelsFor(s, "TASK_ASSIGNED", { inApp: false, email: true })).toEqual({ app: true, email: true });
    expect(channelsFor(parseNoticeSettings({ topics: { TASK_DUE: { app: true, email: false } } }), "TASK_DUE", { inApp: true, email: true })).toEqual({ app: true, email: false });
  });

  it("each notice follows the right personal choice", () => {
    expect(preferenceFor("TASK_ASSIGNED", "LeaveRequest")).toBe("leave");
    expect(preferenceFor("TASK_ASSIGNED", "PerformanceAppraisal")).toBe("appraisals");
    expect(preferenceFor("EMPLOYEE_OUTCOME", "PerformanceAppraisal")).toBe("my_requests");
    expect(preferenceFor("COVERAGE_CHANGED", "TemporaryAuthority")).toBeNull();
    expect(preferenceFor("TASK_ASSIGNED", "InventoryRequest")).toBeNull();
  });

  it("warns once the time is close, unless the stage is short or a reminder just went", () => {
    const now = new Date("2026-12-27T12:00:00Z"), at = (h: number) => new Date(now.getTime() + h * 3_600_000);
    const task = { status: "PENDING", dueAt: at(20), activatedAt: at(-52), remindedAt: null, escalatedAt: null };
    expect(shouldWarn(task, 24, now)).toBe(true);
    expect(shouldWarn({ ...task, dueAt: at(30) }, 24, now)).toBe(false);
    expect(shouldWarn({ ...task, dueAt: at(-1) }, 24, now)).toBe(false);
    expect(shouldWarn({ ...task, activatedAt: at(-1) }, 24, now)).toBe(false);
    expect(shouldWarn({ ...task, remindedAt: at(-2) }, 24, now)).toBe(false);
    expect(shouldWarn({ ...task, escalatedAt: at(-2) }, 24, now)).toBe(false);
  });
});
