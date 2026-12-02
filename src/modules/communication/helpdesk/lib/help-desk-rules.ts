/**
 * Pure help-desk rules (no Prisma; client-safe): settings, working-day
 * targets, status flow, who may see a ticket, and where it sits in each
 * person's inbox. Business clock: Trinidad and Tobago (UTC−4, no DST).
 */
import {
  CATEGORY_BY_CODE,
  type DeskCategory,
  type DeskCode,
  DESK_CATEGORIES,
  DESKS,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_ON_STAFF" | "RESOLVED" | "CLOSED";
export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_ON_STAFF: "Waiting on staff",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

/** What the requester reads (they are the "staff" the desk waits on). */
export const REQUESTER_STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: "Sent",
  IN_PROGRESS: "In progress",
  WAITING_ON_STAFF: "Waiting for your reply",
  RESOLVED: "Resolved · please confirm",
  CLOSED: "Closed",
};

export type StatusTone = "info" | "warning" | "success" | "secondary" | "default";

export const STATUS_TONE: Record<TicketStatus, StatusTone> = {
  OPEN: "default",
  IN_PROGRESS: "warning",
  WAITING_ON_STAFF: "info",
  RESOLVED: "success",
  CLOSED: "secondary",
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};

export const PRIORITIES: TicketPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];

export function parsePriority(value: unknown): TicketPriority | null {
  return typeof value === "string" && (PRIORITIES as string[]).includes(value) ? (value as TicketPriority) : null;
}

export const ACTIVE_STATUSES: TicketStatus[] = ["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF"];

// ── Settings ─────────────────────────────────────────────────────────────

export const HELPDESK_SETTING_CODE = "helpdesk.settings";

export type CategoryTargets = { firstReplyDays: number; resolutionDays: number };

export type HelpDeskSettings = {
  /** Resolved tickets close by themselves after this many days without a reply. */
  autoCloseDays: number;
  /** Per-category overrides of the built-in targets. */
  targets: Record<string, CategoryTargets>;
  /**
   * Named confidential handlers in order (lead first, then backup). Each must
   * hold desk.confidential to count. Empty = every holder of desk.confidential.
   */
  confidentialHandlerUserIds: string[];
};

export const DEFAULT_AUTO_CLOSE_DAYS = 3;
const MAX_TARGET_DAYS = 60;

