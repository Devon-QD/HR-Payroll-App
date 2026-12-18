import { describe, expect, it } from "vitest";

import {
  assignTypeSlots,
  bradfordBand,
  buildAbsences,
  DEFAULT_BRADFORD_BANDS,
  frequencyOf,
  groupByType,
  lengthSpread,
  monthKeysBetween,
  monthlyByType,
  paceSeries,
  parseBradfordBands,
  previousYearPeriod,
  requestInPeriod,
  scaleDaysToTotal,
  totalsByType,
  weekdaySpread,
  type ReportLeaveRequest,
} from "@/src/modules/reports/lib/leave-report-math";

function weekdays(from: string, to: string): { date: string; quantity: number }[] {
  const days = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push({ date: d.toISOString().slice(0, 10), quantity: 1 });
  }
  return days;
}

function request(partial: Partial<ReportLeaveRequest> & { startDate: string; endDate: string }): ReportLeaveRequest {
  const days = partial.days ?? weekdays(partial.startDate, partial.endDate);
  return {
    id: partial.id ?? `${partial.startDate}-${partial.leaveTypeId ?? "vac"}`,
    requestNumber: null,
    employeeId: partial.employeeId ?? "e1",
    employeeNumber: "E1",
    displayName: "Jane Doe",
    departmentName: "Finance",
    leaveTypeId: partial.leaveTypeId ?? "vac",
    isApproved: partial.isApproved ?? true,
    statusLabel: "Approved",
    approvedAt: null,
    approvedByName: null,
    totalDays: days.reduce((a, d) => a + d.quantity, 0),
    ...partial,
    days,
  };
}

const period = { from: "2026-04-01", to: "2027-03-31" };

describe("days in the period", () => {
  it("counts only the days inside the period for leave crossing its edge", () => {
    // 25 Mar (Wed) to 7 Apr (Tue) 2026: 10 weekdays, 5 of them in April.
    const row = requestInPeriod(request({ startDate: "2026-03-25", endDate: "2026-04-07" }), period, "2026-12-18");
    expect(row.totalDays).toBe(10);
    expect(row.daysInPeriod).toBe(5);
    expect(row.crossesEdge).toBe(true);
    expect(row.used).toBe(5);
  });

  it("splits used and booked ahead at today, and treats unapproved leave as booked", () => {
    const row = requestInPeriod(request({ startDate: "2026-12-14", endDate: "2026-12-25" }), period, "2026-12-18");
    expect(row.used).toBe(5);
    expect(row.booked).toBe(5);
    const pending = requestInPeriod(request({ startDate: "2026-05-04", endDate: "2026-05-05", isApproved: false }), period, "2026-12-18");
    expect(pending.used).toBe(0);
    expect(pending.booked).toBe(2);
  });

  it("keeps half days", () => {
    const row = requestInPeriod(request({ startDate: "2026-06-01", endDate: "2026-06-01", days: [{ date: "2026-06-01", quantity: 0.5 }] }), period, "2026-12-18");
    expect(row.daysInPeriod).toBe(0.5);
  });

  it("spreads an older request's total over its chargeable days", () => {
    expect(scaleDaysToTotal([{ date: "a", quantity: 1 }, { date: "b", quantity: 1 }, { date: "c", quantity: 0 }], 1)).toEqual([
      { date: "a", quantity: 0.5 },
      { date: "b", quantity: 0.5 },
    ]);
  });

  it("adds up per leave type", () => {
    const rows = [
      request({ startDate: "2026-05-04", endDate: "2026-05-08" }),
      request({ startDate: "2026-06-01", endDate: "2026-06-01", leaveTypeId: "sick" }),
      request({ startDate: "2026-07-06", endDate: "2026-07-07" }),
    ].map((r) => requestInPeriod(r, period, "2026-12-18"));
    const totals = totalsByType(rows);
    expect(totals.get("vac")).toMatchObject({ used: 7, requests: 2 });
    expect(totals.get("sick")).toMatchObject({ used: 1, requests: 1 });
  });
});

