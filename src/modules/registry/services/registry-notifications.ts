import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { REGISTRY_SETTING_CODE, capabilityOn, parseRegistrySettings, type RegistryCapability } from "@/src/modules/registry/lib/registry-rules";
import { todayUtc } from "@/src/modules/registry/services/registry-governance";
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

const DAY_MS = 86_400_000;

/** Organisations (of those given) whose Registry is on with this capability on. */
async function organisationsWith(organizationIds: string[], capability: RegistryCapability): Promise<Set<string>> {
  const unique = [...new Set(organizationIds)];
  if (unique.length === 0) return new Set();
  const rows = await prisma.domainSetting.findMany({
    where: { organizationId: { in: unique }, settingCode: REGISTRY_SETTING_CODE, status: "ACTIVE" },
    select: { organizationId: true, value: true },
  });
  return new Set(
    rows
      .filter((row) => {
        const settings = parseRegistrySettings(row.value);
        return settings.enabled && capabilityOn(settings, capability);
      })
      .map((row) => row.organizationId),
  );
}
/** Days before an action or reply is due that the owner is first reminded. */
export const DUE_SOON_DAYS = 2;
/** Days between repeat reminders for an overdue action. */
export const ACTION_REPEAT_DAYS = 7;

function dayOf(now: Date): Date {
  return todayUtc(now);
}

/**
 * Daily job: reminds action owners DUE_SOON_DAYS before the due date, then
 * every ACTION_REPEAT_DAYS while it stays overdue (tracked in lastReminderOn).
 * Actions owned only by a department have nobody to remind.
 */
export async function notifyDueActions(now: Date = new Date()): Promise<{ reminded: number }> {
  const today = dayOf(now);
  const horizon = new Date(today.getTime() + DUE_SOON_DAYS * DAY_MS);
  const repeatBefore = new Date(today.getTime() - (ACTION_REPEAT_DAYS - 1) * DAY_MS);
  const due = await prisma.registryAction.findMany({
    where: {
      status: { in: ["OPEN", "IN_PROGRESS"] },
      ownerUserId: { not: null },
      dueDate: { lte: horizon },
      OR: [{ lastReminderOn: null }, { lastReminderOn: { lt: repeatBefore } }],
      record: { deletedAt: null },
    },
    select: { id: true, organizationId: true, title: true, dueDate: true, ownerUserId: true, record: { select: { id: true, referenceNumber: true } } },
    take: 500,
  });
  const live = await organisationsWith(due.map((row) => row.organizationId), "actions");
  let reminded = 0;
  for (const action of due) {
    if (!live.has(action.organizationId)) continue;
    const userId = await activeUser(action.ownerUserId);
    if (userId && action.dueDate) {
      const overdue = action.dueDate < today;
      const reference = action.record.referenceNumber ?? "a draft reference";
      await createSystemNotification({
        title: overdue ? `Overdue: ${action.title}` : `Due ${formatDisplayDate(action.dueDate)}: ${action.title}`,
        message: overdue
          ? `This action on ${reference} was due ${formatDisplayDate(action.dueDate)}. Update its progress or mark it done.`
          : `This action on ${reference} is due ${formatDisplayDate(action.dueDate)}.`,
        moduleKey: REGISTRY_MODULE_KEY,
        actionUrl: `/registry/${action.record.id}`,
        relatedType: "RegistryAction",
        relatedId: action.id,
        recipients: [{ userId }],
      });
      reminded += 1;
    }
    // Recorded even with nobody to tell, so the row is not re-read every day.
    await prisma.registryAction.update({ where: { id: action.id }, data: { lastReminderOn: today } });
  }
  return { reminded };
}

const REPLY_SOON = "RegistryReplyDueReminder";
const REPLY_OVERDUE = "RegistryReplyOverdueReminder";

/**
 * Daily job: tells whoever handles a letter (or its creator) that a reply is
 * due soon, and once more when it is overdue.
 */
export async function notifyRepliesDue(now: Date = new Date()): Promise<{ reminded: number }> {
  const today = dayOf(now);
  const horizon = new Date(today.getTime() + DUE_SOON_DAYS * DAY_MS);
  const rows = await prisma.registryCorrespondence.findMany({
    where: { responseRequired: true, respondedAt: null, responseDueDate: { lte: horizon }, record: { deletedAt: null } },
    select: {
      recordId: true,
      organizationId: true,
      responseDueDate: true,
      assignedToUserId: true,
      counterpartName: true,
      record: { select: { referenceNumber: true, subject: true, createdByUserId: true } },
    },
    take: 500,
  });
  if (rows.length === 0) return { reminded: 0 };
  const sent = await prisma.notification.findMany({
    where: { relatedType: { in: [REPLY_SOON, REPLY_OVERDUE] }, relatedId: { in: rows.map((row) => row.recordId) } },
    select: { relatedType: true, relatedId: true },
  });
  const done = new Set(sent.map((row) => `${row.relatedType}:${row.relatedId}`));
  const live = await organisationsWith(rows.map((row) => row.organizationId), "correspondence");
  let reminded = 0;
  for (const row of rows) {
    if (!live.has(row.organizationId)) continue;
    if (!row.responseDueDate) continue;
    const overdue = row.responseDueDate < today;
    const kind = overdue ? REPLY_OVERDUE : REPLY_SOON;
    if (done.has(`${kind}:${row.recordId}`)) continue;
    const userId = (await activeUser(row.assignedToUserId)) ?? (await activeUser(row.record.createdByUserId));
    if (!userId) continue;
    const reference = row.record.referenceNumber ?? "A draft reference";
    await createSystemNotification({
      title: overdue ? `Reply overdue: ${reference}` : `Reply due ${formatDisplayDate(row.responseDueDate)}: ${reference}`,
      message: `"${row.record.subject}"${row.counterpartName ? ` (${row.counterpartName})` : ""} needs a reply by ${formatDisplayDate(row.responseDueDate)}. Record the reply on the reference once it is sent.`,
      moduleKey: REGISTRY_MODULE_KEY,
      actionUrl: `/registry/${row.recordId}`,
      relatedType: kind,
      relatedId: row.recordId,
      recipients: [{ userId }],
    });
    reminded += 1;
  }
  return { reminded };
}
