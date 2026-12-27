/**
 * Leave rules check: which supporting documents a leave request needs, and
 * why. Pure and client-safe: the request form runs it live as the dates
 * change, and the server runs the same function on submit, on date changes
 * and before a final decision. No Prisma here.
 *
 * "One absence" joins this request with the person's other leave of the same
 * category when the gap between them is no more than the organisation's gap
 * (Leave rules), so splitting an illness into short requests does not avoid
 * a "more than N days" rule.
 */

export type LeaveDocumentRuleKind =
  | "ALWAYS"
  | "CONTINUOUS_OVER"
  | "TOTAL_OVER"
  | "ABSENCES_OVER"
  | "ORDINARY_USED_UP"
  | "CONTINUES_EARLIER";

export const LEAVE_DOCUMENT_RULE_KINDS: readonly LeaveDocumentRuleKind[] = [
  "ALWAYS",
  "CONTINUOUS_OVER",
  "TOTAL_OVER",
  "ABSENCES_OVER",
  "ORDINARY_USED_UP",
  "CONTINUES_EARLIER",
];

export const LEAVE_DOCUMENT_RULE_LABELS: Record<LeaveDocumentRuleKind, string> = {
  ALWAYS: "Every request",
  CONTINUOUS_OVER: "One absence is longer than",
  TOTAL_OVER: "This leave in a period comes to more than",
  ABSENCES_OVER: "More separate absences in a period than",
  ORDINARY_USED_UP: "The request uses up the rest of the balance",
  CONTINUES_EARLIER: "The request carries on an earlier absence",
};

export type LeaveDayBasis = "CHARGEABLE" | "CALENDAR";
export type LeaveRulePeriod = "LEAVE_YEAR" | "LAST_MONTHS";
export type LeaveRuleMatch = "ANY" | "ALL";
export type LeaveMissingDocumentMode = "BEFORE_SUBMIT" | "BEFORE_FINAL" | "AFTER_FINAL";

export const LEAVE_MISSING_DOCUMENT_MODES: readonly LeaveMissingDocumentMode[] = ["BEFORE_SUBMIT", "BEFORE_FINAL", "AFTER_FINAL"];

export const LEAVE_MISSING_DOCUMENT_LABELS: Record<LeaveMissingDocumentMode, string> = {
  BEFORE_SUBMIT: "It must come with the request",
  BEFORE_FINAL: "The request can be sent; the final decision waits for it",
  AFTER_FINAL: "The request can be decided or recorded; it stays flagged until it comes",
};

/** Defaults for a new leave type (owner, 2026-12-20). */
export const DEFAULT_MISSING_DOCUMENT_MODE_FOR_NEW_TYPES: LeaveMissingDocumentMode = "BEFORE_FINAL";
export const DEFAULT_DOCUMENT_DUE_DAYS = 5;
export const DEFAULT_DOCUMENT_REMINDER_DAYS = 2;
export const DOCUMENT_DUE_DAYS_MAX = 60;
export const DOCUMENT_REMINDER_DAYS_MAX = 30;
export const RULE_DAYS_MAX = 366;
export const RULE_COUNT_MAX = 100;
export const RULE_MONTHS_MAX = 60;

export type LeaveDocumentRule = {
  kind: LeaveDocumentRuleKind;
  /** CONTINUOUS_OVER, TOTAL_OVER: more than this many days. */
  days: number | null;
  /** ABSENCES_OVER: more than this many absences. */
  count: number | null;
  dayBasis: LeaveDayBasis;
  /** TOTAL_OVER, ABSENCES_OVER. */
  period: LeaveRulePeriod | null;
  periodMonths: number | null;
  /** The document asked for; null = any supporting document. */
  documentKindId: string | null;
  documentKindName: string | null;
};

export type LeaveDocumentRuleSet = {
  match: LeaveRuleMatch;
  rules: LeaveDocumentRule[];
  /** Null = BEFORE_SUBMIT (the behaviour before these rules). */
  missingDocumentMode: LeaveMissingDocumentMode | null;
  documentDueDays: number | null;
  documentReminderDays: number | null;
  allowsDocumentWaiver: boolean;
};

