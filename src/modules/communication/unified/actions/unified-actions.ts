"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { archiveFor, unarchiveFor } from "@/src/modules/communication/archive/archive-service";
import { bulkSummary, cleanIds } from "@/src/modules/communication/archive/archive-rules";
import {
  type DeskActor,
  deleteTicket,
  markTicketRead,
} from "@/src/modules/communication/helpdesk/services/help-desk-service";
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
    where: { id: { in: ids }, organizationId: actor.organizationId, requesterUserId: actor.userId },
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

/**
 * Delete, with the usual rules: a conversation is deleted for me only; a
 * request only before the desk has replied or acted (otherwise it can only
 * be withdrawn, which needs its own confirmation in the request).
 */
export async function deleteMessageItems(raw: unknown): Promise<BulkResult> {
  const picked = selection(raw);
  let deleted = 0;
  let withdrawOnly = 0;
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
    const actor = await deskActor();
    if (!actor) failed += picked.requests.length;
    else {
      for (const id of picked.requests) {
        const result = await deleteTicket(actor, id);
        if (result.ok) {
          deleted += 1;
          await unarchiveFor(actor.userId, "REQUEST", [id]);
        } else if (result.error.includes("withdraw")) withdrawOnly += 1;
        else failed += 1;
      }
    }
  }
  if (picked.direct.length) {
    const user = await requireCurrentUser();
    await unarchiveFor(user.id, "CONVERSATION", picked.direct);
  }

  const parts = [bulkSummary("deleted", deleted)];
  if (withdrawOnly) parts.push(`${withdrawOnly} can only be withdrawn (the desk has replied)`);
  if (failed) parts.push(`${failed} could not be deleted`);
  revalidatePath("/messages", "layout");
  revalidatePath("/notifications");
  return { status: deleted > 0 || (withdrawOnly === 0 && failed === 0) ? "success" : "error", message: parts.join(" · "), done: deleted };
}
