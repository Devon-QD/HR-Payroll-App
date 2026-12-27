import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { LEAVE_TAKEN_STATUSES } from "@/src/modules/hr/lib/leave-day-clash";
import { isLeaveEventWithoutPay, type LeaveEventDetails, type LeaveEventKindInUse, type LeaveEventRecord, type LeaveEventVersionInUse } from "@/src/modules/hr/lib/leave-event";
import { LEAVE_COLOURS } from "@/src/modules/hr/lib/leave-colours";

/** The only reader of leave_request_events: the event behind a request is private. */
type Db = Prisma.TransactionClient | typeof prisma;

const iso = (value: Date) => value.toISOString().slice(0, 10);

export const LEAVE_EVENT_KIND_SELECT = {
  id: true,
  key: true,
  name: true,
  helpText: true,
  relationships: true,
  asksEventDate: true,
  daysAllowed: true,
  dayBasis: true,
  maxEvents: true,
  period: true,
  periodMonths: true,
  startsWithinDaysBefore: true,
  startsWithinDaysAfter: true,
  needsDocument: true,
  documentKindId: true,
  minimumServiceMonths: true,
  minimumDaysWorked: true,
  daysWorkedMonths: true,
  noticeDaysBeforeEvent: true,
  statement: true,
  paidOnceInMonths: true,
  documentKind: { select: { name: true } },
} as const satisfies Prisma.LeaveEventKindSelect;

export function toLeaveEventKind({ documentKind, daysAllowed, ...row }: Prisma.LeaveEventKindGetPayload<{ select: typeof LEAVE_EVENT_KIND_SELECT }>): LeaveEventKindInUse {
  return { ...row, daysAllowed: daysAllowed == null ? null : Number(daysAllowed.toString()), documentKindName: documentKind?.name ?? null };
}

/** Activated versions by leave type. A type missing here asks for no event. */
export async function getLeaveEventVersions(leaveTypeIds: string[], db: Db = prisma): Promise<Map<string, LeaveEventVersionInUse[]>> {
  const found = new Map<string, LeaveEventVersionInUse[]>();
  if (leaveTypeIds.length === 0) return found;
  const rows = await db.leaveEventVersion.findMany({
    where: { leaveTypeId: { in: leaveTypeIds }, status: "ACTIVATED", effectiveFrom: { not: null } },
    orderBy: { effectiveFrom: "asc" },
    select: { id: true, leaveTypeId: true, version: true, effectiveFrom: true, approversSeeDetails: true, kinds: { orderBy: { sortOrder: "asc" }, select: LEAVE_EVENT_KIND_SELECT } },
  });
  for (const { leaveTypeId, effectiveFrom, kinds, ...row } of rows) {
    const list = found.get(leaveTypeId) ?? [];
    list.push({ ...row, effectiveFrom: iso(effectiveFrom!), kinds: kinds.map(toLeaveEventKind) });
    found.set(leaveTypeId, list);
  }
  return found;
}

/** The person's leave for events, pending or final: what the limits count. */
export async function getLeaveEventHistory(employeeId: string, options: { exceptRequestId?: string | null } = {}, db: Db = prisma): Promise<LeaveEventRecord[]> {
  const rows = await db.leaveRequestEvent.findMany({
    where: { leaveRequest: { employeeId, status: { in: [...LEAVE_TAKEN_STATUSES] }, ...(options.exceptRequestId ? { id: { not: options.exceptRequestId } } : {}) } },
    select: {
      relationship: true,
      eventDate: true,
      eventKind: { select: { key: true } },
      leaveRequest: { select: { leaveTypeId: true, contractId: true, startDate: true, endDate: true, requestedQuantity: true } },
    },
  });
  return rows.map(toRecord);
}

function toRecord(row: {
  relationship: string | null;
  eventDate: Date | null;
  eventKind: { key: string };
  leaveRequest: { leaveTypeId: string; contractId: string; startDate: Date; endDate: Date; requestedQuantity: { toString(): string } };
}): LeaveEventRecord {
  return {
    leaveTypeId: row.leaveRequest.leaveTypeId,
    key: row.eventKind.key,
    relationship: row.relationship,
    eventDate: row.eventDate ? iso(row.eventDate) : null,
    startDate: iso(row.leaveRequest.startDate),
    endDate: iso(row.leaveRequest.endDate),
    quantity: Number(row.leaveRequest.requestedQuantity.toString()),
    contractId: row.leaveRequest.contractId,
  };
}

