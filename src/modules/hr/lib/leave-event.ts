import { formatDisplayDate } from "@/src/lib/format";
import { versionOn } from "@/src/modules/hr/lib/employment-profile";

/**
 * Leave given for an event (Leave Policy Studio, step 2): which events a leave
 * type covers, how many days each gives, how often, and when it may start.
 * Pure and client-safe: the form and the server judge with the same code. No
 * number lives here; every limit comes from the version HR put in force.
 */
export const LEAVE_EVENT_LIMITS = { name: 80, helpText: 300, relationship: 60, relationships: 30, kinds: 30, note: 500, statement: 300, changeNote: 500, days: 1000, times: 100, months: 600 } as const;

export const LEAVE_EVENT_PERIODS = ["CALENDAR_YEAR", "CONTRACT", "LAST_MONTHS", "EVER"] as const;
export type LeaveEventPeriod = (typeof LEAVE_EVENT_PERIODS)[number];
export type LeaveEventDayBasis = "CHARGEABLE" | "CALENDAR";

export type LeaveEventKindRow = {
  /** The same event across versions. */
  key: string;
  name: string;
  helpText: string | null;
  /** Empty: not asked. */
  relationships: string[];
  asksEventDate: boolean;
  /** Null: no limit set. */
  daysAllowed: number | null;
  dayBasis: LeaveEventDayBasis;
  maxEvents: number | null;
  period: LeaveEventPeriod | null;
  periodMonths: number | null;
  startsWithinDaysBefore: number | null;
  startsWithinDaysAfter: number | null;
  needsDocument: boolean;
  documentKindId: string | null;
  /** Conditions for having the leave. Null or missing: not asked. */
  minimumServiceMonths?: number | null;
  /** Daily-paid people: days worked in the months before the event, in place of months of service. */
  minimumDaysWorked?: number | null;
  daysWorkedMonths?: number | null;
  noticeDaysBeforeEvent?: number | null;
  /** What the person confirms when asking. */
  statement?: string | null;
  /** Another event of this kind within these months of a paid one is without pay. */
  paidOnceInMonths?: number | null;
};

export type LeaveEventKindInUse = LeaveEventKindRow & { id: string; documentKindName: string | null };

/** An activated version. Days are yyyy-mm-dd. */
export type LeaveEventVersionInUse = {
  id: string;
  version: number;
  effectiveFrom: string;
  approversSeeDetails: boolean;
  kinds: LeaveEventKindInUse[];
};

/** What the person says about the event. */
export type LeaveEventAnswer = { eventKindId: string; relationship: string | null; eventDate: string | null; note: string | null; /** They confirmed the event's statement. */ confirmed?: boolean };

/** Earlier leave of the person for an event, pending or final. */
export type LeaveEventRecord = {
  leaveTypeId: string;
  key: string;
  relationship: string | null;
  eventDate: string | null;
  startDate: string;
  endDate: string;
  /** Days charged. */
  quantity: number;
  contractId: string;
};

/** The events a request with this first day is judged by; null: this leave asks for none. */
export function leaveEventsOn(versions: readonly LeaveEventVersionInUse[], on: string): LeaveEventVersionInUse | null {
  const version = versionOn(versions, on);
  return version && version.kinds.length > 0 ? version : null;
}

export type LeaveEventField = "eventKindId" | "eventRelationship" | "eventDate" | "eventNote" | "eventStatement";
export type LeaveEventProblem = { field: LeaveEventField; message: string };

