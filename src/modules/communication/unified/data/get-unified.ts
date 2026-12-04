import { createHash } from "node:crypto";
import { cache } from "react";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import {
  CLOSED_WINDOW_DAYS,
  type DeskViewer,
  deskWhere,
  getDeskViewer,
  listSelect,
  type TicketListItem,
  toListItems,
} from "@/src/modules/communication/helpdesk/data/get-help-desk";
import type { DeskCode } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { ticketAccess } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { loadConfidentialHandlers } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import {
  archivedAtMap,
  archiveMarkers,
  deletedAtMap,
  deletedMarkers,
} from "@/src/modules/communication/archive/archive-service";
import { stillArchived } from "@/src/modules/communication/archive/archive-rules";
import type { ConversationSummary } from "@/src/modules/communication/messages/lib/message-types";
import {
  getMessagesVersion,
  getMessagingViewer,
  listConversations,
  type MessagingViewer,
} from "@/src/modules/communication/messages/services/messages-service";
import {
  conversationHref,
  type DirectRow,
  mergeRows,
  queueDesks,
  requestHref,
  type RequestRow,
  ticketMarker,
  type TicketMarkerRow,
  type UnifiedRow,
} from "@/src/modules/communication/unified/lib/unified-rules";

/**
 * Who is looking at Messages. Direct messages need the feature on and
 * messages.use; requests need a non-Board staff account. Null (404) when
 * neither applies — Board members, or a disabled account.
 */
export type UnifiedViewer = {
  userId: string;
  organizationId: string;
  messaging: MessagingViewer | null;
  desk: DeskViewer | null;
  /** Desks whose queue this person works (HR included for a confidential handler). */
  queueDesks: DeskCode[];
};

export const getUnifiedViewer = cache(async function getUnifiedViewer(): Promise<UnifiedViewer | null> {
  const user = await getCurrentUser();
  if (!user?.isActive || user.mustChangePassword) return null;
  const [messaging, deskViewer] = await Promise.all([getMessagingViewer(), getDeskViewer()]);
  const desk = deskViewer.isBoard ? null : deskViewer;
  if (!messaging && !desk) return null;
  return {
    userId: user.id,
    organizationId: user.organizationId,
    messaging,
    desk,
    queueDesks: desk ? queueDesks(desk) : [],
  };
});

// ── Ticket sets (one definition for the list, the version and the counts) ──

function recentWindow(): Prisma.HelpDeskTicketWhereInput {
  const since = new Date(Date.now() - CLOSED_WINDOW_DAYS * 86_400_000);
  return { OR: [{ status: { not: "CLOSED" } }, { closedAt: { gte: since } }] };
}

/** My own requests (all of them, newest first — as on the old My requests page). */
function myRequestsWhere(desk: DeskViewer): Prisma.HelpDeskTicketWhereInput {
  return { organizationId: desk.organizationId, requesterUserId: desk.userId, deletedAt: null };
}

/**
 * Every desk-queue ticket this handler may see (deskWhere per desk: shared
 * queues never include confidential tickets; a confidential one only for its
 * assigned confidential handler), closed ones for 60 days.
 */
export function queueWhere(viewer: UnifiedViewer): Prisma.HelpDeskTicketWhereInput | null {
  if (!viewer.desk || viewer.queueDesks.length === 0) return null;
  const desk = viewer.desk;
  return { OR: viewer.queueDesks.map((d) => deskWhere(desk, d)), AND: [recentWindow()] };
}

const MY_REQUESTS_LIMIT = 200;
const QUEUE_LIMIT = 300;

// ── List ─────────────────────────────────────────────────────────────────

function toDirectRow(c: ConversationSummary, archivedAt?: Date): DirectRow {
  return {
    type: "direct",
    id: c.id,
    href: conversationHref(c.id),
    kind: c.kind,
    title: c.title,
    initials: c.initials,
    participantCount: c.participantCount,
    at: c.lastMessageAt,
    preview: c.preview,
    previewFromSelf: c.previewFromSelf,
    previewSender: c.previewSender,
    unread: c.unread,
    muted: c.muted,
    archived: stillArchived(archivedAt, c.lastMessageAt),
  };
}

