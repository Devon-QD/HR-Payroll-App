"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { archiveFor, deleteFor, unarchiveFor } from "@/src/modules/communication/archive/archive-service";
import { bulkSummary, cleanIds } from "@/src/modules/communication/archive/archive-rules";
import {
  type DeskActor,
  deleteTicket,
  markTicketRead,
  withdrawTicket,
} from "@/src/modules/communication/helpdesk/services/help-desk-service";
import {
  getUnifiedViewer,
  requestRole,
  type UnifiedViewer,
} from "@/src/modules/communication/unified/data/get-unified";
import {
  deleteConversation,
  getMessagingViewer,
  markConversationRead,
} from "@/src/modules/communication/messages/services/messages-service";

export type MessageSelection = { direct: string[]; requests: string[] };

export type BulkResult = {
  status: "success" | "error";
  message: string;
  /** Items that changed. */
  done: number;
};

function selection(value: unknown): MessageSelection {
  const v = (value ?? {}) as { direct?: unknown; requests?: unknown };
  return { direct: cleanIds(v.direct), requests: cleanIds(v.requests) };
}

async function deskActor(): Promise<DeskActor | null> {
  const capabilities = await requireActor();
  if (!capabilities.ok) return null;
  const user = await requireCurrentUser();
  // Board members have no help-desk rights of any kind.
  if (user.employee?.workforceCategory === "BOARD") return null;
  return {
    userId: user.id,
    organizationId: user.organizationId,
    employeeId: user.employeeId,
    permissions: capabilities.actor.permissions,
    audit: await getAuditRequestMetadata(),
  };
}

