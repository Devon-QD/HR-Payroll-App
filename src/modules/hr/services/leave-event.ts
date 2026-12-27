import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getLeaveEventHistory, getLeaveEventVersions, getStoredLeaveEvent } from "@/src/modules/hr/data/leave-event-access";
import { checkLeaveEventAnswer, checkLeaveEventLimits, leaveEventsOn, type LeaveEventAnswer, type LeaveEventField, type LeaveEventKindInUse, type LeaveEventRecord } from "@/src/modules/hr/lib/leave-event";

type Db = Prisma.TransactionClient | typeof prisma;

/** The event is missing, not allowed, or past its limits. */
export class LeaveEventError extends Error {
  constructor(
    readonly field: LeaveEventField,
    message: string,
    /** The refusal tells of the person's earlier leave: not for a supervisor to read. */
    readonly revealsHistory = false,
  ) {
    super(message);
  }
}

export type CheckedLeaveEvent = { answer: LeaveEventAnswer; kind: LeaveEventKindInUse };

type EventRequest = {
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  startDate: Date;
  endDate: Date;
  /** Days charged. */
  quantity: number;
  requestId?: string | null;
  /** Trying a policy: earlier leave for events that is only assumed. */
  assumedHistory?: LeaveEventRecord[];
};

const iso = (value: Date) => value.toISOString().slice(0, 10);

/** Throws when the event's limits don't allow this request. Run again inside the save, under the person's lock. */
export async function refuseLeaveEventPastLimits(request: EventRequest, event: CheckedLeaveEvent, db: Db = prisma): Promise<void> {
  const { problem } = checkLeaveEventLimits({
    kind: event.kind,
    leaveTypeId: request.leaveTypeId,
    relationship: event.answer.relationship,
    eventDate: event.answer.eventDate,
    startDate: iso(request.startDate),
    endDate: iso(request.endDate),
    quantity: request.quantity,
    contractId: request.contractId,
    history: [...(await getLeaveEventHistory(request.employeeId, { exceptRequestId: request.requestId }, db)), ...(request.assumedHistory ?? [])],
  });
  if (problem) throw new LeaveEventError(problem.field, problem.message, problem.field === "eventKindId");
}

/**
 * The event of a request, checked. Null: this leave asks for none. A request
 * whose dates change keeps the event, and the version, it was sent with.
 */
export async function resolveLeaveEvent(
  request: EventRequest & {
    /** Undefined: not asked here (dates of an existing request are changing). */
    answer?: LeaveEventAnswer | null;
    /** HR recording leave already approved on paper: the event may be left out and limits aren't asked. */
    pastRecord?: boolean;
    /** The new dates only give days back. */
    shortens?: boolean;
  },
  db: Db = prisma,
): Promise<CheckedLeaveEvent | null> {
  if (request.requestId) {
    const stored = await getStoredLeaveEvent(request.requestId, db);
    if (!stored) return null;
    const { kind, eventKindId, relationship, eventDate, note } = stored;
    const event = { kind, answer: { eventKindId, relationship, eventDate, note } };
    if (!request.shortens) await refuseLeaveEventPastLimits(request, event, db);
    return event;
  }
  const versions = (await getLeaveEventVersions([request.leaveTypeId], db)).get(request.leaveTypeId) ?? [];
  const version = leaveEventsOn(versions, iso(request.startDate));
  if (!version) return null;
  if (request.pastRecord && !request.answer?.eventKindId) return null;
  const answer = request.answer ?? { eventKindId: "", relationship: null, eventDate: null, note: null };
  const checked = checkLeaveEventAnswer(version, answer);
  if (!checked.ok) throw new LeaveEventError(checked.field, checked.message);
  const event = { answer, kind: checked.kind };
  if (!request.pastRecord) await refuseLeaveEventPastLimits(request, event, db);
  return event;
}

/**
 * A change of dates about to be agreed: do the event's limits still allow it?
 * More leave may have been booked for the event while it waited. Only a yes or
 * no, as the person agreeing may not know the event.
 */
export async function leaveEventPastLimits(
  db: Prisma.TransactionClient,
  leave: { id: string; employeeId: string; contractId: string; leaveTypeId: string; startDate: Date; endDate: Date },
  to: { startDate: Date; endDate: Date; quantity: number },
): Promise<boolean> {
  if (to.startDate.getTime() === leave.startDate.getTime() && to.endDate <= leave.endDate) return false;
  const event = await getStoredLeaveEvent(leave.id, db);
  if (!event) return false;
  const { kind, eventKindId, relationship, eventDate, note } = event;
  try {
    await refuseLeaveEventPastLimits({ ...leave, ...to, requestId: leave.id }, { kind, answer: { eventKindId, relationship, eventDate, note } }, db);
    return false;
  } catch (error) {
    if (error instanceof LeaveEventError) return true;
    throw error;
  }
}