describe("periods and months", () => {
  it("lists months across a year boundary", () => {
    expect(monthKeysBetween("2026-11-15", "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });

  it("goes back a year, 29 February included", () => {
    expect(previousYearPeriod({ from: "2028-02-29", to: "2029-02-28" })).toEqual({ from: "2027-02-28", to: "2028-02-28" });
  });

  it("puts days in months, used and booked", () => {
    const rows = [request({ startDate: "2026-11-30", endDate: "2026-12-22" })].map((r) => requestInPeriod(r, period, "2026-12-18"));
    const { months, byType } = monthlyByType(rows, period, "2026-12-18");
    const cells = byType.get("vac")!;
    expect(cells[months.indexOf("2026-11")]).toEqual({ used: 1, booked: 0 });
    expect(cells[months.indexOf("2026-12")]).toEqual({ used: 14, booked: 2 });
  });

  it("works out the even pace to today", () => {
    const rows = [request({ startDate: "2026-04-06", endDate: "2026-04-10" })].map((r) => requestInPeriod(r, period, "2026-12-18"));
    const pace = paceSeries(rows, { from: "2026-04-01", to: "2026-04-30" }, "2026-04-15", 30);
    expect(pace.usedToday).toBe(5);
    expect(pace.elapsedDays).toBe(15);
    expect(pace.evenPaceToday).toBe(15);
  });
});

describe("frequency", () => {
  const holidays = new Set(["2026-06-19"]);

  it("joins leave across a weekend or holiday into one absence", () => {
    const rows = [
      request({ id: "a", startDate: "2026-06-18", endDate: "2026-06-18", leaveTypeId: "sick" }),
      // Friday 19 June is a holiday; Monday 22 continues the same absence.
      request({ id: "b", startDate: "2026-06-22", endDate: "2026-06-22", leaveTypeId: "sick" }),
      request({ id: "c", startDate: "2026-06-24", endDate: "2026-06-24", leaveTypeId: "sick" }),
    ].map((r) => requestInPeriod(r, period, "2026-12-18"));
    const absences = buildAbsences(rows, period, holidays);
    expect(absences.map((a) => a.requestIds)).toEqual([["a", "b"], ["c"]]);
    expect(absences[0]).toMatchObject({ start: "2026-06-18", end: "2026-06-22", days: 2 });
  });

  it("keeps types and people apart", () => {
    const rows = [
      request({ id: "a", startDate: "2026-06-15", endDate: "2026-06-15", leaveTypeId: "sick" }),
      request({ id: "b", startDate: "2026-06-16", endDate: "2026-06-16", leaveTypeId: "vac" }),
      request({ id: "c", startDate: "2026-06-17", endDate: "2026-06-17", leaveTypeId: "sick", employeeId: "e2" }),
    ].map((r) => requestInPeriod(r, period, "2026-12-18"));
    expect(buildAbsences(rows, period, holidays)).toHaveLength(3);
  });

  it("works out the figures and the Bradford score", () => {
    const rows = [
      request({ id: "1", startDate: "2026-05-04", endDate: "2026-05-04" }), // Monday
      request({ id: "2", startDate: "2026-06-03", endDate: "2026-06-03" }),
      request({ id: "3", startDate: "2026-07-01", endDate: "2026-07-03" }), // ends Friday
    ].map((r) => requestInPeriod(r, period, "2026-12-18"));
    const f = frequencyOf(buildAbsences(rows, period, new Set()), new Set());
    expect(f).toMatchObject({
      timesOff: 3,
      totalDays: 5,
      shortest: 1,
      longest: 3,
      oneDay: 2,
      oneDayShare: 67,
      bradford: 45,
      besideWeekendOrHoliday: 2,
      averageGap: 29,
    });
    expect(f.averageLength).toBeCloseTo(1.67);
    expect(lengthSpread(buildAbsences(rows, period, new Set())).map((b) => b.value)).toEqual([2, 1, 0, 0, 0]);
  });

  it("counts days by weekday", () => {
    const rows = [request({ startDate: "2026-05-04", endDate: "2026-05-12" })].map((r) => requestInPeriod(r, period, "2026-12-18"));
    expect(weekdaySpread(rows, period)).toEqual([2, 2, 1, 1, 1]);
  });
});

describe("Bradford bands", () => {
  it("places a score in its band", () => {
    expect(bradfordBand(10, DEFAULT_BRADFORD_BANDS).label).toBe("Low");
    expect(bradfordBand(125, DEFAULT_BRADFORD_BANDS).label).toBe("High");
  });

  it("falls back to the starting bands when stored ones don't make sense", () => {
    expect(parseBradfordBands([{ upTo: 50, label: "A" }, { upTo: 20, label: "B" }, { label: "C" }])).toBe(DEFAULT_BRADFORD_BANDS);
    expect(parseBradfordBands([{ upTo: 99, label: "Fine" }, { label: "Talk", tone: "danger" }])).toEqual([
      { upTo: 99, label: "Fine", tone: "neutral" },
      { upTo: null, label: "Talk", tone: "danger" },
    ]);
  });
});

describe("colour slots", () => {
  it("follow the organisation's order and fold the rest", () => {
    const slots = assignTypeSlots(["a", "b", "c", "d", "e", "f"].map((id) => ({ id })));
    expect([...slots.values()]).toEqual([0, 1, 2, 3, 4, -1]);
  });
});

describe("grouping by leave type", () => {
  it("follows the organisation's type order and adds each group's days", () => {
    const types = ["vac", "sick", "pers"].map((id, slot) => ({
      id, code: id.toUpperCase(), name: id, category: "OTHER", isPaid: true, slot,
    }));
    const rows = [
      { leaveTypeId: "pers", daysInPeriod: 1 },
      { leaveTypeId: "vac", daysInPeriod: 3 },
      { leaveTypeId: "gone", daysInPeriod: 2 },
      { leaveTypeId: "vac", daysInPeriod: 0.5 },
    ];
    const groups = groupByType(rows, types);
    expect(groups.map((g) => [g.typeId, g.days, g.rows.length])).toEqual([
      ["vac", 3.5, 2],
      ["pers", 1, 1],
      ["gone", 2, 1],
    ]);
    expect(groups[2]!.type).toBeUndefined();
  });
});
