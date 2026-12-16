import { createHash, randomUUID } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { personInitials, personInitialsFromDisplayName } from "@/src/lib/person-initials";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isDeadlockError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { isCommunicationEligible } from "@/src/modules/communication/announcements/lib/announcement-rules";
import {
  decryptWithDataKey,
  encryptWithDataKey,
  generateDataKey,
  isMessagesKeyConfigured,
  unwrapDataKey,
  wrapDataKey,
} from "@/src/modules/communication/messages/lib/message-crypto";
import {
  canDeleteMessage,
  checkNewConversationParticipants,
  directKeyFor,
  lockLine,
  MESSAGES_SETTING_CODE,
  type MessagesSettings,
  normaliseGroupTitle,
  normaliseMessageBody,
  otherInDirectKey,
  parseMessagesSettings,
  previewLine,
  seenLabel,
  shouldShredAfterLeaving,
} from "@/src/modules/communication/messages/lib/message-rules";
import type {
  ConversationDetail,
  ConversationSummary,
  MessagePerson,
  MessageView,
} from "@/src/modules/communication/messages/lib/message-types";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/**
 * Direct messages: the ONLY read path for message content.
 *
 * Every read goes through `activeParticipation(viewer, conversationId)`: a
 * conversation the viewer is not a current participant of does not exist for
 * them (callers answer 404). There is no administrator, export or support
 * path, and no permission grants one; super administrators are treated like
 * anyone else.
 *
 * Plaintext exists only in memory, between the request and the cipher. It
 * is never logged, audited, put in a notification or queued as email.
 */

export const MESSAGES_MODULE_KEY = "messages";
const CURRENT_KEY_VERSION = 1;
const MESSAGE_PAGE = 300;

export type MessagingViewer = {
  userId: string;
  organizationId: string;
  name: string;
};

export type MessagesAvailability = {
  settings: MessagesSettings;
  keyConfigured: boolean;
  /** Setting on AND key configured: the feature is live. */
  active: boolean;
};

export class MessagesError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
    this.name = "MessagesError";
  }
}

const notFound = () => new MessagesError("Not found", 404);

export async function getMessagesSettings(organizationId: string): Promise<MessagesSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: MESSAGES_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseMessagesSettings(row?.status === "ACTIVE" ? row.value : null);
}

export async function getMessagesAvailability(organizationId: string): Promise<MessagesAvailability> {
  const settings = await getMessagesSettings(organizationId);
  const keyConfigured = isMessagesKeyConfigured();
  return { settings, keyConfigured, active: settings.enabled && keyConfigured };
}

/**
 * The signed-in person, when they may use messages right now: the feature is
 * on (setting + key), they hold `messages.use`, and they are not a Board
 * member (Board is payroll-only). Otherwise null → 404.
 */
export async function getMessagingViewer(): Promise<MessagingViewer | null> {
  const user = await getCurrentUser();
  if (!user?.isActive || user.mustChangePassword) return null;
  if (user.employee?.workforceCategory === "BOARD") return null;
  const [capabilities, availability] = await Promise.all([
    getUserCapabilities(),
    getMessagesAvailability(user.organizationId),
  ]);
  if (!availability.active || !capabilities?.can("messages.use")) return null;
  return {
    userId: user.id,
    organizationId: user.organizationId,
    name: `${user.firstName} ${user.lastName}`.trim(),
  };
}

// ── People ───────────────────────────────────────────────────────────────

type PersonRow = {
  id: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  employee: {
    preferredName: string | null;
    workforceCategory: string | null;
    employmentStatus: string | null;
    isArchived: boolean;
    position: { title: string } | null;
    department: { name: string } | null;
  } | null;
};

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  isActive: true,
  employee: {
    select: {
      preferredName: true,
      workforceCategory: true,
      employmentStatus: true,
      isArchived: true,
      position: { select: { title: true } },
      department: { select: { name: true } },
    },
  },
} as const;

function toPerson(row: PersonRow): MessagePerson {
  const first = row.employee?.preferredName?.trim() || row.firstName;
  const subtitle = [row.employee?.position?.title, row.employee?.department?.name].filter(Boolean).join(" · ");
  return {
    userId: row.id,
    name: `${first} ${row.lastName}`.trim(),
    initials: personInitials(first, row.lastName),
    subtitle: subtitle || null,
  };
}

const unknownPerson = (userId: string): MessagePerson => ({
  userId,
  name: "Former user",
  initials: "?",
  subtitle: null,
});