/** Gap that still counts as the same absence (Leave rules). */
export type AbsenceGapRule = { days: number; basis: "WORKING" | "CALENDAR" };

/** Another leave request of the person, as the rules see it. */
export type LeaveAbsenceRecord = {
  leaveTypeId: string;
  category: string;
  /** yyyy-mm-dd */
  startDate: string;
  endDate: string;
  /** Days charged to the balance. */
  quantity: number;
};

export type LeaveEvaluationInput = {
  request: LeaveAbsenceRecord & { leaveTypeName: string };
  ruleSet: LeaveDocumentRuleSet;
  /** The person's other requests that are pending or final (not this one). */
  history: LeaveAbsenceRecord[];
  gap: AbsenceGapRule;
  /** yyyy-mm-dd public holidays covering the history and the request. */
  holidays: ReadonlySet<string>;
  /** The leave year (balance cycle) the request falls in, yyyy-mm-dd. */
  leaveYear: { start: string; end: string } | null;
  /** Balance before this request; null when the type keeps no balance. */
  available: number | null;
  requiresBalance: boolean;
  /** yyyy-mm-dd the request is sent; sets when a missing document is due. */
  today?: string;
  /**
   * The event the leave is for needs a document, whatever the leave type's own
   * rules say. The saved check names neither the event nor the document: more
   * people read it than may know the event.
   */
  eventNeedsDocument?: boolean;
};

export type LeaveRuleCheck = {
  kind: LeaveDocumentRuleKind;
  met: boolean;
  /** Plain words: what was counted, and the limit. */
  text: string;
  documentKindName: string | null;
};

export type LeaveEvaluation = {
  version: 1;
  absence: {
    from: string;
    to: string;
    chargeableDays: number;
    calendarDays: number;
    /** Requests in this absence, this one included. */
    requests: number;
    continuesEarlier: boolean;
  };
  ordinary: { available: number | null; requested: number; remainingAfter: number | null };
  documents: {
    required: boolean;
    match: LeaveRuleMatch;
    /** The rules that asked for a document (empty when none is needed). */
    reasons: LeaveRuleCheck[];
    /** Every rule and whether it was met. */
    checks: LeaveRuleCheck[];
    /** Distinct documents asked for, in rule order ("Supporting document" when a rule names none). */
    documentKinds: string[];
    mode: LeaveMissingDocumentMode;
    dueDays: number;
    reminderDays: number;
    allowsWaiver: boolean;
    /** When a missing document is due (working days after sending); null when none is needed. */
    dueOn: string | null;
  };
  gap: AbsenceGapRule;
  rules: LeaveDocumentRule[];
  /** Extended sick leave (step 3): days past the balance under a policy. Absent: none. */
  sick?: SickLeaveEvaluation;
};

/** The part of a sick request past the ordinary balance, as worked out at submit. */
export type SickLeaveEvaluation = {
  extendedQuantity: number;
  extendedFrom: string;
  policyId: string;
  policyName: string;
  policyVersionId: string;
  policyVersion: number;
  model: "STRUCTURED" | "DISCRETIONARY" | "HYBRID";
  counting: "CONTINUOUS" | "CUMULATIVE";
  /** OPEN: this request opens a case. JOIN: it carries on an open one. */
  caseAction: "OPEN" | "JOIN";
  caseNumber: string | null;
  /** Proposed stages for the extended days (empty when an officer decides). */
  parts: { stage: number; stageName: string | null; from: string; to: string; days: number; payClassName: string }[];
  /** Days past the policy's last stage: an officer decides them. */
  pastLastStage: number;
  /** Pay for extended days waits for a decision (owner, 2026-12-20). */
  payHeld: true;
};

export const ANY_DOCUMENT_LABEL = "Supporting document";
/** Stands in for the event's own document, which only authorised people see named. */
export const EVENT_DOCUMENT_LABEL = "Document for the event";

