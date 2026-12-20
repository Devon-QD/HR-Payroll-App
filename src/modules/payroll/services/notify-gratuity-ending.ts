import { NotificationSeverity } from "@/generated/prisma/client";
import { humanizeEnum } from "@/src/lib/format";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { gratuityReminderWindow, payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { prisma } from "@/lib/prisma";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { gratuityEnd } from "@/src/modules/payroll/lib/gratuity-early-exit";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { todayIsoDate } from "@/src/lib/today";

/** Today's calendar date in the business time zone, as UTC midnight (how dates are stored). */
function startOfBusinessDay(): Date {
  return new Date(`${todayIsoDate()}T00:00:00.000Z`);
}

function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export type GratuityEndingReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

/**
 * Remind payroll/HR when gratuity-eligible contracts enter the Pay rules'
 * reminder windows (30, 60 and 90 days by default), or are already past end
 * without a PAID settlement.
 */
export async function notifyGratuityEndingReminders(): Promise<GratuityEndingReminderResult> {
  const today = startOfBusinessDay();
  // The widest a Pay rules reminder can be; each organisation's own days apply below.
  const windowEnd = addUtcDays(today, 365);
  const reminderDaysByOrg = new Map<string, number[]>();
  async function reminderDays(organizationId: string): Promise<number[]> {
    const cached = reminderDaysByOrg.get(organizationId);
    if (cached) return cached;
    const days = payRulesOn((await getPayRules(organizationId)).versions, today.toISOString().slice(0, 10)).gratuityReminderDays;
    reminderDaysByOrg.set(organizationId, days);
    return days;
  }

  const contracts = await prisma.employmentContract.findMany({
    where: {
      gratuityEligible: true,
      // Lifecycle reminder: staff only (Board members are payroll-only).
      employee: staffOnlyEmployeeWhere(),
      AND: [
        {
          OR: [
            { endDate: { not: null, lte: windowEnd } },
            { terminationDate: { not: null, lte: windowEnd } },
          ],
        },
      ],
      status: {
        in: ["ACTIVE", "EXPIRED", "TERMINATED", "APPROVED", "AWAITING_SIGNATURE"],
      },
      OR: [
        { gratuitySettlement: null },
        {
          gratuitySettlement: {
            status: {
              notIn: ["PAID", "VOID", "INELIGIBLE"],
            },
          },
        },
      ],
    },
    select: {
      id: true,
      endDate: true,
      terminationDate: true,
      contractNumber: true,
      jobTitle: true,
      gratuityRate: true,
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeNumber: true,
          organizationId: true,
          position: { select: { title: true } },
          assignments: {
            where: { isCurrent: true },
            take: 1,
            select: { position: { select: { title: true } } },
          },
        },
      },
      gratuitySettlement: {
        select: { status: true, netAmount: true, currency: true, earlyExitGratuity: true },
      },
    },
  });

  const recipientsByOrg = new Map<
    string,
    Awaited<ReturnType<typeof resolveRecipientsByPermissions>>
  >();

  async function recipientsForOrg(organizationId: string) {
    const cached = recipientsByOrg.get(organizationId);
    if (cached) {
      return cached;
    }
    const recipients = await resolveRecipientsByPermissions(organizationId, [
      "payroll.manage",
      "contracts.manage",
      "people.manage",
    ]);
    recipientsByOrg.set(organizationId, recipients);
    return recipients;
  }

  let notified = 0;
  let skipped = 0;
  const dedupeSince = addUtcDays(today, -14);

  for (const contract of contracts) {
    const { end, early } = gratuityEnd(contract);
    if (!end) {
      skipped += 1;
      continue;
    }

    const daysUntil = Math.ceil(
      (end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );

    const window = gratuityReminderWindow(daysUntil, await reminderDays(contract.employee.organizationId));
    if (!window) {
      skipped += 1;
      continue;
    }
    const windowLabel = window.label;

    const relatedType = "EmploymentContractGratuity";
    const relatedId = `${contract.id}:${windowLabel}`;

    const existing = await prisma.notification.findFirst({
      where: {
        relatedType,
        relatedId,
        createdAt: { gte: dedupeSince },
      },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    const recipients = await recipientsForOrg(contract.employee.organizationId);
    if (recipients.length === 0) {
      skipped += 1;
      continue;
    }

    const positionTitle = resolveEmployeePositionTitle({
      assignmentPositionTitle:
        contract.employee.assignments[0]?.position?.title,
      positionTitle: contract.employee.position?.title,
      contractJobTitle: contract.jobTitle,
    });

    const employeeName = `${contract.employee.firstName} ${contract.employee.lastName}`;
    const endIso = end.toISOString().slice(0, 10);
    const year = end.getUTCFullYear();
    const settlementNote = early && !contract.gratuitySettlement?.earlyExitGratuity
      ? "The contract ends early: choose gratuity for time worked or no gratuity."
      : contract.gratuitySettlement
      ? `Gratuity status: ${humanizeEnum(contract.gratuitySettlement.status)}.`
      : "No settlement saved yet.";

    const title =
      daysUntil < 0
        ? `Gratuity unpaid after contract end — ${employeeName}`
        : `Gratuity due soon (${windowLabel}) — ${employeeName}`;

    const message =
      daysUntil < 0
        ? `${employeeName} (${contract.employee.employeeNumber}) ended ${endIso}. ${settlementNote} Review and pay contract gratuity.`
        : `${employeeName} (${contract.employee.employeeNumber}) · ${positionTitle ?? contract.jobTitle} ends ${endIso} (${daysUntil} day${daysUntil === 1 ? "" : "s"}). ${settlementNote}`;

    await createSystemNotification({
      title,
      message,
      severity:
        daysUntil < 0
          ? NotificationSeverity.CRITICAL
          : window.nearest
            ? NotificationSeverity.WARNING
            : NotificationSeverity.INFORMATION,
      moduleKey: "payroll",
      actionUrl: `/payroll/gratuity?year=${year}&tab=unpaid`,
      relatedType,
      relatedId,
      recipients: recipients.map((row) => ({
        userId: row.userId,
        email: row.email,
        name: row.name,
        sendEmail: true,
      })),
      email: {
        subject: title,
        textBody: `${message}\n\nOpen the unpaid gratuity queue to recalculate, approve, and schedule payment.`,
        actionLabel: "Open gratuity queue",
      },
    });

    notified += 1;
  }

  return {
    considered: contracts.length,
    notified,
    skipped,
  };
}
