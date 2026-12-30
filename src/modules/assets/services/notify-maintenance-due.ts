import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { loadOdometers } from "@/src/modules/assets/services/odometers";
import { DUE_SOON_KM, serviceDue } from "@/src/modules/assets/lib/odometer";
import { assetAlertRecipients, assetScopeSelect } from "@/src/modules/assets/services/asset-alert-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/** Days ahead the reminder goes out (Home and the Overview show 30 days ahead). */
export const MAINTENANCE_REMINDER_DAYS = 7;

export type MaintenanceReminderResult = { considered: number; notified: number; skipped: number };

/**
 * Bell and email to the assets team and whoever manages the register when a maintenance schedule is due within
 * a week or 500 km, and again once it is overdue. Once per schedule and stage until the
 * schedule changes (a visit recorded against it, or an edit, moves it on).
 */
export async function notifyMaintenanceDue(today = todayIsoDate()): Promise<MaintenanceReminderResult> {
  const until = new Date(`${today}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + MAINTENANCE_REMINDER_DAYS);
  const found = await prisma.assetMaintenanceSchedule.findMany({
    where: { isActive: true, OR: [{ nextDueOn: { lte: until } }, { nextDueKm: { not: null } }], asset: { archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] } } },
    select: { id: true, organizationId: true, title: true, nextDueOn: true, nextDueKm: true, updatedAt: true, asset: { select: { id: true, assetNumber: true, ...assetScopeSelect } } },
    take: 1000,
  });
  const km = await loadOdometers(found.filter((s) => s.nextDueKm !== null).map((s) => s.asset.id));
  const schedules = found.filter((s) => {
    const at = km.get(s.asset.id)?.km;
    return s.nextDueOn <= until || (s.nextDueKm !== null && at !== undefined && s.nextDueKm - at <= DUE_SOON_KM);
  });
  const result: MaintenanceReminderResult = { considered: schedules.length, notified: 0, skipped: 0 };
  const recipientsFor = assetAlertRecipients(["assets.manage"]);

  for (const s of schedules) {
    const recipients = await recipientsFor(s.organizationId, s.asset);
    if (recipients.length === 0) {
      result.skipped += 1;
      continue;
    }
    const due = serviceDue(s.nextDueOn.toISOString().slice(0, 10), today, s.nextDueKm, km.get(s.asset.id)?.km ?? null);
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
