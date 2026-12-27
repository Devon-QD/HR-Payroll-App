import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { requestCache } from "@/src/lib/request-memo";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { staffingFor } from "@/src/modules/governance/services/leave-checks";
import { overlapFor, type LeaveOverlap, type OverlapRow } from "@/src/modules/hr/lib/leave-overlap";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isIsoDateInContractLeaveYearPeriod } from "@/src/modules/hr/components/contract-leave-year-display";
import { getCalendarEvents } from "@/src/modules/hr/data/get-calendar-events";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import {
  getOrganizationHolidays,
  type OrganizationHolidayRecord,
} from "@/src/modules/hr/data/get-organization-holidays";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  type CalendarViewMode,
  isoDay,
  resolveCalendarWindow,
} from "@/src/modules/hr/lib/leave-calendar-grid";
import { computeContractYearLeaveDisplay } from "@/src/modules/hr/lib/contract-year-leave-display";
import type { CalendarEvent, CalendarEventKind } from "@/src/modules/hr/lib/calendar-events";
import { getPrivateLeaveTypeIds, PRIVATE_LEAVE_TYPE } from "@/src/modules/hr/data/leave-event-access";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { notFound } from "next/navigation";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";
import {
  type CalendarVisibilityDecision,
  decideCalendarVisibility,
  entryVisibility,
  LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
  type LeaveCalendarVisibility,
  memberVisible,
  parseLeaveCalendarVisibility,
} from "@/src/modules/hr/lib/leave-calendar-visibility";
import { todayIsoDate } from "@/src/lib/today";

export type LeaveCalendarEntry = {
  id: string;
  employeeId: string;
  employeeName: string;
  departmentId: string | null;
  departmentName: string | null;
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  leaveTypeCategory: string;
  /**
   * Accent for calendar chips — category palette for VACATION/SICK/PERSONAL;
   * OTHER uses type colour (hex) or the shared grey. Never medical content.
   */
  leaveTypeColour: string;
  status: string;
  startDate: string;
  endDate: string;
  /** Current job title, for the summary popover. */
  positionTitle: string | null;
  /** Who gave the final decision, when there is one. */
  decidedByName: string | null;
  /** Colleague covering while this person is away, when named. */
  coverEmployeeId: string | null;
  coverName: string | null;
  /**
   * Names and dates only (Who's Out visibility): leave type, cover and
   * approver are withheld, so sick leave reads as "Leave".
   */
  limited: boolean;
};

/** One team on the Who's Out cover panels (a department, or "My team"). */
export type LeaveCalendarTeam = {
  id: string;
  name: string;
  /** People who must be at work; null when the department has not set it. */
  minimumOnDuty: number | null;
  members: { id: string; name: string }[];
};

export type LeaveCalendarDepartmentOption = {
  id: string;
  name: string;
};

export type LeaveCalendarScope = "all" | "department" | "team";

export type LeaveCalendarAccess = {
  capabilities: UserCapabilities;
  /** ESS-only viewers are limited to their own department. */
  essDepartmentOnly: boolean;
  myDepartmentId: string | null;
  myPositionId: string | null;
  myEmployeeId: string | null;
  canFilterAll: boolean;
};

/**
 * Calendar access: managers/approvers/directory see org calendar;
 * leave.request ESS gets department-scoped read only.
 */
export async function requireLeaveCalendarAccess(): Promise<LeaveCalendarAccess> {
  await requireAuthenticatedCapabilities();
  const access = await resolveLeaveCalendarAccess();
  if (!access) notFound();
  return access;
}

