import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { cache } from "react";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  categoryLabel,
  CATEGORY_BY_CODE,
  CONFIDENTIAL_PERMISSION,
  DESK_BY_CODE,
  type DeskCode,
  handledDesks,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  deskHasEngaged,
  type DeskTab,
  DESK_TABS,
  requesterRemoval,
  handlerInboxTab,
  inDeskTab,
  isUnread,
  requesterInboxTab,
  type TargetProgress,
  targetProgress,
  type TicketPriority,
  type TicketStatus,
  ticketAccess,
  tookLabel,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import {
  deskHandlers,
  type DeskPerson,
  loadConfidentialHandlers,
  loadHelpDeskSettings,
  loadHolidaySet,
  userNames,
} from "@/src/modules/communication/helpdesk/services/help-desk-directory";

export type DeskViewer = {
  userId: string;
  organizationId: string;
  employeeId: string | null;
  permissions: string[];
  isBoard: boolean;
  desks: DeskCode[];
  isConfidentialHandler: boolean;
  canConfigure: boolean;
};

/** Who is looking, and what they may do on the help desk. */
export const getDeskViewer = cache(async function getDeskViewer(): Promise<DeskViewer> {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const permissions = capabilities?.permissions ?? [];
  const isBoard = user.employee?.workforceCategory === "BOARD";
  const desks = isBoard ? [] : handledDesks(permissions);
  let isConfidentialHandler = false;
  if (!isBoard && permissions.includes(CONFIDENTIAL_PERMISSION)) {
    const handlers = await loadConfidentialHandlers(user.organizationId);
    isConfidentialHandler = handlers.some((h) => h.id === user.id);
  }
  return {
    userId: user.id,
    organizationId: user.organizationId,
    employeeId: user.employeeId,
    permissions,
    isBoard,
    desks,
    isConfidentialHandler,
    canConfigure: permissions.includes("desk.settings"),
  };
});

export const listSelect = {
  id: true,
  number: true,
  desk: true,
  category: true,
  confidential: true,
  subject: true,
  status: true,
  priority: true,
  requesterUserId: true,
  assigneeUserId: true,
  createdAt: true,
  lastActivityAt: true,
  firstReplyDueAt: true,
  resolutionDueAt: true,
  firstRepliedAt: true,
  resolvedAt: true,
  closeReason: true,
} satisfies Prisma.HelpDeskTicketSelect;

type ListRow = Prisma.HelpDeskTicketGetPayload<{ select: typeof listSelect }>;

export type TicketListItem = {
  id: string;
  number: string;
  desk: DeskCode;
  category: string;
  categoryLabel: string;
  confidential: boolean;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  requesterName: string;
  assigneeName: string | null;
  assigneeUserId: string | null;
  createdAt: string;
  lastActivityAt: string;
  unread: boolean;
  /** Resolution target while active; null once resolved. */
  progress: TargetProgress | null;
  /** Closed by the requester as no longer needed. */
  withdrawn: boolean;
  /** Requester only: delete (nobody on the desk has replied or acted) / withdraw. */
  canDelete: boolean;
  canWithdraw: boolean;
};

function progressFor(row: ListRow, now: Date, holidays: ReadonlySet<string>): TargetProgress | null {
  if (row.status === "RESOLVED" || row.status === "CLOSED") return null;
  return targetProgress({ from: row.createdAt, due: row.resolutionDueAt, now, holidays });
}

/** Desk replies, notes and person-authored events per ticket (for delete / withdraw). */
async function engagementMessages(ticketIds: string[]) {
  if (ticketIds.length === 0) return new Map<string, { kind: "REQUEST" | "REPLY" | "NOTE" | "EVENT"; authorUserId: string | null }[]>();
  const rows = await prisma.helpDeskMessage.findMany({
    where: { ticketId: { in: ticketIds }, kind: { in: ["REPLY", "NOTE", "EVENT"] } },
    select: { ticketId: true, kind: true, authorUserId: true },
  });
  const map = new Map<string, { kind: "REQUEST" | "REPLY" | "NOTE" | "EVENT"; authorUserId: string | null }[]>();
  for (const r of rows) map.set(r.ticketId, [...(map.get(r.ticketId) ?? []), { kind: r.kind, authorUserId: r.authorUserId }]);
  return map;
}

