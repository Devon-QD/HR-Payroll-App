/**
 * Notification engine. Messages are written in the same transaction as the
 * outcome, then delivered. A failed delivery never undoes a decision; it is
 * retried, and the fixed notification id means a retry cannot send twice.
 */
import { NotificationSeverity, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { loadPreferencesFor, queueEmailOnly } from "@/src/modules/communication/inbox/services/notification-preference-service";
import type { NotificationTypeKey } from "@/src/modules/communication/inbox/lib/notification-preferences";
import { channelsFor, preferenceFor, type NoticeTopic } from "@/src/modules/governance/lib/notices";
import { getNoticeSettings } from "@/src/modules/governance/services/notices";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export const MAX_ATTEMPTS = 8;
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type OutboxMessage = {
  eventKey: string;
  topic: NoticeTopic;
  title: string;
  message: string;
  severity?: "SUCCESS" | "INFORMATION" | "WARNING";
  moduleKey?: string;
  actionUrl: string;
  relatedType: string;
  relatedId: string;
  userIds: string[];
  /** Also everyone holding this permission. */
  capabilityCode?: string | null;
  excludeUserIds?: string[];
  emailSubject?: string;
  /** Which personal choice it follows, when the record does not say. */
  preference?: NotificationTypeKey | null;
  instanceId?: string | null;
};

export async function enqueue(tx: Prisma.TransactionClient, organizationId: string, messages: OutboxMessage[]): Promise<void> {
  if (!messages.length) return;
  await tx.governanceOutbox.createMany({
    data: messages.map(({ eventKey, topic, ...payload }) => ({ organizationId, eventKey, topic, payload: payload as unknown as Prisma.InputJsonValue })),
    skipDuplicates: true,
  });
}

async function deliver(row: { id: string; organizationId: string; topic: string; payload: Prisma.JsonValue; createdAt: Date }, send: typeof createSystemNotification) {
  const p = row.payload as unknown as Omit<OutboxMessage, "eventKey" | "topic">;
  const [named, pool] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: p.userIds }, organizationId: row.organizationId, isActive: true }, select: { id: true, email: true, firstName: true, lastName: true } }),
    p.capabilityCode ? findUsersWithPermission(row.organizationId, p.capabilityCode) : [],
  ]);
  const people = [...named, ...pool].filter((u, i, all) => !p.excludeUserIds?.includes(u.id) && all.findIndex((x) => x.id === u.id) === i);
  const settings = await getNoticeSettings(row.organizationId);
  const choice = p.preference !== undefined ? p.preference : preferenceFor(row.topic, p.relatedType);
  const choices = choice ? await loadPreferencesFor(people.map((u) => u.id)) : null;
  const channels = (id: string) => channelsFor(settings, row.topic, choice ? (choices?.get(id)?.[choice] ?? null) : null);
  const inApp = people.filter((u) => channels(u.id).app);
  if (inApp.length) {
    await send({
      id: `gov_${row.id}`,
      title: p.title,
      message: p.message,
      severity: NotificationSeverity[p.severity ?? "INFORMATION"],
      moduleKey: p.moduleKey ?? "hr",
      actionUrl: p.actionUrl,
      relatedType: p.relatedType,
      relatedId: p.relatedId,
      recipients: inApp.map((u) => ({ userId: u.id, email: u.email, name: `${u.firstName} ${u.lastName}`, sendEmail: Boolean(u.email) && channels(u.id).email })),
      email: { subject: p.emailSubject ?? p.title, textBody: p.message },
    });
  }
  // Those who only want the email. A retry skips anyone already written to.
  const mailOnly = people.filter((u) => u.email && !channels(u.id).app && channels(u.id).email);
  if (mailOnly.length) {
    const subject = p.emailSubject ?? p.title;
    const sent = await prisma.emailDelivery.findMany({ where: { recipientUserId: { in: mailOnly.map((u) => u.id) }, relatedType: p.relatedType, relatedId: p.relatedId, subject, createdAt: { gte: row.createdAt } }, select: { recipientUserId: true } });
    await queueEmailOnly({ people: mailOnly.filter((u) => !sent.some((s) => s.recipientUserId === u.id)), title: p.title, subject, textBody: p.message, bodyHtml: `<p>${escapeHtml(p.message)}</p>`, actionLabel: null, actionUrl: p.actionUrl, moduleKey: p.moduleKey ?? "hr", relatedType: p.relatedType, relatedId: p.relatedId });
  }
  if (p.instanceId && row.topic.startsWith("EMPLOYEE")) {
    await prisma.workflowEvent.create({
      data: { instanceId: p.instanceId, eventType: "EMPLOYEE_NOTIFIED", data: { title: p.title, delivered: people.length > 0, reason: people.length ? null : "The employee has no active account." } },
    });
  }
}

/** Deliver what is due. Safe to run from several places at once. */
export async function deliverOutbox(options: { organizationId?: string; limit?: number; now?: Date; send?: typeof createSystemNotification } = {}): Promise<{ delivered: number; failed: number }> {
  const now = options.now ?? new Date();
  const result = { delivered: 0, failed: 0 };
  const due = await prisma.governanceOutbox.findMany({
    where: { deliveredAt: null, failedAt: null, nextAttemptAt: { lte: now }, ...(options.organizationId ? { organizationId: options.organizationId } : {}) },
    orderBy: { createdAt: "asc" },
    take: options.limit ?? 200,
  });
  for (const row of due) {
    const attempts = row.attempts + 1;
    // Claim it: only one worker gets past this, and a crash retries later.
    const claimed = await prisma.governanceOutbox.updateMany({
      where: { id: row.id, attempts: row.attempts, deliveredAt: null },
      data: { attempts, nextAttemptAt: new Date(now.getTime() + Math.min(2 ** attempts, 360) * 60_000) },
    });
    if (claimed.count !== 1) continue;
    try {
      await deliver(row, options.send ?? createSystemNotification);
      await prisma.governanceOutbox.update({ where: { id: row.id }, data: { deliveredAt: new Date(), lastError: null } });
      result.delivered += 1;
    } catch (error) {
      console.error(`[governance] notification ${row.id} failed (attempt ${attempts}):`, error);
      await prisma.governanceOutbox.update({
        where: { id: row.id },
        data: { lastError: String(error instanceof Error ? error.message : error).slice(0, 500), ...(attempts >= MAX_ATTEMPTS ? { failedAt: new Date() } : {}) },
      });
      result.failed += 1;
    }
  }
  return result;
}

/** After a commit. Never throws: the scheduler picks up whatever is left. */
export async function deliverSoon(organizationId: string): Promise<void> {
  await deliverOutbox({ organizationId, limit: 25 }).catch((error) => console.error("[governance] delivery failed:", error));
}
