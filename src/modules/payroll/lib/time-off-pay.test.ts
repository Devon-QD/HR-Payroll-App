import { describe, expect, it } from "vitest";

import { hoursPay, type HoursSegment } from "@/src/modules/payroll/lib/hours-pay";
import { TT_OVERTIME_DEFAULT } from "@/src/modules/payroll/lib/overtime-rules";
import { paidLeaveDays, type PaidLeaveRequest } from "@/src/modules/payroll/lib/time-off-pay";

const vacation = (startDate: string, endDate: string, quantity: number): PaidLeaveRequest => ({
  startDate,
  endDate,
  quantity,
  unit: "DAYS",
  name: "Vacation",
  category: "VACATION",
});

const HOURLY: HoursSegment = { startDate: "2026-12-01", endDate: "2026-12-31", basis: "HOURLY", rate: 20.5, hoursPerDay: 8, jobTitle: "Driver" };
const DAILY: HoursSegment = { ...HOURLY, basis: "DAILY", rate: 164, jobTitle: "Labourer" };
const CHRISTMAS = [{ date: "2026-12-25", name: "Christmas Day" }];

describe("paid leave days", () => {
  it("counts working days, skipping weekends and holidays", () => {
    // Mon 21 – Mon 28 Dec: 21–24 and 28 (25 is Christmas, 26–27 the weekend).
    const days = paidLeaveDays([vacation("2026-12-21", "2026-12-28", 5)], ["2026-12-25", "2026-12-26"], "2026-12-01", "2026-12-31");
    expect(days.map((day) => day.date)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]);
    expect(days.every((day) => day.days === 1)).toBe(true);
  });

  it("keeps a half day, and only the period's days of longer leave", () => {
    expect(paidLeaveDays([vacation("2026-12-07", "2026-12-07", 0.5)], [], "2026-12-01", "2026-12-31")).toEqual([
      { date: "2026-12-07", name: "Vacation", days: 0.5 },
    ]);
    // Thu 31 Dec – Mon 4 Jan, 2 days: 31 Dec in December, 4 Jan in January (1 Jan a holiday).
    const across = [vacation("2026-12-31", "2027-01-04", 2)];
    expect(paidLeaveDays(across, ["2027-01-01"], "2026-12-01", "2026-12-31").map((day) => day.date)).toEqual(["2026-12-31"]);
    expect(paidLeaveDays(across, ["2027-01-01"], "2027-01-01", "2027-01-31").map((day) => day.date)).toEqual(["2027-01-04"]);
  });

  it("spreads leave counted in hours over its days", () => {
    const days = paidLeaveDays([{ ...vacation("2026-12-07", "2026-12-08", 12), unit: "HOURS", name: "Time off" }], [], "2026-12-01", "2026-12-31");
    expect(days).toEqual([
      { date: "2026-12-07", name: "Time off", hours: 6 },
      { date: "2026-12-08", name: "Time off", hours: 6 },
    ]);
  });
});

