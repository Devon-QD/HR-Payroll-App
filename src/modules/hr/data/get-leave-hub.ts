import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getPrivateLeaveTypeIds, PRIVATE_LEAVE_TYPE } from "@/src/modules/hr/data/leave-event-access";
import { clampPage, totalPagesFor } from "@/src/lib/collection-url";
import { todayIsoDate } from "@/src/lib/today";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { canSeeSickRegister } from "@/src/modules/hr/data/get-sick-case-register";
import { LEAVE_STATUS_FILTERS, yearsBetween, type LeaveListFilters } from "@/src/modules/hr/lib/leave-list-filters";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { addIsoDays, nextWorkingDay } from "@/src/modules/hr/lib/whos-out-live";

export const LEAVE_LIST_PAGE_SIZE = 50;
/** How far ahead "Away now and next" looks. */
const NEXT_DAYS = 30;
/** Rows read for the away card and the full list of people away. */
const AWAY_LIMIT = 100;

const iso = (date: Date) => date.toISOString().slice(0, 10);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const rowSelect = {
  id: true,
  requestNumber: true,
  startDate: true,
  endDate: true,
  requestedQuantity: true,
  status: true,
  leaveTypeId: true,
  leaveType: { select: { name: true, category: true } },
  employee: { select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true } },
} as const;

type Row = Prisma.LeaveRequestGetPayload<{ select: typeof rowSelect }>;

function toRow(row: Row, hiddenTypes: ReadonlySet<string>) {
  const leaveType = hiddenTypes.has(row.leaveTypeId) ? PRIVATE_LEAVE_TYPE : row.leaveType;
  return {
    id: row.id,
    requestNumber: row.requestNumber,
    startDate: iso(row.startDate),
    endDate: iso(row.endDate),
    days: Number(row.requestedQuantity),
    status: row.status,
    leaveTypeName: leaveType.name,
    leaveTypeCategory: leaveType.category,
    employeeId: row.employee.id,
    employeeNumber: row.employee.employeeNumber,
    employeeName: `${row.employee.preferredName ?? row.employee.firstName} ${row.employee.lastName}`,
  };
}

export type LeaveHubRow = ReturnType<typeof toRow>;
export type LeaveHubAway = LeaveHubRow & { /** The first working day after it. */ backOn: string };

function orderOf({ sort, order }: LeaveListFilters): Prisma.LeaveRequestOrderByWithRelationInput[] {
  const tail: Prisma.LeaveRequestOrderByWithRelationInput[] = [{ startDate: "desc" }, { createdAt: "desc" }, { id: "asc" }];
  if (sort === "employee") return [{ employee: { firstName: order } }, { employee: { lastName: order } }, ...tail];
  if (sort === "type") return [{ leaveType: { name: order } }, ...tail];
  if (sort === "status") return [{ status: order }, ...tail];
  if (sort === "days") return [{ requestedQuantity: order }, ...tail];
  if (sort === "start") return [{ startDate: order }, { createdAt: "desc" }, { id: "asc" }];
  return tail;
}

/**
 * The Leave page: who is away now and next, and every request, filtered and
 * paged in the database so none is left out. What waits on the viewer comes
 * from getLeaveApprovalsQueue, the same list as Leave approvals.
 */