function intIn(value: unknown, min: number, max: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function parseHelpDeskSettings(value: unknown): HelpDeskSettings {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const targets: Record<string, CategoryTargets> = {};
  const raw = (v.targets && typeof v.targets === "object" ? v.targets : {}) as Record<string, unknown>;
  for (const category of DESK_CATEGORIES) {
    const t = raw[category.code] as Record<string, unknown> | undefined;
    if (!t || typeof t !== "object") continue;
    const first = intIn(t.firstReplyDays, 1, MAX_TARGET_DAYS);
    const resolution = intIn(t.resolutionDays, 1, MAX_TARGET_DAYS);
    if (first != null && resolution != null && resolution >= first) {
      targets[category.code] = { firstReplyDays: first, resolutionDays: resolution };
    }
  }
  const handlers = Array.isArray(v.confidentialHandlerUserIds)
    ? [...new Set(v.confidentialHandlerUserIds.filter((x): x is string => typeof x === "string" && x.length > 0))]
    : [];
  return {
    autoCloseDays: intIn(v.autoCloseDays, 1, 30) ?? DEFAULT_AUTO_CLOSE_DAYS,
    targets,
    confidentialHandlerUserIds: handlers,
  };
}

export function targetsFor(category: DeskCategory, settings: HelpDeskSettings): CategoryTargets {
  return (
    settings.targets[category.code] ?? {
      firstReplyDays: category.firstReplyDays,
      resolutionDays: category.resolutionDays,
    }
  );
}

/**
 * Confidential handlers: the named ones (in order) who still hold the
 * permission, or — when none are named — everyone who holds it.
 */
export function confidentialHandlers(settings: HelpDeskSettings, holders: readonly string[]): string[] {
  const holding = new Set(holders);
  const named = settings.confidentialHandlerUserIds.filter((id) => holding.has(id));
  return named.length > 0 ? named : [...holders];
}

// ── Working days (Mon–Fri, organisation holidays excluded) ───────────────

const DAY_MS = 86_400_000;
export const BUSINESS_UTC_OFFSET_HOURS = -4;

function localDayKey(at: Date, offsetHours = BUSINESS_UTC_OFFSET_HOURS): string {
  return new Date(at.getTime() + offsetHours * 3_600_000).toISOString().slice(0, 10);
}

export function isWorkingDay(dayKey: string, holidays: ReadonlySet<string>): boolean {
  const dow = new Date(`${dayKey}T00:00:00.000Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidays.has(dayKey);
}

/** Same local clock time, `days` working days later. */
export function addWorkingDays(start: Date, days: number, holidays: ReadonlySet<string> = new Set()): Date {
  let at = start.getTime();
  let left = days;
  while (left > 0) {
    at += DAY_MS;
    if (isWorkingDay(localDayKey(new Date(at)), holidays)) left -= 1;
  }
  return new Date(at);
}

/** Milliseconds between a and b, not counting weekend and holiday (local) days. */
export function workingMsBetween(a: Date, b: Date, holidays: ReadonlySet<string> = new Set()): number {
  if (b.getTime() <= a.getTime()) return 0;
  const offset = BUSINESS_UTC_OFFSET_HOURS * 3_600_000;
  let total = 0;
  let cursor = a.getTime();
  const end = b.getTime();
  while (cursor < end) {
    // End of the local day containing `cursor`, in UTC ms.
    const localMidnight = Math.floor((cursor + offset) / DAY_MS) * DAY_MS + DAY_MS - offset;
    const sliceEnd = Math.min(localMidnight, end);
    if (isWorkingDay(localDayKey(new Date(cursor)), holidays)) total += sliceEnd - cursor;
    cursor = sliceEnd;
  }
  return total;
}

export type TargetProgress = {
  /** 0–100 of the target used so far. */
  percent: number;
  overdue: boolean;
  /** "6 h left", "2 days left", "Overdue by 3 h". */
  label: string;
  tone: "success" | "warning" | "destructive";
};

function spanLabel(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (hours < 24) return `${Math.round(hours)} h`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function targetProgress(input: {
  from: Date;
  due: Date;
  now: Date;
  holidays?: ReadonlySet<string>;
}): TargetProgress {
  const holidays = input.holidays ?? new Set<string>();
  const total = Math.max(1, workingMsBetween(input.from, input.due, holidays));
  if (input.now.getTime() >= input.due.getTime()) {
    const late = workingMsBetween(input.due, input.now, holidays);
    return { percent: 100, overdue: true, label: late > 0 ? `Overdue by ${spanLabel(late)}` : "Due now", tone: "destructive" };
  }
  const used = workingMsBetween(input.from, input.now, holidays);
  const left = Math.max(0, total - used);
  const percent = Math.min(100, Math.round((used / total) * 100));
  return {
    percent,
    overdue: false,
    label: `${spanLabel(left)} left`,
    tone: percent >= 75 ? "warning" : "success",
  };
}

/** "in 22 min", "in 3 h", "in 2 days" — how long a reply took (working time). */
export function tookLabel(from: Date, to: Date, holidays: ReadonlySet<string> = new Set()): string {
  return spanLabel(Math.max(60_000, workingMsBetween(from, to, holidays)));
}

// ── Numbers ──────────────────────────────────────────────────────────────

export function ticketNumber(desk: DeskCode, year: number, sequence: number): string {
  return `${desk}-${year}-${String(sequence).padStart(4, "0")}`;
}

export function nextTicketSequence(existingNumbers: readonly string[], desk: DeskCode, year: number): number {
  const prefix = `${desk}-${year}-`;
  let max = 0;
  for (const n of existingNumbers) {
    if (!n.startsWith(prefix)) continue;
    const seq = Number(n.slice(prefix.length));
    if (Number.isInteger(seq) && seq > max) max = seq;
  }
  return max + 1;
}

// ── Who sees what ────────────────────────────────────────────────────────

export type TicketAccessInput = {
  ticket: {
    desk: DeskCode;
    confidential: boolean;
    requesterUserId: string;
    assigneeUserId: string | null;
  };
  viewer: { userId: string; permissions: readonly string[] };
  /** Confidential handlers of the organisation (from settings + permission). */
  confidentialHandlerIds: readonly string[];
};

export type TicketAccess = {
  /** Can open the ticket at all. */
  view: boolean;
  /** Is the requester. */
  requester: boolean;
  /** Can act as the desk: reply, note, assign, resolve. */
  handle: boolean;
};

const DESK_PERMISSION: Record<DeskCode, string> = Object.fromEntries(DESKS.map((d) => [d.code, d.permission])) as Record<
  DeskCode,
  string
>;

/**
 * Non-confidential: the requester, and anyone who handles that desk.
 * Confidential: the requester and the assigned confidential handler only.
 * An unassigned confidential ticket is visible to the confidential
 * handlers so one can take it (the form always assigns one, so this only
 * happens if the assignee lost the permission). Nobody handles their own.
 */
export function ticketAccess(input: TicketAccessInput): TicketAccess {
  const { ticket, viewer } = input;
  const requester = ticket.requesterUserId === viewer.userId;
  let handle = false;
  if (!requester) {
    if (ticket.confidential) {
      const isHandler =
        viewer.permissions.includes("desk.confidential") && input.confidentialHandlerIds.includes(viewer.userId);
      handle =
        isHandler && (ticket.assigneeUserId === viewer.userId || ticket.assigneeUserId === null);
    } else {
      handle = viewer.permissions.includes(DESK_PERMISSION[ticket.desk]);
    }
  }
  return { view: requester || handle, requester, handle };
}

// ── Status flow ──────────────────────────────────────────────────────────

export type TicketAction =
  | "REQUESTER_REPLY"
  | "DESK_REPLY"
  | "DESK_REPLY_AND_WAIT"
  | "NOTE"
  | "RESOLVE"
  | "CONFIRM"
  | "REOPEN"
  | "AUTO_CLOSE"
  | "WITHDRAW";

/** Next status after an action, or an error message when it is not allowed. */
export function nextStatus(status: TicketStatus, action: TicketAction): TicketStatus | { error: string } {
  const closed = status === "CLOSED";
  switch (action) {
    case "REQUESTER_REPLY":
      if (closed) return { error: "This request is closed. Start a new one if you still need help." };
      if (status === "RESOLVED") return { error: "This request is resolved. Reopen it to reply." };
      return status === "WAITING_ON_STAFF" ? "IN_PROGRESS" : status;
    case "DESK_REPLY":
    case "DESK_REPLY_AND_WAIT":
      if (closed || status === "RESOLVED") return { error: "Reopen is up to the requester; this request is already resolved." };
      return action === "DESK_REPLY_AND_WAIT" ? "WAITING_ON_STAFF" : "IN_PROGRESS";
    case "NOTE":
      return status;
    case "RESOLVE":
      if (closed || status === "RESOLVED") return { error: "This request is already resolved." };
      return "RESOLVED";
    case "CONFIRM":
      if (status !== "RESOLVED") return { error: "Only a resolved request can be confirmed." };
      return "CLOSED";
    case "REOPEN":
      if (status !== "RESOLVED") return { error: "Only a resolved request can be reopened." };
      return "IN_PROGRESS";
    case "AUTO_CLOSE":
      if (status !== "RESOLVED") return { error: "Only resolved requests close automatically." };
      return "CLOSED";
    case "WITHDRAW":
      if (status === "RESOLVED") return { error: "This request is resolved. Confirm it or reopen it instead." };
      if (closed) return { error: "This request is already closed." };
      return "CLOSED";
  }
}

// ── Requester: delete or withdraw ────────────────────────────────────────

export type EngagementMessage = {
  kind: "REQUEST" | "REPLY" | "NOTE" | "EVENT";
  authorUserId: string | null;
};

/**
 * Has anyone on the desk replied or acted? Any desk reply or internal note,
 * any event a person other than the requester caused (assignment, priority,
 * resolve…), or any status other than OPEN. The automatic assignment of a
 * confidential ticket at creation has no author, so it does not count.
 */
export function deskHasEngaged(input: {
  status: TicketStatus;
  firstRepliedAt: Date | string | null;
  requesterUserId: string;
  messages: readonly EngagementMessage[];
}): boolean {
  if (input.status !== "OPEN" || input.firstRepliedAt) return true;
  return input.messages.some(
    (m) =>
      m.kind === "REPLY" ||
      m.kind === "NOTE" ||
      (m.kind === "EVENT" && m.authorUserId !== null && m.authorUserId !== input.requesterUserId),
  );
}

export type RequesterRemoval = {
  /** Remove the request completely: only before the desk has engaged. */
  canDelete: boolean;
  /** Close it as no longer needed: once the desk has engaged, while still open. */
  canWithdraw: boolean;
};

/** What the requester may do to take a request back. Only the requester. */
export function requesterRemoval(input: {
  viewerIsRequester: boolean;
  status: TicketStatus;
  engaged: boolean;
}): RequesterRemoval {
  if (!input.viewerIsRequester) return { canDelete: false, canWithdraw: false };
  const open = input.status === "OPEN" || input.status === "IN_PROGRESS" || input.status === "WAITING_ON_STAFF";
  return {
    canDelete: input.status === "OPEN" && !input.engaged,
    canWithdraw: open && input.engaged,
  };
}

/** Resolved tickets with no reply from the requester close after N days. */
export function isAutoCloseDue(input: { status: TicketStatus; resolvedAt: Date | null; now: Date; autoCloseDays: number }): boolean {
  if (input.status !== "RESOLVED" || !input.resolvedAt) return false;
  return input.now.getTime() - input.resolvedAt.getTime() >= input.autoCloseDays * DAY_MS;
}

// ── Desk tabs and inbox placement ────────────────────────────────────────

export type DeskTab = "open" | "mine" | "waiting" | "resolved";

export const DESK_TABS: { id: DeskTab; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "mine", label: "Assigned to me" },
  { id: "waiting", label: "Waiting on staff" },
  { id: "resolved", label: "Resolved" },
];

export function parseDeskTab(value: string | undefined): DeskTab {
  return value === "mine" || value === "waiting" || value === "resolved" ? value : "open";
}

export function inDeskTab(
  ticket: { status: TicketStatus; assigneeUserId: string | null },
  tab: DeskTab,
  viewerId: string,
): boolean {
  switch (tab) {
    case "open":
      return ticket.status === "OPEN" || ticket.status === "IN_PROGRESS";
    case "mine":
      return ticket.assigneeUserId === viewerId && ACTIVE_STATUSES.includes(ticket.status);
    case "waiting":
      return ticket.status === "WAITING_ON_STAFF";
    case "resolved":
      return ticket.status === "RESOLVED" || ticket.status === "CLOSED";
  }
}

/**
 * Inbox tab for the requester: waiting on them (a question, or "confirm
 * resolved") is To do; with the desk is Waiting on others; closed is Done.
 */
export function requesterInboxTab(status: TicketStatus): "todo" | "waiting" | "done" {
  if (status === "WAITING_ON_STAFF" || status === "RESOLVED") return "todo";
  if (status === "CLOSED") return "done";
  return "waiting";
}

/**
 * Inbox tab for a desk handler: unassigned or assigned-to-me open work is
 * To do; waiting on the requester (or for them to confirm) is Waiting on
 * others; null = not in this person's inbox (someone else's ticket).
 */
export function handlerInboxTab(
  ticket: { status: TicketStatus; assigneeUserId: string | null },
  viewerId: string,
): "todo" | "waiting" | "done" | null {
  const mineOrPool = ticket.assigneeUserId === null || ticket.assigneeUserId === viewerId;
  if (!mineOrPool) return null;
  if (ticket.status === "OPEN" || ticket.status === "IN_PROGRESS") return "todo";
  if (ticket.assigneeUserId !== viewerId) return null;
  if (ticket.status === "CLOSED") return "done";
  return "waiting";
}

export function isUnread(lastActivityAt: Date, lastReadAt: Date | null | undefined): boolean {
  return !lastReadAt || lastReadAt.getTime() < lastActivityAt.getTime();
}

export function categoryFor(code: string): DeskCategory | null {
  return CATEGORY_BY_CODE.get(code) ?? null;
}

/**
 * Pick the assignee for a new ticket. Confidential: the handler the
 * requester chose (must be a confidential handler and not the requester),
 * else the first handler (the lead) — then a dated delegation or an away
 * alternate from the workflow engine applies when the delegate is a
 * confidential handler too. Others: unassigned (the desk pool).
 */
export function chooseAssignee(input: {
  confidential: boolean;
  requesterUserId: string;
  requestedHandlerId: string | null;
  confidentialHandlerIds: readonly string[];
  delegateOf: (userId: string) => string | null;
}): string | null {
  if (!input.confidential) return null;
  const eligible = input.confidentialHandlerIds.filter((id) => id !== input.requesterUserId);
  // The requester's explicit choice is final: a delegation must never hand
  // the case to the person they chose to avoid.
  if (input.requestedHandlerId && eligible.includes(input.requestedHandlerId)) return input.requestedHandlerId;
  const primary = eligible[0] ?? null;
  if (!primary) return null;
  const delegate = input.delegateOf(primary);
  return delegate && delegate !== input.requesterUserId && eligible.includes(delegate) ? delegate : primary;
}