export async function toListItems(rows: ListRow[], viewerId: string, organizationId: string): Promise<TicketListItem[]> {
  if (rows.length === 0) return [];
  const own = rows.filter((r) => r.requesterUserId === viewerId).map((r) => r.id);
  const [names, reads, holidays, engagement] = await Promise.all([
    userNames(rows.flatMap((r) => [r.requesterUserId, r.assigneeUserId])),
    prisma.helpDeskTicketRead.findMany({
      where: { userId: viewerId, ticketId: { in: rows.map((r) => r.id) } },
      select: { ticketId: true, lastReadAt: true },
    }),
    loadHolidaySet(organizationId, new Date()),
    engagementMessages(own),
  ]);
  const readAt = new Map(reads.map((r) => [r.ticketId, r.lastReadAt]));
  const now = new Date();
  return rows.map((r) => {
    const removal = requesterRemoval({
      viewerIsRequester: r.requesterUserId === viewerId,
      status: r.status as TicketStatus,
      engaged: deskHasEngaged({
        status: r.status as TicketStatus,
        firstRepliedAt: r.firstRepliedAt,
        requesterUserId: r.requesterUserId,
        messages: engagement.get(r.id) ?? [],
      }),
    });
    return {
    id: r.id,
    number: r.number,
    desk: r.desk as DeskCode,
    category: r.category,
    categoryLabel: categoryLabel(r.category),
    confidential: r.confidential,
    subject: r.subject,
    status: r.status as TicketStatus,
    priority: r.priority as TicketPriority,
    requesterName: names.get(r.requesterUserId) ?? "Former user",
    assigneeName: r.assigneeUserId ? (names.get(r.assigneeUserId) ?? null) : null,
    assigneeUserId: r.assigneeUserId,
    createdAt: r.createdAt.toISOString(),
    lastActivityAt: r.lastActivityAt.toISOString(),
    unread: isUnread(r.lastActivityAt, readAt.get(r.id)),
    progress: progressFor(r, now, holidays),
    withdrawn: r.closeReason === "WITHDRAWN",
    canDelete: removal.canDelete,
    canWithdraw: removal.canWithdraw,
    };
  });
}

/** The requester's own tickets, newest activity first. */
export async function listMyRequests(viewer: DeskViewer): Promise<TicketListItem[]> {
  const rows = await prisma.helpDeskTicket.findMany({
    where: { organizationId: viewer.organizationId, requesterUserId: viewer.userId, deletedAt: null },
    select: listSelect,
    orderBy: { lastActivityAt: "desc" },
    take: 200,
  });
  return toListItems(rows, viewer.userId, viewer.organizationId);
}

/**
 * Where-clause for tickets a desk handler may see on one desk. Shared
 * queues never include confidential tickets: a confidential ticket shows
 * only to its assignee (or, unassigned, to confidential handlers). Never
 * the viewer's own requests (those are under "My requests").
 */
export function deskWhere(viewer: DeskViewer, desk: DeskCode): Prisma.HelpDeskTicketWhereInput {
  const shared: Prisma.HelpDeskTicketWhereInput = { confidential: false };
  const confidential: Prisma.HelpDeskTicketWhereInput[] = viewer.isConfidentialHandler
    ? [{ confidential: true, OR: [{ assigneeUserId: viewer.userId }, { assigneeUserId: null }] }]
    : [];
  return {
    organizationId: viewer.organizationId,
    deletedAt: null,
    desk,
    NOT: { requesterUserId: viewer.userId },
    OR: [...(viewer.desks.includes(desk) ? [shared] : []), ...confidential],
  };
}

