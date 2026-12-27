/**
 * Pay engine: the hours screen. Who is paid by the day or the hour in a
 * month, how far their hours have got, and one person's month in full.
 */
import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { prisma } from "@/lib/prisma";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { userNames } from "@/src/lib/user-names";
import { getLeaveIdsWithoutPay } from "@/src/modules/hr/data/leave-event-access";
import { holidayNames, loadPeriodHours } from "@/src/modules/payroll/data/get-period-hours";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import type { HoursSegment } from "@/src/modules/payroll/lib/hours-pay";
import type { OvertimeVersion } from "@/src/modules/payroll/lib/overtime-rules";
import type { LeaveDay } from "@/src/modules/payroll/lib/time-off-pay";
import { parsePayBasis, type PayBasis } from "@/src/modules/payroll/lib/pay-basis";
import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import {
  effectiveContractEnd,
  employmentContractsOverlappingPeriodWhere,
  toSalarySteps,
} from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { monthDays, sheetSegments, type SheetContract } from "@/src/modules/payroll/lib/time-sheet-rules";

export type TimeSheetStatusKey = "NONE" | "DRAFT" | "SUBMITTED" | "APPROVED";

const iso = (date: Date) => date.toISOString().slice(0, 10);

export function monthBounds(periodKey: string) {
  const bounds = buildMonthlyPeriodBounds(periodKey);
  if (!bounds) return null;
  return {
    periodKey,
    name: bounds.name,
    periodStart: new Date(`${periodKey}-01T00:00:00.000Z`),
    periodEnd: new Date(`${monthDays(periodKey).at(-1)}T00:00:00.000Z`),
  };
}

const contractSelect = {
  id: true,
  employeeId: true,
  status: true,
  payBasis: true,
  startDate: true,
  endDate: true,
  terminationDate: true,
  baseSalary: true,
  standardHoursPerDay: true,
  overtimePaid: true,
  salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
  jobTitle: true,
  position: { select: { title: true } },
  jobDescription: { select: { title: true } },
} as const;

/** Contracts that may pay hours in the month, by person. */
export async function loadSheetContracts(organizationId: string, employeeIds: readonly string[], periodKey: string) {
  const bounds = monthBounds(periodKey);
  if (!bounds) return new Map<string, SheetContract[]>();
  const rows = await prisma.employmentContract.findMany({
    where: {
      ...employmentContractsOverlappingPeriodWhere({ in: [...employeeIds] }, bounds.periodStart, bounds.periodEnd),
      employee: { organizationId },
    },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    select: contractSelect,
  });
  const byEmployee = new Map<string, SheetContract[]>();
  for (const row of rows) {
    const end = effectiveContractEnd(row);
    const list = byEmployee.get(row.employeeId) ?? [];
    list.push({
      id: row.id,
      status: row.status,
      payBasis: parsePayBasis(row.payBasis) as PayBasis,
      startDate: iso(row.startDate),
      lastDay: end ? iso(end) : null,
      baseSalary: row.baseSalary == null ? null : Number(row.baseSalary.toString()),
      salarySteps: toSalarySteps(row.salarySteps),
      standardHoursPerDay: row.standardHoursPerDay == null ? null : Number(row.standardHoursPerDay.toString()),
      overtimePaid: row.overtimePaid,
      jobTitle: row.jobDescription?.title?.trim() || row.position?.title?.trim() || row.jobTitle,
    });
    byEmployee.set(row.employeeId, list);
  }
  return byEmployee;
}

/** The regular pay run that already paid this person for the month, if posted. */
export async function postedRunFor(organizationId: string, employeeId: string, periodKey: string): Promise<string | null> {
  const slip = await prisma.payslip.findFirst({
    where: {
      organizationId,
      employeeId,
      status: "POSTED",
      payrollPeriod: { periodKey },
      payRun: { runKind: "REGULAR" },
    },
    select: { payRun: { select: { runNumber: true } } },
  });
  return slip?.payRun.runNumber ?? null;
}

export type HoursMonthRow = {
  employeeId: string;
  name: string;
  number: string;
  basis: Exclude<PayBasis, "SALARIED">;
  status: TimeSheetStatusKey;
  totalHours: number;
  steps: DidStep[];
};

