import { describe, expect, it } from "vitest";

import { HOURS_NOT_APPROVED, hoursNotApprovedReason, hoursPay, monthPeriodKey, segmentHourlyRate, type HoursSegment } from "@/src/modules/payroll/lib/hours-pay";
import { TT_OVERTIME_DEFAULT } from "@/src/modules/payroll/lib/overtime-rules";

const HOURLY: HoursSegment = { startDate: "2026-12-01", endDate: "2026-12-31", basis: "HOURLY", rate: 20.5, hoursPerDay: 8, jobTitle: "Driver" };
const DAILY: HoursSegment = { ...HOURLY, basis: "DAILY", rate: 164, jobTitle: "Labourer" };

/** Monday 7 – Friday 11 December 2026 at `hours` a day. */
const weekdays = (hours: number) => [7, 8, 9, 10, 11].map((day) => ({ date: `2026-12-${String(day).padStart(2, "0")}`, hours }));

describe("hours → pay", () => {
  it("pays normal hours at the hourly rate", () => {
    const result = hoursPay({ days: weekdays(8), segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT });
    expect(result.earnings).toEqual([{ label: "Hours worked — Driver", amount: 820, code: "BASE_SALARY", detail: "40 h × 20.50 an hour" }]);
    expect(result).toMatchObject({ normalHours: 40, overtimeHours: 0, unpaidDays: [] });
  });

  it("pays a daily rate per day worked", () => {
    const result = hoursPay({ days: weekdays(8), segments: [DAILY], overtime: TT_OVERTIME_DEFAULT });
    expect(result.earnings).toEqual([{ label: "Days worked — Labourer", amount: 820, code: "BASE_SALARY", detail: "5 days × 164.00 a day" }]);
  });

  it("adds overtime lines with their hours, rate and reason", () => {
    const result = hoursPay({ days: [...weekdays(8).slice(1), { date: "2026-12-07", hours: 10 }], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT });
    expect(result.earnings.map((line) => [line.code, line.amount])).toEqual([
      ["BASE_SALARY", 820],
      ["OVERTIME", 61.5],
    ]);
    expect(result.earnings[1]).toMatchObject({ label: "Overtime 1.5×", detail: "2 h × 30.75 · Mon 7 Dec: 2 h over 8 h" });
  });

  it("does not round a daily rate's hourly share before overtime", () => {
    const segment: HoursSegment = { ...DAILY, rate: 155 };
    expect(segmentHourlyRate(segment)).toBe(19.375);
    const result = hoursPay({ days: [{ date: "2026-12-07", hours: 12 }], segments: [segment], overtime: TT_OVERTIME_DEFAULT });
    // 4 h × 19.375 × 1.5 = 116.25 exactly.
    expect(result.earnings.find((line) => line.code === "OVERTIME")!.amount).toBe(116.25);
    expect(result.earnings[0]!.amount).toBe(155);
  });

  it("counts last month's days in the same week towards the weekly limit", () => {
    // Week of Mon 29 Dec 2025: Mon–Wed in December (context), Thu–Sat in January.
    const january: HoursSegment = { ...HOURLY, startDate: "2026-01-01", endDate: "2026-01-31" };
    const result = hoursPay({
      contextDays: [29, 30, 31].map((day) => ({ date: `2025-12-${day}`, hours: 8 })),
      days: [1, 2, 3].map((day) => ({ date: `2026-01-0${day}`, hours: 8, publicHoliday: day === 1 ? "New Year's Day" : null })),
      segments: [january],
      overtime: TT_OVERTIME_DEFAULT,
    });
    // 1 Jan: holiday, 8 h at 2×. Fri 2 and Sat 3 Jan: 16 normal hours; with
    // December's 24 the week has 40 normal hours, so no weekly overtime yet.
    expect(result.earnings.map((line) => [line.code, line.amount])).toEqual([
      ["BASE_SALARY", 328],
      ["OVERTIME", 328],
    ]);
    // One more hour on Saturday goes over 40 for the week.
    const over = hoursPay({
      contextDays: [29, 30, 31].map((day) => ({ date: `2025-12-${day}`, hours: 8 })),
      days: [{ date: "2026-01-02", hours: 8 }, { date: "2026-01-03", hours: 9 }],
      segments: [january],
      overtime: TT_OVERTIME_DEFAULT,
    });
    expect(over.earnings.map((line) => [line.code, line.amount])).toEqual([
      ["BASE_SALARY", 328],
      ["OVERTIME", 30.75],
    ]);
  });

  it("splits by contract segment when the rate changes", () => {
    const first: HoursSegment = { ...HOURLY, endDate: "2026-12-08" };
    const second: HoursSegment = { ...HOURLY, startDate: "2026-12-09", rate: 22 };
    const result = hoursPay({ days: weekdays(8), segments: [first, second], overtime: TT_OVERTIME_DEFAULT });
    expect(result.earnings.map((line) => line.amount)).toEqual([328, 528]);
    expect(result.earnings[0]!.label).toMatch(/\(7 Dec 2026 to 8 Dec 2026\)$/);
  });

  it("lists days no contract covers instead of paying them", () => {
    const result = hoursPay({ days: [{ date: "2026-11-30", hours: 8 }, ...weekdays(8)], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT });
    expect(result.unpaidDays).toEqual(["2026-11-30"]);
    expect(result.normalHours).toBe(40);
  });

  it("names the month when hours are missing", () => {
    expect(monthPeriodKey(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12");
    expect(hoursNotApprovedReason("2026-12")).toBe("Hours for December 2026 are not approved yet.");
    expect(HOURS_NOT_APPROVED.test(hoursNotApprovedReason("2027-01"))).toBe(true);
  });
});
