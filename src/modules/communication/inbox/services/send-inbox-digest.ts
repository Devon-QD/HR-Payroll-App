import { prisma } from "@/lib/prisma";
import { escapeHtml } from "@/src/modules/communication/announcements/lib/announcement-markdown";
import { hasAcknowledged } from "@/src/modules/communication/announcements/lib/announcement-rules";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import {
  DIGEST_SETTING_CODE,
  isDigestDue,
  parseDigestSettings,
  parseNotificationPreferences,
} from "@/src/modules/communication/inbox/lib/notification-preferences";
import { noticesWaitingOn } from "@/src/modules/governance/data/absence-notices";
import { governedLeaveIds } from "@/src/modules/governance/data/my-tasks";
import { listDutyTodos } from "@/src/modules/hr/data/get-duty-sign-offs";
import { countOwnLifecycleTasks } from "@/src/modules/hr/services/lifecycle-task-owners";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { queueEmail } from "@/src/modules/notifications/services/email-queue";
import { wrapSystemEmailHtml } from "@/src/modules/notifications/services/render-email-template";

export type DigestLine = { label: string; count: number };

async function permissionsOf(userId: string): Promise<string[]> {
  const rows = await prisma.rolePermission.findMany({
    where: {
      role: { isActive: true, users: { some: { userId, status: "ACTIVE" } } },
      permission: { isActive: true },
    },
    select: { permission: { select: { code: true } } },
  });
  return [...new Set(rows.map((r) => r.permission.code))];
}

/**
 * Session-free summary of what waits on one person (the digest runs as a
 * background job). Counts only; the email links to the inbox.
 */
export async function summarizeInboxForDigest(user: {
  id: string;
  organizationId: string;
  employeeId: string | null;
}): Promise<DigestLine[]> {
  const permissions = await permissionsOf(user.id);
  const notOwn = user.employeeId ? { NOT: { employeeId: user.employeeId } } : {};
  const [leaveSteps, leaveAcks, governed, notices, runs, batches, announcements] = await Promise.all([
    prisma.leaveApprovalStep.count({
      where: {
        approverUserId: user.id,
        status: "PENDING",
        leaveRequest: {
          organizationId: user.organizationId,
          status: { in: ["SUBMITTED", "PENDING_APPROVAL", "MANAGER_APPROVED"] },
          employee: staffOnlyEmployeeWhere(),
          ...notOwn,
        },
      },
    }),
    prisma.leaveRequestAcknowledgement.count({
      where: {
        acknowledgerUserId: user.id,
        status: "PENDING",
        leaveRequest: {
          organizationId: user.organizationId,
          status: "AWAITING_ACKNOWLEDGEMENT",
          employee: staffOnlyEmployeeWhere(),
          ...notOwn,
        },
      },
    }),
    governedLeaveIds({ userId: user.id, organizationId: user.organizationId, permissions }, "mine"),
    noticesWaitingOn({ userId: user.id, organizationId: user.organizationId, permissions }),
    canApprovePayroll(permissions, "payroll.pay_runs.approve")
      ? prisma.payRun.count({
          where: { organizationId: user.organizationId, status: "DRAFT", approvedAt: null, employeeCount: { gt: 0 }, NOT: { createdById: user.id } },
        })
      : Promise.resolve(0),
    canApprovePayroll(permissions, "payroll.payment_batches.approve")
      ? prisma.achPaymentBatch.count({
          where: {
            organizationId: user.organizationId,
            status: { in: ["PENDING_APPROVAL", "READY_FOR_APPROVAL"] },
            NOT: { preparedByUserId: user.id },
          },
        })
      : Promise.resolve(0),
    prisma.announcement.findMany({
      where: {
        organizationId: user.organizationId,
        status: "PUBLISHED",
        requiresAcknowledgement: true,
        recipients: { some: { userId: user.id, removedAt: null } },
      },
      select: { ackBaselineVersion: true, acknowledgements: { where: { userId: user.id }, select: { version: true } } },
    }),
  ]);
  const toAcknowledge = announcements.filter(
    (a) => !hasAcknowledged(a.acknowledgements.map((x) => x.version), a.ackBaselineVersion),
  ).length;

  return [
    { label: "Leave to approve or acknowledge", count: leaveSteps + leaveAcks + governed.length + notices.length },
    { label: "Pay runs ready for review", count: runs },
    { label: "Payment batches needing a second approval", count: batches },
    { label: "Announcements to acknowledge", count: toAcknowledge },
    { label: "Assumption of duty forms", count: (await listDutyTodos(user.organizationId, { userId: user.id, employeeId: user.employeeId, canAny: (...codes) => codes.some((code) => permissions.includes(code)) })).filter((d) => d.tab === "todo").length },
    { label: "Joining and leaving tasks", count: await countOwnLifecycleTasks({ userId: user.id, employeeId: user.employeeId, organizationId: user.organizationId }) },
  ].filter((line) => line.count > 0);
}

