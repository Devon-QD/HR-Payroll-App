/**
 * Resumption of duty, after leave, and assumption of duty, at the start of a
 * contract: one process with two names. Who signs, and when. Pure rules, client-safe. Days are ISO dates.
 */
import { formatDisplayDate } from "@/src/lib/format";
import { addIsoDays, countWorkingDays, isWorkingDay, nextWorkingDay } from "@/src/modules/hr/lib/whos-out-live";

export const DUTY_KINDS = ["LEAVE", "CONTRACT"] as const;
export type DutyKind = (typeof DUTY_KINDS)[number];
export const DUTY_TITLE: Record<DutyKind, string> = { LEAVE: "Resumption of duty", CONTRACT: "Assumption of duty" };
export const DUTY_PREFIX: Record<DutyKind, string> = { LEAVE: "RD", CONTRACT: "AD" };
/** Inside a sentence. */
export const dutyName = (kind: string) => DUTY_TITLE[kind === "CONTRACT" ? "CONTRACT" : "LEAVE"].toLowerCase();
export const DUTY_STATUSES = ["AWAITING_EMPLOYEE", "AWAITING_SUPERVISOR", "AWAITING_HR", "COMPLETED", "CANCELLED"] as const;
export type DutyStatus = (typeof DUTY_STATUSES)[number];
export const OPEN_DUTY = ["AWAITING_EMPLOYEE", "AWAITING_SUPERVISOR", "AWAITING_HR"] as const;
export const isOpenDuty = (status: string) => (OPEN_DUTY as readonly string[]).includes(status);
export const DUTY_STATUS_LABEL: Record<DutyStatus, string> = {
  AWAITING_EMPLOYEE: "Waiting for the employee",
  AWAITING_SUPERVISOR: "Waiting for the supervisor",
  AWAITING_HR: "Waiting for HR",
  COMPLETED: "Signed",
  CANCELLED: "Cancelled",
};

// ---- Settings -------------------------------------------------------------

export const DUTY_SETTING_CODE = "hr.assumption_of_duty";
export type DutySettings = {
  on: boolean;
  /** Any vacation leave, however short. */
  vacation: boolean;
  /** Sick, personal and other leave of at least this many working days. 0 = never. */
  otherLeaveDays: number;
  contracts: boolean;
  /** Ask on every page, until the employee signs. */
  popup: boolean;
  /** Nothing due before this day gets a form, so old leave and contracts are left alone. */
  from: string;
};
export const DUTY_DEFAULTS = { on: true, vacation: true, otherLeaveDays: 1, contracts: true, popup: true } as const;
export const MAX_OTHER_LEAVE_DAYS = 60;

