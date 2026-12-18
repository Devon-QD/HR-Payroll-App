import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { countLowStock } from "@/src/modules/consumables/data/stock-facts";
import { goneNotificationIds } from "@/src/modules/notifications/data/gone-notifications";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { countWaitingPolicies, countWaitingSignatures } from "@/src/modules/signoff/data/get-sign-off";
import { getAnnouncementHighlights } from "@/src/modules/communication/announcements/data/get-announcements";
import { deskWhere, getDeskViewer } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESKS } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { getInbox } from "@/src/modules/communication/inbox/data/get-inbox";
import {
  countUnreadMessages,
  getMessagingViewer,
} from "@/src/modules/communication/messages/services/messages-service";
import { combinedMessagesCount } from "@/src/modules/communication/unified/lib/unified-rules";
import { bellTotal } from "@/src/modules/notifications/lib/notifications-page";
import {
  countsForHandler,
  countsForRequester,
  EMPTY_NAV_COUNTS,
  type NavCounts,
} from "@/src/modules/communication/nav-counts/nav-count-rules";

/** A failing source shows no badge instead of breaking the others. */
async function safe(fn: () => Promise<number | null>): Promise<number | null> {
  try {
    return await fn();
  } catch (error) {
    console.error("nav-counts: a count failed:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

async function readMap(userId: string, ticketIds: string[]): Promise<Map<string, Date>> {
  if (ticketIds.length === 0) return new Map();
  const reads = await prisma.helpDeskTicketRead.findMany({
    where: { userId, ticketId: { in: ticketIds } },
    select: { ticketId: true, lastReadAt: true },
  });
  return new Map(reads.map((r) => [r.ticketId, r.lastReadAt]));
}

/**
 * Every sidebar count for the signed-in person in one call (polled about
 * every 30 s). Counts only — no titles, names or message text.
 */
export async function getNavCounts(): Promise<(NavCounts & { todoExtra: number | null }) | null> {
  const user = await getCurrentUser();
  if (!user?.isActive) return null;
  const isBoard = user.employee?.workforceCategory === "BOARD";

  let todoExtra: number | null = null;
  const [inbox, direct, helpRequests, helpDesk, announcements, signOff, lowStock] = await Promise.all([
    safe(async () => {
      const [todo, unreadUrls] = await Promise.all([
        getInbox(),
        prisma.notificationRecipient.findMany({
          where: { userId: user.id, status: "UNREAD", notificationId: { notIn: await goneNotificationIds(user.id) } },
          select: { notification: { select: { actionUrl: true } } },
          take: 500,
        }),
      ]);
      // Help-desk work is counted on Messages, not again on the bell.
      const unreadTodo = todo.items.filter((i) => i.tab === "todo" && i.unread && i.type !== "desk");
      // Counted once on the bell: items a notification already announces are left out.
      todoExtra = bellTotal({
        unreadNotifications: 0,
        unreadNotificationUrls: unreadUrls.map((r) => r.notification.actionUrl),
        todo: unreadTodo,
      });
      return todo.counts.unread;
    }),
    safe(async () => {
      const viewer = await getMessagingViewer();
      return viewer ? countUnreadMessages(viewer) : null;
    }),
    safe(async () => {
      if (isBoard) return null;
      const tickets = await prisma.helpDeskTicket.findMany({
        where: { organizationId: user.organizationId, requesterUserId: user.id, status: { not: "CLOSED" }, deletedAt: null },
        select: { id: true, status: true, lastActivityAt: true },
        take: 300,
      });
      const reads = await readMap(user.id, tickets.map((t) => t.id));
      return tickets.filter((t) => countsForRequester(t, reads.get(t.id))).length;
    }),
    safe(async () => {
      if (isBoard) return null;
      const viewer = await getDeskViewer();
      if (viewer.desks.length === 0 && !viewer.isConfidentialHandler) return null;
      const desks = viewer.isConfidentialHandler ? DESKS.map((d) => d.code) : viewer.desks;
      const tickets = await prisma.helpDeskTicket.findMany({
        where: {
          OR: desks.map((desk) => deskWhere(viewer, desk)),
          status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_STAFF"] },
        },
        select: { id: true, status: true, assigneeUserId: true, lastActivityAt: true },
        take: 500,
      });
      const reads = await readMap(user.id, tickets.map((t) => t.id));
      return tickets.filter((t) => countsForHandler(t, user.id, reads.get(t.id))).length;
    }),
    safe(async () => {
      if (isBoard) return null;
      // Announcements to acknowledge, plus policies to read and sign (Policies tab).
      const [highlights, policies] = await Promise.all([
        getAnnouncementHighlights(user.id, user.organizationId),
        countWaitingPolicies({ organizationId: user.organizationId, employeeId: user.employeeId ?? null }),
      ]);
      return highlights.needsAck.length + policies;
    }),
    safe(async () => {
      if (isBoard) return null;
      return countWaitingSignatures({ id: user.id, organizationId: user.organizationId, employeeId: user.employeeId ?? null });
    }),
    safe(async () => {
      if (isBoard || !user.organizationId) return null;
      const capabilities = await getUserCapabilities();
      if (!capabilities?.can("consumables.manage") || !(await isFeatureEnabled("assets"))) return null;
      return countLowStock(user.organizationId);
    }),
  ]);

  // Messages is one item for direct messages and help requests: one count
  // (helpRequests / helpDesk stay in the payload as its breakdown).
  const messages = combinedMessagesCount({ direct, myRequests: helpRequests, deskQueue: helpDesk });
  return { ...EMPTY_NAV_COUNTS, inbox, todoExtra, messages, helpRequests, helpDesk, announcements, signOff, lowStock };
}