function isMessageable(row: PersonRow): boolean {
  return isCommunicationEligible({
    userId: row.id,
    isActive: row.isActive,
    employeeId: row.employee ? "employee" : null,
    workforceCategory: row.employee?.workforceCategory ?? null,
    employmentStatus: row.employee?.employmentStatus ?? null,
    isArchived: row.employee?.isArchived ?? false,
    departmentId: null,
    locationId: null,
    roleIds: [],
  });
}

/**
 * People the viewer may message: same organisation, active, not Board, not
 * former staff, and holding `messages.use`. Never the viewer.
 */
export async function findMessageablePeople(
  viewer: MessagingViewer,
  options: { query?: string; ids?: string[]; limit?: number } = {},
): Promise<MessagePerson[]> {
  const q = options.query?.trim().slice(0, 60);
  const words = q ? q.split(/\s+/).filter(Boolean).slice(0, 3) : [];
  const rows = await prisma.user.findMany({
    where: {
      organizationId: viewer.organizationId,
      isActive: true,
      archivedAt: null,
      id: options.ids ? { in: options.ids, not: viewer.userId } : { not: viewer.userId },
      roles: {
        some: {
          ...effectiveUserRoleWhere(),
          role: {
            isActive: true,
            permissions: { some: { permission: { code: "messages.use", isActive: true } } },
          },
        },
      },
      AND: words.map((word) => ({
        OR: [
          { firstName: { contains: word, mode: "insensitive" as const } },
          { lastName: { contains: word, mode: "insensitive" as const } },
          { employee: { preferredName: { contains: word, mode: "insensitive" as const } } },
        ],
      })),
    },
    select: personSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: options.ids ? undefined : 200,
  });
  return rows
    .filter(isMessageable)
    .slice(0, options.limit ?? 20)
    .map(toPerson);
}

async function loadPeople(userIds: string[]): Promise<Map<string, MessagePerson>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: unique } }, select: personSelect });
  const map = new Map(rows.map((r) => [r.id, toPerson(r)]));
  for (const id of unique) if (!map.has(id)) map.set(id, unknownPerson(id));
  return map;
}

// ── Keys ─────────────────────────────────────────────────────────────────

type KeyRow = { keyVersion: number; masterKeyId: string; wrappedKey: string };

function dataKeyFor(conversationId: string, keys: KeyRow[], keyVersion = CURRENT_KEY_VERSION): Buffer {
  return unwrapDataKey(keys, conversationId, keyVersion);
}

/** Shown in place of text this server cannot decrypt (wrong or missing key). */
export const UNREADABLE_MESSAGE = "This message can't be opened with this server's encryption key.";

/**
 * The conversation's data key, or null when no configured master key opens
 * it (e.g. a database restored onto a server with a different key). One
 * unreadable conversation must never take down the whole Messages list.
 * Logs the conversation id only, never content.
 */
function dataKeyOrNull(conversationId: string, keys: KeyRow[]): Buffer | null {
  try {
    return dataKeyFor(conversationId, keys);
  } catch (error) {
    console.warn(`Messages: cannot open the data key for conversation ${conversationId}:`, (error as Error).message);
    return null;
  }
}

function decryptMessage(conversationId: string, messageId: string, ciphertext: string, dataKey: Buffer): string {
  return decryptWithDataKey(ciphertext, dataKey, { kind: "message", conversationId, messageId });
}

function decryptTitle(conversationId: string, ciphertext: string | null, dataKey: Buffer): string | null {
  if (!ciphertext) return null;
  return decryptWithDataKey(ciphertext, dataKey, { kind: "title", conversationId });
}

// ── Participation (the access check) ─────────────────────────────────────

/** The viewer's current participation, or null (→ 404 for everyone else). */
async function activeParticipation(viewer: MessagingViewer, conversationId: string) {
  if (typeof conversationId !== "string" || conversationId.length === 0 || conversationId.length > 64) return null;
  const row = await prisma.messageParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId: viewer.userId } },
    include: {
      conversation: {
        include: {
          keys: { select: { keyVersion: true, masterKeyId: true, wrappedKey: true } },
          participants: { where: { leftAt: null } },
        },
      },
    },
  });
  if (!row || row.leftAt || row.conversation.organizationId !== viewer.organizationId) return null;
  return row;
}

type ReadMarker = { lastReadAt: Date | null; joinedAt: Date };