export type DeskQueue = {
  desk: DeskCode;
  tab: DeskTab;
  items: TicketListItem[];
  counts: Record<DeskTab, number>;
};

export const CLOSED_WINDOW_DAYS = 60;

export async function getDeskQueue(viewer: DeskViewer, desk: DeskCode, tab: DeskTab): Promise<DeskQueue> {
  const since = new Date(Date.now() - CLOSED_WINDOW_DAYS * 86_400_000);
  const rows = await prisma.helpDeskTicket.findMany({
    where: {
      ...deskWhere(viewer, desk),
      AND: [{ OR: [{ status: { not: "CLOSED" } }, { closedAt: { gte: since } }] }],
    },
    select: listSelect,
    orderBy: { lastActivityAt: "desc" },
    take: 300,
  });
  const counts = Object.fromEntries(
    DESK_TABS.map((t) => [
      t.id,
      rows.filter((r) => inDeskTab({ status: r.status as TicketStatus, assigneeUserId: r.assigneeUserId }, t.id, viewer.userId)).length,
    ]),
  ) as Record<DeskTab, number>;
  const inTab = rows.filter((r) =>
    inDeskTab({ status: r.status as TicketStatus, assigneeUserId: r.assigneeUserId }, tab, viewer.userId),
  );
  return { desk, tab, items: await toListItems(inTab, viewer.userId, viewer.organizationId), counts };
}

// ── Ticket detail ────────────────────────────────────────────────────────

export type ThreadEntry = {
  id: string;
  kind: "REQUEST" | "REPLY" | "NOTE" | "EVENT";
  authorName: string | null;
  authorInitials: string;
  body: string;
  createdAt: string;
};

export type TicketDetail = TicketListItem & {
  requesterUserId: string;
  requesterEmployeeId: string | null;
  access: { requester: boolean; handle: boolean };
  thread: ThreadEntry[];
  firstReply: { due: string; repliedAt: string | null; took: string | null; progress: TargetProgress | null };
  resolution: { due: string; targetDays: number; firstReplyTargetDays: number };
  resolvedAt: string | null;
  closedAt: string | null;
  closeReason: string | null;
  autoCloseDays: number;
  /** Desk side only: who it can be assigned to. */
  assigneeOptions: DeskPerson[];
  suggestsLetter: boolean;
  /** Desk side: offer "Issue supplies" (supply requests). */
  suggestsSupplies: boolean;
  /** The formal case opened from this request (grievances), if any. */
  formalCase: { id: string; caseNumber: string } | null;
  /** Desk side: this confidential grievance can become a formal case. */
  canOpenCase: boolean;
  /** Desk side: may delete it (made in error or testing), while deleting is switched on. */
  canDeskDelete: boolean;
};

