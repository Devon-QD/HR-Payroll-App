import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { dueState } from "@/src/modules/assets/lib/maintenance";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/** Days ahead the reminder goes out (Home and the Overview show 30 days ahead). */
export const MAINTENANCE_REMINDER_DAYS = 7;

export type MaintenanceReminderResult = { considered: number; notified: number; skipped: number };

/**
 * Bell and email to asset managers when a maintenance schedule is due within
 * a week, and again once it is overdue. Once per schedule and stage until the
 * schedule changes (a visit recorded against it, or an edit, moves it on).
 */
export async function notifyMaintenanceDue(today = todayIsoDate()): Promise<MaintenanceReminderResult> {
  const until = new Date(`${today}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + MAINTENANCE_REMINDER_DAYS);
  const schedules = await prisma.assetMaintenanceSchedule.findMany({
    where: { isActive: true, nextDueOn: { lte: until }, asset: { archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] } } },
    select: { id: true, organizationId: true, title: true, nextDueOn: true, updatedAt: true, asset: { select: { id: true, assetNumber: true } } },
    take: 1000,
  });
  const result: MaintenanceReminderResult = { considered: schedules.length, notified: 0, skipped: 0 };
  const recipientsByOrg = new Map<string, Awaited<ReturnType<typeof resolveRecipientsByPermissions>>>();

  for (const s of schedules) {
    let recipients = recipientsByOrg.get(s.organizationId);
    if (!recipients) {
      recipients = await resolveRecipientsByPermissions(s.organizationId, ["assets.manage"]);
      recipientsByOrg.set(s.organizationId, recipients);
    }
    if (recipients.length === 0) {
      result.skipped += 1;
      continue;
    }
    const due = dueState(s.nextDueOn.toISOString().slice(0, 10), today);
    const overdue = due.state === "overdue";
    const title = `${overdue ? "Maintenance overdue" : "Maintenance due"}: ${s.title} (${s.asset.assetNumber})`;
    const sent = await prisma.notification.findFirst({
      where: { relatedType: "AssetMaintenanceSchedule", relatedId: s.id, title, createdAt: { gt: s.updatedAt } },
      select: { id: true },
    });
    if (sent) {
      result.skipped += 1;
      continue;
    }
    const message = `${s.title} on ${s.asset.assetNumber}: ${due.label.toLowerCase()}. Record the work on the asset to move the schedule on.`;
    await createSystemNotification({
      title,
      message,
      severity: overdue ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION,
      moduleKey: "assets",
      actionUrl: `/assets/${s.asset.id}`,
      relatedType: "AssetMaintenanceSchedule",
      relatedId: s.id,
      recipients,
      email: { subject: title, textBody: message, actionLabel: "Open the asset" },
    });
    result.notified += 1;
  }
  return result;
}