/** After the last read; before any read, everything since joining (inclusive). */
function unreadSince(p: ReadMarker): Prisma.DateTimeFilter {
  return p.lastReadAt ? { gt: p.lastReadAt } : { gte: p.joinedAt };
}

function unreadWhere(conversationId: string, userId: string, p: ReadMarker): Prisma.DirectMessageWhereInput {
  return {
    conversationId,
    kind: "MESSAGE",
    senderUserId: { not: userId },
    deletedAt: null,
    createdAt: unreadSince(p),
  };
}

// ── Reads ────────────────────────────────────────────────────────────────

export async function listConversations(viewer: MessagingViewer): Promise<ConversationSummary[]> {
  const mine = await prisma.messageParticipant.findMany({
    where: { userId: viewer.userId, leftAt: null, conversation: { organizationId: viewer.organizationId } },
    include: {
      conversation: {
        include: {
          keys: { select: { keyVersion: true, masterKeyId: true, wrappedKey: true } },
          participants: { where: { leftAt: null }, select: { userId: true } },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      },
    },
    orderBy: { conversation: { lastMessageAt: "desc" } },
  });

  const people = await loadPeople(
    mine.flatMap((p) => [
      ...p.conversation.participants.map((x) => x.userId),
      otherInDirectKey(p.conversation.directKey, viewer.userId) ?? viewer.userId,
      ...p.conversation.messages.map((m) => m.senderUserId),
    ]),
  );

  const unreadCounts = await Promise.all(
    mine.map((p) => prisma.directMessage.count({ where: unreadWhere(p.conversationId, viewer.userId, p) })),
  );

  return mine.map((p, index) => {
    const c = p.conversation;
    const dataKey = dataKeyOrNull(c.id, c.keys);
    const others = directOthers(c, viewer.userId, people) ?? c.participants.filter((x) => x.userId !== viewer.userId).map((x) => people.get(x.userId)!);
    const header = conversationHeader(c.kind, dataKey ? decryptTitle(c.id, c.titleCiphertext, dataKey) : null, others);
    const last = c.messages[0] && c.messages[0].createdAt >= p.joinedAt ? c.messages[0] : null;
    let preview: string | null = null;
    if (last) {
      if (last.deletedAt) preview = "Message deleted";
      else if (last.purgedAt) preview = "Message removed (retention)";
      else if (!dataKey) preview = "Can't be opened on this server";
      else preview = previewLine(decryptMessage(c.id, last.id, last.bodyCiphertext, dataKey));
    }
    return {
      id: c.id,
      kind: c.kind,
      title: header.title,
      initials: header.initials,
      participantCount: c.kind === "DIRECT" ? 2 : c.participants.length,
      lastMessageAt: (last?.createdAt ?? c.createdAt).toISOString(),
      preview,
      previewFromSelf: last?.senderUserId === viewer.userId,
      previewSender: last && last.kind === "MESSAGE" && c.kind === "GROUP" && last.senderUserId !== viewer.userId
        ? (people.get(last.senderUserId)?.name.split(" ")[0] ?? null)
        : null,
      unread: unreadCounts[index] ?? 0,
      muted: p.mutedAt != null,
    };
  });
}

/**
 * DIRECT: the other person always comes from the pair key, so the header
 * still names them after they deleted the conversation on their side.
 */
function directOthers(
  c: { kind: "DIRECT" | "GROUP"; directKey: string | null },
  viewerId: string,
  people: Map<string, MessagePerson>,
): MessagePerson[] | null {
  if (c.kind !== "DIRECT") return null;
  const other = otherInDirectKey(c.directKey, viewerId);
  return other ? [people.get(other) ?? unknownPerson(other)] : [];
}

function conversationHeader(
  kind: "DIRECT" | "GROUP",
  title: string | null,
  others: MessagePerson[],
): { title: string; initials: string; subtitle: string | null } {
  if (kind === "DIRECT") {
    const other = others[0];
    return {
      title: other?.name ?? "Just you",
      initials: other?.initials ?? "?",
      subtitle: other?.subtitle ?? null,
    };
  }
  const names = others.map((o) => o.name.split(" ")[0]).join(", ");
  const name = title ?? (names || "Group");
  return {
    title: name,
    initials: personInitialsFromDisplayName(name),
    subtitle: `${others.length + 1} people`,
  };
}

export async function getConversation(viewer: MessagingViewer, conversationId: string): Promise<ConversationDetail | null> {
  const me = await activeParticipation(viewer, conversationId);
  if (!me) return null;
  const c = me.conversation;
  const dataKey = dataKeyOrNull(c.id, c.keys);

  const recent = await prisma.directMessage.findMany({
    // Participants read what was sent to them: nothing from before they joined.
    where: { conversationId: c.id, createdAt: { gte: me.joinedAt } },
    orderBy: { createdAt: "desc" },
    take: MESSAGE_PAGE,
  });
  recent.reverse();

  const directOther = otherInDirectKey(c.directKey, viewer.userId);
  const people = await loadPeople([
    ...c.participants.map((p) => p.userId),
    ...recent.map((m) => m.senderUserId),
    ...(directOther ? [directOther] : []),
  ]);
  const others = c.participants.filter((p) => p.userId !== viewer.userId);
  const otherPeople = directOthers(c, viewer.userId, people) ?? others.map((o) => people.get(o.userId)!);
  const header = conversationHeader(c.kind, dataKey ? decryptTitle(c.id, c.titleCiphertext, dataKey) : null, otherPeople);

  const messages: MessageView[] = recent.map((m) => {
    const sender = people.get(m.senderUserId)!;
    const hidden = m.deletedAt != null || m.purgedAt != null || m.bodyCiphertext === "";
    return {
      id: m.id,
      kind: m.kind,
      senderUserId: m.senderUserId,
      senderName: sender.name,
      senderInitials: sender.initials,
      mine: m.senderUserId === viewer.userId,
      body: hidden ? null : dataKey ? decryptMessage(c.id, m.id, m.bodyCiphertext, dataKey) : UNREADABLE_MESSAGE,
      deleted: m.deletedAt != null,
      purged: m.purgedAt != null,
      createdAt: m.createdAt.toISOString(),
    };
  });

  const lastMine = [...recent].reverse().find((m) => m.senderUserId === viewer.userId && m.kind === "MESSAGE" && !m.deletedAt);
  const seen = lastMine ? seenLabel(lastMine.createdAt, others.map((o) => o.lastReadAt)) : null;

  return {
    id: c.id,
    kind: c.kind,
    title: header.title,
    initials: header.initials,
    subtitle: header.subtitle,
    participants: [
      people.get(viewer.userId) ?? { userId: viewer.userId, name: viewer.name, initials: personInitialsFromDisplayName(viewer.name), subtitle: null },
      ...otherPeople,
    ],
    // DIRECT: always the two of them (writing again brings the other back).
    lockLine: lockLine(c.kind === "DIRECT" ? 2 : c.participants.length),
    muted: me.mutedAt != null,
    messages,
    seen: lastMine && seen ? { messageId: lastMine.id, label: seen } : null,
  };
}

/** Unread messages across the viewer's conversations, muted ones excluded. */
export async function countUnreadMessages(viewer: MessagingViewer): Promise<number> {
  const mine = await prisma.messageParticipant.findMany({
    where: { userId: viewer.userId, leftAt: null, mutedAt: null, conversation: { organizationId: viewer.organizationId } },
    select: { conversationId: true, lastReadAt: true, joinedAt: true },
  });
  const counts = await Promise.all(
    mine.map((p) => prisma.directMessage.count({ where: unreadWhere(p.conversationId, viewer.userId, p) })),
  );
  return counts.reduce((a, b) => a + b, 0);
}

// ── Live updates ─────────────────────────────────────────────────────────

const shortHash = (parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);

/**
 * Cheap change markers for the open Messages page, polled every few seconds:
 * opaque hashes only (never text). `list` changes when any of the viewer's
 * conversations changes (new message, deletion, someone reading, leaving)
 * or their own read / mute state does; `conversation` when that one does.
 * Every write bumps the conversation's updatedAt, so one indexed read per
 * poll is enough. Null = the conversation is not the viewer's (→ 404).
 */
export async function getMessagesVersion(
  viewer: MessagingViewer,
  conversationId?: string | null,
): Promise<{ list: string; conversation: string | null } | null> {
  const mine = await prisma.messageParticipant.findMany({
    where: { userId: viewer.userId, leftAt: null, conversation: { organizationId: viewer.organizationId } },
    select: {
      conversationId: true,
      lastReadAt: true,
      mutedAt: true,
      conversation: { select: { updatedAt: true } },
    },
    orderBy: { conversationId: "asc" },
  });
  const marker = (p: (typeof mine)[number]) =>
    `${p.conversationId}:${p.conversation.updatedAt.getTime()}:${p.lastReadAt?.getTime() ?? 0}:${p.mutedAt ? 1 : 0}`;
  let conversation: string | null = null;
  if (conversationId) {
    const p = mine.find((x) => x.conversationId === conversationId);
    if (!p) return null;
    conversation = shortHash([marker(p)]);
  }
  return { list: shortHash(mine.map(marker)), conversation };
}

// ── Writes ───────────────────────────────────────────────────────────────

/**
 * LOCK ORDER: every transaction that touches an existing conversation calls
 * this first, before it writes any participant, message or key row. Writers of
 * one conversation then queue behind each other instead of deadlocking (a send
 * and the same person's "mark as read" used to lock the same two rows in
 * opposite orders). Returns the conversation as it is once the lock is held.
 */
async function lockConversation(tx: Prisma.TransactionClient, conversationId: string): Promise<{ lastMessageAt: Date }> {
  const rows = await tx.$queryRaw<{ lastMessageAt: Date }[]>`
    SELECT "lastMessageAt" FROM "core"."message_conversations" WHERE "id" = ${conversationId} FOR UPDATE`;
  // Erased while we waited (the last participant deleted it).
  if (!rows[0]) throw notFound();
  return rows[0];
}

/**
 * Message times strictly increase within a conversation, so order, unread
 * counts and "seen" never depend on two rows sharing a millisecond.
 */
function nextMessageTime(conversation: { lastMessageAt: Date }): Date {
  return new Date(Math.max(Date.now(), conversation.lastMessageAt.getTime() + 1));
}

async function audit(
  tx: Prisma.TransactionClient,
  viewer: MessagingViewer,
  input: { action: string; conversationId: string; description: string; metadata: Prisma.InputJsonObject },
) {
  // Metadata only: never a body, preview or group name.
  await recordAuditEvent(tx, {
    ...(await getAuditRequestMetadata().catch(() => ({}))),
    userId: viewer.userId,
    organizationId: viewer.organizationId,
    moduleKey: MESSAGES_MODULE_KEY,
    action: input.action,
    entityType: "MessageConversation",
    entityId: input.conversationId,
    description: input.description,
    newValues: input.metadata,
  });
}

/**
 * "New message from X" to the other participants who are not muted and had
 * nothing unread in this conversation before (one nudge per burst). In-app
 * only: no email, and never the text.
 */
async function notifyRecipients(viewer: MessagingViewer, conversationId: string, messageId: string, createdAt: Date) {
  try {
    const others = await prisma.messageParticipant.findMany({
      where: { conversationId, leftAt: null, mutedAt: null, userId: { not: viewer.userId } },
      select: { userId: true, lastReadAt: true, joinedAt: true },
    });
    const due: string[] = [];
    for (const o of others) {
      const earlier = await prisma.directMessage.count({
        where: {
          ...unreadWhere(conversationId, o.userId, o),
          id: { not: messageId },
          createdAt: { ...unreadSince(o), lte: createdAt },
        },
      });
      if (earlier === 0) due.push(o.userId);
    }
    if (due.length === 0) return;
    await createSystemNotification({
      title: `New message from ${viewer.name}`,
      message: "Open Messages to read it.",
      moduleKey: MESSAGES_MODULE_KEY,
      actionUrl: `/messages/${conversationId}`,
      relatedType: "MessageConversation",
      relatedId: conversationId,
      recipients: due.map((userId) => ({ userId, sendEmail: false })),
    });
  } catch (error) {
    // Never log the error object: keep request content out of logs.
    console.error("messages: notification failed", error instanceof Error ? error.name : "unknown");
  }
}

export async function sendMessage(
  viewer: MessagingViewer,
  conversationId: string,
  rawBody: unknown,
): Promise<{ messageId: string }> {
  const check = normaliseMessageBody(rawBody);
  if (!check.ok) throw new MessagesError(check.message);
  const me = await activeParticipation(viewer, conversationId);
  if (!me) throw notFound();
  const c = me.conversation;
  // Erased while it was being read: the key goes with the conversation.
  if (c.keys.length === 0) throw notFound();
  if (c.kind === "GROUP" && c.participants.length < 2) throw new MessagesError("Everyone else has left this conversation.");

  const dataKey = dataKeyFor(c.id, c.keys);
  const messageId = randomUUID();
  const participantCount = c.kind === "DIRECT" ? 2 : c.participants.length;
  const save = () => prisma.$transaction(async (tx) => {
    const now = nextMessageTime(await lockConversation(tx, c.id));
    if (c.kind === "DIRECT") {
      // The other person deleted this conversation on their side: it comes
      // back for them with this message only, never the old history.
      await tx.messageParticipant.updateMany({
        where: { conversationId: c.id, userId: { not: viewer.userId }, leftAt: { not: null } },
        data: { leftAt: null, joinedAt: now, lastReadAt: null, mutedAt: null },
      });
    }
    await tx.directMessage.create({
      data: {
        id: messageId,
        conversationId: c.id,
        senderUserId: viewer.userId,
        kind: "MESSAGE",
        bodyCiphertext: encryptWithDataKey(check.body, dataKey, CURRENT_KEY_VERSION, { kind: "message", conversationId: c.id, messageId }),
        createdAt: now,
      },
    });
    await tx.messageConversation.update({ where: { id: c.id }, data: { lastMessageAt: now } });
    await tx.messageParticipant.update({ where: { id: me.id }, data: { lastReadAt: now } });
    await audit(tx, viewer, {
      action: "SEND",
      conversationId: c.id,
      description: `Message sent (${participantCount} participants)`,
      metadata: { conversationId: c.id, messageId, senderUserId: viewer.userId, participantCount },
    });
    return now;
  });
  // One retry, for a deadlock only: PostgreSQL has rolled the whole attempt
  // back, so nothing was saved. The message id (primary key) is the same both
  // times, so it can never be stored twice.
  const sentAt = await save().catch((error: unknown) => {
    if (isDeadlockError(error)) return save();
    throw error;
  });
  await notifyRecipients(viewer, c.id, messageId, sentAt);
  return { messageId };
}

export async function startConversation(
  viewer: MessagingViewer,
  input: { participantUserIds: unknown; title?: unknown; body: unknown },
): Promise<{ conversationId: string; created: boolean }> {
  const requested = Array.isArray(input.participantUserIds) ? input.participantUserIds.slice(0, 50) : [];
  const ids = requested.filter((id): id is string => typeof id === "string" && id.length <= 64);
  const messageable = new Set((await findMessageablePeople(viewer, { ids })).map((p) => p.userId));
  const check = checkNewConversationParticipants({ viewerId: viewer.userId, requested: ids, messageable });
  if (!check.ok) throw new MessagesError(check.message);
  const body = normaliseMessageBody(input.body);
  if (!body.ok) throw new MessagesError(body.message);

  // One DIRECT conversation per pair: reuse it when it exists.
  if (check.kind === "DIRECT") {
    const directKey = directKeyFor(viewer.userId, check.others[0]!);
    const existing = await prisma.messageConversation.findUnique({ where: { directKey }, select: { id: true, lastMessageAt: true } });
    if (existing) {
      // You deleted it on your side earlier: it starts again from now for you.
      // Message times can run ahead of the clock (nextMessageTime), so "now"
      // is after the newest message, or the deleted history would show again.
      await prisma.messageParticipant.updateMany({
        where: { conversationId: existing.id, userId: viewer.userId, leftAt: { not: null } },
        data: { leftAt: null, joinedAt: nextMessageTime(existing), lastReadAt: null, mutedAt: null },
      });
      try {
        await sendMessage(viewer, existing.id, body.body);
        return { conversationId: existing.id, created: false };
      } catch (error) {
        // The other person was the last one in and has just erased it:
        // nothing was saved, so this message starts a new conversation.
        if (!(error instanceof MessagesError && error.status === 404)) throw error;
      }
    }
  }

  const conversationId = randomUUID();
  const messageId = randomUUID();
  const now = new Date();
  const dataKey = generateDataKey();
  const wrapped = wrapDataKey(dataKey, { conversationId, keyVersion: CURRENT_KEY_VERSION });
  const title = check.kind === "GROUP" ? normaliseGroupTitle(input.title) : null;
  const participantCount = check.others.length + 1;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.messageConversation.create({
        data: {
          id: conversationId,
          organizationId: viewer.organizationId,
          kind: check.kind,
          directKey: check.kind === "DIRECT" ? directKeyFor(viewer.userId, check.others[0]!) : null,
          titleCiphertext: title
            ? encryptWithDataKey(title, dataKey, CURRENT_KEY_VERSION, { kind: "title", conversationId })
            : null,
          createdByUserId: viewer.userId,
          lastMessageAt: now,
          createdAt: now,
        },
      });
      await tx.messageConversationKey.create({
        data: { conversationId, keyVersion: CURRENT_KEY_VERSION, masterKeyId: wrapped.masterKeyId, wrappedKey: wrapped.wrappedKey },
      });
      await tx.messageParticipant.createMany({
        data: [viewer.userId, ...check.others].map((userId) => ({
          conversationId,
          userId,
          joinedAt: now,
          lastReadAt: userId === viewer.userId ? now : null,
          addedByUserId: viewer.userId,
        })),
      });
      await tx.directMessage.create({
        data: {
          id: messageId,
          conversationId,
          senderUserId: viewer.userId,
          kind: "MESSAGE",
          bodyCiphertext: encryptWithDataKey(body.body, dataKey, CURRENT_KEY_VERSION, { kind: "message", conversationId, messageId }),
          createdAt: now,
        },
      });
      await audit(tx, viewer, {
        action: "CREATE",
        conversationId,
        description: `${check.kind === "DIRECT" ? "Conversation" : "Group conversation"} started (${participantCount} participants)`,
        metadata: { conversationId, kind: check.kind, senderUserId: viewer.userId, participantCount, messageId },
      });
    });
  } catch (error) {
    // Two people opening the same DIRECT conversation at once: use theirs.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && check.kind === "DIRECT") {
      const existing = await prisma.messageConversation.findUnique({
        where: { directKey: directKeyFor(viewer.userId, check.others[0]!) },
        select: { id: true },
      });
      if (existing) {
        await sendMessage(viewer, existing.id, body.body);
        return { conversationId: existing.id, created: false };
      }
    }
    throw error;
  }
  await notifyRecipients(viewer, conversationId, messageId, now);
  return { conversationId, created: true };
}

