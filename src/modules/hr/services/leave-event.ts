import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getLeaveEventHistory, getLeaveEventVersions, getStoredLeaveEvent } from "@/src/modules/hr/data/leave-event-access";
import { completedServiceMonths } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { addMonths, checkLeaveEventAnswer, checkLeaveEventLimits, dayNumber, leaveEventsOn, type LeaveEventAnswer, type LeaveEventField, type LeaveEventKindInUse, type LeaveEventRecord } from "@/src/modules/hr/lib/leave-event";

import { loadServiceStart } from "@/src/modules/hr/services/leave-service";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";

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

/** What the conditions of an event are judged by, besides the request itself. */
export type LeaveEventConditionFacts = {
  /** HR waived this leave's waiting period for the contract: service and notice aren't asked. */
  waived?: boolean;
  /** A request sent back for correction keeps the day it was first sent. */
  firstAskedOn?: Date | null;
  /** Trying a policy on a made-up person: when their service counts from. */
  assumedServiceFrom?: string | null;
};

const WAIVE = "HR can waive this on Leave balances, with a reason.";

/** Throws when the person hasn't the service, or gave too little notice, that the event asks for. */
async function refuseUnmetConditions(request: EventRequest, event: CheckedLeaveEvent, facts: LeaveEventConditionFacts, db: Db): Promise<void> {
  const { kind } = event;
  const eventDate = event.answer.eventDate;
  if (facts.waived || !eventDate) return;
  const today = todayIsoDate();
  if (kind.noticeDaysBeforeEvent) {
    const asked = facts.firstAskedOn ? iso(facts.firstAskedOn) : today;
    const given = dayNumber(eventDate) - dayNumber(asked);
    if (given < kind.noticeDaysBeforeEvent) {
      throw new LeaveEventError("eventDate", `This leave must be asked for at least ${kind.noticeDaysBeforeEvent} days before the event. This is ${given < 0 ? "after it" : `${given} ${given === 1 ? "day" : "days"} before`}. ${WAIVE}`);
    }
  }
  if (kind.minimumDaysWorked && kind.daysWorkedMonths && request.employeeId) {
    const verdict = await enoughDaysWorked(request, { eventDate, today, needed: kind.minimumDaysWorked, months: kind.daysWorkedMonths }, db);
    if (verdict === "TOO_FEW") {
      throw new LeaveEventError("eventDate", `This leave needs ${kind.minimumDaysWorked} days worked in the ${kind.daysWorkedMonths} months before the event, and the time sheets can't reach that. ${WAIVE}`);
    }
    if (verdict === "ENOUGH") return;
    // Not paid by the day, or no time sheets here to count: months of service decide.
  }
  if (kind.minimumServiceMonths) {
    let from = facts.assumedServiceFrom ? new Date(`${facts.assumedServiceFrom}T00:00:00.000Z`) : null;
    if (!from) {
      const person = await db.employee.findUniqueOrThrow({ where: { id: request.employeeId }, select: { id: true, hireDate: true, organizationId: true } });
      const contract = await db.employmentContract.findUnique({ where: { id: request.contractId }, select: { startDate: true } });
      const serviceStart = await loadServiceStart(db, person, await loadOrganizationLeaveCounting(db, person.organizationId), request.contractId);
      from = serviceStart(new Date(`${eventDate}T00:00:00.000Z`)) ?? contract?.startDate ?? null;
    }
    const months = from ? completedServiceMonths(from, new Date(`${eventDate}T00:00:00.000Z`)) : 0;
    if (months < kind.minimumServiceMonths) {
      throw new LeaveEventError("eventDate", `This leave needs ${kind.minimumServiceMonths} months of service by the date of the event. It comes to ${months}. ${WAIVE}`);
    }
  }
}

/** For someone paid by the day: worked, or can still work, the days needed before the event? Null: can't be told from the time sheets. */
async function enoughDaysWorked(request: EventRequest, rule: { eventDate: string; today: string; needed: number; months: number }, db: Db): Promise<"ENOUGH" | "TOO_FEW" | null> {
  const contract = await db.employmentContract.findUnique({ where: { id: request.contractId }, select: { payBasis: true } });
  if (contract?.payBasis !== "DAILY") return null;
  const from = addMonths(rule.eventDate, -rule.months);
  const upTo = rule.today < rule.eventDate ? rule.today : rule.eventDate;
  const entries = await db.timeEntry.findMany({
    where: { hours: { gt: 0 }, date: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${upTo}T00:00:00.000Z`) }, timeSheet: { employeeId: request.employeeId } },
    select: { date: true },
  });
  if (entries.length === 0) return null;
  // Every day from tomorrow to the event could still be worked, up to the leave's first day.
  const stop = iso(request.startDate) < rule.eventDate ? iso(request.startDate) : rule.eventDate;
  let toCome = 0;
  for (let day = dayNumber(rule.today) + 1; day < dayNumber(stop); day += 1) if (![0, 6].includes(new Date(day * 86_400_000).getUTCDay())) toCome += 1;
  return new Set(entries.map((entry) => iso(entry.date))).size + toCome >= rule.needed ? "ENOUGH" : "TOO_FEW";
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
    conditions?: LeaveEventConditionFacts;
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
  const checked = checkLeaveEventAnswer(version, answer, { pastRecord: request.pastRecord });
  if (!checked.ok) throw new LeaveEventError(checked.field, checked.message);
  const event = { answer, kind: checked.kind };
  if (!request.pastRecord) {
    await refuseUnmetConditions(request, event, request.conditions ?? {}, db);
    await refuseLeaveEventPastLimits(request, event, db);
  }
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
