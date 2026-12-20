import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  resolveSmtpConfiguration,
  validateSmtpConfiguration,
} from "@/src/modules/notifications/services/smtp-config";

export async function getEmailAdministrationData() {
  const organizationId = await getSessionOrganizationId();
  // Fail closed: with no organisation in the session, match nothing.
  // Deliveries queued since v0.217.0 carry their organisation. Older rows
  // (organizationId null) belong to one through their recipient's account;
  // old rows with no linked account (SMTP tests, sign-in email change
  // notices) cannot be traced, so they stay visible (the mail server is set
  // up once per installation).
  const scope: Prisma.EmailDeliveryWhereInput = organizationId
    ? {
        OR: [
          { organizationId },
          {
            organizationId: null,
            OR: [
              { recipientUser: { organizationId } },
              { recipientUserId: null },
            ],
          },
        ],
      }
    : { id: { in: [] } };
  const configuration = await resolveSmtpConfiguration();
  const configurationErrors = validateSmtpConfiguration(configuration);

  const [pending, processing, sent, failed, cancelled, recent] =
    await Promise.all([
      prisma.emailDelivery.count({
        where: {
          ...scope,
          status: "PENDING",
        },
      }),
      prisma.emailDelivery.count({
        where: {
          ...scope,
          status: "PROCESSING",
        },
      }),
      prisma.emailDelivery.count({
        where: {
          ...scope,
          status: "SENT",
        },
      }),
      prisma.emailDelivery.count({
        where: {
          ...scope,
          status: "FAILED",
        },
      }),
      prisma.emailDelivery.count({
        where: {
          ...scope,
          status: "CANCELLED",
        },
      }),
      prisma.emailDelivery.findMany({
        where: scope,
        orderBy: {
          createdAt: "desc",
        },
        take: 25,
        select: {
          id: true,
          recipientEmail: true,
          recipientName: true,
          subject: true,
          priority: true,
          status: true,
          attemptCount: true,
          maximumAttempts: true,
          sentAt: true,
          failedAt: true,
          lastError: true,
          createdAt: true,
        },
      }),
    ]);

  return {
    smtp: {
      enabled: configuration.enabled,
      host: configuration.host,
      port: configuration.port,
      secure: configuration.secure,
      usernameConfigured: configuration.username.length > 0,
      passwordConfigured: configuration.password.length > 0,
      fromName: configuration.fromName,
      fromEmail: configuration.fromEmail,
      replyTo: configuration.replyTo,
      source: configuration.source,
      provider: configuration.provider,
      configurationErrors,
    },
    totals: {
      pending,
      processing,
      sent,
      failed,
      cancelled,
    },
    recent: recent.map((delivery) => ({
      ...delivery,
      sentAt: delivery.sentAt?.toISOString() ?? null,
      failedAt: delivery.failedAt?.toISOString() ?? null,
      createdAt: delivery.createdAt.toISOString(),
    })),
  };
}