/** Null when the person has no part in the leave calendar. */
async function resolveLeaveCalendarAccess(): Promise<LeaveCalendarAccess | null> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return null;
  const canManageOrApprove = capabilities.canAny(
    "leave.manage",
    "people.manage",
    "leave.approve",
    "people.directory.view",
  );
  const canEssRead = capabilities.can("leave.request");

  if (!canManageOrApprove && !canEssRead) return null;

  const user = await getCurrentUser();
  let myDepartmentId: string | null = null;
  let myPositionId: string | null = null;
  const myEmployeeId: string | null = user?.employeeId ?? null;

  if (user?.employeeId) {
    const employee = await prisma.employee.findUnique({
      where: { id: user.employeeId },
      select: {
        departmentId: true,
        positionId: true,
        assignments: {
          where: { isCurrent: true },
          take: 1,
          select: { positionId: true },
        },
      },
    });
    myDepartmentId = employee?.departmentId ?? null;
    myPositionId =
      employee?.assignments[0]?.positionId ?? employee?.positionId ?? null;
  }

  return {
    capabilities,
    essDepartmentOnly: !canManageOrApprove && canEssRead,
    myDepartmentId,
    myPositionId,
    myEmployeeId,
    canFilterAll: canManageOrApprove,
  };
}

async function resolveTeamEmployeeIds(
  organizationId: string,
  positionId: string | null,
): Promise<string[] | null> {
  if (!positionId) return null;

  const reports = await prisma.employee.findMany({
    where: {
      organizationId,
      isArchived: false,
      ...staffOnlyEmployeeWhere(),
      OR: [
        { position: { reportsToPositionId: positionId } },
        {
          assignments: {
            some: {
              isCurrent: true,
              position: { reportsToPositionId: positionId },
            },
          },
        },
      ],
    },
    select: { id: true },
    take: 200,
  });

  return reports.map((row) => row.id);
}

export async function getLeaveCalendar(input?: {
  from?: string;
  to?: string;
  departmentId?: string | null;
  /** Restrict to direct reports of the viewer’s position. */
  teamEmployeeIds?: string[] | null;
}): Promise<{
  from: string;
  to: string;
  entries: LeaveCalendarEntry[];
}> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    const today = new Date();
    return { from: isoDay(today), to: isoDay(today), entries: [] };
  }

  const now = new Date();
  const from = input?.from
    ? new Date(`${input.from}T00:00:00.000Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = input?.to
    ? new Date(`${input.to}T00:00:00.000Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0));

  const teamIds = input?.teamEmployeeIds?.filter(Boolean) ?? null;
  if (teamIds && teamIds.length === 0) {
    return { from: isoDay(from), to: isoDay(to), entries: [] };
  }

  const rows = await prisma.leaveRequest.findMany({
    where: {
      organizationId,
      status: {
        in: [
          "SUBMITTED",
          "AWAITING_ACKNOWLEDGEMENT",
          "PENDING_APPROVAL",
          "MANAGER_APPROVED",
          "APPROVED",
          "RECEIVED",
        ],
      },
      startDate: { lte: to },
      endDate: { gte: from },
      ...(input?.departmentId
        ? { employee: { departmentId: input.departmentId } }
        : {}),
      ...(teamIds ? { employeeId: { in: teamIds } } : {}),
    },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    take: 400,
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      // Intentionally omit reason / employeeComment / attachments (medical).
      leaveTypeId: true,
      leaveType: {
        select: {
          name: true,
          code: true,
          category: true,
          colour: true,
        },
      },
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          departmentId: true,
          department: { select: { name: true } },
          position: { select: { title: true } },
          assignments: {
            where: { isCurrent: true },
            take: 1,
            select: { position: { select: { title: true } } },
          },
        },
      },
      finalDecisionBy: { select: { firstName: true, lastName: true } },
      coverEmployeeId: true,
      coverEmployee: { select: { firstName: true, lastName: true } },
    },
  });

  return {
    from: isoDay(from),
    to: isoDay(to),
    entries: rows.map((row) => ({
      id: row.id,
      employeeId: row.employee.id,
      employeeName: `${row.employee.firstName} ${row.employee.lastName}`,
      departmentId: row.employee.departmentId,
      departmentName: row.employee.department?.name ?? null,
      leaveTypeId: row.leaveTypeId,
      leaveTypeName: row.leaveType.name,
      leaveTypeCode: row.leaveType.code,
      leaveTypeCategory: row.leaveType.category,
      leaveTypeColour: resolveLeaveDisplayColour({
        leaveTypeCategory: row.leaveType.category,
        leaveTypeColour: row.leaveType.colour,
        leaveTypeCode: row.leaveType.code,
        leaveTypeName: row.leaveType.name,
      }),
      status: row.status,
      startDate: isoDay(row.startDate),
      endDate: isoDay(row.endDate),
      positionTitle:
        row.employee.assignments[0]?.position?.title ?? row.employee.position?.title ?? null,
      decidedByName: row.finalDecisionBy
        ? `${row.finalDecisionBy.firstName} ${row.finalDecisionBy.lastName}`.trim()
        : null,
      coverEmployeeId: row.coverEmployeeId,
      coverName: row.coverEmployee
        ? `${row.coverEmployee.firstName} ${row.coverEmployee.lastName}`.trim()
        : null,
      limited: false,
    })),
  };
}

