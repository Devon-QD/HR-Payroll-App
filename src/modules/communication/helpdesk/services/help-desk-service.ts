import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { NotificationSeverity, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { escapeHtml } from "@/src/modules/communication/announcements/lib/announcement-markdown";
import {
  CATEGORY_BY_CODE,
  DESK_BY_CODE,
  type DeskCode,
  TICKET_BODY_MAX,
  TICKET_SUBJECT_MAX,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  addWorkingDays,
  chooseAssignee,
  deskHasEngaged,
  requesterRemoval,
  isAutoCloseDue,
  nextStatus,
  nextTicketSequence,
  type TicketAction,
  ticketAccess,
  ticketNumber,
  type TicketPriority,
  type TicketStatus,
  PRIORITY_LABEL,
  targetsFor,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import {
  deskHandlers,
  loadConfidentialHandlers,
  loadDelegateResolver,
  loadHelpDeskSettings,
  loadHolidaySet,
  userNames,
} from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { purgeNotificationsForRelatedEntities } from "@/src/modules/notifications/services/purge-related-notifications";
import { APP_TIME_ZONE } from "@/src/lib/today";

export const HELPDESK_MODULE_KEY = "helpdesk";
export const HELPDESK_ENTITY = "HelpDeskTicket";

export type DeskActor = {
  userId: string;
  organizationId: string;
  employeeId: string | null;
  permissions: readonly string[];
  audit?: AuditRequestMetadata;
};

export type ServiceResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

type Tx = Prisma.TransactionClient;

/** Requests open in Messages, for the requester and the desk alike. */
export function requesterUrl(id: string) {
  return `/messages/r/${id}`;
}

export function deskUrl(_desk: DeskCode, id: string) {
  return `/messages/r/${id}`;
}

/**
 * Audit metadata only — never the subject or any message text. A
 * confidential ticket's category is recorded as "confidential".
 */
function auditMeta(ticket: { number: string; desk: string; category: string; confidential: boolean }, extra?: Record<string, Prisma.InputJsonValue | null>) {
  return {
    number: ticket.number,
    desk: ticket.desk,
    category: ticket.confidential ? "CONFIDENTIAL" : ticket.category,
    confidential: ticket.confidential,
    ...extra,
  } satisfies Record<string, Prisma.InputJsonValue | null>;
}

async function audit(tx: Tx, actor: DeskActor, ticket: { id: string; number: string; desk: string; category: string; confidential: boolean }, action: string, description: string, extra?: Record<string, Prisma.InputJsonValue | null>) {
  await recordAuditEvent(tx, {
    ...actor.audit,
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: HELPDESK_MODULE_KEY,
    action,
    entityType: HELPDESK_ENTITY,
    entityId: ticket.id,
    description,
    newValues: auditMeta(ticket, extra),
  });
}

function clean(text: string, max: number): string {
  return text.replace(/\r\n?/g, "\n").trim().slice(0, max);
}

// ── Create ───────────────────────────────────────────────────────────────

export type NewTicketInput = {
  desk: DeskCode;
  category: string;
  subject: string;
  body: string;
  /** Confidential only: the handler the requester chose (lead or backup). */
  handlerUserId: string | null;
};

export async function createTicket(actor: DeskActor, input: NewTicketInput): Promise<ServiceResult<{ id: string; number: string }>> {
  const category = CATEGORY_BY_CODE.get(input.category);
  if (!category || category.desk !== input.desk) return { ok: false, error: "Choose a category for this desk." };
  const subject = clean(input.subject, TICKET_SUBJECT_MAX + 1);
  const body = clean(input.body, TICKET_BODY_MAX + 1);
  if (!subject) return { ok: false, error: "Add a subject." };
  if (subject.length > TICKET_SUBJECT_MAX) return { ok: false, error: `Keep the subject under ${TICKET_SUBJECT_MAX} characters.` };
  if (!body) return { ok: false, error: "Write your message." };
  if (body.length > TICKET_BODY_MAX) return { ok: false, error: `Keep the message under ${TICKET_BODY_MAX.toLocaleString()} characters.` };

  const requester = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { firstName: true, lastName: true, employee: { select: { id: true, workforceCategory: true } } },
  });
  if (!requester) return { ok: false, error: "We couldn't find your account. Sign out, sign in again, and try once more." };
  // Board members are payroll-only; the HR, Accounts and Assets desks are not for them.
  if (requester.employee?.workforceCategory === "BOARD") {
    return { ok: false, error: "The help desk is for staff. Board matters go through the Board secretary." };
  }

  const settings = await loadHelpDeskSettings(actor.organizationId);
  let assigneeUserId: string | null = null;
  if (category.confidential) {
    const handlers = await loadConfidentialHandlers(actor.organizationId, settings);
    const delegateOf = await loadDelegateResolver(actor.organizationId);
    assigneeUserId = chooseAssignee({
      confidential: true,
      requesterUserId: actor.userId,
      requestedHandlerId: input.handlerUserId,
      confidentialHandlerIds: handlers.map((h) => h.id),
      delegateOf,
    });
    if (!assigneeUserId) {
      return { ok: false, error: "Confidential requests are not set up yet. Please speak to HR in person." };
    }
  }

  const now = new Date();
  const holidays = await loadHolidaySet(actor.organizationId, now);
  const targets = targetsFor(category, settings);
  const year = Number(now.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE }).slice(0, 4));

  const created = await prisma.$transaction(async (tx) => {
    const lockKey = `helpdesk:${actor.organizationId}:${input.desk}:${year}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    const last = await tx.helpDeskTicket.findMany({
      where: { organizationId: actor.organizationId, number: { startsWith: `${input.desk}-${year}-` } },
      select: { number: true },
      orderBy: { number: "desc" },
      take: 1,
    });
    const number = ticketNumber(input.desk, year, nextTicketSequence(last.map((l) => l.number), input.desk, year));
    const ticket = await tx.helpDeskTicket.create({
      data: {
        organizationId: actor.organizationId,
        number,
        desk: input.desk,
        category: category.code,
        confidential: category.confidential,
        subject,
        requesterUserId: actor.userId,
        requesterEmployeeId: requester.employee?.id ?? null,
        assigneeUserId,
        status: "OPEN",
        firstReplyTargetDays: targets.firstReplyDays,
        resolutionTargetDays: targets.resolutionDays,
        firstReplyDueAt: addWorkingDays(now, targets.firstReplyDays, holidays),
        resolutionDueAt: addWorkingDays(now, targets.resolutionDays, holidays),
        lastActivityAt: now,
        createdAt: now,
        messages: { create: { kind: "REQUEST", authorUserId: actor.userId, body, createdAt: now } },
        reads: { create: { userId: actor.userId, lastReadAt: now } },
      },
      select: { id: true, number: true, desk: true, category: true, confidential: true },
    });
    if (assigneeUserId) {
      await tx.helpDeskMessage.create({
        data: { ticketId: ticket.id, kind: "EVENT", eventType: "ASSIGNED", body: assigneeUserId, createdAt: now },
      });
    }
    await audit(tx, actor, ticket, "CREATE", `Help desk request ${number} opened (${DESK_BY_CODE[input.desk].short}${category.confidential ? ", confidential" : ""})`, {
      assigneeUserId,
    });
    return ticket;
  });

  // Notify: confidential → only the assignee, with no details; others → the desk team.
  const requesterName = `${requester.firstName} ${requester.lastName}`;
  if (category.confidential && assigneeUserId) {
    await notifyConfidential(assigneeUserId, created.id, input.desk, "New confidential request assigned to you");
  } else {
    const team = (await deskHandlers(actor.organizationId, input.desk)).filter((h) => h.id !== actor.userId);
    await notifyWithPreferences({
      type: "helpdesk",
      userIds: team.map((t) => t.id),
      title: `${DESK_BY_CODE[input.desk].label}: ${created.number}`,
      message: `${requesterName} · ${category.label}: ${subject}`,
      actionUrl: deskUrl(input.desk, created.id),
      relatedType: HELPDESK_ENTITY,
      relatedId: created.id,
      email: {
        subject: `New ${DESK_BY_CODE[input.desk].label} request ${created.number}`,
        textBody: `${requesterName} sent a new request (${category.label}). Open the help desk to read and reply.`,
        bodyHtml: `<p>${escapeHtml(requesterName)} sent a new request (${escapeHtml(category.label)}): <strong>${escapeHtml(created.number)}</strong>.</p><p>Open the help desk to read and reply.</p>`,
        actionLabel: "Open the help desk",
      },
    }).catch((error) => console.error("[helpdesk] notify desk failed:", error));
  }
  return { ok: true, data: { id: created.id, number: created.number } };
}

async function notifyConfidential(userId: string, ticketId: string, desk: DeskCode, title: string) {
  await notifyWithPreferences({
    type: "helpdesk",
    userIds: [userId],
    title,
    message: "Open the help desk to read it. Details are not shown in notifications or email.",
    actionUrl: deskUrl(desk, ticketId),
    relatedType: HELPDESK_ENTITY,
    relatedId: ticketId,
    severity: NotificationSeverity.INFORMATION,
    email: {
      subject: "Confidential help-desk request",
      textBody: "A confidential request is waiting for you. Sign in to read it; details are never sent by email.",
      bodyHtml: "<p>A confidential request is waiting for you. Sign in to read it; details are never sent by email.</p>",
      actionLabel: "Open the help desk",
    },
  }).catch((error) => console.error("[helpdesk] notify confidential failed:", error));
}

// ── Load with access ─────────────────────────────────────────────────────

const ticketSelect = {
  id: true,
  organizationId: true,
  number: true,
  desk: true,
  category: true,
  confidential: true,
  subject: true,
  requesterUserId: true,
  assigneeUserId: true,
  status: true,
  priority: true,
  firstRepliedAt: true,
  resolvedAt: true,
} as const;

async function loadForActor(tx: Tx, actor: DeskActor, ticketId: string) {
  const ticket = await tx.helpDeskTicket.findFirst({
    where: { id: ticketId, organizationId: actor.organizationId, deletedAt: null },
    select: ticketSelect,
  });
  if (!ticket) return null;
  const confidentialIds = ticket.confidential
    ? (await loadConfidentialHandlers(actor.organizationId)).map((h) => h.id)
    : [];
  const access = ticketAccess({
    ticket: { ...ticket, desk: ticket.desk as DeskCode },
    viewer: { userId: actor.userId, permissions: actor.permissions },
    confidentialHandlerIds: confidentialIds,
  });
  if (!access.view) return null;
  return { ticket, access, confidentialIds };
}

const NOT_FOUND = "This request was not found, or you cannot open it.";

// ── Messages ─────────────────────────────────────────────────────────────

export type MessageInput =
  | { as: "requester"; body: string }
  | { as: "desk"; kind: "REPLY"; body: string; waitOnStaff: boolean }
  | { as: "desk"; kind: "NOTE"; body: string };

export async function addMessage(actor: DeskActor, ticketId: string, input: MessageInput): Promise<ServiceResult<{ status: TicketStatus }>> {
  const body = clean(input.body, TICKET_BODY_MAX + 1);
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > TICKET_BODY_MAX) return { ok: false, error: `Keep it under ${TICKET_BODY_MAX.toLocaleString()} characters.` };

  const result = await prisma.$transaction(async (tx) => {
    const loaded = await loadForActor(tx, actor, ticketId);
    if (!loaded) return { ok: false as const, error: NOT_FOUND };
    const { ticket, access } = loaded;
    const action: TicketAction =
      input.as === "requester"
        ? "REQUESTER_REPLY"
        : input.kind === "NOTE"
          ? "NOTE"
          : input.waitOnStaff
            ? "DESK_REPLY_AND_WAIT"
            : "DESK_REPLY";
    if (input.as === "requester" && !access.requester) return { ok: false as const, error: NOT_FOUND };
    if (input.as === "desk" && !access.handle) return { ok: false as const, error: "Only the desk team can reply here." };
    const next = nextStatus(ticket.status as TicketStatus, action);
    if (typeof next !== "string") return { ok: false as const, error: next.error };

    const now = new Date();
    const kind = input.as === "requester" ? "REQUEST" : input.kind;
    await tx.helpDeskMessage.create({ data: { ticketId, kind, authorUserId: actor.userId, body, createdAt: now } });
    // Status guard: only update if nobody changed the status meanwhile.
    const updated = await tx.helpDeskTicket.updateMany({
      where: { id: ticketId, status: ticket.status },
      data: {
        status: next,
        // Internal notes are not activity the requester sees.
        ...(kind === "NOTE" ? {} : { lastActivityAt: now }),
        ...(kind === "REPLY" && !ticket.firstRepliedAt ? { firstRepliedAt: now } : {}),
        // Taking a pool ticket by replying assigns it to you.
        ...(input.as === "desk" && kind === "REPLY" && !ticket.assigneeUserId ? { assigneeUserId: actor.userId } : {}),
      },
    });
    if (updated.count === 0) return { ok: false as const, error: "This request changed while you were writing. Reload and try again." };
    if (input.as === "desk" && kind === "REPLY" && !ticket.assigneeUserId) {
      await tx.helpDeskMessage.create({
        data: { ticketId, kind: "EVENT", eventType: "ASSIGNED", body: actor.userId, authorUserId: actor.userId, createdAt: now },
      });
    }
    await tx.helpDeskTicketRead.upsert({
      where: { ticketId_userId: { ticketId, userId: actor.userId } },
      create: { ticketId, userId: actor.userId, lastReadAt: now },
      update: { lastReadAt: now },
    });
    await audit(
      tx,
      actor,
      { ...ticket, desk: ticket.desk },
      kind === "NOTE" ? "NOTE" : "REPLY",
      `Help desk ${ticket.number}: ${kind === "NOTE" ? "internal note" : input.as === "requester" ? "requester replied" : "desk replied"}`,
      { status: next, length: body.length },
    );
    return { ok: true as const, data: { status: next as TicketStatus }, ticket };
  });
  if (!result.ok) return result;

  const { ticket } = result;
  if (input.as === "requester") {
    const to = ticket.assigneeUserId
      ? [ticket.assigneeUserId]
      : (await deskHandlers(actor.organizationId, ticket.desk as DeskCode)).map((h) => h.id).filter((id) => id !== actor.userId);
    if (ticket.confidential && ticket.assigneeUserId) {
      await notifyConfidential(ticket.assigneeUserId, ticket.id, ticket.desk as DeskCode, "New reply on a confidential request");
    } else if (!ticket.confidential) {
      await notifyWithPreferences({
        type: "helpdesk",
        userIds: to,
        title: `Reply on ${ticket.number}`,
        message: ticket.subject,
        actionUrl: deskUrl(ticket.desk as DeskCode, ticket.id),
        relatedType: HELPDESK_ENTITY,
        relatedId: ticket.id,
      }).catch((error) => console.error("[helpdesk] notify failed:", error));
    }
  } else if (input.kind === "REPLY") {
    await notifyRequester(ticket, `${DESK_BY_CODE[ticket.desk as DeskCode].label} replied on ${ticket.number}`);
  }
  return { ok: true, data: result.data };
}

async function notifyRequester(
  ticket: { id: string; number: string; desk: string; subject: string; confidential: boolean; requesterUserId: string },
  title: string,
) {
  await notifyWithPreferences({
    type: "helpdesk",
    userIds: [ticket.requesterUserId],
    title,
    message: ticket.confidential ? "Open the help desk to read it." : ticket.subject,
    actionUrl: requesterUrl(ticket.id),
    relatedType: HELPDESK_ENTITY,
    relatedId: ticket.id,
    email: {
      subject: `${title}`,
      textBody: "Sign in to read the reply. Messages are not sent by email.",
      bodyHtml: "<p>Sign in to read the reply. Messages are not sent by email.</p>",
      actionLabel: "Open my request",
    },
  }).catch((error) => console.error("[helpdesk] notify requester failed:", error));
}

// ── Desk actions: assign, priority, resolve ──────────────────────────────

export async function assignTicket(actor: DeskActor, ticketId: string, assigneeUserId: string | null): Promise<ServiceResult<{ assigneeUserId: string | null; delegatedFrom: string | null }>> {
  const result = await prisma.$transaction(async (tx) => {
    const loaded = await loadForActor(tx, actor, ticketId);
    if (!loaded || !loaded.access.handle) return { ok: false as const, error: NOT_FOUND };
    const { ticket, confidentialIds } = loaded;
    if (ticket.status === "CLOSED") return { ok: false as const, error: "Closed requests cannot be reassigned." };

    let target = assigneeUserId;
    let delegatedFrom: string | null = null;
    if (target) {
      if (target === ticket.requesterUserId) return { ok: false as const, error: "Nobody handles their own request." };
      const eligible = ticket.confidential
        ? confidentialIds
        : (await deskHandlers(actor.organizationId, ticket.desk as DeskCode)).map((h) => h.id);
      if (!eligible.includes(target)) {
        return {
          ok: false as const,
          error: ticket.confidential
            ? "Confidential requests can only go to a confidential handler."
            : "That person does not work this desk.",
        };
      }
      const delegate = (await loadDelegateResolver(actor.organizationId))(target);
      if (delegate && delegate !== ticket.requesterUserId && eligible.includes(delegate)) {
        delegatedFrom = target;
        target = delegate;
      }
    } else if (ticket.confidential) {
      return { ok: false as const, error: "A confidential request always has a named handler." };
    }
    if (target === ticket.assigneeUserId) return { ok: true as const, data: { assigneeUserId: target, delegatedFrom }, ticket };

    await tx.helpDeskTicket.update({ where: { id: ticketId }, data: { assigneeUserId: target } });
    await tx.helpDeskMessage.create({
      data: {
        ticketId,
        kind: "EVENT",
        eventType: target ? "ASSIGNED" : "UNASSIGNED",
        body: target ? (delegatedFrom ? `${target}|${delegatedFrom}` : target) : "",
        authorUserId: actor.userId,
      },
    });
    await audit(tx, actor, ticket, "ASSIGN", `Help desk ${ticket.number} assigned`, { assigneeUserId: target, delegatedFromUserId: delegatedFrom });
    return { ok: true as const, data: { assigneeUserId: target, delegatedFrom }, ticket };
  });
  if (!result.ok) return result;
  const { ticket } = result;
  const target = result.data.assigneeUserId;
  if (target && target !== actor.userId) {
    if (ticket.confidential) await notifyConfidential(target, ticket.id, ticket.desk as DeskCode, "A confidential request was handed to you");
    else
      await notifyWithPreferences({
        type: "helpdesk",
        userIds: [target],
        title: `${ticket.number} assigned to you`,
        message: ticket.subject,
        actionUrl: deskUrl(ticket.desk as DeskCode, ticket.id),
        relatedType: HELPDESK_ENTITY,
        relatedId: ticket.id,
      }).catch((error) => console.error("[helpdesk] notify assignee failed:", error));
  }
  return { ok: true, data: result.data };
}

export async function setTicketPriority(actor: DeskActor, ticketId: string, priority: TicketPriority): Promise<ServiceResult> {
  return prisma.$transaction(async (tx) => {
    const loaded = await loadForActor(tx, actor, ticketId);
    if (!loaded || !loaded.access.handle) return { ok: false as const, error: NOT_FOUND };
    const { ticket } = loaded;
    if (ticket.priority === priority) return { ok: true as const, data: undefined };
    await tx.helpDeskTicket.update({ where: { id: ticketId }, data: { priority } });
    await tx.helpDeskMessage.create({
      data: { ticketId, kind: "EVENT", eventType: "PRIORITY", body: PRIORITY_LABEL[priority], authorUserId: actor.userId },
    });
    await audit(tx, actor, ticket, "PRIORITY", `Help desk ${ticket.number} priority ${PRIORITY_LABEL[priority]}`, { priority });
    return { ok: true as const, data: undefined };
  });
}

async function transition(
  actor: DeskActor,
  ticketId: string,
  action: "RESOLVE" | "CONFIRM" | "REOPEN",
  comment: string | null,
): Promise<ServiceResult<{ status: TicketStatus }> & { ticket?: { id: string; number: string; desk: string; subject: string; confidential: boolean; requesterUserId: string; assigneeUserId: string | null } }> {
  return prisma.$transaction(async (tx) => {
    const loaded = await loadForActor(tx, actor, ticketId);
    if (!loaded) return { ok: false as const, error: NOT_FOUND };
    const { ticket, access } = loaded;
    if (action === "RESOLVE" && !access.handle) return { ok: false as const, error: "Only the desk team can resolve a request." };
    if (action !== "RESOLVE" && !access.requester) return { ok: false as const, error: "Only the person who asked can do this." };
    const next = nextStatus(ticket.status as TicketStatus, action);
    if (typeof next !== "string") return { ok: false as const, error: next.error };
    const now = new Date();
    const updated = await tx.helpDeskTicket.updateMany({
      where: { id: ticketId, status: ticket.status },
      data: {
        status: next,
        lastActivityAt: now,
        ...(action === "RESOLVE" ? { resolvedAt: now, resolvedByUserId: actor.userId, assigneeUserId: ticket.assigneeUserId ?? actor.userId } : {}),
        ...(action === "CONFIRM" ? { closedAt: now, closeReason: "CONFIRMED" } : {}),
        ...(action === "REOPEN" ? { resolvedAt: null, resolvedByUserId: null, reopenCount: { increment: 1 } } : {}),
      },
    });
    if (updated.count === 0) return { ok: false as const, error: "This request changed meanwhile. Reload and try again." };
    const eventType = action === "RESOLVE" ? "RESOLVED" : action === "CONFIRM" ? "CONFIRMED" : "REOPENED";
    if (comment) {
      await tx.helpDeskMessage.create({
        data: { ticketId, kind: action === "RESOLVE" ? "REPLY" : "REQUEST", authorUserId: actor.userId, body: comment, createdAt: now },
      });
    }
    await tx.helpDeskMessage.create({
      data: { ticketId, kind: "EVENT", eventType, body: "", authorUserId: actor.userId, visibleToRequester: true, createdAt: new Date(now.getTime() + 1) },
    });
    await tx.helpDeskTicketRead.upsert({
      where: { ticketId_userId: { ticketId, userId: actor.userId } },
      create: { ticketId, userId: actor.userId, lastReadAt: new Date(now.getTime() + 1) },
      update: { lastReadAt: new Date(now.getTime() + 1) },
    });
    await audit(tx, actor, ticket, eventType === "RESOLVED" ? "RESOLVE" : eventType === "CONFIRMED" ? "CONFIRM" : "REOPEN", `Help desk ${ticket.number} ${eventType.toLowerCase()}`, { status: next });
    return { ok: true as const, data: { status: next as TicketStatus }, ticket };
  });
}

export async function resolveTicket(actor: DeskActor, ticketId: string, comment: string | null): Promise<ServiceResult<{ status: TicketStatus }>> {
  const body = comment ? clean(comment, TICKET_BODY_MAX) : null;
  const result = await transition(actor, ticketId, "RESOLVE", body || null);
  if (result.ok && result.ticket) {
    const settings = await loadHelpDeskSettings(actor.organizationId);
    await notifyRequester(result.ticket, `${result.ticket.number} is resolved — please confirm (closes in ${settings.autoCloseDays} days)`);
  }
  return result.ok ? { ok: true, data: result.data } : result;
}

export async function confirmTicket(actor: DeskActor, ticketId: string): Promise<ServiceResult<{ status: TicketStatus }>> {
  const result = await transition(actor, ticketId, "CONFIRM", null);
  return result.ok ? { ok: true, data: result.data } : result;
}

export async function reopenTicket(actor: DeskActor, ticketId: string, comment: string): Promise<ServiceResult<{ status: TicketStatus }>> {
  const body = clean(comment, TICKET_BODY_MAX);
  if (!body) return { ok: false, error: "Say what is still not right, so the desk can help." };
  const result = await transition(actor, ticketId, "REOPEN", body);
  if (result.ok && result.ticket) {
    const t = result.ticket;
    if (t.confidential && t.assigneeUserId) await notifyConfidential(t.assigneeUserId, t.id, t.desk as DeskCode, "A confidential request was reopened");
    else if (!t.confidential && t.assigneeUserId)
      await notifyWithPreferences({
        type: "helpdesk",
        userIds: [t.assigneeUserId],
        title: `${t.number} reopened`,
        message: t.subject,
        actionUrl: deskUrl(t.desk as DeskCode, t.id),
        relatedType: HELPDESK_ENTITY,
        relatedId: t.id,
      }).catch((error) => console.error("[helpdesk] notify reopen failed:", error));
  }
  return result.ok ? { ok: true, data: result.data } : result;
}

// ── Requester: delete (untouched) or withdraw (engaged) ──────────────────

async function lockedTicketWithEngagement(tx: Tx, actor: DeskActor, ticketId: string) {
  // Row lock: a desk reply or action committing at the same moment waits for
  // us (or we see it), so "nobody has replied yet" is decided atomically.
  await tx.$queryRaw`SELECT id FROM "core"."help_desk_tickets" WHERE id = ${ticketId} FOR UPDATE`;
  const ticket = await tx.helpDeskTicket.findFirst({
    where: { id: ticketId, organizationId: actor.organizationId, deletedAt: null },
    select: { ...ticketSelect, messages: { select: { kind: true, authorUserId: true } } },
  });
  if (!ticket || ticket.requesterUserId !== actor.userId) return null;
  const engaged = deskHasEngaged({
    status: ticket.status as TicketStatus,
    firstRepliedAt: ticket.firstRepliedAt,
    requesterUserId: ticket.requesterUserId,
    messages: ticket.messages,
  });
  const removal = requesterRemoval({ viewerIsRequester: true, status: ticket.status as TicketStatus, engaged });
  return { ticket, engaged, removal };
}

/**
 * The requester removes a request nobody on the desk has replied to or
 * acted on: the ticket, its messages and read marks (cascade), the bell
 * notifications about it and any email still waiting in the outbox. The
 * audit row keeps metadata only (number, desk, category or CONFIDENTIAL,
 * who, when) — never the subject or the text.
 */
export async function deleteTicket(actor: DeskActor, ticketId: string): Promise<ServiceResult<{ number: string }>> {
  return prisma.$transaction(async (tx) => {
    const loaded = await lockedTicketWithEngagement(tx, actor, ticketId);
    if (!loaded) return { ok: false as const, error: NOT_FOUND };
    const { ticket, removal } = loaded;
    if (!removal.canDelete) {
      return {
        ok: false as const,
        error: "The desk has already replied or acted on this request, so it can no longer be deleted. You can withdraw it instead.",
      };
    }
    const purged = await purgeNotificationsForRelatedEntities(tx, [{ relatedType: HELPDESK_ENTITY, relatedId: ticket.id }]);
    await tx.inboxItemState.deleteMany({ where: { itemKey: `desk:${ticket.id}` } });
    await tx.helpDeskTicket.delete({ where: { id: ticket.id } });
    await audit(tx, actor, ticket, "DELETE", `Help desk request ${ticket.number} deleted by the requester before any reply`, {
      requesterUserId: actor.userId,
      deletedAt: new Date().toISOString(),
      notificationsRemoved: purged.notificationsDeleted,
      emailsCancelled: purged.emailsCancelled,
    });
    return { ok: true as const, data: { number: ticket.number } };
  });
}

/**
 * The desk removes a request made in error or for testing (a reason is
 * required). Soft delete: the request disappears from every list and queue
 * for everyone, its bell notifications go, and the row and thread are kept
 * for the audit trail. Only someone who can handle it (the desk, or the
 * confidential handler) may do this.
 */
export async function deleteTicketAsDesk(actor: DeskActor, ticketId: string, reason: string): Promise<ServiceResult<{ number: string }>> {
  const why = clean(reason, 500);
  if (why.length < 3) return { ok: false, error: "Say why the request is being deleted." };
  if (!(await isRecordDeletionAllowed(actor.organizationId))) return { ok: false, error: RECORD_DELETION_OFF_MESSAGE };
  return prisma.$transaction(async (tx) => {
    const loaded = await loadForActor(tx, actor, ticketId);
    if (!loaded || !loaded.access.handle) return { ok: false as const, error: NOT_FOUND };
    const { ticket } = loaded;
    const purged = await purgeNotificationsForRelatedEntities(tx, [{ relatedType: HELPDESK_ENTITY, relatedId: ticket.id }]);
    await tx.inboxItemState.deleteMany({ where: { itemKey: `desk:${ticket.id}` } });
    await tx.helpDeskTicket.update({
      where: { id: ticket.id },
      data: { deletedAt: new Date(), deletedByUserId: actor.userId, deleteReason: why },
    });
    await audit(tx, actor, ticket, "DELETE", `Help desk request ${ticket.number} deleted by the desk (made in error or for testing)`, {
      reason: ticket.confidential ? null : why,
      notificationsRemoved: purged.notificationsDeleted,
    });
    return { ok: true as const, data: { number: ticket.number } };
  });
}

/**
 * The requester no longer needs a request the desk has already worked on:
 * it closes as withdrawn (optional reason kept in the thread), the thread
 * stays, read-only. The assignee — or, unassigned, the desk — is told.
 */
export async function withdrawTicket(actor: DeskActor, ticketId: string, reason: string | null): Promise<ServiceResult<{ status: TicketStatus }>> {
  const body = reason ? clean(reason, TICKET_BODY_MAX) : "";
  const result = await prisma.$transaction(async (tx) => {
    const loaded = await lockedTicketWithEngagement(tx, actor, ticketId);
    if (!loaded) return { ok: false as const, error: NOT_FOUND };
    const { ticket, removal } = loaded;
    if (!removal.canWithdraw) {
      return {
        ok: false as const,
        error: removal.canDelete
          ? "Nobody has replied yet: delete the request instead."
          : "Only an open request can be withdrawn.",
      };
    }
    const next = nextStatus(ticket.status as TicketStatus, "WITHDRAW");
    if (typeof next !== "string") return { ok: false as const, error: next.error };
    const now = new Date();
    await tx.helpDeskTicket.update({
      where: { id: ticketId },
      data: { status: "CLOSED", closedAt: now, closeReason: "WITHDRAWN", lastActivityAt: now },
    });
    if (body) {
      await tx.helpDeskMessage.create({ data: { ticketId, kind: "REQUEST", authorUserId: actor.userId, body, createdAt: now } });
    }
    await tx.helpDeskMessage.create({
      data: {
        ticketId,
        kind: "EVENT",
        eventType: "WITHDRAWN",
        body: "",
        authorUserId: actor.userId,
        visibleToRequester: true,
        createdAt: new Date(now.getTime() + 1),
      },
    });
    await tx.helpDeskTicketRead.upsert({
      where: { ticketId_userId: { ticketId, userId: actor.userId } },
      create: { ticketId, userId: actor.userId, lastReadAt: new Date(now.getTime() + 1) },
      update: { lastReadAt: new Date(now.getTime() + 1) },
    });
    await audit(tx, actor, ticket, "WITHDRAW", `Help desk ${ticket.number} withdrawn by the requester`, {
      status: "CLOSED",
      withReason: body.length > 0,
    });
    return { ok: true as const, data: { status: "CLOSED" as TicketStatus }, ticket };
  });
  if (!result.ok) return result;

  const t = result.ticket;
  const desk = t.desk as DeskCode;
  if (t.confidential) {
    // Confidential: only the assigned handler, and no details.
    if (t.assigneeUserId) await notifyConfidential(t.assigneeUserId, t.id, desk, "A confidential request was withdrawn — no longer needed");
  } else {
    const to = t.assigneeUserId
      ? [t.assigneeUserId]
      : (await deskHandlers(actor.organizationId, desk)).map((h) => h.id).filter((id) => id !== actor.userId);
    await notifyWithPreferences({
      type: "helpdesk",
      userIds: to,
      title: `${t.number} withdrawn — no longer needed`,
      message: t.subject,
      actionUrl: deskUrl(desk, t.id),
      relatedType: HELPDESK_ENTITY,
      relatedId: t.id,
    }).catch((error) => console.error("[helpdesk] notify withdraw failed:", error));
  }
  return { ok: true, data: result.data };
}

export async function markTicketRead(userId: string, ticketId: string): Promise<void> {
  const now = new Date();
  await prisma.helpDeskTicketRead.upsert({
    where: { ticketId_userId: { ticketId, userId } },
    create: { ticketId, userId, lastReadAt: now },
    update: { lastReadAt: now },
  });
  // Reading the request reads its notifications too (as for conversations),
  // so the bell and the pop-ups never repeat what is already on screen.
  await prisma.notificationRecipient.updateMany({
    where: { userId, status: "UNREAD", notification: { relatedType: HELPDESK_ENTITY, relatedId: ticketId } },
    data: { status: "READ", readAt: now },
  });
}

// ── Background job: auto-close resolved tickets ──────────────────────────

/**
 * Resolved requests the requester neither confirmed nor reopened close
 * after the organisation's `autoCloseDays`. Status-guarded; one event and
 * one audit line (metadata only) per ticket.
 */
export async function autoCloseResolvedTickets(now = new Date()): Promise<{ closed: number }> {
  const candidates = await prisma.helpDeskTicket.findMany({
    where: { status: "RESOLVED", deletedAt: null, resolvedAt: { lte: new Date(now.getTime() - 86_400_000) } },
    select: { id: true, organizationId: true, number: true, desk: true, category: true, confidential: true, status: true, resolvedAt: true },
    take: 500,
  });
  const settingsByOrg = new Map<string, number>();
  let closed = 0;
  for (const t of candidates) {
    if (!settingsByOrg.has(t.organizationId)) {
      settingsByOrg.set(t.organizationId, (await loadHelpDeskSettings(t.organizationId)).autoCloseDays);
    }
    const days = settingsByOrg.get(t.organizationId)!;
    if (!isAutoCloseDue({ status: t.status as TicketStatus, resolvedAt: t.resolvedAt, now, autoCloseDays: days })) continue;
    const done = await prisma.$transaction(async (tx) => {
      const updated = await tx.helpDeskTicket.updateMany({
        where: { id: t.id, status: "RESOLVED" },
        data: { status: "CLOSED", closedAt: now, closeReason: "AUTO" },
      });
      if (updated.count === 0) return false;
      await tx.helpDeskMessage.create({
        data: { ticketId: t.id, kind: "EVENT", eventType: "AUTO_CLOSED", body: String(days), visibleToRequester: true, createdAt: now },
      });
      await recordAuditEvent(tx, {
        userId: null,
        organizationId: t.organizationId,
        moduleKey: HELPDESK_MODULE_KEY,
        action: "AUTO_CLOSE",
        entityType: HELPDESK_ENTITY,
        entityId: t.id,
        description: `Help desk ${t.number} closed automatically after ${days} days`,
        newValues: auditMeta(t, { autoCloseDays: days }),
      });
      return true;
    });
    if (done) closed += 1;
  }
  return { closed };
}

export { userNames };