const DAY_MS = 86_400_000;

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`) / DAY_MS);
}

function isoFromDayNumber(value: number): string {
  return new Date(value * DAY_MS).toISOString().slice(0, 10);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isWorkingDay(day: number, holidays: ReadonlySet<string>): boolean {
  const weekday = new Date(day * DAY_MS).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.has(isoFromDayNumber(day));
}

/** Days strictly between `end` and `start` (0 when they touch or overlap). */
export function absenceGapDays(end: string, start: string, basis: AbsenceGapRule["basis"], holidays: ReadonlySet<string>): number {
  const from = dayNumber(end) + 1;
  const to = dayNumber(start) - 1;
  if (to < from) return 0;
  if (basis === "CALENDAR") return to - from + 1;
  let count = 0;
  for (let day = from; day <= to; day += 1) if (isWorkingDay(day, holidays)) count += 1;
  return count;
}

function calendarDaysOf(record: { startDate: string; endDate: string }): number {
  return dayNumber(record.endDate) - dayNumber(record.startDate) + 1;
}

/**
 * Requests joined into absences: sorted by start, a request joins the open
 * absence when it overlaps it or starts within the gap after it ends.
 */
export function groupAbsences<T extends { startDate: string; endDate: string }>(
  records: T[],
  gap: AbsenceGapRule,
  holidays: ReadonlySet<string>,
): T[][] {
  const sorted = [...records].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
  const groups: T[][] = [];
  let lastEnd: string | null = null;
  for (const record of sorted) {
    const current = groups[groups.length - 1];
    if (current && lastEnd && (record.startDate <= lastEnd || absenceGapDays(lastEnd, record.startDate, gap.basis, holidays) <= gap.days)) {
      current.push(record);
      if (record.endDate > lastEnd) lastEnd = record.endDate;
    } else {
      groups.push([record]);
      lastEnd = record.endDate;
    }
  }
  return groups;
}

function addMonthsIso(iso: string, months: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay))).toISOString().slice(0, 10);
}

/** The window a TOTAL_OVER or ABSENCES_OVER rule counts over. */
export function ruleWindow(
  rule: Pick<LeaveDocumentRule, "period" | "periodMonths">,
  request: { startDate: string; endDate: string },
  leaveYear: { start: string; end: string } | null,
): { start: string; end: string; text: string } {
  if (rule.period === "LAST_MONTHS" && rule.periodMonths && rule.periodMonths > 0) {
    const start = isoFromDayNumber(dayNumber(addMonthsIso(request.endDate, -rule.periodMonths)) + 1);
    return { start, end: request.endDate, text: `in the last ${rule.periodMonths} month${rule.periodMonths === 1 ? "" : "s"}` };
  }
  if (leaveYear) return { start: leaveYear.start, end: leaveYear.end, text: "this leave year" };
  const year = request.startDate.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31`, text: "this year" };
}

function daysWord(value: number, basis: LeaveDayBasis): string {
  const shown = round2(value);
  return `${shown} ${basis === "CALENDAR" ? "calendar " : ""}day${shown === 1 ? "" : "s"}`;
}