describe("leave and holiday pay for daily and hourly staff", () => {
  it("pays leave as normal days at the contract rate", () => {
    const leave = paidLeaveDays([vacation("2026-12-07", "2026-12-09", 2.5)], [], "2026-12-01", "2026-12-31");
    const hourly = hoursPay({ days: [], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT, leave });
    expect(hourly.earnings).toEqual([
      { label: "Paid leave: Vacation", amount: 410, code: "BASE_SALARY", detail: "2.5 days × 8 h × 20.50 an hour" },
    ]);
    expect(hourly.leaveDays).toBe(2.5);
    const daily = hoursPay({ days: [], segments: [DAILY], overtime: TT_OVERTIME_DEFAULT, leave });
    expect(daily.earnings[0]).toMatchObject({ amount: 410, detail: "2.5 days × 164.00 a day" });
  });

  it("pays hours, not leave, on a leave day with hours, and leave never makes overtime", () => {
    const leave = paidLeaveDays([vacation("2026-12-07", "2026-12-11", 5)], [], "2026-12-01", "2026-12-31");
    const result = hoursPay({ days: [{ date: "2026-12-07", hours: 10 }], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT, leave });
    expect(result.earnings.map((line) => [line.label, line.amount])).toEqual([
      ["Hours worked — Driver", 164],
      ["Overtime 1.5×", 61.5],
      ["Paid leave: Vacation", 656],
    ]);
    expect(result.warnings).toEqual(["7 Dec 2026: hours are entered on a day of Vacation, so the hours are paid, not the leave."]);
    // 10 h worked + 4 leave days: no weekly overtime.
    expect(result.overtimeHours).toBe(2);
  });

  it("pays an unworked weekday holiday as a normal day, a worked one at the holiday rate", () => {
    const off = hoursPay({ days: [], segments: [DAILY], overtime: TT_OVERTIME_DEFAULT, holidays: CHRISTMAS });
    expect(off.earnings).toEqual([
      { label: "Public holiday pay: Christmas Day", amount: 164, code: "BASE_SALARY", detail: "25 Dec 2026, not worked: 1 day × 164.00 a day" },
    ]);
    const worked = hoursPay({ days: [{ date: "2026-12-25", hours: 8, publicHoliday: "Christmas Day" }], segments: [DAILY], overtime: TT_OVERTIME_DEFAULT, holidays: CHRISTMAS });
    expect(worked.earnings.map((line) => [line.code, line.amount])).toEqual([["OVERTIME", 328]]);
    expect(worked.holidayDays).toBe(0);
  });

  it("does not pay holidays on weekends or rest days, or when the rules say no", () => {
    const boxingDay = [{ date: "2026-12-26", name: "Boxing Day" }];
    expect(hoursPay({ days: [], segments: [DAILY], overtime: TT_OVERTIME_DEFAULT, holidays: boxingDay }).earnings).toEqual([]);
    const off = TT_OVERTIME_DEFAULT.map((version) => ({ ...version, holidayPay: false }));
    expect(hoursPay({ days: [], segments: [DAILY], overtime: off, holidays: CHRISTMAS }).earnings).toEqual([]);
    const fridayRest = TT_OVERTIME_DEFAULT.map((version) => ({ ...version, restDays: [5] }));
    expect(hoursPay({ days: [], segments: [DAILY], overtime: fridayRest, holidays: CHRISTMAS }).earnings).toEqual([]);
  });

  it("only pays days a daily or hourly contract covers", () => {
    const segment = { ...DAILY, endDate: "2026-12-20" };
    const leave = paidLeaveDays([vacation("2026-12-17", "2026-12-22", 4)], [], "2026-12-01", "2026-12-31");
    const result = hoursPay({ days: [], segments: [segment], overtime: TT_OVERTIME_DEFAULT, leave, holidays: CHRISTMAS });
    expect(result.earnings.map((line) => [line.label, line.amount])).toEqual([["Paid leave: Vacation", 328]]);
  });
});

describe("pay rules choices for hourly and daily staff", () => {
  it("pays hourly leave as an average day when the rules say so; daily pay keeps its rate", () => {
    const leave = paidLeaveDays([vacation("2026-12-07", "2026-12-08", 2)], [], "2026-12-01", "2026-12-31");
    const average = { hours: 6.5, weeks: 13 };
    const hourly = hoursPay({ days: [], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT, leave, leaveDayHours: average });
    expect(hourly.earnings).toEqual([
      { label: "Paid leave: Vacation", amount: 266.5, code: "BASE_SALARY", detail: "2 days × 6.5 h (average day, last 13 weeks) × 20.50 an hour" },
    ]);
    const daily = hoursPay({ days: [], segments: [DAILY], overtime: TT_OVERTIME_DEFAULT, leave, leaveDayHours: average });
    expect(daily.earnings[0]).toMatchObject({ amount: 328, detail: "2 days × 164.00 a day" });
    // Holidays stay a normal day.
    const holiday = hoursPay({ days: [], segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT, holidays: CHRISTMAS, leaveDayHours: average });
    expect(holiday.earnings[0]!.amount).toBe(164);
  });

  it("a contract with no paid overtime pays every hour at the normal rate", () => {
    const days = [{ date: "2026-12-07", hours: 12 }, { date: "2026-12-13", hours: 4 }];
    const paid = hoursPay({ days, segments: [HOURLY], overtime: TT_OVERTIME_DEFAULT });
    expect(paid.overtimeHours).toBeGreaterThan(0);
    const none = hoursPay({ days, segments: [{ ...HOURLY, overtimePaid: false }], overtime: TT_OVERTIME_DEFAULT });
    expect(none.overtimeHours).toBe(0);
    expect(none.earnings.map((line) => [line.code, line.amount])).toEqual([["BASE_SALARY", 328]]);
  });
});