function initialsOf(name: string | null): string {
  if (!name) return "·";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function eventText(type: string | null, body: string, names: Map<string, string>, actorName: string | null): string {
  switch (type) {
    case "ASSIGNED": {
      const [to, from] = body.split("|");
      const toName = names.get(to ?? "") ?? "someone";
      return from ? `Assigned to ${toName} (delegated by ${names.get(from) ?? "the assignee"})` : `Assigned to ${toName}`;
    }
    case "UNASSIGNED":
      return "Returned to the desk";
    case "PRIORITY":
      return `Priority set to ${body}`;
    case "RESOLVED":
      return `Marked resolved${actorName ? ` by ${actorName}` : ""}`;
    case "CONFIRMED":
      return "Confirmed resolved — closed";
    case "REOPENED":
      return "Reopened";
    case "WITHDRAWN":
      return `Withdrawn by ${actorName ?? "the requester"} — no longer needed`;
    case "AUTO_CLOSED":
      return `Closed automatically after ${body} days without a reply`;
    case "FORMAL_CASE":
      return body;
    case "SUPPLIES_ISSUED":
      return `${body}${actorName ? ` (by ${actorName})` : ""}`;
    default:
      return type ?? "Updated";
  }
}

/**
 * One ticket for the viewer, or null if they may not open it. Requesters
 * never receive internal notes or desk-only events — they are filtered
 * here, on the server, not hidden in the browser.
 */
export async function getTicketDetail(viewer: DeskViewer, ticketId: string): Promise<TicketDetail | null> {
  const ticket = await prisma.helpDeskTicket.findFirst({
    where: { id: ticketId, organizationId: viewer.organizationId, deletedAt: null },
    select: {
      ...listSelect,
      requesterEmployeeId: true,
      closedAt: true,
      closeReason: true,
      firstReplyTargetDays: true,
      resolutionTargetDays: true,
    },
  });
  if (!ticket) return null;
  const settings = await loadHelpDeskSettings(viewer.organizationId);
  const confidentialHandlers = ticket.confidential ? await loadConfidentialHandlers(viewer.organizationId, settings) : [];
  const access = ticketAccess({
    ticket: { desk: ticket.desk as DeskCode, confidential: ticket.confidential, requesterUserId: ticket.requesterUserId, assigneeUserId: ticket.assigneeUserId },
    viewer: { userId: viewer.userId, permissions: viewer.isBoard ? [] : viewer.permissions },
    confidentialHandlerIds: confidentialHandlers.map((h) => h.id),
  });
  if (!access.view) return null;

  const messages = await prisma.helpDeskMessage.findMany({
    where: {
      ticketId,
      ...(access.handle ? {} : { OR: [{ kind: { in: ["REQUEST", "REPLY"] } }, { kind: "EVENT", visibleToRequester: true }] }),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, authorUserId: true, body: true, eventType: true, createdAt: true },
  });
  const eventIds = messages.filter((m) => m.kind === "EVENT" && (m.eventType === "ASSIGNED")).flatMap((m) => m.body.split("|"));
  const [names, holidays, options] = await Promise.all([
    userNames([...messages.map((m) => m.authorUserId), ...eventIds, ticket.requesterUserId, ticket.assigneeUserId]),
    loadHolidaySet(viewer.organizationId, ticket.createdAt),
    access.handle
      ? ticket.confidential
        ? Promise.resolve(confidentialHandlers)
        : deskHandlers(viewer.organizationId, ticket.desk as DeskCode)
      : Promise.resolve([] as DeskPerson[]),
  ]);
  const [item] = await toListItems([ticket], viewer.userId, viewer.organizationId);
  const now = new Date();
  const thread: ThreadEntry[] = messages.map((m) => {
    const authorName = m.authorUserId ? (names.get(m.authorUserId) ?? "Former user") : null;
    return {
      id: m.id,
      kind: m.kind as ThreadEntry["kind"],
      authorName,
      authorInitials: initialsOf(authorName),
      body: m.kind === "EVENT" ? eventText(m.eventType, m.body, names, authorName) : m.body,
      createdAt: m.createdAt.toISOString(),
    };
  });

  const formalCase =
    ticket.category === "CONFIDENTIAL_GRIEVANCE"
      ? await prisma.employeeCase.findFirst({
          where: { sourceTicketId: ticket.id, deletedAt: null },
          select: { id: true, caseNumber: true },
        })
      : null;

  return {
    ...item!,
    requesterUserId: ticket.requesterUserId,
    requesterEmployeeId: ticket.requesterEmployeeId,
    access: { requester: access.requester, handle: access.handle },
    thread,
    firstReply: {
      due: ticket.firstReplyDueAt.toISOString(),
      repliedAt: ticket.firstRepliedAt?.toISOString() ?? null,
      took: ticket.firstRepliedAt ? tookLabel(ticket.createdAt, ticket.firstRepliedAt, holidays) : null,
      progress:
        ticket.firstRepliedAt || ticket.status === "RESOLVED" || ticket.status === "CLOSED"
          ? null
          : targetProgress({ from: ticket.createdAt, due: ticket.firstReplyDueAt, now, holidays }),
    },
    resolution: {
      due: ticket.resolutionDueAt.toISOString(),
      targetDays: ticket.resolutionTargetDays,
      firstReplyTargetDays: ticket.firstReplyTargetDays,
    },
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    closeReason: ticket.closeReason,
    autoCloseDays: settings.autoCloseDays,
    assigneeOptions: options.filter((o) => o.id !== ticket.requesterUserId),
    suggestsLetter: access.handle && (CATEGORY_BY_CODE.get(ticket.category)?.suggestsLetter ?? false),
    suggestsSupplies: access.handle && (CATEGORY_BY_CODE.get(ticket.category)?.suggestsSupplies ?? false),
    formalCase,
    canDeskDelete: access.handle && (await isRecordDeletionAllowed(viewer.organizationId)),
    canOpenCase:
      !formalCase &&
      access.handle &&
      ticket.confidential &&
      ticket.category === "CONFIDENTIAL_GRIEVANCE" &&
      viewer.permissions.includes("cases.manage") &&
      ticket.status !== "CLOSED",
  };
}

// ── Unified inbox ────────────────────────────────────────────────────────

export type DeskInboxRow = TicketListItem & {
  tab: "todo" | "waiting" | "done";
  role: "requester" | "handler";
  href: string;
};

/**
 * Help-desk tickets for the viewer's unified inbox: their own requests
 * (To do when the desk waits on them, otherwise Waiting on others) and,
 * for desk handlers, unassigned or assigned-to-me work. Confidential
 * tickets reach only their requester and assignee.
 */
export async function listDeskInboxRows(viewer: DeskViewer): Promise<DeskInboxRow[]> {
  if (viewer.isBoard) return [];
  const since = new Date(Date.now() - CLOSED_WINDOW_DAYS * 86_400_000);
  const recent: Prisma.HelpDeskTicketWhereInput = { OR: [{ status: { not: "CLOSED" } }, { closedAt: { gte: since } }] };
  const [own, ...deskRows] = await Promise.all([
    prisma.helpDeskTicket.findMany({
      where: { organizationId: viewer.organizationId, requesterUserId: viewer.userId, deletedAt: null, ...recent },
      select: listSelect,
      take: 100,
    }),
    ...(["HR", "ACCOUNTS", "ASSETS"] as DeskCode[])
      .filter((d) => viewer.desks.includes(d) || (d === "HR" && viewer.isConfidentialHandler))
      .map((desk) =>
        prisma.helpDeskTicket.findMany({
          where: {
            ...deskWhere(viewer, desk),
            AND: [recent, { OR: [{ assigneeUserId: null }, { assigneeUserId: viewer.userId }] }],
          },
          select: listSelect,
          take: 200,
        }),
      ),
  ]);
  const handlerRows = deskRows.flat();
  const [ownItems, handlerItems] = await Promise.all([
    toListItems(own, viewer.userId, viewer.organizationId),
    toListItems(handlerRows, viewer.userId, viewer.organizationId),
  ]);
  const rows: DeskInboxRow[] = ownItems.map((i) => ({
    ...i,
    tab: requesterInboxTab(i.status),
    role: "requester",
    href: `/messages/r/${i.id}`,
  }));
  for (const i of handlerItems) {
    const tab = handlerInboxTab({ status: i.status, assigneeUserId: i.assigneeUserId }, viewer.userId);
    if (!tab) continue;
    rows.push({ ...i, tab, role: "handler", href: `/messages/r/${i.id}` });
  }
  return rows;
}

export function deskLabel(desk: DeskCode): string {
  return DESK_BY_CODE[desk].label;
}
