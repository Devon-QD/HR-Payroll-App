/**
 * Pay engine: approved hours for a pay period, with the public holidays from
 * the shared holiday list and the overtime rules. Used by the payslip
 * builder (and so by every pay run) and the hours screen.
 */
import { prisma } from "@/lib/prisma";
import { holidaysInYear } from "@/src/modules/hr/lib/tt-public-holidays";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import { monthPeriodKey } from "@/src/modules/payroll/lib/hours-pay";
import { weekStart } from "@/src/modules/payroll/lib/overtime-engine";
import type { OvertimeVersion } from "@/src/modules/payroll/lib/overtime-rules";
import { paidLeaveDays, type LeaveDay } from "@/src/modules/payroll/lib/time-off-pay";

export type PeriodHours = {
  periodKey: string;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | null;
  /** Approved hours in the period (empty unless approved). */
  days: Array<{ date: string; hours: number; publicHoliday: string | null }>;
  /** Approved days of last month's sheet in the same week as this period's first days. */
  contextDays: Array<{ date: string; hours: number; publicHoliday: string | null }>;
  /** Approved paid leave in the period, counted as leave counts it. */
  leave: LeaveDay[];
  /** Public holidays in the period, from the shared list. */
  holidays: Array<{ date: string; name: string }>;
};

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Public holidays between two days, "YYYY-MM-DD" → name, from the one shared list. */
export async function holidayNames(organizationId: string, from: string, to: string): Promise<Map<string, string>> {
  const records = await prisma.organizationHoliday.findMany({
    where: { organizationId, isActive: true },
    select: { id: true, holidayDate: true, name: true, isRecurring: true },
  });
  const rows = records.map((record) => ({ ...record, holidayDate: iso(record.holidayDate) }));
  const names = new Map<string, string>();
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    for (const holiday of holidaysInYear(rows, year)) {
      if (holiday.date >= from && holiday.date <= to && !names.has(holiday.date)) names.set(holiday.date, holiday.name);
    }
  }
  return names;
}

export async function loadPeriodHours(input: {
  organizationId: string;
  employeeIds: readonly string[];
  periodStart: Date;
  periodEnd: Date;
}): Promise<{ byEmployee: Map<string, PeriodHours>; overtime: OvertimeVersion[] }> {
  const periodKey = monthPeriodKey(input.periodStart);
  const start = iso(input.periodStart);
  const end = iso(input.periodEnd);
  // Days before the period that share a week with its first days.
  const contextFrom = weekStart(start);
  const previousKey = monthPeriodKey(new Date(Date.parse(`${start}T00:00:00Z`) - 86_400_000));
  const ids = [...new Set(input.employeeIds)];
  const [sheets, previous, holidays, { versions }, leaveRequests] = await Promise.all([
    prisma.timeSheet.findMany({
      where: { organizationId: input.organizationId, employeeId: { in: ids }, periodKey },
      select: { employeeId: true, status: true, entries: { select: { date: true, hours: true } } },
    }),
    contextFrom < start
      ? prisma.timeSheet.findMany({
          where: { organizationId: input.organizationId, employeeId: { in: ids }, periodKey: previousKey, status: "APPROVED" },
          select: { employeeId: true, entries: { where: { date: { gte: new Date(`${contextFrom}T00:00:00Z`) } }, select: { date: true, hours: true } } },
        })
      : Promise.resolve([]),
    holidayNames(input.organizationId, contextFrom < start ? contextFrom : start, end),
    getOvertimeRules(input.organizationId),
    prisma.leaveRequest.findMany({
      where: {
        organizationId: input.organizationId,
        employeeId: { in: ids },
        status: "APPROVED",
        leaveType: { isPaid: true },
        startDate: { lte: input.periodEnd },
        endDate: { gte: input.periodStart },
      },
      select: {
        employeeId: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        leaveType: { select: { name: true, unit: true, category: true } },
      },
    }),
  ]);
  // Leave can start before the period: its days are counted from its own start.
  const leaveFrom = leaveRequests.reduce((min, request) => (iso(request.startDate) < min ? iso(request.startDate) : min), start);
  const leaveTo = leaveRequests.reduce((max, request) => (iso(request.endDate) > max ? iso(request.endDate) : max), end);
  const leaveHolidays = leaveFrom < start || leaveTo > end ? await holidayNames(input.organizationId, leaveFrom, leaveTo) : holidays;
  const periodHolidays = [...holidays.entries()].filter(([date]) => date >= start && date <= end).map(([date, name]) => ({ date, name }));
  const toDays = (entries: Array<{ date: Date; hours: { toString(): string } }>) =>
    entries
      .map((entry) => ({ date: iso(entry.date), hours: Number(entry.hours.toString()), publicHoliday: holidays.get(iso(entry.date)) ?? null }))
      .sort((a, b) => a.date.localeCompare(b.date));
  const contextBy = new Map(previous.map((sheet) => [sheet.employeeId, toDays(sheet.entries).filter((day) => day.date < start)]));
  const byEmployee = new Map<string, PeriodHours>();
  for (const id of ids) {
    const sheet = sheets.find((row) => row.employeeId === id) ?? null;
    byEmployee.set(id, {
      periodKey,
      status: sheet?.status ?? null,
      days: sheet?.status === "APPROVED" ? toDays(sheet.entries).filter((day) => day.date >= start && day.date <= end) : [],
      contextDays: contextBy.get(id) ?? [],
      leave: paidLeaveDays(
        leaveRequests
          .filter((request) => request.employeeId === id)
          .map((request) => ({
            startDate: iso(request.startDate),
            endDate: iso(request.endDate),
            quantity: Number(request.requestedQuantity.toString()),
            unit: request.leaveType.unit,
            name: request.leaveType.name,
            category: request.leaveType.category,
          })),
        [...leaveHolidays.keys()],
        start,
        end,
      ),
      holidays: periodHolidays,
    });
  }
  return { byEmployee, overtime: versions };
}
