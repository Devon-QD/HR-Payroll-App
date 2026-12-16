import { prisma } from "@/lib/prisma";
import type { DashboardSummary } from "@/src/core/dashboard/get-dashboard-summary";
import type { OperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/contract-probation";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { todayIsoDate } from "@/src/lib/today";
import {
  addDaysIso,
  annualOccurrence,
  buildComingUp,
  describeHeadcount,
  describePayroll,
  headcountAt,
  monthEndsBack,
  mondayOf,
  type ComingUpItem,
  type SpotlightMetric,
} from "@/src/core/dashboard/spotlight-model";

export type DashboardSpotlight = {
  metrics: SpotlightMetric[];
  comingUp: ComingUpItem[];
};

const POSTED_STATUSES = ["POSTED", "RECONCILED", "CLOSED"] as const;
const COMING_UP_DAYS = 30;

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * Everything the dashboard spotlight, its tiles and the Coming up card show.
 * Each part loads only for viewers who may see that area (the same checks as
 * the tiles had before), and all of it is scoped to the viewer's organisation.
 */
export async function getDashboardSpotlight(
  dashboard: OperationalHomeDashboard,
  summary: DashboardSummary,
): Promise<DashboardSpotlight> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { metrics: [], comingUp: [] };

  const today = todayIsoDate();
  const comingUpEnd = addDaysIso(today, COMING_UP_DAYS);
  const weekStart = mondayOf(today);
  const weekEnd = addDaysIso(weekStart, 6);
  const canSeeLeave = dashboard.canApproveLeave || dashboard.canViewLeave;
  const staffWhere = staffOnlyEmployeeWhere();

  const [employees, postedRuns, latestPeriod, weekLeave, contractEnds, holidays] =
    await Promise.all([
      summary.headcount
        ? prisma.employee.findMany({
            where: { organizationId, ...staffOnlyEmployeeWhere() },
            select: {
              hireDate: true,
              terminationDate: true,
              dateOfBirth: true,
              isArchived: true,
              employmentStatus: true,
              firstName: true,
              lastName: true,
              preferredName: true,
              id: true,
              department: { select: { name: true } },
            },
          })
        : Promise.resolve(null),
      summary.latestPayRun
        ? prisma.payRun.findMany({
            where: {
              organizationId,
              runKind: "REGULAR",
              status: { in: [...POSTED_STATUSES] },
            },
            orderBy: { createdAt: "desc" },
            take: 36,
            select: {
              totalGross: true,
              payrollPeriod: {
                select: { id: true, name: true, year: true, month: true },
              },
            },
          })
        : Promise.resolve(null),
      summary.latestPayRun
        ? prisma.payRun.findUnique({
            where: { id: summary.latestPayRun.id },
            select: { payrollPeriod: { select: { periodEnd: true } } },
          })
        : Promise.resolve(null),
      canSeeLeave
        ? prisma.leaveRequest.findMany({
            where: {
              organizationId,
              employee: staffWhere,
              status: "APPROVED",
              startDate: { lte: new Date(`${comingUpEnd}T23:59:59.999Z`) },
              endDate: { gte: new Date(`${weekStart}T00:00:00.000Z`) },
            },
            select: {
              id: true,
              employeeId: true,
              startDate: true,
              endDate: true,
              leaveType: { select: { name: true } },
              employee: { select: { firstName: true, lastName: true, preferredName: true } },
            },
          })
        : Promise.resolve(null),
      dashboard.canViewContracts
        ? prisma.employmentContract.findMany({
            where: {
              isCurrent: true,
              endDate: { gte: new Date(`${today}T00:00:00.000Z`) },
              employee: { ...staffWhere, organizationId },
            },
            select: { endDate: true },
            orderBy: { endDate: "asc" },
            take: 200,
          })
        : Promise.resolve(null),
      prisma.organizationHoliday.findMany({
        where: { organizationId, isActive: true },
        select: { id: true, name: true, holidayDate: true, isRecurring: true },
      }),
    ]);

  const metrics: SpotlightMetric[] = [];

  if (summary.headcount && employees) {
    const rows = employees.map((employee) => ({
      hireDate: iso(employee.hireDate),
      terminationDate: employee.terminationDate ? iso(employee.terminationDate) : null,
      isArchived: employee.isArchived,
    }));
    const months = monthEndsBack(today, 6);
    const trend = months.map((month) => ({
      label: month.label,
      value: headcountAt(rows, month.end),
    }));
    const active = employees.filter(
      (employee) =>
        !employee.isArchived &&
        (employee.employmentStatus === "ACTIVE" || employee.employmentStatus === "ON_LEAVE"),
    );
    const byDepartment = new Map<string, number>();
    for (const employee of active) {
      const name = employee.department?.name;
      if (name) byDepartment.set(name, (byDepartment.get(name) ?? 0) + 1);
    }
    const largest = [...byDepartment.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
    const year = today.slice(0, 4);
    const joined = rows.filter((row) => row.hireDate.startsWith(year) && row.hireDate <= today).length;
    const left = rows.filter(
      (row) => row.terminationDate?.startsWith(year) && row.terminationDate <= today,
    ).length;
    const count = summary.headcount.employees;
    metrics.push({
      key: "people",
      title: "Active people",
      value: String(count),
      hint: "Staff",
      tone: "default",
      href: "/people",
      eyebrow: "Active people",
      headline: `${count} staff`,
      summary: describeHeadcount({ joined, left, largest }),
      linkLabel: "Open people",
      trend,
      trendLabel: "Staff at the end of each of the last six months",
    });
  }

  if (summary.latestPayRun) {
    const run = summary.latestPayRun;
    const byPeriod = new Map<string, { label: string; order: number; gross: number }>();
    for (const posted of postedRuns ?? []) {
      const period = posted.payrollPeriod;
      const entry = byPeriod.get(period.id) ?? {
        label: period.name,
        order: period.year * 100 + (period.month ?? 0),
        gross: 0,
      };
      entry.gross += Number(posted.totalGross);
      byPeriod.set(period.id, entry);
    }
    const posted = [...byPeriod.values()].sort((a, b) => a.order - b.order).slice(-6);
    const periodEnd = latestPeriod?.payrollPeriod.periodEnd
      ? iso(latestPeriod.payrollPeriod.periodEnd)
      : null;
    const status = titleCase(run.status);
    metrics.push({
      key: "payroll",
      title: "Latest pay run",
      value: run.periodName,
      hint: `${run.runNumber} · ${status}`,
      tone: run.status === "DRAFT" ? "warning" : "default",
      href: `/payroll/runs/${run.id}`,
      eyebrow: `Pay run · ${run.runNumber}`,
      headline: run.periodName,
      summary: describePayroll({ status: run.status, periodEnd, today, posted }),
      linkLabel: "Open pay run",
      trend: posted.map((entry) => ({
        label: entry.label,
        value: Math.round(entry.gross),
      })),
      trendLabel: "Gross pay of the last posted pay periods",
    });
  }

  if (canSeeLeave) {
    const days = [0, 1, 2, 3, 4].map((offset) => addDaysIso(weekStart, offset));
    const trend = days.map((day) => {
      const out = new Set(
        (weekLeave ?? [])
          .filter((leave) => iso(leave.startDate) <= day && iso(leave.endDate) >= day)
          .map((leave) => leave.employeeId),
      );
      return {
        label: new Intl.DateTimeFormat("en-TT", { weekday: "short", timeZone: "UTC" }).format(
          new Date(`${day}T12:00:00Z`),
        ),
        value: out.size,
      };
    });
    const booked = new Set((weekLeave ?? []).map((leave) => leave.employeeId)).size;
    const pending = dashboard.pendingLeaveCount;
    const onLeave = dashboard.currentlyOnLeaveCount;
    // Only for people who decide leave; for anyone else it would always say 0.
    if (dashboard.canApproveLeave) {
      metrics.push({
        key: "leave",
        title: "Leave awaiting you",
        value: String(pending),
        hint: pending === 0 ? "Nothing to approve" : pending === 1 ? "1 to approve" : `${pending} to approve`,
        tone: pending > 0 ? "warning" : "default",
        href: "/people/leave",
        eyebrow: "Leave",
        headline: pending === 0 ? "Nothing to approve" : `${pending} to approve`,
        summary:
          pending === 0
            ? "No leave is waiting for you."
            : `${pending} ${pending === 1 ? "request is" : "requests are"} waiting for approval.`,
        linkLabel: "Open leave",
        trend,
        trendLabel: "People on approved leave each weekday this week",
      });
    }
    metrics.push({
      key: "on-leave",
      title: "On leave today",
      value: String(onLeave),
      hint: onLeave === 0 ? "Everyone is in" : onLeave === 1 ? "1 person out" : `${onLeave} people out`,
      tone: "default",
      href: "/people/leave?view=on-leave",
      eyebrow: "Leave",
      headline: onLeave === 0 ? "Everyone is in" : onLeave === 1 ? "1 person is out" : `${onLeave} people are out`,
      summary: `${onLeave === 0 ? "Nobody is" : onLeave === 1 ? "1 person is" : `${onLeave} people are`} on leave today, and ${
        booked === 1 ? "1 person has" : `${booked} people have`
      } approved leave this week.`,
      linkLabel: "See who is out",
      trend,
      trendLabel: "People on approved leave each weekday this week",
    });
  }

  if (dashboard.canViewContracts) {
    const soon = dashboard.probationsEnding.filter((row) => row.daysUntilEnd <= PROBATION_WARNING_DAYS);
    const overdue = soon.filter((row) => row.daysUntilEnd < 0);
    const urgent = soon.filter((row) => row.daysUntilEnd <= 7);
    const first = soon[0] ?? dashboard.probationsEnding[0] ?? null;
    const probationSummary =
      overdue.length > 0
        ? `${joinNames(overdue.map((row) => row.employeeName))} ${overdue.length === 1 ? "has" : "have"} passed the end of probation — record a decision.`
      : urgent.length > 0
        ? `${joinNames(urgent.map((row) => row.employeeName))} ${urgent.length === 1 ? "ends" : "end"} within 7 days — confirm or extend.`
        : first
          ? `Next: ${first.employeeName} on ${formatShort(first.probationEndDate)} — confirm or extend.`
          : "No probation periods are running.";
    const buckets = [0, 1, 2, 3, 4, 5].map((index) => {
      const from = index * 15;
      const to = from + 15;
      return {
        label: `${from}–${to} days`,
        value: dashboard.probationsEnding.filter(
          (row) => row.daysUntilEnd >= from && row.daysUntilEnd < to,
        ).length,
      };
    });
    metrics.push({
      key: "probation",
      title: "Probation ending",
      value: String(dashboard.probationsEndingSoonCount),
      hint: overdue.length > 0 ? `${overdue.length} past the end date` : urgent.length > 0 ? `${urgent.length} within 7 days` : `Next ${PROBATION_WARNING_DAYS} days`,
      tone: urgent.length > 0 ? "danger" : dashboard.probationsEndingSoonCount > 0 ? "warning" : "default",
      href: "/contracts",
      eyebrow: "Probation",
      headline:
        dashboard.probationsEndingSoonCount === 0
          ? "None ending soon"
          : `${dashboard.probationsEndingSoonCount} to decide`,
      summary: probationSummary,
      linkLabel: "Review probations",
      trend: buckets,
      trendLabel: "Probation periods ending in each 15-day window over the next 90 days",
    });

    const ends = (contractEnds ?? []).map((row) => iso(row.endDate!));
    const nextBeyond = ends.find((date) => date > addDaysIso(today, 90)) ?? null;
    const months = monthEndsBack(addDaysIso(today, 31 * 5), 6);
    let previousEnd = addDaysIso(today, -1);
    const contractTrend = months.map((month) => {
      const value = ends.filter((date) => date > previousEnd && date <= month.end).length;
      previousEnd = month.end;
      return { label: month.label, value };
    });
    const count = dashboard.contractsExpiringCount;
    metrics.push({
      key: "contracts",
      title: "Contracts ending",
      value: String(count),
      hint:
        dashboard.contractsExpiringUrgentCount > 0
          ? `${dashboard.contractsExpiringUrgentCount} within 30 days`
          : "Next 90 days",
      tone: dashboard.contractsExpiringUrgentCount > 0 ? "danger" : "default",
      href: "/contracts",
      eyebrow: "Contracts",
      headline: count === 0 ? "All clear" : `${count} ending`,
      summary:
        count === 0
          ? `No contracts end in the next 90 days.${nextBeyond ? ` The next one ends ${formatShort(nextBeyond)}.` : ""}`
          : `${count} ${count === 1 ? "contract ends" : "contracts end"} in the next 90 days${
              dashboard.contractsExpiringUrgentCount > 0
                ? `, ${dashboard.contractsExpiringUrgentCount} within 30 days`
                : ""
            }.`,
      linkLabel: "Open contracts",
      trend: contractTrend,
      trendLabel: "Contracts ending in each of the next six months",
    });
  }

  const personName = (employee: {
    firstName: string;
    lastName: string;
    preferredName: string | null;
  }) => `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim();

  // Personal dates only for those allowed to see them, not every directory viewer.
  const activeForOccasions = (dashboard.canViewOccasions ? (employees ?? []) : []).filter(
    (employee) =>
      !employee.isArchived &&
      (employee.employmentStatus === "ACTIVE" || employee.employmentStatus === "ON_LEAVE"),
  );

  const starters = (employees ?? [])
    .filter((employee) => {
      const hire = iso(employee.hireDate);
      return hire > today && hire <= comingUpEnd;
    })
    .map((employee) => ({
      id: employee.id,
      name: personName(employee),
      date: iso(employee.hireDate),
    }));

  const leavers = (employees ?? [])
    .filter((employee) => {
      if (!employee.terminationDate) return false;
      const last = iso(employee.terminationDate);
      return last >= today && last <= comingUpEnd;
    })
    .map((employee) => ({
      id: employee.id,
      name: personName(employee),
      date: iso(employee.terminationDate!),
    }));

  const birthdays = activeForOccasions.flatMap((employee) => {
    if (!employee.dateOfBirth) return [];
    const date = annualOccurrence(iso(employee.dateOfBirth), today);
    if (date < today || date > comingUpEnd) return [];
    return [{ id: employee.id, name: personName(employee), date }];
  });

  const anniversaries = activeForOccasions.flatMap((employee) => {
    const hire = iso(employee.hireDate);
    const date = annualOccurrence(hire, today);
    const years = Number(date.slice(0, 4)) - Number(hire.slice(0, 4));
    if (years < 1 || date < today || date > comingUpEnd) return [];
    return [{ id: employee.id, name: personName(employee), date, years }];
  });

  const away = (weekLeave ?? []).flatMap((leave) => {
    const start = iso(leave.startDate);
    const end = iso(leave.endDate);
    if (end < today || start > comingUpEnd) return [];
    return [
      {
        id: leave.id,
        employeeId: leave.employeeId,
        name: personName(leave.employee),
        date: start < today ? today : start,
        endDate: end,
        detail: leave.leaveType.name,
        href: `/people/leave/${leave.id}`,
      },
    ];
  });

  const comingUp = buildComingUp({
    // The card scrolls, so show the whole window instead of stopping at 12.
    limit: 100,
    today,
    end: comingUpEnd,
    holidays: holidays.map((holiday) => ({
      id: holiday.id,
      name: holiday.name,
      date: iso(holiday.holidayDate),
      isRecurring: holiday.isRecurring,
    })),
    // Probation endings, and contract ends already listed under Needs you,
    // stay in that list. Coming up keeps holidays, starters and the rest.
    contracts: [],
    starters,
    leavers,
    away,
    birthdays,
    anniversaries,
    tasks: dashboard.myLifecycleTasks ?? [],
    payPeriod:
      summary.latestPayRun &&
      latestPeriod?.payrollPeriod.periodEnd &&
      !(POSTED_STATUSES as readonly string[]).includes(summary.latestPayRun.status)
        ? {
            id: summary.latestPayRun.id,
            name: summary.latestPayRun.periodName,
            date: iso(latestPeriod.payrollPeriod.periodEnd),
          }
        : null,
  });

  return { metrics, comingUp };
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

function formatShort(isoDate: string): string {
  return new Intl.DateTimeFormat("en-TT", {
    day: "numeric",
    month: "short",
    year: isoDate.slice(0, 4) === todayIsoDate().slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate.slice(0, 10)}T12:00:00Z`));
}
