import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";
import { probationDecisionsFromDate, probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { MAX_PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/probation-warning";

function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export type ProbationEndingReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

/**
 * Remind HR/contract managers and the linked employee when probation ends
 * within the organisation's probation warning window (Settings → Employment
 * setup, 30 days unless changed) or is overdue, and no decision is recorded. Deduplicates per contract + title within 14 days.
 */
export async function notifyProbationEndingReminders(): Promise<ProbationEndingReminderResult> {
  const today = startOfUtcDay();
  // Widest window any organisation may set; each contract is checked against its own below.
  const windowEnd = addUtcDays(today, MAX_PROBATION_WARNING_DAYS);

  const contracts = await prisma.employmentContract.findMany({
    where: {
      isCurrent: true,
      status: "ACTIVE",
      probationEndDate: {
        gte: probationDecisionsFromDate,
        lte: windowEnd,
      },
      ...probationUndecidedWhere,
      // Board members have no probation.
      employee: staffOnlyEmployeeWhere(),
    },
    select: {
      id: true,
      probationEndDate: true,
      contractNumber: true,
      jobTitle: true,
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
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  const recipientsByOrg = new Map<
    string,
    Awaited<ReturnType<typeof resolveRecipientsByPermissions>>
  >();

  async function managersForOrg(organizationId: string) {
    const cached = recipientsByOrg.get(organizationId);
    if (cached) {
      return cached;
    }
    const recipients = await resolveRecipientsByPermissions(organizationId, [
      "people.manage",
      "contracts.manage",
    ]);
    recipientsByOrg.set(organizationId, recipients);
    return recipients;
  }

  const warningDaysByOrg = new Map<string, number>();
  async function warningDaysForOrg(organizationId: string) {
    const cached = warningDaysByOrg.get(organizationId);
    if (cached !== undefined) return cached;
    const days = await getProbationWarningDays(organizationId);
    warningDaysByOrg.set(organizationId, days);
    return days;
  }

  let notified = 0;
  let skipped = 0;
  let outsideWindow = 0;
  const dedupeSince = addUtcDays(today, -14);

  for (const contract of contracts) {
    if (!contract.probationEndDate) {
      skipped += 1;
      continue;
    }

    const warningDays = await warningDaysForOrg(contract.employee.organizationId);
    const endIso = contract.probationEndDate.toISOString().slice(0, 10);
    const daysUntil = Math.ceil(
      (contract.probationEndDate.getTime() - today.getTime()) /
        (1000 * 60 * 60 * 24),
    );

    if (daysUntil > warningDays) {
      // Not yet inside this organisation's window: not considered today.
      outsideWindow += 1;
      continue;
    }
    const managers = await managersForOrg(contract.employee.organizationId);

    let windowLabel: string;
    if (daysUntil < 0) {
      windowLabel = "ended";
    } else if (daysUntil <= 7) {
      windowLabel = "within 7 days";
    } else if (daysUntil <= 14) {
      windowLabel = "within 14 days";
    } else {
      windowLabel = `within ${warningDays} days`;
    }

    const positionLabel =
      resolveEmployeePositionTitle({
        assignmentPositionTitle:
          contract.employee.assignments[0]?.position?.title,
        positionTitle: contract.employee.position?.title,
        contractJobTitle: contract.jobTitle,
      }) ?? contract.jobTitle;
    const contractRef = contract.contractNumber
      ? ` (${contract.contractNumber})`
      : "";
    const severity =
      daysUntil < 0 || daysUntil <= 7
        ? NotificationSeverity.WARNING
        : NotificationSeverity.INFORMATION;

    let createdAny = false;

    if (managers.length > 0) {
      const title = `Probation ${windowLabel}: ${contract.employee.firstName} ${contract.employee.lastName}`;
      const existing = await prisma.notification.findFirst({
        where: {
          relatedType: "EmploymentContract",
          relatedId: contract.id,
          title,
          createdAt: { gte: dedupeSince },
        },
        select: { id: true },
      });

      if (!existing) {
        await createSystemNotification({
          title,
          message:
            daysUntil < 0
              ? `${contract.employee.employeeNumber} · ${positionLabel} probation ended ${endIso}${contractRef}. Record whether to confirm, extend or end.`
              : `${contract.employee.employeeNumber} · ${positionLabel} probation ends ${endIso}${contractRef}. Record whether to confirm, extend or end.`,
          severity,
          moduleKey: "hr",
          actionUrl: probationDecisionHref(contract.employee.id, contract.id),
          relatedType: "EmploymentContract",
          relatedId: contract.id,
          recipients: managers,
        });
        createdAny = true;
      }
    }

    const employeeUser = contract.employee.user;
    if (employeeUser?.isActive) {
      const employeeTitle =
        daysUntil < 0
          ? "Your probation period has ended"
          : `Your probation ends ${windowLabel}`;
      const existingEmployee = await prisma.notification.findFirst({
        where: {
          relatedType: "EmploymentContract",
          relatedId: contract.id,
          title: employeeTitle,
          createdAt: { gte: dedupeSince },
        },
        select: { id: true },
      });

      if (!existingEmployee) {
        await createSystemNotification({
          title: employeeTitle,
          message: `Your probation for ${positionLabel} ends on ${endIso}${contractRef}. Contact HR if you have questions.`,
          severity,
          moduleKey: "hr",
          actionUrl: "/me/contracts",
          relatedType: "EmploymentContract",
          relatedId: contract.id,
          recipients: [
            {
              userId: employeeUser.id,
              email: employeeUser.email,
              name: `${employeeUser.firstName} ${employeeUser.lastName}`.trim(),
              sendEmail: false,
            },
          ],
        });
        createdAny = true;
      }
    }

    if (createdAny) {
      notified += 1;
    } else {
      skipped += 1;
    }
  }

  return { considered: contracts.length - outsideWindow, notified, skipped };
}