function formatIso(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

export function resolveMissingDocumentMode(mode: LeaveMissingDocumentMode | null | undefined): LeaveMissingDocumentMode {
  return mode ?? "BEFORE_SUBMIT";
}

/** Runs the leave type's document rules for one request. */
export function evaluateLeaveApplication(input: LeaveEvaluationInput): LeaveEvaluation {
  const { request, ruleSet, gap, holidays } = input;
  const self = { ...request, isSelf: true as const };
  const sameCategory = input.history
    .filter((record) => record.category === request.category)
    .map((record) => ({ ...record, isSelf: false as const }));
  const absences = groupAbsences([...sameCategory, self], gap, holidays);
  const ownAbsence = absences.find((group) => group.some((record) => record.isSelf)) ?? [self];
  const earlier = ownAbsence.filter((record) => !record.isSelf && record.startDate < request.startDate);
  const absence = {
    from: ownAbsence.reduce((min, record) => (record.startDate < min ? record.startDate : min), request.startDate),
    to: ownAbsence.reduce((max, record) => (record.endDate > max ? record.endDate : max), request.endDate),
    chargeableDays: round2(ownAbsence.reduce((sum, record) => sum + record.quantity, 0)),
    calendarDays: ownAbsence.reduce((sum, record) => sum + calendarDaysOf(record), 0),
    requests: ownAbsence.length,
    continuesEarlier: earlier.length > 0,
  };
  const remainingAfter =
    input.requiresBalance && input.available != null ? round2(input.available - request.quantity) : null;

  const sameType = [...input.history.filter((record) => record.leaveTypeId === request.leaveTypeId), request];

  const checks: LeaveRuleCheck[] = ruleSet.rules.map((rule) => {
    const documentKindName = rule.documentKindName;
    switch (rule.kind) {
      case "ALWAYS":
        return { kind: rule.kind, met: true, text: `${request.leaveTypeName} always needs a document.`, documentKindName };
      case "CONTINUOUS_OVER": {
        const limit = rule.days ?? 0;
        const counted = rule.dayBasis === "CALENDAR" ? absence.calendarDays : absence.chargeableDays;
        const joined =
          absence.requests > 1 ? ` (with ${absence.requests - 1} other request${absence.requests === 2 ? "" : "s"}, ${formatIso(absence.from)} to ${formatIso(absence.to)})` : "";
        return {
          kind: rule.kind,
          met: counted > limit,
          text: `This absence comes to ${daysWord(counted, rule.dayBasis)}${joined}; a document is needed after ${daysWord(limit, rule.dayBasis)}.`,
          documentKindName,
        };
      }
      case "TOTAL_OVER": {
        const limit = rule.days ?? 0;
        const window = ruleWindow(rule, request, input.leaveYear);
        const inWindow = sameType.filter((record) => record.startDate >= window.start && record.startDate <= window.end);
        const counted = round2(
          inWindow.reduce((sum, record) => sum + (rule.dayBasis === "CALENDAR" ? calendarDaysOf(record) : record.quantity), 0),
        );
        return {
          kind: rule.kind,
          met: counted > limit,
          text: `${request.leaveTypeName} ${window.text} comes to ${daysWord(counted, rule.dayBasis)} with this request; a document is needed after ${daysWord(limit, rule.dayBasis)}.`,
          documentKindName,
        };
      }
      case "ABSENCES_OVER": {
        const limit = rule.count ?? 0;
        const window = ruleWindow(rule, request, input.leaveYear);
        const inWindow = sameType.filter((record) => record.endDate >= window.start && record.startDate <= window.end);
        const counted = groupAbsences(inWindow, gap, holidays).length;
        return {
          kind: rule.kind,
          met: counted > limit,
          text: `This is absence ${counted} of ${request.leaveTypeName.toLowerCase()} ${window.text}; a document is needed after ${limit} absence${limit === 1 ? "" : "s"}.`,
          documentKindName,
        };
      }
      case "ORDINARY_USED_UP":
        return {
          kind: rule.kind,
          met: remainingAfter != null && remainingAfter <= 0,
          text:
            remainingAfter == null
              ? `${request.leaveTypeName} keeps no balance.`
              : remainingAfter <= 0
                ? `This uses up the rest of the ${request.leaveTypeName.toLowerCase()} balance.`
                : `${daysWord(remainingAfter, "CHARGEABLE")} of the balance would be left.`,
          documentKindName,
        };
      case "CONTINUES_EARLIER": {
        const first = earlier[0];
        return {
          kind: rule.kind,
          met: earlier.length > 0,
          text: first
            ? `This carries on an earlier absence (from ${formatIso(absence.from)}).`
            : "This is the start of a new absence.",
          documentKindName,
        };
      }
    }
  });

  const met = checks.filter((check) => check.met);
  const byRules =
    checks.length > 0 && (ruleSet.match === "ALL" ? met.length === checks.length : met.length > 0);
  const eventCheck: LeaveRuleCheck[] = input.eventNeedsDocument
    ? [{ kind: "ALWAYS", met: true, text: "What this leave is for needs a document.", documentKindName: EVENT_DOCUMENT_LABEL }]
    : [];
  const required = byRules || eventCheck.length > 0;
  const reasons = [...(byRules ? met : []), ...eventCheck];
  checks.push(...eventCheck);
  const documentKinds = [...new Set(reasons.map((reason) => reason.documentKindName ?? ANY_DOCUMENT_LABEL))];
  const dueDays = ruleSet.documentDueDays ?? DEFAULT_DOCUMENT_DUE_DAYS;
  const dueOn = required && input.today ? addWorkingDays(input.today, dueDays, holidays) : null;

  return {
    version: 1,
    absence,
    ordinary: { available: input.available, requested: round2(request.quantity), remainingAfter },
    documents: {
      required,
      match: ruleSet.match,
      reasons,
      checks,
      documentKinds,
      mode: resolveMissingDocumentMode(ruleSet.missingDocumentMode),
      dueDays,
      reminderDays: ruleSet.documentReminderDays ?? DEFAULT_DOCUMENT_REMINDER_DAYS,
      allowsWaiver: ruleSet.allowsDocumentWaiver,
      dueOn,
    },
    gap,
    rules: ruleSet.rules,
  };
}

/** The working day `days` working days after `from` (weekends and holidays skipped). */
export function addWorkingDays(from: string, days: number, holidays: ReadonlySet<string>): string {
  let day = dayNumber(from);
  let left = Math.max(0, Math.floor(days));
  while (left > 0) {
    day += 1;
    if (isWorkingDay(day, holidays)) left -= 1;
  }
  return isoFromDayNumber(day);
}

/** Reads a saved evaluation (request.evaluation); null when there is none or it is not one. */
export function parseLeaveEvaluation(value: unknown): LeaveEvaluation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<LeaveEvaluation>;
  if (record.version !== 1 || !record.documents || !record.absence) return null;
  return record as LeaveEvaluation;
}