/**
 * Daily digest job. OFF unless the organisation switched it on
 * (`notifications.digest`) AND the person opted in. Sends at most one per
 * local day, only when something is waiting. Emails go to the outbox; the
 * outbox job delivers them (staging has no SMTP and the jobs are off).
 */
export async function sendInboxDigests(now = new Date()) {
  const result = { organizations: 0, considered: 0, queued: 0, skipped: 0 };
  const settings = await prisma.domainSetting.findMany({
    where: { settingCode: DIGEST_SETTING_CODE, status: "ACTIVE" },
    select: { organizationId: true, value: true },
  });
  const chrome = settings.length > 0 ? await getApplicationChrome() : null;
  const base = process.env.APP_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:3100";

  for (const setting of settings) {
    const digest = parseDigestSettings(setting.value);
    if (!digest.enabled) continue;
    result.organizations += 1;

    const opted = await prisma.userNotificationPreference.findMany({ where: { digestEnabled: true } });
    const users = await prisma.user.findMany({
      where: {
        id: { in: opted.map((o) => o.userId) },
        organizationId: setting.organizationId,
        isActive: true,
        archivedAt: null,
        // Board members are excluded from HR communication.
        OR: [{ employeeId: null }, { employee: staffOnlyEmployeeWhere() }],
      },
      select: { id: true, email: true, firstName: true, lastName: true, organizationId: true, employeeId: true },
    });

    for (const user of users) {
      result.considered += 1;
      const pref = opted.find((o) => o.userId === user.id)!;
      if (!isDigestDue({ now, lastSentAt: pref.digestLastSentAt, hourLocal: digest.hourLocal })) {
        result.skipped += 1;
        continue;
      }
      // Respect "email off" for every type: no digest email at all.
      const channels = parseNotificationPreferences(pref.preferences);
      if (!Object.values(channels).some((c) => c.email)) {
        result.skipped += 1;
        continue;
      }
      const lines = await summarizeInboxForDigest(user);
      // Claim today's digest first so a parallel run cannot send twice.
      const claimed = await prisma.userNotificationPreference.updateMany({
        where: { userId: user.id, digestLastSentAt: pref.digestLastSentAt },
        data: { digestLastSentAt: now },
      });
      if (claimed.count === 0 || lines.length === 0 || !user.email) {
        result.skipped += 1;
        continue;
      }
      const total = lines.reduce((sum, l) => sum + l.count, 0);
      const textBody = [`${total} thing${total === 1 ? "" : "s"} waiting for you:`, ...lines.map((l) => `- ${l.label}: ${l.count}`)].join("\n");
      await queueEmail({
        templateKey: "communication.inbox_digest",
        moduleKey: "communication",
        relatedType: "InboxDigest",
        relatedId: user.id,
        recipientUserId: user.id,
        recipientEmail: user.email,
        recipientName: `${user.firstName} ${user.lastName}`,
        subject: `Your inbox: ${total} waiting`,
        textBody,
        htmlBody: wrapSystemEmailHtml({
          heading: "Your daily inbox",
          bodyHtml: `<p>${total} thing${total === 1 ? "" : "s"} waiting for you:</p><ul>${lines
            .map((l) => `<li>${escapeHtml(l.label)}: <strong>${l.count}</strong></li>`)
            .join("")}</ul>`,
          brandName: chrome?.organizationName ?? "",
          actionLabel: "Open To do",
          actionUrl: `${base}/notifications`,
        }),
      });
      result.queued += 1;
    }
  }
  return result;
}