/** Only my own requests (archive never touches the desk queue). */
async function ownRequestIds(actor: DeskActor, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.helpDeskTicket.findMany({
    where: { id: { in: ids }, organizationId: actor.organizationId, requesterUserId: actor.userId, deletedAt: null },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Conversations I am in now (participant-only, as everywhere else). */
async function myConversationIds(ids: string[]) {
  if (ids.length === 0) return { viewer: null, ids: [] as string[] };
  const viewer = await getMessagingViewer();
  if (!viewer) return { viewer: null, ids: [] as string[] };
  const rows = await prisma.messageParticipant.findMany({
    where: { userId: viewer.userId, leftAt: null, conversationId: { in: ids }, conversation: { organizationId: viewer.organizationId } },
    select: { conversationId: true },
  });
  return { viewer, ids: rows.map((r) => r.conversationId) };
}

function done(message: string, count: number): BulkResult {
  revalidatePath("/messages", "layout");
  return { status: "success", message, done: count };
}

/**
 * Archive / unarchive conversations and my own requests for me only.
 * Archiving reads them too, so nothing archived is counted as unread.
 */
export async function setMessagesArchived(raw: unknown, archived: boolean): Promise<BulkResult> {
  const user = await requireCurrentUser().catch(() => null);
  if (!user) return { status: "error", message: "Please sign in again.", done: 0 };
  const picked = selection(raw);
  const actor = picked.requests.length ? await deskActor() : null;
  const [conversations, requests] = await Promise.all([
    myConversationIds(picked.direct),
    actor ? ownRequestIds(actor, picked.requests) : Promise.resolve([] as string[]),
  ]);

  if (archived) {
    for (const id of conversations.ids) await markConversationRead(conversations.viewer!, id).catch(() => {});
    for (const id of requests) await markTicketRead(user.id, id);
    await archiveFor(user.id, "CONVERSATION", conversations.ids);
    await archiveFor(user.id, "REQUEST", requests);
  } else {
    // Unarchive needs no access check: it only removes my own archive rows.
    await unarchiveFor(user.id, "CONVERSATION", picked.direct);
    await unarchiveFor(user.id, "REQUEST", picked.requests);
  }
  const count = archived ? conversations.ids.length + requests.length : picked.direct.length + picked.requests.length;
  const skipped = picked.direct.length + picked.requests.length - count;
  return done(bulkSummary(archived ? "archived" : "moved back", count, skipped > 0 ? { count: skipped, reason: "could not be archived" } : null), count);
}

type RemoveOutcome = "deleted" | "withdrawn" | "hidden";

/**
 * Delete a request from my side (owner decision, 2 Dec 2026: both parties,
 * confidential requests included). The other party keeps their copy.
 *   * Requester, before the desk has replied or acted: removed completely
 *     (as before).
 *   * Requester, still open after the desk engaged: withdrawn (the desk is
 *     told it is no longer needed), then gone from my list.
 *   * Anything else (resolved, closed; or I handle it): gone from my list
 *     only. A handler still finds an active one in the Desk queue.
 * New activity afterwards brings it back to my list.
 */
async function removeRequestForMe(actor: DeskActor, viewer: UnifiedViewer, id: string): Promise<RemoveOutcome | null> {
  const role = await requestRole(viewer, id);
  if (!role) return null;
  let outcome: RemoveOutcome = "hidden";
  if (role === "requester") {
    const removed = await deleteTicket(actor, id);
    if (removed.ok) {
      await unarchiveFor(actor.userId, "REQUEST", [id]);
      return "deleted";
    }
    const withdrawn = await withdrawTicket(actor, id, null);
    if (withdrawn.ok) outcome = "withdrawn";
  }
  await deleteFor(actor.userId, "REQUEST", [id]);
  await markTicketRead(actor.userId, id);
  return outcome;
}

const REMOVE_MESSAGE: Record<RemoveOutcome, string> = {
  deleted: "Request deleted.",
  withdrawn: "Request withdrawn and deleted from your list. The desk has been told it is no longer needed.",
  hidden: "Deleted from your list. The other side keeps their copy.",
};

/** One request, from its own page: delete it from my side. */
export async function deleteRequestForMe(ticketId: unknown): Promise<{ status: "success" | "error"; message: string }> {
  const id = typeof ticketId === "string" ? ticketId.trim() : "";
  const [actor, viewer] = await Promise.all([deskActor(), getUnifiedViewer()]);
  if (!id || !actor || !viewer) return { status: "error", message: "We couldn't find this request. It may have been deleted — refresh the page." };
  const outcome = await removeRequestForMe(actor, viewer, id);
  if (!outcome) return { status: "error", message: "We couldn't find this request. It may have been deleted — refresh the page." };
  revalidatePath("/messages", "layout");
  revalidatePath("/notifications");
  return { status: "success", message: REMOVE_MESSAGE[outcome] };
}

/**
 * Delete from my side: a conversation is deleted for me only; a request as
 * in removeRequestForMe (an open one I asked for is withdrawn first).
 */
export async function deleteMessageItems(raw: unknown): Promise<BulkResult> {
  const picked = selection(raw);
  let deleted = 0;
  let withdrawn = 0;
  let failed = 0;

  if (picked.direct.length) {
    const conversations = await myConversationIds(picked.direct);
    for (const id of conversations.ids) {
      try {
        await deleteConversation(conversations.viewer!, id);
        deleted += 1;
      } catch {
        failed += 1;
      }
    }
    failed += picked.direct.length - conversations.ids.length;
  }

  if (picked.requests.length) {
    const [actor, viewer] = await Promise.all([deskActor(), getUnifiedViewer()]);
    if (!actor || !viewer) failed += picked.requests.length;
    else {
      for (const id of picked.requests) {
        const outcome = await removeRequestForMe(actor, viewer, id).catch(() => null);
        if (!outcome) failed += 1;
        else {
          deleted += 1;
          if (outcome === "withdrawn") withdrawn += 1;
        }
      }
    }
  }
  if (picked.direct.length) {
    const user = await requireCurrentUser();
    await unarchiveFor(user.id, "CONVERSATION", picked.direct);
  }

  const parts = [bulkSummary("deleted", deleted)];
  if (withdrawn) parts.push(`${withdrawn} still open, so withdrawn (the desk is told)`);
  if (failed) parts.push(`${failed} could not be deleted`);
  revalidatePath("/messages", "layout");
  revalidatePath("/notifications");
  return { status: deleted > 0 || failed === 0 ? "success" : "error", message: parts.join(" · "), done: deleted };
}