/** Whether a needed document is still missing on a request. */
export function leaveDocumentOutstanding(input: {
  evaluation: unknown;
  attachmentCount: number;
  physicalDocumentReceived: boolean;
  waived: boolean;
}): boolean {
  const evaluation = parseLeaveEvaluation(input.evaluation);
  if (!evaluation?.documents.required) return false;
  return input.attachmentCount === 0 && !input.physicalDocumentReceived && !input.waived;
}

/**
 * Why a final decision must wait, or null. Only BEFORE_FINAL holds it:
 * BEFORE_SUBMIT never lets the request in without the document, and
 * AFTER_FINAL lets it be decided and keeps it flagged.
 */
export function documentHoldsFinalDecision(input: {
  evaluation: unknown;
  attachmentCount: number;
  physicalDocumentReceived: boolean;
  waived: boolean;
}): string | null {
  const evaluation = parseLeaveEvaluation(input.evaluation);
  if (!evaluation || evaluation.documents.mode !== "BEFORE_FINAL") return null;
  if (!leaveDocumentOutstanding(input)) return null;
  const kinds = evaluation.documents.documentKinds.join(", ") || ANY_DOCUMENT_LABEL;
  return `The final decision waits for the ${kinds.toLowerCase()}. Upload it on the request, record a paper copy, or (where the leave type allows) HR can waive it with a reason.`;
}

