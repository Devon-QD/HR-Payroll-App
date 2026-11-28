import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  addUtcDays,
  daysPastDue,
  startOfUtcDay,
} from "@/src/modules/assets/lib/asset-loan";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type AssetLoanOverdueReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

/**
 * Notifies assets.manage / assets.view holders when an open assignment’s
 * expectedReturnAt is past today. Dedupes per assignment within 7 days.
 *
 * Reads AssetAssignment.expectedReturnAt (open rows only) — same field hub
 * metrics use for overdue-loan counts.
 */
export async function notifyAssetLoanOverdueReminders(): Promise<AssetLoanOverdueReminderResult> {
  const today = startOfUtcDay();

  const loans = await prisma.assetAssignment.findMany({
    where: {
      returnedAt: null,
      expectedReturnAt: { not: null, lt: today },
      asset: { archivedAt: null },
    },
    select: {
      id: true,
      expectedReturnAt: true,
      assignmentType: true,
      organizationId: true,
      asset: {
        select: {
          id: true,
          assetNumber: true,
          manufacturer: true,
          modelName: true,
        },
      },
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeNumber: true,
        },
      },
      location: {
        select: { id: true, name: true, code: true },
      },
    },
  });

  const recipientsByOrg = new Map<
    string,
    Awaited<ReturnType<typeof resolveRecipientsByPermissions>>
  >();

  async function managersForOrg(organizationId: string) {
    const cached = recipientsByOrg.get(organizationId);
    if (cached) return cached;
    const recipients = await resolveRecipientsByPermissions(organizationId, [
      "assets.manage",
      "assets.view",
    ]);
    recipientsByOrg.set(organizationId, recipients);
    return recipients;
  }

  let notified = 0;
  let skipped = 0;
  const dedupeSince = addUtcDays(today, -7);

  for (const loan of loans) {
    if (!loan.expectedReturnAt) {
      skipped += 1;
      continue;
    }

    const recipients = await managersForOrg(loan.organizationId);
    if (recipients.length === 0) {
      skipped += 1;
      continue;
    }

    const dueIso = loan.expectedReturnAt.toISOString().slice(0, 10);
    const overdueDays = daysPastDue(loan.expectedReturnAt, today);
    const custodian = loan.employee
      ? `${loan.employee.firstName} ${loan.employee.lastName} (#${loan.employee.employeeNumber})`
      : loan.location
        ? `Office · ${loan.location.name} (${loan.location.code})`
        : "Unknown custodian";
    const product = [loan.asset.manufacturer, loan.asset.modelName]
      .filter(Boolean)
      .join(" ");
    const title = `Loan overdue: ${loan.asset.assetNumber}`;
    const existing = await prisma.notification.findFirst({
      where: {
        relatedType: "AssetAssignment",
        relatedId: loan.id,
        title,
        createdAt: { gte: dedupeSince },
      },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    await createSystemNotification({
      title,
      message: `${product || "Asset"} was due back ${dueIso} (${overdueDays}d overdue) from ${custodian}. Open the asset to chase return.`,
      severity: NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/${loan.asset.id}`,
      relatedType: "AssetAssignment",
      relatedId: loan.id,
      recipients,
    });
    notified += 1;
  }

  return {
    considered: loans.length,
    notified,
    skipped,
  };
}