/**
 * The sender deletes their own message, at any time: the ciphertext is
 * erased and everyone sees "Message deleted". Nobody else can delete it.
 */
export async function deleteOwnMessage(viewer: MessagingViewer, conversationId: string, messageId: string): Promise<void> {
  const me = await activeParticipation(viewer, conversationId);
  if (!me) throw notFound();
  const message = await prisma.directMessage.findFirst({ where: { id: messageId, conversationId } });
  if (!message || message.createdAt < me.joinedAt) throw notFound();
  if (!canDeleteMessage(message, viewer.userId)) {
    throw new MessagesError("You can delete only messages you sent.");
  }
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    await tx.directMessage.update({ where: { id: message.id }, data: { bodyCiphertext: "", deletedAt: new Date() } });
    // Live views notice the tombstone (see getMessagesVersion).
    await tx.messageConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    await audit(tx, viewer, {
      action: "DELETE",
      conversationId,
      description: "Own message deleted (tombstone kept)",
      metadata: {
        conversationId,
        messageId,
        senderUserId: viewer.userId,
        participantCount: me.conversation.kind === "DIRECT" ? 2 : me.conversation.participants.length,
      },
    });
  });
}

export async function markConversationRead(viewer: MessagingViewer, conversationId: string): Promise<void> {
  const me = await activeParticipation(viewer, conversationId);
  if (!me) throw notFound();
  const now = new Date();
  // Read up to the newest message (not "now"): a message sent in the same
  // millisecond as the read still counts as unread.
  const readUpTo = me.conversation.lastMessageAt;
  if (!me.lastReadAt || me.lastReadAt < readUpTo) {
    await prisma.$transaction(async (tx) => {
      await lockConversation(tx, me.conversationId);
      // Only ever forwards: a message they sent since `me` was read has
      // already moved their marker past `readUpTo`.
      const moved = await tx.messageParticipant.updateMany({
        where: { id: me.id, OR: [{ lastReadAt: null }, { lastReadAt: { lt: readUpTo } }] },
        data: { lastReadAt: readUpTo },
      });
      // The sender's open view picks up "seen".
      if (moved.count > 0) await tx.messageConversation.update({ where: { id: me.conversationId }, data: { updatedAt: now } });
    });
  }
  // Read the conversation → its "New message from …" nudges are read too.
  await prisma.notificationRecipient.updateMany({
    where: {
      userId: viewer.userId,
      status: "UNREAD",
      notification: { relatedType: "MessageConversation", relatedId: conversationId },
    },
    data: { status: "READ", readAt: now },
  });
}