export async function getLeaveHub(filters: LeaveListFilters) {
  const [capabilities, organizationId] = await Promise.all([getUserCapabilities(), requireSessionOrganizationId()]);
  if (!capabilities?.canAny("leave.approve", "leave.manage", "people.directory.view")) {
    throw new Error("You don't have access to manage leave requests. Ask an administrator if you need it.");
  }
  // Leave given for an event: only HR sees which it is, or can filter and sort by it.
  const hiddenTypes: ReadonlySet<string> = capabilities.can("leave.manage") ? new Set() : await getPrivateLeaveTypeIds(organizationId);
  if (hiddenTypes.size > 0 && (hiddenTypes.has(filters.typeId ?? "") || filters.sort === "type")) {
    filters = { ...filters, typeId: hiddenTypes.has(filters.typeId ?? "") ? null : filters.typeId, sort: filters.sort === "type" ? "start" : filters.sort };
  }
  const today = todayIsoDate();
  const everyone: Prisma.LeaveRequestWhereInput = { organizationId, employee: staffOnlyEmployeeWhere() };
  // The same statuses Who's Out draws as leave: approved, and sick leave HR has recorded.
  const agreed: Prisma.LeaveRequestWhereInput = { ...everyone, status: { in: [...LEAVE_STATUS_FILTERS.approved.statuses] } };
  const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  const listWhere: Prisma.LeaveRequestWhereInput = {
    ...everyone,
    ...(filters.typeId ? { leaveTypeId: filters.typeId } : {}),
    ...(filters.status ? { status: { in: [...LEAVE_STATUS_FILTERS[filters.status].statuses] } } : {}),
    ...(filters.year ? { startDate: { lte: day(`${filters.year}-12-31`) }, endDate: { gte: day(`${filters.year}-01-01`) } } : {}),
    AND: filters.q
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({
        OR: [
          { requestNumber: contains(word) },
          { employee: { firstName: contains(word) } },
          { employee: { lastName: contains(word) } },
          { employee: { preferredName: contains(word) } },
          { employee: { employeeNumber: contains(word) } },
        ],
      })),
  };

  const [now, next, total, waiting, span, types] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { ...agreed, startDate: { lte: day(today) }, endDate: { gte: day(today) } },
      orderBy: [{ endDate: "asc" }, { id: "asc" }],
      take: AWAY_LIMIT,
      select: rowSelect,
    }),
    prisma.leaveRequest.findMany({
      where: { ...agreed, startDate: { gt: day(today), lte: day(addIsoDays(today, NEXT_DAYS)) } },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
      take: AWAY_LIMIT,
      select: rowSelect,
    }),
    prisma.leaveRequest.count({ where: listWhere }),
    prisma.leaveRequest.count({ where: { ...everyone, status: { in: [...LEAVE_STATUS_FILTERS.waiting.statuses] } } }),
    prisma.leaveRequest.aggregate({ where: everyone, _min: { startDate: true }, _max: { endDate: true } }),
    prisma.leaveType.findMany({ where: { organizationId, id: { notIn: [...hiddenTypes] } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const page = clampPage(filters.page, totalPagesFor(total, LEAVE_LIST_PAGE_SIZE));
  const lastDay = [...now, ...next].reduce((last, row) => (iso(row.endDate) > last ? iso(row.endDate) : last), today);
  const [requests, holidays] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: listWhere,
      orderBy: orderOf(filters),
      skip: (page - 1) * LEAVE_LIST_PAGE_SIZE,
      take: LEAVE_LIST_PAGE_SIZE,
      select: rowSelect,
    }),
    getOrganizationHolidayDatesInRange({ organizationId, startDate: day(today), endDate: day(addIsoDays(lastDay, 31)) }),
  ]);
  const off = new Set(holidays);
  const away = (row: Row): LeaveHubAway => {
    const entry = toRow(row, hiddenTypes);
    return { ...entry, backOn: nextWorkingDay(entry.endDate, off) };
  };

  return {
    organizationId,
    canManageLeave: capabilities.can("leave.manage"),
    canApprove: capabilities.canAny("leave.approve", "leave.manage"),
    canSeeSickCases: canSeeSickRegister(capabilities),
    awayNow: now.map(away),
    awayNext: next.map(away),
    /** Requests waiting on anyone. */
    waitingCount: waiting,
    requests: requests.map((row) => toRow(row, hiddenTypes)),
    total,
    page,
    totalPages: totalPagesFor(total, LEAVE_LIST_PAGE_SIZE),
    years: yearsBetween(span._min.startDate ? iso(span._min.startDate) : null, span._max.endDate ? iso(span._max.endDate) : null),
    types,
  };
}

export type LeaveHub = Awaited<ReturnType<typeof getLeaveHub>>;