function toRequestRow(
  item: TicketListItem,
  role: RequestRow["role"],
  unread: number,
  archivedAt?: Date,
  deletedAt?: Date,
): RequestRow {
  return {
    type: "request",
    role,
    id: item.id,
    href: requestHref(item.id),
    number: item.number,
    desk: item.desk,
    categoryLabel: item.categoryLabel,
    confidential: item.confidential,
    subject: item.subject,
    status: item.status,
    priority: item.priority,
    requesterName: item.requesterName,
    assigneeName: item.assigneeName,
    assigneeUserId: item.assigneeUserId,
    at: item.lastActivityAt,
    unread,
    progress: item.progress,
    withdrawn: item.withdrawn,
    // Archive is the requester's own view only; the desk queue never hides.
    archived: role === "requester" && stillArchived(archivedAt, item.lastActivityAt),
    // Deleted from my side, and nothing new since (new activity brings it back).
    deletedForMe: stillArchived(deletedAt, item.lastActivityAt),
  };
}

/**
 * How many messages are new in each unread ticket, counted the way the
 * viewer sees the thread: a requester never counts internal notes or
 * desk-only events; nobody counts their own messages. Any unread ticket
 * counts at least 1 (a status change is news too).
 */
async function ticketUnreadCounts(
  viewerId: string,
  items: { id: string; unread: boolean; role: RequestRow["role"] }[],
): Promise<Map<string, number>> {
  const unread = items.filter((i) => i.unread);
  const counts = new Map<string, number>();
  if (unread.length === 0) return counts;
  const ids = unread.map((i) => i.id);
  const reads = await prisma.helpDeskTicketRead.findMany({
    where: { userId: viewerId, ticketId: { in: ids } },
    select: { ticketId: true, lastReadAt: true },
  });
  const readAt = new Map(reads.map((r) => [r.ticketId, r.lastReadAt.getTime()]));
  const since = Math.min(...ids.map((id) => readAt.get(id) ?? 0));
  const messages = await prisma.helpDeskMessage.findMany({
    where: { ticketId: { in: ids }, createdAt: { gt: new Date(since) }, kind: { in: ["REQUEST", "REPLY", "NOTE"] } },
    select: { ticketId: true, kind: true, authorUserId: true, createdAt: true },
    take: 2_000,
  });
  const role = new Map(unread.map((i) => [i.id, i.role]));
  for (const m of messages) {
    if (m.authorUserId === viewerId) continue;
    if (m.kind === "NOTE" && role.get(m.ticketId) !== "handler") continue;
    if (m.createdAt.getTime() <= (readAt.get(m.ticketId) ?? 0)) continue;
    counts.set(m.ticketId, (counts.get(m.ticketId) ?? 0) + 1);
  }
  for (const id of ids) counts.set(id, Math.max(1, counts.get(id) ?? 0));
  return counts;
}

/** The whole list for the viewer, newest activity first. */
export async function listUnifiedRows(viewer: UnifiedViewer): Promise<UnifiedRow[]> {
  const queue = queueWhere(viewer);
  const [conversations, own, queued] = await Promise.all([
    viewer.messaging ? listConversations(viewer.messaging) : Promise.resolve([] as ConversationSummary[]),
    viewer.desk
      ? prisma.helpDeskTicket.findMany({ where: myRequestsWhere(viewer.desk), select: listSelect, orderBy: { lastActivityAt: "desc" }, take: MY_REQUESTS_LIMIT })
      : Promise.resolve([]),
    queue
      ? prisma.helpDeskTicket.findMany({ where: queue, select: listSelect, orderBy: { lastActivityAt: "desc" }, take: QUEUE_LIMIT })
      : Promise.resolve([]),
  ]);
  const [ownItems, queueItems] = await Promise.all([
    toListItems(own, viewer.userId, viewer.organizationId),
    toListItems(queued, viewer.userId, viewer.organizationId),
  ]);
  const [unread, archivedConversations, archivedRequests, deletedRequests] = await Promise.all([
    ticketUnreadCounts(viewer.userId, [
      ...ownItems.map((i) => ({ id: i.id, unread: i.unread, role: "requester" as const })),
      ...queueItems.map((i) => ({ id: i.id, unread: i.unread, role: "handler" as const })),
    ]),
    archivedAtMap(viewer.userId, "CONVERSATION", conversations.map((c) => c.id)),
    archivedAtMap(viewer.userId, "REQUEST", ownItems.map((i) => i.id)),
    deletedAtMap(viewer.userId, "REQUEST", [...ownItems, ...queueItems].map((i) => i.id)),
  ]);
  return mergeRows(
    conversations.map((c) => toDirectRow(c, archivedConversations.get(c.id))),
    [
      ...ownItems.map((i) =>
        toRequestRow(i, "requester", unread.get(i.id) ?? 0, archivedRequests.get(i.id), deletedRequests.get(i.id)),
      ),
      ...queueItems.map((i) => toRequestRow(i, "handler", unread.get(i.id) ?? 0, undefined, deletedRequests.get(i.id))),
    ],
  );
}

