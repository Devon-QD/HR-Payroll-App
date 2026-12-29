import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { dueState } from "@/src/modules/assets/lib/maintenance";
import { assetAlertRecipients, assetScopeSelect } from "@/src/modules/assets/services/asset-alert-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/**
 * Bell and email when something is not back from repair on the day it was
 * due: once, and again only if the date is changed and passes too.
 */
export async function notifyRepairsOverdue(today = todayIsoDate()): Promise<{ considered: number; notified: number; skipped: number }> {
  const late = await prisma.assetRepair.findMany({
    where: { backOn: null, dueBackOn: { lt: new Date(`${today}T00:00:00.000Z`) }, asset: { archivedAt: null } },
    select: { id: true, organizationId: true, fault: true, dueBackOn: true, supplier: { select: { name: true } }, asset: { select: { id: true, assetNumber: true, ...assetScopeSelect } } },
    take: 1000,
  });
  const result = { considered: late.length, notified: 0, skipped: 0 };
  const recipientsFor = assetAlertRecipients(["assets.manage"]);
  for (const r of late) {
    const due = r.dueBackOn!.toISOString().slice(0, 10);
    const recipients = await recipientsFor(r.organizationId, r.asset);
    // The date is part of the key, so a changed date can remind again.
    const relatedId = `${r.id}:${due}`;
    const sent = recipients.length > 0 && (await prisma.notification.findFirst({ where: { relatedType: "AssetRepair", relatedId }, select: { id: true } }));
    if (recipients.length === 0 || sent) {
      result.skipped += 1;
      continue;
    }
    const title = `Not back from repair: ${r.asset.assetNumber}`;
    const message = `${r.fault}. ${r.supplier ? `With ${r.supplier.name}, ` : ""}${dueState(due, today).label.toLowerCase()}. Ask for a new date, or record it back.`;
    await createSystemNotification({
      title, message, severity: NotificationSeverity.WARNING, moduleKey: "assets", actionUrl: `/assets/${r.asset.id}`, relatedType: "AssetRepair", relatedId, recipients,
      email: { subject: title, textBody: message, actionLabel: "Open the asset" },
    });
    result.notified += 1;
  }
  return result;
}