export async function setConversationMuted(viewer: MessagingViewer, conversationId: string, muted: boolean): Promise<void> {
  const me = await activeParticipation(viewer, conversationId);
  if (!me) throw notFound();
  await prisma.messageParticipant.update({ where: { id: me.id }, data: { mutedAt: muted ? new Date() : null } });
}

/**
 * "Delete conversation": removes it for the viewer only (their participant
 * row is marked left; nothing of anyone else's is touched).
 *   * GROUP: the others see "X left the conversation".
 *   * DIRECT: nothing is shown to the other person; if either of them writes
 *     again it comes back for the viewer with the new messages only.
 *   * When nobody is left, the conversation is erased: the wrapped data key
 *     first (crypto-shredding — the ciphertext can never be read again),
 *     then the messages, participants and the conversation row.
 */
export async function deleteConversation(
  viewer: MessagingViewer,
  conversationId: string,
): Promise<{ shredded: boolean }> {
  const me = await activeParticipation(viewer, conversationId);
  if (!me) throw notFound();
  const c = me.conversation;

  const shredded = await prisma.$transaction(async (tx) => {
    const now = nextMessageTime(await lockConversation(tx, c.id));
    // Counted under the lock: someone may have left or come back since `me`
    // was read, and only the last one out may erase the conversation.
    const current = await tx.messageParticipant.findMany({ where: { conversationId: c.id, leftAt: null }, select: { userId: true } });
    if (!current.some((p) => p.userId === viewer.userId)) throw notFound(); // already left (a second click)
    const remaining = current.length - 1;
    const shred = shouldShredAfterLeaving(current.length);
    if (shred) {
      await tx.messageConversationKey.deleteMany({ where: { conversationId: c.id } });
      await tx.directMessage.deleteMany({ where: { conversationId: c.id } });
      await tx.messageParticipant.deleteMany({ where: { conversationId: c.id } });
      await tx.messageConversation.delete({ where: { id: c.id } });
      await audit(tx, viewer, {
        action: "SHRED",
        conversationId: c.id,
        description: "Conversation erased: everyone had deleted it (data key destroyed, messages removed)",
        metadata: { conversationId: c.id, kind: c.kind, senderUserId: viewer.userId, participantCount: 0 },
      });
      return true;
    }
    if (c.kind === "GROUP") {
      const dataKey = dataKeyFor(c.id, c.keys);
      const messageId = randomUUID();
      await tx.directMessage.create({
        data: {
          id: messageId,
          conversationId: c.id,
          senderUserId: viewer.userId,
          kind: "SYSTEM",
          bodyCiphertext: encryptWithDataKey(`${viewer.name} left the conversation`, dataKey, CURRENT_KEY_VERSION, {
            kind: "message",
            conversationId: c.id,
            messageId,
          }),
          createdAt: now,
        },
      });
      await tx.messageConversation.update({ where: { id: c.id }, data: { lastMessageAt: now } });
    }
    await tx.messageParticipant.update({ where: { id: me.id }, data: { leftAt: now, lastReadAt: now } });
    if (c.kind === "DIRECT") await tx.messageConversation.update({ where: { id: c.id }, data: { updatedAt: new Date() } });
    await audit(tx, viewer, {
      action: "LEAVE",
      conversationId: c.id,
      description: `Deleted the conversation for themselves (${remaining} still have it)`,
      metadata: { conversationId: c.id, kind: c.kind, senderUserId: viewer.userId, participantCount: remaining },
    });
    return false;
  });

  // Its "New message from …" nudges are done with too.
  await prisma.notificationRecipient.updateMany({
    where: {
      userId: viewer.userId,
      status: "UNREAD",
      notification: { relatedType: "MessageConversation", relatedId: conversationId },
    },
    data: { status: "READ", readAt: new Date() },
  });
  return { shredded };
}

/** Kept for the /leave route: leaving is deleting the conversation for yourself. */
export const leaveConversation = deleteConversation;

// ── Retention (background job) ───────────────────────────────────────────

/**
 * Clears message bodies older than each organisation's retention setting
 * (default keep: nothing happens unless an administrator chose a period).
 * The row stays as a "removed" marker so the conversation still makes sense.
 */
export async function purgeExpiredMessages(now: Date = new Date()): Promise<{ purged: number }> {
  const rows = await prisma.domainSetting.findMany({
    where: { settingCode: MESSAGES_SETTING_CODE, status: "ACTIVE" },
    select: { organizationId: true, value: true },
  });
  let purged = 0;
  for (const row of rows) {
    const { retentionDays } = parseMessagesSettings(row.value);
    if (retentionDays == null) continue;
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
    const result = await prisma.directMessage.updateMany({
      where: { purgedAt: null, createdAt: { lt: cutoff }, conversation: { organizationId: row.organizationId } },
      data: { bodyCiphertext: "", purgedAt: now },
    });
    purged += result.count;
  }
  return { purged };
}