/**
 * Leave without pay because its event is paid only once in a number of months.
 * Worked out from the leave itself each time, so it stays right when earlier
 * leave is changed or cancelled. Payroll learns only which requests, not why.
 */
export async function getLeaveIdsWithoutPay(employeeIds: string[], db: Db = prisma): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  if (employeeIds.length === 0) return found;
  const rows = await db.leaveRequestEvent.findMany({
    where: { eventKind: { paidOnceInMonths: { not: null } }, leaveRequest: { employeeId: { in: employeeIds }, status: leaveCountsForPayWhere() } },
    select: { leaveRequestId: true, relationship: true, eventDate: true, eventKind: { select: { key: true, paidOnceInMonths: true } }, leaveRequest: { select: { employeeId: true, leaveTypeId: true, contractId: true, startDate: true, endDate: true, requestedQuantity: true } } },
  });
  if (rows.length === 0) return found;
  // Earlier leave sent before the rule was set still counts.
  const people = [...new Set(rows.map((row) => row.leaveRequest.employeeId))];
  const all = await db.leaveRequestEvent.findMany({
    where: { eventKind: { key: { in: [...new Set(rows.map((row) => row.eventKind.key))] } }, leaveRequest: { employeeId: { in: people }, status: leaveCountsForPayWhere() } },
    select: { leaveRequestId: true, relationship: true, eventDate: true, eventKind: { select: { key: true } }, leaveRequest: { select: { employeeId: true, leaveTypeId: true, contractId: true, startDate: true, endDate: true, requestedQuantity: true } } },
  });
  for (const row of rows) {
    const history = all.filter((other) => other.leaveRequestId !== row.leaveRequestId && other.leaveRequest.employeeId === row.leaveRequest.employeeId).map(toRecord);
    const { leaveTypeId, relationship, eventDate, startDate } = toRecord(row);
    if (isLeaveEventWithoutPay({ kind: row.eventKind, leaveTypeId, relationship, eventDate, startDate }, history)) found.add(row.leaveRequestId);
  }
  return found;
}

export type StoredLeaveEvent = { eventKindId: string; relationship: string | null; eventDate: string | null; note: string | null; statement: string | null; kind: LeaveEventKindInUse; approversSeeDetails: boolean };

/** The event saved with a request. Callers decide who sees it with maySeeLeaveEvent. */
export async function getStoredLeaveEvent(leaveRequestId: string, db: Db = prisma): Promise<StoredLeaveEvent | null> {
  const row = await db.leaveRequestEvent.findUnique({
    where: { leaveRequestId },
    select: { eventKindId: true, relationship: true, eventDate: true, note: true, statement: true, eventKind: { select: { ...LEAVE_EVENT_KIND_SELECT, version: { select: { approversSeeDetails: true } } } } },
  });
  if (!row) return null;
  const { version, ...kind } = row.eventKind;
  return { eventKindId: row.eventKindId, relationship: row.relationship, eventDate: row.eventDate ? iso(row.eventDate) : null, note: row.note, statement: row.statement, kind: toLeaveEventKind(kind), approversSeeDetails: version.approversSeeDetails };
}

export function leaveEventDetails(event: StoredLeaveEvent): LeaveEventDetails {
  return { name: event.kind.name, relationship: event.relationship, eventDate: event.eventDate, note: event.note, statement: event.statement, documentName: event.kind.needsDocument ? (event.kind.documentKindName ?? "Supporting document") : null };
}

/**
 * Leave types whose name alone would tell colleagues something private: any
 * that has, or once had, events in force.
 */
export async function getPrivateLeaveTypeIds(organizationId: string): Promise<ReadonlySet<string>> {
  const rows = await prisma.leaveType.findMany({ where: { organizationId, eventVersions: { some: { status: "ACTIVATED" } } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/** What a colleague sees in place of a private leave type. */
export const PRIVATE_LEAVE_TYPE = { name: "Leave", code: "LEAVE", category: "OTHER", colour: LEAVE_COLOURS.other } as const;
