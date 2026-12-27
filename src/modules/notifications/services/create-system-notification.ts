import { EmailPriority, NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";

import { queueEmail } from "./email-queue";
import { sendPhoneAlerts } from "./phone-alerts";
import { wrapSystemEmailHtml } from "./render-email-template";

export type SystemNotificationRecipient = {
  userId: string;
  email?: string | null;
  name?: string | null;
  sendEmail?: boolean;
};

export type CreateSystemNotificationInput = {
  /** Fixed id: sending the same one again adds nothing that is already there. */
  id?: string;
  title: string;
  message: string;
  severity?: NotificationSeverity;
  moduleKey: string;
  actionUrl?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  expiresAt?: Date | null;
  recipients: SystemNotificationRecipient[];
  email?: {
    subject?: string;
    textBody?: string;
    bodyHtml?: string;
    actionLabel?: string | null;
    priority?: EmailPriority;
  };
};

function absoluteActionUrl(
  actionUrl: string | null | undefined,
): string | null {
  if (!actionUrl) {
    return null;
  }

  if (actionUrl.startsWith("http://") || actionUrl.startsWith("https://")) {
    return actionUrl;
  }

  const baseUrl =
    process.env.APP_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:3100";

  return `${baseUrl}${actionUrl.startsWith("/") ? "" : "/"}${actionUrl}`;
}

export async function createSystemNotification(
  input: CreateSystemNotificationInput,
) {
  if (input.recipients.length === 0) {
    throw new Error("At least one notification recipient is required.");
  }

  const uniqueRecipients = [
    ...new Map(
      input.recipients.map((recipient) => [recipient.userId, recipient]),
    ).values(),
  ];

  const already = input.id
    ? await prisma.notification.findUnique({
        where: { id: input.id },
        include: { emailDeliveries: { select: { recipientUserId: true } } },
      })
    : null;
  const emailed = new Set(already?.emailDeliveries.map((d) => d.recipientUserId));

  const notification = already ?? await prisma.notification.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      title: input.title.trim(),
      message: input.message.trim(),
      severity: input.severity ?? NotificationSeverity.INFORMATION,
      moduleKey: input.moduleKey,
      actionUrl: input.actionUrl ?? null,
      relatedType: input.relatedType ?? null,
      relatedId: input.relatedId ?? null,
      expiresAt: input.expiresAt ?? null,
      recipients: {
        create: uniqueRecipients.map((recipient) => ({
          userId: recipient.userId,
          status: "UNREAD",
        })),
      },
    },
  });

  // Nothing about the notice goes with it, and it never holds up or fails the work.
  if (!already) void sendPhoneAlerts(uniqueRecipients.map((r) => r.userId)).catch(() => undefined);

  if (input.email) {
    const actionUrl = absoluteActionUrl(input.actionUrl);
    const chrome = await getApplicationChrome();
    const brandName = chrome.organizationName;

    for (const recipient of uniqueRecipients) {
      if (recipient.sendEmail === false || !recipient.email || emailed.has(recipient.userId)) {
        continue;
      }

      const bodyHtml = input.email.bodyHtml ?? `<p>${input.message}</p>`;

      await queueEmail({
        notificationId: notification.id,
        moduleKey: input.moduleKey,
        relatedType: input.relatedType ?? null,
        relatedId: input.relatedId ?? null,
        recipientUserId: recipient.userId,
        recipientEmail: recipient.email,
        recipientName: recipient.name ?? null,
        subject: input.email.subject ?? input.title,
        textBody: input.email.textBody ?? input.message,
        htmlBody: wrapSystemEmailHtml({
          heading: input.title,
          bodyHtml,
          brandName,
          actionLabel:
            input.email.actionLabel ??
            (actionUrl ? `Open in ${chrome.shortName}` : null),
          actionUrl,
        }),
        priority: input.email.priority ?? EmailPriority.NORMAL,
      });
    }
  }

  return notification;
}