const isIso = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00.000Z`).toISOString().startsWith(value);
export const isoDate = (value: unknown): string | null => (isIso(value) ? value : null);

/** Null when nothing usable is stored: the first daily run then starts it from that day. */
export function parseDutySettings(raw: unknown): DutySettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isIso(r.from)) return null;
  const days = Number(r.otherLeaveDays);
  return {
    on: r.on !== false,
    vacation: r.vacation !== false,
    otherLeaveDays: Number.isInteger(days) && days >= 0 && days <= MAX_OTHER_LEAVE_DAYS ? days : DUTY_DEFAULTS.otherLeaveDays,
    contracts: r.contracts !== false,
    popup: r.popup !== false,
    from: r.from,
  };
}

// ---- When a form is needed ------------------------------------------------

export type LeaveSpan = { id: string; start: string; end: string; category: string; /** Its leave type asks for a return to duty. */ returnAsked: boolean };

export function leaveNeedsForm(leave: LeaveSpan, settings: DutySettings, holidays: ReadonlySet<string>): boolean {
  if (leave.returnAsked) return true;
  if (leave.category === "VACATION") return settings.vacation;
  return settings.otherLeaveDays > 0 && countWorkingDays(leave.start, leave.end, holidays) >= settings.otherLeaveDays;
}

/** The first working day from `day` on that no approved leave covers, and the leave passed on the way. */
export function firstDayAtWork(day: string, leave: readonly LeaveSpan[], holidays: ReadonlySet<string>): { day: string; passed: LeaveSpan[] } {
  const passed: LeaveSpan[] = [];
  let at = isWorkingDay(day, holidays) ? day : nextWorkingDay(day, holidays);
  for (let i = 0; i <= leave.length; i += 1) {
    const next = leave.find((l) => l.start <= at && l.end >= at);
    if (!next) break;
    passed.push(next);
    at = nextWorkingDay(next.end, holidays);
  }
  return { day: at, passed };
}

/**
 * The day somebody is due back from this leave. Null when they go straight
 * into other leave that has its own form: one return, one form.
 */
export function dueBack(leave: LeaveSpan, all: readonly LeaveSpan[], settings: DutySettings, holidays: ReadonlySet<string>): string | null {
  const { day, passed } = firstDayAtWork(addIsoDays(leave.end, 1), all.filter((l) => l.id !== leave.id), holidays);
  return passed.some((l) => leaveNeedsForm(l, settings, holidays)) ? null : day;
}

/** The last day of leave when somebody is back at work on `day`. Null when no working day of it was taken. */
export function lastDayOfLeave(start: string, day: string, holidays: ReadonlySet<string>): string | null {
  for (let at = addIsoDays(day, -1); at >= start; at = addIsoDays(at, -1)) if (isWorkingDay(at, holidays)) return at;
  return null;
}

/** Call-back days must fall after the first day of the leave and before it is over. */
export function checkRecallDay(leave: { start: string; end: string }, day: string | null, today: string): string | null {
  if (!day) return "Enter the day they are needed.";
  if (leave.end < today) return "This leave has ended.";
  if (day < today) return "That day has passed.";
  if (day <= leave.start) return "That is before any of the leave is taken. Cancel the leave instead.";
  if (day > leave.end) return "The leave is over by then, so there is nothing to call them back from.";
  return null;
}

/** Amendments, extensions and salary changes carry on the same engagement. */
export const contractNeedsForm = (changeType: string) => changeType === "INITIAL" || changeType === "RENEWAL";

// ---- What the form says ---------------------------------------------------

export type DutyDetails = {
  name: string;
  employeeNumber: string;
  position: string | null;
  department: string | null;
  supervisor: string | null;
  /** "Vacation leave" or the contract number. */
  about: string;
  from: string;
  to: string | null;
};

export function parseDutyDetails(raw: unknown): DutyDetails {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    name: text(r.name), employeeNumber: text(r.employeeNumber), position: text(r.position) || null, department: text(r.department) || null,
    supervisor: text(r.supervisor) || null, about: text(r.about), from: text(r.from), to: text(r.to) || null,
  };
}

/** The words above the signature. */
export const dutyDeclaration = (kind: DutyKind, details: DutyDetails, resumedOn: string | null, recalled = false) => {
  const on = resumedOn ? formatDisplayDate(resumedOn) : "the date written beside my signature";
  return kind === "LEAVE"
    ? `I resumed the duties of my position on ${on}, ${recalled ? "when I was called back from" : resumedOn && details.to && resumedOn <= details.to ? "before the end of" : "after"} ${details.about.toLowerCase()} from ${formatDisplayDate(details.from)} to ${formatDisplayDate(details.to ?? details.from)}.`
    : `I assumed the duties of my position on ${on}, under ${details.about}, which starts on ${formatDisplayDate(details.from)}.`;
};

// ---- Dates ----------------------------------------------------------------

/** The days somebody could truthfully have resumed on. */
export function resumeRange(kind: DutyKind, details: DutyDetails, today: string): { min: string; max: string } {
  const min = kind === "LEAVE" ? addIsoDays(details.from, 1) : details.from;
  return { min: min > today ? today : min, max: today };
}

export function checkResumeDate(kind: DutyKind, details: DutyDetails, day: string | null, today: string): string | null {
  if (!day) return "Enter the day.";
  if (day > today) return "That day has not come yet.";
  if (day < resumeRange(kind, details, today).min) return kind === "LEAVE" ? "That is before the leave was taken. If the leave was not taken, cancel it instead." : "That is before the contract starts.";
  return null;
}

export type DutyGap = "EARLY" | "LATE" | null;
/** Early: back while the leave was still running. Late: after the day they were due. */
export function dutyGap(kind: DutyKind, details: DutyDetails, expectedOn: string, day: string): DutyGap {
  if (kind === "LEAVE" && details.to && day <= details.to) return "EARLY";
  return day > expectedOn ? "LATE" : null;
}

export const gapAdvice = (kind: DutyKind, gap: DutyGap): string | null =>
  gap === "EARLY" ? "They came back before the leave ended. Change its last day, or cancel it if none of it was taken, so the unused days go back to their balance."
  : gap === "LATE" ? (kind === "LEAVE" ? "They came back later than expected. Extend the leave, or record the extra days as an absence." : "They started later than the contract. Check whether the start date or their pay has to change.")
  : null;

// ---- Who may do what ------------------------------------------------------

export type DutyViewer = { userId: string; employeeId: string | null; /** May act for HR on this kind of form. */ isHr: boolean };
type Row = { kind: string; status: string; employeeId: string; supervisorUserId: string | null; expectedOn: string; /** Somebody has already confirmed the day. */ confirmed?: boolean; recalled?: boolean };

export function dutyRights(row: Row, viewer: DutyViewer, today: string) {
  const own = viewer.employeeId != null && viewer.employeeId === row.employeeId;
  const supervisor = !own && row.supervisorUserId === viewer.userId;
  // Nobody signs for HR on a form about themself.
  const hr = viewer.isHr && !own;
  const open = isOpenDuty(row.status);
  return {
    view: own || supervisor || viewer.isHr,
    own,
    supervisor,
    hr,
    sign: own && row.status === "AWAITING_EMPLOYEE",
    /** Put right what they signed, until somebody confirms it. */
    resign: own && !row.confirmed && (row.status === "AWAITING_SUPERVISOR" || row.status === "AWAITING_HR"),
    confirm: row.status === "AWAITING_SUPERVISOR" && (supervisor || hr),
    notBack: row.status === "AWAITING_EMPLOYEE" && (own || supervisor) && row.expectedOn <= today,
    paper: hr && (row.status === "AWAITING_EMPLOYEE" || row.status === "AWAITING_SUPERVISOR"),
    settle: hr && row.status === "AWAITING_HR",
    cancel: hr && open,
    reopen: hr && !open,
    remove: hr,
    dropRecall: row.recalled === true && row.status === "AWAITING_EMPLOYEE" && (supervisor || hr),
  };
}

/** Which list a form belongs in for this person. Null = nothing to show. */
export function dutyTodo(row: Row & { notBack: boolean; employeeHasLogin: boolean }, viewer: DutyViewer, today: string): { tab: "todo" | "waiting"; ask: string } | null {
  const can = dutyRights(row, viewer, today);
  if (!isOpenDuty(row.status)) return null;
  // Opened early, or the leave was made longer: nothing is due yet.
  if (row.status === "AWAITING_EMPLOYEE" && row.expectedOn > today) return null;
  if (can.sign) return { tab: "todo", ask: "Sign" };
  if (can.own) return { tab: "waiting", ask: row.status === "AWAITING_HR" ? "With HR" : "With your supervisor" };
  if (can.supervisor && row.status === "AWAITING_SUPERVISOR") return { tab: "todo", ask: "Confirm" };
  // From the day after: are they back?
  if (can.notBack && row.expectedOn < today && !row.notBack) return { tab: "todo", ask: "Not signed" };
  if (can.hr) {
    if (row.status === "AWAITING_HR") return { tab: "todo", ask: "Settle" };
    if (row.notBack) return { tab: "todo", ask: "Not at work" };
    if (row.status === "AWAITING_EMPLOYEE" && !row.employeeHasLogin) return { tab: "todo", ask: "Record paper form" };
    if (row.status === "AWAITING_SUPERVISOR" && !row.supervisorUserId) return { tab: "todo", ask: "Confirm" };
  }
  return null;
}
