/**
 * Unified Messages (pure, client-safe): one list mixing direct-message
 * conversations and help-desk requests, its filters, search and counts.
 *
 * The rows themselves are built on the server, already limited to what the
 * viewer may see (participant-only conversations; requests they asked, or
 * that their desk visibility rules allow — confidential tickets only for
 * their confidential handler). Nothing here widens that set.
 */
import type { DeskCode } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import type { DeskTab, TargetProgress, TicketPriority, TicketStatus } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";

export type DirectRow = {
  type: "direct";
  id: string;
  href: string;
  kind: "DIRECT" | "GROUP";
  title: string;
  initials: string;
  participantCount: number;
  /** Last activity (ISO). */
  at: string;
  preview: string | null;
  previewFromSelf: boolean;
  previewSender: string | null;
  unread: number;
  muted: boolean;
  /** Archived by this person (and nothing new since). */
  archived: boolean;
};

export type RequestRow = {
  type: "request";
  /** requester = my own request; handler = in one of my desk queues. */
  role: "requester" | "handler";
  id: string;
  href: string;
  number: string;
  desk: DeskCode;
  categoryLabel: string;
  confidential: boolean;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  requesterName: string;
  assigneeName: string | null;
  assigneeUserId: string | null;
  at: string;
  /** New messages since the viewer last opened it (at least 1 when there is any new activity). */
  unread: number;
  progress: TargetProgress | null;
  withdrawn: boolean;
  /** My own requests only: archived by me (and nothing new since). Never for queue rows. */
  archived: boolean;
  /**
   * Deleted from my side (and nothing new since). Hidden everywhere, except
   * that a handler still finds it in the Desk queue while it is active, so
   * no open request is dropped.
   */
  deletedForMe: boolean;
};

export type UnifiedRow = DirectRow | RequestRow;

export type UnifiedFilter = "all" | "direct" | "mine" | "queue" | "archived";

export const UNIFIED_FILTERS: { id: UnifiedFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "direct", label: "Direct" },
  { id: "mine", label: "My requests" },
  { id: "queue", label: "Desk queue" },
  { id: "archived", label: "Archived" },
];

export function parseFilter(value: string | null | undefined): UnifiedFilter {
  return value === "direct" || value === "mine" || value === "queue" || value === "archived" ? value : "all";
}

/** Conversations and my own requests can be archived; desk-queue rows never (archive never affects the desk). */
export function canArchive(row: UnifiedRow): boolean {
  return row.type === "direct" || row.role === "requester";
}

export function requestHref(id: string): string {
  return `/messages/r/${id}`;
}

export function conversationHref(id: string): string {
  return `/messages/${id}`;
}

const ACTIVE: ReadonlySet<TicketStatus> = new Set(["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF"]);

