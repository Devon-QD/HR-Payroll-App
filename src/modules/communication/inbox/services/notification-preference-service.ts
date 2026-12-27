import { EmailPriority, NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  type NotificationPreferences,
  type NotificationTypeKey,
  parseNotificationPreferences,
} from "@/src/modules/communication/inbox/lib/notification-preferences";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { queueEmail } from "@/src/modules/notifications/services/email-queue";
import { wrapSystemEmailHtml } from "@/src/modules/notifications/services/render-email-template";

export async function getNotificationPreferences(userId: string): Promise<{
  preferences: NotificationPreferences;
  digestEnabled: boolean;
  digestLastSentAt: Date | null;
}> {
  const row = await prisma.userNotificationPreference.findUnique({ where: { userId } });
  return {
    preferences: parseNotificationPreferences(row?.preferences),
    digestEnabled: row?.digestEnabled ?? false,
    digestLastSentAt: row?.digestLastSentAt ?? null,
  };
}

export async function loadPreferencesFor(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
  const rows = await prisma.userNotificationPreference.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, preferences: true },
  });
  const byUser = new Map(rows.map((r) => [r.userId, parseNotificationPreferences(r.preferences)]));
  return new Map(userIds.map((id) => [id, byUser.get(id) ?? parseNotificationPreferences(null)]));
}

function absoluteUrl(path: string): string {
  const base = process.env.APP_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:3100";
  return `${base}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** The email alone, for people who switched the notice off in the app. */
export async function queueEmailOnly(input: {
  people: { id: string; email: string | null; firstName: string; lastName: string }[];
  title: string;
  subject: string;
  textBody: string;
  bodyHtml: string;
  actionLabel: string | null;
  actionUrl: string;
  moduleKey: string;
  relatedType: string;
  relatedId: string;
}): Promise<void> {
  const people = input.people.filter((u) => u.email);
  if (people.length === 0) return;
  const chrome = await getApplicationChrome();
  for (const u of people) {
    await queueEmail({
      moduleKey: input.moduleKey,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
      recipientUserId: u.id,
      recipientEmail: u.email!,
      recipientName: `${u.firstName} ${u.lastName}`,
      subject: input.subject,
      textBody: input.textBody,
      htmlBody: wrapSystemEmailHtml({
        heading: input.title,
        bodyHtml: input.bodyHtml,
        brandName: chrome.organizationName,
        actionLabel: input.actionLabel,
        actionUrl: absoluteUrl(input.actionUrl),
      }),
    });
  }
}

/**
 * Sends an in-app notification and / or email to each user according to
 * their preferences for `type`. Email is only queued (the outbox job sends
 * it; staging has no SMTP, so nothing leaves staging).
 */
export async function notifyWithPreferences(input: {
  type: NotificationTypeKey;
  userIds: string[];
  title: string;
  message: string;
  actionUrl: string;
  relatedType: string;
  relatedId: string;
  severity?: NotificationSeverity;
  email?: { subject: string; textBody: string; bodyHtml: string; actionLabel: string };
}): Promise<{ inApp: number; email: number }> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return { inApp: 0, email: 0 };

  const [prefs, users] = await Promise.all([
    loadPreferencesFor(userIds),
    prisma.user.findMany({
      where: { id: { in: userIds }, isActive: true },
      select: { id: true, email: true, firstName: true, lastName: true },
    }),
  ]);

  const inAppUsers = users.filter((u) => prefs.get(u.id)?.[input.type].inApp !== false);
  const emailUsers = input.email ? users.filter((u) => prefs.get(u.id)?.[input.type].email === true && u.email) : [];
  const emailIds = new Set(emailUsers.map((u) => u.id));

  if (inAppUsers.length > 0) {
    await createSystemNotification({
      title: input.title,
      message: input.message,
      severity: input.severity ?? NotificationSeverity.INFORMATION,
      moduleKey: "communication",
      actionUrl: input.actionUrl,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
      recipients: inAppUsers.map((u) => ({
        userId: u.id,
        email: u.email,
        name: `${u.firstName} ${u.lastName}`,
        sendEmail: emailIds.has(u.id),
      })),
      email: input.email
        ? {
            subject: input.email.subject,
            textBody: input.email.textBody,
            bodyHtml: input.email.bodyHtml,
            actionLabel: input.email.actionLabel,
            priority: EmailPriority.NORMAL,
          }
        : undefined,
    });
  }

  // Email-only recipients (in-app switched off for this type).
  const inAppIds = new Set(inAppUsers.map((u) => u.id));
  const emailOnly = emailUsers.filter((u) => !inAppIds.has(u.id));
  if (emailOnly.length > 0 && input.email) {
    await queueEmailOnly({ people: emailOnly, title: input.title, ...input.email, actionUrl: input.actionUrl, moduleKey: "communication", relatedType: input.relatedType, relatedId: input.relatedId });
  }

  return { inApp: inAppUsers.length, email: emailUsers.length };
}