/** Checks one rule as typed in the leave type form. Returns the clean rule or a message. */
export function checkLeaveDocumentRule(raw: {
  kind: unknown;
  days?: unknown;
  count?: unknown;
  dayBasis?: unknown;
  period?: unknown;
  periodMonths?: unknown;
  documentKindId?: unknown;
}): { ok: true; rule: Omit<LeaveDocumentRule, "documentKindName"> } | { ok: false; message: string } {
  const kind = raw.kind as LeaveDocumentRuleKind;
  if (!LEAVE_DOCUMENT_RULE_KINDS.includes(kind)) return { ok: false, message: "Choose what each document rule looks at." };
  const number = (value: unknown) => (value == null || value === "" ? null : Number(value));
  const dayBasis: LeaveDayBasis = raw.dayBasis === "CALENDAR" ? "CALENDAR" : "CHARGEABLE";
  const documentKindId = typeof raw.documentKindId === "string" && raw.documentKindId ? raw.documentKindId : null;
  let days: number | null = null;
  let count: number | null = null;
  let period: LeaveRulePeriod | null = null;
  let periodMonths: number | null = null;
  if (kind === "CONTINUOUS_OVER" || kind === "TOTAL_OVER") {
    days = number(raw.days);
    if (days == null || !Number.isFinite(days) || days < 0 || days > RULE_DAYS_MAX || Math.round(days * 2) !== days * 2) {
      return { ok: false, message: `Enter the number of days for "${LEAVE_DOCUMENT_RULE_LABELS[kind]}" (0 to ${RULE_DAYS_MAX}, whole or half days).` };
    }
  }
  if (kind === "ABSENCES_OVER") {
    count = number(raw.count);
    if (count == null || !Number.isInteger(count) || count < 0 || count > RULE_COUNT_MAX) {
      return { ok: false, message: `Enter the number of absences (0 to ${RULE_COUNT_MAX}).` };
    }
  }
  if (kind === "TOTAL_OVER" || kind === "ABSENCES_OVER") {
    period = raw.period === "LAST_MONTHS" ? "LAST_MONTHS" : "LEAVE_YEAR";
    if (period === "LAST_MONTHS") {
      periodMonths = number(raw.periodMonths);
      if (periodMonths == null || !Number.isInteger(periodMonths) || periodMonths < 1 || periodMonths > RULE_MONTHS_MAX) {
        return { ok: false, message: `Enter how many months to look back (1 to ${RULE_MONTHS_MAX}).` };
      }
    }
  }
  return {
    ok: true,
    rule: {
      kind,
      days,
      count,
      dayBasis: kind === "CONTINUOUS_OVER" || kind === "TOTAL_OVER" ? dayBasis : "CHARGEABLE",
      period,
      periodMonths,
      documentKindId,
    },
  };
}

/**
 * What a request page shows about documents. Requests sent before the
 * leave rules check (no saved evaluation) fall back to the leave type's old
 * "requires document / after N days" setting, as they were judged then.
 */
export function leaveDocumentStatus(input: {
  evaluation: unknown;
  legacy: { requiresDocument: boolean; documentRequiredAfter: string | null; requestedQuantity: string };
  attachmentCount: number;
  physicalDocumentReceived: boolean;
  waived: boolean;
}): {
  required: boolean;
  satisfied: boolean;
  outstanding: boolean;
  reasons: string[];
  documentKinds: string[];
  mode: LeaveMissingDocumentMode;
  dueOn: string | null;
  reminderDays: number | null;
  allowsWaiver: boolean;
  holdsFinal: boolean;
} {
  const evaluation = parseLeaveEvaluation(input.evaluation);
  const legacyRequired =
    input.legacy.requiresDocument &&
    (input.legacy.documentRequiredAfter == null || Number(input.legacy.requestedQuantity) > Number(input.legacy.documentRequiredAfter));
  const required = evaluation ? evaluation.documents.required : legacyRequired;
  const onFile = input.attachmentCount > 0 || input.physicalDocumentReceived;
  const satisfied = !required || onFile || input.waived;
  const mode = evaluation?.documents.mode ?? "BEFORE_SUBMIT";
  return {
    required,
    satisfied,
    outstanding: !satisfied,
    reasons: evaluation?.documents.reasons.map((reason) => reason.text) ?? [],
    documentKinds: evaluation?.documents.documentKinds ?? (required ? [ANY_DOCUMENT_LABEL] : []),
    mode,
    dueOn: evaluation?.documents.dueOn ?? null,
    reminderDays: evaluation?.documents.reminderDays ?? null,
    allowsWaiver: evaluation?.documents.allowsWaiver ?? false,
    holdsFinal: !satisfied && mode === "BEFORE_FINAL",
  };
}

const DOCUMENT_OPEN_STATUSES = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"];

/** Documents can be added while a request is waiting or once it is approved or recorded. */
export function canAddLeaveDocument(input: { status: string; isOwner: boolean; canManageLeave: boolean; isOnRoute: boolean }): boolean {
  return DOCUMENT_OPEN_STATUSES.includes(input.status) && (input.isOwner || input.canManageLeave || input.isOnRoute);
}

/** A missing document can be waived when the leave type allows it and the request is still live. */
export function leaveDocumentWaivable(input: { status: string; outstanding: boolean; allowsWaiver: boolean }): boolean {
  return input.allowsWaiver && input.outstanding && DOCUMENT_OPEN_STATUSES.includes(input.status);
}