/** Newest activity first; ties broken by id so the order is stable. */
export function mergeRows(direct: readonly DirectRow[], requests: readonly RequestRow[]): UnifiedRow[] {
  const seen = new Set<string>();
  const rows: UnifiedRow[] = [];
  // A request can be both mine and (in theory) in a queue; deskWhere never
  // returns the viewer's own requests, but de-duplicate defensively — the
  // requester row wins.
  for (const r of [...requests].sort((a, b) => (a.role === b.role ? 0 : a.role === "requester" ? -1 : 1))) {
    if (seen.has(`r:${r.id}`)) continue;
    seen.add(`r:${r.id}`);
    rows.push(r);
  }
  rows.push(...direct);
  return rows.sort((a, b) => {
    const t = Date.parse(b.at) - Date.parse(a.at);
    return t !== 0 ? t : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Queue work that is mine to look at: active and unassigned or assigned to me. */
export function isMyQueueWork(row: RequestRow, viewerId: string): boolean {
  return row.role === "handler" && ACTIVE.has(row.status) && (row.assigneeUserId === null || row.assigneeUserId === viewerId);
}

/**
 * "All": every conversation, all my requests, and from the desk queues the
 * work that is mine to look at (active, unassigned or mine) plus anything I
 * resolved that is waiting for the requester to confirm.
 */
export function inAllView(row: UnifiedRow, viewerId: string): boolean {
  if (row.type === "direct" || row.role === "requester") return true;
  return isMyQueueWork(row, viewerId) || (row.status === "RESOLVED" && row.assigneeUserId === viewerId);
}

/** The desk tabs inside "Desk queue" (as on the old /desk page). */
export function inQueueTab(row: RequestRow, tab: DeskTab, viewerId: string): boolean {
  switch (tab) {
    case "open":
      return row.status === "OPEN" || row.status === "IN_PROGRESS";
    case "mine":
      return row.assigneeUserId === viewerId && ACTIVE.has(row.status);
    case "waiting":
      return row.status === "WAITING_ON_STAFF";
    case "resolved":
      return row.status === "RESOLVED" || row.status === "CLOSED";
  }
}

export type ListView = {
  filter: UnifiedFilter;
  /** Desk queue only: which desk, and which tab. */
  desk: DeskCode | null;
  tab: DeskTab;
  viewerId: string;
};

/** A request deleted from my side: still in the Desk queue while active (handlers). */
export function deletedRowInView(row: RequestRow, view: ListView): boolean {
  return (
    view.filter === "queue" &&
    row.role === "handler" &&
    ACTIVE.has(row.status) &&
    (view.desk === null || row.desk === view.desk) &&
    inQueueTab(row, view.tab, view.viewerId)
  );
}

export function rowInView(row: UnifiedRow, view: ListView): boolean {
  if (row.type === "request" && row.deletedForMe) return deletedRowInView(row, view);
  // Archived rows live only under "Archived".
  if (view.filter === "archived") return row.archived;
  if (row.archived) return false;
  switch (view.filter) {
    case "all":
      return inAllView(row, view.viewerId);
    case "direct":
      return row.type === "direct";
    case "mine":
      return row.type === "request" && row.role === "requester";
    case "queue":
      return (
        row.type === "request" &&
        row.role === "handler" &&
        (view.desk === null || row.desk === view.desk) &&
        inQueueTab(row, view.tab, view.viewerId)
      );
  }
}

/** Case-insensitive search over people (conversation names), request subjects, numbers and requester names. */
export function matchesSearch(row: UnifiedRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack =
    row.type === "direct"
      ? [row.title]
      : [row.subject, row.number, row.requesterName, row.categoryLabel, row.assigneeName ?? ""];
  return haystack.some((s) => s.toLowerCase().includes(q));
}

export function visibleRows(rows: readonly UnifiedRow[], view: ListView, query: string): UnifiedRow[] {
  return rows.filter((r) => rowInView(r, view) && matchesSearch(r, query));
}

/** What a row contributes to the Messages count (same rules as /api/nav-counts). */
export function countedUnread(row: UnifiedRow, viewerId: string): number {
  if (row.archived) return 0;
  if (row.type === "request" && row.deletedForMe) return 0;
  if (row.type === "direct") return row.unread;
  if (row.unread === 0) return 0;
  if (row.role === "requester") return row.status === "CLOSED" ? 0 : 1;
  return isMyQueueWork(row, viewerId) ? 1 : 0;
}

export type FilterCounts = Record<UnifiedFilter, number>;

/** Unread per filter chip; "all" is the sidebar's Messages count. */
export function filterCounts(rows: readonly UnifiedRow[], viewerId: string): FilterCounts {
  const counts: FilterCounts = { all: 0, direct: 0, mine: 0, queue: 0, archived: 0 };
  for (const row of rows) {
    const n = countedUnread(row, viewerId);
    if (n === 0) continue;
    counts.all += n;
    if (row.type === "direct") counts.direct += n;
    else if (row.role === "requester") counts.mine += n;
    else counts.queue += n;
  }
  return counts;
}

/**
 * The one sidebar count: unread direct messages + requests of mine with
 * something new + desk-queue work. null only when the person has none of
 * the three (Board members), so the item is hidden.
 */
export function combinedMessagesCount(parts: {
  direct: number | null;
  myRequests: number | null;
  deskQueue: number | null;
}): number | null {
  const values = [parts.direct, parts.myRequests, parts.deskQueue];
  if (values.every((v) => v === null)) return null;
  return values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
}

/** Desks shown in the queue switcher: the ones the person handles, plus HR for a confidential handler. */
export function queueDesks(input: { desks: readonly DeskCode[]; isConfidentialHandler: boolean }): DeskCode[] {
  return (["HR", "ACCOUNTS", "ASSETS"] as DeskCode[]).filter(
    (d) => input.desks.includes(d) || (d === "HR" && input.isConfidentialHandler),
  );
}

/** Where an old /help or /desk link lands now (also used by next.config redirects' tests). */
export function legacyHelpDeskTarget(pathname: string, params: URLSearchParams): string | null {
  const ticket = params.get("ticket");
  if (pathname === "/help") return "/messages?filter=mine";
  if (pathname === "/help/new") return params.get("desk") ? `/messages/r/new?desk=${encodeURIComponent(params.get("desk")!)}` : "/messages/r/new";
  const help = pathname.match(/^\/help\/([^/]+)$/);
  if (help) return requestHref(help[1]!);
  if (pathname === "/desk/settings") return "/settings/help-desk";
  if (pathname === "/desk") {
    if (ticket) return requestHref(ticket);
    const q = new URLSearchParams({ filter: "queue" });
    if (params.get("desk")) q.set("desk", params.get("desk")!);
    if (params.get("tab")) q.set("tab", params.get("tab")!);
    return `/messages?${q.toString()}`;
  }
  return null;
}

// ── Live markers ─────────────────────────────────────────────────────────

export type TicketMarkerRow = {
  id: string;
  updatedAt: Date;
  lastActivityAt: Date;
  status: string;
  assigneeUserId: string | null;
  priority: string;
  closeReason: string | null;
};

/**
 * A ticket's change marker (hashed before it leaves the server). A
 * requester's marker uses only what the requester can see — activity time,
 * status, assignee, priority — never `updatedAt`, which also moves for
 * internal notes and desk-only events. A handler's uses `updatedAt`, so
 * notes, assignment and priority changes reach the desk live.
 */
export function ticketMarker(t: TicketMarkerRow, role: "requester" | "handler", readAt: Date | undefined | null): string {
  const read = readAt?.getTime() ?? 0;
  return role === "requester"
    ? `r:${t.id}:${t.lastActivityAt.getTime()}:${t.status}:${t.assigneeUserId ?? "-"}:${t.priority}:${t.closeReason ?? "-"}:${read}`
    : `h:${t.id}:${t.updatedAt.getTime()}:${read}`;
}
