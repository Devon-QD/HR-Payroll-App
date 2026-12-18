/**
 * Sidebar counts (one per nav item). Pure rules, client-safe.
 * null = the item is hidden or not for this person (no badge).
 */
export type NavCounts = {
  inbox: number | null;
  /** Messages: unread direct messages + my requests with news + my desk-queue work. */
  messages: number | null;
  helpRequests: number | null;
  helpDesk: number | null;
  announcements: number | null;
  /** Sign-off: contracts and policies waiting for my signature. */
  signOff: number | null;
  /** Consumables: store lines low or out (people who manage supplies). */
  lowStock: number | null;
};

export type NavCountKey = keyof NavCounts;

export const EMPTY_NAV_COUNTS: NavCounts = {
  inbox: null,
  messages: null,
  helpRequests: null,
  helpDesk: null,
  announcements: null,
  signOff: null,
  lowStock: null,
};

/** Clients poll this often (and on navigation / after actions). */
export const NAV_COUNTS_POLL_MS = 30_000;

export function parseNavCounts(value: unknown): NavCounts {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : null);
  return {
    inbox: n(v.inbox),
    messages: n(v.messages),
    helpRequests: n(v.helpRequests),
    helpDesk: n(v.helpDesk),
    announcements: n(v.announcements),
    signOff: n(v.signOff),
    lowStock: n(v.lowStock),
  };
}

export function badgeText(count: number): string {
  return count > 99 ? "99+" : String(count);
}

const ACTIVE = new Set(["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF"]);

function unread(lastActivityAt: Date, lastReadAt: Date | null | undefined): boolean {
  return !lastReadAt || lastReadAt.getTime() < lastActivityAt.getTime();
}

/** Help & requests: your own tickets with something new from the desk (not closed). */
export function countsForRequester(ticket: { status: string; lastActivityAt: Date }, lastReadAt: Date | null | undefined): boolean {
  return ticket.status !== "CLOSED" && unread(ticket.lastActivityAt, lastReadAt);
}

/**
 * Help desk: active tickets in the handler's queues (the caller already
 * applies the desk / confidential visibility rules) that are unassigned or
 * assigned to them, and that they have not read since the last activity.
 * Reading the ticket clears it.
 */
export function countsForHandler(
  ticket: { status: string; assigneeUserId: string | null; lastActivityAt: Date },
  viewerId: string,
  lastReadAt: Date | null | undefined,
): boolean {
  return (
    ACTIVE.has(ticket.status) &&
    (ticket.assigneeUserId == null || ticket.assigneeUserId === viewerId) &&
    unread(ticket.lastActivityAt, lastReadAt)
  );
}

/**
 * Not a sidebar item: the bell adds these To do items to its unread
 * notifications (unread To do items no unread notification already
 * announces; help-desk work is counted on Messages instead).
 */
export function parseTodoExtra(value: unknown): number | null {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const x = v.todoExtra;
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : null;
}