export const DOCUMENT_WAIVER_REASON_MIN = 10;
export const DOCUMENT_WAIVER_REASON_MAX = 1000;

function plainDays(days: number, basis: LeaveDayBasis): string {
  const word = basis === "CALENDAR" ? "calendar day" : "day";
  return `${days} ${word}${days === 1 ? "" : "s"}`;
}

function plainPeriod(rule: Pick<LeaveDocumentRule, "period" | "periodMonths">): string {
  return rule.period === "LAST_MONTHS" ? `in ${rule.periodMonths} month${rule.periodMonths === 1 ? "" : "s"}` : "in a leave year";
}

/** One rule in plain words, e.g. "One absence longer than 2 days → Medical certificate". */
export function describeLeaveDocumentRule(rule: LeaveDocumentRule): string {
  const what = rule.documentKindName ?? ANY_DOCUMENT_LABEL;
  const when = (() => {
    switch (rule.kind) {
      case "ALWAYS":
        return "Every request";
      case "CONTINUOUS_OVER":
        return `One absence longer than ${plainDays(rule.days ?? 0, rule.dayBasis)}`;
      case "TOTAL_OVER":
        return `More than ${plainDays(rule.days ?? 0, rule.dayBasis)} ${plainPeriod(rule)}`;
      case "ABSENCES_OVER":
        return `More than ${rule.count ?? 0} absence${rule.count === 1 ? "" : "s"} ${plainPeriod(rule)}`;
      case "ORDINARY_USED_UP":
        return "The balance is used up";
      case "CONTINUES_EARLIER":
        return "It carries on an earlier absence";
    }
  })();
  return `${when} → ${what}`;
}

/** A leave type's rules in one line, for lists. */
export function summariseLeaveDocumentRules(set: Pick<LeaveDocumentRuleSet, "match" | "rules">): string {
  if (set.rules.length === 0) return "No document required";
  const parts = set.rules.map(describeLeaveDocumentRule);
  if (parts.length === 1) return parts[0];
  return `${set.match === "ALL" ? "All of" : "Any of"}: ${parts.join("; ")}`;
}

/** A saved rule row (database) as the rules engine reads it. */
export function toLeaveDocumentRule(rule: {
  kind: LeaveDocumentRuleKind;
  days: { toString(): string } | null;
  count: number | null;
  dayBasis: LeaveDayBasis;
  period: LeaveRulePeriod | null;
  periodMonths: number | null;
  documentKindId: string | null;
  documentKind: { name: string } | null;
}): LeaveDocumentRule {
  return {
    kind: rule.kind,
    days: rule.days == null ? null : Number(rule.days.toString()),
    count: rule.count,
    dayBasis: rule.dayBasis,
    period: rule.period,
    periodMonths: rule.periodMonths,
    documentKindId: rule.documentKindId,
    documentKindName: rule.documentKind?.name ?? null,
  };
}

/** The select for saved rules, in order. */
export const LEAVE_DOCUMENT_RULES_SELECT = {
  orderBy: [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }],
  select: { kind: true, days: true, count: true, dayBasis: true, period: true, periodMonths: true, documentKindId: true, documentKind: { select: { name: true } } },
} satisfies { orderBy: unknown[]; select: unknown };

const DAY = 86_400_000;

/**
 * What the daily job owes one request with a missing document: the next
 * reminder (numbered, so each is sent once) or the overdue notice (once).
 * Reminders run every `reminderDays` from the later of the day the request
 * was sent and the first day of leave, up to the due day; the overdue notice
 * the day after. Null: nothing today.
 */
export function leaveDocumentNoticeDue(input: {
  dueOn: string;
  sentOn: string;
  reminderDays: number | null;
  today: string;
}): { kind: "remind"; number: number } | { kind: "overdue" } | null {
  if (input.today > input.dueOn) return { kind: "overdue" };
  const every = input.reminderDays ?? 0;
  if (every <= 0) return null;
  const since = Math.floor((Date.parse(`${input.today}T00:00:00Z`) - Date.parse(`${input.sentOn}T00:00:00Z`)) / DAY);
  if (since < every) return null;
  return { kind: "remind", number: Math.floor(since / every) };
}
