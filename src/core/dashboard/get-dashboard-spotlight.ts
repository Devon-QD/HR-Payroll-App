import { prisma } from "@/lib/prisma";
import type { DashboardSummary } from "@/src/core/dashboard/get-dashboard-summary";
import { attachPersonPhotos } from "@/src/core/dashboard/attach-person-photos";
import type { OperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { probationWaitingWhere } from "@/src/core/dashboard/home-lists";
import {
  awayInWeek,
  daysFrom,
  headcountGraph,
  leaveWaitingGraph,
  leaveWeekGraph,
  payrollGraph,
  shortPeriodName,
  timelineGraph,
  TIMELINE_DAYS,
} from "@/src/core/dashboard/number-graphs";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { getPrivateLeaveTypeIds, PRIVATE_LEAVE_TYPE } from "@/src/modules/hr/data/leave-event-access";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { todayIsoDate } from "@/src/lib/today";
import { expiringListHref, expiryTitle, whoSeesDocument } from "@/src/modules/hr/lib/document-expiry";
import {
  addDaysIso,
  annualOccurrence,
  buildComingUp,
  describeHeadcount,
  describePayroll,
  headcountAt,
  joinNames,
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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COMING_UP_DAYS = 30;
/** The shared colour of a leave type. */
function leaveColour(type: { name: string; code: string; category: string; colour: string | null }): string {
  return resolveLeaveDisplayColour({
    leaveTypeCategory: type.category,
    leaveTypeColour: type.colour,
    leaveTypeCode: type.code,
    leaveTypeName: type.name,
  });
}

/** Contracts ending this soon are urgent, the same line as the card's own count. */
const CONTRACT_SOON_DAYS = 30;

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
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
  const canSeeLeave = dashboard.canApproveLeave || dashboard.canViewLeave;
  const staffWhere = staffOnlyEmployeeWhere();

  const [employees, postedRuns, latestPeriod, leaveRows, contractEnds, probations, holidays] =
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
            },
          })
        : Promise.resolve(null),
      summary.latestPayRun
        ? prisma.payRun.findMany({
            where: {
              organizationId,
              // Off-cycle pay counts in its month's gross too.
              runKind: { in: ["REGULAR", "OFF_CYCLE"] },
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
              leaveTypeId: true,
              leaveType: { select: { name: true, code: true, category: true, colour: true } },
              employee: { select: { firstName: true, lastName: true, preferredName: true } },
            },
          })
        : Promise.resolve(null),
      dashboard.canViewContracts
        ? prisma.employmentContract.findMany({
            where: {
              isCurrent: true,
              endDate: {
                gte: new Date(`${today}T00:00:00.000Z`),
                lte: new Date(`${addDaysIso(today, TIMELINE_DAYS)}T23:59:59.999Z`),
              },
              employee: { ...staffWhere, organizationId },
            },
            select: { endDate: true, employee: { select: { firstName: true, lastName: true } } },
            orderBy: { endDate: "asc" },
            take: 200,
          })
        : Promise.resolve(null),
      dashboard.canViewContracts
        ? prisma.employmentContract.findMany({
            where: probationWaitingWhere(organizationId),
            select: { probationEndDate: true, employee: { select: { firstName: true, lastName: true } } },
            orderBy: { probationEndDate: "asc" },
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
    const year = today.slice(0, 4);
    const joined = rows.filter((row) => row.hireDate.startsWith(year) && row.hireDate <= today).length;
    const left = rows.filter(
      (row) => row.terminationDate?.startsWith(year) && row.terminationDate <= today,
    ).length;
    // On the list as active before their first day, so the card's figure can be above the graph.
    const startingLater = employees.filter(
      (employee) =>
        !employee.isArchived &&
        (employee.employmentStatus === "ACTIVE" || employee.employmentStatus === "ON_LEAVE") &&
        iso(employee.hireDate) > today,
    ).length;
    const count = summary.headcount.employees;
    metrics.push({
      key: "people",
      title: "Active people",
      value: String(count),
      tone: "default",
      href: "/people",
      summary: describeHeadcount({ joined, left, startingLater }),
      graph: headcountGraph(trend, startingLater),
    });
  }

  if (summary.latestPayRun) {
    const run = summary.latestPayRun;
    const byPeriod = new Map<string, { label: string; month: string | null; order: number; gross: number }>();
    for (const posted of postedRuns ?? []) {
      const period = posted.payrollPeriod;
      const entry = byPeriod.get(period.id) ?? {
        label: period.name,
        month: period.month ? MONTHS[period.month - 1]! : null,
        order: period.year * 100 + (period.month ?? 0),
        gross: 0,
      };
      entry.gross += Number(posted.totalGross);
      byPeriod.set(period.id, entry);
    }
    const posted = [...byPeriod.values()].sort((a, b) => a.order - b.order);
    const periodEnd = latestPeriod?.payrollPeriod.periodEnd
      ? iso(latestPeriod.payrollPeriod.periodEnd)
      : null;
    metrics.push({
      key: "payroll",
      title: "Latest pay run",
      value: shortPeriodName(run.periodName),
      tone: "default",
      href: `/payroll/runs/${run.id}`,
      summary: describePayroll({ status: run.status, periodName: run.periodName, periodEnd, today, posted }),
      graph: payrollGraph(posted, 6),
    });
  }

  if (canSeeLeave) {
    // Leave given for an event reads only "Leave" to anyone but HR.
    const hiddenTypes = (await getUserCapabilities())?.can("leave.manage") ? new Set<string>() : await getPrivateLeaveTypeIds(organizationId);
    const leave = (leaveRows ?? []).map((row) => {
      const type = hiddenTypes.has(row.leaveTypeId) ? PRIVATE_LEAVE_TYPE : row.leaveType;
      return {
        employeeId: row.employeeId,
        name: personName(row.employee),
        startDate: iso(row.startDate),
        endDate: iso(row.endDate),
        leaveType: type.name,
        colour: leaveColour(type),
      };
    });
    const booked = awayInWeek(leave, weekStart);
    const pending = dashboard.pendingLeaveCount;
    const only = dashboard.pendingLeaveForMe[0];
    const onLeave = dashboard.currentlyOnLeaveCount;
    // Only for people who decide leave; for anyone else it would always say 0.
    if (dashboard.canApproveLeave) {
      const waiting = await attachPersonPhotos(
        dashboard.pendingLeaveForMe.map((row) => ({
          employeeId: row.employeeId,
          name: row.employeeName,
          when: formatRange(row.startDate, row.endDate),
          detail: row.leaveTypeName,
        })),
        await getUserCapabilities(),
      );
      metrics.push({
        key: "leave",
        title: "Leave awaiting you",
        value: String(pending),
        tone: "default",
        href: "/people/leave",
        summary:
          pending === 0
            ? "No leave is waiting for you."
            : pending === 1 && only
              ? `${only.employeeName}, ${formatRange(only.startDate.slice(0, 10), only.endDate.slice(0, 10))}.`
              : `${pending} ${pending === 1 ? "request is" : "requests are"} waiting for approval.`,
        ...(pending === 0 ? { clear: "No leave to approve" } : {}),
        graph: leaveWaitingGraph(waiting, pending),
      });
    }
    metrics.push({
      key: "on-leave",
      title: "On leave today",
      value: String(onLeave),
      tone: "default",
      href: "/people/leave?view=on-leave",
      summary: `${booked === 1 ? "1 person has" : `${booked} people have`} approved leave this week.`,
      graph: leaveWeekGraph(leave, weekStart, today),
      ...(onLeave === 0 ? { clear: "Nobody on leave today" } : {}),
    });
  }

  if (dashboard.canViewContracts) {
    const waiting = (probations ?? []).map((row) => ({
      name: `${row.employee.firstName} ${row.employee.lastName}`,
      date: iso(row.probationEndDate!),
      days: daysFrom(today, iso(row.probationEndDate!)),
    }));
    const overdue = waiting.filter((row) => row.days < 0);
    const urgent = waiting.filter((row) => row.days <= Math.min(7, dashboard.probationWarningDays));
    const first = waiting[0] ?? null;
    const probationSummary =
      overdue.length > 0
        ? `${joinNames(overdue.map((row) => row.name))} ${overdue.length === 1 ? "is" : "are"} past the end date.`
        : urgent.length > 0
          ? `${joinNames(urgent.map((row) => row.name))} ${urgent.length === 1 ? "ends" : "end"} within 7 days.`
          : first
            ? `Next: ${first.name} on ${formatShort(first.date)}.`
            : "No probation periods are running.";
    metrics.push({
      key: "probation",
      title: "Probation ending",
      value: String(dashboard.probationsEndingSoonCount),
      // Red is for late only; coming up is amber.
      tone: overdue.length > 0 ? "danger" : dashboard.probationsEndingSoonCount > 0 ? "warning" : "default",
      href: "/contracts",
      summary: probationSummary,
      graph: timelineGraph({
        rows: waiting,
        soonDays: dashboard.probationWarningDays,
        what: "Probations",
        ending: "probation ends",
        late: "waiting for a decision",
      }),
      ...(dashboard.probationsEndingSoonCount === 0 ? { clear: "No probation to decide" } : {}),
    });

    const count = dashboard.contractsExpiringCount;
    metrics.push({
      key: "contracts",
      title: "Contracts ending",
      value: String(count),
      tone: dashboard.contractsExpiringUrgentCount > 0 ? "warning" : "default",
      href: "/contracts",
      summary:
        dashboard.contractsExpiringUrgentCount > 0
          ? `In the next 90 days, ${dashboard.contractsExpiringUrgentCount} within 30 days.`
          : count === 0
            ? "None in the next 90 days."
            : "In the next 90 days.",
      graph: timelineGraph({
        rows: (contractEnds ?? []).map((row) => ({
          name: `${row.employee.firstName} ${row.employee.lastName}`,
          days: daysFrom(today, iso(row.endDate!)),
        })),
        soonDays: CONTRACT_SOON_DAYS,
        what: "Contracts",
        ending: "contract ends",
        late: "contract has ended",
      }),
      ...(count === 0 ? { clear: "No contracts ending in 90 days" } : {}),
    });
  }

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

  const away = (leaveRows ?? []).flatMap((leave) => {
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
        leaveColour: leaveColour(leave.leaveType),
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
    documents: (dashboard.expiringDocuments ?? []).map((document) => ({
      id: document.id,
      employeeId: document.employeeId,
      name: document.employeeName,
      title: expiryTitle(document),
      date: document.expiryDate,
      detail: whoSeesDocument(document),
      href: expiringListHref(document.kind, document.id),
    })),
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

function personName(employee: { firstName: string; lastName: string; preferredName: string | null }): string {
  return `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim();
}

/** "5 Jan to 9 Jan", or one date. */
function formatRange(start: string, end: string): string {
  return start === end ? formatShort(start) : `${formatShort(start)} to ${formatShort(end)}`;
}

function formatShort(isoDate: string): string {
  return new Intl.DateTimeFormat("en-TT", {
    day: "numeric",
    month: "short",
    year: isoDate.slice(0, 4) === todayIsoDate().slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate.slice(0, 10)}T12:00:00Z`));
}