/** Holiday names by ISO date (recurring ones repeat each year) for a range. */
async function getHolidayNamesInRange(
  organizationId: string,
  from: string,
  to: string,
): Promise<Record<string, string>> {
  const rows = await prisma.organizationHoliday.findMany({
    where: {
      organizationId,
      isActive: true,
      OR: [
        { holidayDate: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
        { isRecurring: true },
      ],
    },
    select: { holidayDate: true, name: true, isRecurring: true },
  });
  const names: Record<string, string> = {};
  const firstYear = Number(from.slice(0, 4));
  const lastYear = Number(to.slice(0, 4));
  for (const row of rows) {
    const iso = isoDay(row.holidayDate);
    const candidates = row.isRecurring
      ? Array.from({ length: lastYear - firstYear + 1 }, (_, i) => `${firstYear + i}${iso.slice(4)}`)
      : [iso];
    for (const day of candidates) {
      if (day >= from && day <= to && !names[day]) names[day] = row.name;
    }
  }
  return names;
}

/** Teams for the cover panels: staff currently employed, grouped by department. */
async function getCalendarTeams(input: {
  organizationId: string;
  scope: LeaveCalendarScope;
  departmentId: string | null;
  teamEmployeeIds: string[] | null;
}): Promise<LeaveCalendarTeam[]> {
  if (input.scope === "team" && (!input.teamEmployeeIds || input.teamEmployeeIds.length === 0)) {
    return [];
  }
  const employees = await prisma.employee.findMany({
    where: {
      organizationId: input.organizationId,
      isArchived: false,
      employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
      ...staffOnlyEmployeeWhere(),
      ...(input.scope === "team"
        ? { id: { in: input.teamEmployeeIds ?? [] } }
        : input.scope === "department" && input.departmentId
          ? { departmentId: input.departmentId }
          : { departmentId: { not: null } }),
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: 2000,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      department: { select: { id: true, name: true, minimumOnDuty: true } },
    },
  });

  if (input.scope === "team") {
    return [
      {
        id: "my-team",
        name: "My team",
        minimumOnDuty: null,
        members: employees.map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}` })),
      },
    ];
  }

  const teams = new Map<string, LeaveCalendarTeam>();
  for (const employee of employees) {
    const department = employee.department;
    if (!department) continue;
    let team = teams.get(department.id);
    if (!team) {
      team = {
        id: department.id,
        name: department.name,
        minimumOnDuty: department.minimumOnDuty,
        members: [],
      };
      teams.set(department.id, team);
    }
    team.members.push({ id: employee.id, name: `${employee.firstName} ${employee.lastName}` });
  }
  return [...teams.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Who's Out visibility setting for the organisation (default: not yet saved). */
export async function loadLeaveCalendarVisibility(
  organizationId: string,
): Promise<LeaveCalendarVisibility> {
  const row = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_CALENDAR_VISIBILITY_SETTING_CODE,
      },
    },
    select: { value: true, status: true },
  });
  return parseLeaveCalendarVisibility(row && row.status === "ACTIVE" ? row.value : null);
}

async function loadVisibilityDecision(
  organizationId: string,
  access: LeaveCalendarAccess,
  settings: LeaveCalendarVisibility,
): Promise<CalendarVisibilityDecision> {
  const seesEverything = access.capabilities.canAny("leave.manage", "leave.view_all");
  const legacySeesEverything = access.canFilterAll;
  if (seesEverything || (!settings.saved && legacySeesEverything)) return { everyone: true };

  const [employees, positions] = await Promise.all([
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
      select: {
        id: true,
        departmentId: true,
        positionId: true,
        assignments: { where: { isCurrent: true }, take: 1, select: { positionId: true } },
      },
      take: 5000,
    }),
    prisma.position.findMany({
      where: { department: { organizationId } },
      select: { id: true, reportsToPositionId: true },
      take: 5000,
    }),
  ]);
  return decideCalendarVisibility({
    settings,
    seesEverything,
    legacySeesEverything,
    viewer: {
      employeeId: access.myEmployeeId,
      departmentId: access.myDepartmentId,
      positionId: access.myPositionId,
    },
    employees: employees.map((e) => ({
      id: e.id,
      departmentId: e.departmentId,
      positionId: e.assignments[0]?.positionId ?? e.positionId,
    })),
    positions,
  });
}

/** Who is away and who covers, without saying what kind of leave. */
function maskLeaveType(entry: LeaveCalendarEntry): LeaveCalendarEntry {
  return {
    ...entry,
    leaveTypeId: "",
    leaveTypeName: PRIVATE_LEAVE_TYPE.name,
    leaveTypeCode: PRIVATE_LEAVE_TYPE.code,
    leaveTypeCategory: PRIVATE_LEAVE_TYPE.category,
    leaveTypeColour: PRIVATE_LEAVE_TYPE.colour,
  };
}

/** Withhold everything but the name and dates. */
function limitEntry(entry: LeaveCalendarEntry): LeaveCalendarEntry {
  return {
    ...maskLeaveType(entry),
    decidedByName: null,
    coverEmployeeId: null,
    coverName: null,
    limited: true,
  };
}

export async function getLeaveCalendarBoard(input: {
  view?: string;
  anchor?: string;
  departmentId?: string | null;
  scope?: string;
}): Promise<{
  view: CalendarViewMode;
  anchor: string;
  from: string;
  to: string;
  scope: LeaveCalendarScope;
  departmentId: string | null;
  departments: LeaveCalendarDepartmentOption[];
  access: LeaveCalendarAccess;
  /** Leave overlapping the calendar window, today and the next 14 days. */
  entries: LeaveCalendarEntry[];
  teamEmpty: boolean;
  /** Today in the app's time zone. */
  today: string;
  /** Organisation holidays by ISO date, covering every entry and the window. */
  holidays: Record<string, string>;
  teams: LeaveCalendarTeam[];
  /** HR (leave.manage) can add and remove holidays from the calendar. */
  canManageHolidays: boolean;
  /** Every active holiday record, for the Holidays drawer (HR only). */
  holidayRecords: OrganizationHolidayRecord[];
  /** The viewer sees only part of the organisation (Who's Out visibility). */
  restricted: boolean;
  /** Birthdays, probation endings and the dashboard's other dates in the window. */
  events: CalendarEvent[];
  /** The kinds of event this viewer may see. */
  eventKinds: CalendarEventKind[];
}> {
  const access = await requireLeaveCalendarAccess();
  const organizationId = await getSessionOrganizationId();
  const visibility = organizationId
    ? await loadLeaveCalendarVisibility(organizationId)
    : parseLeaveCalendarVisibility(null);
  // Once the visibility setting is saved, it decides what each person sees;
  // the old "staff see their department only" rule applies only before that.
  if (visibility.saved) {
    access.essDepartmentOnly = false;
    access.canFilterAll = true;
  }

  const view: CalendarViewMode = input.view === "week" ? "week" : "month";
  const todayIso = todayIsoDate();
  const anchorInput = input.anchor && /^\d{4}-\d{2}-\d{2}$/.test(input.anchor)
    ? input.anchor
    : todayIso;
  const window = resolveCalendarWindow({ view, anchorIso: anchorInput });

  const rawDepartmentId = input.departmentId;
  let scope: LeaveCalendarScope =
    input.scope === "team"
      ? "team"
      : input.scope === "department" ||
          (typeof rawDepartmentId === "string" && rawDepartmentId.length > 0)
        ? "department"
        : "all";

  // ESS readers cannot browse the full org calendar.
  if (access.essDepartmentOnly) {
    scope = "department";
  }

  let departmentId =
    typeof rawDepartmentId === "string" && rawDepartmentId.length > 0
      ? rawDepartmentId
      : null;

  if (scope === "department" && !departmentId) {
    // Empty string from the filter form clears back to all org.
    if (rawDepartmentId === "" && !access.essDepartmentOnly) {
      scope = "all";
    } else {
      departmentId = access.myDepartmentId;
    }
  }

  if (access.essDepartmentOnly) {
    departmentId = access.myDepartmentId;
  }

  let teamEmployeeIds: string[] | null = null;
  let teamEmpty = false;
  if (scope === "team" && organizationId) {
    teamEmployeeIds = await resolveTeamEmployeeIds(
      organizationId,
      access.myPositionId,
    );
    if (!teamEmployeeIds || teamEmployeeIds.length === 0) {
      teamEmpty = true;
      teamEmployeeIds = [];
    }
  }

  // ESS without a department must not see the org-wide calendar.
  const blockEssWithoutDepartment =
    access.essDepartmentOnly && !access.myDepartmentId;

  // Load enough to show who is out today and starting soon, even when the
  // calendar shows another month.
  const soonIso = addIsoDays(todayIso, 14);
  const dataFrom = window.from < todayIso ? window.from : todayIso;
  const dataTo = window.to > soonIso ? window.to : soonIso;

  const [calendar, departments, teams, dates] = await Promise.all([
    blockEssWithoutDepartment
      ? Promise.resolve({
          from: dataFrom,
          to: dataTo,
          entries: [] as LeaveCalendarEntry[],
        })
      : getLeaveCalendar({
          from: dataFrom,
          to: dataTo,
          departmentId: scope === "team" ? null : departmentId,
          teamEmployeeIds,
        }),
    organizationId
      ? prisma.department.findMany({
          where: { organizationId, isActive: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    organizationId && !blockEssWithoutDepartment
      ? getCalendarTeams({
          organizationId,
          scope,
          departmentId: scope === "team" ? null : departmentId,
          teamEmployeeIds,
        })
      : Promise.resolve([] as LeaveCalendarTeam[]),
    organizationId && !blockEssWithoutDepartment
      ? getCalendarEvents({
          organizationId,
          capabilities: access.capabilities,
          from: window.from,
          to: window.to,
          departmentId: scope === "team" ? null : departmentId,
          employeeIds: teamEmployeeIds,
        })
      : Promise.resolve({ events: [], kinds: [] }),
  ]);

  // Holidays far enough out to find the day back from the longest leave.
  const lastEnd = calendar.entries.reduce(
    (latest, entry) => (entry.endDate > latest ? entry.endDate : latest),
    dataTo,
  );
  const holidays = organizationId
    ? await getHolidayNamesInRange(organizationId, dataFrom, addIsoDays(lastEnd, 21))
    : {};

  const decision = organizationId
    ? await loadVisibilityDecision(organizationId, access, visibility)
    : ({ everyone: true } as const);
  const privateTypes = organizationId && !access.capabilities.can("leave.manage") ? await getPrivateLeaveTypeIds(organizationId) : null;
  const entries: LeaveCalendarEntry[] = [];
  for (const row of calendar.entries) {
    // Leave given for an event reads only "Leave" to anyone but the person and HR.
    const entry = privateTypes?.has(row.leaveTypeId) && row.employeeId !== access.myEmployeeId ? maskLeaveType(row) : row;
    const shown = entryVisibility(decision, entry, access.myEmployeeId, todayIso);
    if (shown === "full") entries.push(entry);
    else if (shown === "limited") entries.push(limitEntry(entry));
  }
  const visibleTeams = decision.everyone
    ? teams
    : teams
        .map((team) => ({ ...team, members: team.members.filter((m) => memberVisible(decision, m.id)) }))
        .filter((team) => team.members.length > 0);
  let visibleDepartments = departments;
  if (!decision.everyone && !decision.limitedAll && organizationId) {
    const seen = await prisma.employee.findMany({
      where: {
        organizationId,
        id: { in: [...decision.full] },
        departmentId: { not: null },
        ...staffOnlyEmployeeWhere(),
      },
      select: { departmentId: true },
    });
    const ids = new Set(seen.map((row) => row.departmentId));
    visibleDepartments = departments.filter((d) => ids.has(d.id));
  }

  const canManageHolidays = access.capabilities.can("leave.manage");
  const holidayRecords = canManageHolidays ? await getOrganizationHolidays() : [];

  return {
    view,
    anchor: window.anchor,
    canManageHolidays,
    holidayRecords,
    from: window.from,
    to: window.to,
    scope,
    departmentId,
    departments: visibleDepartments,
    access,
    entries,
    teamEmpty,
    today: todayIso,
    holidays,
    teams: visibleTeams,
    restricted: !decision.everyone,
    events: dates.events,
    eventKinds: dates.kinds,
  };
}

const OVERLAP_STATUSES = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const;

/** What the signed-in person may read of other people's leave, by the Who's Out setting. */
const viewerDecision = requestCache(async (organizationId: string): Promise<{ decision: CalendarVisibilityDecision; employeeId: string | null }> => {
  const access = await resolveLeaveCalendarAccess();
  if (!access) return { decision: { everyone: false, full: new Set(), limitedAll: false, limitedToday: false, isManager: false }, employeeId: null };
  return { decision: await loadVisibilityDecision(organizationId, access, await loadLeaveCalendarVisibility(organizationId)), employeeId: access.myEmployeeId };
});

/** Leave of others in the department on any of these days. Never reasons or documents. */
async function departmentLeave(input: { organizationId: string; departmentId: string; employeeId: string; excludeRequestId?: string }, periods: { from: string; to: string }[], take: number): Promise<OverlapRow[]> {
  const rows = await prisma.leaveRequest.findMany({
    where: {
      organizationId: input.organizationId,
      employeeId: { not: input.employeeId },
      ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}),
      status: { in: [...OVERLAP_STATUSES] },
      OR: periods.map((p) => ({ startDate: { lte: new Date(`${p.to}T00:00:00.000Z`) }, endDate: { gte: new Date(`${p.from}T00:00:00.000Z`) } })),
      employee: { departmentId: input.departmentId },
    },
    take,
    orderBy: { startDate: "asc" },
    select: { id: true, employeeId: true, status: true, startDate: true, endDate: true, coverEmployeeId: true, leaveTypeId: true, leaveType: { select: { name: true } }, employee: { select: { firstName: true, lastName: true } } },
  });
  // These are colleagues of the person asking, whoever reads it.
  const privateTypes = await getPrivateLeaveTypeIds(input.organizationId);
  return rows.map((row) => ({
    id: row.id, employeeId: row.employeeId, employeeName: `${row.employee.firstName} ${row.employee.lastName}`, leaveTypeName: privateTypes.has(row.leaveTypeId) ? PRIVATE_LEAVE_TYPE.name : row.leaveType.name,
    startDate: isoDay(row.startDate), endDate: isoDay(row.endDate), status: row.status, coverEmployeeId: row.coverEmployeeId,
  }));
}

/** Overlapping approved/pending leave for the same department (no medical docs). */
export async function getLeaveOverlapHints(input: {
  employeeId: string;
  startDate: string;
  endDate: string;
  /** Required — callers must pass the session org (blocks cross-org id guessing). */
  organizationId: string;
  /** Exclude this request (e.g. the one being approved). */
  excludeRequestId?: string;
  /** Anything shown to a person: leave out what the Who's Out setting keeps from them. */
  forViewer?: boolean;
}): Promise<
  {
    id: string;
    employeeName: string;
    leaveTypeName: string;
    startDate: string;
    endDate: string;
    status: string;
  }[]
> {
  if (!input.startDate || !input.endDate) return [];
  // board-allowed: a lookup of the one person the request is for, not a list
  const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId }, select: { departmentId: true } });
  if (!employee?.departmentId) return [];
  const period = { from: input.startDate, to: input.endDate };
  // Hidden people are taken out before the list is cut short, so they never push a visible one off it.
  const rows = await departmentLeave({ ...input, departmentId: employee.departmentId }, [period], input.forViewer ? 200 : 12);
  if (!input.forViewer) return rows.map(({ id, employeeName, leaveTypeName, startDate, endDate, status }) => ({ id, employeeName, leaveTypeName, startDate, endDate, status }));
  const viewer = await viewerDecision(input.organizationId);
  return overlapFor(rows, period, todayIsoDate(), viewer.decision, viewer.employeeId).people.slice(0, 12).map((p) => ({
    id: p.id, employeeName: p.employeeName, leaveTypeName: p.leaveTypeName ?? "Leave", startDate: p.startDate, endDate: p.endDate, status: rows.find((r) => r.id === p.id)!.status,
  }));
}

/**
 * Who in the department is away now or on any of these days, with the
 * staffing it leaves. For the officer at every stage of a leave request, a
 * change to leave or an absence notice. Names follow the Who's Out setting.
 */
export async function getLeaveOverlap(input: { organizationId: string; employeeId: string; from: string; to: string; excludeRequestId?: string }): Promise<LeaveOverlap | null> {
  // board-allowed: a lookup of the one person the request is for, not a list
  const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId: input.organizationId }, select: { departmentId: true, department: { select: { name: true } } } });
  if (!employee?.departmentId) return null;
  const today = todayIsoDate(), period = { from: input.from, to: input.to };
  const [rows, viewer, staffing] = await Promise.all([
    departmentLeave({ ...input, departmentId: employee.departmentId }, [period, { from: today, to: today }], 200),
    viewerDecision(input.organizationId),
    staffingFor(prisma, { departmentId: employee.departmentId, employeeId: input.employeeId, from: new Date(`${input.from}T00:00:00.000Z`), to: new Date(`${input.to}T00:00:00.000Z`) }),
  ]);
  return { ...period, department: employee.department?.name ?? null, staffing, ...overlapFor(rows, period, today, viewer.decision, viewer.employeeId) };
}

export type LeaveApproverBalanceContext = {
  leaveTypeName: string;
  leaveTypeCode: string;
  availableBalance: string;
  /** Available is already reduced by reserve on submit; approve keeps it. */
  availableAfterApprove: string;
  availableAfterReject: string;
  requestedQuantity: string;
  unitLabel: string;
  /** True when figures are scoped to the contract year of the leave dates. */
  scopedToContractYear: boolean;
  yearIndex: number | null;
  yearPeriodLabel: string | null;
  /** This year’s configured grant (vacation includes additional). */
  yearEntitlement: string | null;
  /** Vacation only: unused from earlier years of this contract. */
  rolledOverFromPriorYears: string | null;
};

export async function getLeaveApproverBalanceContext(input: {
  leaveBalanceId: string | null;
  employeeId: string;
  contractId: string;
  leaveTypeCategory: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  /** ISO date of the leave start — selects the contract year. */
  startDate: string;
  requestedQuantity: string;
}): Promise<LeaveApproverBalanceContext | null> {
  if (!input.leaveBalanceId) return null;

  const [balance, leaveYears, usage] = await Promise.all([
    prisma.employeeLeaveBalance.findUnique({
      where: { id: input.leaveBalanceId },
      select: {
        availableBalance: true,
        leaveType: {
          select: { unit: true, name: true, code: true, category: true },
        },
      },
    }),
    prisma.employmentContractLeaveYear.findMany({
      where: { contractId: input.contractId },
      orderBy: { yearIndex: "asc" },
      select: {
        yearIndex: true,
        periodStart: true,
        periodEnd: true,
        vacationDays: true,
        personalDays: true,
        additionalVacationDays: true,
        sickDays: true,
      },
    }),
    getEmployeeLeaveYearUsage(input.employeeId, input.contractId),
  ]);

  if (!balance) return null;

  const format = (value: number) =>
    new Intl.NumberFormat("en-TT", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);

  const qty = Number(input.requestedQuantity);
  const category = balance.leaveType.category || input.leaveTypeCategory;
  const code = balance.leaveType.code || input.leaveTypeCode;
  const startIso = input.startDate.slice(0, 10);

  const yearRows = leaveYears.map((year) => ({
    yearIndex: year.yearIndex,
    periodStart: year.periodStart.toISOString().slice(0, 10),
    periodEnd: year.periodEnd?.toISOString().slice(0, 10) ?? null,
    vacationDays: year.vacationDays?.toString() ?? null,
    personalDays: year.personalDays?.toString() ?? null,
    additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
    sickDays: year.sickDays?.toString() ?? null,
  }));

  const matchedYear = yearRows.find((year) =>
    isIsoDateInContractLeaveYearPeriod(
      startIso,
      year.periodStart,
      year.periodEnd,
    ),
  );

  let available = Number(balance.availableBalance.toString());
  let scopedToContractYear = false;
  let yearIndex: number | null = null;
  let yearPeriodLabel: string | null = null;
  let yearEntitlement: string | null = null;
  let rolledOverFromPriorYears: string | null = null;

  if (matchedYear) {
    const yearDisplay = computeContractYearLeaveDisplay({
      leaveTypeCategory: category,
      leaveTypeCode: code,
      leaveYears: yearRows,
      currentYearIndex: matchedYear.yearIndex,
      usage,
    });

    if (
      !yearDisplay.usedWholeContractBalanceFallback &&
      yearDisplay.remainingInYear != null
    ) {
      available = yearDisplay.remainingInYear;
      scopedToContractYear = true;
      yearIndex = matchedYear.yearIndex;
      yearPeriodLabel = `${formatDisplayDate(matchedYear.periodStart)}${
        matchedYear.periodEnd
          ? ` – ${formatDisplayDate(matchedYear.periodEnd)}`
          : " – open-ended"
      }`;
      yearEntitlement =
        yearDisplay.yearGrant != null ? format(yearDisplay.yearGrant) : null;
      rolledOverFromPriorYears =
        yearDisplay.rolledOverFromPriorYears > 0
          ? format(yearDisplay.rolledOverFromPriorYears)
          : null;
    }
  }

  const afterReject =
    Number.isFinite(available) && Number.isFinite(qty)
      ? available + qty
      : available;

  return {
    leaveTypeName: balance.leaveType.name || input.leaveTypeName,
    leaveTypeCode: code,
    availableBalance: format(available),
    availableAfterApprove: format(available),
    availableAfterReject: format(afterReject),
    requestedQuantity: format(qty),
    unitLabel: balance.leaveType.unit === "HOURS" ? "hours" : "days",
    scopedToContractYear,
    yearIndex,
    yearPeriodLabel,
    yearEntitlement,
    rolledOverFromPriorYears,
  };
}
