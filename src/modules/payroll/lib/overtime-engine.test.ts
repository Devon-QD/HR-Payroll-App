import { describe, expect, it } from "vitest";

import { calculateOvertime, weekStart, type HoursDay } from "@/src/modules/payroll/lib/overtime-engine";
import {
  TT_OVERTIME_DEFAULT,
  bandsText,
  checkOvertimeVersion,
  normalizeOvertimeVersions,
  overtimeVersionOn,
  ruleWhenText,
  type OvertimeVersion,
} from "@/src/modules/payroll/lib/overtime-rules";

const TT = TT_OVERTIME_DEFAULT[0]!;
const RATE = 20.5;
// Week of Monday 7 December 2026.
const week = (hours: number[], extra: Partial<HoursDay>[] = []): HoursDay[] =>
  hours.map((value, index) => ({ date: `2026-12-${String(7 + index).padStart(2, "0")}`, hours: value, ...(extra[index] ?? {}) }));

const amounts = (result: ReturnType<typeof calculateOvertime>) => result.lines.map((line) => [line.when, line.hours, line.amount]);

describe("overtime worked examples (T&T Minimum Wages Order defaults, TT$20.50 an hour)", () => {
  it("a normal 40-hour week has no overtime", () => {
    const result = calculateOvertime({ days: week([8, 8, 8, 8, 8]), hourlyRate: RATE, version: TT });
    expect(result).toMatchObject({ totalHours: 40, normalHours: 40, overtimeHours: 0, overtimeAmount: 0, lines: [] });
  });

  it("12 hours on Monday: 4 hours at 1.5× (30.75) = 123.00, and the week stays at 40 normal hours", () => {
    const result = calculateOvertime({ days: week([12, 8, 8, 8, 8]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([["DAY_OVER", 4, 123]]);
    expect(result.normalHours).toBe(40);
  });

  it("14 hours in a day moves into the 2× band: 4 × 30.75 + 2 × 41.00", () => {
    const result = calculateOvertime({ days: week([14]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([
      ["DAY_OVER", 4, 123],
      ["DAY_OVER", 2, 82],
    ]);
  });

  it("20 hours in a day reaches 3× after 8 overtime hours", () => {
    const result = calculateOvertime({ days: week([20]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([
      ["DAY_OVER", 4, 123],
      ["DAY_OVER", 4, 164],
      ["DAY_OVER", 4, 246],
    ]);
  });

  it("a sixth 8-hour day goes over 40 a week: 4 h at 1.5× and 4 h at 2×, taken from Saturday", () => {
    const result = calculateOvertime({ days: week([8, 8, 8, 8, 8, 8]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([
      ["WEEK_OVER", 4, 123],
      ["WEEK_OVER", 4, 164],
    ]);
    expect(result.lines[0]!.reasons[0]).toMatch(/^Week of Mon 7 Dec, Sat 12 Dec: 4 h over 40 h$/);
  });

  it("daily overtime is not counted again towards the week", () => {
    // 10 h a day × 5: 2 h daily overtime each day; normal hours are 40, so no weekly overtime.
    const result = calculateOvertime({ days: week([10, 10, 10, 10, 10]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([["DAY_OVER", 10, 307.5]]);
    expect(result.normalHours).toBe(40);
  });

  it("Sunday is a rest day: 8 h at 2× and 2 h at 3×", () => {
    const result = calculateOvertime({ days: [{ date: "2026-12-13", hours: 10 }], hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([
      ["REST_DAY", 8, 328],
      ["REST_DAY", 2, 123],
    ]);
    expect(result.lines[0]!.reasons[0]).toBe("Rest day, Sun 13 Dec: 8 h");
  });

  it("a public holiday pays every hour at the holiday bands, named on the line", () => {
    const result = calculateOvertime({
      days: [{ date: "2026-12-25", hours: 9, publicHoliday: "Christmas Day" }],
      hourlyRate: RATE,
      version: TT,
    });
    expect(amounts(result)).toEqual([
      ["PUBLIC_HOLIDAY", 8, 328],
      ["PUBLIC_HOLIDAY", 1, 61.5],
    ]);
    expect(result.lines[0]!.reasons[0]).toBe("Christmas Day, Fri 25 Dec: 8 h");
    expect(result.normalHours).toBe(0);
  });

  it("days before the period count towards the week but are not paid here", () => {
    // Week of Mon 28 Dec 2026: Mon–Thu in December (not this period), Fri–Sat in January.
    const days: HoursDay[] = [
      { date: "2026-12-28", hours: 8, inPeriod: false },
      { date: "2026-12-29", hours: 8, inPeriod: false },
      { date: "2026-12-30", hours: 8, inPeriod: false },
      { date: "2026-12-31", hours: 8, inPeriod: false },
      { date: "2027-01-01", hours: 8 },
      { date: "2027-01-02", hours: 8 },
    ];
    const result = calculateOvertime({ days, hourlyRate: RATE, version: TT });
    expect(result.totalHours).toBe(16);
    expect(amounts(result)).toEqual([
      ["WEEK_OVER", 4, 123],
      ["WEEK_OVER", 4, 164],
    ]);
  });

  it("a band can pay a set amount an hour instead of a multiple", () => {
    const version: OvertimeVersion = {
      ...TT,
      rules: [{ id: "flat", when: "DAY_OVER", afterHours: 8, label: "Call-out", bands: [{ hours: null, pay: { kind: "AMOUNT", value: 45 } }] }],
    };
    const result = calculateOvertime({ days: week([11]), hourlyRate: RATE, version });
    expect(amounts(result)).toEqual([["DAY_OVER", 3, 135]]);
    expect(result.lines[0]!.label).toBe("Call-out");
  });

  it("with no rules, every hour is normal", () => {
    const result = calculateOvertime({ days: week([12, 12]), hourlyRate: RATE, version: null });
    expect(result).toMatchObject({ normalHours: 24, overtimeHours: 0, lines: [] });
  });

  it("never pays more overtime hours than were entered, and adds up", () => {
    for (const hours of [[0], [24, 24, 24, 24, 24, 24, 24], [9, 7.5, 12.25, 0, 16, 10, 3]]) {
      const result = calculateOvertime({ days: week(hours), hourlyRate: RATE, version: TT });
      expect(result.overtimeHours).toBeLessThanOrEqual(result.totalHours);
      expect(result.normalHours + result.overtimeHours).toBe(result.totalHours);
      expect(result.overtimeAmount).toBeCloseTo(result.lines.reduce((sum, line) => sum + line.amount, 0), 10);
    }
  });

  it("refuses hours outside 0–24", () => {
    expect(() => calculateOvertime({ days: week([25]), hourlyRate: RATE, version: TT })).toThrow(/between 0 and 24/);
  });

  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
  });
});

describe("daily overtime counting towards the week", () => {
  it("off (the default): four 12-hour days give 16 daily overtime hours and no weekly overtime", () => {
    const result = calculateOvertime({ days: week([12, 12, 12, 12]), hourlyRate: RATE, version: TT });
    expect(amounts(result)).toEqual([["DAY_OVER", 16, 492]]);
    expect(result.normalHours).toBe(32);
  });

  it("on: the same week counts 48 hours, so 8 of the normal hours become weekly overtime too", () => {
    const result = calculateOvertime({ days: week([12, 12, 12, 12]), hourlyRate: RATE, version: { ...TT, dailyCountsTowardWeek: true } });
    expect(result.normalHours).toBe(24);
    expect(result.overtimeHours).toBe(24);
    expect(result.totalHours).toBe(48);
    const hoursBy = (when: string) => result.lines.filter((line) => line.when === when).reduce((sum, line) => sum + line.hours, 0);
    expect([hoursBy("DAY_OVER"), hoursBy("WEEK_OVER")]).toEqual([16, 8]);
  });

  it("on: three 20-hour days leave 4 normal hours (60 counted, 20 over 40, taken from 24 normal)", () => {
    const result = calculateOvertime({ days: week([20, 20, 20]), hourlyRate: RATE, version: { ...TT, dailyCountsTowardWeek: true } });
    expect(result.normalHours).toBe(4);
    expect(result.overtimeHours).toBe(56);
  });
});

describe("overtime rules", () => {
  it("describes the T&T defaults in plain words", () => {
    expect(ruleWhenText(TT.rules[0]!, TT.restDays)).toBe("Over 8 hours on a working day");
    expect(bandsText(TT.rules[0]!.bands)).toBe(
      "the first 4 hours at 1.5× the hourly rate, the next 4 hours at 2× the hourly rate, after that 3× the hourly rate",
    );
    expect(ruleWhenText(TT.rules[2]!, TT.restDays)).toBe("On a rest day (Sunday)");
  });

  it("picks the version in force on a day", () => {
    const later: OvertimeVersion = { ...TT, from: "2027-01-01" };
    expect(overtimeVersionOn([TT, later], "2026-12-31")!.from).toBe("2015-01-01");
    expect(overtimeVersionOn([TT, later], "2027-01-01")!.from).toBe("2027-01-01");
    expect(overtimeVersionOn([later], "2026-12-31")).toBeNull();
  });

  it("names each problem with a typed version", () => {
    const base = { from: "2027-01-01", source: null, restDays: [0] };
    expect(checkOvertimeVersion({ ...base, from: "" })).toMatchObject({ ok: false, message: /date/ });
    expect(
      checkOvertimeVersion({ ...base, rules: [{ when: "DAY_OVER", afterHours: 8, bands: [{ hours: 4, pay: { kind: "MULTIPLIER", value: 1.5 } }] }, { when: "DAY_OVER", afterHours: 9, bands: [{ hours: null, pay: { kind: "MULTIPLIER", value: 2 } }] }] }),
    ).toMatchObject({ ok: false, message: /two rules/ });
    expect(
      checkOvertimeVersion({ ...base, rules: [{ when: "DAY_OVER", afterHours: 8, bands: [{ hours: null, pay: { kind: "MULTIPLIER", value: 1.5 } }, { hours: 4, pay: { kind: "MULTIPLIER", value: 2 } }] }] }),
    ).toMatchObject({ ok: false, message: /only the last band/ });
    expect(checkOvertimeVersion({ ...base, rules: [{ when: "WEEK_OVER", bands: [{ hours: null, pay: { kind: "MULTIPLIER", value: 2 } }] }] })).toMatchObject({
      ok: false,
      message: /after how many hours/,
    });
    expect(checkOvertimeVersion({ ...base, restDays: [], rules: [{ when: "REST_DAY", bands: [{ hours: null, pay: { kind: "MULTIPLIER", value: 2 } }] }] })).toMatchObject({
      ok: false,
      message: /rest day/,
    });
    expect(checkOvertimeVersion({ ...base, rules: [{ when: "DAY_OVER", afterHours: 8, bands: [{ hours: null, pay: { kind: "AMOUNT", value: 0 } }] }] })).toMatchObject({
      ok: false,
      message: /more than 0/,
    });
    expect(checkOvertimeVersion({ ...base, rules: [] })).toMatchObject({ ok: true });
  });

  it("keeps the defaults valid and one version per day", () => {
    expect(normalizeOvertimeVersions([...TT_OVERTIME_DEFAULT, TT_OVERTIME_DEFAULT[0]])).toEqual([TT]);
  });
});

describe("week start and hours unit (overtime rules)", () => {
  const weekly = (extra: Partial<import("./overtime-rules").OvertimeVersion>) => ({
    from: "2015-01-01", source: null, restDays: [], holidayPay: true, dailyCountsTowardWeek: false, weekStartsOn: 1, unitsPerHour: 4 as const,
    rules: [{ id: "w", when: "WEEK_OVER" as const, afterHours: 40, label: null, bands: [{ hours: null, pay: { kind: "MULTIPLIER" as const, value: 1.5 } }] }],
    ...extra,
  });
  // Sun 6 Dec to Sat 12 Dec 2026: 7 days of 6 hours = 42 hours.
  const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"].map((date) => ({ date, hours: 6 }));
  it("a Sunday week holds all seven days; a Monday week splits them", () => {
    expect(weekStart("2026-12-06", 0)).toBe("2026-12-06");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(calculateOvertime({ days, hourlyRate: 10, version: weekly({ weekStartsOn: 0 }) }).overtimeHours).toBe(2);
    expect(calculateOvertime({ days, hourlyRate: 10, version: weekly({}) }).overtimeHours).toBe(0);
  });
  it("tenths of an hour are counted exactly", () => {
    const result = calculateOvertime({ days: [{ date: "2026-12-07", hours: 8.3 }], hourlyRate: 10, version: weekly({ unitsPerHour: 10, rules: [{ id: "d", when: "DAY_OVER", afterHours: 8, label: null, bands: [{ hours: null, pay: { kind: "MULTIPLIER", value: 1.5 } }] }] }) });
    expect(result.overtimeHours).toBe(0.3);
    expect(result.overtimeAmount).toBe(4.5);
  });
});