// ── Live version (opaque hashes; never text) ─────────────────────────────

function shortHash(parts: string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);
}

const markerSelect = {
  id: true,
  updatedAt: true,
  lastActivityAt: true,
  status: true,
  assigneeUserId: true,
  priority: true,
  closeReason: true,
} satisfies Prisma.HelpDeskTicketSelect;

export type UnifiedVersion = { list: string; item: string | null };

/**
 * Change markers for the open Messages page: `list` changes whenever any
 * row the viewer can see changes (or appears / disappears); `item` for the
 * open conversation or request. Null when that conversation or request is
 * not one the viewer may open (the route answers 404).
 */
export async function getUnifiedVersion(
  viewer: UnifiedViewer,
  open: { conversationId?: string | null; requestId?: string | null },
): Promise<UnifiedVersion | null> {
  const queue = queueWhere(viewer);
  const [direct, own, queued] = await Promise.all([
    viewer.messaging ? getMessagesVersion(viewer.messaging, open.conversationId ?? null) : Promise.resolve(null),
    viewer.desk
      ? prisma.helpDeskTicket.findMany({ where: myRequestsWhere(viewer.desk), select: markerSelect, orderBy: { lastActivityAt: "desc" }, take: MY_REQUESTS_LIMIT })
      : Promise.resolve([] as TicketMarkerRow[]),
    queue
      ? prisma.helpDeskTicket.findMany({ where: queue, select: markerSelect, orderBy: { lastActivityAt: "desc" }, take: QUEUE_LIMIT })
      : Promise.resolve([] as TicketMarkerRow[]),
  ]);
  if (open.conversationId && !direct?.conversation) return null;

  const ids = [...own, ...queued].map((t) => t.id);
  const reads = ids.length
    ? await prisma.helpDeskTicketRead.findMany({ where: { userId: viewer.userId, ticketId: { in: ids } }, select: { ticketId: true, lastReadAt: true } })
    : [];
  const readAt = new Map(reads.map((r) => [r.ticketId, r.lastReadAt]));
  const markers = [
    ...own.map((t) => ticketMarker(t, "requester", readAt.get(t.id))),
    ...queued.map((t) => ticketMarker(t, "handler", readAt.get(t.id))),
  ].sort();

  let item: string | null = direct?.conversation ?? null;
  if (open.requestId) {
    const mine = own.find((t) => t.id === open.requestId);
    const desk = queued.find((t) => t.id === open.requestId);
    if (mine) item = shortHash([ticketMarker(mine, "requester", readAt.get(mine.id))]);
    else if (desk) item = shortHash([ticketMarker(desk, "handler", readAt.get(desk.id))]);
    else {
      // Outside the list window (e.g. closed long ago): check access the slow way.
      const role = await requestRole(viewer, open.requestId);
      if (!role) return null;
      const t = await prisma.helpDeskTicket.findUnique({ where: { id: open.requestId }, select: markerSelect });
      if (!t) return null;
      const read = await prisma.helpDeskTicketRead.findUnique({
        where: { ticketId_userId: { ticketId: t.id, userId: viewer.userId } },
        select: { lastReadAt: true },
      });
      item = shortHash([ticketMarker(t, role, read?.lastReadAt)]);
    }
  }
  const [archives, deletions] = await Promise.all([
    archiveMarkers(viewer.userId, ["CONVERSATION", "REQUEST"]),
    deletedMarkers(viewer.userId, ["REQUEST"]),
  ]);
  return { list: shortHash([direct?.list ?? "-", ...markers, ...archives, ...deletions]), item };
}

/** requester / handler / null (may not open it) — the same rule as the ticket page. */
export async function requestRole(viewer: UnifiedViewer, ticketId: string): Promise<"requester" | "handler" | null> {
  if (!viewer.desk) return null;
  const ticket = await prisma.helpDeskTicket.findFirst({
    where: { id: ticketId, organizationId: viewer.organizationId, deletedAt: null },
    select: { desk: true, confidential: true, requesterUserId: true, assigneeUserId: true },
  });
  if (!ticket) return null;
  const confidentialIds = ticket.confidential ? (await loadConfidentialHandlers(viewer.organizationId)).map((h) => h.id) : [];
  const access = ticketAccess({
    ticket: { ...ticket, desk: ticket.desk as DeskCode },
    viewer: { userId: viewer.userId, permissions: viewer.desk.permissions },
    confidentialHandlerIds: confidentialIds,
  });
  if (!access.view) return null;
  return access.requester ? "requester" : "handler";
}