const DAY_MS = 86_400_000;
export const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00.000Z`) / DAY_MS);
const isRealDay = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const time = Date.parse(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === iso;
};
const plural = (value: number, one: string, many = `${one}s`) => `${value} ${value === 1 ? one : many}`;
const daysText = (value: number, basis: LeaveEventDayBasis) => `${value} ${basis === "CALENDAR" ? "calendar" : "working"} ${value === 1 ? "day" : "days"}`;

export function addMonths(iso: string, months: number): string {
  const [year, month, date] = iso.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}

/** Whether the answers are complete and allowed by the version. */
export function checkLeaveEventAnswer(version: LeaveEventVersionInUse, answer: LeaveEventAnswer, options: { /** Leave already agreed on paper: nothing to confirm now. */ pastRecord?: boolean } = {}): { ok: true; kind: LeaveEventKindInUse } | ({ ok: false } & LeaveEventProblem) {
  const refuse = (field: LeaveEventField, message: string) => ({ ok: false as const, field, message });
  const kind = version.kinds.find((row) => row.id === answer.eventKindId);
  if (!kind) return refuse("eventKindId", "Choose what this leave is for.");
  if (kind.relationships.length > 0 && !(answer.relationship && kind.relationships.includes(answer.relationship))) {
    return refuse("eventRelationship", "Choose who this concerns.");
  }
  if (kind.relationships.length === 0 && answer.relationship) return refuse("eventRelationship", "This event doesn't ask who it concerns. Refresh the page and try again.");
  if (kind.asksEventDate && !answer.eventDate) return refuse("eventDate", "Enter the date of the event.");
  if (answer.eventDate && !isRealDay(answer.eventDate)) return refuse("eventDate", "Enter a valid date for the event.");
  if (answer.note && answer.note.length > LEAVE_EVENT_LIMITS.note) return refuse("eventNote", `Keep the private note under ${LEAVE_EVENT_LIMITS.note} characters.`);
  if (kind.statement && !answer.confirmed && !options.pastRecord) return refuse("eventStatement", "Tick the statement to confirm it.");
  return { ok: true, kind };
}

function isSameEvent(a: { key: string; relationship: string | null; eventDate: string | null }, b: { key: string; relationship: string | null; eventDate: string | null }): boolean {
  // Without a date two requests can't be told to be about one event.
  return a.eventDate != null && a.eventDate === b.eventDate && a.key === b.key && a.relationship === b.relationship;
}

/** Earlier leave gathered into events: several requests for one event count once, from its first day. */
function eventStarts(records: readonly LeaveEventRecord[]): { startDate: string; contractIds: Set<string> }[] {
  const events: { sample: LeaveEventRecord; startDate: string; contractIds: Set<string> }[] = [];
  for (const record of records) {
    const known = events.find((event) => isSameEvent(event.sample, record));
    if (known) {
      if (record.startDate < known.startDate) known.startDate = record.startDate;
      known.contractIds.add(record.contractId);
    } else events.push({ sample: record, startDate: record.startDate, contractIds: new Set([record.contractId]) });
  }
  return events;
}

/**
 * Whether leave for this event is without pay: another event of the kind,
 * itself paid, started too few months before it (paidOnceInMonths). Several
 * requests for one event share its answer.
 */
export function isLeaveEventWithoutPay(
  input: { kind: Pick<LeaveEventKindRow, "key" | "paidOnceInMonths">; leaveTypeId: string; relationship: string | null; eventDate: string | null; startDate: string },
  history: readonly LeaveEventRecord[],
): boolean {
  const months = input.kind.paidOnceInMonths;
  if (!months) return false;
  const mine: LeaveEventRecord = { leaveTypeId: input.leaveTypeId, key: input.kind.key, relationship: input.relationship, eventDate: input.eventDate, startDate: input.startDate, endDate: input.startDate, quantity: 0, contractId: "" };
  const events = eventStarts([mine, ...history.filter((row) => row.leaveTypeId === mine.leaveTypeId && row.key === mine.key)]);
  const own = events[0]!;
  let paidFrom: string | null = null;
  for (const event of [...events].sort((a, b) => a.startDate.localeCompare(b.startDate) || Number(a === own) - Number(b === own))) {
    const unpaid = paidFrom != null && event.startDate < addMonths(paidFrom, months);
    if (event === own) return unpaid;
    if (!unpaid) paidFrom = event.startDate;
  }
  return false;
}

/** The conditions of an event that aren't about its days, in plain words. */
export function leaveEventConditions(kind: LeaveEventKindRow): string[] {
  const lines: string[] = [];
  if (kind.minimumServiceMonths) lines.push(`Needs ${plural(kind.minimumServiceMonths, "month")} of service by the date of the event`);
  if (kind.minimumDaysWorked) lines.push(`Daily-paid: needs ${plural(kind.minimumDaysWorked, "day")} worked in the ${plural(kind.daysWorkedMonths ?? 0, "month")} before the event`);
  if (kind.noticeDaysBeforeEvent) lines.push(`Ask at least ${plural(kind.noticeDaysBeforeEvent, "day")} before the event`);
  if (kind.paidOnceInMonths) lines.push(`Paid once in ${plural(kind.paidOnceInMonths, "month")}, then without pay`);
  return lines;
}

export type LeaveEventCheck = {
  /** Days of this event already asked for or taken. */
  usedDays: number;
  requestedDays: number;
  /** Null: no limit set. */
  daysAllowed: number | null;
  problem: LeaveEventProblem | null;
};

/** The limits of one event against the dates asked for and the person's earlier leave. */
export function checkLeaveEventLimits(input: {
  kind: LeaveEventKindRow;
  leaveTypeId: string;
  relationship: string | null;
  eventDate: string | null;
  startDate: string;
  endDate: string;
  quantity: number;
  contractId: string;
  /** Pending or final leave of the person, this request left out. */
  history: readonly LeaveEventRecord[];
}): LeaveEventCheck {
  const { kind, eventDate, startDate } = input;
  const mine = { key: kind.key, relationship: input.relationship, eventDate };
  const lengthOf = (row: { startDate: string; endDate: string; quantity: number }) =>
    kind.dayBasis === "CALENDAR" ? dayNumber(row.endDate) - dayNumber(row.startDate) + 1 : row.quantity;
  const sameKind = input.history.filter((row) => row.leaveTypeId === input.leaveTypeId && row.key === kind.key);
  const sameEvent = sameKind.filter((row) => isSameEvent(row, mine));
  const usedDays = Math.round(sameEvent.reduce((sum, row) => sum + lengthOf(row), 0) * 100) / 100;
  const requestedDays = lengthOf(input);
  const result = (problem: LeaveEventProblem | null): LeaveEventCheck => ({ usedDays, requestedDays, daysAllowed: kind.daysAllowed, problem });

  if (eventDate) {
    const offset = dayNumber(startDate) - dayNumber(eventDate);
    if (kind.startsWithinDaysBefore != null && offset < -kind.startsWithinDaysBefore) {
      return result({ field: "eventDate", message: kind.startsWithinDaysBefore === 0 ? "This leave can't start before the event." : `This leave can start at most ${plural(kind.startsWithinDaysBefore, "day")} before the event.` });
    }
    if (kind.startsWithinDaysAfter != null && offset > kind.startsWithinDaysAfter) {
      return result({ field: "eventDate", message: kind.startsWithinDaysAfter === 0 ? "This leave can't start after the day of the event." : `This leave must start within ${plural(kind.startsWithinDaysAfter, "day")} after the event.` });
    }
  }

  if (kind.daysAllowed != null && usedDays + requestedDays > kind.daysAllowed) {
    const used = usedDays > 0 ? `, and ${usedDays} ${usedDays === 1 ? "is" : "are"} already asked for or taken` : "";
    return result({ field: "eventKindId", message: `This event allows ${daysText(kind.daysAllowed, kind.dayBasis)}${used}. These dates come to ${requestedDays}.` });
  }

  // Another request for the same event is not another event.
  if (kind.maxEvents != null && kind.period && sameEvent.length === 0) {
    const others = eventStarts(sameKind);
    const months = kind.periodMonths ?? 0;
    let count: number;
    let words: string;
    if (kind.period === "CALENDAR_YEAR") {
      count = others.filter((event) => event.startDate.slice(0, 4) === startDate.slice(0, 4)).length;
      words = `in ${startDate.slice(0, 4)}`;
    } else if (kind.period === "CONTRACT") {
      count = others.filter((event) => event.contractIds.has(input.contractId)).length;
      words = "in one contract";
    } else if (kind.period === "EVER") {
      count = others.length;
      words = "while employed here";
    } else {
      // Any stretch of N months that holds this event, whatever order they were booked in.
      const starts = [...others.map((event) => event.startDate), startDate];
      count = Math.max(...starts.filter((from) => from <= startDate && startDate < addMonths(from, months)).map((from) => starts.filter((day) => day >= from && day < addMonths(from, months)).length)) - 1;
      words = `in any ${plural(months, "month")}`;
    }
    if (count >= kind.maxEvents) return result({ field: "eventKindId", message: `This event can be used ${kind.maxEvents === 1 ? "once" : `${kind.maxEvents} times`} ${words}, and that has been reached.` });
  }
  return result(null);
}

/** One event's rules in plain words, for the settings page and its history. */
export function describeLeaveEvent(kind: LeaveEventKindRow & { documentKindName?: string | null }): string[] {
  const lines = [kind.daysAllowed == null ? "No limit on days" : `Up to ${daysText(kind.daysAllowed, kind.dayBasis)} for each event`];
  if (kind.maxEvents != null && kind.period) {
    const over = { CALENDAR_YEAR: "a calendar year", CONTRACT: "a contract", EVER: "all their time here", LAST_MONTHS: `any ${plural(kind.periodMonths ?? 0, "month")}` }[kind.period];
    lines.push(`${kind.maxEvents === 1 ? "Once" : `${kind.maxEvents} times`} in ${over}`);
  }
  if (kind.relationships.length > 0) lines.push(`For: ${kind.relationships.join(", ")}`);
  if (kind.asksEventDate && (kind.startsWithinDaysBefore != null || kind.startsWithinDaysAfter != null)) {
    const parts = [
      kind.startsWithinDaysBefore != null ? `at most ${plural(kind.startsWithinDaysBefore, "day")} before` : null,
      kind.startsWithinDaysAfter != null ? `at most ${plural(kind.startsWithinDaysAfter, "day")} after` : null,
    ].filter(Boolean);
    lines.push(`Starts ${parts.join(" or ")} the event`);
  }
  lines.push(...leaveEventConditions(kind));
  if (kind.statement) lines.push(`They confirm: "${kind.statement}"`);
  if (kind.needsDocument) lines.push(`Needs a document${kind.documentKindName ? `: ${kind.documentKindName}` : ""}`);
  return lines;
}

/** Problems that stop a draft being activated. Empty: ready. No events at all is allowed: the leave stops asking. */
export function checkLeaveEventKinds(kinds: readonly LeaveEventKindRow[], documentKinds: readonly { id: string }[]): string[] {
  const problems: string[] = [];
  const names = new Set<string>();
  const known = new Set(documentKinds.map((row) => row.id));
  const whole = (value: number | null, max: number, min = 0) => value == null || (Number.isInteger(value) && value >= min && value <= max);
  for (const kind of kinds) {
    const name = kind.name.trim();
    const label = name || "An event";
    if (name.length < 2) problems.push("Give every event a name.");
    if (names.has(name.toLowerCase())) problems.push(`Two events are called "${name}". Give them different names.`);
    names.add(name.toLowerCase());
    if (kind.daysAllowed != null && !(kind.daysAllowed > 0 && kind.daysAllowed <= LEAVE_EVENT_LIMITS.days)) problems.push(`${label}: days must be more than 0 and at most ${LEAVE_EVENT_LIMITS.days}.`);
    if (!whole(kind.maxEvents, LEAVE_EVENT_LIMITS.times, 1)) problems.push(`${label}: how often must be a whole number from 1 to ${LEAVE_EVENT_LIMITS.times}.`);
    if ((kind.maxEvents == null) !== (kind.period == null)) problems.push(`${label}: say both how often and over which time.`);
    if (kind.period === "LAST_MONTHS" && (kind.periodMonths == null || !whole(kind.periodMonths, LEAVE_EVENT_LIMITS.months, 1))) problems.push(`${label}: say how many months.`);
    if (!whole(kind.startsWithinDaysBefore, LEAVE_EVENT_LIMITS.days) || !whole(kind.startsWithinDaysAfter, LEAVE_EVENT_LIMITS.days)) problems.push(`${label}: days before and after must be whole numbers up to ${LEAVE_EVENT_LIMITS.days}.`);
    if (!kind.asksEventDate && (kind.startsWithinDaysBefore != null || kind.startsWithinDaysAfter != null)) problems.push(`${label}: ask for the date of the event, or clear the days before and after.`);
    const { minimumServiceMonths = null, minimumDaysWorked = null, daysWorkedMonths = null, noticeDaysBeforeEvent = null, paidOnceInMonths = null } = kind;
    if (![minimumServiceMonths, daysWorkedMonths, paidOnceInMonths].every((value) => whole(value, LEAVE_EVENT_LIMITS.months, 1))) problems.push(`${label}: months must be whole numbers from 1 to ${LEAVE_EVENT_LIMITS.months}.`);
    if (!whole(minimumDaysWorked, LEAVE_EVENT_LIMITS.days, 1) || !whole(noticeDaysBeforeEvent, LEAVE_EVENT_LIMITS.days, 1)) problems.push(`${label}: days worked and days of notice must be whole numbers from 1 to ${LEAVE_EVENT_LIMITS.days}.`);
    if ((minimumDaysWorked == null) !== (daysWorkedMonths == null)) problems.push(`${label}: say both the days worked and over how many months.`);
    if (!kind.asksEventDate && (minimumServiceMonths ?? minimumDaysWorked ?? noticeDaysBeforeEvent) != null) problems.push(`${label}: ask for the date of the event, or clear its service and notice.`);
    if (kind.documentKindId && !known.has(kind.documentKindId)) problems.push(`${label}: its document no longer exists. Choose it again.`);
  }
  return [...new Set(problems)];
}

/** Rows sent by the editor, tidied and capped. Null: unreadable. Keys the draft didn't have are kept only if well formed. */
export function readLeaveEventKinds(raw: string): LeaveEventKindRow[] | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data.length > LEAVE_EVENT_LIMITS.kinds) return null;
  const words = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const rows: LeaveEventKindRow[] = [];
  const keys = new Set<string>();
  for (const item of data as Record<string, unknown>[]) {
    if (!item || typeof item !== "object" || typeof item.key !== "string" || !/^[a-zA-Z0-9-]{4,64}$/.test(item.key) || keys.has(item.key)) return null;
    keys.add(item.key);
    const period = LEAVE_EVENT_PERIODS.find((value) => value === item.period) ?? null;
    const relationships = Array.isArray(item.relationships) ? item.relationships.flatMap((value) => words(value, LEAVE_EVENT_LIMITS.relationship) ?? []) : [];
    const needsDocument = item.needsDocument === true;
    rows.push({
      key: item.key,
      name: words(item.name, LEAVE_EVENT_LIMITS.name) ?? "",
      helpText: words(item.helpText, LEAVE_EVENT_LIMITS.helpText),
      relationships: [...new Set(relationships)].slice(0, LEAVE_EVENT_LIMITS.relationships),
      asksEventDate: item.asksEventDate === true,
      daysAllowed: number(item.daysAllowed),
      dayBasis: item.dayBasis === "CALENDAR" ? "CALENDAR" : "CHARGEABLE",
      maxEvents: number(item.maxEvents),
      period,
      periodMonths: period === "LAST_MONTHS" ? number(item.periodMonths) : null,
      startsWithinDaysBefore: number(item.startsWithinDaysBefore),
      startsWithinDaysAfter: number(item.startsWithinDaysAfter),
      needsDocument,
      documentKindId: needsDocument && typeof item.documentKindId === "string" && item.documentKindId ? item.documentKindId : null,
      minimumServiceMonths: number(item.minimumServiceMonths),
      minimumDaysWorked: number(item.minimumDaysWorked),
      daysWorkedMonths: number(item.daysWorkedMonths),
      noticeDaysBeforeEvent: number(item.noticeDaysBeforeEvent),
      statement: words(item.statement, LEAVE_EVENT_LIMITS.statement),
      paidOnceInMonths: number(item.paidOnceInMonths),
    });
  }
  return rows;
}

export type LeaveEventDetails = { name: string; relationship: string | null; eventDate: string | null; note: string | null; /** What they confirmed when asking. */ statement?: string | null; documentName: string | null };

/** "Death in the family · Parent · 4 Jan 2027" */
export function leaveEventLine(event: Pick<LeaveEventDetails, "name" | "relationship" | "eventDate">): string {
  return [event.name, event.relationship, event.eventDate ? formatDisplayDate(event.eventDate) : null].filter(Boolean).join(" · ");
}

/**
 * Who may read the event behind a request and its documents: the person, who
 * filed it, and HR. The people deciding it only when the version says so.
 */
export function maySeeLeaveEvent(viewer: { isOwner: boolean; isFiler: boolean; canManageLeave: boolean; isOnRoute: boolean }, approversSeeDetails: boolean): boolean {
  return viewer.isOwner || viewer.isFiler || viewer.canManageLeave || (viewer.isOnRoute && approversSeeDetails);
}