/** Everyone paid by the day or the hour for some of the month. */
export async function getHoursMonth(organizationId: string, periodKey: string): Promise<HoursMonthRow[]> {
  const bounds = monthBounds(periodKey);
  if (!bounds) return [];
  const contracts = await prisma.employmentContract.findMany({
    where: {
      employee: { organizationId, isArchived: false },
      payBasis: { in: ["DAILY", "HOURLY"] },
      status: { in: ["ACTIVE", "SUPERSEDED", "EXPIRED", "TERMINATED"] },
      startDate: { lte: bounds.periodEnd },
      OR: [{ endDate: null }, { endDate: { gte: bounds.periodStart } }],
    },
    orderBy: { startDate: "desc" },
    select: {
      payBasis: true,
      terminationDate: true,
      employee: { select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true } },
    },
  });
  const people = new Map<string, (typeof contracts)[number]>();
  for (const row of contracts) {
    if (row.terminationDate && row.terminationDate < bounds.periodStart) continue;
    if (!people.has(row.employee.id)) people.set(row.employee.id, row);
  }
  const sheets = await prisma.timeSheet.findMany({
    where: { organizationId, periodKey, employeeId: { in: [...people.keys()] } },
    select: {
      employeeId: true,
      status: true,
      submittedById: true,
      submittedAt: true,
      approvedById: true,
      approvedAt: true,
      entries: { select: { hours: true } },
    },
  });
  const names = await userNames(sheets.flatMap((sheet) => [sheet.submittedById, sheet.approvedById]));
  const sheetBy = new Map(sheets.map((sheet) => [sheet.employeeId, sheet]));
  return [...people.values()]
    .map((row) => {
      const sheet = sheetBy.get(row.employee.id);
      const name = `${row.employee.preferredName?.trim() || row.employee.firstName} ${row.employee.lastName}`.trim();
      return {
        employeeId: row.employee.id,
        name,
        number: row.employee.employeeNumber,
        basis: row.payBasis as HoursMonthRow["basis"],
        status: (sheet?.status ?? "NONE") as TimeSheetStatusKey,
        totalHours: (sheet?.entries ?? []).reduce((sum, entry) => sum + Number(entry.hours.toString()), 0),
        steps: sheet
          ? didSteps(names, [
              { action: "Submitted", userId: sheet.submittedById, at: sheet.submittedAt },
              { action: "Approved", userId: sheet.approvedById, at: sheet.approvedAt },
            ])
          : [],
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type TimeSheetDetail = {
  periodKey: string;
  monthName: string;
  employee: { id: string; name: string; number: string };
  status: TimeSheetStatusKey;
  returnNote: string | null;
  steps: DidStep[];
  submittedById: string | null;
  days: Array<{
    date: string;
    hours: number;
    /** A daily or hourly contract covers the day. */
    workable: boolean;
    normalHours: number;
    holiday: string | null;
    leave: string | null;
  }>;
  segments: HoursSegment[];
  contracts: SheetContract[];
  contextDays: Array<{ date: string; hours: number; publicHoliday: string | null }>;
  /** Approved paid leave, paid as normal days. */
  paidLeave: LeaveDay[];
  holidays: Array<{ date: string; name: string }>;
  leaveDayHours: { hours: number; weeks: number } | null;
  overtime: OvertimeVersion[];
  /** A day over this many hours asks to be confirmed (Pay rules). */
  longDayHours: number;
  postedRun: string | null;
};

export async function getTimeSheetDetail(organizationId: string, employeeId: string, periodKey: string): Promise<TimeSheetDetail | null> {
  const bounds = monthBounds(periodKey);
  if (!bounds) return null;
  // board-allowed: the hours screen opens anyone payroll pays.
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
      leaveRequests: {
        where: { status: leaveCountsForPayWhere(), startDate: { lte: bounds.periodEnd }, endDate: { gte: bounds.periodStart } },
        select: { id: true, startDate: true, endDate: true, leaveType: { select: { name: true, isPaid: true } } },
      },
    },
  });
  if (!employee) return null;
  const withoutPay = await getLeaveIdsWithoutPay([employeeId]);
  const [contractsBy, sheet, holidays, { versions }, context, postedRun] = await Promise.all([
    loadSheetContracts(organizationId, [employeeId], periodKey),
    prisma.timeSheet.findUnique({
      where: { employeeId_periodKey: { employeeId, periodKey } },
      select: {
        status: true,
        returnNote: true,
        submittedById: true,
        submittedAt: true,
        approvedById: true,
        approvedAt: true,
        entries: { select: { date: true, hours: true } },
      },
    }),
    holidayNames(organizationId, iso(bounds.periodStart), iso(bounds.periodEnd)),
    getOvertimeRules(organizationId),
    loadPeriodHours({ organizationId, employeeIds: [employeeId], periodStart: bounds.periodStart, periodEnd: bounds.periodEnd }),
    postedRunFor(organizationId, employeeId, periodKey),
  ]);
  const longDayHours = payRulesOn((await getPayRules(organizationId)).versions, `${periodKey}-01`).longDayHours;
  const contracts = contractsBy.get(employeeId) ?? [];
  const segments = sheetSegments(contracts, periodKey);
  const hoursBy = new Map((sheet?.entries ?? []).map((entry) => [iso(entry.date), Number(entry.hours.toString())]));
  const names = await userNames([sheet?.submittedById, sheet?.approvedById]);
  const leaveOn = (day: string) => {
    const request = employee.leaveRequests.find((entry) => iso(entry.startDate) <= day && iso(entry.endDate) >= day);
    return request ? `${request.leaveType.isPaid && !withoutPay.has(request.id) ? "Paid" : "Unpaid"}: ${request.leaveType.name}` : null;
  };
  return {
    periodKey,
    monthName: bounds.name,
    employee: {
      id: employee.id,
      name: `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim(),
      number: employee.employeeNumber,
    },
    status: (sheet?.status ?? "NONE") as TimeSheetStatusKey,
    returnNote: sheet?.returnNote ?? null,
    submittedById: sheet?.submittedById ?? null,
    steps: sheet
      ? didSteps(names, [
          { action: "Submitted", userId: sheet.submittedById, at: sheet.submittedAt },
          { action: "Approved", userId: sheet.approvedById, at: sheet.approvedAt },
        ])
      : [],
    days: monthDays(periodKey).map((date) => {
      const segment = segments.find((entry) => entry.startDate <= date && entry.endDate >= date);
      return {
        date,
        hours: hoursBy.get(date) ?? 0,
        workable: segment != null,
        normalHours: segment?.hoursPerDay ?? 8,
        holiday: holidays.get(date) ?? null,
        leave: leaveOn(date),
      };
    }),
    segments,
    contracts,
    contextDays: context.byEmployee.get(employeeId)?.contextDays ?? [],
    paidLeave: context.byEmployee.get(employeeId)?.leave ?? [],
    holidays: context.byEmployee.get(employeeId)?.holidays ?? [],
    leaveDayHours: context.byEmployee.get(employeeId)?.leaveDayHours ?? null,
    overtime: versions,
    longDayHours,
    postedRun,
  };
}
