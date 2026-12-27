import { describe, expect, it } from "vitest";
import { checkLeavePaySteps, leavePayInPeriod, leavePayStepsText, parseLeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";

const maternity = { steps: [{ days: 30, percent: 100 }, { days: 60, percent: 50 }], after: 0, count: "EACH_LEAVE" as const };
const daysFrom = (start: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({ date: new Date(Date.parse(`${start}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10), weight: 1 }));

describe("leave pay steps", () => {
  it("checks and reads steps; blank or bad reads as full pay", () => {
    const checked = checkLeavePaySteps({ steps: [{ days: "30", percent: "100" }, { days: "60", percent: "50" }, { days: "", percent: "" }], after: "", count: "EACH_LEAVE" });
    expect(checked).toEqual({ ok: true, value: maternity });
    expect(checkLeavePaySteps({ steps: [], after: 0 }).ok).toBe(false);
    expect(checkLeavePaySteps({ steps: [{ days: 5, percent: 120 }] }).ok).toBe(false);
    expect(parseLeavePaySteps({ steps: "x" })).toBeNull();
    expect(parseLeavePaySteps(null)).toBeNull();
    expect(leavePayStepsText(maternity)).toBe("30 days at 100%, 60 days at 50%, then 0% (counted for each leave)");
    expect(leavePayStepsText(null)).toBe("Full pay");
  });

  it("first month of maternity: all at full pay", () => {
    const result = leavePayInPeriod({ steps: maternity, days: daysFrom("2027-01-01", 31), from: "2027-01-01" });
    expect(result.parts).toEqual([{ percent: 100, days: 30 }, { percent: 50, days: 1 }]);
    expect(result.unpaidDays).toBe(0.5);
    expect([result.firstDay, result.lastDay]).toEqual([1, 31]);
  });

  it("a later month counts the days before it", () => {
    // Leave from 1 Jan; February is days 32 to 59.
    const result = leavePayInPeriod({ steps: maternity, days: daysFrom("2027-01-01", 59), from: "2027-02-01" });
    expect(result.parts).toEqual([{ percent: 50, days: 28 }]);
    expect(result.unpaidDays).toBe(14);
    expect([result.firstDay, result.lastDay]).toEqual([32, 59]);
  });

  it("after the last step, pays the 'after' share", () => {
    const result = leavePayInPeriod({ steps: maternity, days: daysFrom("2027-01-01", 98), from: "2027-04-01" });
    expect(result.parts).toEqual([{ percent: 0, days: 8 }]);
    expect(result.unpaidDays).toBe(8);
  });

  it("half days split across a step", () => {
    const sick = { steps: [{ days: 1.5, percent: 100 }], after: 50, count: "LEAVE_YEAR" as const };
    const result = leavePayInPeriod({ steps: sick, days: [{ date: "2027-03-01", weight: 1 }, { date: "2027-03-02", weight: 1 }], from: "2027-03-01" });
    expect(result.parts).toEqual([{ percent: 100, days: 1.5 }, { percent: 50, days: 0.5 }]);
    expect(result.unpaidDays).toBe(0.25);
  });

  it("keeps the calendar-day choice, and values each day by its own pay", () => {
    const calendar = { ...maternity, dayUnit: "CALENDAR" as const };
    expect(parseLeavePaySteps(calendar)).toEqual(calendar);
    expect(parseLeavePaySteps({ ...maternity, dayUnit: "WORKING" })).toEqual(maternity);
    expect(leavePayStepsText(calendar)).toBe("30 calendar days at 100%, 60 calendar days at 50%, then 0% (counted for each leave)");
    // A weekend uses up two days of the step and holds no pay.
    const days = [{ date: "2027-02-05", weight: 1, pay: 1 }, { date: "2027-02-06", weight: 1, pay: 0 }, { date: "2027-02-07", weight: 1, pay: 0 }, { date: "2027-02-08", weight: 1, pay: 1 }];
    expect(leavePayInPeriod({ steps: { steps: [{ days: 3, percent: 100 }], after: 50, count: "EACH_LEAVE" }, days, from: "2027-02-01" })).toMatchObject({ parts: [{ percent: 100, days: 3 }, { percent: 50, days: 1 }], unpaidDays: 0.5 });
  });
});
