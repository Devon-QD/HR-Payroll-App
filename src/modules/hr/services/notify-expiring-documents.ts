import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { formatDisplayDate } from "@/src/lib/format";
import { getDocumentReminders } from "@/src/modules/hr/data/document-reminders";
import {
  DOCUMENT_MANAGER_REMINDER_TYPE,
  DOCUMENT_REMINDER_TYPE,
  getExpiringDocuments,
  lastReminderDays,
  type ExpiringDocument,
} from "@/src/modules/hr/data/get-expiring-documents";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { resolveEmployeeSupervisor } from "@/src/modules/hr/data/resolve-employee-supervisor";
import {
  addIsoDays,
  documentInSentence,
  expiringListHref,
  isReminderOwed,
  latestReminderDay,
  renewHref,
  runsOut,
} from "@/src/modules/hr/lib/document-expiry";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/** HR's one message a day about every document whose turn it is. */
const HR_REMINDER_TYPE = "ExpiringDocuments";

const about = (document: ExpiringDocument) => `${document.employeeName}'s ${documentInSentence(document.name)} ${runsOut(document.daysLeft)}`;
const severity = (daysLeft: number) => (daysLeft <= 7 ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION);

/**
 * Documents HR has not been told about since their last reminder day. Also
 * those filed since the last message, when they are already inside the window.
 */
export function owedToHr<T extends { expiryDate: string; createdAt: Date }>(
  documents: T[],
  today: string,
  settings: Parameters<typeof latestReminderDay>[2],
  last: Date | null,
): T[] {
  const lastDay = last ? isoDateInTimeZone(last) : null;
  if (lastDay === today) return [];
  return documents.filter((document) => {
    const due = latestReminderDay(document.expiryDate, today, settings);
    return due !== null && (lastDay === null || lastDay < due || document.createdAt > last!);
  });
}

/**
 * Reminds the person, HR and (when switched on) their manager before a
 * licence, permit, certificate or training runs out, and after. The days
 * come from Settings → Employment setup. Each step is sent once, however
 * often the job runs.
 */
export async function notifyExpiringDocuments() {
  const today = todayIsoDate();
  const result = { considered: 0, people: 0, managers: 0, hr: 0 };
  const organizations = await prisma.organization.findMany({ select: { id: true } });

  for (const { id: organizationId } of organizations) {
    const settings = await getDocumentReminders(organizationId);
    const documents = await getExpiringDocuments({ organizationId, until: addIsoDays(today, settings.firstDays) });
    if (documents.length === 0) continue;
    result.considered += documents.length;

    if (settings.person) {
      const last = await lastReminderDays(documents.map((document) => document.id));
      for (const document of documents) {
        if (!document.user || !isReminderOwed(document.expiryDate, today, settings, last.get(document.id) ?? null)) continue;
        await createSystemNotification({
          id: `document-expiry:${document.kind}:${document.id}:${document.expiryDate}:${today}`,
          title: `Your ${documentInSentence(document.name)} ${runsOut(document.daysLeft)}`,
          message: `${document.daysLeft < 0 ? "It ran out on" : "It runs to"} ${formatDisplayDate(document.expiryDate)}. Add the new one when you have it.`,
          severity: severity(document.daysLeft),
          moduleKey: "hr",
          actionUrl: renewHref(document.kind, document.id),
          relatedType: DOCUMENT_REMINDER_TYPE,
          relatedId: document.id,
          recipients: [{ userId: document.user.id, email: document.user.email, name: document.user.name, sendEmail: false }],
        });
        result.people += 1;
      }
    }

    if (settings.manager) {
      const org = await loadOrgSnapshot(organizationId);
      const last = await lastReminderDays(documents.map((document) => document.id), DOCUMENT_MANAGER_REMINDER_TYPE);
      for (const document of documents) {
        if (!isReminderOwed(document.expiryDate, today, settings, last.get(document.id) ?? null)) continue;
        const supervisor = await resolveEmployeeSupervisor(document.employeeId, org);
        if (!supervisor?.supervisorUserId || supervisor.supervisorEmployeeId === document.employeeId) continue;
        await createSystemNotification({
          id: `document-expiry-manager:${document.kind}:${document.id}:${document.expiryDate}:${today}`,
          title: about(document),
          // The name and the date only, never the copy.
          message: `${document.daysLeft < 0 ? "It ran out on" : "It runs to"} ${formatDisplayDate(document.expiryDate)}. HR has been told too.`,
          severity: severity(document.daysLeft),
          moduleKey: "hr",
          actionUrl: "/me/team",
          relatedType: DOCUMENT_MANAGER_REMINDER_TYPE,
          relatedId: document.id,
          recipients: [{ userId: supervisor.supervisorUserId, email: supervisor.supervisorUserEmail, name: supervisor.supervisorUserName, sendEmail: false }],
        });
        result.managers += 1;
      }
    }

    const lastToHr = await prisma.notification.findFirst({
      where: { relatedType: HR_REMINDER_TYPE, relatedId: organizationId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const owed = owedToHr(documents, today, settings, lastToHr?.createdAt ?? null);
    if (owed.length === 0) continue;
    const recipients = await resolveRecipientsByPermissions(organizationId, ["people.manage"]);
    if (recipients.length === 0) continue;
    const first = owed[0]!;
    await createSystemNotification({
      id: `document-expiry-hr:${organizationId}:${today}`,
      title: owed.length === 1 ? about(first) : `${owed.length} documents have run out or are about to`,
      message:
        owed.length === 1
          ? `${first.daysLeft < 0 ? "It ran out on" : "It runs to"} ${formatDisplayDate(first.expiryDate)}. Add the new copy when you have it.`
          : `${owed.slice(0, 3).map(about).join("; ")}${owed.length > 3 ? `; and ${owed.length - 3} more` : ""}.`,
      severity: severity(first.daysLeft),
      moduleKey: "hr",
      actionUrl: owed.length === 1 ? expiringListHref(first.kind, first.id) : "/people/documents/expiring",
      relatedType: HR_REMINDER_TYPE,
      relatedId: organizationId,
      recipients,
    });
    result.hr += 1;
  }
  return result;
}
