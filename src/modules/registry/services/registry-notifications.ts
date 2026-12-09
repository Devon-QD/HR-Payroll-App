import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { REGISTRY_MODULE_KEY } from "@/src/modules/registry/services/registry-service";

/** Days before a reservation ends that its holder is reminded. */
export const RESERVATION_REMINDER_DAYS = 3;

const REMINDER_TYPE = "RegistryReservationReminder";

async function activeUser(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true } });
  return user?.id ?? null;
}

/**
 * Daily job: tells the person who reserved a number that the hold ends
 * soon. Each reservation is reminded once (keyed on the record).
 */
export async function notifyEndingReservations(now: Date = new Date()): Promise<{ reminded: number }> {
  const horizon = new Date(now.getTime() + RESERVATION_REMINDER_DAYS * 24 * 3_600_000);
  const due = await prisma.registryRecord.findMany({
    where: { issuanceStatus: "RESERVED", deletedAt: null, reservedUntil: { gte: now, lte: horizon }, createdByUserId: { not: null } },
    select: { id: true, referenceNumber: true, reservedUntil: true, createdByUserId: true },
    take: 500,
  });
  if (due.length === 0) return { reminded: 0 };
  const already = new Set(
    (
      await prisma.notification.findMany({
        where: { relatedType: REMINDER_TYPE, relatedId: { in: due.map((row) => row.id) } },
        select: { relatedId: true },
      })
    ).map((row) => row.relatedId),
  );
  let reminded = 0;
  for (const record of due) {
    if (already.has(record.id)) continue;
    const userId = await activeUser(record.createdByUserId);
    if (!userId) continue;
    await createSystemNotification({
      title: `Reservation ${record.referenceNumber} ends soon`,
      message: `The number ${record.referenceNumber} is held until ${formatDisplayDate(record.reservedUntil!)}. Put it into use or release it; otherwise it lapses and the number is retired.`,
      moduleKey: REGISTRY_MODULE_KEY,
      actionUrl: `/registry/${record.id}`,
      relatedType: REMINDER_TYPE,
      relatedId: record.id,
      recipients: [{ userId }],
    });
    reminded += 1;
  }
  return { reminded };
}

/**
 * Tells the record's creator that a legal hold was placed or lifted (unless
 * they did it themselves). Best effort: a failed notice never undoes the hold.
 */
export async function notifyLegalHoldChange(recordId: string, hold: boolean, byUserId: string): Promise<void> {
  try {
    const record = await prisma.registryRecord.findFirst({
      where: { id: recordId },
      select: { id: true, referenceNumber: true, subject: true, createdByUserId: true },
    });
    if (!record || record.createdByUserId === byUserId) return;
    const userId = await activeUser(record.createdByUserId);
    if (!userId) return;
    const reference = record.referenceNumber ?? "A draft reference";
    await createSystemNotification({
      title: hold ? `${reference} is under legal hold` : `Legal hold lifted from ${reference}`,
      message: hold
        ? `"${record.subject}" cannot be changed, deleted or have its links and documents removed until the hold is lifted.`
        : `"${record.subject}" can be changed again under the usual rules.`,
      moduleKey: REGISTRY_MODULE_KEY,
      actionUrl: `/registry/${record.id}`,
      relatedType: "RegistryRecord",
      relatedId: record.id,
      recipients: [{ userId }],
    });
  } catch (error) {
    console.error("Legal hold notice failed", error instanceof Error ? error.name : "unknown");
  }
}
